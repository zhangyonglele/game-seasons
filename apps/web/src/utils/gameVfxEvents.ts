import { CARD_BY_ID, type ElementType, type Season } from '@seasons/game-data';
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
  kind: 'MANDATORY' | 'STAR' | 'DESTINY';
  energies: ElementType[];
  crystals: number;
  summonGauge: number;
  /** 命运之骰产出的命运点数（仅 kind === 'DESTINY' 时设置） */
  destinyPoints?: number;
  /** 本批次包含 DESTINY_DIE_ROLLED，需等待 3D 命运之骰飞落至骰位后再爆发资源动效 */
  afterDestinyRoll?: boolean;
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

export type EnergyConversionKind =
  | 'EXCHANGE'
  | 'MIRROR'
  | 'AIR_ELEMENTAL'
  | 'CONTAINER_LOAD'
  | 'CONTAINER_BURST';

export interface ParsedEnergyConversionVfxEvent {
  logId: number;
  playerId: string;
  kind: EnergyConversionKind;
  fromEnergies: ElementType[];
  toEnergies: ElementType[];
  /** 与 fromEnergies 对齐，若源自独立容器卡牌（如 #04 水之护符 / #35 贪婪坩埚）则记录其 instanceId */
  fromCardInstanceIds: (string | undefined)[];
  /** 容器装填目标卡牌 instanceId（如 #35 贪婪坩埚） */
  targetCardInstanceId?: string;
  sourceCardId?: number;
  sourceCardInstanceId?: string;
  sourceLabel: string;
  source: string;
}

export type EnergyRemovalKind = 'OVERFLOW' | 'CARD_COST' | 'CURSE_WIPE' | 'CONTAINER_CLEAR';

export interface ParsedEnergyRemovalVfxEvent {
  logId: number;
  playerId: string;
  energies: ElementType[];
  /** 与 energies 对齐，若源自独立容器卡牌则记录其 instanceId */
  fromCardInstanceIds: (string | undefined)[];
  kind: EnergyRemovalKind;
  reason: string;
  sourceCardId?: number;
  sourceCardInstanceId?: string;
  sourceLabel: string;
}

export type CrystalLossKind = 'PAYMENT' | 'ATTACK' | 'CURSE';

export interface CrystalStealVictim {
  playerId: string;
  amount: number;
}

export type ParsedCrystalFlowVfxEvent =
  | {
      kind: 'STEAL';
      logId: number;
      victims: CrystalStealVictim[];
      targetPlayerId: string;
      gainAmount: number;
      source: string;
      sourceCardId?: number;
      sourceCardInstanceId?: string;
      sourceLabel: string;
    }
  | {
      kind: 'LOSS';
      logId: number;
      playerId: string;
      amount: number;
      lossKind: CrystalLossKind;
      source: string;
      sourceCardId?: number;
      sourceCardInstanceId?: string;
      sourceLabel: string;
    }
  | {
      kind: 'GAIN';
      logId: number;
      playerId: string;
      amount: number;
      source: string;
      sourceCardId?: number;
      sourceCardInstanceId?: string;
      sourceLabel: string;
    };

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
  energyConversions: ParsedEnergyConversionVfxEvent[];
  energyRemovals: ParsedEnergyRemovalVfxEvent[];
  crystalFlows: ParsedCrystalFlowVfxEvent[];
}

const SEASON_DIE_STAR_PREFIX = 'SEASON_DIE_STAR_';
const SEASON_DIE_PREFIX = 'SEASON_DIE_';
const DESTINY_DIE_PREFIX = 'DESTINY_DIE_';
const POD_06_FORCE_OF_DESTINY_SOURCE = 'POD_06_FORCE_OF_DESTINY';

const CARD_SOURCE_RE =
  /^CARD_(\d+)(?:_(SUMMON|ACTIVATE|BLIND|LOAD|BURST|SACRIFICE|TRANSFER|ROUND_END|EARTH|WATER|FIRE|AIR))?(?:_(.+))?$/;

const CARD_SUBTAG_LABELS: Record<string, string> = {
  BLIND: '盲弃',
  LOAD: '装填',
  BURST: '引爆',
  SACRIFICE: '献祭',
  TRANSFER: '移交',
  ROUND_END: '轮末',
  EARTH: '土',
  WATER: '水',
  FIRE: '火',
  AIR: '风',
};

export interface VfxSourceInfo {
  label: string;
  cardId?: number;
  cardInstanceId?: string;
}

/**
 * 将引擎发射的 source / reason 字符串解析为可读中文来源标签与关联卡牌信息。
 */
export function resolveVfxSourceInfo(raw: string): VfxSourceInfo {
  if (raw === POD_06_FORCE_OF_DESTINY_SOURCE) {
    return { label: '命运之力' };
  }
  if (raw.startsWith(DESTINY_DIE_PREFIX)) {
    return { label: '命运之骰' };
  }
  if (raw === 'BONUS_EXCHANGE_ENERGY') {
    return { label: '元素转换' };
  }
  if (raw === 'OVERFLOW_DISCARD') {
    return { label: '储备溢出弃置' };
  }
  if (raw.startsWith('ARCANO_LEECH_TAX_')) {
    return {
      label: '奥术水蛭税费',
      cardId: 33,
      cardInstanceId: raw.slice('ARCANO_LEECH_TAX_'.length) || undefined,
    };
  }
  if (raw.startsWith('SUMMON_TAX_CARD_')) {
    return { label: '奥术水蛭税费', cardId: 33 };
  }
  if (raw.startsWith('SUMMON_COST_CARD_')) {
    const cid = Number.parseInt(raw.slice('SUMMON_COST_CARD_'.length), 10);
    const def = Number.isFinite(cid) ? CARD_BY_ID[cid] : undefined;
    return {
      label: def ? `召唤·${def.nameZh}` : '召唤消耗',
      cardId: def?.id,
    };
  }
  if (raw.startsWith('CONTAINER_CLEARED_')) {
    return { label: '容器离场清空' };
  }
  if (raw.startsWith('BOUNCE_CLEAR_')) {
    return { label: '弹回容器清空' };
  }

  const cardMatch = CARD_SOURCE_RE.exec(raw);
  if (cardMatch) {
    const cid = Number.parseInt(cardMatch[1]!, 10);
    const subTag = cardMatch[2];
    const instanceId = cardMatch[3];
    const def = Number.isFinite(cid) ? CARD_BY_ID[cid] : undefined;
    const baseName = def ? def.nameZh : `卡牌 #${cid}`;
    const subLabel = subTag ? CARD_SUBTAG_LABELS[subTag] : undefined;
    return {
      label: subLabel ? `${baseName}·${subLabel}` : baseName,
      cardId: def?.id,
      cardInstanceId: instanceId,
    };
  }

  return { label: '卡牌效果' };
}

function getConversionKind(sourceOrReason: string): EnergyConversionKind | null {
  if (sourceOrReason === 'BONUS_EXCHANGE_ENERGY') return 'EXCHANGE';
  if (sourceOrReason.startsWith('CARD_47_')) return 'MIRROR';
  if (sourceOrReason.startsWith('CARD_40_')) return 'AIR_ELEMENTAL';
  if (sourceOrReason.startsWith('CARD_35_LOAD_')) return 'CONTAINER_LOAD';
  if (sourceOrReason.startsWith('CARD_35_BURST_')) return 'CONTAINER_BURST';
  return null;
}

function getRemovalKind(reason: string): EnergyRemovalKind {
  if (reason === 'OVERFLOW_DISCARD') return 'OVERFLOW';
  if (reason.startsWith('CARD_24_') || reason.startsWith('CARD_42_SACRIFICE_')) return 'CURSE_WIPE';
  if (reason.startsWith('CONTAINER_CLEARED_') || reason.startsWith('BOUNCE_CLEAR_')) {
    return 'CONTAINER_CLEAR';
  }
  return 'CARD_COST';
}

function isStealCrystalCardSource(source: string): boolean {
  return (
    source.startsWith('CARD_11_') ||
    source.startsWith('CARD_39_') ||
    source.startsWith('CARD_41_') ||
    source.startsWith('CARD_49_')
  );
}

function getCrystalLossKind(source: string): CrystalLossKind {
  if (source.startsWith('CARD_16_')) return 'ATTACK';
  if (source.startsWith('CARD_50_ROUND_END_')) return 'CURSE';
  return 'PAYMENT';
}

/**
 * 将本次增量日志解析为待播放的晶化、卡牌上场、季节骰资源、能量转化/移除与水晶增减特效批次。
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
      energyConversions: [],
      energyRemovals: [],
      crystalFlows: [],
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
      energyConversions: [],
      energyRemovals: [],
      crystalFlows: [],
    };
  }

  const transmutations: ParsedTransmuteVfxEvent[] = [];
  const summons: ParsedSummonVfxEvent[] = [];
  const diceResources: ParsedDiceResourceVfxEvent[] = [];
  const diePicks: ParsedDiePickVfxEvent[] = [];
  const seasonTrackMoves: ParsedSeasonTrackMoveVfxEvent[] = [];
  const seasonTransitions: ParsedSeasonTransitionVfxEvent[] = [];
  const energyConversions: ParsedEnergyConversionVfxEvent[] = [];
  const energyRemovals: ParsedEnergyRemovalVfxEvent[] = [];
  const crystalFlows: ParsedCrystalFlowVfxEvent[] = [];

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

  // 合并同一批次中同一玩家命运之骰产出的命运点、水晶（含 POD_06 命运之力）、召唤等级与能量
  const destinyDiceMap = new Map<string, ParsedDiceResourceVfxEvent>();
  const getOrCreateDestinyDice = (
    logId: number,
    playerId: string,
    dieId = 'DESTINY_DIE',
  ): ParsedDiceResourceVfxEvent => {
    const existing = destinyDiceMap.get(playerId);
    if (existing) {
      existing.logId = logId;
      return existing;
    }
    const created: ParsedDiceResourceVfxEvent = {
      logId,
      playerId,
      dieId,
      kind: 'DESTINY',
      energies: [],
      crystals: 0,
      summonGauge: 0,
      destinyPoints: 0,
    };
    destinyDiceMap.set(playerId, created);
    diceResources.push(created);
    return created;
  };

  // 暂存紧邻在 CARD_SUMMONED 之前发射的费用扣除事件（key = `${playerId}:${cardId}`）
  const pendingPaidEnergies = new Map<string, ElementType[]>();
  const pendingPaidCrystals = new Map<string, number>();
  // 记录待关联召唤实例 ID 的召唤水晶消耗特效，方便飞向目标卡
  const pendingSummonCrystalLoss = new Map<
    string,
    Extract<ParsedCrystalFlowVfxEvent, { kind: 'LOSS' }>
  >();

  // 暂存能量转化（先 ENERGY_LOST 后 ENERGY_GAINED，同一 playerId + source/reason 配对）
  const pendingConversionLosses = new Map<
    string,
    {
      logId: number;
      playerId: string;
      kind: EnergyConversionKind;
      reason: string;
      fromEnergies: ElementType[];
      fromCardInstanceIds: (string | undefined)[];
    }
  >();

  // 合并同一批次内同一 playerId + reason 的多次能量移除（如储备区 + 水之护符同时弃置）
  const removalByKey = new Map<string, ParsedEnergyRemovalVfxEvent>();

  // 暂存 #33 奥术水蛭税费（SUMMON_TAX_CARD_* 与紧随的 ARCANO_LEECH_TAX_* 一一配对）
  const pendingSummonTaxes: {
    logId: number;
    playerId: string;
    amount: number;
    source: string;
  }[] = [];

  // 暂存卡牌水晶窃取（#11/#39/#41/#49：先扣各对手再加持有者，共享同一 source）
  const pendingCardSteals = new Map<
    string,
    {
      logId: number;
      source: string;
      victims: CrystalStealVictim[];
    }
  >();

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

    if (ev.type === 'DESTINY_DIE_ROLLED') {
      const item = getOrCreateDestinyDice(entry.id, ev.playerId, `DESTINY_${ev.faceIndex}`);
      item.destinyPoints = (item.destinyPoints ?? 0) + ev.destinyPointsGained;
      item.afterDestinyRoll = true;
      continue;
    }

    if (
      ev.type === 'CRYSTALS_CHANGED' &&
      ev.delta > 0 &&
      (ev.source.startsWith(DESTINY_DIE_PREFIX) || ev.source === POD_06_FORCE_OF_DESTINY_SOURCE)
    ) {
      const item = getOrCreateDestinyDice(entry.id, ev.playerId);
      item.crystals += ev.delta;
      continue;
    }

    if (
      ev.type === 'ENERGY_GAINED' &&
      ev.target === 'RESERVE' &&
      ev.energies.length > 0 &&
      ev.source.startsWith(DESTINY_DIE_PREFIX)
    ) {
      const item = getOrCreateDestinyDice(entry.id, ev.playerId);
      item.energies.push(...ev.energies);
      continue;
    }

    if (
      ev.type === 'SUMMONING_GAUGE_CHANGED' &&
      ev.delta > 0 &&
      ev.source.startsWith(DESTINY_DIE_PREFIX)
    ) {
      const item = getOrCreateDestinyDice(entry.id, ev.playerId);
      item.summonGauge += ev.delta;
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

    if (ev.type === 'ENERGY_GAINED' && ev.energies.length > 0) {
      const convKind = getConversionKind(ev.source);
      if (convKind) {
        const key = `${ev.playerId}:${ev.source}`;
        const pending = pendingConversionLosses.get(key);
        if (pending) {
          pendingConversionLosses.delete(key);
          const info = resolveVfxSourceInfo(ev.source);
          energyConversions.push({
            logId: entry.id,
            playerId: ev.playerId,
            kind: convKind,
            fromEnergies: pending.fromEnergies,
            toEnergies: [...ev.energies],
            fromCardInstanceIds: pending.fromCardInstanceIds,
            targetCardInstanceId: ev.targetCardInstanceId,
            sourceCardId: info.cardId,
            sourceCardInstanceId: info.cardInstanceId,
            sourceLabel: info.label,
            source: ev.source,
          });
        }
      }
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

    if (ev.type === 'ENERGY_LOST') {
      if (ev.energies.length === 0) continue;

      if (ev.reason.startsWith('SUMMON_COST_CARD_')) {
        const cardIdStr = ev.reason.slice('SUMMON_COST_CARD_'.length);
        const key = `${ev.playerId}:${cardIdStr}`;
        const existing = pendingPaidEnergies.get(key) ?? [];
        existing.push(...ev.energies);
        pendingPaidEnergies.set(key, existing);
        continue;
      }

      // 常规晶化 / 伊什塔天平 / 生命药水已有专属 TransmuteVfxLayer
      if (
        ev.reason === 'TRANSMUTE' ||
        ev.reason.startsWith('CARD_05_') ||
        ev.reason.startsWith('CARD_26_')
      ) {
        continue;
      }

      const convKind = getConversionKind(ev.reason);
      if (convKind) {
        const key = `${ev.playerId}:${ev.reason}`;
        const cardIdForSlots = ev.from === 'CARD_CONTAINER' ? ev.sourceCardInstanceId : undefined;
        const existing = pendingConversionLosses.get(key);
        if (existing) {
          existing.logId = entry.id;
          existing.fromEnergies.push(...ev.energies);
          existing.fromCardInstanceIds.push(...ev.energies.map(() => cardIdForSlots));
        } else {
          pendingConversionLosses.set(key, {
            logId: entry.id,
            playerId: ev.playerId,
            kind: convKind,
            reason: ev.reason,
            fromEnergies: [...ev.energies],
            fromCardInstanceIds: ev.energies.map(() => cardIdForSlots),
          });
        }
        continue;
      }

      // 其余能量移除/弃置/清空事件
      const removalKey = `${ev.playerId}:${ev.reason}`;
      const cardIdForSlots = ev.from === 'CARD_CONTAINER' ? ev.sourceCardInstanceId : undefined;
      const existingRemoval = removalByKey.get(removalKey);
      if (existingRemoval) {
        existingRemoval.logId = entry.id;
        existingRemoval.energies.push(...ev.energies);
        existingRemoval.fromCardInstanceIds.push(...ev.energies.map(() => cardIdForSlots));
      } else {
        const info = resolveVfxSourceInfo(ev.reason);
        const created: ParsedEnergyRemovalVfxEvent = {
          logId: entry.id,
          playerId: ev.playerId,
          energies: [...ev.energies],
          fromCardInstanceIds: ev.energies.map(() => cardIdForSlots),
          kind: getRemovalKind(ev.reason),
          reason: ev.reason,
          sourceCardId: info.cardId,
          sourceCardInstanceId: info.cardInstanceId ?? cardIdForSlots,
          sourceLabel: info.label,
        };
        removalByKey.set(removalKey, created);
        energyRemovals.push(created);
      }
      continue;
    }

    if (ev.type === 'CRYSTALS_CHANGED') {
      if (ev.delta === 0) continue;

      // 晶化收益已由 TransmuteVfxLayer 播放
      if (
        ev.source === 'TRANSMUTE' ||
        ev.source.startsWith('CARD_05_') ||
        ev.source.startsWith('CARD_26_')
      ) {
        continue;
      }

      // 召唤基础水晶费：同时记入 summon.paidCrystals，并发射水晶消耗流光
      if (ev.delta < 0 && ev.source.startsWith('SUMMON_COST_CARD_')) {
        const cardIdStr = ev.source.slice('SUMMON_COST_CARD_'.length);
        const key = `${ev.playerId}:${cardIdStr}`;
        pendingPaidCrystals.set(key, (pendingPaidCrystals.get(key) ?? 0) + Math.abs(ev.delta));

        const info = resolveVfxSourceInfo(ev.source);
        const lossFlow: Extract<ParsedCrystalFlowVfxEvent, { kind: 'LOSS' }> = {
          kind: 'LOSS',
          logId: entry.id,
          playerId: ev.playerId,
          amount: Math.abs(ev.delta),
          lossKind: 'PAYMENT',
          source: ev.source,
          sourceCardId: info.cardId,
          sourceLabel: info.label,
        };
        crystalFlows.push(lossFlow);
        pendingSummonCrystalLoss.set(key, lossFlow);
        continue;
      }

      // #33 奥术水蛭税费（先扣召唤者，紧接着加给水蛭持有者）
      if (ev.delta < 0 && ev.source.startsWith('SUMMON_TAX_CARD_')) {
        pendingSummonTaxes.push({
          logId: entry.id,
          playerId: ev.playerId,
          amount: Math.abs(ev.delta),
          source: ev.source,
        });
        continue;
      }
      if (ev.delta > 0 && ev.source.startsWith('ARCANO_LEECH_TAX_')) {
        const tax = pendingSummonTaxes.shift();
        const info = resolveVfxSourceInfo(ev.source);
        if (tax) {
          crystalFlows.push({
            kind: 'STEAL',
            logId: entry.id,
            victims: [{ playerId: tax.playerId, amount: tax.amount }],
            targetPlayerId: ev.playerId,
            gainAmount: ev.delta,
            source: ev.source,
            sourceCardId: 33,
            sourceCardInstanceId: info.cardInstanceId,
            sourceLabel: info.label,
          });
        } else {
          crystalFlows.push({
            kind: 'GAIN',
            logId: entry.id,
            playerId: ev.playerId,
            amount: ev.delta,
            source: ev.source,
            sourceCardId: 33,
            sourceCardInstanceId: info.cardInstanceId,
            sourceLabel: info.label,
          });
        }
        continue;
      }

      // 卡牌水晶窃取类（#11 菲格里姆、#39 提图斯、#41 窃贼仙灵、#49 夜影西德）
      if (isStealCrystalCardSource(ev.source)) {
        if (ev.delta < 0) {
          const existing = pendingCardSteals.get(ev.source);
          if (existing) {
            existing.logId = entry.id;
            existing.victims.push({ playerId: ev.playerId, amount: Math.abs(ev.delta) });
          } else {
            pendingCardSteals.set(ev.source, {
              logId: entry.id,
              source: ev.source,
              victims: [{ playerId: ev.playerId, amount: Math.abs(ev.delta) }],
            });
          }
          continue;
        }
        if (ev.delta > 0) {
          const pending = pendingCardSteals.get(ev.source);
          const info = resolveVfxSourceInfo(ev.source);
          if (pending) {
            pendingCardSteals.delete(ev.source);
            crystalFlows.push({
              kind: 'STEAL',
              logId: entry.id,
              victims: pending.victims,
              targetPlayerId: ev.playerId,
              gainAmount: ev.delta,
              source: ev.source,
              sourceCardId: info.cardId,
              sourceCardInstanceId: info.cardInstanceId,
              sourceLabel: info.label,
            });
          } else {
            crystalFlows.push({
              kind: 'GAIN',
              logId: entry.id,
              playerId: ev.playerId,
              amount: ev.delta,
              source: ev.source,
              sourceCardId: info.cardId,
              sourceCardInstanceId: info.cardInstanceId,
              sourceLabel: info.label,
            });
          }
          continue;
        }
      }

      // 其他水晶扣除（#16 毁灭者凯恩 -4、#32 光明之树 -3、#34 水晶球盲弃 -3、#47 四季之镜 -X、#50 诅咒之魂轮末 -3）
      const info = resolveVfxSourceInfo(ev.source);
      if (ev.delta < 0) {
        crystalFlows.push({
          kind: 'LOSS',
          logId: entry.id,
          playerId: ev.playerId,
          amount: Math.abs(ev.delta),
          lossKind: getCrystalLossKind(ev.source),
          source: ev.source,
          sourceCardId: info.cardId,
          sourceCardInstanceId: info.cardInstanceId,
          sourceLabel: info.label,
        });
      } else {
        crystalFlows.push({
          kind: 'GAIN',
          logId: entry.id,
          playerId: ev.playerId,
          amount: ev.delta,
          source: ev.source,
          sourceCardId: info.cardId,
          sourceCardInstanceId: info.cardInstanceId,
          sourceLabel: info.label,
        });
      }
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
        const summonCrystalLoss = pendingSummonCrystalLoss.get(key);
        if (summonCrystalLoss) {
          summonCrystalLoss.sourceCardInstanceId = ev.cardInstanceId;
          pendingSummonCrystalLoss.delete(key);
        }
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

  // 防御性收尾：未配对成功的转化扣除降级为能量移除，未配对的水晶窃取/税费降级为水晶扣除
  for (const pending of pendingConversionLosses.values()) {
    const info = resolveVfxSourceInfo(pending.reason);
    energyRemovals.push({
      logId: pending.logId,
      playerId: pending.playerId,
      energies: pending.fromEnergies,
      fromCardInstanceIds: pending.fromCardInstanceIds,
      kind: 'CARD_COST',
      reason: pending.reason,
      sourceCardId: info.cardId,
      sourceCardInstanceId: info.cardInstanceId,
      sourceLabel: info.label,
    });
  }

  for (const tax of pendingSummonTaxes) {
    const info = resolveVfxSourceInfo(tax.source);
    crystalFlows.push({
      kind: 'LOSS',
      logId: tax.logId,
      playerId: tax.playerId,
      amount: tax.amount,
      lossKind: 'PAYMENT',
      source: tax.source,
      sourceCardId: info.cardId,
      sourceLabel: info.label,
    });
  }

  for (const steal of pendingCardSteals.values()) {
    const info = resolveVfxSourceInfo(steal.source);
    for (const v of steal.victims) {
      crystalFlows.push({
        kind: 'LOSS',
        logId: steal.logId,
        playerId: v.playerId,
        amount: v.amount,
        lossKind: 'ATTACK',
        source: steal.source,
        sourceCardId: info.cardId,
        sourceCardInstanceId: info.cardInstanceId,
        sourceLabel: info.label,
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
    energyConversions,
    energyRemovals,
    crystalFlows,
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
