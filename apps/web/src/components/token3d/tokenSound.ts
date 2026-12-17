import type { ElementType } from '@seasons/game-data';

/**
 * 四元素 3D 标记物盘玩程序化触感音效（纯 Web Audio API，零外部音频资源）。
 * 水：清澈琉璃水滴声；土：温润文玩玉石轻叩声；火：清脆锻金硬币嗡鸣；风：空灵银铃风声。
 */

let sharedCtx: AudioContext | null = null;
let cachedNoise: AudioBuffer | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!sharedCtx) sharedCtx = new Ctor();
    if (sharedCtx.state === 'suspended') void sharedCtx.resume();
    return sharedCtx;
  } catch {
    return null;
  }
}

function getNoise(ctx: AudioContext): AudioBuffer {
  if (cachedNoise && cachedNoise.sampleRate === ctx.sampleRate) return cachedNoise;
  const len = Math.floor(ctx.sampleRate * 0.18);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  cachedNoise = buf;
  return buf;
}

function playTone(
  ctx: AudioContext,
  when: number,
  freqStart: number,
  freqEnd: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = 'sine',
) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, when);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), when + duration);
  }
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.linearRampToValueAtTime(gainPeak, when + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(when);
  osc.stop(when + duration + 0.02);
}

function playFilteredNoise(
  ctx: AudioContext,
  when: number,
  freq: number,
  q: number,
  duration: number,
  gainPeak: number,
) {
  const src = ctx.createBufferSource();
  src.buffer = getNoise(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(freq, when);
  filter.Q.setValueAtTime(q, when);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.linearRampToValueAtTime(gainPeak, when + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(when);
  src.stop(when + duration + 0.02);
}

/** 轻点/弹一下元素标记物的专属触感音 */
export function playTokenTapSound(enabled: boolean, element: ElementType): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const jitter = 0.96 + Math.random() * 0.08;

  if (element === 'water') {
    // 琉璃水滴上扬清音
    playTone(ctx, now, 620 * jitter, 1180 * jitter, 0.14, 0.065, 'sine');
    playTone(ctx, now + 0.015, 1320 * jitter, 1580 * jitter, 0.16, 0.032, 'triangle');
  } else if (element === 'earth') {
    // 文玩石章/玉石温润轻叩
    playFilteredNoise(ctx, now, 1150 * jitter, 3.2, 0.055, 0.09);
    playTone(ctx, now, 320 * jitter, 155 * jitter, 0.075, 0.07, 'triangle');
  } else if (element === 'fire') {
    // 锻金硬币清脆泛音
    playTone(ctx, now, 1480 * jitter, 1465 * jitter, 0.24, 0.048, 'sine');
    playTone(ctx, now, 2220 * jitter, 2205 * jitter, 0.18, 0.03, 'triangle');
    playFilteredNoise(ctx, now, 3200 * jitter, 4.5, 0.035, 0.05);
  } else {
    // 空灵银铃微振
    playTone(ctx, now, 1046.5 * jitter, 1054 * jitter, 0.28, 0.042, 'sine');
    playTone(ctx, now + 0.02, 1567.98 * jitter, 1575 * jitter, 0.3, 0.028, 'sine');
  }
}

/** 拨转/甩转标记物时的轻巧起转音效 */
export function playTokenFlickSound(enabled: boolean, element: ElementType): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  const baseFreq =
    element === 'water' ? 860 : element === 'earth' ? 520 : element === 'fire' ? 1120 : 1280;
  playFilteredNoise(ctx, now, baseFreq * 1.4, 2.0, 0.1, 0.05);
  playTone(ctx, now, baseFreq * 0.78, baseFreq * 1.15, 0.13, 0.036, 'triangle');
}

/** 抛翻硬币（Coin Flip）起抛 + 落地接住双段音效 */
export function playTokenFlipSound(enabled: boolean, element: ElementType): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  // 起抛清脆弹指音
  const ringFreq =
    element === 'water' ? 1320 : element === 'earth' ? 680 : element === 'fire' ? 1760 : 1568;
  playTone(ctx, now, ringFreq, ringFreq * 1.04, 0.26, 0.052, 'sine');
  playTone(ctx, now + 0.01, ringFreq * 1.5, ringFreq * 1.48, 0.2, 0.026, 'triangle');

  // 约 640ms 后落手接住轻响
  const landAt = now + 0.64;
  playFilteredNoise(ctx, landAt, 1300, 2.6, 0.06, 0.075);
  playTone(ctx, landAt, 310, 140, 0.07, 0.055, 'triangle');
}
