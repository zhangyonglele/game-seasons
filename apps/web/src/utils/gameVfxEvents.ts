import type { ElementType } from '@seasons/game-data';
import type { StructuredLogEntry } from '../adapters/GameClientAdapter';

export interface ParsedTransmuteVfxEvent {
  logId: number;
  playerId: string;
  energies: ElementType[];
  crystalsGained: number;
  source: string;
}

export interface ParsedSummonVfxEvent {
  logId: number;
  playerId: string;
  cardInstanceId: string;
  cardId: number;
  source: 'HAND' | 'FREE_EFFECT';
  paidEnergies: ElementType[];
  paidCrystals: number;
}

export interface ExtractedVfxBatch {
  /** 日志游标发生回退（撤销/重开），调用方应清空残留特效 */
  reset: boolean;
  nextLastLogId: number;
  transmutations: ParsedTransmuteVfxEvent[];
  summons: ParsedSummonVfxEvent[];
}

/**
 * 将本次增量日志解析为待播放的晶化与卡牌上场特效批次。
 * 纯函数设计，同时兼容本地热座、Bot 对局与联机 WebSocket 增量推送。
 */
export function extractNewVfxEvents(
  logs: readonly StructuredLogEntry[],
  lastProcessedLogId: number,
): ExtractedVfxBatch {
  const latestLogId = logs.length > 0 ? logs[logs.length - 1]!.id : 0;

  if (latestLogId < lastProcessedLogId) {
    return {
      reset: true,
      nextLastLogId: latestLogId,
      transmutations: [],
      summons: [],
    };
  }

  if (latestLogId === lastProcessedLogId) {
    return {
      reset: false,
      nextLastLogId: latestLogId,
      transmutations: [],
      summons: [],
    };
  }

  const transmutations: ParsedTransmuteVfxEvent[] = [];
  const summons: ParsedSummonVfxEvent[] = [];

  // 暂存紧邻在 CARD_SUMMONED 之前发射的费用扣除事件（key = `${playerId}:${cardId}`）
  const pendingPaidEnergies = new Map<string, ElementType[]>();
  const pendingPaidCrystals = new Map<string, number>();

  for (const entry of logs) {
    if (entry.id <= lastProcessedLogId) continue;
    const ev = entry.event;

    if (ev.type === 'ENERGY_LOST' && ev.reason.startsWith('SUMMON_COST_CARD_')) {
      const cardIdStr = ev.reason.slice('SUMMON_COST_CARD_'.length);
      const key = `${ev.playerId}:${cardIdStr}`;
      const existing = pendingPaidEnergies.get(key) ?? [];
      existing.push(...ev.energies);
      pendingPaidEnergies.set(key, existing);
      continue;
    }

    if (ev.type === 'CRYSTALS_CHANGED' && ev.delta < 0 && ev.source.startsWith('SUMMON_COST_CARD_')) {
      const cardIdStr = ev.source.slice('SUMMON_COST_CARD_'.length);
      const key = `${ev.playerId}:${cardIdStr}`;
      pendingPaidCrystals.set(key, (pendingPaidCrystals.get(key) ?? 0) + Math.abs(ev.delta));
      continue;
    }

    if (ev.type === 'ENERGY_TRANSMUTED') {
      if (ev.energies.length > 0) {
        transmutations.push({
          logId: entry.id,
          playerId: ev.playerId,
          energies: [...ev.energies],
          crystalsGained: ev.crystalsGained,
          source: ev.source,
        });
      }
      continue;
    }

    if (ev.type === 'CARD_SUMMONED') {
      const key = `${ev.playerId}:${ev.cardId}`;
      const paidEnergies = ev.source === 'HAND' ? (pendingPaidEnergies.get(key) ?? []) : [];
      const paidCrystals = ev.source === 'HAND' ? (pendingPaidCrystals.get(key) ?? 0) : 0;
      if (ev.source === 'HAND') {
        pendingPaidEnergies.delete(key);
        pendingPaidCrystals.delete(key);
      }
      summons.push({
        logId: entry.id,
        playerId: ev.playerId,
        cardInstanceId: ev.cardInstanceId,
        cardId: ev.cardId,
        source: ev.source,
        paidEnergies,
        paidCrystals,
      });
    }
  }

  return {
    reset: false,
    nextLastLogId: latestLogId,
    transmutations,
    summons,
  };
}

/**
 * 将晶化收益点数映射为适合同屏飞行的水晶碎片视觉数量（避免超高点数造成画面拥挤）。
 */
export function computeCrystalShardCount(crystalsGained: number): number {
  if (crystalsGained <= 0) return 0;
  if (crystalsGained <= 6) return crystalsGained;
  if (crystalsGained <= 12) return Math.min(9, 6 + Math.ceil((crystalsGained - 6) / 2));
  return Math.min(12, 9 + Math.ceil((crystalsGained - 12) / 5));
}
