/**
 * 纯 Web Audio API 程序化卡牌抽离与落手音效引擎（零外部音频文件、自动降级静音）。
 * 与 diceSound 共用 diceSoundEnabled 开关，模拟卡牌从皮质卡兜竖向滑出、空中翻面揭示、落入手牌与归入弃牌袋的纸张质感。
 */

let sharedCardAudioCtx: AudioContext | null = null;
let cardNoiseBuffer: AudioBuffer | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  try {
    if (!sharedCardAudioCtx) {
      sharedCardAudioCtx = new Ctx();
    }
    if (sharedCardAudioCtx.state === 'suspended') {
      void sharedCardAudioCtx.resume();
    }
    return sharedCardAudioCtx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cardNoiseBuffer && cardNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cardNoiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.45);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  cardNoiseBuffer = buffer;
  return buffer;
}

/** 卡牌从皮质卡兜竖向抽离的纸张摩擦滑出声 */
export function playCardPouchPull(enabled: boolean, index = 0): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const pitch = 1 + (index % 4) * 0.08;

  // 1. 纸卡沿皮兜内壁上滑的扫频噪声
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(750 * pitch, now);
  filter.frequency.exponentialRampToValueAtTime(2450 * pitch, now + 0.14);
  filter.Q.setValueAtTime(1.8, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.09, now + 0.035);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.2);

  // 2. 脱离袋口瞬间的轻微弹性拨片音
  const flick = ctx.createOscillator();
  flick.type = 'triangle';
  flick.frequency.setValueAtTime(320 * pitch, now + 0.08);
  flick.frequency.exponentialRampToValueAtTime(520 * pitch, now + 0.14);

  const flickGain = ctx.createGain();
  flickGain.gain.setValueAtTime(0.0001, now + 0.08);
  flickGain.gain.linearRampToValueAtTime(0.04, now + 0.095);
  flickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);

  flick.connect(flickGain);
  flickGain.connect(ctx.destination);
  flick.start(now + 0.08);
  flick.stop(now + 0.18);
}

/** 卡牌空中翻转揭晓牌面时的轻盈奥术音色 */
export function playCardFlipReveal(enabled: boolean, index = 0): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes = [523.25, 587.33, 659.25, 783.99]; // C5, D5, E5, G5
  const freq = notes[index % notes.length]!;

  // 空气轻拂
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(1900, now);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now);
  nGain.gain.linearRampToValueAtTime(0.035, now + 0.02);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
  noise.connect(hp);
  hp.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.12);

  // 柔和星辉共鸣
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, now + 0.01);
  const oGain = ctx.createGain();
  oGain.gain.setValueAtTime(0.0001, now + 0.01);
  oGain.gain.linearRampToValueAtTime(0.048, now + 0.025);
  oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
  osc.connect(oGain);
  oGain.connect(ctx.destination);
  osc.start(now + 0.01);
  osc.stop(now + 0.3);
}

/** 卡牌落入手牌槽时的清脆收牌声 */
export function playCardHandLand(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  // 短促纸卡落掌声
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const lp = ctx.createBiquadFilter();
  lp.type = 'bandpass';
  lp.frequency.setValueAtTime(1100, now);
  lp.Q.setValueAtTime(1.4, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.085, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

  noise.connect(lp);
  lp.connect(gain);
  gain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.085);

  // 柔和收尾音
  const chime = ctx.createOscillator();
  chime.type = 'triangle';
  chime.frequency.setValueAtTime(659.25, now + 0.01); // E5
  chime.frequency.exponentialRampToValueAtTime(880, now + 0.09); // A5

  const cGain = ctx.createGain();
  cGain.gain.setValueAtTime(0.0001, now + 0.01);
  cGain.gain.linearRampToValueAtTime(0.038, now + 0.022);
  cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

  chime.connect(cGain);
  cGain.connect(ctx.destination);
  chime.start(now + 0.01);
  chime.stop(now + 0.24);
}

/** 卡牌暗置滑入弃牌袋的柔和下行风声 */
export function playCardDiscardSwoosh(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1800, now);
  filter.frequency.exponentialRampToValueAtTime(520, now + 0.16);
  filter.Q.setValueAtTime(1.5, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.055, now + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.19);
}

/** 选卡聚焦/点击选中时的轻脆纸牌点触声 */
export function playCardSelectTick(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(620, now);
  osc.frequency.exponentialRampToValueAtTime(920, now + 0.055);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.032, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.085);
}

/** 轮抽发牌单张滑出声（多张错峰播放时保持轻盈不刺耳） */
export function playCardDealFlutter(enabled: boolean, index = 0): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const pitch = 0.94 + (index % 6) * 0.05;

  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1250 * pitch, now);
  bp.frequency.exponentialRampToValueAtTime(2600 * pitch, now + 0.07);
  bp.Q.setValueAtTime(1.9, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.042, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

  noise.connect(bp);
  bp.connect(gain);
  gain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.095);
}

/** 轮抽锁定或藏书锁定时清朗的奥术封印共鸣 */
export function playCardDraftLock(enabled: boolean, variant: 'pick' | 'split' = 'pick'): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes = variant === 'split' ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880.0];
  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
    const t0 = now + idx * 0.032;
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.01, t0 + 0.24);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.04 - idx * 0.004, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.26);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.28);
  });
}

/** 剩余轮抽牌包合拢并顺时针传给下家时的叠牌滑风声 */
export function playCardPackPass(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(620, now);
  filter.frequency.exponentialRampToValueAtTime(1950, now + 0.16);
  filter.frequency.exponentialRampToValueAtTime(840, now + 0.3);
  filter.Q.setValueAtTime(1.5, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.068, now + 0.06);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.34);

  const sweep = ctx.createOscillator();
  sweep.type = 'sine';
  sweep.frequency.setValueAtTime(392.0, now + 0.02);
  sweep.frequency.exponentialRampToValueAtTime(587.33, now + 0.24);
  const sGain = ctx.createGain();
  sGain.gain.setValueAtTime(0.0001, now + 0.02);
  sGain.gain.linearRampToValueAtTime(0.026, now + 0.07);
  sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
  sweep.connect(sGain);
  sGain.connect(ctx.destination);
  sweep.start(now + 0.02);
  sweep.stop(now + 0.3);
}

/** 轮抽新一轮轮到玩家选牌或全员等待时的清脆奥术铃声提示 */
export function playDraftYourTurnChime(enabled: boolean, urgent = false): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes = urgent ? [659.25, 880.0, 1174.66] : [587.33, 880.0]; // E5-A5-D6 or D5-A5
  notes.forEach((freq, idx) => {
    const t0 = now + idx * 0.075;
    const osc = ctx.createOscillator();
    osc.type = idx === notes.length - 1 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.006, t0 + 0.32);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(urgent ? 0.055 : 0.044, t0 + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.36);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.38);
  });
}
