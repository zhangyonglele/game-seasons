import type { GameState, PlayerState } from '@seasons/engine';
import { getCardDefinition, type ElementType } from '@seasons/game-data';
import type { EnergySourceSlot } from '@seasons/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StructuredLogEntry } from '../adapters/GameClientAdapter';
import type { SimpleRect } from '../components/CardDrawFlightLayer';
import type { CardSummonFlightItem } from '../components/CardSummonFlightLayer';
import type {
  DestinyPointPulseInfo,
  DiceResourceVfxItem,
  GaugePulseInfo,
  ReservePulseInfo,
} from '../components/DiceResourceVfxLayer';
import type { DiePickFlightItem } from '../components/DiePickFlightLayer';
import type {
  CrystalFlowVfxItem,
  EnergyConversionVfxItem,
  EnergyRemovalVfxItem,
} from '../components/ResourceEffectVfxLayer';
import type { SeasonTransitionVfxItem } from '../components/SeasonTransitionVfxLayer';
import type { Point2D, TransmuteVfxItem } from '../components/TransmuteVfxLayer';
import {
  extractNewVfxEvents,
  type ParsedCrystalFlowVfxEvent,
  type ParsedDiceResourceVfxEvent,
  type ParsedEnergyConversionVfxEvent,
  type ParsedEnergyRemovalVfxEvent,
  type ParsedSeasonTransitionVfxEvent,
} from '../utils/gameVfxEvents';

export interface CrystalPulseInfo {
  playerId: string;
  delta: number;
  key: number;
  anchorPoint?: Point2D;
}

export interface UseGameVfxAnimationsResult {
  transmuteEffects: readonly TransmuteVfxItem[];
  summonFlights: readonly CardSummonFlightItem[];
  diceResourceEffects: readonly DiceResourceVfxItem[];
  diePickFlights: readonly DiePickFlightItem[];
  energyConversionEffects: readonly EnergyConversionVfxItem[];
  energyRemovalEffects: readonly EnergyRemovalVfxItem[];
  crystalFlowEffects: readonly CrystalFlowVfxItem[];
  /** 当前正在播放的四季迭代 / 跨年转场动效 */
  activeSeasonTransition: SeasonTransitionVfxItem | null;
  /** 时间轨刚刚发生跳格推进的脉冲计数（用于顶部时间轴当前格跳动反馈） */
  trackMovePulseKey: number;
  /** 正在飞向战场的卡牌 instanceId（在战场中暂以 opacity-0 占位避免重影） */
  hiddenInPlayCardIds: ReadonlySet<string>;
  /** 刚刚落阵的卡牌 instanceId -> 类别（用于触发紫金/炽金落阵微光） */
  arrivedInPlayCards: ReadonlyMap<string, 'ITEM' | 'FAMILIAR'>;
  /** 正在接收水晶的玩家 ID -> 脉冲信息（用于水晶计数弹跳与 +N 浮字） */
  pulsingCrystalPlayers: ReadonlyMap<string, CrystalPulseInfo>;
  /** 正在释放资源的季节骰所属玩家 ID -> 脉冲 key */
  pulsingDiePlayers: ReadonlyMap<string, number>;
  /** 正在从丝绒盘飞入个人骰槽的玩家 ID（飞行期间槽内真实骰子暂隐避免重影） */
  hiddenPickedDiePlayerIds: ReadonlySet<string>;
  /** 刚刚有选中季节骰落槽的玩家 ID -> 脉冲 key（触发落槽弹性发光） */
  arrivedPickedDiePlayers: ReadonlyMap<string, number>;
  /** 正在从季节骰飞入的储备槽索引（飞行期间暂隐，落地瞬间点亮显现） */
  hiddenReserveSlotsByPlayer: ReadonlyMap<string, ReadonlySet<number>>;
  /** 刚刚有骰子能量落入的储备槽索引 -> key（触发入槽光环弹跳） */
  arrivedReserveSlotsByPlayer: ReadonlyMap<string, ReadonlyMap<number, number>>;
  /** 正在接收骰子能量的玩家储备区脉冲信息（用于 +N 元素浮字） */
  pulsingReservePlayers: ReadonlyMap<string, ReservePulseInfo>;
  /** 刚刚发生能量移除的玩家 ID -> 脉冲 key（用于储备区轻微红闪反馈） */
  pulsingReserveLossPlayers: ReadonlyMap<string, number>;
  /** 正在接收骰面星辰的玩家召唤等级脉冲信息（用于进度条发光与 ★ +1 浮字） */
  pulsingGaugePlayers: ReadonlyMap<string, GaugePulseInfo>;
  /** 正在接收命运之骰命运点的玩家脉冲信息（用于命运点徽章发光与 ✦ +N 浮字） */
  pulsingDestinyPlayers: ReadonlyMap<string, DestinyPointPulseInfo>;
  /** 点击手牌/确认护符费用前捕获卡牌与储备槽屏幕坐标 */
  captureSummonCardRect: (cardInstanceId: string) => void;
  /** 点击丝绒盘内季节骰前捕获骰子屏幕坐标 */
  captureTrayDieRect: (dieId: string) => void;
  /** 点击确认晶化前捕获每枚被晶化元素所在的储备槽/容器坐标 */
  captureTransmuteSourceRects: (items?: readonly EnergySourceSlot[]) => void;
  /** 点击元素转换确认前捕获待替换元素所在的储备槽/容器坐标 */
  captureExchangeSourceRects: (items?: readonly EnergySourceSlot[]) => void;
  /** 亮牌中断提交前捕获亮牌槽坐标，用于免费召唤（圣杯/水晶球）无缝起飞 */
  captureRevealCardRectsForVfx: () => void;
  /** 水晶增减命中水晶徽章时触发徽章脉冲与 +N / -N 浮字 */
  handleCrystalImpact: (effectId: string, playerId: string, delta: number, label?: string) => void;
  handleTransmuteComplete: (effectId: string) => void;
  handleSummonFlightComplete: (flight: CardSummonFlightItem) => void;
  handleDiePickLand: (flight: DiePickFlightItem) => void;
  handleDiePickComplete: (flight: DiePickFlightItem) => void;
  handleDiceEnergySlotLand: (
    effectId: string,
    playerId: string,
    slotIndex: number | null,
    element: ElementType,
    isFirstEnergyImpact: boolean,
    allEnergies: readonly ElementType[],
  ) => void;
  handleDiceGaugeImpact: (effectId: string, playerId: string, delta: number) => void;
  handleDiceDestinyPointImpact: (effectId: string, playerId: string, delta: number) => void;
  handleDestinyDieLanded: (playerId: string) => void;
  handleDiceResourceComplete: (effect: DiceResourceVfxItem) => void;
  handleConversionSlotLand: (
    effectId: string,
    playerId: string,
    slotIndex: number | null,
    element: ElementType,
  ) => void;
  handleConversionComplete: (effect: EnergyConversionVfxItem) => void;
  handleReserveLossPulse: (playerId: string) => void;
  handleRemovalComplete: (effectId: string) => void;
  handleCrystalFlowComplete: (effectId: string) => void;
  handleSeasonTransitionComplete: (transitionId: string) => void;
}

function queryRect(selector: string): SimpleRect | undefined {
  if (typeof document === 'undefined') return undefined;
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return undefined;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return undefined;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function snapshotReserveSlotPointsByElement(playerId: string): Map<ElementType, Point2D[]> {
  const map = new Map<ElementType, Point2D[]>();
  if (typeof document === 'undefined') return map;
  const nodes = document.querySelectorAll<HTMLElement>(
    `[data-reserve-anchor="${playerId}"] [data-reserve-element]`,
  );
  nodes.forEach((node) => {
    const el = node.dataset.reserveElement as ElementType | undefined;
    if (!el) return;
    const r = node.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const list = map.get(el) ?? [];
    list.push({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    map.set(el, list);
  });
  return map;
}

function consumeElementPoints(
  elements: readonly ElementType[],
  pool: Map<ElementType, Point2D[]>,
): Point2D[] | undefined {
  if (pool.size === 0 || elements.length === 0) return undefined;
  const usedIndices = new Map<ElementType, number>();
  const points: Point2D[] = [];
  for (const el of elements) {
    const list = pool.get(el);
    const nextIdx = usedIndices.get(el) ?? 0;
    if (list && nextIdx < list.length) {
      points.push(list[nextIdx]!);
      usedIndices.set(el, nextIdx + 1);
    }
  }
  return points.length === elements.length ? points : undefined;
}

/**
 * 计算刚刚从骰子获得的能量在玩家储备区尾部对应的槽位索引；
 * 仅当尾部元素序列与本次获得序列严格一致时返回精确槽位，避免快速连续操作导致误隐藏。
 */
function resolveTailReserveSlotIndices(
  reserve: readonly ElementType[],
  gained: readonly ElementType[],
): (number | null)[] {
  if (gained.length === 0) return [];
  if (reserve.length < gained.length) {
    return gained.map(() => null);
  }
  const startIdx = reserve.length - gained.length;
  for (let i = 0; i < gained.length; i++) {
    if (reserve[startIdx + i] !== gained[i]) {
      return gained.map(() => null);
    }
  }
  return gained.map((_, i) => startIdx + i);
}

function mergeDestinyResourceEvents(
  events: readonly ParsedDiceResourceVfxEvent[],
): ParsedDiceResourceVfxEvent[] {
  if (events.length <= 1) return [...events];
  const merged = new Map<string, ParsedDiceResourceVfxEvent>();
  const result: ParsedDiceResourceVfxEvent[] = [];
  for (const ev of events) {
    if (ev.kind !== 'DESTINY') {
      result.push(ev);
      continue;
    }
    const existing = merged.get(ev.playerId);
    if (existing) {
      existing.logId = Math.max(existing.logId, ev.logId);
      existing.energies = [...existing.energies, ...ev.energies];
      existing.crystals += ev.crystals;
      existing.summonGauge += ev.summonGauge;
      existing.destinyPoints = (existing.destinyPoints ?? 0) + (ev.destinyPoints ?? 0);
    } else {
      const copy: ParsedDiceResourceVfxEvent = {
        ...ev,
        energies: [...ev.energies],
        destinyPoints: ev.destinyPoints ?? 0,
      };
      merged.set(ev.playerId, copy);
      result.push(copy);
    }
  }
  return result;
}

export function useGameVfxAnimations(
  state: GameState,
  logs: readonly StructuredLogEntry[],
  viewerPlayer: PlayerState,
  isPreludePhase: boolean,
  deferDiceVfx = false,
  isPrivacyShieldOpen = false,
  inFlightDestinyDiePlayerIds?: ReadonlySet<string>,
): UseGameVfxAnimationsResult {
  const [transmuteEffects, setTransmuteEffects] = useState<TransmuteVfxItem[]>([]);
  const [summonFlights, setSummonFlights] = useState<CardSummonFlightItem[]>([]);
  const [diceResourceEffects, setDiceResourceEffects] = useState<DiceResourceVfxItem[]>([]);
  const [diePickFlights, setDiePickFlights] = useState<DiePickFlightItem[]>([]);
  const [energyConversionEffects, setEnergyConversionEffects] = useState<
    EnergyConversionVfxItem[]
  >([]);
  const [energyRemovalEffects, setEnergyRemovalEffects] = useState<EnergyRemovalVfxItem[]>([]);
  const [crystalFlowEffects, setCrystalFlowEffects] = useState<CrystalFlowVfxItem[]>([]);
  const [activeSeasonTransition, setActiveSeasonTransition] =
    useState<SeasonTransitionVfxItem | null>(null);
  const [trackMovePulseKey, setTrackMovePulseKey] = useState(0);
  const [hiddenInPlayCardIds, setHiddenInPlayCardIds] = useState<Set<string>>(() => new Set());
  const [arrivedInPlayCards, setArrivedInPlayCards] = useState<Map<string, 'ITEM' | 'FAMILIAR'>>(
    () => new Map(),
  );
  const [pulsingCrystalPlayers, setPulsingCrystalPlayers] = useState<Map<string, CrystalPulseInfo>>(
    () => new Map(),
  );
  const [pulsingDiePlayers, setPulsingDiePlayers] = useState<Map<string, number>>(() => new Map());
  const [hiddenPickedDiePlayerIds, setHiddenPickedDiePlayerIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [arrivedPickedDiePlayers, setArrivedPickedDiePlayers] = useState<Map<string, number>>(
    () => new Map(),
  );
  const [hiddenReserveSlotsByPlayer, setHiddenReserveSlotsByPlayer] = useState<
    Map<string, Set<number>>
  >(() => new Map());
  const [arrivedReserveSlotsByPlayer, setArrivedReserveSlotsByPlayer] = useState<
    Map<string, Map<number, number>>
  >(() => new Map());
  const [pulsingReservePlayers, setPulsingReservePlayers] = useState<Map<string, ReservePulseInfo>>(
    () => new Map(),
  );
  const [pulsingReserveLossPlayers, setPulsingReserveLossPlayers] = useState<Map<string, number>>(
    () => new Map(),
  );
  const [pulsingGaugePlayers, setPulsingGaugePlayers] = useState<Map<string, GaugePulseInfo>>(
    () => new Map(),
  );
  const [pulsingDestinyPlayers, setPulsingDestinyPlayers] = useState<
    Map<string, DestinyPointPulseInfo>
  >(() => new Map());

  const lastLogIdRef = useRef<number>(logs.length > 0 ? logs[logs.length - 1]!.id : 0);
  const prevViewerIdRef = useRef<string>(viewerPlayer.id);
  const seqRef = useRef<number>(0);
  const timersRef = useRef<number[]>([]);
  const latestStateRef = useRef<GameState>(state);
  latestStateRef.current = state;
  const latestViewerIdRef = useRef<string>(viewerPlayer.id);
  latestViewerIdRef.current = viewerPlayer.id;
  const latestDeferDiceVfxRef = useRef<boolean>(deferDiceVfx);
  latestDeferDiceVfxRef.current = deferDiceVfx;
  const latestIsPreludeRef = useRef<boolean>(isPreludePhase);
  latestIsPreludeRef.current = isPreludePhase;
  const inFlightDestinyDiePlayerIdsRef = useRef<ReadonlySet<string> | undefined>(
    inFlightDestinyDiePlayerIds,
  );
  inFlightDestinyDiePlayerIdsRef.current = inFlightDestinyDiePlayerIds;

  // 当时间骰封存仪式或热座隐私遮罩开启时暂存骰子资源动效，待桌面显现后再瞬间播放
  const pendingDiceResourcesRef = useRef<ParsedDiceResourceVfxEvent[]>([]);
  // 3D 命运之骰正在飞向玩家骰槽期间暂存该玩家的命运骰资源，落地瞬间再从骰位爆发
  const pendingDestinyResourcesByPlayerRef = useRef<
    Map<string, { events: ParsedDiceResourceVfxEvent[]; fallbackTimer: number }>
  >(new Map());
  // 热座隐私遮罩开启期间暂存换季/跨年特效，待玩家揭开遮罩后再播放
  const pendingSeasonTransitionRef = useRef<ParsedSeasonTransitionVfxEvent | null>(null);
  // 热座隐私遮罩开启期间暂存能量转化/移除/水晶消耗特效
  const pendingResourceEffectsRef = useRef<{
    conversions: ParsedEnergyConversionVfxEvent[];
    removals: ParsedEnergyRemovalVfxEvent[];
    crystalFlows: ParsedCrystalFlowVfxEvent[];
  }>({ conversions: [], removals: [], crystalFlows: [] });

  // 预捕获缓存：用户点击后至状态更新之间的精准 DOM 坐标
  const capturedSummonRectsRef = useRef<Map<string, SimpleRect>>(new Map());
  const capturedTrayDieRectsRef = useRef<Map<string, SimpleRect>>(new Map());
  const capturedRevealRectsRef = useRef<Map<string, SimpleRect>>(new Map());
  const capturedPaymentReserveRef = useRef<Map<ElementType, Point2D[]>>(new Map());
  const capturedTransmutePointsRef = useRef<Point2D[] | null>(null);
  const capturedExchangePointsRef = useRef<Point2D[] | null>(null);

  useEffect(() => {
    return () => {
      for (const t of timersRef.current) {
        window.clearTimeout(t);
      }
      timersRef.current = [];
      for (const entry of pendingDestinyResourcesByPlayerRef.current.values()) {
        window.clearTimeout(entry.fallbackTimer);
      }
      pendingDestinyResourcesByPlayerRef.current.clear();
    };
  }, []);

  const clearAllVfx = useCallback((clearPendingDice = true) => {
    setTransmuteEffects([]);
    setSummonFlights([]);
    setDiceResourceEffects([]);
    setDiePickFlights([]);
    setEnergyConversionEffects([]);
    setEnergyRemovalEffects([]);
    setCrystalFlowEffects([]);
    setActiveSeasonTransition(null);
    setTrackMovePulseKey(0);
    setHiddenInPlayCardIds(new Set());
    setArrivedInPlayCards(new Map());
    setPulsingCrystalPlayers(new Map());
    setPulsingDiePlayers(new Map());
    setHiddenPickedDiePlayerIds(new Set());
    setArrivedPickedDiePlayers(new Map());
    setHiddenReserveSlotsByPlayer(new Map());
    setArrivedReserveSlotsByPlayer(new Map());
    setPulsingReservePlayers(new Map());
    setPulsingReserveLossPlayers(new Map());
    setPulsingGaugePlayers(new Map());
    setPulsingDestinyPlayers(new Map());
    capturedSummonRectsRef.current.clear();
    capturedTrayDieRectsRef.current.clear();
    capturedRevealRectsRef.current.clear();
    capturedPaymentReserveRef.current.clear();
    capturedTransmutePointsRef.current = null;
    capturedExchangePointsRef.current = null;
    if (clearPendingDice) {
      pendingDiceResourcesRef.current = [];
      for (const entry of pendingDestinyResourcesByPlayerRef.current.values()) {
        window.clearTimeout(entry.fallbackTimer);
      }
      pendingDestinyResourcesByPlayerRef.current.clear();
      pendingSeasonTransitionRef.current = null;
      pendingResourceEffectsRef.current = { conversions: [], removals: [], crystalFlows: [] };
    }
  }, []);

  const triggerDieEmitPulse = useCallback((playerId: string, delayMs: number) => {
    const fire = () => {
      seqRef.current += 1;
      const pulseKey = seqRef.current;
      setPulsingDiePlayers((prev) => {
        const next = new Map(prev);
        next.set(playerId, pulseKey);
        return next;
      });
      const clearTimer = window.setTimeout(() => {
        setPulsingDiePlayers((prev) => {
          if (prev.get(playerId) !== pulseKey) return prev;
          const next = new Map(prev);
          next.delete(playerId);
          return next;
        });
      }, 780);
      timersRef.current.push(clearTimer);
    };

    if (delayMs > 0) {
      const delayTimer = window.setTimeout(fire, delayMs);
      timersRef.current.push(delayTimer);
    } else {
      fire();
    }
  }, []);

  const launchDiceResources = useCallback(
    (
      events: readonly ParsedDiceResourceVfxEvent[],
      currentState: GameState,
      viewerId: string,
      baseDelayMs = 0,
    ) => {
      if (events.length === 0) return;

      const newItems: DiceResourceVfxItem[] = [];
      const newHiddenSlots = new Map<string, number[]>();

      events.forEach((ev, idx) => {
        const destinyPoints = ev.destinyPoints ?? 0;
        if (
          ev.energies.length === 0 &&
          ev.crystals <= 0 &&
          ev.summonGauge <= 0 &&
          destinyPoints <= 0
        ) {
          return;
        }
        const actor = currentState.players.find((p) => p.id === ev.playerId);
        const isOpponent = ev.playerId !== viewerId;
        const targetReserveSlotIndices =
          ev.energies.length > 0 && actor
            ? resolveTailReserveSlotIndices(actor.reserve, ev.energies)
            : [];

        const delayMs = baseDelayMs + idx * 140;
        seqRef.current += 1;
        newItems.push({
          id: `dr-${seqRef.current}`,
          playerId: ev.playerId,
          isOpponent,
          dieId: ev.dieId,
          kind: ev.kind,
          energies: [...ev.energies],
          targetReserveSlotIndices,
          crystals: ev.crystals,
          summonGauge: ev.summonGauge,
          destinyPoints,
          delayMs,
        });

        triggerDieEmitPulse(ev.playerId, delayMs);

        const concreteIndices = targetReserveSlotIndices.filter((n): n is number => n !== null);
        if (concreteIndices.length > 0) {
          const existing = newHiddenSlots.get(ev.playerId) ?? [];
          existing.push(...concreteIndices);
          newHiddenSlots.set(ev.playerId, existing);
        }
      });

      if (newHiddenSlots.size > 0) {
        setHiddenReserveSlotsByPlayer((prev) => {
          const next = new Map(prev);
          newHiddenSlots.forEach((indices, pid) => {
            const set = new Set(next.get(pid));
            for (const idx of indices) set.add(idx);
            next.set(pid, set);
          });
          return next;
        });
      }

      if (newItems.length > 0) {
        setDiceResourceEffects((curr) => [...curr, ...newItems]);
      }
    },
    [triggerDieEmitPulse],
  );

  const flushPendingDestinyResources = useCallback(
    (playerId: string, postLandDelayMs: number) => {
      const pending = pendingDestinyResourcesByPlayerRef.current.get(playerId);
      if (!pending) return;
      window.clearTimeout(pending.fallbackTimer);
      pendingDestinyResourcesByPlayerRef.current.delete(playerId);

      if (latestIsPreludeRef.current) return;
      const merged = mergeDestinyResourceEvents(pending.events);
      if (merged.length === 0) return;

      if (latestDeferDiceVfxRef.current) {
        pendingDiceResourcesRef.current = [...pendingDiceResourcesRef.current, ...merged];
      } else {
        launchDiceResources(
          merged,
          latestStateRef.current,
          latestViewerIdRef.current,
          postLandDelayMs,
        );
      }
    },
    [launchDiceResources],
  );

  const handleDestinyDieLanded = useCallback(
    (playerId: string) => {
      flushPendingDestinyResources(playerId, 80);
    },
    [flushPendingDestinyResources],
  );

  const captureSummonCardRect = useCallback(
    (cardInstanceId: string) => {
      const rect =
        queryRect(`[data-floating-hand-card-id="${cardInstanceId}"]`) ??
        queryRect(`[data-hand-card-id="${cardInstanceId}"]`) ??
        queryRect(`[data-reveal-card-id="${cardInstanceId}"]`);
      if (rect) {
        capturedSummonRectsRef.current.set(cardInstanceId, rect);
      }
      capturedPaymentReserveRef.current = snapshotReserveSlotPointsByElement(viewerPlayer.id);
    },
    [viewerPlayer.id],
  );

  const captureTrayDieRect = useCallback((dieId: string) => {
    const rect = queryRect(`[data-tray-die-id="${dieId}"]`);
    if (rect) {
      capturedTrayDieRectsRef.current.set(dieId, rect);
    }
  }, []);

  const captureRevealCardRectsForVfx = useCallback(() => {
    if (typeof document === 'undefined') return;
    const map = new Map<string, SimpleRect>();
    const nodes = document.querySelectorAll<HTMLElement>('[data-reveal-card-id]');
    nodes.forEach((node) => {
      const id = node.dataset.revealCardId;
      if (!id) return;
      const r = node.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        map.set(id, { left: r.left, top: r.top, width: r.width, height: r.height });
      }
    });
    capturedRevealRectsRef.current = map;
  }, []);

  const captureTransmuteSourceRects = useCallback(
    (items?: readonly EnergySourceSlot[]) => {
      const reservePool = snapshotReserveSlotPointsByElement(viewerPlayer.id);
      if (!items || items.length === 0) {
        capturedTransmutePointsRef.current = null;
        return;
      }

      const usedReserveIdx = new Map<ElementType, number>();
      const points: Point2D[] = [];
      let allMatched = true;

      for (const item of items) {
        if (item.source === 'CARD' && item.cardInstanceId) {
          const cardRect = queryRect(`[data-inplay-card-id="${item.cardInstanceId}"]`);
          if (cardRect) {
            points.push({
              x: cardRect.left + cardRect.width / 2,
              y: cardRect.top + cardRect.height / 2,
            });
            continue;
          }
        }
        const list = reservePool.get(item.element);
        const idx = usedReserveIdx.get(item.element) ?? 0;
        if (list && idx < list.length) {
          points.push(list[idx]!);
          usedReserveIdx.set(item.element, idx + 1);
        } else {
          allMatched = false;
        }
      }

      capturedTransmutePointsRef.current = allMatched && points.length === items.length ? points : null;
    },
    [viewerPlayer.id],
  );

  const captureExchangeSourceRects = useCallback(
    (items?: readonly EnergySourceSlot[]) => {
      const reservePool = snapshotReserveSlotPointsByElement(viewerPlayer.id);
      if (!items || items.length === 0) {
        capturedExchangePointsRef.current = null;
        return;
      }

      const usedReserveIdx = new Map<ElementType, number>();
      const points: Point2D[] = [];
      let allMatched = true;

      for (const item of items) {
        if (item.source === 'CARD' && item.cardInstanceId) {
          const cardRect = queryRect(`[data-inplay-card-id="${item.cardInstanceId}"]`);
          if (cardRect) {
            points.push({
              x: cardRect.left + cardRect.width / 2,
              y: cardRect.top + cardRect.height / 2,
            });
            continue;
          }
        }
        const list = reservePool.get(item.element);
        const idx = usedReserveIdx.get(item.element) ?? 0;
        if (list && idx < list.length) {
          points.push(list[idx]!);
          usedReserveIdx.set(item.element, idx + 1);
        } else {
          allMatched = false;
        }
      }

      capturedExchangePointsRef.current = allMatched && points.length === items.length ? points : null;
    },
    [viewerPlayer.id],
  );

  const handleCrystalImpact = useCallback(
    (_effectId: string, playerId: string, delta: number, _label?: string) => {
      if (delta === 0) return;
      seqRef.current += 1;
      const pulseKey = seqRef.current;

      const rect = queryRect(`[data-crystal-anchor="${playerId}"]`);
      const anchorPoint = rect
        ? { x: rect.left + rect.width / 2, y: rect.top }
        : undefined;

      setPulsingCrystalPlayers((prev) => {
        const next = new Map(prev);
        next.set(playerId, { playerId, delta, key: pulseKey, anchorPoint });
        return next;
      });

      const timer = window.setTimeout(() => {
        setPulsingCrystalPlayers((prev) => {
          const current = prev.get(playerId);
          if (!current || current.key !== pulseKey) return prev;
          const next = new Map(prev);
          next.delete(playerId);
          return next;
        });
      }, 1250);
      timersRef.current.push(timer);
    },
    [],
  );

  const handleTransmuteComplete = useCallback((effectId: string) => {
    setTransmuteEffects((prev) => prev.filter((e) => e.id !== effectId));
  }, []);

  const handleSummonFlightComplete = useCallback((flight: CardSummonFlightItem) => {
    setSummonFlights((prev) => prev.filter((f) => f.id !== flight.id));

    setHiddenInPlayCardIds((prev) => {
      if (!prev.has(flight.cardInstanceId)) return prev;
      const next = new Set(prev);
      next.delete(flight.cardInstanceId);
      return next;
    });

    setArrivedInPlayCards((prev) => {
      const next = new Map(prev);
      next.set(flight.cardInstanceId, flight.category);
      return next;
    });

    const timer = window.setTimeout(() => {
      setArrivedInPlayCards((prev) => {
        if (!prev.has(flight.cardInstanceId)) return prev;
        const next = new Map(prev);
        next.delete(flight.cardInstanceId);
        return next;
      });
    }, 760);
    timersRef.current.push(timer);
  }, []);

  const handleDiePickLand = useCallback((flight: DiePickFlightItem) => {
    setHiddenPickedDiePlayerIds((prev) => {
      if (!prev.has(flight.playerId)) return prev;
      const next = new Set(prev);
      next.delete(flight.playerId);
      return next;
    });

    seqRef.current += 1;
    const pulseKey = seqRef.current;
    setArrivedPickedDiePlayers((prev) => {
      const next = new Map(prev);
      next.set(flight.playerId, pulseKey);
      return next;
    });

    const timer = window.setTimeout(() => {
      setArrivedPickedDiePlayers((prev) => {
        if (prev.get(flight.playerId) !== pulseKey) return prev;
        const next = new Map(prev);
        next.delete(flight.playerId);
        return next;
      });
    }, 680);
    timersRef.current.push(timer);
  }, []);

  const handleDiePickComplete = useCallback((flight: DiePickFlightItem) => {
    setDiePickFlights((prev) => prev.filter((f) => f.id !== flight.id));
    setHiddenPickedDiePlayerIds((prev) => {
      if (!prev.has(flight.playerId)) return prev;
      const next = new Set(prev);
      next.delete(flight.playerId);
      return next;
    });
  }, []);

  const handleDiceEnergySlotLand = useCallback(
    (
      _effectId: string,
      playerId: string,
      slotIndex: number | null,
      _element: ElementType,
      isFirstEnergyImpact: boolean,
      allEnergies: readonly ElementType[],
    ) => {
      if (slotIndex !== null) {
        setHiddenReserveSlotsByPlayer((prev) => {
          const existing = prev.get(playerId);
          if (!existing || !existing.has(slotIndex)) return prev;
          const next = new Map(prev);
          const nextSet = new Set(existing);
          nextSet.delete(slotIndex);
          if (nextSet.size === 0) {
            next.delete(playerId);
          } else {
            next.set(playerId, nextSet);
          }
          return next;
        });

        seqRef.current += 1;
        const arriveKey = seqRef.current;
        setArrivedReserveSlotsByPlayer((prev) => {
          const next = new Map(prev);
          const slotMap = new Map(next.get(playerId));
          slotMap.set(slotIndex, arriveKey);
          next.set(playerId, slotMap);
          return next;
        });

        const clearSlotTimer = window.setTimeout(() => {
          setArrivedReserveSlotsByPlayer((prev) => {
            const slotMap = prev.get(playerId);
            if (!slotMap || slotMap.get(slotIndex) !== arriveKey) return prev;
            const next = new Map(prev);
            const nextSlotMap = new Map(slotMap);
            nextSlotMap.delete(slotIndex);
            if (nextSlotMap.size === 0) {
              next.delete(playerId);
            } else {
              next.set(playerId, nextSlotMap);
            }
            return next;
          });
        }, 700);
        timersRef.current.push(clearSlotTimer);
      }

      if (isFirstEnergyImpact && allEnergies.length > 0) {
        seqRef.current += 1;
        const pulseKey = seqRef.current;
        const rect = queryRect(`[data-reserve-anchor="${playerId}"]`);
        const anchorPoint = rect
          ? { x: rect.left + rect.width / 2, y: rect.top }
          : undefined;

        setPulsingReservePlayers((prev) => {
          const next = new Map(prev);
          next.set(playerId, {
            playerId,
            energies: [...allEnergies],
            key: pulseKey,
            anchorPoint,
          });
          return next;
        });

        const clearReserveTimer = window.setTimeout(() => {
          setPulsingReservePlayers((prev) => {
            const curr = prev.get(playerId);
            if (!curr || curr.key !== pulseKey) return prev;
            const next = new Map(prev);
            next.delete(playerId);
            return next;
          });
        }, 1220);
        timersRef.current.push(clearReserveTimer);
      }
    },
    [],
  );

  const handleDiceGaugeImpact = useCallback(
    (_effectId: string, playerId: string, delta: number) => {
      if (delta <= 0) return;
      seqRef.current += 1;
      const pulseKey = seqRef.current;

      const rect = queryRect(`[data-gauge-anchor="${playerId}"]`);
      const anchorPoint = rect
        ? { x: rect.left + rect.width / 2, y: rect.top }
        : undefined;

      setPulsingGaugePlayers((prev) => {
        const next = new Map(prev);
        next.set(playerId, { playerId, delta, key: pulseKey, anchorPoint });
        return next;
      });

      const timer = window.setTimeout(() => {
        setPulsingGaugePlayers((prev) => {
          const curr = prev.get(playerId);
          if (!curr || curr.key !== pulseKey) return prev;
          const next = new Map(prev);
          next.delete(playerId);
          return next;
        });
      }, 1220);
      timersRef.current.push(timer);
    },
    [],
  );

  const handleDiceDestinyPointImpact = useCallback(
    (_effectId: string, playerId: string, delta: number) => {
      if (delta <= 0) return;
      seqRef.current += 1;
      const pulseKey = seqRef.current;

      const rect =
        queryRect(`[data-destiny-anchor="${playerId}"]`) ??
        queryRect(`[data-crystal-anchor="${playerId}"]`);
      const anchorPoint = rect
        ? { x: rect.left + rect.width / 2, y: rect.top }
        : undefined;

      setPulsingDestinyPlayers((prev) => {
        const next = new Map(prev);
        next.set(playerId, { playerId, delta, key: pulseKey, anchorPoint });
        return next;
      });

      const timer = window.setTimeout(() => {
        setPulsingDestinyPlayers((prev) => {
          const curr = prev.get(playerId);
          if (!curr || curr.key !== pulseKey) return prev;
          const next = new Map(prev);
          next.delete(playerId);
          return next;
        });
      }, 1220);
      timersRef.current.push(timer);
    },
    [],
  );

  const handleDiceResourceComplete = useCallback((effect: DiceResourceVfxItem) => {
    setDiceResourceEffects((prev) => prev.filter((e) => e.id !== effect.id));

    const concreteIndices = effect.targetReserveSlotIndices.filter(
      (n): n is number => n !== null,
    );
    if (concreteIndices.length > 0) {
      setHiddenReserveSlotsByPlayer((prev) => {
        const existing = prev.get(effect.playerId);
        if (!existing) return prev;
        let changed = false;
        const nextSet = new Set(existing);
        for (const idx of concreteIndices) {
          if (nextSet.delete(idx)) changed = true;
        }
        if (!changed) return prev;
        const next = new Map(prev);
        if (nextSet.size === 0) {
          next.delete(effect.playerId);
        } else {
          next.set(effect.playerId, nextSet);
        }
        return next;
      });
    }
  }, []);

  const launchSeasonTransition = useCallback((ev: ParsedSeasonTransitionVfxEvent) => {
    seqRef.current += 1;
    setActiveSeasonTransition({
      id: `st-${seqRef.current}`,
      fromSeason: ev.fromSeason,
      toSeason: ev.toSeason,
      fromYear: ev.fromYear,
      toYear: ev.toYear,
      fromMonth: ev.fromMonth,
      toMonth: ev.toMonth,
      steps: ev.steps,
      source: ev.source,
      yearChanged: ev.yearChanged,
      unlockedLibraryYear: ev.unlockedLibraryYear,
    });
  }, []);

  const triggerTrackMovePulse = useCallback(() => {
    seqRef.current += 1;
    const key = seqRef.current;
    setTrackMovePulseKey(key);
    const timer = window.setTimeout(() => {
      setTrackMovePulseKey((curr) => (curr === key ? 0 : curr));
    }, 760);
    timersRef.current.push(timer);
  }, []);

  const handleSeasonTransitionComplete = useCallback((transitionId: string) => {
    setActiveSeasonTransition((curr) => (curr && curr.id === transitionId ? null : curr));
  }, []);

  const handleConversionSlotLand = useCallback(
    (_effectId: string, playerId: string, slotIndex: number | null, _element: ElementType) => {
      if (slotIndex === null) return;
      setHiddenReserveSlotsByPlayer((prev) => {
        const existing = prev.get(playerId);
        if (!existing || !existing.has(slotIndex)) return prev;
        const next = new Map(prev);
        const nextSet = new Set(existing);
        nextSet.delete(slotIndex);
        if (nextSet.size === 0) {
          next.delete(playerId);
        } else {
          next.set(playerId, nextSet);
        }
        return next;
      });

      seqRef.current += 1;
      const arriveKey = seqRef.current;
      setArrivedReserveSlotsByPlayer((prev) => {
        const next = new Map(prev);
        const slotMap = new Map(next.get(playerId));
        slotMap.set(slotIndex, arriveKey);
        next.set(playerId, slotMap);
        return next;
      });

      const clearSlotTimer = window.setTimeout(() => {
        setArrivedReserveSlotsByPlayer((prev) => {
          const slotMap = prev.get(playerId);
          if (!slotMap || slotMap.get(slotIndex) !== arriveKey) return prev;
          const next = new Map(prev);
          const nextSlotMap = new Map(slotMap);
          nextSlotMap.delete(slotIndex);
          if (nextSlotMap.size === 0) {
            next.delete(playerId);
          } else {
            next.set(playerId, nextSlotMap);
          }
          return next;
        });
      }, 700);
      timersRef.current.push(clearSlotTimer);
    },
    [],
  );

  const handleConversionComplete = useCallback((effect: EnergyConversionVfxItem) => {
    setEnergyConversionEffects((prev) => prev.filter((e) => e.id !== effect.id));
    const concreteIndices = effect.targetReserveSlotIndices.filter((n): n is number => n !== null);
    if (concreteIndices.length > 0) {
      setHiddenReserveSlotsByPlayer((prev) => {
        const existing = prev.get(effect.playerId);
        if (!existing) return prev;
        let changed = false;
        const nextSet = new Set(existing);
        for (const idx of concreteIndices) {
          if (nextSet.delete(idx)) changed = true;
        }
        if (!changed) return prev;
        const next = new Map(prev);
        if (nextSet.size === 0) {
          next.delete(effect.playerId);
        } else {
          next.set(effect.playerId, nextSet);
        }
        return next;
      });
    }
  }, []);

  const handleReserveLossPulse = useCallback((playerId: string) => {
    seqRef.current += 1;
    const pulseKey = seqRef.current;
    setPulsingReserveLossPlayers((prev) => {
      const next = new Map(prev);
      next.set(playerId, pulseKey);
      return next;
    });
    const timer = window.setTimeout(() => {
      setPulsingReserveLossPlayers((prev) => {
        if (prev.get(playerId) !== pulseKey) return prev;
        const next = new Map(prev);
        next.delete(playerId);
        return next;
      });
    }, 760);
    timersRef.current.push(timer);
  }, []);

  const handleRemovalComplete = useCallback((effectId: string) => {
    setEnergyRemovalEffects((prev) => prev.filter((e) => e.id !== effectId));
  }, []);

  const handleCrystalFlowComplete = useCallback((effectId: string) => {
    setCrystalFlowEffects((prev) => prev.filter((e) => e.id !== effectId));
  }, []);

  const launchResourceEffects = useCallback(
    (
      payload: {
        conversions: readonly ParsedEnergyConversionVfxEvent[];
        removals: readonly ParsedEnergyRemovalVfxEvent[];
        crystalFlows: readonly ParsedCrystalFlowVfxEvent[];
      },
      currentState: GameState,
      viewerId: string,
    ) => {
      if (payload.conversions.length > 0) {
        const newConvs: EnergyConversionVfxItem[] = [];
        const newHiddenSlots = new Map<string, number[]>();

        payload.conversions.forEach((ev, idx) => {
          const isOpponent = ev.playerId !== viewerId;
          const actor = currentState.players.find((p) => p.id === ev.playerId);
          const targetReserveSlotIndices =
            ev.kind !== 'CONTAINER_LOAD' && ev.toEnergies.length > 0 && actor
              ? resolveTailReserveSlotIndices(actor.reserve, ev.toEnergies)
              : [];

          const sourcePoints =
            !isOpponent && ev.kind === 'EXCHANGE'
              ? (capturedExchangePointsRef.current ?? undefined)
              : undefined;
          if (!isOpponent && ev.kind === 'EXCHANGE') {
            capturedExchangePointsRef.current = null;
          }

          seqRef.current += 1;
          newConvs.push({
            id: `ec-${seqRef.current}`,
            playerId: ev.playerId,
            isOpponent,
            kind: ev.kind,
            fromEnergies: [...ev.fromEnergies],
            toEnergies: [...ev.toEnergies],
            fromCardInstanceIds: [...ev.fromCardInstanceIds],
            targetCardInstanceId: ev.targetCardInstanceId,
            sourceCardInstanceId: ev.sourceCardInstanceId,
            sourceLabel: ev.sourceLabel,
            targetReserveSlotIndices,
            sourcePoints,
            delayMs: idx * 140,
          });

          const concreteIndices = targetReserveSlotIndices.filter((n): n is number => n !== null);
          if (concreteIndices.length > 0) {
            const existing = newHiddenSlots.get(ev.playerId) ?? [];
            existing.push(...concreteIndices);
            newHiddenSlots.set(ev.playerId, existing);
          }
        });

        if (newHiddenSlots.size > 0) {
          setHiddenReserveSlotsByPlayer((prev) => {
            const next = new Map(prev);
            newHiddenSlots.forEach((indices, pid) => {
              const set = new Set(next.get(pid));
              for (const idx of indices) set.add(idx);
              next.set(pid, set);
            });
            return next;
          });
        }

        if (newConvs.length > 0) {
          setEnergyConversionEffects((curr) => [...curr, ...newConvs]);
        }
      }

      if (payload.removals.length > 0) {
        const newRemovals: EnergyRemovalVfxItem[] = payload.removals.map((ev, idx) => {
          seqRef.current += 1;
          return {
            id: `er-${seqRef.current}`,
            playerId: ev.playerId,
            isOpponent: ev.playerId !== viewerId,
            kind: ev.kind,
            energies: [...ev.energies],
            fromCardInstanceIds: [...ev.fromCardInstanceIds],
            sourceCardInstanceId: ev.sourceCardInstanceId,
            sourceLabel: ev.sourceLabel,
            delayMs: idx * 120,
          };
        });
        setEnergyRemovalEffects((curr) => [...curr, ...newRemovals]);
      }

      if (payload.crystalFlows.length > 0) {
        const newFlows: CrystalFlowVfxItem[] = payload.crystalFlows.map((ev, idx) => {
          seqRef.current += 1;
          if (ev.kind === 'STEAL') {
            return {
              id: `cf-${seqRef.current}`,
              kind: 'STEAL',
              victims: ev.victims.map((v) => ({ ...v })),
              targetPlayerId: ev.targetPlayerId,
              viewerId,
              gainAmount: ev.gainAmount,
              sourceCardInstanceId: ev.sourceCardInstanceId,
              sourceLabel: ev.sourceLabel,
              delayMs: idx * 140,
            };
          }
          if (ev.kind === 'LOSS') {
            return {
              id: `cf-${seqRef.current}`,
              kind: 'LOSS',
              playerId: ev.playerId,
              isOpponent: ev.playerId !== viewerId,
              amount: ev.amount,
              lossKind: ev.lossKind,
              sourceCardInstanceId: ev.sourceCardInstanceId,
              sourceLabel: ev.sourceLabel,
              delayMs: idx * 120,
            };
          }
          return {
            id: `cf-${seqRef.current}`,
            kind: 'GAIN',
            playerId: ev.playerId,
            isOpponent: ev.playerId !== viewerId,
            amount: ev.amount,
            sourceCardInstanceId: ev.sourceCardInstanceId,
            sourceLabel: ev.sourceLabel,
            delayMs: idx * 120,
          };
        });
        setCrystalFlowEffects((curr) => [...curr, ...newFlows]);
      }
    },
    [],
  );

  useEffect(() => {
    // 序章阶段直接清空特效并同步日志游标
    if (isPreludePhase) {
      prevViewerIdRef.current = viewerPlayer.id;
      lastLogIdRef.current = logs.length > 0 ? logs[logs.length - 1]!.id : 0;
      clearAllVfx(true);
      return;
    }

    const viewerChanged = prevViewerIdRef.current !== viewerPlayer.id;
    if (viewerChanged) {
      prevViewerIdRef.current = viewerPlayer.id;
      clearAllVfx(true);
    }

    const batch = extractNewVfxEvents(logs, lastLogIdRef.current);
    lastLogIdRef.current = batch.nextLastLogId;

    if (batch.reset) {
      clearAllVfx(true);
      return;
    }

    // 0. 四季迭代与时间轨推进：即使热座切换视角也保留，若隐私遮罩开启则暂存至揭开后播放；终局时跳过不遮挡结算大屏
    if (state.phase === 'GAME_OVER') {
      pendingSeasonTransitionRef.current = null;
      pendingResourceEffectsRef.current = { conversions: [], removals: [], crystalFlows: [] };
      setActiveSeasonTransition(null);
    } else {
      if (batch.seasonTrackMoves.length > 0 && !isPrivacyShieldOpen) {
        triggerTrackMovePulse();
      }
      if (batch.seasonTransitions.length > 0) {
        const latestTransition = batch.seasonTransitions[batch.seasonTransitions.length - 1]!;
        if (isPrivacyShieldOpen) {
          pendingSeasonTransitionRef.current = latestTransition;
        } else {
          launchSeasonTransition(latestTransition);
        }
      }
    }

    // 1. 季节骰 / 命运之骰资源获取：
    // 若处于时间骰封存仪式或热座隐私遮罩中，先入队暂存，待画面切回桌面再播放；
    // 若 3D 命运之骰正在飞向玩家骰位，则暂存至落地瞬间再从骰位爆发资源动效。
    if (batch.diceResources.length > 0) {
      if (deferDiceVfx) {
        pendingDiceResourcesRef.current = [
          ...pendingDiceResourcesRef.current,
          ...batch.diceResources,
        ];
      } else {
        const immediateEvents: ParsedDiceResourceVfxEvent[] = [];
        for (const ev of batch.diceResources) {
          const waitForDestinyLand =
            ev.kind === 'DESTINY' &&
            (Boolean(ev.afterDestinyRoll) ||
              Boolean(inFlightDestinyDiePlayerIdsRef.current?.has(ev.playerId)) ||
              pendingDestinyResourcesByPlayerRef.current.has(ev.playerId));
          if (waitForDestinyLand) {
            const existing = pendingDestinyResourcesByPlayerRef.current.get(ev.playerId);
            if (existing) {
              existing.events.push(ev);
            } else {
              const fallbackTimer = window.setTimeout(() => {
                flushPendingDestinyResources(ev.playerId, 0);
              }, 2100);
              pendingDestinyResourcesByPlayerRef.current.set(ev.playerId, {
                events: [ev],
                fallbackTimer,
              });
            }
          } else {
            immediateEvents.push(ev);
          }
        }
        if (immediateEvents.length > 0) {
          launchDiceResources(immediateEvents, state, viewerPlayer.id);
        }
      }
    }

    // 1.2 能量转化 / 能量移除 / 水晶消耗与汲取：
    // 若处于终局则跳过；若隐私遮罩开启（含热座轮末/换季扣水晶交接）则暂存至揭开后播放；
    // 否则非视角切换时直接播放。
    const hasResourceVfx =
      batch.energyConversions.length > 0 ||
      batch.energyRemovals.length > 0 ||
      batch.crystalFlows.length > 0;
    if (hasResourceVfx && state.phase !== 'GAME_OVER') {
      if (isPrivacyShieldOpen) {
        pendingResourceEffectsRef.current = {
          conversions: [
            ...pendingResourceEffectsRef.current.conversions,
            ...batch.energyConversions,
          ],
          removals: [...pendingResourceEffectsRef.current.removals, ...batch.energyRemovals],
          crystalFlows: [
            ...pendingResourceEffectsRef.current.crystalFlows,
            ...batch.crystalFlows,
          ],
        };
      } else if (!viewerChanged) {
        launchResourceEffects(
          {
            conversions: batch.energyConversions,
            removals: batch.energyRemovals,
            crystalFlows: batch.crystalFlows,
          },
          state,
          viewerPlayer.id,
        );
      }
    }

    // 热座切换视角时不回放旧视角的晶化/上场/选骰特效，仅保留上述新视角的骰子资源与暂存动效
    if (viewerChanged) {
      return;
    }

    // 1.5 选骰飞入个人/对手骰槽动效（热座隐私遮罩开启时跳过，避免遮罩层上穿透播放）
    if (batch.diePicks.length > 0 && !isPrivacyShieldOpen) {
      const newDiePicks: DiePickFlightItem[] = [];
      const newHiddenPickedPlayers: string[] = [];

      batch.diePicks.forEach((ev, idx) => {
        const actor = state.players.find((p) => p.id === ev.playerId);
        const die = state.board.currentRoundDice.find((d) => d.id === ev.dieId);
        if (!actor || !die) return;

        const isOpponent = ev.playerId !== viewerPlayer.id;
        const startRect = capturedTrayDieRectsRef.current.get(ev.dieId);
        capturedTrayDieRectsRef.current.delete(ev.dieId);

        seqRef.current += 1;
        newDiePicks.push({
          id: `dp-${seqRef.current}`,
          playerId: ev.playerId,
          playerName: actor.name,
          playerColor: actor.color,
          isOpponent,
          die,
          startRect,
          delayMs: idx * 110,
        });
        newHiddenPickedPlayers.push(ev.playerId);
      });

      if (newHiddenPickedPlayers.length > 0) {
        setHiddenPickedDiePlayerIds((curr) => {
          const next = new Set(curr);
          for (const pid of newHiddenPickedPlayers) next.add(pid);
          return next;
        });
      }

      if (newDiePicks.length > 0) {
        setDiePickFlights((curr) => [...curr, ...newDiePicks]);
      }
    }

    if (batch.transmutations.length === 0 && batch.summons.length === 0) {
      return;
    }

    const newTransmutes: TransmuteVfxItem[] = [];
    for (const ev of batch.transmutations) {
      const actor = state.players.find((p) => p.id === ev.playerId);
      const isOpponent = ev.playerId !== viewerPlayer.id;
      const isEnhanced =
        ev.source !== 'REGULAR' || (actor?.turnFlags.transmuteBonusFromAction ?? 0) > 0;
      const sourcePoints = !isOpponent ? (capturedTransmutePointsRef.current ?? undefined) : undefined;
      if (!isOpponent) {
        capturedTransmutePointsRef.current = null;
      }

      seqRef.current += 1;
      newTransmutes.push({
        id: `tx-${seqRef.current}`,
        playerId: ev.playerId,
        isOpponent,
        energies: ev.energies,
        crystalsGained: ev.crystalsGained,
        source: ev.source,
        isEnhanced,
        sourcePoints,
      });
    }

    const newSummons: CardSummonFlightItem[] = [];
    const newHiddenInPlay: string[] = [];

    batch.summons.forEach((ev, idx) => {
      const actor = state.players.find((p) => p.id === ev.playerId);
      const isOpponent = ev.playerId !== viewerPlayer.id;
      const def = getCardDefinition(ev.cardId);
      const instance = actor?.inPlay.find((c) => c.instanceId === ev.cardInstanceId);

      const startRect = !isOpponent
        ? (capturedSummonRectsRef.current.get(ev.cardInstanceId) ??
          capturedRevealRectsRef.current.get(ev.cardInstanceId))
        : undefined;
      if (!isOpponent) {
        capturedSummonRectsRef.current.delete(ev.cardInstanceId);
        capturedRevealRectsRef.current.delete(ev.cardInstanceId);
      }

      const paidEnergySourcePoints =
        !isOpponent && ev.paidEnergies.length > 0
          ? consumeElementPoints(ev.paidEnergies, capturedPaymentReserveRef.current)
          : undefined;

      seqRef.current += 1;
      newSummons.push({
        id: `sm-${seqRef.current}`,
        playerId: ev.playerId,
        playerName: actor?.name ?? '对手',
        isOpponent,
        cardId: ev.cardId,
        cardInstanceId: ev.cardInstanceId,
        instance,
        category: def.category,
        source: ev.source,
        startRect,
        paidEnergies: ev.paidEnergies,
        paidEnergySourcePoints,
        delayMs: idx * 140,
      });

      if (instance) {
        newHiddenInPlay.push(ev.cardInstanceId);
      }
    });

    if (batch.summons.length > 0) {
      capturedPaymentReserveRef.current.clear();
    }

    if (newHiddenInPlay.length > 0) {
      setHiddenInPlayCardIds((curr) => {
        const next = new Set(curr);
        for (const id of newHiddenInPlay) next.add(id);
        return next;
      });
    }

    if (newTransmutes.length > 0) {
      setTransmuteEffects((curr) => [...curr, ...newTransmutes]);
    }

    if (newSummons.length > 0) {
      setSummonFlights((curr) => [...curr, ...newSummons]);
    }
  }, [
    state,
    logs,
    viewerPlayer.id,
    isPreludePhase,
    deferDiceVfx,
    isPrivacyShieldOpen,
    clearAllVfx,
    flushPendingDestinyResources,
    launchDiceResources,
    launchResourceEffects,
    launchSeasonTransition,
    triggerTrackMovePulse,
  ]);

  // 当时间骰封存仪式 / 热座隐私遮罩结束时，立即释放暂存的季节骰资源动效
  useEffect(() => {
    if (isPreludePhase || deferDiceVfx) return;
    if (pendingDiceResourcesRef.current.length === 0) return;

    const queued = pendingDiceResourcesRef.current;
    pendingDiceResourcesRef.current = [];
    launchDiceResources(queued, state, viewerPlayer.id);
  }, [isPreludePhase, deferDiceVfx, state, viewerPlayer.id, launchDiceResources]);

  // 热座隐私遮罩揭开后，立即释放暂存的换季/跨年转场特效
  useEffect(() => {
    if (isPreludePhase || isPrivacyShieldOpen || state.phase === 'GAME_OVER') return;
    const queued = pendingSeasonTransitionRef.current;
    if (!queued) return;

    pendingSeasonTransitionRef.current = null;
    triggerTrackMovePulse();
    launchSeasonTransition(queued);
  }, [
    isPreludePhase,
    isPrivacyShieldOpen,
    state.phase,
    launchSeasonTransition,
    triggerTrackMovePulse,
  ]);

  // 热座隐私遮罩揭开后，立即释放暂存的能量转化/移除/水晶消耗特效
  useEffect(() => {
    if (isPreludePhase || isPrivacyShieldOpen || state.phase === 'GAME_OVER') return;
    const queued = pendingResourceEffectsRef.current;
    if (
      queued.conversions.length === 0 &&
      queued.removals.length === 0 &&
      queued.crystalFlows.length === 0
    ) {
      return;
    }

    pendingResourceEffectsRef.current = { conversions: [], removals: [], crystalFlows: [] };
    launchResourceEffects(queued, state, viewerPlayer.id);
  }, [
    isPreludePhase,
    isPrivacyShieldOpen,
    state,
    viewerPlayer.id,
    launchResourceEffects,
  ]);

  return {
    transmuteEffects,
    summonFlights,
    diceResourceEffects,
    diePickFlights,
    energyConversionEffects,
    energyRemovalEffects,
    crystalFlowEffects,
    activeSeasonTransition,
    trackMovePulseKey,
    hiddenInPlayCardIds,
    arrivedInPlayCards,
    pulsingCrystalPlayers,
    pulsingDiePlayers,
    hiddenPickedDiePlayerIds,
    arrivedPickedDiePlayers,
    hiddenReserveSlotsByPlayer,
    arrivedReserveSlotsByPlayer,
    pulsingReservePlayers,
    pulsingReserveLossPlayers,
    pulsingGaugePlayers,
    pulsingDestinyPlayers,
    captureSummonCardRect,
    captureTrayDieRect,
    captureTransmuteSourceRects,
    captureExchangeSourceRects,
    captureRevealCardRectsForVfx,
    handleCrystalImpact,
    handleTransmuteComplete,
    handleSummonFlightComplete,
    handleDiePickLand,
    handleDiePickComplete,
    handleDiceEnergySlotLand,
    handleDiceGaugeImpact,
    handleDiceDestinyPointImpact,
    handleDestinyDieLanded,
    handleDiceResourceComplete,
    handleConversionSlotLand,
    handleConversionComplete,
    handleReserveLossPulse,
    handleRemovalComplete,
    handleCrystalFlowComplete,
    handleSeasonTransitionComplete,
  };
}
