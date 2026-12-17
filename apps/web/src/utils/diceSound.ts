/**
 * 纯 Web Audio API 程序化桌面骰子音效引擎（零外部音频文件、离线可用、自动降级静音）。
 * 模拟树脂骰子在胡桃木与丝绒骰盘中的摇动、抛落弹跳、抽取揭示与时间骰封存音效。
 */

let sharedAudioCtx: AudioContext | null = null;
let noiseBufferCache: AudioBuffer | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBufferCache && noiseBufferCache.sampleRate === ctx.sampleRate) {
    return noiseBufferCache;
  }
  const length = Math.floor(ctx.sampleRate * 0.25);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBufferCache = buffer;
  return buffer;
}

/** 合成单次树脂骰子敲击木盘/丝绒的清脆短促撞击声 */
function scheduleResinClack(
  ctx: AudioContext,
  when: number,
  gainPeak: number,
  pitchFactor: number,
): void {
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, when);
  master.gain.linearRampToValueAtTime(gainPeak, when + 0.004);
  master.gain.exponentialRampToValueAtTime(0.0001, when + 0.075);
  master.connect(ctx.destination);

  // 1. 树脂高频瞬态噪声
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1750 * pitchFactor, when);
  filter.Q.setValueAtTime(2.6, when);
  noise.connect(filter);
  filter.connect(master);
  noise.start(when);
  noise.stop(when + 0.08);

  // 2. 胡桃木盘低频共鸣体
  const wood = ctx.createOscillator();
  wood.type = 'triangle';
  wood.frequency.setValueAtTime(280 * pitchFactor, when);
  wood.frequency.exponentialRampToValueAtTime(115 * pitchFactor, when + 0.055);
  const woodGain = ctx.createGain();
  woodGain.gain.setValueAtTime(gainPeak * 0.55, when);
  woodGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.06);
  wood.connect(woodGain);
  woodGain.connect(ctx.destination);
  wood.start(when);
  wood.stop(when + 0.065);
}

/** 合成柔和晶莹的魔法音符（用于抽骰、选骰、时间骰封存） */
function scheduleChimeTone(
  ctx: AudioContext,
  when: number,
  freq: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = 'sine',
): void {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, when);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.linearRampToValueAtTime(gainPeak, when + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(when);
  osc.stop(when + duration + 0.02);
}

/** 按住蓄力摇骰时的骰盅轻碰声 */
export function playDiceShakeRattle(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  scheduleResinClack(ctx, now, 0.09, 0.9 + Math.random() * 0.28);
  scheduleResinClack(ctx, now + 0.048, 0.065, 1.05 + Math.random() * 0.25);
}

/** 多颗骰子抛入丝绒木盘的连贯弹跳撞击声 */
export function playDiceTrayCast(enabled: boolean, diceCount: number): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const count = Math.max(1, Math.min(6, diceCount));
  for (let i = 0; i < count; i++) {
    const base = now + i * 0.085;
    const pitch = 0.88 + i * 0.08 + Math.random() * 0.1;
    // 主落盘撞击 + 2 次衰减弹跳 + 轻落定
    scheduleResinClack(ctx, base + 0.09, 0.16, pitch);
    scheduleResinClack(ctx, base + 0.27, 0.105, pitch * 1.06);
    scheduleResinClack(ctx, base + 0.43, 0.06, pitch * 1.12);
    scheduleResinClack(ctx, base + 0.56, 0.032, pitch * 1.18);
  }
}

/** 开局抽取四季骰池的奥术揭晓音效 */
export function playDicePoolDraw(enabled: boolean, stepIndex = 0): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const scale = [392.0, 493.88, 587.33, 739.99]; // G4, B4, D5, F#5
  const root = scale[stepIndex % scale.length]!;
  scheduleChimeTone(ctx, now, root, 0.32, 0.075, 'triangle');
  scheduleChimeTone(ctx, now + 0.06, root * 1.5, 0.36, 0.055, 'sine');
}

/** 从掷骰池挑选/拿起一颗骰子时的确认音效 */
export function playDicePickClaim(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  scheduleResinClack(ctx, now, 0.08, 1.25);
  scheduleChimeTone(ctx, now + 0.02, 523.25, 0.22, 0.065, 'sine'); // C5
  scheduleChimeTone(ctx, now + 0.085, 659.25, 0.28, 0.06, 'sine'); // E5
}

/** 最后剩余骰子封存为「时间骰」的钟摆回响 */
export function playTimeDieSeal(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  scheduleChimeTone(ctx, now, 329.63, 0.55, 0.075, 'triangle'); // E4
  scheduleChimeTone(ctx, now + 0.09, 493.88, 0.6, 0.065, 'sine'); // B4
  scheduleChimeTone(ctx, now + 0.19, 659.25, 0.7, 0.055, 'sine'); // E5
}

/** 时间骰推进预览中，每一格顺时针步进的轻脆钟表滴答音 */
export function playTimeTrackTick(enabled: boolean, stepIndex: number, isFinalStep = false): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes = [440.0, 523.25, 659.25, 783.99]; // A4, C5, E5, G5
  const freq = notes[Math.min(stepIndex, notes.length - 1)]!;
  scheduleChimeTone(ctx, now, freq, isFinalStep ? 0.34 : 0.16, isFinalStep ? 0.065 : 0.045, 'triangle');
  if (isFinalStep) {
    scheduleChimeTone(ctx, now + 0.04, freq * 1.25, 0.38, 0.04, 'sine');
  }
}

/** 轮到玩家掷骰或从池中选骰时的清脆奥术唤醒提示音（与普通认领音区隔，听觉一眼可辨） */
export function playDiceYourTurnChime(enabled: boolean, isLastPick = false): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  // 末位选骰（决定时间骰）使用三音上扬提示，常规选骰/掷骰使用清脆双音
  const notes = isLastPick ? [659.25, 880.0, 1174.66] : [587.33, 880.0];
  notes.forEach((freq, idx) => {
    const t0 = now + idx * 0.075;
    scheduleChimeTone(
      ctx,
      t0,
      freq,
      0.34,
      isLastPick ? 0.056 : 0.046,
      idx === notes.length - 1 ? 'triangle' : 'sine',
    );
  });
}

/** 扩展 2：命运之骰替换投掷与星辉落定音效（低沉星曜撞击 + 上扬命运和弦） */
export function playDestinyDieRoll(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  // 1. 命运星门开启低吟
  scheduleChimeTone(ctx, now, 220.0, 0.45, 0.055, 'triangle');
  scheduleChimeTone(ctx, now + 0.06, 329.63, 0.42, 0.045, 'sine');

  // 2. 重型曜石金骰翻滚撞击（3 次衰减弹跳）
  scheduleResinClack(ctx, now + 0.14, 0.19, 0.78);
  scheduleResinClack(ctx, now + 0.34, 0.13, 0.86);
  scheduleResinClack(ctx, now + 0.51, 0.08, 0.94);

  // 3. 落定瞬间的鎏金命运和弦
  scheduleChimeTone(ctx, now + 0.62, 523.25, 0.48, 0.065, 'triangle'); // C5
  scheduleChimeTone(ctx, now + 0.7, 659.25, 0.52, 0.055, 'sine'); // E5
  scheduleChimeTone(ctx, now + 0.78, 783.99, 0.62, 0.06, 'sine'); // G5
  scheduleChimeTone(ctx, now + 0.86, 1046.5, 0.72, 0.05, 'triangle'); // C6
}
