/**
 * 纯 Web Audio API 程序化晶化与卡牌上场音效引擎（零外部音频文件、离线可用、自动降级静音）。
 * 与 diceSound / cardSound 共用 diceSoundEnabled 开关。
 */

let sharedVfxAudioCtx: AudioContext | null = null;
let vfxNoiseBuffer: AudioBuffer | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  try {
    if (!sharedVfxAudioCtx) {
      sharedVfxAudioCtx = new Ctx();
    }
    if (sharedVfxAudioCtx.state === 'suspended') {
      void sharedVfxAudioCtx.resume();
    }
    return sharedVfxAudioCtx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (vfxNoiseBuffer && vfxNoiseBuffer.sampleRate === ctx.sampleRate) {
    return vfxNoiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.5);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  vfxNoiseBuffer = buffer;
  return buffer;
}

function playTone(
  ctx: AudioContext,
  when: number,
  startFreq: number,
  endFreq: number,
  duration: number,
  peakGain: number,
  type: OscillatorType = 'sine',
): void {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, when);
  if (endFreq !== startFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), when + duration);
  }
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.linearRampToValueAtTime(peakGain, when + Math.min(0.02, duration * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(when);
  osc.stop(when + duration + 0.015);
}

/** 晶化阶段 1：元素脱离储备槽汇聚旋转的炼金吸能声 */
export function playTransmuteGather(
  enabled: boolean,
  energyCount: number,
  isOpponent = false,
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.5 : 1.0;

  // 柔和上升的风噪扫频
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(420, now);
  filter.frequency.exponentialRampToValueAtTime(1650, now + 0.28);
  filter.Q.setValueAtTime(2.4, now);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now);
  nGain.gain.linearRampToValueAtTime(0.055 * vol, now + 0.08);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.31);

  noise.connect(filter);
  filter.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.33);

  // 元素汇聚微光上扬泛音
  const baseNotes = [392.0, 440.0, 523.25, 587.33]; // G4, A4, C5, D5
  const tones = Math.min(4, Math.max(1, energyCount));
  for (let i = 0; i < tones; i++) {
    const f = baseNotes[i % baseNotes.length]!;
    playTone(ctx, now + i * 0.045, f, f * 1.25, 0.24, 0.032 * vol, 'triangle');
  }
}

/** 晶化阶段 2：元素在炼金阵心坍缩凝结成水晶的晶莹爆闪音 */
export function playTransmuteCrystallize(
  enabled: boolean,
  isEnhanced = false,
  isOpponent = false,
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.5 : 1.0;

  // 清透的高频紫晶和弦（F#5 + A5 + C#6 + F#6）
  const chord = isEnhanced
    ? [739.99, 932.33, 1108.73, 1479.98, 1760.0]
    : [659.25, 830.61, 987.77, 1318.51];

  chord.forEach((freq, idx) => {
    playTone(ctx, now + idx * 0.018, freq, freq * 1.008, 0.42, (0.048 - idx * 0.005) * vol, 'sine');
    // 叠加轻微金属/玻璃泛音
    playTone(
      ctx,
      now + idx * 0.018,
      freq * 2,
      freq * 2.01,
      0.2,
      0.016 * vol,
      'triangle',
    );
  });

  // 短促晶裂闪光瞬态
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(3400, now);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.linearRampToValueAtTime(0.045 * vol, now + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
  noise.connect(hp);
  hp.connect(g);
  g.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.16);
}

/** 晶化阶段 3：单颗水晶飞入水晶计数徽章时的清脆递升叮咚声 */
export function playCrystalTick(enabled: boolean, index: number, isOpponent = false): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.45 : 1.0;
  // 五声音阶递升，多颗入账悦耳不刺耳
  const pentatonic = [880.0, 987.77, 1108.73, 1318.51, 1479.98, 1760.0, 1975.53];
  const freq = pentatonic[index % pentatonic.length]!;
  playTone(ctx, now, freq, freq * 1.02, 0.22, 0.042 * vol, 'sine');
  playTone(ctx, now, freq * 1.5, freq * 1.52, 0.12, 0.014 * vol, 'triangle');
}

/** 卡牌上场阶段 1：卡牌腾空起飞与元素引流声 */
export function playCardSummonLift(
  enabled: boolean,
  isItem: boolean,
  isOpponent = false,
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.55 : 1.0;

  // 纸牌离手划空声
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(isItem ? 900 : 680, now);
  filter.frequency.exponentialRampToValueAtTime(isItem ? 2200 : 1650, now + 0.18);
  filter.Q.setValueAtTime(1.6, now);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now);
  nGain.gain.linearRampToValueAtTime(0.075 * vol, now + 0.035);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);

  noise.connect(filter);
  filter.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.22);

  // 轻盈魔法蓄能上挑音
  playTone(
    ctx,
    now + 0.02,
    isItem ? 440 : 330,
    isItem ? 659.25 : 493.88,
    0.2,
    0.032 * vol,
    'triangle',
  );
}

/** 卡牌上场阶段 2：落阵定格与奥术法阵共鸣声 */
export function playCardSummonLand(
  enabled: boolean,
  isItem: boolean,
  isOpponent = false,
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.55 : 1.0;

  // 1. 桌面厚实落拍低频冲击
  playTone(ctx, now, 155, 62, 0.14, 0.095 * vol, 'triangle');

  // 2. 卡面落桌短促纸质脆响
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1180, now);
  bp.Q.setValueAtTime(1.3, now);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now);
  nGain.gain.linearRampToValueAtTime(0.075 * vol, now + 0.008);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
  noise.connect(bp);
  bp.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.1);

  // 3. 法阵绽放和弦：魔器（紫罗兰空灵五度）/ 神仆（温暖炽金大三和弦）
  const notes = isItem ? [523.25, 783.99, 1046.5] : [392.0, 493.88, 587.33, 783.99];
  notes.forEach((freq, idx) => {
    playTone(
      ctx,
      now + 0.015 + idx * 0.025,
      freq,
      freq * 1.005,
      0.38,
      (0.044 - idx * 0.006) * vol,
      isItem ? 'sine' : 'triangle',
    );
  });
}
