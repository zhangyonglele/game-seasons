import type { CardInstance, GameState, InterruptTask, PlayerState } from '@seasons/engine';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CardFlightItem, SimpleRect } from '../components/CardDrawFlightLayer';
import { isPreludePhaseName } from '../utils/tournamentOpeningVfx';

interface PrevSnapshot {
  version: number;
  phase: GameState['phase'];
  year: number;
  viewerId: string;
  drawPileCount: number;
  discardPileCount: number;
  viewerHandIds: Set<string>;
  viewerInPlayIds: Set<string>;
  viewerLib2Ids: Set<string>;
  viewerLib3Ids: Set<string>;
  opponentHandCounts: Record<string, number>;
  opponentInPlayCounts: Record<string, number>;
  visibleInterruptId: string | null;
  visibleRevealCards: CardInstance[];
}

export function extractRevealedDeckCards(
  task: InterruptTask | null,
  viewerPlayerId: string,
): CardInstance[] {
  if (!task || task.targetPlayerId !== viewerPlayerId) return [];
  if (task.type === 'CHOOSE_CARDS_FROM_REVEAL' || task.type === 'DISTRIBUTE_CARDS') {
    return (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
  }
  if (
    task.type === 'CHOOSE_CARD_MODE_OR_OPTION' &&
    task.onResolveEffectId === 'CARD_34_CRYSTAL_ORB_PEEK_DECISION'
  ) {
    return (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
  }
  return [];
}

function queryElementRect(selector: string): SimpleRect | undefined {
  if (typeof document === 'undefined') return undefined;
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return undefined;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return undefined;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function makeSnapshot(
  state: GameState,
  viewerPlayer: PlayerState,
  visibleInterrupt: InterruptTask | null,
): PrevSnapshot {
  const opponentHandCounts: Record<string, number> = {};
  const opponentInPlayCounts: Record<string, number> = {};
  for (const p of state.players) {
    if (p.id !== viewerPlayer.id) {
      opponentHandCounts[p.id] = p.hand.length;
      opponentInPlayCounts[p.id] = p.inPlay.length;
    }
  }
  return {
    version: state.version,
    phase: state.phase,
    year: state.board.year,
    viewerId: viewerPlayer.id,
    drawPileCount: state.drawPile.length,
    discardPileCount: state.discardPile.length,
    viewerHandIds: new Set(viewerPlayer.hand.map((c) => c.instanceId)),
    viewerInPlayIds: new Set(viewerPlayer.inPlay.map((c) => c.instanceId)),
    viewerLib2Ids: new Set(viewerPlayer.libraryYear2.map((c) => c.instanceId)),
    viewerLib3Ids: new Set(viewerPlayer.libraryYear3.map((c) => c.instanceId)),
    opponentHandCounts,
    opponentInPlayCounts,
    visibleInterruptId: visibleInterrupt?.id ?? null,
    visibleRevealCards: extractRevealedDeckCards(visibleInterrupt, viewerPlayer.id),
  };
}

export interface UseCardDrawAnimationsResult {
  flights: readonly CardFlightItem[];
  /** 正在飞入手牌、尚需在手牌槽中暂时隐形占位的卡牌 instanceId */
  hiddenHandCardIds: ReadonlySet<string>;
  /** 刚刚落地、触发入牌高亮微光的手牌 instanceId */
  arrivedHandCardIds: ReadonlySet<string>;
  /** 正在从卡兜飞向亮牌弹窗、尚需在弹窗中隐形占位的卡牌 instanceId */
  hiddenRevealCardIds: ReadonlySet<string>;
  /** 刚刚落入亮牌槽、触发微光的卡牌 instanceId */
  arrivedRevealCardIds: ReadonlySet<string>;
  /** 当前是否有卡牌正在从卡兜抽出 */
  isExtractingFromPouch: boolean;
  /** 当前是否有弃牌正在飞向暗置弃牌袋 */
  isReceivingDiscard: boolean;
  /** 在亮牌弹窗提交结算前捕获每张展示牌的屏幕坐标 */
  captureRevealCardRects: () => void;
  /** 单张飞行动画结束回调 */
  handleFlightComplete: (flight: CardFlightItem) => void;
}

export function useCardDrawAnimations(
  state: GameState,
  viewerPlayer: PlayerState,
  visibleInterrupt: InterruptTask | null,
): UseCardDrawAnimationsResult {
  const [flights, setFlights] = useState<CardFlightItem[]>([]);
  const [hiddenHandCardIds, setHiddenHandCardIds] = useState<Set<string>>(() => new Set());
  const [arrivedHandCardIds, setArrivedHandCardIds] = useState<Set<string>>(() => new Set());
  const [hiddenRevealCardIds, setHiddenRevealCardIds] = useState<Set<string>>(() => new Set());
  const [arrivedRevealCardIds, setArrivedRevealCardIds] = useState<Set<string>>(() => new Set());

  const prevRef = useRef<PrevSnapshot | null>(null);
  const flightSeqRef = useRef(0);
  const capturedRevealRectsRef = useRef<Map<string, SimpleRect>>(new Map());
  const arrivalTimersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const id of arrivalTimersRef.current) {
        window.clearTimeout(id);
      }
      arrivalTimersRef.current = [];
    };
  }, []);

  const captureRevealCardRects = useCallback(() => {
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

  const scheduleArrivalPulse = useCallback((kind: 'hand' | 'reveal', instanceId: string) => {
    const setter = kind === 'hand' ? setArrivedHandCardIds : setArrivedRevealCardIds;
    setter((prev) => {
      const next = new Set(prev);
      next.add(instanceId);
      return next;
    });
    const timer = window.setTimeout(() => {
      setter((prev) => {
        if (!prev.has(instanceId)) return prev;
        const next = new Set(prev);
        next.delete(instanceId);
        return next;
      });
    }, 680);
    arrivalTimersRef.current.push(timer);
  }, []);

  const handleFlightComplete = useCallback(
    (flight: CardFlightItem) => {
      setFlights((prev) => prev.filter((f) => f.id !== flight.id));

      if (
        flight.cardInstanceId &&
        (flight.kind === 'POUCH_TO_HAND' ||
          flight.kind === 'REVEAL_TO_HAND' ||
          flight.kind === 'LIBRARY_TO_HAND')
      ) {
        setHiddenHandCardIds((prev) => {
          if (!prev.has(flight.cardInstanceId!)) return prev;
          const next = new Set(prev);
          next.delete(flight.cardInstanceId!);
          return next;
        });
        scheduleArrivalPulse('hand', flight.cardInstanceId);
      }

      if (flight.cardInstanceId && flight.kind === 'POUCH_TO_REVEAL') {
        setHiddenRevealCardIds((prev) => {
          if (!prev.has(flight.cardInstanceId!)) return prev;
          const next = new Set(prev);
          next.delete(flight.cardInstanceId!);
          return next;
        });
        scheduleArrivalPulse('reveal', flight.cardInstanceId);
      }
    },
    [scheduleArrivalPulse],
  );

  useEffect(() => {
    const prev = prevRef.current;
    const nextSnap = makeSnapshot(state, viewerPlayer, visibleInterrupt);
    prevRef.current = nextSnap;

    // 首次挂载不触发动画
    if (!prev) return;

    // 视角切换（热座传机）、撤销或重开对局时清空残留飞行状态
    if (
      prev.viewerId !== nextSnap.viewerId ||
      nextSnap.version < prev.version ||
      isPreludePhaseName(nextSnap.phase)
    ) {
      setFlights([]);
      setHiddenHandCardIds(new Set());
      setHiddenRevealCardIds(new Set());
      capturedRevealRectsRef.current.clear();
      return;
    }

    // 刚从序章阶段切入锦标赛主桌面时不播放卡兜抽牌动画（由 TournamentOpeningVfxLayer 统一编排初始手牌派发）
    if (isPreludePhaseName(prev.phase)) {
      return;
    }

    const newFlights: CardFlightItem[] = [];
    const newHiddenHand: string[] = [];
    const newHiddenReveal: string[] = [];
    const handledHandIds = new Set<string>();

    // ---------- 1. 新的亮牌抽卡中断开启：卡牌从侧边卡兜竖向抽出飞入亮牌展示区 ----------
    if (
      nextSnap.visibleInterruptId !== null &&
      nextSnap.visibleInterruptId !== prev.visibleInterruptId &&
      nextSnap.visibleRevealCards.length > 0
    ) {
      nextSnap.visibleRevealCards.forEach((card, idx) => {
        flightSeqRef.current += 1;
        newFlights.push({
          id: `flight-${flightSeqRef.current}`,
          kind: 'POUCH_TO_REVEAL',
          cardId: card.cardId,
          instance: card,
          cardInstanceId: card.instanceId,
          targetSelector: `[data-reveal-card-id="${card.instanceId}"]`,
          delayMs: idx * 125,
          staggerIndex: idx,
          fromPouch: true,
        });
        newHiddenReveal.push(card.instanceId);
      });
    }

    // ---------- 2. 上一个亮牌中断刚结算完毕：选留牌飞入手牌，落选牌翻面归入暗置弃牌袋 ----------
    if (
      prev.visibleInterruptId !== null &&
      nextSnap.visibleInterruptId !== prev.visibleInterruptId &&
      prev.visibleRevealCards.length > 0
    ) {
      const currentHandById = new Map(viewerPlayer.hand.map((c) => [c.instanceId, c]));
      const currentInPlayIds = new Set(viewerPlayer.inPlay.map((c) => c.instanceId));
      const didDiscardGrow = nextSnap.discardPileCount > prev.discardPileCount;
      let keepIdx = 0;
      let discardIdx = 0;

      for (const card of prev.visibleRevealCards) {
        const startRect = capturedRevealRectsRef.current.get(card.instanceId);
        const keptCard = currentHandById.get(card.instanceId);

        if (keptCard && !prev.viewerHandIds.has(card.instanceId)) {
          handledHandIds.add(card.instanceId);
          flightSeqRef.current += 1;
          newFlights.push({
            id: `flight-${flightSeqRef.current}`,
            kind: 'REVEAL_TO_HAND',
            cardId: keptCard.cardId,
            instance: keptCard,
            cardInstanceId: keptCard.instanceId,
            targetSelector: `[data-hand-card-id="${keptCard.instanceId}"]`,
            startRect,
            delayMs: keepIdx * 80,
            staggerIndex: keepIdx,
            fromPouch: false,
          });
          newHiddenHand.push(keptCard.instanceId);
          keepIdx += 1;
        } else if (!currentInPlayIds.has(card.instanceId) && didDiscardGrow) {
          flightSeqRef.current += 1;
          newFlights.push({
            id: `flight-${flightSeqRef.current}`,
            kind: 'REVEAL_TO_DISCARD',
            cardId: card.cardId,
            instance: card,
            cardInstanceId: card.instanceId,
            startRect,
            delayMs: discardIdx * 75,
            staggerIndex: discardIdx,
            fromPouch: false,
          });
          discardIdx += 1;
        }
      }

      // 清理旧亮牌隐藏占位与捕获缓存
      setHiddenRevealCardIds((curr) => {
        if (curr.size === 0) return curr;
        const next = new Set(curr);
        for (const c of prev.visibleRevealCards) next.delete(c.instanceId);
        return next;
      });
      capturedRevealRectsRef.current.clear();
    }

    // ---------- 3. 直接加入手牌的新卡牌（跳过亮牌弹窗的直抽 / 跨年藏书解锁） ----------
    const directAdded = viewerPlayer.hand.filter(
      (c) => !prev.viewerHandIds.has(c.instanceId) && !handledHandIds.has(c.instanceId),
    );
    if (directAdded.length > 0) {
      let pouchDrawIdx = 0;
      let libDrawIdx = 0;

      for (const card of directAdded) {
        if (prev.viewerLib2Ids.has(card.instanceId) || prev.viewerLib3Ids.has(card.instanceId)) {
          const yearNum = prev.viewerLib2Ids.has(card.instanceId) ? 2 : 3;
          const libRect = queryElementRect(`[data-library-btn="${yearNum}"]`);
          flightSeqRef.current += 1;
          newFlights.push({
            id: `flight-${flightSeqRef.current}`,
            kind: 'LIBRARY_TO_HAND',
            cardId: card.cardId,
            instance: card,
            cardInstanceId: card.instanceId,
            targetSelector: `[data-hand-card-id="${card.instanceId}"]`,
            startRect: libRect,
            delayMs: libDrawIdx * 120,
            staggerIndex: libDrawIdx,
            fromPouch: false,
          });
          newHiddenHand.push(card.instanceId);
          libDrawIdx += 1;
        } else if (prev.viewerInPlayIds.has(card.instanceId)) {
          // 从己方战场收回手牌（如 #22 长颈阿姆苏格），不播放卡兜抽牌动画
          continue;
        } else {
          // 直接从牌库抽入手牌（如 #23 力量药水 / #31 元素护符火 / #36 吸血鬼王冠 / #38 贪婪恶魔）
          flightSeqRef.current += 1;
          newFlights.push({
            id: `flight-${flightSeqRef.current}`,
            kind: 'POUCH_TO_HAND',
            cardId: card.cardId,
            instance: card,
            cardInstanceId: card.instanceId,
            targetSelector: `[data-hand-card-id="${card.instanceId}"]`,
            delayMs: pouchDrawIdx * 140,
            staggerIndex: pouchDrawIdx,
            fromPouch: true,
          });
          newHiddenHand.push(card.instanceId);
          pouchDrawIdx += 1;
        }
      }
    }

    // ---------- 4. 对手从牌库抽牌（暗置卡牌从侧边卡兜抽出飞向对手席） ----------
    if (
      nextSnap.drawPileCount < prev.drawPileCount &&
      nextSnap.year === prev.year &&
      nextSnap.version > prev.version
    ) {
      let oppIdx = 0;
      for (const p of state.players) {
        if (p.id === viewerPlayer.id) continue;
        const prevHand = prev.opponentHandCounts[p.id] ?? p.hand.length;
        const prevInPlay = prev.opponentInPlayCounts[p.id] ?? p.inPlay.length;
        const handGain = p.hand.length - prevHand;
        const bouncedCount = Math.max(0, prevInPlay - p.inPlay.length);
        const netDraw = Math.max(0, Math.min(4, handGain - bouncedCount));
        for (let k = 0; k < netDraw; k++) {
          flightSeqRef.current += 1;
          newFlights.push({
            id: `flight-${flightSeqRef.current}`,
            kind: 'POUCH_TO_OPPONENT',
            targetSelector: `[data-opponent-id="${p.id}"]`,
            delayMs: oppIdx * 115,
            staggerIndex: oppIdx,
            fromPouch: true,
          });
          oppIdx += 1;
        }
      }
    }

    if (newHiddenHand.length > 0) {
      setHiddenHandCardIds((curr) => {
        const next = new Set(curr);
        for (const id of newHiddenHand) next.add(id);
        return next;
      });
    }
    if (newHiddenReveal.length > 0) {
      setHiddenRevealCardIds((curr) => {
        const next = new Set(curr);
        for (const id of newHiddenReveal) next.add(id);
        return next;
      });
    }
    if (newFlights.length > 0) {
      setFlights((curr) => [...curr, ...newFlights]);
    }
  }, [state, viewerPlayer, visibleInterrupt]);

  const isExtractingFromPouch = flights.some((f) => f.fromPouch);
  const isReceivingDiscard = flights.some((f) => f.kind === 'REVEAL_TO_DISCARD');

  return {
    flights,
    hiddenHandCardIds,
    arrivedHandCardIds,
    hiddenRevealCardIds,
    arrivedRevealCardIds,
    isExtractingFromPouch,
    isReceivingDiscard,
    captureRevealCardRects,
    handleFlightComplete,
  };
}
