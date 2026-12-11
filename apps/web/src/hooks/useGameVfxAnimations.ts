import type { GameState, PlayerState } from '@seasons/engine';
import { getCardDefinition, type ElementType } from '@seasons/game-data';
import type { EnergySourceSlot } from '@seasons/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StructuredLogEntry } from '../adapters/GameClientAdapter';
import type { SimpleRect } from '../components/CardDrawFlightLayer';
import type { CardSummonFlightItem } from '../components/CardSummonFlightLayer';
import type { Point2D, TransmuteVfxItem } from '../components/TransmuteVfxLayer';
import { extractNewVfxEvents } from '../utils/gameVfxEvents';

export interface CrystalPulseInfo {
  playerId: string;
  delta: number;
  key: number;
  anchorPoint?: Point2D;
}

export interface UseGameVfxAnimationsResult {
  transmuteEffects: readonly TransmuteVfxItem[];
  summonFlights: readonly CardSummonFlightItem[];
  /** 正在飞向战场的卡牌 instanceId（在战场中暂以 opacity-0 占位避免重影） */
  hiddenInPlayCardIds: ReadonlySet<string>;
  /** 刚刚落阵的卡牌 instanceId -> 类别（用于触发紫金/炽金落阵微光） */
  arrivedInPlayCards: ReadonlyMap<string, 'ITEM' | 'FAMILIAR'>;
  /** 正在接收晶化水晶的玩家 ID -> 脉冲信息（用于水晶计数弹跳与 +N 浮字） */
  pulsingCrystalPlayers: ReadonlyMap<string, CrystalPulseInfo>;
  /** 点击手牌/确认护符费用前捕获卡牌与储备槽屏幕坐标 */
  captureSummonCardRect: (cardInstanceId: string) => void;
  /** 点击确认晶化前捕获每枚被晶化元素所在的储备槽/容器坐标 */
  captureTransmuteSourceRects: (items?: readonly EnergySourceSlot[]) => void;
  /** 亮牌中断提交前捕获亮牌槽坐标，用于免费召唤（圣杯/水晶球）无缝起飞 */
  captureRevealCardRectsForVfx: () => void;
  /** 晶化水晶首颗飞抵水晶徽章时触发徽章脉冲与 +N 浮字 */
  handleTransmuteCrystalImpact: (effectId: string, playerId: string, crystalsGained: number) => void;
  handleTransmuteComplete: (effectId: string) => void;
  handleSummonFlightComplete: (flight: CardSummonFlightItem) => void;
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

export function useGameVfxAnimations(
  state: GameState,
  logs: readonly StructuredLogEntry[],
  viewerPlayer: PlayerState,
  isPreludePhase: boolean,
): UseGameVfxAnimationsResult {
  const [transmuteEffects, setTransmuteEffects] = useState<TransmuteVfxItem[]>([]);
  const [summonFlights, setSummonFlights] = useState<CardSummonFlightItem[]>([]);
  const [hiddenInPlayCardIds, setHiddenInPlayCardIds] = useState<Set<string>>(() => new Set());
  const [arrivedInPlayCards, setArrivedInPlayCards] = useState<Map<string, 'ITEM' | 'FAMILIAR'>>(
    () => new Map(),
  );
  const [pulsingCrystalPlayers, setPulsingCrystalPlayers] = useState<Map<string, CrystalPulseInfo>>(
    () => new Map(),
  );

  const lastLogIdRef = useRef<number>(logs.length > 0 ? logs[logs.length - 1]!.id : 0);
  const prevViewerIdRef = useRef<string>(viewerPlayer.id);
  const seqRef = useRef<number>(0);
  const timersRef = useRef<number[]>([]);

  // 预捕获缓存：用户点击后至状态更新之间的精准 DOM 坐标
  const capturedSummonRectsRef = useRef<Map<string, SimpleRect>>(new Map());
  const capturedRevealRectsRef = useRef<Map<string, SimpleRect>>(new Map());
  const capturedPaymentReserveRef = useRef<Map<ElementType, Point2D[]>>(new Map());
  const capturedTransmutePointsRef = useRef<Point2D[] | null>(null);

  useEffect(() => {
    return () => {
      for (const t of timersRef.current) {
        window.clearTimeout(t);
      }
      timersRef.current = [];
    };
  }, []);

  const clearAllVfx = useCallback(() => {
    setTransmuteEffects([]);
    setSummonFlights([]);
    setHiddenInPlayCardIds(new Set());
    setArrivedInPlayCards(new Map());
    setPulsingCrystalPlayers(new Map());
    capturedSummonRectsRef.current.clear();
    capturedRevealRectsRef.current.clear();
    capturedPaymentReserveRef.current.clear();
    capturedTransmutePointsRef.current = null;
  }, []);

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

  const handleTransmuteCrystalImpact = useCallback(
    (_effectId: string, playerId: string, crystalsGained: number) => {
      if (crystalsGained <= 0) return;
      seqRef.current += 1;
      const pulseKey = seqRef.current;

      const rect = queryRect(`[data-crystal-anchor="${playerId}"]`);
      const anchorPoint = rect
        ? { x: rect.left + rect.width / 2, y: rect.top }
        : undefined;

      setPulsingCrystalPlayers((prev) => {
        const next = new Map(prev);
        next.set(playerId, { playerId, delta: crystalsGained, key: pulseKey, anchorPoint });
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
      }, 1200);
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

  useEffect(() => {
    // 视角切换（热座传机）或序章阶段时清理残留特效并同步日志游标
    if (prevViewerIdRef.current !== viewerPlayer.id || isPreludePhase) {
      prevViewerIdRef.current = viewerPlayer.id;
      lastLogIdRef.current = logs.length > 0 ? logs[logs.length - 1]!.id : 0;
      clearAllVfx();
      return;
    }

    const batch = extractNewVfxEvents(logs, lastLogIdRef.current);
    lastLogIdRef.current = batch.nextLastLogId;

    if (batch.reset) {
      clearAllVfx();
      return;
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
  }, [state, logs, viewerPlayer.id, isPreludePhase, clearAllVfx]);

  return {
    transmuteEffects,
    summonFlights,
    hiddenInPlayCardIds,
    arrivedInPlayCards,
    pulsingCrystalPlayers,
    captureSummonCardRect,
    captureTransmuteSourceRects,
    captureRevealCardRectsForVfx,
    handleTransmuteCrystalImpact,
    handleTransmuteComplete,
    handleSummonFlightComplete,
  };
}
