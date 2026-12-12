import type { CardInstance, GameState } from '@seasons/engine';
import {
  getEnchantmentDefinition,
  getSpecialAbilityTokenDefinition,
  type SpecialAbilityTokenId,
} from '@seasons/game-data';
import { ArrowRight, ArrowRightLeft, BookOpen, Bot, CheckCircle2, GripVertical, Layers, Sparkles, Wand2 } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useGameStore } from '../store/gameStore';
import { playCardDraftLock, playCardFlipReveal, playCardSelectTick } from '../utils/cardSound';
import {
  computeDraftPoolStats,
  resolveDraftDrop,
  resolveDraftPackClick,
  type DraftSelectionState,
  type DraftZone,
} from '../utils/preludeDraft';
import {
  buildDraftedCardsSignature,
  computeSplitDropAssignments,
  createInitialSplitAssignments,
  getSplitColumnCards,
  type YearBucket,
} from '../utils/preludeSplit';
import {
  diffSplitAssignments,
  getBucketTheme,
  planDraftTransition,
  type BucketTheme,
  type DraftRoundSnapshot,
} from '../utils/preludeVfx';
import { buildTurnOrderLookup, computeRoundTurnOrder } from '../utils/turnOrder';
import type { SimpleRect } from './CardDrawFlightLayer';
import { PlayerLatencyBadge } from './PlayerLatencyBadge';
import { PowerCard } from './PowerCard';
import { PreludeCardVfxLayer, type PreludeFlightItem } from './PreludeCardVfxLayer';
import { PlayerOrderBadge } from './TurnOrderBar';

interface Props {
  state: GameState;
  viewerPlayerId: string;
  isBotTurn: boolean;
}

function toSimpleRect(r: DOMRect): SimpleRect {
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

interface PendingSplitDrag {
  pointerId: number;
  card: CardInstance;
  sourceBucket: YearBucket;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

interface ActiveSplitDrag {
  card: CardInstance;
  sourceBucket: YearBucket;
  width: number;
  height: number;
}

interface SplitDropTarget {
  bucket: YearBucket;
  canDrop: boolean;
  isFull: boolean;
  swapTargetCardId: string | null;
}

interface PendingDraftDrag {
  pointerId: number;
  card: CardInstance;
  sourceZone: DraftZone;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

interface ActiveDraftDrag {
  card: CardInstance;
  sourceZone: DraftZone;
  width: number;
  height: number;
}

const DRAG_ACTIVATION_PX = 6;
const DRAFT_GHOST_W = 156;
const DRAFT_GHOST_H = 182;

const DRAG_AURA_BY_THEME: Record<BucketTheme, string> = {
  amber: 'radial-gradient(circle, rgba(251,191,36,0.58) 0%, rgba(245,158,11,0.22) 56%, transparent 78%)',
  sky: 'radial-gradient(circle, rgba(56,189,248,0.58) 0%, rgba(14,165,233,0.22) 56%, transparent 78%)',
  violet: 'radial-gradient(circle, rgba(167,139,250,0.6) 0%, rgba(124,58,237,0.24) 56%, transparent 78%)',
  slate: 'radial-gradient(circle, rgba(226,232,240,0.45) 0%, rgba(148,163,184,0.18) 56%, transparent 78%)',
};

export function PreludeStage({ state, viewerPlayerId, isBotTurn }: Props) {
  const sendCommand = useGameStore((s) => s.sendCommand);
  const setHoveredCard = useGameStore((s) => s.setHoveredCard);
  const soundEnabled = useGameStore((s) => s.diceSoundEnabled);
  const isOnlineMatch = useGameStore((s) => s.isOnlineMatch);
  const online = useGameStore((s) => s.online);
  const botPlayerIds = useGameStore((s) => s.botPlayerIds);
  const prelude = state.prelude;
  const viewerPlayer = state.players.find((p) => p.id === viewerPlayerId)!;

  const getOnlinePlayerNetwork = (playerId: string) => {
    const seat = online.room?.seats.find((s) => s.playerId === playerId);
    const isSelf = playerId === online.playerId;
    const isOnline = seat ? seat.online : isSelf ? online.status === 'CONNECTED' : true;
    const latencyMs =
      online.playerLatencies[playerId] ??
      seat?.latencyMs ??
      (isSelf ? online.myLatencyMs : null);
    return { isOnline, latencyMs };
  };

  // Draft UI state
  const [draftSelection, setDraftSelection] = useState<DraftSelectionState>({
    selectedCardId: null,
    stagedInPool: false,
  });
  const draftSelectionRef = useRef<DraftSelectionState>(draftSelection);
  draftSelectionRef.current = draftSelection;
  const selectedDraftId = draftSelection.selectedCardId;
  const confirmedStagedCardIdRef = useRef<string | null>(null);
  const [showDraftedDrawer, setShowDraftedDrawer] = useState(true);

  // Split UI state: cardInstanceId -> 0 (pool) | 1 | 2 | 3
  const [assignments, setAssignments] = useState<Record<string, YearBucket>>({});
  const assignmentsRef = useRef<Record<string, YearBucket>>({});
  assignmentsRef.current = assignments;
  const [focusedCardId, setFocusedCardId] = useState<string | null>(null);

  // ==================== 序章选卡与分堆动画状态 ====================
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const packAreaRef = useRef<HTMLDivElement | null>(null);
  const packCardRectsRef = useRef<Map<string, SimpleRect>>(new Map());
  const packAreaRectRef = useRef<SimpleRect | null>(null);
  const prevDraftSnapRef = useRef<DraftRoundSnapshot | null>(null);
  const prevPhaseRef = useRef(state.phase);
  const prevBucketCountsRef = useRef<{ 1: number; 2: number; 3: number }>({ 1: 0, 2: 0, 3: 0 });
  const flightSeqRef = useRef(0);
  const timersRef = useRef<number[]>([]);

  const [flights, setFlights] = useState<PreludeFlightItem[]>([]);
  const [passBanner, setPassBanner] = useState<{
    key: number;
    passedToName: string;
    receivedFromName: string;
  } | null>(null);
  const [recentlyLandedDrafted, setRecentlyLandedDrafted] = useState<Record<string, boolean>>({});
  const [recentlyLandedSplit, setRecentlyLandedSplit] = useState<Record<string, BucketTheme>>({});
  const [completedBucketFlash, setCompletedBucketFlash] = useState<Record<1 | 2 | 3, boolean>>({
    1: false,
    2: false,
    3: false,
  });
  const [isSplitEntering, setIsSplitEntering] = useState(false);
  const [highlightAutoNinthId, setHighlightAutoNinthId] = useState<string | null>(null);

  // ==================== 三年藏书拖拽分堆状态 ====================
  const pendingDragRef = useRef<PendingSplitDrag | null>(null);
  const dragGhostRef = useRef<HTMLDivElement | null>(null);
  const dragPosRef = useRef<{
    left: number;
    top: number;
    width: number;
    height: number;
    lastX: number;
    tilt: number;
  } | null>(null);
  const hoverDropTargetRef = useRef<SplitDropTarget | null>(null);
  const suppressClickRef = useRef(false);
  const [activeDrag, setActiveDrag] = useState<ActiveSplitDrag | null>(null);
  const [hoverDropTarget, setHoverDropTarget] = useState<SplitDropTarget | null>(null);

  // ==================== 轮抽拖拽暂放状态 ====================
  const pendingDraftDragRef = useRef<PendingDraftDrag | null>(null);
  const draftDragGhostRef = useRef<HTMLDivElement | null>(null);
  const draftDragPosRef = useRef<{
    left: number;
    top: number;
    width: number;
    height: number;
    lastX: number;
    tilt: number;
  } | null>(null);
  const hoverDraftDropZoneRef = useRef<DraftZone | null>(null);
  const [activeDraftDrag, setActiveDraftDrag] = useState<ActiveDraftDrag | null>(null);
  const [hoverDraftDropZone, setHoverDraftDropZone] = useState<DraftZone | null>(null);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  useEffect(() => {
    return () => {
      for (const id of timersRef.current) {
        window.clearTimeout(id);
      }
      timersRef.current = [];
    };
  }, []);

  // 从活动飞行集合派生需隐身占位的卡槽，数学上杜绝卡牌滞留隐身
  const hiddenDraftCardIds = useMemo(() => {
    const set = new Set<string>();
    for (const f of flights) {
      if (f.kind === 'PACK_DEAL_IN') set.add(f.cardInstanceId);
    }
    return set;
  }, [flights]);

  const hiddenDraftedCardIds = useMemo(() => {
    const set = new Set<string>();
    for (const f of flights) {
      if (f.kind === 'PICK_TO_DRAFTED') set.add(f.cardInstanceId);
    }
    return set;
  }, [flights]);

  const hiddenSplitCardIds = useMemo(() => {
    const set = new Set<string>();
    for (const f of flights) {
      if (f.kind === 'SPLIT_MOVE') set.add(f.cardInstanceId);
    }
    return set;
  }, [flights]);

  const hiddenDraftStageCardIds = useMemo(() => {
    const set = new Set<string>();
    for (const f of flights) {
      if (f.kind === 'DRAFT_STAGE_MOVE') set.add(f.cardInstanceId);
    }
    return set;
  }, [flights]);

  const splitSize: 3 | 4 = prelude?.splitSize ?? 3;
  const [selectedMultiIds, setSelectedMultiIds] = useState<string[]>([]);
  const [selectedTokenId, setSelectedTokenId] = useState<SpecialAbilityTokenId | null>(null);

  const isEk03FinalDiscard =
    prelude?.mode === 'EK_03_NATURAL_SELECTION' &&
    prelude?.naturalSelectionStage === 'FINAL_DISCARD_1';

  const isDraftDiscardStep =
    state.phase === 'PRELUDE_DRAFT' &&
    prelude?.mode === 'EK_03_NATURAL_SELECTION' &&
    (prelude.naturalSelectionStage === 'INITIAL_DISCARD_1' ||
      prelude.naturalSelectionStage === 'FINAL_DISCARD_1');
  const myDraftLockedId =
    state.phase === 'PRELUDE_DRAFT' ? (prelude?.pendingDraftPicks[viewerPlayerId] ?? null) : null;
  const canDragDraft =
    state.phase === 'PRELUDE_DRAFT' &&
    prelude?.mode !== 'EK_01_SELECT_9_OF_18' &&
    !isDraftDiscardStep &&
    !isBotTurn &&
    myDraftLockedId === null;

  const currentPack: CardInstance[] = useMemo(
    () =>
      isEk03FinalDiscard
        ? (prelude?.draftedCards[viewerPlayerId] ?? [])
        : (prelude?.draftPacks[viewerPlayerId] ?? []),
    [prelude, viewerPlayerId, isEk03FinalDiscard],
  );
  const draftedCards: CardInstance[] = useMemo(
    () => prelude?.draftedCards[viewerPlayerId] ?? [],
    [prelude, viewerPlayerId],
  );
  const stagedDraftCard = useMemo(() => {
    if (
      state.phase !== 'PRELUDE_DRAFT' ||
      prelude?.mode === 'EK_01_SELECT_9_OF_18' ||
      isDraftDiscardStep ||
      !draftSelection.stagedInPool ||
      !draftSelection.selectedCardId
    ) {
      return null;
    }
    const activeId = myDraftLockedId ?? draftSelection.selectedCardId;
    return currentPack.find((c) => c.instanceId === activeId) ?? null;
  }, [
    state.phase,
    prelude?.mode,
    isDraftDiscardStep,
    draftSelection.stagedInPool,
    draftSelection.selectedCardId,
    myDraftLockedId,
    currentPack,
  ]);
  const draftedCardIdsKey = useMemo(
    () => buildDraftedCardsSignature(draftedCards),
    [draftedCards],
  );
  const mySubmitted = Boolean(prelude?.splitSubmitted[viewerPlayerId]);
  const turnOrderEntries = useMemo(() => computeRoundTurnOrder(state), [state]);
  const turnOrderByPlayerId = useMemo(
    () => buildTurnOrderLookup(turnOrderEntries),
    [turnOrderEntries],
  );
  const viewerOrder = turnOrderByPlayerId[viewerPlayerId];

  const viewerIdx = state.players.findIndex((p) => p.id === viewerPlayerId);
  const safeViewerIdx = viewerIdx >= 0 ? viewerIdx : 0;
  const nextClockwisePlayer =
    state.players[(safeViewerIdx + 1) % state.players.length] ?? viewerPlayer;
  const prevClockwisePlayer =
    state.players[(safeViewerIdx - 1 + state.players.length) % state.players.length] ?? viewerPlayer;

  const captureDraftPackRects = useCallback(() => {
    if (typeof document === 'undefined') return;
    if (packAreaRef.current) {
      const r = packAreaRef.current.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        packAreaRectRef.current = toSimpleRect(r);
      }
    }
    const nextMap = new Map<string, SimpleRect>();
    document.querySelectorAll<HTMLElement>('[data-draft-card-id]').forEach((el) => {
      const id = el.dataset.draftCardId;
      if (!id) return;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        nextMap.set(id, toSimpleRect(r));
      }
    });
    if (nextMap.size > 0) {
      packCardRectsRef.current = nextMap;
    }
  }, []);

  const captureSplitCardRects = useCallback((): Map<string, SimpleRect> => {
    const map = new Map<string, SimpleRect>();
    if (typeof document === 'undefined') return map;
    document.querySelectorAll<HTMLElement>('[data-split-card-id]').forEach((el) => {
      const id = el.dataset.splitCardId;
      if (!id) return;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        map.set(id, toSimpleRect(r));
      }
    });
    return map;
  }, []);

  // 滚动或窗口缩放时保持当前牌包屏幕坐标最新，确保传包与收牌飞行起点零偏移
  useEffect(() => {
    if (state.phase !== 'PRELUDE_DRAFT') return;
    const scroller = scrollContainerRef.current;
    const onUpdate = () => captureDraftPackRects();
    scroller?.addEventListener('scroll', onUpdate, { passive: true });
    window.addEventListener('resize', onUpdate, { passive: true });
    return () => {
      scroller?.removeEventListener('scroll', onUpdate);
      window.removeEventListener('resize', onUpdate);
    };
  }, [state.phase, captureDraftPackRects]);

  // Reset local selection when player / draftRound / phase changes
  useEffect(() => {
    const empty: DraftSelectionState = { selectedCardId: null, stagedInPool: false };
    draftSelectionRef.current = empty;
    setDraftSelection(empty);
    confirmedStagedCardIdRef.current = null;
    setSelectedMultiIds([]);
    setSelectedTokenId(null);
  }, [viewerPlayerId, prelude?.draftRound, state.phase]);

  // Reset split assignments only when entering PRELUDE_SPLIT, switching viewer, or the drafted card IDs actually change
  useEffect(() => {
    if (state.phase === 'PRELUDE_SPLIT') {
      const cardIds = draftedCardIdsKey ? draftedCardIdsKey.split('|') : [];
      const initial = createInitialSplitAssignments(cardIds);
      assignmentsRef.current = initial;
      setAssignments(initial);
      setFocusedCardId(cardIds[0] ?? null);
      prevBucketCountsRef.current = { 1: 0, 2: 0, 3: 0 };
    }
  }, [state.phase, viewerPlayerId, draftedCardIdsKey]);

  // ==================== 轮抽阶段动画编排（useLayoutEffect 消除首帧闪烁） ====================
  useLayoutEffect(() => {
    if (!prelude) return;

    const prevPhase = prevPhaseRef.current;
    prevPhaseRef.current = state.phase;

    if (state.phase !== 'PRELUDE_DRAFT') {
      // 从 PRELUDE_DRAFT 切入 PRELUDE_SPLIT：清空轮抽飞行并触发 9 张分堆牌优雅入场
      if (state.phase === 'PRELUDE_SPLIT' && prevPhase !== 'PRELUDE_SPLIT') {
        prevDraftSnapRef.current = null;
        setFlights((prev) => prev.filter((f) => f.kind === 'SPLIT_MOVE'));
        setPassBanner(null);
        setIsSplitEntering(true);
        scheduleTimer(() => setIsSplitEntering(false), 900);
        if (prevPhase === 'PRELUDE_DRAFT' && draftedCards.length === 9) {
          const ninth = draftedCards[draftedCards.length - 1]!;
          setHighlightAutoNinthId(ninth.instanceId);
          scheduleTimer(() => setHighlightAutoNinthId(null), 2600);
          playCardFlipReveal(soundEnabled, 3);
        }
      }
      return;
    }

    const myLockedId = prelude.pendingDraftPicks[viewerPlayerId] ?? null;
    const nextSnap: DraftRoundSnapshot = {
      viewerPlayerId,
      draftRound: prelude.draftRound,
      pack: currentPack,
      draftedIds: draftedCards.map((c) => c.instanceId),
      lockedCardId: myLockedId,
    };

    const plan = planDraftTransition(prevDraftSnapRef.current, nextSnap);
    const cachedRects = new Map(packCardRectsRef.current);
    const livePackRectRaw = packAreaRef.current?.getBoundingClientRect();
    const livePackRect =
      livePackRectRaw && livePackRectRaw.width > 0 && livePackRectRaw.height > 0
        ? toSimpleRect(livePackRectRaw)
        : undefined;
    const cachedPackArea = packAreaRectRef.current ?? livePackRect;

    prevDraftSnapRef.current = nextSnap;

    const hasDraftAnimations =
      plan.newlyDraftedCards.length > 0 ||
      plan.passedOutCards.length > 0 ||
      plan.dealInCards.length > 0;

    if (hasDraftAnimations) {
      const spawned: PreludeFlightItem[] = [];

      // 1) 已选卡牌弧线飞入「已选牌库」（若本轮确认前已通过拖拽暂放进卡池，则直接在原位亮起锁定光效，不再重复飞行）
      const confirmedStagedId = confirmedStagedCardIdRef.current;
      confirmedStagedCardIdRef.current = null;
      plan.newlyDraftedCards.forEach((card, idx) => {
        if (confirmedStagedId && confirmedStagedId === card.instanceId) {
          const cardId = card.instanceId;
          setRecentlyLandedDrafted((prev) => ({ ...prev, [cardId]: true }));
          scheduleTimer(() => {
            setRecentlyLandedDrafted((prev) => {
              if (!prev[cardId]) return prev;
              const next = { ...prev };
              delete next[cardId];
              return next;
            });
          }, 620);
          return;
        }
        spawned.push({
          id: `pick-${++flightSeqRef.current}-${card.instanceId}`,
          kind: 'PICK_TO_DRAFTED',
          cardId: card.cardId,
          instance: card,
          cardInstanceId: card.instanceId,
          startRect: cachedRects.get(card.instanceId),
          targetSelector: `[data-drafted-card-id="${card.instanceId}"]`,
          fallbackTargetSelector: '[data-drafted-drawer-anchor]',
          packAreaRect: cachedPackArea,
          delayMs: idx * 70,
          staggerIndex: idx,
          batchSize: plan.newlyDraftedCards.length,
        });
      });

      // 2) 剩余牌包翻回卡背并顺时针向右传给下家
      plan.passedOutCards.forEach((card, idx) => {
        spawned.push({
          id: `pass-${++flightSeqRef.current}-${card.instanceId}`,
          kind: 'PACK_PASS_OUT',
          cardId: card.cardId,
          instance: card,
          cardInstanceId: card.instanceId,
          startRect: cachedRects.get(card.instanceId),
          packAreaRect: cachedPackArea,
          delayMs: 25 + idx * 18,
          staggerIndex: idx,
          batchSize: plan.passedOutCards.length,
        });
      });

      // 3) 新一轮牌包（首轮从牌堆 / 后续从左侧上家）发牌并 3D 翻面揭晓
      const dealBaseDelay = plan.isClockwisePass ? 220 : 40;
      const dealStagger = plan.dealInCards.length >= 7 ? 44 : 54;
      plan.dealInCards.forEach((card, idx) => {
        spawned.push({
          id: `deal-${++flightSeqRef.current}-${card.instanceId}`,
          kind: 'PACK_DEAL_IN',
          cardId: card.cardId,
          instance: card,
          cardInstanceId: card.instanceId,
          targetSelector: `[data-draft-card-id="${card.instanceId}"]`,
          dealOrigin: plan.dealOrigin,
          packAreaRect: cachedPackArea,
          delayMs: dealBaseDelay + idx * dealStagger,
          staggerIndex: idx,
          batchSize: plan.dealInCards.length,
        });
      });

      // 替换旧批次的 PACK_DEAL_IN 与 DRAFT_STAGE_MOVE（避免快速连续推进导致旧槽位闪烁），同时保留刚启动的飞行
      setFlights((prev) => [
        ...prev.filter((f) => f.kind !== 'PACK_DEAL_IN' && f.kind !== 'DRAFT_STAGE_MOVE'),
        ...spawned,
      ]);

      if (plan.isClockwisePass) {
        const bannerKey = ++flightSeqRef.current;
        setPassBanner({
          key: bannerKey,
          passedToName: nextClockwisePlayer.name,
          receivedFromName: prevClockwisePlayer.name,
        });
        scheduleTimer(() => {
          setPassBanner((curr) => (curr && curr.key === bannerKey ? null : curr));
        }, 1500);
      }
    }

    // 同步捕获新一轮 DOM 槽位坐标，供下一次传包使用
    captureDraftPackRects();
  }, [
    prelude,
    state.phase,
    viewerPlayerId,
    currentPack,
    draftedCards,
    nextClockwisePlayer.name,
    prevClockwisePlayer.name,
    soundEnabled,
    captureDraftPackRects,
    scheduleTimer,
  ]);

  const handleFlightComplete = useCallback(
    (flight: PreludeFlightItem) => {
      setFlights((prev) => prev.filter((f) => f.id !== flight.id));

      if (
        flight.kind === 'PICK_TO_DRAFTED' ||
        (flight.kind === 'DRAFT_STAGE_MOVE' && flight.theme === 'amber')
      ) {
        const cardId = flight.cardInstanceId;
        setRecentlyLandedDrafted((prev) => ({ ...prev, [cardId]: true }));
        scheduleTimer(() => {
          setRecentlyLandedDrafted((prev) => {
            if (!prev[cardId]) return prev;
            const next = { ...prev };
            delete next[cardId];
            return next;
          });
        }, 620);
      } else if (flight.kind === 'SPLIT_MOVE') {
        const cardId = flight.cardInstanceId;
        const theme = flight.theme ?? 'slate';
        setRecentlyLandedSplit((prev) => ({ ...prev, [cardId]: theme }));
        scheduleTimer(() => {
          setRecentlyLandedSplit((prev) => {
            if (!prev[cardId]) return prev;
            const next = { ...prev };
            delete next[cardId];
            return next;
          });
        }, 600);
      }
    },
    [scheduleTimer],
  );

  const draftedStats = useMemo(
    () => computeDraftPoolStats(draftedCards, stagedDraftCard),
    [draftedCards, stagedDraftCard],
  );

  const bucketCounts = useMemo(() => {
    const counts = { 0: 0, 1: 0, 2: 0, 3: 0 };
    for (const c of draftedCards) {
      const b = assignments[c.instanceId] ?? 0;
      counts[b] += 1;
    }
    return counts;
  }, [draftedCards, assignments]);

  // 当任意年份列刚好凑满 3/3 时触发翠绿完成脉冲
  useEffect(() => {
    if (state.phase !== 'PRELUDE_SPLIT' || mySubmitted) return;
    const prev = prevBucketCountsRef.current;
    const newlyCompleted: (1 | 2 | 3)[] = [];
    for (const yr of [1, 2, 3] as const) {
      if (prev[yr] < splitSize && bucketCounts[yr] === splitSize) {
        newlyCompleted.push(yr);
      }
    }
    prevBucketCountsRef.current = {
      1: bucketCounts[1],
      2: bucketCounts[2],
      3: bucketCounts[3],
    };
    if (newlyCompleted.length > 0) {
      setCompletedBucketFlash((curr) => {
        const next = { ...curr };
        for (const yr of newlyCompleted) next[yr] = true;
        return next;
      });
      scheduleTimer(() => {
        setCompletedBucketFlash((curr) => {
          const next = { ...curr };
          for (const yr of newlyCompleted) next[yr] = false;
          return next;
        });
      }, 900);
    }
  }, [state.phase, mySubmitted, bucketCounts, scheduleTimer]);

  const applySplitAssignmentsWithFlight = useCallback(
    (
      computeNext: (prev: Record<string, YearBucket>) => Record<string, YearBucket>,
      options?: { overrideStartRects?: ReadonlyMap<string, SimpleRect> },
    ) => {
      if (mySubmitted) return;
      const prev = assignmentsRef.current;
      const next = computeNext(prev);
      if (next === prev) return;

      const moves = diffSplitAssignments(draftedCards, prev, next);
      const startRects = moves.length > 0 ? captureSplitCardRects() : new Map<string, SimpleRect>();
      setHoveredCard(null);
      assignmentsRef.current = next;
      setAssignments(next);

      if (moves.length > 0) {
        const movedIdSet = new Set(moves.map((m) => m.card.instanceId));
        const spawned: PreludeFlightItem[] = moves.map((m, idx) => ({
          id: `split-${++flightSeqRef.current}-${m.card.instanceId}`,
          kind: 'SPLIT_MOVE',
          cardId: m.card.cardId,
          instance: m.card,
          cardInstanceId: m.card.instanceId,
          startRect:
            options?.overrideStartRects?.get(m.card.instanceId) ??
            startRects.get(m.card.instanceId),
          targetSelector: `[data-split-card-id="${m.card.instanceId}"]`,
          theme: getBucketTheme(m.toBucket),
          delayMs: moves.length > 1 ? idx * 36 : 0,
          staggerIndex: idx,
          batchSize: moves.length,
        }));

        // 同一张卡若已在半空中，立即替换为新落点飞行
        setFlights((curr) => [
          ...curr.filter((f) => !(f.kind === 'SPLIT_MOVE' && movedIdSet.has(f.cardInstanceId))),
          ...spawned,
        ]);
      }
    },
    [mySubmitted, captureSplitCardRects, draftedCards, setHoveredCard],
  );

  const assignCardToBucket = useCallback(
    (cardId: string, bucket: YearBucket) => {
      applySplitAssignmentsWithFlight((prev) =>
        computeSplitDropAssignments(prev, cardId, bucket, undefined, splitSize),
      );
    },
    [applySplitAssignmentsWithFlight, splitSize],
  );

  // ==================== 拖拽命中检测与指针事件生命周期 ====================
  const resolveSplitDropTarget = useCallback(
    (
      clientX: number,
      clientY: number,
      draggedCardId: string,
      sourceBucket: YearBucket,
    ): SplitDropTarget | null => {
      if (typeof document === 'undefined') return null;
      const zones = document.querySelectorAll<HTMLElement>('[data-split-drop-bucket]');
      let matchedBucket: YearBucket | null = null;
      let matchedZoneEl: HTMLElement | null = null;

      zones.forEach((el) => {
        if (matchedBucket !== null) return;
        const r = el.getBoundingClientRect();
        if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
          const raw = Number(el.dataset.splitDropBucket);
          if (raw === 0 || raw === 1 || raw === 2 || raw === 3) {
            matchedBucket = raw;
            matchedZoneEl = el;
          }
        }
      });

      if (matchedBucket === null) return null;
      const targetBucket = matchedBucket as YearBucket;
      if (targetBucket === sourceBucket) {
        return { bucket: targetBucket, canDrop: false, isFull: false, swapTargetCardId: null };
      }
      if (targetBucket === 0) {
        return { bucket: 0, canDrop: true, isFull: false, swapTargetCardId: null };
      }

      const currAssign = assignmentsRef.current;
      const countInTarget = Object.entries(currAssign).filter(
        ([id, b]) => b === targetBucket && id !== draggedCardId,
      ).length;
      if (countInTarget < splitSize) {
        return { bucket: targetBucket, canDrop: true, isFull: false, swapTargetCardId: null };
      }

      // 目标列已满 3 张：检测是否悬停在某张具体卡牌上以支持直接互换
      let swapId: string | null = null;
      const cardEls = (matchedZoneEl as HTMLElement | null)?.querySelectorAll<HTMLElement>(
        '[data-split-card-id]',
      );
      cardEls?.forEach((cardEl) => {
        if (swapId !== null) return;
        const cid = cardEl.dataset.splitCardId;
        if (!cid || cid === draggedCardId || currAssign[cid] !== targetBucket) return;
        const r = cardEl.getBoundingClientRect();
        if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
          swapId = cid;
        }
      });

      return {
        bucket: targetBucket,
        canDrop: swapId !== null,
        isFull: true,
        swapTargetCardId: swapId,
      };
    },
    [splitSize],
  );

  const handleSplitCardPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>, card: CardInstance, sourceBucket: YearBucket) => {
      if (state.phase !== 'PRELUDE_SPLIT' || mySubmitted || isBotTurn) return;
      if (e.button !== 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      pendingDragRef.current = {
        pointerId: e.pointerId,
        card,
        sourceBucket,
        startX: e.clientX,
        startY: e.clientY,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
        width: rect.width,
        height: rect.height,
      };
    },
    [state.phase, mySubmitted, isBotTurn],
  );

  // 拖拽刚启动首帧立即定位悬浮卡，消除首帧跳变
  useLayoutEffect(() => {
    if (!activeDrag || !dragGhostRef.current || !dragPosRef.current) return;
    const pos = dragPosRef.current;
    dragGhostRef.current.style.transform = `translate3d(${pos.left.toFixed(1)}px, ${pos.top.toFixed(1)}px, 0) scale(1.06) rotateZ(${pos.tilt.toFixed(2)}deg)`;
  }, [activeDrag]);

  // 当切离 PRELUDE_SPLIT 或已锁定时确保清理拖拽状态
  useEffect(() => {
    if (state.phase === 'PRELUDE_SPLIT' && !mySubmitted && !isBotTurn) return;
    pendingDragRef.current = null;
    dragPosRef.current = null;
    hoverDropTargetRef.current = null;
    setActiveDrag(null);
    setHoverDropTarget(null);
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
  }, [state.phase, mySubmitted, isBotTurn]);

  useEffect(() => {
    if (state.phase !== 'PRELUDE_SPLIT' || mySubmitted || isBotTurn) return;

    const cleanupDragChrome = () => {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    const onPointerMove = (e: PointerEvent) => {
      const pending = pendingDragRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;

      const dist = Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY);
      if (!dragPosRef.current) {
        if (dist < DRAG_ACTIVATION_PX) return;

        // 超过拖拽阈值：正式起拖
        const left = e.clientX - pending.offsetX;
        const top = e.clientY - pending.offsetY;
        dragPosRef.current = {
          left,
          top,
          width: pending.width,
          height: pending.height,
          lastX: e.clientX,
          tilt: 0,
        };
        suppressClickRef.current = true;
        setHoveredCard(null);
        setFocusedCardId(pending.card.instanceId);
        playCardSelectTick(soundEnabled);
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';
        setActiveDrag({
          card: pending.card,
          sourceBucket: pending.sourceBucket,
          width: pending.width,
          height: pending.height,
        });
      }

      const pos = dragPosRef.current;
      const dx = e.clientX - pos.lastX;
      pos.lastX = e.clientX;
      pos.left = e.clientX - pending.offsetX;
      pos.top = e.clientY - pending.offsetY;
      pos.tilt = Math.max(-10, Math.min(10, pos.tilt * 0.72 + dx * 0.55));

      if (dragGhostRef.current) {
        dragGhostRef.current.style.transform = `translate3d(${pos.left.toFixed(1)}px, ${pos.top.toFixed(1)}px, 0) scale(1.06) rotateZ(${pos.tilt.toFixed(2)}deg)`;
      }

      const nextTarget = resolveSplitDropTarget(
        e.clientX,
        e.clientY,
        pending.card.instanceId,
        pending.sourceBucket,
      );
      const prevTarget = hoverDropTargetRef.current;
      if (
        prevTarget?.bucket !== nextTarget?.bucket ||
        prevTarget?.canDrop !== nextTarget?.canDrop ||
        prevTarget?.isFull !== nextTarget?.isFull ||
        prevTarget?.swapTargetCardId !== nextTarget?.swapTargetCardId
      ) {
        hoverDropTargetRef.current = nextTarget;
        setHoverDropTarget(nextTarget);
      }
    };

    const finishDrag = (e: PointerEvent, cancelled: boolean) => {
      const pending = pendingDragRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;

      const pos = dragPosRef.current;
      pendingDragRef.current = null;
      dragPosRef.current = null;
      cleanupDragChrome();

      if (!pos) {
        // 未触发拖拽，交由正常点击逻辑处理
        return;
      }

      const finalTarget = cancelled
        ? null
        : resolveSplitDropTarget(
            e.clientX,
            e.clientY,
            pending.card.instanceId,
            pending.sourceBucket,
          );
      hoverDropTargetRef.current = null;
      setHoverDropTarget(null);
      setActiveDrag(null);

      // 短暂屏蔽紧随 pointerup 的合成 click 事件，避免拖拽松手误触点选
      scheduleTimer(() => {
        suppressClickRef.current = false;
      }, 90);

      const releaseRect: SimpleRect = {
        left: pos.left,
        top: pos.top,
        width: pos.width,
        height: pos.height,
      };

      if (finalTarget && finalTarget.canDrop) {
        const overrideStartRects = new Map<string, SimpleRect>([
          [pending.card.instanceId, releaseRect],
        ]);
        applySplitAssignmentsWithFlight(
          (prev) =>
            computeSplitDropAssignments(
              prev,
              pending.card.instanceId,
              finalTarget.bucket,
              finalTarget.swapTargetCardId,
              splitSize,
            ),
          { overrideStartRects },
        );
      } else {
        // 未落入有效区域：从当前悬浮位置平滑弹回原卡槽
        const snapFlight: PreludeFlightItem = {
          id: `snap-${++flightSeqRef.current}-${pending.card.instanceId}`,
          kind: 'SPLIT_MOVE',
          cardId: pending.card.cardId,
          instance: pending.card,
          cardInstanceId: pending.card.instanceId,
          startRect: releaseRect,
          targetSelector: `[data-split-card-id="${pending.card.instanceId}"]`,
          theme: getBucketTheme(pending.sourceBucket),
          delayMs: 0,
          staggerIndex: 0,
          batchSize: 1,
          muteAudio: true,
        };
        setFlights((curr) => [
          ...curr.filter(
            (f) => !(f.kind === 'SPLIT_MOVE' && f.cardInstanceId === pending.card.instanceId),
          ),
          snapFlight,
        ]);
      }
    };

    const onPointerUp = (e: PointerEvent) => finishDrag(e, false);
    const onPointerCancel = (e: PointerEvent) => finishDrag(e, true);

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    return () => {
      cleanupDragChrome();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
    };
  }, [
    state.phase,
    mySubmitted,
    isBotTurn,
    soundEnabled,
    splitSize,
    setHoveredCard,
    resolveSplitDropTarget,
    applySplitAssignmentsWithFlight,
    scheduleTimer,
  ]);

  // ==================== 轮抽拖拽暂放命中检测与指针事件生命周期 ====================
  const measureDraftCardRect = useCallback((cardInstanceId: string): SimpleRect | undefined => {
    if (typeof document === 'undefined') return undefined;
    const el =
      document.querySelector<HTMLElement>(`[data-draft-card-id="${cardInstanceId}"]`) ??
      document.querySelector<HTMLElement>(`[data-draft-staged-card-id="${cardInstanceId}"]`);
    if (!el) return undefined;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? toSimpleRect(r) : undefined;
  }, []);

  const spawnDraftStageFlights = useCallback(
    (
      moves: Array<{
        card: CardInstance;
        startRect?: SimpleRect;
        targetSelector: string;
        fallbackTargetSelector?: string;
        theme: BucketTheme;
        muteAudio?: boolean;
      }>,
    ) => {
      if (moves.length === 0) return;
      const movedIdSet = new Set(moves.map((m) => m.card.instanceId));
      const spawned: PreludeFlightItem[] = moves.map((m, idx) => ({
        id: `draft-stage-${++flightSeqRef.current}-${m.card.instanceId}`,
        kind: 'DRAFT_STAGE_MOVE',
        cardId: m.card.cardId,
        instance: m.card,
        cardInstanceId: m.card.instanceId,
        startRect: m.startRect,
        targetSelector: m.targetSelector,
        fallbackTargetSelector: m.fallbackTargetSelector,
        theme: m.theme,
        delayMs: 0,
        staggerIndex: idx,
        batchSize: moves.length,
        muteAudio: m.muteAudio,
      }));
      setFlights((curr) => [
        ...curr.filter(
          (f) => !(f.kind === 'DRAFT_STAGE_MOVE' && movedIdSet.has(f.cardInstanceId)),
        ),
        ...spawned,
      ]);
    },
    [],
  );

  const returnStagedCardToPack = useCallback(
    (overrideStartRect?: SimpleRect) => {
      if (!canDragDraft) return;
      const prev = draftSelectionRef.current;
      if (!prev.stagedInPool || !prev.selectedCardId) return;
      const card = currentPack.find((c) => c.instanceId === prev.selectedCardId);
      const startRect = overrideStartRect ?? measureDraftCardRect(prev.selectedCardId);
      const next: DraftSelectionState = { selectedCardId: null, stagedInPool: false };
      draftSelectionRef.current = next;
      setDraftSelection(next);
      setHoveredCard(null);
      if (card) {
        spawnDraftStageFlights([
          {
            card,
            startRect,
            targetSelector: `[data-draft-card-id="${card.instanceId}"]`,
            theme: 'sky',
          },
        ]);
      }
    },
    [canDragDraft, currentPack, measureDraftCardRect, setHoveredCard, spawnDraftStageFlights],
  );

  const resolveDraftDropZone = useCallback(
    (clientX: number, clientY: number, sourceZone: DraftZone): DraftZone | null => {
      if (typeof document === 'undefined') return null;
      const zones = document.querySelectorAll<HTMLElement>('[data-draft-drop-zone]');
      let matched: DraftZone | null = null;
      zones.forEach((el) => {
        if (matched !== null) return;
        const r = el.getBoundingClientRect();
        if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
          const raw = el.dataset.draftDropZone;
          if (raw === 'pack' || raw === 'pool') {
            matched = raw;
          }
        }
      });
      if (!matched || matched === sourceZone) return null;
      return matched;
    },
    [],
  );

  const handleDraftCardPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>, card: CardInstance, sourceZone: DraftZone) => {
      if (!canDragDraft || e.button !== 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const ghostW = sourceZone === 'pool' ? DRAFT_GHOST_W : rect.width;
      const ghostH = sourceZone === 'pool' ? DRAFT_GHOST_H : rect.height;
      const offsetX =
        sourceZone === 'pool'
          ? Math.max(0, Math.min(ghostW, ((e.clientX - rect.left) / rect.width) * ghostW))
          : e.clientX - rect.left;
      const offsetY =
        sourceZone === 'pool'
          ? Math.max(0, Math.min(ghostH, ((e.clientY - rect.top) / rect.height) * ghostH))
          : e.clientY - rect.top;

      pendingDraftDragRef.current = {
        pointerId: e.pointerId,
        card,
        sourceZone,
        startX: e.clientX,
        startY: e.clientY,
        offsetX,
        offsetY,
        width: ghostW,
        height: ghostH,
      };
    },
    [canDragDraft],
  );

  // 轮抽拖拽首帧立即定位悬浮卡，消除首帧跳变
  useLayoutEffect(() => {
    if (!activeDraftDrag || !draftDragGhostRef.current || !draftDragPosRef.current) return;
    const pos = draftDragPosRef.current;
    draftDragGhostRef.current.style.transform = `translate3d(${pos.left.toFixed(1)}px, ${pos.top.toFixed(1)}px, 0) scale(1.05) rotateZ(${pos.tilt.toFixed(2)}deg)`;
  }, [activeDraftDrag]);

  // 切离可拖拽轮抽态时确保清理拖拽状态
  useEffect(() => {
    if (canDragDraft) return;
    pendingDraftDragRef.current = null;
    draftDragPosRef.current = null;
    hoverDraftDropZoneRef.current = null;
    setActiveDraftDrag(null);
    setHoverDraftDropZone(null);
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
  }, [canDragDraft]);

  useEffect(() => {
    if (!canDragDraft) return;

    const cleanupDragChrome = () => {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    const onPointerMove = (e: PointerEvent) => {
      const pending = pendingDraftDragRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;

      const dist = Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY);
      if (!draftDragPosRef.current) {
        if (dist < DRAG_ACTIVATION_PX) return;

        const left = e.clientX - pending.offsetX;
        const top = e.clientY - pending.offsetY;
        draftDragPosRef.current = {
          left,
          top,
          width: pending.width,
          height: pending.height,
          lastX: e.clientX,
          tilt: 0,
        };
        suppressClickRef.current = true;
        setHoveredCard(null);
        playCardSelectTick(soundEnabled);
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';
        setActiveDraftDrag({
          card: pending.card,
          sourceZone: pending.sourceZone,
          width: pending.width,
          height: pending.height,
        });
      }

      const pos = draftDragPosRef.current;
      const dx = e.clientX - pos.lastX;
      pos.lastX = e.clientX;
      pos.left = e.clientX - pending.offsetX;
      pos.top = e.clientY - pending.offsetY;
      pos.tilt = Math.max(-10, Math.min(10, pos.tilt * 0.72 + dx * 0.55));

      if (draftDragGhostRef.current) {
        draftDragGhostRef.current.style.transform = `translate3d(${pos.left.toFixed(1)}px, ${pos.top.toFixed(1)}px, 0) scale(1.05) rotateZ(${pos.tilt.toFixed(2)}deg)`;
      }

      const nextZone = resolveDraftDropZone(e.clientX, e.clientY, pending.sourceZone);
      if (hoverDraftDropZoneRef.current !== nextZone) {
        hoverDraftDropZoneRef.current = nextZone;
        setHoverDraftDropZone(nextZone);
      }
    };

    const finishDrag = (e: PointerEvent, cancelled: boolean) => {
      const pending = pendingDraftDragRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;

      const pos = draftDragPosRef.current;
      pendingDraftDragRef.current = null;
      draftDragPosRef.current = null;
      cleanupDragChrome();

      if (!pos) return;

      const targetZone = cancelled
        ? null
        : resolveDraftDropZone(e.clientX, e.clientY, pending.sourceZone);
      hoverDraftDropZoneRef.current = null;
      setHoverDraftDropZone(null);
      setActiveDraftDrag(null);

      scheduleTimer(() => {
        suppressClickRef.current = false;
      }, 90);

      const releaseRect: SimpleRect = {
        left: pos.left,
        top: pos.top,
        width: pos.width,
        height: pos.height,
      };

      const resolution = resolveDraftDrop(
        draftSelectionRef.current,
        pending.card.instanceId,
        pending.sourceZone,
        targetZone,
      );

      if (resolution.changed) {
        const replacedCard =
          resolution.returnedToPackCardId &&
          resolution.returnedToPackCardId !== pending.card.instanceId
            ? currentPack.find((c) => c.instanceId === resolution.returnedToPackCardId)
            : null;
        const replacedStartRect = replacedCard
          ? measureDraftCardRect(replacedCard.instanceId)
          : undefined;

        if (resolution.movedToPoolCardId) {
          setShowDraftedDrawer(true);
        }

        draftSelectionRef.current = resolution.nextState;
        setDraftSelection(resolution.nextState);
        setHoveredCard(null);

        const moves: Array<{
          card: CardInstance;
          startRect?: SimpleRect;
          targetSelector: string;
          fallbackTargetSelector?: string;
          theme: BucketTheme;
        }> = [];

        if (resolution.movedToPoolCardId) {
          moves.push({
            card: pending.card,
            startRect: releaseRect,
            targetSelector: `[data-draft-staged-card-id="${pending.card.instanceId}"]`,
            fallbackTargetSelector: '[data-drafted-drawer-anchor]',
            theme: 'amber',
          });
        }
        if (resolution.returnedToPackCardId === pending.card.instanceId) {
          moves.push({
            card: pending.card,
            startRect: releaseRect,
            targetSelector: `[data-draft-card-id="${pending.card.instanceId}"]`,
            theme: 'sky',
          });
        } else if (replacedCard) {
          moves.push({
            card: replacedCard,
            startRect: replacedStartRect,
            targetSelector: `[data-draft-card-id="${replacedCard.instanceId}"]`,
            theme: 'sky',
          });
        }

        spawnDraftStageFlights(moves);
      } else {
        // 未落入有效区域：平滑弹回原卡槽
        spawnDraftStageFlights([
          {
            card: pending.card,
            startRect: releaseRect,
            targetSelector:
              pending.sourceZone === 'pool'
                ? `[data-draft-staged-card-id="${pending.card.instanceId}"]`
                : `[data-draft-card-id="${pending.card.instanceId}"]`,
            fallbackTargetSelector:
              pending.sourceZone === 'pool' ? '[data-drafted-drawer-anchor]' : undefined,
            theme: pending.sourceZone === 'pool' ? 'amber' : 'slate',
            muteAudio: true,
          },
        ]);
      }
    };

    const onPointerUp = (e: PointerEvent) => finishDrag(e, false);
    const onPointerCancel = (e: PointerEvent) => finishDrag(e, true);

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    return () => {
      cleanupDragChrome();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
    };
  }, [
    canDragDraft,
    currentPack,
    soundEnabled,
    setHoveredCard,
    resolveDraftDropZone,
    measureDraftCardRect,
    spawnDraftStageFlights,
    scheduleTimer,
  ]);

  // Keyboard shortcuts 1 / 2 / 3 / 0 for fast library splitting
  useEffect(() => {
    if (state.phase !== 'PRELUDE_SPLIT' || !focusedCardId || isBotTurn || mySubmitted) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '0') {
        const targetBucket = Number(e.key) as YearBucket;
        assignCardToBucket(focusedCardId, targetBucket);
        // Move focus to next unassigned card if available
        const nextUnassigned = draftedCards.find(
          (c) => c.instanceId !== focusedCardId && (assignments[c.instanceId] ?? 0) === 0,
        );
        if (nextUnassigned) {
          setFocusedCardId(nextUnassigned.instanceId);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    state.phase,
    focusedCardId,
    isBotTurn,
    mySubmitted,
    assignCardToBucket,
    draftedCards,
    assignments,
  ]);

  if (!prelude) return null;

  const vfxLayer = (
    <PreludeCardVfxLayer
      flights={flights}
      season={state.board.season}
      playerCount={state.config.playerCount}
      useBgaBalanceErrata={state.config.useBgaBalanceErrata}
      soundEnabled={soundEnabled}
      onFlightComplete={handleFlightComplete}
    />
  );

  const activeEnchantment = state.board.activeEnchantmentId
    ? getEnchantmentDefinition(state.board.activeEnchantmentId)
    : null;

  const ekContextStrip =
    activeEnchantment || viewerPlayer.specialAbilityCandidates.length > 0 ? (
      <div className="rounded-2xl border border-violet-500/35 bg-violet-950/30 px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {activeEnchantment && (
          <div className="flex items-start gap-2.5">
            <span className="px-2 py-0.5 rounded-lg bg-violet-500/25 border border-violet-400/50 text-[11px] font-extrabold text-violet-200 shrink-0">
              全局结界 #{activeEnchantment.numberInSet} · {activeEnchantment.nameZh}
            </span>
            <span className="text-xs text-violet-100/90 leading-snug">
              {activeEnchantment.summaryZh}
            </span>
          </div>
        )}
        {state.phase !== 'PRELUDE_TOKEN_PICK' && viewerPlayer.specialAbilityCandidates.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
            <span className="text-[11px] font-bold text-amber-200/90">你的 3 枚备选能力标记：</span>
            {viewerPlayer.specialAbilityCandidates.map((tid) => {
              const tdef = getSpecialAbilityTokenDefinition(tid);
              return (
                <span
                  key={tid}
                  title={`#${tdef.tokenNumber} ${tdef.summaryZh}（终局修正：${tdef.prestigeModifier === 'HAND_CARD_PLUS_3' ? '常时 手牌+3/张' : `${tdef.prestigeModifier >= 0 ? '+' : ''}${tdef.prestigeModifier}`}）`}
                  className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-[11px] font-semibold text-amber-100"
                >
                  #{tdef.tokenNumber}{' '}
                  {tdef.prestigeModifier === 'HAND_CARD_PLUS_3'
                    ? '手牌+3'
                    : `${tdef.prestigeModifier >= 0 ? '+' : ''}${tdef.prestigeModifier}分`}
                </span>
              );
            })}
          </div>
        )}
      </div>
    ) : null;

  // ==================== 阶段 3（扩展 1）：个人特殊能力标记秘密 3 选 1 ====================
  if (state.phase === 'PRELUDE_TOKEN_PICK') {
    const myLockedToken = prelude.pendingTokenPicks?.[viewerPlayerId] ?? null;
    const candidates = viewerPlayer.specialAbilityCandidates;

    const handleLockToken = () => {
      if (!selectedTokenId || myLockedToken) return;
      playCardDraftLock(soundEnabled, 'pick');
      sendCommand({
        playerId: viewerPlayerId,
        type: 'PICK_SPECIAL_ABILITY_TOKEN',
        tokenId: selectedTokenId,
      });
    };

    const handleCancelTokenLock = () => {
      playCardSelectTick(soundEnabled);
      sendCommand({ playerId: viewerPlayerId, type: 'CANCEL_TOKEN_PICK_LOCK' });
    };

    return (
      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 flex flex-col gap-4 p-4 overflow-y-auto"
      >
        {ekContextStrip}
        <div className="rounded-2xl border border-amber-400/40 bg-slate-900/90 px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-lg">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-violet-500/25 text-violet-200 border border-violet-400/50">
                <Sparkles className="w-3.5 h-3.5" />
                扩展 1 · 个人特殊能力标记（秘密 3 选 1）
              </span>
            </div>
            <p className="text-xs text-slate-300">
              当前操作：<strong className="text-white">{viewerPlayer.name}</strong> ·
              选择 1 枚嵌入你的个人面板，全员锁定后同步公开并开启三年锦标赛。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {turnOrderEntries.map((orderEntry) => {
              const p = orderEntry.player;
              const locked = Boolean(prelude.pendingTokenPicks?.[p.id]);
              return (
                <span
                  key={p.id}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold border ${
                    locked
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                      : 'bg-slate-800/80 border-slate-700 text-slate-300'
                  }`}
                >
                  {locked && <CheckCircle2 className="w-3.5 h-3.5" />}
                  {p.name} · {locked ? '已锁定' : '挑选标记中'}
                </span>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 max-w-5xl w-full mx-auto my-2">
          {candidates.map((tid) => {
            const def = getSpecialAbilityTokenDefinition(tid);
            const isSelected = (myLockedToken ?? selectedTokenId) === tid;
            const modLabel =
              def.prestigeModifier === 'HAND_CARD_PLUS_3'
                ? '常时 · 残余手牌 +3 分/张'
                : `使用后终局修正：${def.prestigeModifier >= 0 ? '+' : ''}${def.prestigeModifier} 声望`;
            return (
              <button
                key={tid}
                type="button"
                disabled={Boolean(myLockedToken) || isBotTurn}
                onClick={() => {
                  playCardSelectTick(soundEnabled);
                  setSelectedTokenId(tid);
                }}
                className={`rounded-2xl border p-5 text-left transition-all flex flex-col justify-between gap-4 cursor-pointer ${
                  isSelected
                    ? 'bg-violet-500/20 border-amber-400 ring-2 ring-amber-400/60 shadow-xl shadow-amber-500/15 -translate-y-0.5'
                    : 'bg-slate-900/85 border-slate-700/80 hover:border-violet-400/60 hover:bg-slate-800/90'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-1 rounded-xl bg-amber-500/20 border border-amber-400/40 text-xs font-extrabold text-amber-200">
                      能力标记 #{def.tokenNumber}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-bold border ${
                        def.isPermanentPassive
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                          : typeof def.prestigeModifier === 'number' && def.prestigeModifier > 0
                            ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                            : typeof def.prestigeModifier === 'number' && def.prestigeModifier < 0
                              ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                              : 'bg-slate-700/60 border-slate-600 text-slate-200'
                      }`}
                    >
                      {def.isPermanentPassive ? '永久常时' : '全场限 1 次'}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-white leading-relaxed">{def.summaryZh}</p>
                </div>

                <div className="pt-3 border-t border-slate-700/70 flex items-center justify-between text-xs">
                  <span className="text-amber-300 font-bold">{modLabel}</span>
                  {isSelected && (
                    <span className="text-emerald-300 font-extrabold inline-flex items-center gap-1">
                      <CheckCircle2 className="w-4 h-4" /> 已选中
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex justify-center gap-3">
          {myLockedToken ? (
            <button
              type="button"
              onClick={handleCancelTokenLock}
              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-amber-200 border border-amber-400/40 cursor-pointer"
            >
              取消锁定并重选
            </button>
          ) : (
            <button
              type="button"
              disabled={!selectedTokenId || isBotTurn}
              onClick={handleLockToken}
              className="px-7 py-3 rounded-xl text-sm font-extrabold bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 text-slate-950 disabled:opacity-40 hover:brightness-110 shadow-lg shadow-amber-500/20 cursor-pointer"
            >
              锁定所选能力标记
            </button>
          )}
        </div>
      </div>
    );
  }

  // ==================== 阶段 1A（EK_01）：元素构筑 18 选 9 ====================
  if (state.phase === 'PRELUDE_DRAFT' && prelude.mode === 'EK_01_SELECT_9_OF_18') {
    const myLockedMulti = prelude.pendingMultiSelectPicks?.[viewerPlayerId] ?? null;
    const effectiveSelected = myLockedMulti ?? selectedMultiIds;
    const selectedSet = new Set(effectiveSelected);

    const toggleCard = (id: string) => {
      if (myLockedMulti || isBotTurn) return;
      playCardSelectTick(soundEnabled);
      setSelectedMultiIds((prev) => {
        if (prev.includes(id)) return prev.filter((x) => x !== id);
        if (prev.length >= 9) return prev;
        return [...prev, id];
      });
    };

    const handleSubmitMulti = () => {
      if (selectedMultiIds.length !== 9 || myLockedMulti) return;
      playCardDraftLock(soundEnabled, 'pick');
      sendCommand({
        playerId: viewerPlayerId,
        type: 'ELEMENTAL_CONSTRUCTION_SUBMIT',
        selectedCardInstanceIds: selectedMultiIds,
      });
    };

    return (
      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 flex flex-col gap-4 p-4 overflow-y-auto"
      >
        {ekContextStrip}
        <div className="rounded-2xl border border-violet-400/40 bg-slate-900/90 px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-violet-500/25 text-violet-200 border border-violet-400/50">
              <Sparkles className="w-3.5 h-3.5" />
              元素构筑 · 从 18 张牌中自选 9 张（已选 {effectiveSelected.length} / 9）
            </span>
            <p className="text-xs text-slate-300">
              当前操作：<strong className="text-white">{viewerPlayer.name}</strong> · 未选中的 9 张牌将洗回公共抽牌堆。
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {myLockedMulti ? (
              <button
                type="button"
                onClick={() => sendCommand({ playerId: viewerPlayerId, type: 'DRAFT_CANCEL_LOCK' })}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 text-amber-200 border border-amber-400/40 cursor-pointer"
              >
                取消锁定
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isBotTurn}
                  onClick={() => setSelectedMultiIds(currentPack.slice(0, 9).map((c) => c.instanceId))}
                  className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                >
                  快速选前 9 张
                </button>
                <button
                  type="button"
                  disabled={selectedMultiIds.length !== 9 || isBotTurn}
                  onClick={handleSubmitMulti}
                  className="px-5 py-2 rounded-xl text-xs font-extrabold bg-gradient-to-r from-violet-500 to-amber-400 text-slate-950 disabled:opacity-40 cursor-pointer"
                >
                  锁定 9 张构筑 ({selectedMultiIds.length}/9)
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap justify-center gap-3 pb-4">
          {currentPack.map((card) => (
            <PowerCard
              key={card.instanceId}
              cardId={card.cardId}
              instance={card}
              playerCount={state.config.playerCount}
              useBgaBalanceErrata={state.config.useBgaBalanceErrata}
              selected={selectedSet.has(card.instanceId)}
              actionable={!myLockedMulti && !isBotTurn && (selectedSet.has(card.instanceId) || effectiveSelected.length < 9)}
              onClick={() => toggleCard(card.instanceId)}
            />
          ))}
        </div>
      </div>
    );
  }

  // ==================== 阶段 1B：序章轮抽（标准 9 选 9 / EK_02 12 选 12 / EK_03 自然选择） ====================
  if (state.phase === 'PRELUDE_DRAFT') {
    const myLockedId = prelude.pendingDraftPicks[viewerPlayerId];
    const isDiscardStep =
      prelude.mode === 'EK_03_NATURAL_SELECTION' &&
      (prelude.naturalSelectionStage === 'INITIAL_DISCARD_1' ||
        prelude.naturalSelectionStage === 'FINAL_DISCARD_1');
    const totalDraftChoices =
      prelude.mode === 'EK_02_DRAFT_12'
        ? 11
        : prelude.mode === 'EK_03_NATURAL_SELECTION'
          ? 9
          : 8;
    const draftTargetCount =
      prelude.mode === 'EK_02_DRAFT_12'
        ? 12
        : prelude.mode === 'EK_03_NATURAL_SELECTION'
          ? 10
          : 9;
    const visiblePackCards = stagedDraftCard
      ? currentPack.filter((c) => c.instanceId !== stagedDraftCard.instanceId)
      : currentPack;
    const isPoolDropCandidate = Boolean(activeDraftDrag && activeDraftDrag.sourceZone === 'pack');
    const isPoolDropHovered = isPoolDropCandidate && hoverDraftDropZone === 'pool';
    const isPackDropCandidate = Boolean(activeDraftDrag && activeDraftDrag.sourceZone === 'pool');
    const isPackDropHovered = isPackDropCandidate && hoverDraftDropZone === 'pack';

    const handleConfirmDraftPick = () => {
      if (!selectedDraftId || myLockedId !== null) return;
      captureDraftPackRects();
      confirmedStagedCardIdRef.current = draftSelectionRef.current.stagedInPool
        ? selectedDraftId
        : null;
      setHoveredCard(null);
      playCardDraftLock(soundEnabled, 'pick');
      sendCommand({
        playerId: viewerPlayerId,
        type: 'DRAFT_PICK_CARD',
        cardInstanceId: selectedDraftId,
      });
    };

    const handleCancelDraftLock = () => {
      confirmedStagedCardIdRef.current = null;
      playCardSelectTick(soundEnabled);
      sendCommand({ playerId: viewerPlayerId, type: 'DRAFT_CANCEL_LOCK' });
    };

    const handleDraftPackCardClick = (cardId: string) => {
      if (suppressClickRef.current || isBotTurn || myLockedId !== null) return;
      const prev = draftSelectionRef.current;
      const res = resolveDraftPackClick(prev, cardId);
      const returnedCard = res.returnedToPackCardId
        ? currentPack.find((c) => c.instanceId === res.returnedToPackCardId)
        : null;
      const returnedStartRect = returnedCard
        ? measureDraftCardRect(returnedCard.instanceId)
        : undefined;

      if (prev.selectedCardId !== cardId || prev.stagedInPool) {
        playCardSelectTick(soundEnabled);
      }
      draftSelectionRef.current = res.nextState;
      setDraftSelection(res.nextState);

      if (returnedCard) {
        spawnDraftStageFlights([
          {
            card: returnedCard,
            startRect: returnedStartRect,
            targetSelector: `[data-draft-card-id="${returnedCard.instanceId}"]`,
            theme: 'sky',
          },
        ]);
      }
    };

    return (
      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 flex flex-col gap-4 p-4 overflow-y-auto"
      >
        {ekContextStrip}
        {/* 顶部轮抽进度横幅 */}
        <div
          className={`rounded-2xl border px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-lg ${
            isDiscardStep
              ? 'border-rose-400/50 bg-rose-950/35'
              : 'border-amber-400/35 bg-slate-900/90'
          }`}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold border ${
                  isDiscardStep
                    ? 'bg-rose-500/25 text-rose-200 border-rose-400/50'
                    : 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {isDiscardStep
                  ? prelude.naturalSelectionStage === 'INITIAL_DISCARD_1'
                    ? '自然选择 · 首轮先选 1 张弃置（11 → 10）'
                    : '自然选择 · 终轮选 1 张已选牌弃置（10 → 9）'
                  : prelude.mode === 'EK_02_DRAFT_12'
                    ? '进阶体验 · 12 选 12 力量卡牌轮抽'
                    : '序章 · 力量卡牌轮抽'}
              </span>
              {!isDiscardStep && (
                <span
                  key={`round-${prelude.draftRound}`}
                  className="text-xs font-bold text-slate-200 px-2 py-0.5 rounded-lg bg-slate-800/80 border border-slate-700/80 bonus-banner-enter"
                >
                  第 {prelude.draftRound} / {totalDraftChoices} 轮选牌（最后 1 张自动收入）
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300 flex items-center gap-1.5 flex-wrap">
              当前操作：<strong className="text-white">{viewerPlayer.name}</strong>
              <span className="text-slate-500">·</span>
              {isDiscardStep ? (
                <span className="text-rose-200 font-semibold">
                  注意：本步选中的卡牌将被<strong>暗置弃入弃牌堆</strong>，请挑选你不想要的那 1 张！
                </span>
              ) : (
                <>
                  选定 1 张后，其余牌包顺时针传给
                  <strong className="text-sky-300 inline-flex items-center gap-1">
                    <ArrowRight className="w-3 h-3" />
                    {nextClockwisePlayer.name}
                  </strong>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {turnOrderEntries.map((orderEntry) => {
              const p = orderEntry.player;
              const locked = prelude.pendingDraftPicks[p.id] !== null;
              const showLatency = isOnlineMatch && !botPlayerIds.has(p.id);
              const net = showLatency ? getOnlinePlayerNetwork(p.id) : null;
              return (
                <div
                  key={p.id}
                  className={`inline-flex flex-col px-2.5 py-1 rounded-xl text-xs font-semibold border transition-all duration-300 ${
                    locked
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200 shadow-[0_0_12px_rgba(52,211,153,0.18)]'
                      : p.id === viewerPlayerId
                        ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                        : 'bg-slate-800/80 border-slate-700 text-slate-400'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <PlayerOrderBadge
                      entry={orderEntry}
                      totalPlayers={state.players.length}
                      phase={state.phase}
                    />
                    {locked ? <CheckCircle2 className="w-3.5 h-3.5" /> : null}
                    {p.name}
                    <span className="text-[10px] opacity-80">{locked ? '已锁' : '待选'}</span>
                  </span>
                  {showLatency && net && (
                    <PlayerLatencyBadge
                      latencyMs={net.latencyMs}
                      online={net.isOnline}
                      className="mt-0.5"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 当前待选轮抽包 */}
        <div
          ref={packAreaRef}
          data-draft-drop-zone={!isDiscardStep ? 'pack' : undefined}
          className={`relative rounded-2xl border p-5 space-y-4 overflow-visible transition-all duration-200 ${
            isPackDropHovered
              ? 'border-sky-300 ring-2 ring-sky-400/80 bg-sky-950/35 shadow-[0_0_28px_rgba(56,189,248,0.28)]'
              : isPackDropCandidate
                ? 'border-dashed border-sky-300/75 bg-sky-950/20'
                : 'border-slate-700/80 bg-slate-900/75'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-extrabold text-white">
                  {viewerPlayer.name} 的当前轮抽包（剩余 {visiblePackCards.length} 张）
                </h3>
                {stagedDraftCard && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 border border-amber-400/45 text-amber-200">
                    {myLockedId === stagedDraftCard.instanceId
                      ? '✦ 已锁定 1 张于下方牌库'
                      : '已暂放 1 张至下方牌库'}
                  </span>
                )}
                {isPackDropHovered && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-sky-300 text-slate-950 shadow-sm">
                    松手放回当前轮抽包
                  </span>
                )}
                {passBanner && (
                  <span
                    key={passBanner.key}
                    className="prelude-pack-banner inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-500/20 border border-sky-400/45 text-sky-200 shadow-md"
                  >
                    <ArrowRight className="w-3 h-3 text-amber-300" />
                    已传给 {passBanner.passedToName} · 接过 {passBanner.receivedFromName} 的牌包
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {isDiscardStep
                  ? '悬停任意卡牌放大查看详细效果与官方裁定；点击选中后确认锁定'
                  : '悬停任意卡牌放大查看详细效果与官方裁定；点击选中，或拖拽卡牌放入下方「已选牌库」暂放后再确认锁定'}
              </p>
            </div>

            {isBotTurn ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-300 animate-pulse px-3 py-1.5 rounded-xl bg-cyan-950/50 border border-cyan-400/30">
                <Bot className="w-4 h-4" />
                Bot 正在挑选轮抽牌…
              </span>
            ) : (
              <div className="flex items-center gap-2">
                {myLockedId && (
                  <button
                    type="button"
                    onClick={handleCancelDraftLock}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 border border-slate-600 text-slate-200 hover:border-amber-400 transition-colors cursor-pointer"
                  >
                    取消锁定重选
                  </button>
                )}
                <button
                  type="button"
                  disabled={!selectedDraftId || myLockedId !== null}
                  onClick={handleConfirmDraftPick}
                  className={`px-5 py-2 rounded-xl text-xs font-extrabold bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 hover:brightness-110 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed shadow-md transition-all ${
                    selectedDraftId && myLockedId === null
                      ? 'ring-2 ring-amber-300/80 shadow-[0_0_18px_rgba(251,191,36,0.45)] scale-[1.02]'
                      : ''
                  }`}
                >
                  确认选定该牌
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap justify-center gap-3 py-1">
            {visiblePackCards.map((card) => {
              const isLockedCard = myLockedId === card.instanceId;
              const isSelected = selectedDraftId === card.instanceId || isLockedCard;
              const isHiddenWhileDealing =
                hiddenDraftCardIds.has(card.instanceId) ||
                hiddenDraftStageCardIds.has(card.instanceId);
              const isBeingDragged = activeDraftDrag?.card.instanceId === card.instanceId;
              const isDimmedByOtherLock = myLockedId !== null && !isLockedCard;

              return (
                <div
                  key={card.instanceId}
                  data-draft-card-id={card.instanceId}
                  onPointerDown={
                    canDragDraft ? (e) => handleDraftCardPointerDown(e, card, 'pack') : undefined
                  }
                  className={`relative rounded-xl transition-all duration-300 ${
                    canDragDraft
                      ? 'touch-none select-none cursor-grab active:cursor-grabbing [&>button]:cursor-grab [&>button]:active:cursor-grabbing'
                      : ''
                  } ${
                    isHiddenWhileDealing
                      ? 'opacity-0 pointer-events-none'
                      : isBeingDragged
                        ? 'opacity-25 scale-[0.96] pointer-events-none'
                        : 'opacity-100'
                  } ${isLockedCard ? 'prelude-card-lock-seal z-10' : ''} ${
                    isDimmedByOtherLock ? 'opacity-50 scale-[0.96] saturate-75' : ''
                  }`}
                >
                  <PowerCard
                    cardId={card.cardId}
                    instance={card}
                    playerCount={state.config.playerCount}
                    useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                    actionable={!isBotTurn && myLockedId === null}
                    selected={isSelected}
                    disableHoverInspector={Boolean(activeDraftDrag)}
                    onClick={
                      !isBotTurn && myLockedId === null
                        ? () => handleDraftPackCardClick(card.instanceId)
                        : undefined
                    }
                  />
                  {isLockedCard && (
                    <div className="prelude-seal-stamp pointer-events-none absolute -top-3 left-1/2 z-20 whitespace-nowrap px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-400 text-slate-950 text-[10px] font-extrabold shadow-lg border border-amber-100/70">
                      ✦ 已锁定 · 等待传包
                    </div>
                  )}
                  {!isLockedCard && isSelected && (
                    <div className="pointer-events-none absolute -bottom-2.5 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap px-2 py-0.5 rounded-full bg-amber-500/95 text-slate-950 text-[10px] font-extrabold shadow-md">
                      已选中
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 可折叠已选牌抽屉 + 构成统计条（同时作为拖拽暂放目标区） */}
        <div
          data-draft-drop-zone={!isDiscardStep ? 'pool' : undefined}
          className={`rounded-2xl border p-4 space-y-3 transition-all duration-200 ${
            isPoolDropHovered
              ? 'border-amber-300 ring-2 ring-amber-400/80 bg-amber-950/35 shadow-[0_0_28px_rgba(251,191,36,0.28)]'
              : isPoolDropCandidate
                ? 'border-dashed border-amber-300/75 bg-amber-950/20'
                : stagedDraftCard
                  ? 'border-amber-400/45 bg-slate-950/80'
                  : 'border-slate-700/80 bg-slate-950/70'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                data-drafted-drawer-anchor
                onClick={() => setShowDraftedDrawer((v) => !v)}
                className="inline-flex items-center gap-2 text-xs font-extrabold text-slate-200 hover:text-white cursor-pointer"
              >
                <Layers className="w-4 h-4 text-violet-300" />
                已选牌库（{draftedCards.length} / {draftTargetCount}）
                <span className="text-[11px] font-normal text-slate-400">
                  {showDraftedDrawer ? '收起 ▲' : '展开 ▼'}
                </span>
              </button>
              {stagedDraftCard && !isPoolDropHovered && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                    myLockedId === stagedDraftCard.instanceId
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  }`}
                >
                  {myLockedId === stagedDraftCard.instanceId
                    ? '✦ 本轮已锁定 · 等待传包'
                    : '含 1 张本轮暂选 · 点击确认锁定或拖回牌包'}
                </span>
              )}
              {isPoolDropHovered && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-400 text-slate-950 shadow-sm">
                  {!showDraftedDrawer
                    ? '松手展开并暂放入已选牌库'
                    : stagedDraftCard
                      ? '⇄ 松手替换当前暂选牌'
                      : '松手暂放入已选牌库'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs flex-wrap">
              <span className="px-2 py-0.5 rounded bg-violet-500/20 border border-violet-400/35 text-violet-200">
                魔器 {draftedStats.items}
                {draftedStats.stagedDelta && draftedStats.stagedDelta.items > 0 && (
                  <span className="ml-1 text-amber-300 font-bold">
                    +{draftedStats.stagedDelta.items}
                  </span>
                )}
              </span>
              <span className="px-2 py-0.5 rounded bg-orange-500/20 border border-orange-400/35 text-orange-200">
                神仆 {draftedStats.familiars}
                {draftedStats.stagedDelta && draftedStats.stagedDelta.familiars > 0 && (
                  <span className="ml-1 text-amber-300 font-bold">
                    +{draftedStats.stagedDelta.familiars}
                  </span>
                )}
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/35 text-amber-200">
                牌面总声望 {draftedStats.totalPrestige}
                {draftedStats.stagedDelta && draftedStats.stagedDelta.prestige !== 0 && (
                  <span
                    className={`ml-1 font-bold ${
                      draftedStats.stagedDelta.prestige > 0 ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    ({draftedStats.stagedDelta.prestige > 0 ? '+' : ''}
                    {draftedStats.stagedDelta.prestige})
                  </span>
                )}
              </span>
            </div>
          </div>

          {showDraftedDrawer && (
            <div className="flex flex-wrap items-start gap-2.5 pt-1 min-h-[78px]">
              {draftedCards.length === 0 && !stagedDraftCard && !isPoolDropCandidate ? (
                <div className="text-xs text-slate-500 italic py-2">
                  {isDiscardStep
                    ? '尚未选定任何卡牌，请先完成上方弃牌步骤。'
                    : '尚未选定任何卡牌，请点击上方卡牌，或直接拖拽卡牌到此处暂放后再确认。'}
                </div>
              ) : (
                <>
                  {draftedCards.map((card) => {
                    const isFlyingIn = hiddenDraftedCardIds.has(card.instanceId);
                    const justLanded = Boolean(recentlyLandedDrafted[card.instanceId]);
                    return (
                      <div
                        key={card.instanceId}
                        data-drafted-card-id={card.instanceId}
                        className={`rounded-lg transition-opacity duration-150 ${
                          isFlyingIn ? 'opacity-0' : 'opacity-100'
                        } ${justLanded ? 'prelude-drafted-land' : ''}`}
                      >
                        <PowerCard
                          cardId={card.cardId}
                          instance={card}
                          playerCount={state.config.playerCount}
                          useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                          disableHoverInspector={Boolean(activeDraftDrag)}
                          compact
                        />
                      </div>
                    );
                  })}

                  {stagedDraftCard && (() => {
                    const isStagedLocked = myLockedId === stagedDraftCard.instanceId;
                    const isStagedFlying = hiddenDraftStageCardIds.has(stagedDraftCard.instanceId);
                    const isStagedBeingDragged =
                      activeDraftDrag?.card.instanceId === stagedDraftCard.instanceId;
                    const isStagedSwapTarget =
                      isPoolDropHovered && activeDraftDrag?.card.instanceId !== stagedDraftCard.instanceId;
                    const justLanded = Boolean(recentlyLandedDrafted[stagedDraftCard.instanceId]);
                    return (
                      <div
                        key={`staged-${stagedDraftCard.instanceId}`}
                        className="flex flex-col items-center gap-1"
                      >
                        <div
                          data-draft-staged-card-id={stagedDraftCard.instanceId}
                          onPointerDown={
                            canDragDraft
                              ? (e) => handleDraftCardPointerDown(e, stagedDraftCard, 'pool')
                              : undefined
                          }
                          className={`relative rounded-lg transition-all duration-150 ${
                            canDragDraft
                              ? 'touch-none select-none cursor-grab active:cursor-grabbing [&>button]:cursor-grab [&>button]:active:cursor-grabbing'
                              : ''
                          } ${
                            isStagedFlying
                              ? 'opacity-0 pointer-events-none'
                              : isStagedBeingDragged
                                ? 'opacity-25 scale-[0.95] pointer-events-none'
                                : 'opacity-100'
                          } ${
                            isStagedSwapTarget
                              ? 'ring-2 ring-emerald-300 scale-[1.06] shadow-[0_0_22px_rgba(52,211,153,0.5)] z-10'
                              : isStagedLocked
                                ? 'prelude-card-lock-seal z-10'
                                : ''
                          } ${justLanded ? 'prelude-drafted-land' : ''}`}
                        >
                          <PowerCard
                            cardId={stagedDraftCard.cardId}
                            instance={stagedDraftCard}
                            playerCount={state.config.playerCount}
                            useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                            selected
                            disableHoverInspector={Boolean(activeDraftDrag)}
                            onClick={
                              canDragDraft
                                ? () => {
                                    if (suppressClickRef.current) return;
                                    playCardSelectTick(soundEnabled);
                                    returnStagedCardToPack();
                                  }
                                : undefined
                            }
                            compact
                          />
                          <div
                            className={`pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[9px] font-extrabold shadow-md ${
                              isStagedSwapTarget
                                ? 'bg-emerald-400 text-slate-950'
                                : isStagedLocked
                                  ? 'bg-gradient-to-r from-amber-400 to-orange-400 text-slate-950 border border-amber-100/70'
                                  : 'bg-amber-400 text-slate-950'
                            }`}
                          >
                            {isStagedSwapTarget ? (
                              <>
                                <ArrowRightLeft className="w-2.5 h-2.5" />
                                松手替换
                              </>
                            ) : isStagedLocked ? (
                              '✦ 已锁定'
                            ) : (
                              '本轮暂选'
                            )}
                          </div>
                        </div>
                        {canDragDraft && (
                          <button
                            type="button"
                            onClick={() => {
                              playCardSelectTick(soundEnabled);
                              returnStagedCardToPack();
                            }}
                            className="text-[10px] text-slate-400 hover:text-sky-300 transition-colors cursor-pointer"
                          >
                            放回牌包
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {!stagedDraftCard && isPoolDropCandidate && (
                    <div
                      className={`w-[108px] h-[74px] rounded-lg border-2 border-dashed flex items-center justify-center text-center px-1.5 text-[10px] font-extrabold transition-all duration-150 ${
                        isPoolDropHovered
                          ? 'border-amber-300 bg-amber-400/20 text-amber-100 scale-105'
                          : 'border-amber-400/50 bg-amber-500/10 text-amber-200/80'
                      }`}
                    >
                      {isPoolDropHovered ? '松手暂放此处' : '拖放至已选牌库'}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* 轮抽拖拽中的悬浮跟手卡牌（60fps 直接更新 transform，零卡顿） */}
        {activeDraftDrag && (
          <div
            ref={draftDragGhostRef}
            className="fixed top-0 left-0 pointer-events-none z-[70] will-change-transform"
            style={{
              width: activeDraftDrag.width,
              height: activeDraftDrag.height,
              transformOrigin: 'center center',
            }}
          >
            <div
              className="pointer-events-none absolute -inset-3 rounded-2xl"
              style={{
                background:
                  hoverDraftDropZone === 'pool'
                    ? DRAG_AURA_BY_THEME.amber
                    : hoverDraftDropZone === 'pack'
                      ? DRAG_AURA_BY_THEME.sky
                      : DRAG_AURA_BY_THEME.slate,
                filter: 'blur(10px)',
              }}
            />
            <div className="relative rounded-xl shadow-[0_26px_54px_rgba(0,0,0,0.78)] ring-2 ring-amber-300/75">
              <PowerCard
                cardId={activeDraftDrag.card.cardId}
                instance={activeDraftDrag.card}
                playerCount={state.config.playerCount}
                useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                disableHoverInspector
              />
            </div>
            {hoverDraftDropZone && (
              <div className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/95 border border-amber-300/70 text-amber-200 text-[10px] font-extrabold shadow-xl">
                {hoverDraftDropZone === 'pool'
                  ? stagedDraftCard
                    ? '⇄ 松手替换当前暂选牌'
                    : '松手暂放入已选牌库'
                  : '松手放回当前轮抽包'}
              </div>
            )}
          </div>
        )}

        {vfxLayer}
      </div>
    );
  }

  // ==================== 阶段 2：三年藏书分堆（3+3+3 或 EK_02 的 4+4+4） ====================
  const isReadyToSubmit =
    !mySubmitted &&
    bucketCounts[1] === splitSize &&
    bucketCounts[2] === splitSize &&
    bucketCounts[3] === splitSize;

  const handleAutoFill = () => {
    if (mySubmitted) return;
    applySplitAssignmentsWithFlight(() => {
      const next: Record<string, YearBucket> = {};
      draftedCards.forEach((c, idx) => {
        next[c.instanceId] = (Math.floor(idx / splitSize) + 1) as 1 | 2 | 3;
      });
      return next;
    });
  };

  const handleResetSplit = () => {
    if (mySubmitted) return;
    applySplitAssignmentsWithFlight(() => {
      const next: Record<string, YearBucket> = {};
      for (const c of draftedCards) next[c.instanceId] = 0;
      return next;
    });
  };

  const handleSubmitSplit = () => {
    if (!isReadyToSubmit) return;
    const y1 = draftedCards.filter((c) => assignments[c.instanceId] === 1).map((c) => c.instanceId);
    const y2 = draftedCards.filter((c) => assignments[c.instanceId] === 2).map((c) => c.instanceId);
    const y3 = draftedCards.filter((c) => assignments[c.instanceId] === 3).map((c) => c.instanceId);
    if (y1.length !== splitSize || y2.length !== splitSize || y3.length !== splitSize) return;
    setHoveredCard(null);
    playCardDraftLock(soundEnabled, 'split');
    sendCommand({
      playerId: viewerPlayerId,
      type: 'SPLIT_LIBRARIES',
      year1: y1,
      year2: y2,
      year3: y3,
    });
  };

  const unassignedCards = mySubmitted
    ? []
    : draftedCards.filter((c) => (assignments[c.instanceId] ?? 0) === 0);

  return (
    <div
      ref={scrollContainerRef}
      className="flex-1 min-h-0 flex flex-col gap-4 p-4 overflow-y-auto"
    >
      {ekContextStrip}
      {/* 顶部藏书分堆横幅 */}
      <div className="rounded-2xl border border-emerald-400/35 bg-slate-900/90 px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-lg">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-emerald-500/20 text-emerald-200 border border-emerald-400/40">
              <BookOpen className="w-3.5 h-3.5" />
              序章 · 构筑三年藏书（{splitSize} + {splitSize} + {splitSize}）
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
              当前操作：<strong className="text-white">{viewerPlayer.name}</strong>
              {viewerOrder && (
                <PlayerOrderBadge
                  entry={viewerOrder}
                  totalPlayers={state.players.length}
                  phase={state.phase}
                  showFirstLabel
                  showRankSuffix
                />
              )}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            将 9 张轮抽牌分为第 1 年初始手牌（3 张）、第 2 年藏书 II（3 张）与第 3 年藏书 III（3 张）。支持直接
            <strong className="text-slate-200">拖拽卡牌</strong>放入对应年份（满 3 张时拖到目标卡上可直接互换），也可点选按钮或按键盘{' '}
            <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 text-amber-200 font-mono text-[10px]">
              1 / 2 / 3
            </kbd>{' '}
            快速分配。
          </p>
          {isOnlineMatch && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {turnOrderEntries.map((orderEntry) => {
                const p = orderEntry.player;
                const submitted = Boolean(prelude.splitSubmitted[p.id]);
                const showLatency = !botPlayerIds.has(p.id);
                const net = showLatency ? getOnlinePlayerNetwork(p.id) : null;
                return (
                  <div
                    key={p.id}
                    className={`inline-flex flex-col px-2.5 py-1 rounded-xl text-xs font-semibold border transition-all duration-300 ${
                      submitted
                        ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                        : p.id === viewerPlayerId
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                          : 'bg-slate-800/80 border-slate-700 text-slate-400'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <PlayerOrderBadge
                        entry={orderEntry}
                        totalPlayers={state.players.length}
                        phase={state.phase}
                      />
                      {submitted ? <CheckCircle2 className="w-3.5 h-3.5" /> : null}
                      {p.name}
                      <span className="text-[10px] opacity-80">{submitted ? '已锁' : '分堆中'}</span>
                    </span>
                    {showLatency && net && (
                      <PlayerLatencyBadge
                        latencyMs={net.latencyMs}
                        online={net.isOnline}
                        className="mt-0.5"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isBotTurn ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-300 animate-pulse px-3 py-1.5 rounded-xl bg-cyan-950/50 border border-cyan-400/30">
              <Bot className="w-4 h-4" />
              Bot 正在编排三年藏书…
            </span>
          ) : mySubmitted ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-200 px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/40 shadow-[0_0_16px_rgba(52,211,153,0.22)]">
              <CheckCircle2 className="w-4 h-4 text-emerald-300" />
              已锁定三年藏书，等待其他玩家完成分堆…
            </span>
          ) : (
            <>
              <button
                type="button"
                onClick={handleAutoFill}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 border border-slate-600 text-slate-200 hover:border-amber-400 transition-colors cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5 text-amber-300" />
                一键均分
              </button>
              <button
                type="button"
                onClick={handleResetSplit}
                className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 border border-slate-700 text-slate-300 hover:border-slate-500 transition-colors cursor-pointer"
              >
                重置
              </button>
              <button
                type="button"
                disabled={!isReadyToSubmit}
                onClick={handleSubmitSplit}
                className={`px-5 py-2 rounded-xl text-xs font-extrabold bg-gradient-to-r from-emerald-400 to-teal-400 text-slate-950 hover:brightness-110 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed shadow-md transition-all ${
                  isReadyToSubmit
                    ? 'ring-2 ring-emerald-200/80 shadow-[0_0_20px_rgba(52,211,153,0.48)] scale-[1.02]'
                    : ''
                }`}
              >
                锁定三年藏书 ({bucketCounts[1]}/{bucketCounts[2]}/{bucketCounts[3]})
              </button>
            </>
          )}
        </div>
      </div>

      {/* 未分配池 */}
      {unassignedCards.length > 0 && (
        <div
          data-split-drop-bucket="0"
          className={`rounded-2xl border p-4 space-y-3 transition-all duration-200 ${
            hoverDropTarget?.bucket === 0 && hoverDropTarget.canDrop
              ? 'border-slate-300 ring-2 ring-slate-300/75 bg-slate-800/90 shadow-[0_0_26px_rgba(226,232,240,0.22)]'
              : activeDrag && activeDrag.sourceBucket !== 0
                ? 'border-dashed border-slate-400/75 bg-slate-900/85'
                : 'border-slate-700/80 bg-slate-900/75'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-300 inline-flex items-center gap-1.5 flex-wrap">
              <GripVertical className="w-3.5 h-3.5 text-slate-400" />
              待分配卡牌 ({unassignedCards.length}) — 直接拖拽卡牌至下方年份区，或点击聚焦后按 1/2/3 / 点按钮分配：
            </div>
            {hoverDropTarget?.bucket === 0 && hoverDropTarget.canDrop && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-slate-200 text-slate-950 shadow-sm">
                松手移回待分配
              </span>
            )}
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            {unassignedCards.map((card, idx) => {
              const isFlying = hiddenSplitCardIds.has(card.instanceId);
              const isBeingDragged = activeDrag?.card.instanceId === card.instanceId;
              const landTheme = recentlyLandedSplit[card.instanceId];
              const isAutoNinth = highlightAutoNinthId === card.instanceId;
              const canDrag = !mySubmitted && !isBotTurn;
              return (
                <div
                  key={card.instanceId}
                  className={`flex flex-col items-center gap-1.5 ${
                    isSplitEntering && !isFlying && !landTheme ? 'prelude-split-card-enter' : ''
                  }`}
                  style={
                    isSplitEntering && !isFlying && !landTheme
                      ? { animationDelay: `${Math.min(idx * 42, 340)}ms` }
                      : undefined
                  }
                >
                  <div
                    data-split-card-id={card.instanceId}
                    onPointerDown={
                      canDrag ? (e) => handleSplitCardPointerDown(e, card, 0) : undefined
                    }
                    className={`relative rounded-xl transition-all duration-150 ${
                      canDrag
                        ? 'touch-none select-none cursor-grab active:cursor-grabbing [&>button]:cursor-grab [&>button]:active:cursor-grabbing'
                        : ''
                    } ${
                      isFlying
                        ? 'opacity-0 pointer-events-none'
                        : isBeingDragged
                          ? 'opacity-25 scale-[0.96] pointer-events-none'
                          : 'opacity-100'
                    } ${landTheme ? `prelude-split-land-${landTheme}` : ''}`}
                  >
                    <PowerCard
                      cardId={card.cardId}
                      instance={card}
                      playerCount={state.config.playerCount}
                      useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                      selected={focusedCardId === card.instanceId}
                      disableHoverInspector={Boolean(activeDrag)}
                      onClick={() => {
                        if (suppressClickRef.current) return;
                        if (focusedCardId !== card.instanceId) {
                          playCardSelectTick(soundEnabled);
                        }
                        setFocusedCardId(card.instanceId);
                      }}
                    />
                    {isAutoNinth && (
                      <div className="prelude-seal-stamp pointer-events-none absolute -top-2.5 left-1/2 z-20 whitespace-nowrap px-2 py-0.5 rounded-full bg-emerald-400 text-slate-950 text-[10px] font-extrabold shadow-md">
                        ✦ 第 9 张自动收入
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {([1, 2, 3] as const).map((yr) => (
                      <button
                        key={yr}
                        type="button"
                        disabled={bucketCounts[yr] >= splitSize || isBotTurn}
                        onClick={() => assignCardToBucket(card.instanceId, yr)}
                        className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-800 border border-slate-600 hover:border-amber-400 hover:text-amber-200 disabled:opacity-30 transition-colors cursor-pointer disabled:cursor-not-allowed"
                      >
                        第{yr}年
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 当待分配池已清空且玩家正在拖出某张年份卡时，提供悬浮回退投放区（零布局抖动） */}
      {unassignedCards.length === 0 && activeDrag && activeDrag.sourceBucket !== 0 && (
        <div
          data-split-drop-bucket="0"
          className={`fixed top-[72px] left-1/2 -translate-x-1/2 z-[60] px-6 py-3 rounded-2xl border-2 backdrop-blur-md text-xs font-extrabold transition-all duration-150 shadow-2xl ${
            hoverDropTarget?.bucket === 0 && hoverDropTarget.canDrop
              ? 'border-slate-200 bg-slate-800/95 text-white scale-105 ring-2 ring-slate-200/70'
              : 'border-dashed border-slate-400/80 bg-slate-900/90 text-slate-200'
          }`}
        >
          {hoverDropTarget?.bucket === 0 && hoverDropTarget.canDrop
            ? '✦ 松手移回待分配池'
            : '拖放至此 · 移回待分配池'}
        </div>
      )}

      {/* 三列藏书看板 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 flex-1">
        {(
          [
            {
              year: 1 as const,
              title: '第 1 年 · 初始手牌',
              subtitle: '开局立即入手，适合低费加速、产费与前期引擎',
              accent: 'border-amber-400/50 bg-amber-950/20',
              dragReadyAccent: 'border-dashed border-amber-300/75 bg-amber-950/30',
              dropHoverAccent:
                'border-amber-300 ring-2 ring-amber-400/80 bg-amber-900/35 shadow-[0_0_28px_rgba(251,191,36,0.28)]',
              badge: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
            },
            {
              year: 2 as const,
              title: '第 2 年 · 藏书 II',
              subtitle: '跨入第 2 年时自动入手，适合中期爆发与交互牌',
              accent: 'border-sky-400/50 bg-sky-950/20',
              dragReadyAccent: 'border-dashed border-sky-300/75 bg-sky-950/30',
              dropHoverAccent:
                'border-sky-300 ring-2 ring-sky-400/80 bg-sky-900/35 shadow-[0_0_28px_rgba(56,189,248,0.28)]',
              badge: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
            },
            {
              year: 3 as const,
              title: '第 3 年 · 藏书 III',
              subtitle: '跨入第 3 年时自动入手，适合高费大点数与终局计分牌',
              accent: 'border-violet-400/50 bg-violet-950/20',
              dragReadyAccent: 'border-dashed border-violet-300/75 bg-violet-950/30',
              dropHoverAccent:
                'border-violet-300 ring-2 ring-violet-400/80 bg-violet-900/35 shadow-[0_0_28px_rgba(167,139,250,0.3)]',
              badge: 'bg-violet-500/20 text-violet-200 border-violet-400/40',
            },
          ] as const
        ).map((col) => {
          const colCards = getSplitColumnCards({
            mySubmitted,
            year: col.year,
            draftedCards,
            assignments,
            viewerPlayer,
          });
          const isFlashingComplete = completedBucketFlash[col.year];
          const isDropHovered = hoverDropTarget?.bucket === col.year;
          const isDropValid = Boolean(isDropHovered && hoverDropTarget?.canDrop);
          const isDropFullBlocked = Boolean(
            isDropHovered && hoverDropTarget?.isFull && !hoverDropTarget.canDrop,
          );
          const isDragCandidate = Boolean(
            activeDrag && activeDrag.sourceBucket !== col.year && colCards.length < splitSize,
          );
          const canDrag = !mySubmitted && !isBotTurn;

          const colBorderCls = isDropValid
            ? col.dropHoverAccent
            : isDropFullBlocked
              ? 'border-rose-400/65 bg-rose-950/25'
              : isDragCandidate
                ? col.dragReadyAccent
                : col.accent;

          return (
            <div
              key={col.year}
              data-split-drop-bucket={col.year}
              className={`rounded-2xl border p-4 flex flex-col gap-3 transition-all duration-200 ${colBorderCls} ${
                isFlashingComplete && colCards.length === splitSize ? 'prelude-bucket-complete' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-extrabold text-white">{col.title}</h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">{col.subtitle}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isDropValid && !hoverDropTarget?.swapTargetCardId && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-400 text-slate-950 shadow-sm">
                      松手放入
                    </span>
                  )}
                  {isDropFullBlocked && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/25 border border-rose-400/50 text-rose-200">
                      拖至卡面可互换
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-lg text-xs font-extrabold border shrink-0 transition-all duration-300 ${
                      colCards.length === splitSize
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 scale-105'
                        : col.badge
                    }`}
                  >
                    {colCards.length} / {splitSize}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap justify-center gap-2.5 flex-1 content-start">
                {colCards.length === 0 ? (
                  <div
                    className={`w-full py-8 rounded-xl border border-dashed text-center text-xs transition-colors ${
                      isDropValid
                        ? 'border-emerald-300/80 bg-emerald-500/10 text-emerald-200 font-bold'
                        : isDragCandidate
                          ? 'border-slate-500/90 text-slate-300'
                          : 'border-slate-700/80 text-slate-500'
                    }`}
                  >
                    {isDropValid ? `松手放入第 ${col.year} 年` : '拖拽卡牌至此处，或点选下方年份按钮'}
                  </div>
                ) : (
                  colCards.map((card) => {
                    const isFlying = hiddenSplitCardIds.has(card.instanceId);
                    const isBeingDragged = activeDrag?.card.instanceId === card.instanceId;
                    const isSwapTarget = hoverDropTarget?.swapTargetCardId === card.instanceId;
                    const landTheme = recentlyLandedSplit[card.instanceId];
                    return (
                      <div key={card.instanceId} className="flex flex-col items-center gap-1">
                        <div
                          data-split-card-id={card.instanceId}
                          onPointerDown={
                            canDrag
                              ? (e) => handleSplitCardPointerDown(e, card, col.year)
                              : undefined
                          }
                          className={`relative rounded-xl transition-all duration-150 ${
                            canDrag
                              ? 'touch-none select-none cursor-grab active:cursor-grabbing [&>button]:cursor-grab [&>button]:active:cursor-grabbing'
                              : ''
                          } ${
                            isFlying
                              ? 'opacity-0 pointer-events-none'
                              : isBeingDragged
                                ? 'opacity-25 scale-[0.96] pointer-events-none'
                                : 'opacity-100'
                          } ${
                            isSwapTarget
                              ? 'ring-2 ring-emerald-300 scale-[1.04] shadow-[0_0_24px_rgba(52,211,153,0.55)] z-10'
                              : ''
                          } ${landTheme ? `prelude-split-land-${landTheme}` : ''}`}
                        >
                          <PowerCard
                            cardId={card.cardId}
                            instance={card}
                            playerCount={state.config.playerCount}
                            useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                            disableHoverInspector={Boolean(activeDrag)}
                            onClick={
                              mySubmitted || isBotTurn
                                ? undefined
                                : () => {
                                    if (suppressClickRef.current) return;
                                    assignCardToBucket(card.instanceId, 0);
                                  }
                            }
                          />
                          {isSwapTarget && (
                            <div className="prelude-seal-stamp pointer-events-none absolute -top-3 left-1/2 z-20 whitespace-nowrap inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-400 text-slate-950 text-[10px] font-extrabold shadow-lg">
                              <ArrowRightLeft className="w-3 h-3" />
                              松手互换位置
                            </div>
                          )}
                        </div>
                        {!mySubmitted && !isBotTurn && (
                          <button
                            type="button"
                            onClick={() => assignCardToBucket(card.instanceId, 0)}
                            className="text-[10px] text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                          >
                            移回待分配
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 拖拽中的悬浮跟手卡牌（60fps 直接更新 transform，零卡顿） */}
      {activeDrag && (
        <div
          ref={dragGhostRef}
          className="fixed top-0 left-0 pointer-events-none z-[70] will-change-transform"
          style={{
            width: activeDrag.width,
            height: activeDrag.height,
            transformOrigin: 'center center',
          }}
        >
          <div
            className="pointer-events-none absolute -inset-3 rounded-2xl"
            style={{
              background:
                hoverDropTarget && hoverDropTarget.canDrop
                  ? DRAG_AURA_BY_THEME[getBucketTheme(hoverDropTarget.bucket)]
                  : DRAG_AURA_BY_THEME[getBucketTheme(activeDrag.sourceBucket)],
              filter: 'blur(10px)',
            }}
          />
          <div className="relative rounded-xl shadow-[0_26px_54px_rgba(0,0,0,0.78)] ring-2 ring-amber-300/75">
            <PowerCard
              cardId={activeDrag.card.cardId}
              instance={activeDrag.card}
              playerCount={state.config.playerCount}
              useBgaBalanceErrata={state.config.useBgaBalanceErrata}
              disableHoverInspector
            />
          </div>
          {hoverDropTarget && hoverDropTarget.canDrop && (
            <div className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap px-2.5 py-0.5 rounded-full bg-slate-950/95 border border-emerald-400/70 text-emerald-200 text-[10px] font-extrabold shadow-xl">
              {hoverDropTarget.swapTargetCardId
                ? '⇄ 松手与该卡互换'
                : hoverDropTarget.bucket === 0
                  ? '松手移回待分配'
                  : `松手放入第 ${hoverDropTarget.bucket} 年`}
            </div>
          )}
        </div>
      )}

      {vfxLayer}
    </div>
  );
}
