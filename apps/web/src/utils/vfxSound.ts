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

/** 季节骰 / 命运之骰产出阶段 1：骰面觉醒释放能量/水晶/星辰/命运点的清朗起飞音 */
export function playDiceResourceBurst(
  enabled: boolean,
  kind: 'MANDATORY' | 'STAR' | 'DESTINY',
  isOpponent = false,
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.45 : 1.0;

  // 轻盈魔法释放气感
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(
    kind === 'STAR' ? 1100 : kind === 'DESTINY' ? 920 : 720,
    now,
  );
  filter.frequency.exponentialRampToValueAtTime(
    kind === 'STAR' ? 2800 : kind === 'DESTINY' ? 2600 : 2100,
    now + 0.22,
  );
  filter.Q.setValueAtTime(2.0, now);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now);
  nGain.gain.linearRampToValueAtTime(0.045 * vol, now + 0.04);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
  noise.connect(filter);
  filter.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.26);

  // 骰面激发上扬音簇
  const notes =
    kind === 'STAR'
      ? [587.33, 880.0, 1174.66]
      : kind === 'DESTINY'
        ? [523.25, 659.25, 783.99, 1046.5]
        : [493.88, 659.25, 783.99];
  notes.forEach((freq, idx) => {
    playTone(
      ctx,
      now + idx * 0.032,
      freq,
      freq * 1.06,
      0.26,
      (0.038 - idx * 0.005) * vol,
      kind === 'DESTINY' && idx % 2 === 1 ? 'triangle' : 'sine',
    );
  });
}

const ELEMENT_LAND_BASE_FREQ: Record<'water' | 'earth' | 'fire' | 'air', number> = {
  water: 659.25, // E5 - 清澈水滴
  earth: 440.0, // A4 - 温润共鸣
  fire: 587.33, // D5 - 明亮跃动
  air: 783.99, // G5 - 空灵风铃
};

/** 季节骰产出阶段 2：单枚元素球落入储备槽的清脆入槽音 */
export function playEnergySlotLand(
  enabled: boolean,
  element: 'water' | 'earth' | 'fire' | 'air',
  index: number,
  isOpponent = false,
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.42 : 1.0;
  const base = ELEMENT_LAND_BASE_FREQ[element] * (index > 0 ? 1.12246 : 1); // 第二枚抬高全音形成双音阶
  playTone(ctx, now, base, base * 1.03, 0.24, 0.048 * vol, 'sine');
  playTone(ctx, now, base * 2, base * 2.02, 0.14, 0.016 * vol, 'triangle');
}

/** 季节骰星辰落地：召唤等级 +1 时的清脆炽金和弦 */
export function playSummonStarLand(enabled: boolean, isOpponent = false): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.45 : 1.0;
  const chord = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
  chord.forEach((freq, idx) => {
    playTone(
      ctx,
      now + idx * 0.028,
      freq,
      freq * 1.01,
      0.34,
      (0.044 - idx * 0.005) * vol,
      idx % 2 === 0 ? 'sine' : 'triangle',
    );
  });
}

/** 命运之骰产出：单颗命运星辉落入命运点徽章的星曜铃音 */
export function playDestinyPointLand(enabled: boolean, index: number, isOpponent = false): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.42 : 1.0;
  const notes = [783.99, 987.77, 1174.66, 1567.98]; // G5 B5 D6 G6
  const freq = notes[index % notes.length]!;
  playTone(ctx, now, freq, freq * 1.015, 0.28, 0.042 * vol, 'sine');
  playTone(ctx, now + 0.015, freq * 1.5, freq * 1.515, 0.16, 0.014 * vol, 'triangle');
}

/** 选骰落槽定格声：树脂骰子轻盈稳稳落入个人骰槽的触感共鸣 */
export function playDiePickLand(enabled: boolean, isOpponent = false): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.45 : 1.0;

  // 1. 骰子落入木/石质骰槽的清脆短促触击
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1650, now);
  bp.Q.setValueAtTime(2.4, now);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now);
  nGain.gain.linearRampToValueAtTime(0.062 * vol, now + 0.005);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.068);
  noise.connect(bp);
  bp.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.08);

  // 2. 低频稳重落座回响 + 高频微光锁定音
  playTone(ctx, now, 240, 125, 0.095, 0.065 * vol, 'triangle');
  playTone(ctx, now + 0.015, 783.99, 1046.5, 0.24, 0.036 * vol, 'sine');
}

/** 四季迭代与跨年氛围音效：依目标季节呈现晶霜/春风/盛夏/秋暮不同调式，跨年叠加辉金礼钟 */
export function playSeasonTransitionSound(
  enabled: boolean,
  toSeason: 'winter' | 'spring' | 'summer' | 'autumn',
  options?: { yearChanged?: boolean; isBackward?: boolean },
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const isYearChanged = Boolean(options?.yearChanged);
  const isBackward = Boolean(options?.isBackward);

  // 1. 季节流转风息扫频
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  const breezeMap: Record<'winter' | 'spring' | 'summer' | 'autumn', [number, number, number]> = {
    winter: [1200, 2600, 2.8],
    spring: [560, 1750, 2.0],
    summer: [420, 1280, 1.7],
    autumn: [980, 480, 2.2],
  };
  const [rawStart, rawEnd, qVal] = breezeMap[toSeason];
  const fStart = isBackward ? rawEnd : rawStart;
  const fEnd = isBackward ? rawStart : rawEnd;
  filter.frequency.setValueAtTime(fStart, now);
  filter.frequency.exponentialRampToValueAtTime(Math.max(120, fEnd), now + 0.44);
  filter.Q.setValueAtTime(qVal, now);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now);
  nGain.gain.linearRampToValueAtTime(0.042, now + 0.14);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
  noise.connect(filter);
  filter.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.5);

  // 2. 四季专属乐句风铃/和弦
  const motifMap: Record<
    'winter' | 'spring' | 'summer' | 'autumn',
    { notes: number[]; wave: OscillatorType; step: number; dur: number }
  > = {
    winter: {
      notes: [783.99, 1046.5, 1174.66, 1567.98], // G5 C6 D6 G6 霜晶钟声
      wave: 'sine',
      step: 0.068,
      dur: 0.56,
    },
    spring: {
      notes: [523.25, 659.25, 783.99, 987.77, 1046.5], // C5 E5 G5 B5 C6 轻盈竖琴琶音
      wave: 'sine',
      step: 0.056,
      dur: 0.46,
    },
    summer: {
      notes: [440.0, 554.37, 659.25, 880.0], // A4 C#5 E5 A5 炽暖大三和弦
      wave: 'triangle',
      step: 0.052,
      dur: 0.52,
    },
    autumn: {
      notes: [587.33, 523.25, 440.0, 392.0, 523.25], // D5 C5 A4 G4 C5 悠远暮风铃
      wave: 'sine',
      step: 0.064,
      dur: 0.54,
    },
  };

  const motif = motifMap[toSeason];
  const notes = isBackward ? [...motif.notes].reverse() : motif.notes;
  notes.forEach((freq, idx) => {
    const startAt = now + 0.04 + idx * motif.step;
    playTone(ctx, startAt, freq, freq * 1.006, motif.dur, 0.036 - idx * 0.003, motif.wave);
    // 叠加轻微八度/五度泛音提升清透感
    playTone(ctx, startAt, freq * 2, freq * 2.008, motif.dur * 0.55, 0.011, 'sine');
  });

  // 3. 若同时跨年（进入第 2/3 年解锁藏书），额外叠加辉煌年轮共鸣
  if (isYearChanged) {
    const yearBellAt = now + 0.24;
    playTone(ctx, yearBellAt, 261.63, 261.63, 0.78, 0.048, 'triangle'); // C4 浑厚年轮底音
    [523.25, 783.99, 1046.5, 1318.51].forEach((freq, idx) => {
      playTone(ctx, yearBellAt + idx * 0.04, freq, freq * 1.005, 0.68, 0.032 - idx * 0.004, 'sine');
    });
  }
}

/** 能量转化/元素转换音效：棱镜折射扫频 + 明亮调性跃迁（风元素叠加清脆旋风） */
export function playEnergyConvertSound(
  enabled: boolean,
  kind: 'EXCHANGE' | 'MIRROR' | 'AIR_ELEMENTAL' | 'CONTAINER_LOAD' | 'CONTAINER_BURST',
  isOpponent = false,
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.48 : 1.0;

  // 流动风噪扫频
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  const isWind = kind === 'AIR_ELEMENTAL';
  filter.frequency.setValueAtTime(isWind ? 900 : 520, now);
  filter.frequency.exponentialRampToValueAtTime(isWind ? 2800 : 1900, now + 0.34);
  filter.Q.setValueAtTime(isWind ? 3.2 : 2.1, now);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now);
  nGain.gain.linearRampToValueAtTime((isWind ? 0.062 : 0.046) * vol, now + 0.07);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
  noise.connect(filter);
  filter.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.4);

  if (kind === 'CONTAINER_LOAD') {
    playTone(ctx, now, 392.0, 523.25, 0.24, 0.042 * vol, 'sine');
    playTone(ctx, now + 0.08, 523.25, 659.25, 0.22, 0.032 * vol, 'triangle');
    return;
  }

  if (kind === 'CONTAINER_BURST') {
    const burstChord = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    burstChord.forEach((f, idx) => {
      playTone(ctx, now + idx * 0.028, f, f * 1.03, 0.4, (0.046 - idx * 0.005) * vol, 'sine');
    });
    return;
  }

  // 转化和弦：先收束后绽放
  const motif =
    kind === 'AIR_ELEMENTAL'
      ? [659.25, 783.99, 987.77, 1318.51]
      : kind === 'MIRROR'
        ? [587.33, 739.99, 880.0, 1174.66]
        : [440.0, 554.37, 659.25, 880.0];
  motif.forEach((freq, idx) => {
    playTone(ctx, now + idx * 0.045, freq, freq * 1.04, 0.3, (0.04 - idx * 0.004) * vol, 'sine');
    playTone(ctx, now + idx * 0.045, freq * 2, freq * 2.02, 0.16, 0.012 * vol, 'triangle');
  });
}

/** 能量移除/弃置音效：元素消散的下行风铃与散逸气感（清库/献祭更厚重） */
export function playEnergyRemoveSound(
  enabled: boolean,
  isCurseWipe = false,
  isOpponent = false,
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.45 : 1.0;

  // 下行消散气噪
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(isCurseWipe ? 1750 : 1350, now);
  filter.frequency.exponentialRampToValueAtTime(isCurseWipe ? 260 : 380, now + 0.34);
  filter.Q.setValueAtTime(1.8, now);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now);
  nGain.gain.linearRampToValueAtTime((isCurseWipe ? 0.068 : 0.045) * vol, now + 0.04);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
  noise.connect(filter);
  filter.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.38);

  // 下行散逸音簇
  const notes = isCurseWipe ? [523.25, 415.3, 311.13, 233.08] : [587.33, 493.88, 392.0];
  notes.forEach((freq, idx) => {
    playTone(
      ctx,
      now + idx * 0.05,
      freq,
      freq * 0.9,
      0.26,
      (0.04 - idx * 0.006) * vol,
      isCurseWipe ? 'triangle' : 'sine',
    );
  });
}

/** 水晶消耗/扣除/受击碎裂音效：清脆晶裂瞬态 + 沉降和音 */
export function playCrystalLossSound(
  enabled: boolean,
  lossKind: 'PAYMENT' | 'ATTACK' | 'CURSE',
  isOpponent = false,
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.46 : 1.0;

  // 高频晶裂瞬态（攻击/诅咒更尖锐）
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(lossKind === 'PAYMENT' ? 2400 : 3200, now);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now);
  nGain.gain.linearRampToValueAtTime((lossKind === 'PAYMENT' ? 0.036 : 0.06) * vol, now + 0.008);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
  noise.connect(hp);
  hp.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.16);

  if (lossKind === 'PAYMENT') {
    // 支付消耗：短促收敛双音
    playTone(ctx, now, 783.99, 622.25, 0.18, 0.038 * vol, 'sine');
    playTone(ctx, now + 0.055, 622.25, 493.88, 0.2, 0.03 * vol, 'triangle');
    return;
  }

  // 攻击/诅咒扣除：明显沉降小调晶裂感
  playTone(ctx, now, 185, 92, 0.18, 0.065 * vol, 'triangle');
  const notes = lossKind === 'CURSE' ? [554.37, 466.16, 369.99] : [698.46, 554.37, 415.3];
  notes.forEach((freq, idx) => {
    playTone(ctx, now + idx * 0.042, freq, freq * 0.92, 0.24, (0.042 - idx * 0.006) * vol, 'sine');
  });
}

/** 水晶汲取/偷取启动音效：尖锐奥术虹吸拖尾 */
export function playCrystalSiphonSound(enabled: boolean, isOpponent = false): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.5 : 1.0;

  // 汲取拉扯扫频
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1900, now);
  bp.frequency.exponentialRampToValueAtTime(620, now + 0.16);
  bp.frequency.exponentialRampToValueAtTime(2200, now + 0.42);
  bp.Q.setValueAtTime(2.6, now);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now);
  nGain.gain.linearRampToValueAtTime(0.055 * vol, now + 0.05);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);
  noise.connect(bp);
  bp.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.46);

  playTone(ctx, now, 659.25, 493.88, 0.16, 0.04 * vol, 'triangle');
  playTone(ctx, now + 0.12, 587.33, 987.77, 0.28, 0.036 * vol, 'sine');
}

/** 卡牌效果直接给予水晶的起飞晶鸣 */
export function playCardCrystalBurstSound(enabled: boolean, isOpponent = false): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = isOpponent ? 0.45 : 1.0;
  const notes = [659.25, 880.0, 1108.73];
  notes.forEach((freq, idx) => {
    playTone(ctx, now + idx * 0.032, freq, freq * 1.03, 0.26, (0.038 - idx * 0.005) * vol, 'sine');
  });
}

/** 轮到本人进入个人行动回合或需立即响应跨回合强制中断时的奥术唤醒提示音 */
export function playActionYourTurnChime(
  enabled: boolean,
  variant: 'turn' | 'last_turn' | 'interrupt' = 'turn',
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  // 常规个人回合：温暖明快的三音上扬琶音（C5-E5-G5），与选骰双音与轮抽铃声自然区隔
  // 末位行动：叠加高八度清亮收尾（D5-F#5-A5-D6）
  // 跨回合强制中断：清脆紧凑双连急醒（A5-E5-A5）
  const notes =
    variant === 'interrupt'
      ? [783.99, 1046.5, 1318.51]
      : variant === 'last_turn'
        ? [587.33, 739.99, 880.0, 1174.66]
        : [523.25, 659.25, 783.99];
  const stepSec = variant === 'interrupt' ? 0.068 : 0.072;
  const peak = variant === 'interrupt' ? 0.056 : variant === 'last_turn' ? 0.05 : 0.046;

  notes.forEach((freq, idx) => {
    const t0 = now + idx * stepSec;
    playTone(
      ctx,
      t0,
      freq,
      freq * 1.005,
      0.34,
      peak,
      idx === notes.length - 1 ? 'triangle' : 'sine',
    );
  });
}

/** 终局结算飞分波次起飞音：轻柔上扬的奥术星芒扫音 */
export function playSettlementWaveLaunch(enabled: boolean, isPenalty = false): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  if (isPenalty) {
    playTone(ctx, now, 349.23, 246.94, 0.22, 0.032, 'triangle');
    playTone(ctx, now + 0.05, 293.66, 207.65, 0.22, 0.024, 'sine');
    return;
  }

  playTone(ctx, now, 440.0, 659.25, 0.2, 0.028, 'sine');
  playTone(ctx, now + 0.045, 554.37, 880.0, 0.22, 0.022, 'triangle');
}

/** 终局结算飞分抵达记分板音效：随波次逐级升高的晶莹钟鸣，罚分则呈沉稳低鸣 */
export function playSettlementWaveImpact(
  enabled: boolean,
  waveIndex: number,
  isPenalty = false,
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  if (isPenalty) {
    playTone(ctx, now, 220.0, 146.83, 0.28, 0.048, 'triangle');
    playTone(ctx, now + 0.035, 311.13, 261.63, 0.24, 0.028, 'sine');
    return;
  }

  // 五声大调递升音阶（C5 -> D5 -> E5 -> G5 -> A5 -> C6），逐波推高仪式张力
  const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
  const root = scale[Math.min(waveIndex, scale.length - 1)]!;
  playTone(ctx, now, root, root * 1.004, 0.34, 0.048, 'sine');
  playTone(ctx, now + 0.04, root * 1.25, root * 1.256, 0.3, 0.034, 'triangle');
  playTone(ctx, now + 0.085, root * 1.5, root * 1.508, 0.36, 0.028, 'sine');
}

/** 终局大法师加冕胜利礼乐：多层共鸣和弦琶音与辉煌尾韵 */
export function playVictoryFanfare(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  // 低音暖垫（C4 + G4）
  playTone(ctx, now, 261.63, 261.63, 1.35, 0.042, 'triangle');
  playTone(ctx, now + 0.04, 392.0, 392.0, 1.3, 0.034, 'sine');

  // 上行加冕号角琶音（C5 -> E5 -> G5 -> B5 -> C6 -> E6 -> G6）
  const fanfare = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51, 1567.98];
  fanfare.forEach((freq, idx) => {
    const t = now + idx * 0.072;
    const isPeak = idx >= fanfare.length - 2;
    playTone(ctx, t, freq, freq * 1.003, isPeak ? 1.15 : 0.55, isPeak ? 0.048 : 0.04, 'sine');
    playTone(ctx, t + 0.012, freq * 1.5, freq * 1.504, 0.38, 0.015, 'triangle');
  });
}

/** 终局临近 / 最终回合青铜钟鸣提示音（庄重清越，提醒玩家把握最后决胜轮） */
export function playEndgameWarningChime(enabled: boolean, isFinalRound: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  // 最终回合：双响庄重古钟（D4 + A4 -> D5）；下轮终局预警：清亮单钟（E4 + B4）
  const strikes = isFinalRound
    ? [
        { offset: 0, fundamental: 293.66, overtone: 587.33 },
        { offset: 0.24, fundamental: 329.63, overtone: 659.25 },
      ]
    : [{ offset: 0, fundamental: 329.63, overtone: 493.88 }];

  strikes.forEach(({ offset, fundamental, overtone }) => {
    const t = now + offset;
    playTone(ctx, t, fundamental, fundamental * 0.996, 0.85, 0.048, 'triangle');
    playTone(ctx, t + 0.01, overtone, overtone * 1.002, 0.72, 0.032, 'sine');
    playTone(ctx, t + 0.015, overtone * 2, overtone * 2.004, 0.36, 0.014, 'sine');
  });
}

/** 序章封缄 → 西迪特锦标赛正式启幕的仪式感音景（三册封印序曲 + 星盘展开清亮琶音） */
export function playTournamentOpeningSound(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  // 1. 柔和奥术帷幕风息扫频（丝滑衔接序章锁定音效）
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(420, now + 0.04);
  bp.frequency.exponentialRampToValueAtTime(1950, now + 0.48);
  bp.Q.setValueAtTime(2.0, now + 0.04);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now + 0.04);
  nGain.gain.linearRampToValueAtTime(0.038, now + 0.22);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
  noise.connect(bp);
  bp.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now + 0.04);
  noise.stop(now + 0.52);

  // 2. 温暖低音织体（D3 + A3）托住启幕氛围
  playTone(ctx, now + 0.08, 146.83, 146.83, 1.35, 0.036, 'triangle');
  playTone(ctx, now + 0.12, 220.0, 220.0, 1.25, 0.026, 'sine');

  // 3. 三年藏书依次落印的三声清越印记音（与 第 I / II / III 年印记卡同步）
  const sealNotes = [587.33, 739.99, 880.0]; // D5, F#5, A5
  sealNotes.forEach((freq, idx) => {
    const t = now + 0.14 + idx * 0.095;
    playTone(ctx, t, freq, freq * 1.008, 0.34, 0.032, 'sine');
    playTone(ctx, t + 0.01, freq * 1.5, freq * 1.505, 0.2, 0.012, 'triangle');
  });

  // 4. 锦标赛启幕星盘绽放琶音（D5 -> F#5 -> A5 -> D6 -> F#6）
  const fanfareStart = now + 0.52;
  const fanfare = [587.33, 739.99, 880.0, 1174.66, 1479.98];
  fanfare.forEach((freq, idx) => {
    const t = fanfareStart + idx * 0.064;
    const isPeak = idx >= fanfare.length - 2;
    playTone(ctx, t, freq, freq * 1.004, isPeak ? 0.92 : 0.48, isPeak ? 0.04 : 0.034, 'sine');
    if (isPeak) {
      playTone(ctx, t + 0.015, freq * 0.5, freq * 0.5, 0.78, 0.022, 'triangle');
    }
  });
}

/** 藏书 II / III 封存流光落入藏书扣时的轻盈落锁音 */
export function playLibrarySealLand(enabled: boolean, year: 2 | 3): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const root = year === 2 ? 659.25 : 783.99; // E5 or G5
  playTone(ctx, now, root, root * 1.01, 0.26, 0.034, 'sine');
  playTone(ctx, now + 0.025, root * 1.5, root * 1.51, 0.18, 0.014, 'triangle');
}

/** 扩展开局抽取全局结界：光束扫过暗牌时的清脆奥术拨弦音 */
export function playEnchantmentShuffleTick(enabled: boolean, stepIndex: number): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const scale = [392.0, 440.0, 493.88, 587.33, 659.25]; // G4 A4 B4 D5 E5
  const freq = scale[stepIndex % scale.length]!;
  playTone(ctx, now, freq, freq * 1.015, 0.085, 0.022, 'triangle');
  playTone(ctx, now + 0.008, freq * 2, freq * 2.02, 0.055, 0.009, 'sine');
}

/** 扩展开局全局结界 3D 翻开瞬间的星辉和弦（一扩偏空灵紫金，二扩偏庄重命运钟韵） */
export function playEnchantmentRevealChime(
  enabled: boolean,
  expansionSet: 'ENCHANTED_KINGDOM' | 'PATH_OF_DESTINY',
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  // 柔和风息扫频呼应翻牌星辉
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(520, now);
  bp.frequency.exponentialRampToValueAtTime(2200, now + 0.34);
  bp.Q.setValueAtTime(2.2, now);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now);
  nGain.gain.linearRampToValueAtTime(0.032, now + 0.12);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
  noise.connect(bp);
  bp.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.38);

  const chord =
    expansionSet === 'PATH_OF_DESTINY'
      ? [293.66, 440.0, 587.33, 739.99, 1174.66] // D4 A4 D5 F#5 D6
      : [329.63, 493.88, 659.25, 830.61, 1318.51]; // E4 B4 E5 G#5 E6

  chord.forEach((freq, idx) => {
    const t = now + 0.06 + idx * 0.048;
    const isTop = idx >= chord.length - 2;
    playTone(ctx, t, freq, freq * 1.004, isTop ? 0.86 : 0.62, isTop ? 0.034 : 0.028, 'sine');
    if (idx === 0) {
      playTone(ctx, t, freq * 0.5, freq * 0.5, 0.92, 0.026, 'triangle');
    }
  });
}

/** 玩家确认铭记结界、收入顶部结界条时的轻盈封缄音 */
export function playEnchantmentSealSound(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  playTone(ctx, now, 587.33, 880.0, 0.18, 0.026, 'sine');
  playTone(ctx, now + 0.04, 880.0, 1174.66, 0.22, 0.02, 'triangle');
}

/** 扩展开局暗抽 3 枚个人能力标记时的轻盈滑出音 */
export function playTokenDrawSlide(enabled: boolean, index: number): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const base = 360 + index * 48;
  playTone(ctx, now, base, base * 1.18, 0.095, 0.018, 'triangle');
}

/** 个人能力标记依次 3D 翻开时的三连升调星辉提示音 */
export function playTokenFlipReveal(enabled: boolean, index: number): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const triad = [523.25, 659.25, 783.99]; // C5 E5 G5
  const freq = triad[index % triad.length]!;
  playTone(ctx, now, freq, freq * 1.006, 0.34, 0.03, 'sine');
  playTone(ctx, now + 0.018, freq * 1.5, freq * 1.506, 0.22, 0.014, 'triangle');
}
