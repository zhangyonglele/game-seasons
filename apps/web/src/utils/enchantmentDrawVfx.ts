import type { GameState } from '@seasons/engine';
import {
  ALL_ENCHANTMENT_DEFINITIONS,
  EK_ENCHANTMENT_DEFINITIONS,
  POD_ENCHANTMENT_DEFINITIONS,
  getEnchantmentDefinition,
  type EnchantmentDefinition,
  type EnchantmentId,
} from '@seasons/game-data';
import type { ExpansionId } from '@seasons/protocol';
import { isPreludePhaseName } from './tournamentOpeningVfx';

export const ENCHANTMENT_DRAW_SETTLE_MS = 180;
export const ENCHANTMENT_RANDOM_DRAW_MS = 1040;
export const ENCHANTMENT_SPECIFIED_DRAW_MS = 320;
export const ENCHANTMENT_FLIP_MS = 580;
export const ENCHANTMENT_BURST_CLEANUP_MS = 1050;
export const ENCHANTMENT_SEAL_MS = 280;

export interface EnchantmentFanCardSpec {
  slotIndex: number;
  offsetX: number; // px
  offsetY: number; // px
  rotateDeg: number;
  isCenter: boolean;
}

/** 5 张扇形展开的暗置结界牌槽位（中央槽位为最终升起翻开的目标牌） */
export const ENCHANTMENT_FAN_CARDS: readonly EnchantmentFanCardSpec[] = [
  { slotIndex: 0, offsetX: -146, offsetY: 22, rotateDeg: -16, isCenter: false },
  { slotIndex: 1, offsetX: -74, offsetY: 6, rotateDeg: -8, isCenter: false },
  { slotIndex: 2, offsetX: 0, offsetY: -4, rotateDeg: 0, isCenter: true },
  { slotIndex: 3, offsetX: 74, offsetY: 6, rotateDeg: 8, isCenter: false },
  { slotIndex: 4, offsetX: 146, offsetY: 22, rotateDeg: 16, isCenter: false },
] as const;

/** 随机抽选阶段光束扫过 5 张暗置结界牌的确定性节拍序列（最终锁定中央槽位 2） */
export const ENCHANTMENT_SWEEP_SEQUENCE: readonly number[] = [0, 1, 2, 3, 4, 3, 2, 1, 2] as const;

export interface EnchantmentDrawPayload {
  id: string;
  enchantment: EnchantmentDefinition;
  mode: 'RANDOM' | 'SPECIFIED';
  poolCount: number;
  expansions: readonly ExpansionId[];
  isPreludePhase: boolean;
}

export interface EnchantmentParticleSpec {
  id: number;
  dx: number;
  dy: number;
  size: number;
  delayMs: number;
  durationMs: number;
  spinFrom: number;
  spinTo: number;
  tone: 'primary' | 'gold' | 'spark';
  opacity: number;
}

export function resolveEnchantmentPoolCount(expansions: readonly ExpansionId[]): number {
  const hasEk = expansions.includes('ENCHANTED_KINGDOM');
  const hasPod = expansions.includes('PATH_OF_DESTINY');
  if (hasEk && hasPod) return ALL_ENCHANTMENT_DEFINITIONS.length;
  if (hasPod) return POD_ENCHANTMENT_DEFINITIONS.length;
  if (hasEk) return EK_ENCHANTMENT_DEFINITIONS.length;
  return ALL_ENCHANTMENT_DEFINITIONS.length;
}

export function shouldShowEnchantmentDrawRitual(params: {
  enchantmentRevealDone: boolean;
  activeEnchantmentId: EnchantmentId | null;
  phase: GameState['phase'];
}): boolean {
  if (params.enchantmentRevealDone) return false;
  if (!params.activeEnchantmentId) return false;
  if (params.phase === 'GAME_OVER') return false;
  return true;
}

export function buildEnchantmentDrawPayload(
  state: {
    phase: GameState['phase'];
    board: Pick<GameState['board'], 'activeEnchantmentId'>;
    config: Pick<GameState['config'], 'enchantmentMode' | 'expansions'>;
  },
  id: string,
): EnchantmentDrawPayload | null {
  const enchantmentId = state.board.activeEnchantmentId;
  if (!enchantmentId) return null;

  const enchantment = getEnchantmentDefinition(enchantmentId);
  const mode: 'RANDOM' | 'SPECIFIED' =
    state.config.enchantmentMode === 'SPECIFIED' ? 'SPECIFIED' : 'RANDOM';
  const expansions = state.config.expansions ?? [];

  return {
    id,
    enchantment,
    mode,
    poolCount: resolveEnchantmentPoolCount(expansions),
    expansions,
    isPreludePhase: isPreludePhaseName(state.phase),
  };
}

/** 生成确定性、纯 GPU 合成的结界启封星辉粒子群（精简粒子数确保高分屏满帧） */
export function buildEnchantmentRevealParticles(
  seedNonce: number,
  count = 10,
): EnchantmentParticleSpec[] {
  const list: EnchantmentParticleSpec[] = [];
  for (let i = 0; i < count; i++) {
    const h1 = ((i * 37 + seedNonce * 19 + 11) % 97) / 97;
    const h2 = ((i * 53 + seedNonce * 29 + 23) % 89) / 89;
    const h3 = ((i * 67 + seedNonce * 31 + 41) % 83) / 83;
    const angle = (i / count) * Math.PI * 2 + (h1 - 0.5) * 0.36;
    const dist = 125 + h2 * 185;
    const tone: EnchantmentParticleSpec['tone'] =
      i % 3 === 0 ? 'gold' : i % 3 === 1 ? 'primary' : 'spark';
    list.push({
      id: i,
      dx: Math.round(Math.cos(angle) * dist),
      dy: Math.round(Math.sin(angle) * dist),
      size: Math.round(8 + h3 * 9),
      delayMs: Math.round(h1 * 140),
      durationMs: Math.round(780 + h2 * 360),
      spinFrom: Math.round((h1 - 0.5) * 90),
      spinTo: Math.round((h2 - 0.5) * 240 + 80),
      tone,
      opacity: Number((0.68 + h3 * 0.28).toFixed(2)),
    });
  }
  return list;
}
