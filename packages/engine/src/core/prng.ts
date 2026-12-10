/**
 * 可序列化 Mulberry32 确定性伪随机数生成器（PRNG）。
 * 所有随机操作均通过显式读写 state.rngState 完成，零 Math.random() 依赖，
 * 确保任意对局使用 initialSeed + CommandLog 可 100% 比特级复现。
 */
export interface RngHolder {
  rngState: number;
}

/**
 * 推进 Mulberry32 状态并返回 [0, 1) 区间浮点数。
 */
export function nextRandomFloat(holder: RngHolder): number {
  holder.rngState = (holder.rngState + 0x6d2b79f5) | 0;
  let t = holder.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * 返回 [0, maxExclusive) 区间的随机整数。
 */
export function nextRandomInt(holder: RngHolder, maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new RangeError(`maxExclusive must be a positive integer, got ${maxExclusive}`);
  }
  return Math.floor(nextRandomFloat(holder) * maxExclusive);
}

/**
 * 确定性 Fisher-Yates 原地洗牌。
 */
export function shuffleInPlace<T>(holder: RngHolder, items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = nextRandomInt(holder, i + 1);
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
  return items;
}

/**
 * 从数组中确定性不放回随机抽取 count 个元素（不修改原数组）。
 */
export function sampleWithoutReplacement<T>(
  holder: RngHolder,
  items: readonly T[],
  count: number,
): T[] {
  if (count < 0 || count > items.length) {
    throw new RangeError(`Cannot sample ${count} items from array of length ${items.length}`);
  }
  const copy = [...items];
  shuffleInPlace(holder, copy);
  return copy.slice(0, count);
}
