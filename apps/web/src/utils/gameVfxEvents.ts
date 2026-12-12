import type { ElementType, Season } from '@seasons/game-data';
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

export interface ParsedDiceResourceVfxEvent {
  logId: number;
  playerId: string;
  dieId: string;
  kind: 'MANDATORY' | 'STAR';
  energies: ElementType[];
  crystals: number;
  summonGauge: number;
}

export interface ParsedDiePickVfxEvent {
  logId: number;
  playerId: string;
  dieId: string;
}

export interface ParsedSeasonTrackMoveVfxEvent {
  logId: number;
  fromYear: 1 | 2 | 3;
  fromMonth: number;
  toYear: 1 | 2 | 3;
  toMonth: number;
  steps: number;
  source: string;
}

export interface ParsedSeasonTransitionVfxEvent {
  logId: number;
  fromSeason: Season;
  toSeason: Season;
  fromYear: 1 | 2 | 3;
  toYear: 1 | 2 | 3;
  fromMonth?: number;
  toMonth?: number;
  steps?: number;
  source?: string;
  yearChanged: boolean;
  unlockedLibraryYear: 2 | 3 | null;
}

export interface ExtractedVfxBatch {
  /** 日志游标发生回退（撤销/重开），调用方应清空残留特效 */
  reset: boolean;
  nextLastLogId: number;
  transmutations: ParsedTransmuteVfxEvent[];
  summons: ParsedSummonVfxEvent[];
  diceResources: ParsedDiceResourceVfxEvent[];
  diePicks: ParsedDiePickVfxEvent[];
  seasonTrackMoves: ParsedSeasonTrackMoveVfxEvent[];
  seasonTransitions: ParsedSeasonTransitionVfxEvent[];
}

const SEASON_DIE_STAR_PREFIX = 'SEASON_DIE_STAR_';
const SEASON_DIE_PREFIX = 'SEASON_DIE_';

/**
 * 将本次增量日志解析为待播放的晶化、卡牌上场与季节骰资源获取特效批次。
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
      diceResources: [],
      diePicks: [],
      seasonTrackMoves: [],
      seasonTransitions: [],
    };
  }

  if (latestLogId === lastProcessedLogId) {
    return {
      reset: false,
      nextLastLogId: latestLogId,
      transmutations: [],
      summons: [],
      diceResources: [],
      diePicks: [],
      seasonTrackMoves: [],
      seasonTransitions: [],
    };
  }

  const transmutations: ParsedTransmuteVfxEvent[] = [];
  const summons: ParsedSummonVfxEvent[] = [];
  const diceResources: ParsedDiceResourceVfxEvent[] = [];
  const diePicks: ParsedDiePickVfxEvent[] = [];
  const seasonTrackMoves: ParsedSeasonTrackMoveVfxEvent[] = [];
  const seasonTransitions: ParsedSeasonTransitionVfxEvent[] = [];

  let lastTrackMove: ParsedSeasonTrackMoveVfxEvent | null = null;
  let lastSeasonTransition: ParsedSeasonTransitionVfxEvent | null = null;

  // 合并同一次回合开始结算中同一玩家同一颗季节骰产出的水晶与能量（CRYSTALS_CHANGED + ENERGY_GAINED）
  const mandatoryDiceMap = new Map<string, ParsedDiceResourceVfxEvent>();
  const getOrCreateMandatoryDice = (
    logId: number,
    playerId: string,
    dieId: string,
  ): ParsedDiceResourceVfxEvent => {
    const key = `${playerId}:${dieId}`;
    const existing = mandatoryDiceMap.get(key);
    if (existing) {
      existing.logId = logId;
      return existing;
    }
    const created: ParsedDiceResourceVfxEvent = {
      logId,
      playerId,
      dieId,
      kind: 'MANDATORY',
      energies: [],
      crystals: 0,
      summonGauge: 0,
    };
    mandatoryDiceMap.set(key, created);
    diceResources.push(created);
    return created;
  };

  // 暂存紧邻在 CARD_SUMMONED 之前发射的费用扣除事件（key = `${playerId}:${cardId}`）
  const pendingPaidEnergies = new Map<string, ElementType[]>();
  const pendingPaidCrystals = new Map<string, number>();

  for (const entry of logs) {
    if (entry.id <= lastProcessedLogId) continue;
    const ev = entry.event;

    if (ev.type === 'DIE_PICKED') {
      diePicks.push({
        logId: entry.id,
        playerId: ev.playerId,
        dieId: ev.dieId,
      });
      continue;
    }

    if (ev.type === 'SEASON_TRACK_MOVED') {
      const move: ParsedSeasonTrackMoveVfxEvent = {
        logId: entry.id,
        fromYear: ev.fromYear as 1 | 2 | 3,
        fromMonth: ev.fromMonth,
        toYear: ev.toYear as 1 | 2 | 3,
        toMonth: ev.toMonth,
        steps: ev.steps,
        source: ev.source,
      };
      seasonTrackMoves.push(move);
      lastTrackMove = move;
      continue;
    }

    if (ev.type === 'SEASON_CHANGED') {
      const transition: ParsedSeasonTransitionVfxEvent = {
        logId: entry.id,
        fromSeason: ev.fromSeason,
        toSeason: ev.toSeason,
        fromYear: lastTrackMove?.fromYear ?? (entry.year as 1 | 2 | 3),
        toYear: lastTrackMove?.toYear ?? (entry.year as 1 | 2 | 3),
        fromMonth: lastTrackMove?.fromMonth,
        toMonth: lastTrackMove?.toMonth,
        steps: lastTrackMove?.steps,
        source: lastTrackMove?.source,
        yearChanged: false,
        unlockedLibraryYear: null,
      };
      seasonTransitions.push(transition);
      lastSeasonTransition = transition;
      lastTrackMove = null;
      continue;
    }

    if (ev.type === 'YEAR_CHANGED') {
      const unlockedLibraryYear = ev.toYear === 2 || ev.toYear === 3 ? ev.toYear : null;
      if (lastSeasonTransition && !lastSeasonTransition.yearChanged) {
        lastSeasonTransition.logId = entry.id;
        lastSeasonTransition.fromYear = ev.fromYear as 1 | 2 | 3;
        lastSeasonTransition.toYear = ev.toYear as 1 | 2 | 3;
        lastSeasonTransition.yearChanged = true;
        lastSeasonTransition.unlockedLibraryYear = unlockedLibraryYear;
      } else {
        const transition: ParsedSeasonTransitionVfxEvent = {
          logId: entry.id,
          fromSeason: 'autumn',
          toSeason: entry.season,
          fromYear: ev.fromYear as 1 | 2 | 3,
          toYear: ev.toYear as 1 | 2 | 3,
          yearChanged: true,
          unlockedLibraryYear,
        };
        seasonTransitions.push(transition);
        lastSeasonTransition = transition;
      }
      continue;
    }

    if (
      ev.type === 'CRYSTALS_CHANGED' &&
      ev.delta > 0 &&
      ev.source.startsWith(SEASON_DIE_PREFIX) &&
      !ev.source.startsWith(SEASON_DIE_STAR_PREFIX)
    ) {
      const dieId = ev.source.slice(SEASON_DIE_PREFIX.length);
      const item = getOrCreateMandatoryDice(entry.id, ev.playerId, dieId);
      item.crystals += ev.delta;
      continue;
    }

    if (
      ev.type === 'ENERGY_GAINED' &&
      ev.target === 'RESERVE' &&
      ev.energies.length > 0 &&
      ev.source.startsWith(SEASON_DIE_PREFIX) &&
      !ev.source.startsWith(SEASON_DIE_STAR_PREFIX)
    ) {
      const dieId = ev.source.slice(SEASON_DIE_PREFIX.length);
      const item = getOrCreateMandatoryDice(entry.id, ev.playerId, dieId);
      item.energies.push(...ev.energies);
      continue;
    }

    if (
      ev.type === 'SUMMONING_GAUGE_CHANGED' &&
      ev.delta > 0 &&
      ev.source.startsWith(SEASON_DIE_STAR_PREFIX)
    ) {
      const dieId = ev.source.slice(SEASON_DIE_STAR_PREFIX.length);
      diceResources.push({
        logId: entry.id,
        playerId: ev.playerId,
        dieId,
        kind: 'STAR',
        energies: [],
        crystals: 0,
        summonGauge: ev.delta,
      });
      continue;
    }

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
    diceResources,
    diePicks,
    seasonTrackMoves,
    seasonTransitions,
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
