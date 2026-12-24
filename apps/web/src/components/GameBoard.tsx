import {
  canPlayerTransmuteNow,
  computeSummonCost,
  createRuleContext,
  getCardActivatability,
  getCardSummonability,
  getEffectiveBaseTransmutationRate,
  getEffectiveCardId,
  getExpectedActorId,
  getReserveCapacity,
  getSpecialAbilityTokenUsability,
  isCardSilenced,
  isDieOfDestinyEnabled,
  isSpendableEnergyContainerCard,
  type CardInstance,
  type GameState,
} from '@seasons/engine';
import {
  BONUS_ACTION_PENALTIES,
  DIE_OF_DESTINY_FACES,
  ELEMENTS_ORDER,
  MAX_BONUSES_PER_GAME,
  MAX_SUMMONING_GAUGE,
  SEASONS_ORDER,
  getCardDefinition,
  getEnchantmentDefinition,
  getEnergyStockpilePerElement,
  getSpecialAbilityTokenDefinition,
  type BonusActionType,
  type ElementType,
  type Season,
} from '@seasons/game-data';
import {
  AlertTriangle,
  BookOpen,
  Bot,
  CheckCircle2,
  Clock,
  Compass,
  Eye,
  HelpCircle,
  Home,
  MessageSquare,
  ScrollText,
  Shield,
  Sparkles,
  Undo2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ELEMENT_LABELS, SEASON_LABELS, formatDestinyFace } from '../data/cardTexts';
import { useGameStore } from '../store/gameStore';
import { useCardDrawAnimations } from '../hooks/useCardDrawAnimations';
import { useGameVfxAnimations } from '../hooks/useGameVfxAnimations';
import { computeActionTurnPromptState } from '../utils/actionTurnPrompt';
import {
  buildBonusActivationFeedback,
  countTurnBonusUsage,
  hasRegularTransmutedThisRound,
  type BonusActivationFeedback,
  type ConfirmableBonusActionType,
} from '../utils/bonusActions';
import {
  buildEnchantmentDrawPayload,
  shouldShowEnchantmentDrawRitual,
} from '../utils/enchantmentDrawVfx';
import { computeEndgameWarningState } from '../utils/endgameWarning';
import {
  buildSpecialAbilityDrawPayload,
  shouldShowSpecialAbilityDrawRitual,
} from '../utils/specialAbilityDrawVfx';
import { computeTimeDieAdvancePreview } from '../utils/timeTrackPreview';
import { needsManualDiscountChoice } from '../utils/summonDiscount';
import {
  buildTournamentOpeningPayload,
  isPreludePhaseName,
  shouldTriggerTournamentOpening,
  type TournamentOpeningPayload,
} from '../utils/tournamentOpeningVfx';
import { buildTurnOrderLookup, computeRoundTurnOrder } from '../utils/turnOrder';
import { ActionTurnPrompt } from './ActionTurnPrompt';
import { BonusActionConfirmModal } from './BonusActionConfirmModal';
import { CardDeckPouch } from './CardDeckPouch';
import { CardDrawFlightLayer } from './CardDrawFlightLayer';
import { CardHoverInspector } from './CardHoverInspector';
import { CardSummonFlightLayer } from './CardSummonFlightLayer';
import { DestinyDieInspectModal } from './DestinyDieInspectModal';
import {
  DestinyDieReplaceVfxLayer,
  type DestinyDieReplaceVfxItem,
} from './DestinyDieReplaceVfxLayer';
import { DestinyDieView } from './DestinyDieView';
import { DiceArenaDock } from './DiceArenaDock';
import { DiceArenaStage } from './DiceArenaStage';
import { DiceResourceVfxLayer } from './DiceResourceVfxLayer';
import { DiePickFlightLayer } from './DiePickFlightLayer';
import { CrystalBadge, ElementIcon, PipsView } from './ElementIcon';
import { EndgameWarningBanner } from './EndgameWarningBanner';
import { ElementalAmuletModal } from './ElementalAmuletModal';
import { EnchantmentDrawVfxLayer } from './EnchantmentDrawVfxLayer';
import type { ElementTokenLiveContext } from './ElementTokenInspectModal';
import { ExchangeEnergyModal } from './ExchangeEnergyModal';
import { GameLogDrawer } from './GameLogDrawer';
import { GameOverScreen } from './GameOverScreen';
import { HandCardTray } from './HandCardTray';
import { InterruptModalRouter } from './InterruptModalRouter';
import { OnlineChatDrawer } from './OnlineChatDrawer';
import { OnlineUndoConfirmModal, OnlineUndoModal } from './OnlineUndoModal';
import { PeekableModal } from './PeekableModal';
import { PlayerLatencyBadge } from './PlayerLatencyBadge';
import { PowerCard } from './PowerCard';
import { PreludeStage } from './PreludeStage';
import { ResourceEffectVfxLayer } from './ResourceEffectVfxLayer';
import {
  ArcaneCornerFiligree,
  ArcaneDivider,
  BattlefieldCornerFrame,
  SEASON_CHROME_THEMES,
  SeasonGlyphIcon,
  SorcererMedallion,
  getPlayerBoardTheme,
} from './ArcaneTheme';
import { SeasonBattlefieldBackdrop } from './SeasonBattlefieldBackdrop';
import { SeasonDieView } from './SeasonDieView';
import { SeasonTransitionVfxLayer } from './SeasonTransitionVfxLayer';
import { SmartCoachBanner } from './SmartCoachBanner';
import { SpecialAbilityDrawVfxLayer } from './SpecialAbilityDrawVfxLayer';
import { SummonDiscountModal } from './SummonDiscountModal';
import { TournamentOpeningVfxLayer } from './TournamentOpeningVfxLayer';
import { TransmuteModal } from './TransmuteModal';
import { TransmuteVfxLayer } from './TransmuteVfxLayer';
import { PlayerOrderBadge, TurnOrderBar } from './TurnOrderBar';
import { CoachHighlightRing, TutorialSpotlightOverlay } from './TutorialSpotlightOverlay';

interface Props {
  state: GameState;
}

const ElementTokenInspectModal = lazy(() => import('./ElementTokenInspectModal'));

const SEASON_BACKDROP_STYLES: Record<Season, string> = {
  winter:
    'radial-gradient(ellipse 85% 65% at 50% 0%, rgba(14, 165, 233, 0.24) 0%, rgba(12, 74, 110, 0.26) 46%, rgba(2, 6, 23, 0.96) 100%), linear-gradient(135deg, #020617 0%, rgba(8, 47, 73, 0.72) 50%, #020617 100%)',
  spring:
    'radial-gradient(ellipse 85% 65% at 50% 0%, rgba(16, 185, 129, 0.24) 0%, rgba(6, 78, 59, 0.28) 46%, rgba(2, 6, 23, 0.96) 100%), linear-gradient(135deg, #020617 0%, rgba(6, 78, 59, 0.68) 50%, #020617 100%)',
  summer:
    'radial-gradient(ellipse 85% 65% at 50% 0%, rgba(245, 158, 11, 0.24) 0%, rgba(120, 53, 15, 0.28) 46%, rgba(2, 6, 23, 0.96) 100%), linear-gradient(135deg, #020617 0%, rgba(120, 53, 15, 0.64) 50%, #020617 100%)',
  autumn:
    'radial-gradient(ellipse 85% 65% at 50% 0%, rgba(244, 63, 94, 0.24) 0%, rgba(136, 19, 55, 0.28) 46%, rgba(2, 6, 23, 0.96) 100%), linear-gradient(135deg, #020617 0%, rgba(136, 19, 55, 0.68) 50%, #020617 100%)',
};

function formatClock(sec: number | undefined): string {
  if (sec === undefined || !Number.isFinite(sec)) return '--:--';
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function GameBoard({ state }: Props) {
  const sendCommand = useGameStore((s) => s.sendCommand);
  const undo = useGameStore((s) => s.undo);
  const canUndo = useGameStore((s) => s.canUndo);
  const logs = useGameStore((s) => s.logs);
  const botPlayerIds = useGameStore((s) => s.botPlayerIds);
  const privacyShieldForPlayerId = useGameStore((s) => s.privacyShieldForPlayerId);
  const confirmPrivacyShield = useGameStore((s) => s.confirmPrivacyShield);
  const stepBotIfNeeded = useGameStore((s) => s.stepBotIfNeeded);
  const toastMessage = useGameStore((s) => s.toastMessage);
  const toastTone = useGameStore((s) => s.toastTone);
  const setToast = useGameStore((s) => s.setToast);
  const returnToHome = useGameStore((s) => s.returnToHome);
  const coachEnabled = useGameStore((s) => s.coachEnabled);
  const tutorialActive = useGameStore((s) => s.tutorialActive);
  const toggleCoach = useGameStore((s) => s.toggleCoach);
  const showRulebook = useGameStore((s) => s.showRulebook);
  const setShowRulebook = useGameStore((s) => s.setShowRulebook);
  const coachHighlightTarget = useGameStore((s) => s.coachHighlightTarget);
  const poolDrawRitualDone = useGameStore((s) => s.poolDrawRitualDone);
  const completePoolDrawRitual = useGameStore((s) => s.completePoolDrawRitual);
  const enchantmentRevealDone = useGameStore((s) => s.enchantmentRevealDone);
  const completeEnchantmentReveal = useGameStore((s) => s.completeEnchantmentReveal);
  const tokenDrawRevealedPlayerIds = useGameStore((s) => s.tokenDrawRevealedPlayerIds);
  const markTokenDrawRevealed = useGameStore((s) => s.markTokenDrawRevealed);
  const isOnlineMatch = useGameStore((s) => s.isOnlineMatch);
  const online = useGameStore((s) => s.online);
  const sendOnlineChat = useGameStore((s) => s.sendOnlineChat);
  const respondOnlineUndo = useGameStore((s) => s.respondOnlineUndo);
  const diceSoundEnabled = useGameStore((s) => s.diceSoundEnabled);

  const onlineUndoEnabled = Boolean(
    online.undoState?.enabled ?? online.room?.config.allowUndo ?? state.config.allowUndo,
  );
  const onlineUndoMax = online.undoState?.maxPerPlayer ?? 1;
  const onlineMyRemainingUndos =
    online.playerId && online.undoState
      ? online.undoState.remainingByPlayer[online.playerId]
      : undefined;
  const onlineUndoPreview = isOnlineMatch ? (online.undoState?.previewAction ?? null) : null;
  const onlinePendingUndo = isOnlineMatch ? (online.undoState?.pendingRequest ?? null) : null;
  const otherOnlineHumanNames = (online.room?.seats ?? [])
    .filter((s) => !s.isBot && s.playerId !== online.playerId)
    .map((s) => s.nickname);

  const [showLog, setShowLog] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [showOnlineUndoConfirm, setShowOnlineUndoConfirm] = useState(false);
  const [showTransmute, setShowTransmute] = useState(false);
  const [showExchange, setShowExchange] = useState(false);
  const [pendingBonusConfirm, setPendingBonusConfirm] =
    useState<ConfirmableBonusActionType | null>(null);
  const [elementalAmuletCard, setElementalAmuletCard] = useState<CardInstance | null>(null);
  const [summonDiscountCard, setSummonDiscountCard] = useState<CardInstance | null>(null);
  const [summonModalFromZone, setSummonModalFromZone] = useState<'HAND' | 'OTUS' | 'DISCARD'>(
    'HAND',
  );
  const [showFertileGraveModal, setShowFertileGraveModal] = useState(false);
  const [isFertileGraveMinimized, setIsFertileGraveMinimized] = useState(false);
  const [peekLibrary, setPeekLibrary] = useState<2 | 3 | null>(null);
  const [endTurnWarnings, setEndTurnWarnings] = useState<string[] | null>(null);
  const [inspectingTokenElement, setInspectingTokenElement] = useState<ElementType | null>(null);
  const [isTimeDieSealBeat, setIsTimeDieSealBeat] = useState(false);
  const [bonusBanner, setBonusBanner] = useState<(BonusActivationFeedback & { id: number }) | null>(
    null,
  );
  const [destinyRollBanner, setDestinyRollBanner] = useState<{
    id: number;
    headline: string;
    detail: string;
  } | null>(null);
  const [destinyReplaceVfxItems, setDestinyReplaceVfxItems] = useState<DestinyDieReplaceVfxItem[]>(
    [],
  );
  const [hiddenDestinyDiePlayerIds, setHiddenDestinyDiePlayerIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [arrivedDestinyDiePlayers, setArrivedDestinyDiePlayers] = useState<Set<string>>(
    () => new Set(),
  );
  const [inspectDestinyDieOpen, setInspectDestinyDieOpen] = useState(false);
  const [recentBonusFlash, setRecentBonusFlash] = useState<{
    bonusType: BonusActionType;
    id: number;
  } | null>(null);

  // 各二级悬浮弹窗的“观察战局（侧边收起）”状态
  const [isInterruptMinimized, setIsInterruptMinimized] = useState(false);
  const [isTransmuteMinimized, setIsTransmuteMinimized] = useState(false);
  const [isExchangeMinimized, setIsExchangeMinimized] = useState(false);
  const [isBonusConfirmMinimized, setIsBonusConfirmMinimized] = useState(false);
  const [isElementalAmuletMinimized, setIsElementalAmuletMinimized] = useState(false);
  const [isSummonDiscountMinimized, setIsSummonDiscountMinimized] = useState(false);
  const [isPeekLibraryMinimized, setIsPeekLibraryMinimized] = useState(false);
  const [isEndTurnWarningsMinimized, setIsEndTurnWarningsMinimized] = useState(false);
  const [isGameOverMinimized, setIsGameOverMinimized] = useState(false);
  const [isDiceArenaMinimized, setIsDiceArenaMinimized] = useState(false);
  const [isDiceSubModalOpen, setIsDiceSubModalOpen] = useState(false);

  const prevPhaseRef = useRef(state.phase);
  const prevOpeningPhaseRef = useRef<GameState['phase']>(state.phase);
  const openingSeqRef = useRef(0);
  const pendingOpeningRef = useRef<TournamentOpeningPayload | null>(null);
  const openingTimersRef = useRef<number[]>([]);
  const [activeTournamentOpening, setActiveTournamentOpening] =
    useState<TournamentOpeningPayload | null>(null);
  const [openingCurtainActive, setOpeningCurtainActive] = useState(false);
  const [openingHiddenHandCardIds, setOpeningHiddenHandCardIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [openingArrivedHandCardIds, setOpeningArrivedHandCardIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [openingSealedLibraryFlash, setOpeningSealedLibraryFlash] = useState<{
    2: boolean;
    3: boolean;
  }>({ 2: false, 3: false });
  const [enchantmentJustSealed, setEnchantmentJustSealed] = useState(false);
  const [tokensJustSealed, setTokensJustSealed] = useState(false);
  const enchantmentSealTimerRef = useRef<number | null>(null);
  const tokenSealTimerRef = useRef<number | null>(null);
  const enchantmentRevealIdRef = useRef(
    `enchantment-${state.board.activeEnchantmentId ?? 'none'}-${Date.now()}`,
  );
  const tokenRevealSessionRef = useRef(`${Date.now()}`);

  useEffect(() => {
    return () => {
      for (const id of openingTimersRef.current) {
        window.clearTimeout(id);
      }
      openingTimersRef.current = [];
      if (enchantmentSealTimerRef.current !== null) {
        window.clearTimeout(enchantmentSealTimerRef.current);
      }
      if (tokenSealTimerRef.current !== null) {
        window.clearTimeout(tokenSealTimerRef.current);
      }
    };
  }, []);

  const lastProcessedBonusLogIdRef = useRef<number>(
    logs.length > 0 ? logs[logs.length - 1]!.id : 0,
  );
  const pouchCardAnchorRef = useRef<HTMLDivElement | null>(null);
  const pouchLipAnchorRef = useRef<HTMLDivElement | null>(null);
  const discardAnchorRef = useRef<HTMLDivElement | null>(null);

  const expectedActorId = getExpectedActorId(state);
  const isBotTurn = expectedActorId !== null && botPlayerIds.has(expectedActorId);

  const showEnchantmentDrawRitual = shouldShowEnchantmentDrawRitual({
    enchantmentRevealDone,
    activeEnchantmentId: state.board.activeEnchantmentId,
    phase: state.phase,
  });

  const activeEnchantmentId = state.board.activeEnchantmentId;
  const enchantmentMode = state.config.enchantmentMode;
  const configExpansions = state.config.expansions;
  const enchantmentDrawPayload = useMemo(() => {
    if (!showEnchantmentDrawRitual) return null;
    return buildEnchantmentDrawPayload(
      {
        phase: state.phase,
        board: { activeEnchantmentId },
        config: { enchantmentMode, expansions: configExpansions },
      },
      enchantmentRevealIdRef.current,
    );
  }, [
    showEnchantmentDrawRitual,
    activeEnchantmentId,
    enchantmentMode,
    configExpansions,
    state.phase,
  ]);

  const handleCompleteEnchantmentReveal = useCallback(() => {
    completeEnchantmentReveal();
    setEnchantmentJustSealed(true);
    if (enchantmentSealTimerRef.current !== null) {
      window.clearTimeout(enchantmentSealTimerRef.current);
    }
    enchantmentSealTimerRef.current = window.setTimeout(() => {
      setEnchantmentJustSealed(false);
      enchantmentSealTimerRef.current = null;
    }, 950);
  }, [completeEnchantmentReveal]);

  const handleCompleteTokenDrawReveal = useCallback(
    (playerId: string) => {
      markTokenDrawRevealed(playerId);
      setTokensJustSealed(true);
      if (tokenSealTimerRef.current !== null) {
        window.clearTimeout(tokenSealTimerRef.current);
      }
      tokenSealTimerRef.current = window.setTimeout(() => {
        setTokensJustSealed(false);
        tokenSealTimerRef.current = null;
      }, 950);
    },
    [markTokenDrawRevealed],
  );

  const showPoolDrawRitual =
    !poolDrawRitualDone &&
    !showEnchantmentDrawRitual &&
    state.board.round === 1 &&
    state.phase === 'ROUND_ROLL_DICE';

  // 同步判定是否正从序章切入锦标赛第 1 年第 1 轮，消除状态切换首帧硬切与手牌闪烁
  const isEnteringTournamentOpening =
    privacyShieldForPlayerId === null &&
    shouldTriggerTournamentOpening(prevOpeningPhaseRef.current, state);
  const effectiveTournamentOpeningActive =
    Boolean(activeTournamentOpening) || isEnteringTournamentOpening;
  const effectiveOpeningCurtain = openingCurtainActive || isEnteringTournamentOpening;

  // 同步判定是否正从选骰阶段切入「时间骰封存与推进预览」节拍，
  // 避免等 useEffect 才置位导致 DiceArenaStage 闪烁卸载重挂载、所有骰子重新抛掷摇动一遍。
  const isEnteringTimeDieSealBeat =
    prevPhaseRef.current === 'ROUND_PICK_DICE' &&
    state.phase === 'PLAYER_TURN' &&
    Boolean(state.board.unpickedDieId);
  const effectiveTimeDieSealBeat =
    state.phase === 'PLAYER_TURN' && (isTimeDieSealBeat || isEnteringTimeDieSealBeat);

  // 当所有玩家选完骰进入 PLAYER_TURN 时，锁定「时间骰观察与推进预览」状态（由 TimeDieAdvancePreview 控时与暂停，绝不仓促跳过）
  useEffect(() => {
    const prevPhase = prevPhaseRef.current;
    prevPhaseRef.current = state.phase;

    if (prevPhase === 'ROUND_PICK_DICE' && state.phase === 'PLAYER_TURN' && state.board.unpickedDieId) {
      setIsTimeDieSealBeat(true);
    } else if (state.phase !== 'PLAYER_TURN') {
      setIsTimeDieSealBeat(false);
    }
  }, [state.phase, state.board.unpickedDieId]);

  const skipTimeDieSealBeat = useCallback(() => {
    setIsTimeDieSealBeat(false);
  }, []);

  const handleExpandInterrupt = useCallback(() => {
    setIsInterruptMinimized(false);
  }, []);

  const handleExpandDiceArena = useCallback(() => {
    setIsDiceArenaMinimized(false);
  }, []);

  const handleMinimizeDiceArena = useCallback(() => {
    setIsDiceArenaMinimized(true);
  }, []);

  // 自动清除顶部轻提示
  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toastMessage, setToast]);

  // 决定底部主视角玩家：
  // - 联机模式严格锁定为当前认证会话玩家（观战者无操作权，默认以座位 0 观察桌面）；
  // - 本地热座模式优先展示当前需要行动的真人。
  const onlineSeatedPlayer = isOnlineMatch
    ? state.players.find((p) => p.id === online.playerId) ?? null
    : null;
  const isSpectator = isOnlineMatch && onlineSeatedPlayer === null;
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
  const firstHuman = state.players.find((p) => !botPlayerIds.has(p.id)) ?? state.players[0]!;
  const viewerPlayer = isOnlineMatch
    ? onlineSeatedPlayer ?? state.players[0]!
    : expectedActorId && !botPlayerIds.has(expectedActorId)
      ? state.players.find((p) => p.id === expectedActorId) ?? firstHuman
      : firstHuman;

  const humanPlayersCount = state.players.filter((p) => !botPlayerIds.has(p.id)).length;
  const showSpecialAbilityDrawRitual = shouldShowSpecialAbilityDrawRitual({
    revealedPlayerIds: tokenDrawRevealedPlayerIds,
    viewerPlayerId: viewerPlayer.id,
    candidates: viewerPlayer.specialAbilityCandidates,
    phase: state.phase,
    isSpectator,
    isBotViewer: botPlayerIds.has(viewerPlayer.id),
    blockedByOtherOverlay: showEnchantmentDrawRitual || privacyShieldForPlayerId !== null,
  });

  const specialAbilityDrawPayload = useMemo(() => {
    if (!showSpecialAbilityDrawRitual) return null;
    return buildSpecialAbilityDrawPayload({
      id: `token-draw-${tokenRevealSessionRef.current}-${viewerPlayer.id}`,
      playerId: viewerPlayer.id,
      playerName: viewerPlayer.name,
      candidates: viewerPlayer.specialAbilityCandidates,
      expansions: configExpansions ?? [],
      isHotseatSecret: !isOnlineMatch && humanPlayersCount >= 2,
    });
  }, [
    showSpecialAbilityDrawRitual,
    viewerPlayer.id,
    viewerPlayer.name,
    viewerPlayer.specialAbilityCandidates,
    configExpansions,
    isOnlineMatch,
    humanPlayersCount,
  ]);

  // 自动驱动 Bot 座位（掷骰与选骰稍留停顿以便观察摇骰与落盘动画，回合内保持 420ms 流畅节奏）
  useEffect(() => {
    if (
      !isBotTurn ||
      state.phase === 'GAME_OVER' ||
      showEnchantmentDrawRitual ||
      showSpecialAbilityDrawRitual ||
      showPoolDrawRitual ||
      effectiveTimeDieSealBeat ||
      effectiveTournamentOpeningActive
    ) {
      return;
    }
    const delayMs =
      state.phase === 'PRELUDE_DRAFT' ||
      state.phase === 'PRELUDE_SPLIT' ||
      state.phase === 'PRELUDE_TOKEN_PICK' ||
      state.phase === 'PRELUDE_TWIST_OF_FATE'
        ? 220
        : state.phase === 'ROUND_ROLL_DICE'
          ? 780
          : state.phase === 'ROUND_PICK_DICE'
            ? 740
            : 420;
    const timer = window.setTimeout(() => {
      stepBotIfNeeded();
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [
    isBotTurn,
    state.version,
    state.phase,
    showEnchantmentDrawRitual,
    showSpecialAbilityDrawRitual,
    showPoolDrawRitual,
    effectiveTimeDieSealBeat,
    effectiveTournamentOpeningActive,
    stepBotIfNeeded,
  ]);

  const opponents = state.players.filter((p) => p.id !== viewerPlayer.id);
  const opponentArcanoLeechTax = opponents.reduce(
    (sum, opp) =>
      sum + opp.inPlay.filter((c) => !isCardSilenced(state, c) && getEffectiveCardId(c) === 33).length,
    0,
  );
  const isPreludePhase = isPreludePhaseName(state.phase);

  // 序章封缄 → 锦标赛正式启幕的转场编排（useLayoutEffect 在首帧绘制前同步接管，彻底消除硬切闪烁）
  useLayoutEffect(() => {
    const prevPhase = prevOpeningPhaseRef.current;
    prevOpeningPhaseRef.current = state.phase;

    if (shouldTriggerTournamentOpening(prevPhase, state)) {
      const payload = buildTournamentOpeningPayload({
        id: `opening-${++openingSeqRef.current}-${state.version}`,
        prevPhase,
        state,
        viewerPlayerId: viewerPlayer.id,
        hasPoolDrawRitual: showPoolDrawRitual,
      });

      if (privacyShieldForPlayerId !== null) {
        pendingOpeningRef.current = payload;
        return;
      }

      pendingOpeningRef.current = null;
      setActiveTournamentOpening(payload);
      setOpeningCurtainActive(true);
      setOpeningHiddenHandCardIds(new Set(payload.handCards.map((c) => c.instanceId)));
      setOpeningArrivedHandCardIds(new Set());
      setOpeningSealedLibraryFlash({ 2: false, 3: false });
      return;
    }

    if (isPreludePhase) {
      pendingOpeningRef.current = null;
      setActiveTournamentOpening(null);
      setOpeningCurtainActive(false);
      setOpeningHiddenHandCardIds(new Set());
      setOpeningArrivedHandCardIds(new Set());
      setOpeningSealedLibraryFlash({ 2: false, 3: false });
    }
  }, [state, viewerPlayer.id, showPoolDrawRitual, privacyShieldForPlayerId, isPreludePhase]);

  // 热座隐私遮罩关闭后同步补播暂存的锦标赛启幕动画（避免解锁首帧硬切）
  useLayoutEffect(() => {
    if (privacyShieldForPlayerId !== null || !pendingOpeningRef.current) return;
    const payload = pendingOpeningRef.current;
    pendingOpeningRef.current = null;
    setActiveTournamentOpening(payload);
    setOpeningCurtainActive(true);
    setOpeningHiddenHandCardIds(new Set(payload.handCards.map((c) => c.instanceId)));
    setOpeningArrivedHandCardIds(new Set());
    setOpeningSealedLibraryFlash({ 2: false, 3: false });
  }, [privacyShieldForPlayerId]);

  const handleOpeningCurtainOpen = useCallback((openingId: string) => {
    setActiveTournamentOpening((curr) => {
      if (curr && curr.id === openingId) {
        setOpeningCurtainActive(false);
      }
      return curr;
    });
  }, []);

  const handleOpeningHandCardLand = useCallback((cardInstanceId: string) => {
    setOpeningHiddenHandCardIds((prev) => {
      if (!prev.has(cardInstanceId)) return prev;
      const next = new Set(prev);
      next.delete(cardInstanceId);
      return next;
    });
    setOpeningArrivedHandCardIds((prev) => {
      const next = new Set(prev);
      next.add(cardInstanceId);
      return next;
    });
    const timer = window.setTimeout(() => {
      openingTimersRef.current = openingTimersRef.current.filter((t) => t !== timer);
      setOpeningArrivedHandCardIds((prev) => {
        if (!prev.has(cardInstanceId)) return prev;
        const next = new Set(prev);
        next.delete(cardInstanceId);
        return next;
      });
    }, 680);
    openingTimersRef.current.push(timer);
  }, []);

  const handleOpeningLibrarySealed = useCallback((year: 2 | 3) => {
    setOpeningSealedLibraryFlash((prev) => ({ ...prev, [year]: true }));
    const timer = window.setTimeout(() => {
      openingTimersRef.current = openingTimersRef.current.filter((t) => t !== timer);
      setOpeningSealedLibraryFlash((prev) => (prev[year] ? { ...prev, [year]: false } : prev));
    }, 760);
    openingTimersRef.current.push(timer);
  }, []);

  const handleOpeningComplete = useCallback((openingId: string) => {
    setActiveTournamentOpening((curr) => (curr && curr.id === openingId ? null : curr));
    setOpeningCurtainActive(false);
    setOpeningHiddenHandCardIds(new Set());
  }, []);
  const seasonMeta = SEASON_LABELS[state.board.season];
  const reserveCap = getReserveCapacity(createRuleContext(state), viewerPlayer);
  const handOfFortuneCount = viewerPlayer.inPlay.filter(
    (c) => !isCardSilenced(state, c) && getEffectiveCardId(c) === 20,
  ).length;
  const destinyDieActive = isDieOfDestinyEnabled(state.board.activeEnchantmentId);
  const isForceOfDestinyActive = state.board.activeEnchantmentId === 'POD_06_FORCE_OF_DESTINY';
  const lastDestinyFace = state.board.lastDestinyDieRoll
    ? DIE_OF_DESTINY_FACES[state.board.lastDestinyDieRoll.faceIndex] ?? null
    : null;
  // 本轮每位玩家投掷命运之骰的记录（供左右骰位实时替换成 3D 命运之骰模型）
  const destinyRollByPlayerThisRound = useMemo(() => {
    const map = new Map<string, { faceIndex: number; source: string }>();
    for (const entry of logs) {
      if (entry.round === state.board.round && entry.event.type === 'DESTINY_DIE_ROLLED') {
        map.set(entry.event.playerId, {
          faceIndex: entry.event.faceIndex,
          source: entry.event.source,
        });
      }
    }
    const last = state.board.lastDestinyDieRoll;
    if (last && !map.has(last.playerId)) {
      const p = state.players.find((pl) => pl.id === last.playerId);
      if (p?.turnFlags.destinyDieUsed) {
        map.set(last.playerId, {
          faceIndex: last.faceIndex,
          source: 'REPLACE_SEASON_DIE',
        });
      }
    }
    return map;
  }, [logs, state.board.round, state.board.lastDestinyDieRoll, state.players]);
  const showReplicaBadge =
    state.board.replicaStockpileRemaining < 10 ||
    state.players.some((p) =>
      p.inPlay.some((c) => getEffectiveCardId(c) === 80 || c.cardId === 999),
    );
  const activeEnchantment = state.board.activeEnchantmentId
    ? getEnchantmentDefinition(state.board.activeEnchantmentId)
    : null;
  const setHoveredCard = useGameStore((s) => s.setHoveredCard);
  const canTransmuteNow = canPlayerTransmuteNow(state, viewerPlayer);
  const viewerTokenDef = viewerPlayer.specialAbilityTokenId
    ? getSpecialAbilityTokenDefinition(viewerPlayer.specialAbilityTokenId)
    : null;
  const viewerTokenCheck = getSpecialAbilityTokenUsability(state, viewerPlayer.id);
  const [showPrivatePeekModal, setShowPrivatePeekModal] = useState(false);
  const [confirmingTokenUse, setConfirmingTokenUse] = useState(false);
  const lastPeekSourceRef = useRef<string | null>(null);
  useEffect(() => {
    const src = viewerPlayer.privatePeek?.source ?? null;
    if (src && src !== lastPeekSourceRef.current) {
      setShowPrivatePeekModal(true);
    }
    if (!src) {
      setShowPrivatePeekModal(false);
    }
    lastPeekSourceRef.current = src;
  }, [viewerPlayer.privatePeek]);

  const selectedDie = state.board.currentRoundDice.find(
    (d) => d.id === viewerPlayer.selectedDieId,
  );
  const selectedDieFace = selectedDie?.faces[selectedDie.currentFaceIndex];
  const unpickedDie = state.board.currentRoundDice.find(
    (d) => d.id === state.board.unpickedDieId,
  );
  const unpickedDiePips = unpickedDie
    ? unpickedDie.faces[unpickedDie.currentFaceIndex]!.pips
    : null;
  const timeDiePreview = useMemo(() => {
    if (unpickedDiePips === null) return null;
    return computeTimeDieAdvancePreview({
      year: state.board.year,
      month: state.board.month,
      pips: unpickedDiePips,
      pendingGameEndAfterRound: state.board.pendingGameEndAfterRound,
    });
  }, [
    unpickedDiePips,
    state.board.year,
    state.board.month,
    state.board.pendingGameEndAfterRound,
  ]);

  const endgameWarning = useMemo(
    () =>
      computeEndgameWarningState({
        state,
        timeDiePreview,
        viewerHandCount: viewerPlayer.hand.length,
      }),
    [state, timeDiePreview, viewerPlayer.hand.length],
  );

  const showDiceArena =
    showPoolDrawRitual ||
    state.phase === 'ROUND_ROLL_DICE' ||
    state.phase === 'ROUND_PICK_DICE' ||
    effectiveTimeDieSealBeat;
  const canMinimizeDiceArena = showDiceArena && !showPoolDrawRitual;
  const isDiceArenaDocked = canMinimizeDiceArena && isDiceArenaMinimized;
  const isBattlefieldVisible = !showDiceArena || isDiceArenaDocked;
  const showSmartCoachSlot =
    coachEnabled && !tutorialActive && state.phase !== 'GAME_OVER' && !effectiveTimeDieSealBeat;

  const turnOrderEntries = useMemo(
    () =>
      computeRoundTurnOrder(state, {
        showPoolDrawRitual,
        isTimeDieSealBeat: effectiveTimeDieSealBeat,
      }),
    [state, showPoolDrawRitual, effectiveTimeDieSealBeat],
  );
  const turnOrderByPlayerId = useMemo(
    () => buildTurnOrderLookup(turnOrderEntries),
    [turnOrderEntries],
  );
  const viewerTurnOrder = turnOrderByPlayerId[viewerPlayer.id];

  const isViewerFreeTurn =
    !isSpectator &&
    !effectiveTimeDieSealBeat &&
    state.phase === 'PLAYER_TURN' &&
    state.interruptStack.length === 0 &&
    state.players[state.activePlayerIndex]?.id === viewerPlayer.id &&
    !botPlayerIds.has(viewerPlayer.id);

  const topInterrupt =
    state.interruptStack.length > 0
      ? state.interruptStack[state.interruptStack.length - 1]!
      : null;

  const visibleInterrupt =
    topInterrupt &&
    !effectiveTimeDieSealBeat &&
    !isSpectator &&
    (!isOnlineMatch || topInterrupt.targetPlayerId === viewerPlayer.id) &&
    !botPlayerIds.has(topInterrupt.targetPlayerId) &&
    !privacyShieldForPlayerId
      ? topInterrupt
      : null;

  const actionTurnPrompt = useMemo(
    () =>
      computeActionTurnPromptState({
        phase: state.phase,
        year: state.board.year,
        round: state.board.round,
        seasonLabel: seasonMeta.zh,
        players: state.players,
        firstPlayerIndex: state.firstPlayerIndex,
        activePlayerIndex: state.activePlayerIndex,
        playersActedThisPhase: state.playersActedThisPhase,
        viewerPlayerId: viewerPlayer.id,
        topInterrupt: topInterrupt
          ? {
              id: topInterrupt.id,
              targetPlayerId: topInterrupt.targetPlayerId,
            }
          : null,
        isBotTurn,
        isSpectator,
        showPoolDrawRitual,
        isTimeDieSealBeat: effectiveTimeDieSealBeat,
        isOnlineMatch,
      }),
    [
      state.phase,
      state.board.year,
      state.board.round,
      seasonMeta.zh,
      state.players,
      state.firstPlayerIndex,
      state.activePlayerIndex,
      state.playersActedThisPhase,
      viewerPlayer.id,
      topInterrupt,
      isBotTurn,
      isSpectator,
      showPoolDrawRitual,
      effectiveTimeDieSealBeat,
      isOnlineMatch,
    ],
  );

  // 新中断任务到达或切换时自动展开，避免玩家漏看新决策
  useEffect(() => {
    setIsInterruptMinimized(false);
  }, [visibleInterrupt?.id]);

  // 牌局状态演进（含撤销/联机同步）时自动关闭已过期的可选操作弹窗
  useEffect(() => {
    setShowTransmute(false);
    setIsTransmuteMinimized(false);
    setShowExchange(false);
    setIsExchangeMinimized(false);
    setPendingBonusConfirm(null);
    setIsBonusConfirmMinimized(false);
    setElementalAmuletCard(null);
    setIsElementalAmuletMinimized(false);
    setSummonDiscountCard(null);
    setIsSummonDiscountMinimized(false);
    setEndTurnWarnings(null);
    setIsEndTurnWarningsMinimized(false);
    setShowFertileGraveModal(false);
    setIsFertileGraveMinimized(false);
    setConfirmingTokenUse(false);
    setShowOnlineUndoConfirm(false);
  }, [state.version]);

  useEffect(() => {
    if (!canUndo || onlinePendingUndo !== null) {
      setShowOnlineUndoConfirm(false);
    }
  }, [canUndo, onlinePendingUndo]);

  // 监听新增奖励行动事件，给出即时横幅与局部高亮脉冲反馈（本地与联机统一生效，撤销时自动清除）
  useEffect(() => {
    const latestId = logs.length > 0 ? logs[logs.length - 1]!.id : 0;
    const prevId = lastProcessedBonusLogIdRef.current;

    if (latestId < prevId) {
      // 撤销或新对局导致日志回退，重置游标并清理旧提示
      lastProcessedBonusLogIdRef.current = latestId;
      setBonusBanner(null);
      setDestinyRollBanner(null);
      setDestinyReplaceVfxItems([]);
      setHiddenDestinyDiePlayerIds(new Set());
      setArrivedDestinyDiePlayers(new Set());
      setRecentBonusFlash(null);
      return;
    }

    if (latestId === prevId) return;

    let latestViewerBonus: { id: number; bonusType: BonusActionType } | null = null;
    const newDestinyRolls: Array<{
      id: number;
      playerId: string;
      faceIndex: number;
      destinyPointsGained: number;
      source: string;
    }> = [];
    for (const entry of logs) {
      if (entry.id <= prevId) continue;
      if (entry.event.type === 'BONUS_ACTION_USED' && entry.event.playerId === viewerPlayer.id) {
        latestViewerBonus = { id: entry.id, bonusType: entry.event.bonusType };
      }
      if (entry.event.type === 'DESTINY_DIE_ROLLED') {
        newDestinyRolls.push({
          id: entry.id,
          playerId: entry.event.playerId,
          faceIndex: entry.event.faceIndex,
          destinyPointsGained: entry.event.destinyPointsGained,
          source: entry.event.source,
        });
      }
    }

    lastProcessedBonusLogIdRef.current = latestId;

    if (newDestinyRolls.length > 0) {
      const latestDestinyRoll = newDestinyRolls[newDestinyRolls.length - 1]!;
      const face = DIE_OF_DESTINY_FACES[latestDestinyRoll.faceIndex];
      const fmt = face ? formatDestinyFace(face) : null;
      const rollerName =
        latestDestinyRoll.playerId === viewerPlayer.id
          ? '你'
          : (state.players.find((p) => p.id === latestDestinyRoll.playerId)?.name ?? '对手');
      const forceBonusText =
        state.board.activeEnchantmentId === 'POD_06_FORCE_OF_DESTINY'
          ? '（命运之力额外 +3 水晶）'
          : '';
      const skipNote =
        latestDestinyRoll.source === 'REPLACE_SEASON_DIE'
          ? '已跳过本轮季节骰行动'
          : '与本轮季节骰效果叠加生效';
      setDestinyRollBanner({
        id: latestDestinyRoll.id,
        headline: `✦ ${rollerName}投掷命运之骰：【${fmt?.labelZh ?? `面#${latestDestinyRoll.faceIndex}`}】${forceBonusText}`,
        detail: `${fmt?.descriptionZh ?? ''}${skipNote}。`,
      });

      // 启动 3D 命运之骰替换原季节骰的过场特效
      const spawnedVfx: DestinyDieReplaceVfxItem[] = newDestinyRolls.map((roll) => {
        const roller = state.players.find((p) => p.id === roll.playerId);
        const replacedDie = roller?.selectedDieId
          ? state.board.currentRoundDice.find((d) => d.id === roller.selectedDieId)
          : undefined;
        return {
          id: `destiny-vfx-${roll.id}`,
          playerId: roll.playerId,
          playerName: roller?.name ?? roll.playerId,
          isOpponent: roll.playerId !== viewerPlayer.id,
          faceIndex: roll.faceIndex,
          destinyPointsGained: roll.destinyPointsGained,
          isReplacement: roll.source === 'REPLACE_SEASON_DIE',
          forceOfDestinyBonus: state.board.activeEnchantmentId === 'POD_06_FORCE_OF_DESTINY',
          replacedSeasonDie: replacedDie,
        };
      });
      setHiddenDestinyDiePlayerIds((prev) => {
        const next = new Set(prev);
        for (const item of spawnedVfx) next.add(item.playerId);
        return next;
      });
      setDestinyReplaceVfxItems((prev) => [...prev, ...spawnedVfx]);
    }

    if (latestViewerBonus) {
      const feedback = buildBonusActivationFeedback(latestViewerBonus.bonusType, viewerPlayer);
      setBonusBanner({ ...feedback, id: latestViewerBonus.id });
      setRecentBonusFlash({
        bonusType: latestViewerBonus.bonusType,
        id: latestViewerBonus.id,
      });
    }
  }, [
    logs,
    viewerPlayer,
    state.players,
    state.board.activeEnchantmentId,
    state.board.currentRoundDice,
  ]);

  // 自动清除命运之骰结果提示条
  useEffect(() => {
    if (!destinyRollBanner) return;
    const timer = window.setTimeout(() => setDestinyRollBanner(null), 4600);
    return () => window.clearTimeout(timer);
  }, [destinyRollBanner]);

  // 自动清除奖励激活顶部反馈条
  useEffect(() => {
    if (!bonusBanner) return;
    const timer = window.setTimeout(() => setBonusBanner(null), 4200);
    return () => window.clearTimeout(timer);
  }, [bonusBanner]);

  // 自动清除奖励激活高亮脉冲
  useEffect(() => {
    if (!recentBonusFlash) return;
    const timer = window.setTimeout(() => setRecentBonusFlash(null), 2200);
    return () => window.clearTimeout(timer);
  }, [recentBonusFlash]);

  // 进入终局时重置终局面板收起态
  useEffect(() => {
    if (state.phase === 'GAME_OVER') {
      setIsGameOverMinimized(false);
    }
  }, [state.phase]);

  // 离开掷骰/选骰舞台时自动复位骰池收起态，保证下一轮默认完整展开
  useEffect(() => {
    if (!canMinimizeDiceArena) {
      setIsDiceArenaMinimized(false);
      setIsDiceSubModalOpen(false);
    }
  }, [canMinimizeDiceArena]);

  // 热座模式切换视角玩家时重置骰池与召唤弹窗状态，避免下位玩家继承上一位玩家的收起状态
  useEffect(() => {
    setIsDiceArenaMinimized(false);
    setSummonDiscountCard(null);
    setIsSummonDiscountMinimized(false);
  }, [viewerPlayer.id]);

  // 骰池收起/展开切换时清除残余卡面悬停浮窗
  useEffect(() => {
    setHoveredCard(null);
  }, [isDiceArenaDocked, setHoveredCard]);

  const hasAnyModalOpen = Boolean(
    showTransmute ||
      showExchange ||
      pendingBonusConfirm !== null ||
      elementalAmuletCard !== null ||
      summonDiscountCard !== null ||
      peekLibrary !== null ||
      showFertileGraveModal ||
      endTurnWarnings !== null ||
      confirmingTokenUse ||
      showPrivatePeekModal ||
      privacyShieldForPlayerId !== null ||
      onlinePendingUndo !== null ||
      showOnlineUndoConfirm ||
      (topInterrupt && !botPlayerIds.has(topInterrupt.targetPlayerId)),
  );

  // 仅当悬浮弹窗处于“展开态”时才阻断手牌浮出预览；收起观察战局时放开全部手牌与战场悬停检视
  const hasExpandedBlockingModal = Boolean(
    (showTransmute && !isTransmuteMinimized) ||
      (showExchange && !isExchangeMinimized) ||
      (pendingBonusConfirm !== null && !isBonusConfirmMinimized) ||
      (elementalAmuletCard !== null && !isElementalAmuletMinimized) ||
      (summonDiscountCard !== null && !isSummonDiscountMinimized) ||
      (peekLibrary !== null && !isPeekLibraryMinimized) ||
      (showFertileGraveModal && !isFertileGraveMinimized) ||
      (endTurnWarnings !== null && !isEndTurnWarningsMinimized) ||
      confirmingTokenUse ||
      showPrivatePeekModal ||
      privacyShieldForPlayerId !== null ||
      onlinePendingUndo !== null ||
      showOnlineUndoConfirm ||
      (visibleInterrupt !== null && !isInterruptMinimized) ||
      (topInterrupt && !visibleInterrupt && !botPlayerIds.has(topInterrupt.targetPlayerId)) ||
      (state.phase === 'GAME_OVER' && !isGameOverMinimized),
  );

  const hasMinimizedActionModal = Boolean(
    (showTransmute && isTransmuteMinimized) ||
      (showExchange && isExchangeMinimized) ||
      (pendingBonusConfirm !== null && isBonusConfirmMinimized) ||
      (elementalAmuletCard !== null && isElementalAmuletMinimized) ||
      (summonDiscountCard !== null && isSummonDiscountMinimized) ||
      (showFertileGraveModal && isFertileGraveMinimized) ||
      (endTurnWarnings !== null && isEndTurnWarningsMinimized),
  );

  const guardMinimizedAction = useCallback((): boolean => {
    if (!hasMinimizedActionModal) return false;
    setToast('当前处于观察战局模式，请先展开完成或关闭右侧已收起的操作窗口');
    return true;
  }, [hasMinimizedActionModal, setToast]);

  const shortcutAllowedBase =
    !showRulebook &&
    privacyShieldForPlayerId === null &&
    onlinePendingUndo === null &&
    !showOnlineUndoConfirm;
  const canUseDiceMinimizeShortcut =
    canMinimizeDiceArena &&
    shortcutAllowedBase &&
    !hasAnyModalOpen &&
    !isDiceSubModalOpen;

  // 快捷键 V 切换骰池收起至侧边 / 重新展开（当更高优先级弹窗打开时让位）
  useEffect(() => {
    if (!canUseDiceMinimizeShortcut) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (e.key !== 'v' && e.key !== 'V') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      setIsDiceArenaMinimized((prev) => !prev);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canUseDiceMinimizeShortcut]);

  const peekLibraryDockIndex =
    (visibleInterrupt && isInterruptMinimized ? 1 : 0) +
    (hasMinimizedActionModal ? 1 : 0) +
    (state.phase === 'GAME_OVER' && isGameOverMinimized ? 1 : 0);

  const {
    flights: cardDrawFlights,
    hiddenHandCardIds,
    arrivedHandCardIds,
    hiddenRevealCardIds,
    arrivedRevealCardIds,
    isExtractingFromPouch,
    isReceivingDiscard,
    captureRevealCardRects,
    handleFlightComplete,
  } = useCardDrawAnimations(state, viewerPlayer, visibleInterrupt);

  const mergedHiddenHandCardIds = useMemo(() => {
    if (openingHiddenHandCardIds.size === 0 && !isEnteringTournamentOpening) {
      return hiddenHandCardIds;
    }
    const next = new Set(hiddenHandCardIds);
    for (const id of openingHiddenHandCardIds) next.add(id);
    if (isEnteringTournamentOpening) {
      for (const card of viewerPlayer.hand) next.add(card.instanceId);
    }
    return next;
  }, [
    hiddenHandCardIds,
    openingHiddenHandCardIds,
    isEnteringTournamentOpening,
    viewerPlayer.hand,
  ]);

  const mergedArrivedHandCardIds = useMemo(() => {
    if (openingArrivedHandCardIds.size === 0) return arrivedHandCardIds;
    const next = new Set(arrivedHandCardIds);
    for (const id of openingArrivedHandCardIds) next.add(id);
    return next;
  }, [arrivedHandCardIds, openingArrivedHandCardIds]);

  const deferDiceVfx = effectiveTimeDieSealBeat || privacyShieldForPlayerId !== null;

  const {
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
  } = useGameVfxAnimations(
    state,
    logs,
    viewerPlayer,
    isPreludePhase,
    deferDiceVfx,
    privacyShieldForPlayerId !== null,
    hiddenDestinyDiePlayerIds,
  );

  const handleDestinyVfxLand = useCallback(
    (item: DestinyDieReplaceVfxItem) => {
      setHiddenDestinyDiePlayerIds((prev) => {
        if (!prev.has(item.playerId)) return prev;
        const next = new Set(prev);
        next.delete(item.playerId);
        return next;
      });
      setArrivedDestinyDiePlayers((prev) => {
        const next = new Set(prev);
        next.add(item.playerId);
        return next;
      });
      handleDestinyDieLanded(item.playerId);
      window.setTimeout(() => {
        setArrivedDestinyDiePlayers((prev) => {
          if (!prev.has(item.playerId)) return prev;
          const next = new Set(prev);
          next.delete(item.playerId);
          return next;
        });
      }, 520);
    },
    [handleDestinyDieLanded],
  );

  const handleDestinyVfxComplete = useCallback((item: DestinyDieReplaceVfxItem) => {
    setDestinyReplaceVfxItems((prev) => prev.filter((x) => x.id !== item.id));
  }, []);

  const canDieStarNow = Boolean(
    isViewerFreeTurn &&
      selectedDieFace?.summonGauge &&
      !viewerPlayer.turnFlags.dieStarUsed &&
      !viewerPlayer.turnFlags.steadfastDieUsed &&
      !viewerPlayer.turnFlags.destinyDieUsed,
  );
  const canDieDrawNow = Boolean(
    isViewerFreeTurn &&
      selectedDieFace?.drawCard &&
      !viewerPlayer.turnFlags.dieDrawUsed &&
      !viewerPlayer.turnFlags.steadfastDieUsed &&
      !viewerPlayer.turnFlags.destinyDieUsed,
  );
  const canEnhancedDrawNow = Boolean(
    canDieDrawNow && viewerPlayer.bonusesUsed < MAX_BONUSES_PER_GAME,
  );

  const spendableEnergyTotal =
    viewerPlayer.reserve.length +
    viewerPlayer.inPlay
      .filter((c) => isSpendableEnergyContainerCard(c, state))
      .reduce((sum, c) => sum + c.storedEnergies.length, 0);

  const turnBonusCounts = useMemo(
    () => countTurnBonusUsage(logs, state.board.round, viewerPlayer.id),
    [logs, state.board.round, viewerPlayer.id],
  );
  const hasTransmutedThisRound = useMemo(
    () => hasRegularTransmutedThisRound(logs, state.board.round, viewerPlayer.id),
    [logs, state.board.round, viewerPlayer.id],
  );
  const enhancedTransmuteStacks = viewerPlayer.turnFlags.transmuteBonusFromAction;
  const isEnhancedTransmuteActive = enhancedTransmuteStacks > 0;

  const tokenLiveContext = useMemo<ElementTokenLiveContext | undefined>(() => {
    if (!inspectingTokenElement) return undefined;
    const reserveCounts: Record<ElementType, number> = {
      water: 0,
      earth: 0,
      fire: 0,
      air: 0,
    };
    for (const el of viewerPlayer.reserve) {
      reserveCounts[el] += 1;
    }
    const ek07Bonus = state.board.activeEnchantmentId === 'EK_07_IOS_BOUNTY' ? 1 : 0;
    return {
      currentSeason: state.board.season,
      playerReserveCounts: reserveCounts,
      stockpileCounts: state.config.finiteEnergyPool ? { ...state.energyStockpile } : undefined,
      stockpileMax: getEnergyStockpilePerElement(state.config.expansions),
      extraTransmuteBonus: enhancedTransmuteStacks + ek07Bonus,
    };
  }, [
    inspectingTokenElement,
    viewerPlayer.reserve,
    state.board.season,
    state.board.activeEnchantmentId,
    state.config.finiteEnergyPool,
    state.config.expansions,
    state.energyStockpile,
    enhancedTransmuteStacks,
  ]);

  const openBonusConfirm = useCallback(
    (bonusType: ConfirmableBonusActionType) => {
      if (pendingBonusConfirm === bonusType && isBonusConfirmMinimized) {
        setIsBonusConfirmMinimized(false);
        return;
      }
      if (guardMinimizedAction()) return;
      setPendingBonusConfirm(bonusType);
      setIsBonusConfirmMinimized(false);
    },
    [pendingBonusConfirm, isBonusConfirmMinimized, guardMinimizedAction],
  );

  const handleDieDrawFromPouch = useCallback(() => {
    if (guardMinimizedAction()) return;
    sendCommand({ playerId: viewerPlayer.id, type: 'USE_DIE_DRAW' });
  }, [guardMinimizedAction, sendCommand, viewerPlayer.id]);

  const handleEnhancedDrawFromPouch = useCallback(() => {
    openBonusConfirm('ENHANCED_DRAW');
  }, [openBonusConfirm]);

  const handleRollSeasonDice = useCallback(() => {
    sendCommand({
      playerId: viewerPlayer.id,
      type: 'ROLL_SEASON_DICE',
    });
  }, [sendCommand, viewerPlayer.id]);

  const handlePickDieFromArena = useCallback(
    (dieId: string) => {
      captureTrayDieRect(dieId);
      sendCommand({
        playerId: viewerPlayer.id,
        type: 'PICK_DIE',
        dieId,
      });
    },
    [captureTrayDieRect, sendCommand, viewerPlayer.id],
  );

  const handleSummonFromZone = useCallback(
    (card: CardInstance, fromZone: 'HAND' | 'OTUS' | 'DISCARD') => {
      if (
        card.cardId === 31 &&
        elementalAmuletCard?.instanceId === card.instanceId &&
        isElementalAmuletMinimized
      ) {
        setIsElementalAmuletMinimized(false);
        return;
      }
      if (
        summonDiscountCard?.instanceId === card.instanceId &&
        isSummonDiscountMinimized
      ) {
        setIsSummonDiscountMinimized(false);
        return;
      }
      if (guardMinimizedAction()) return;
      if (fromZone === 'HAND') {
        captureSummonCardRect(card.instanceId);
      }
      if (fromZone === 'DISCARD') {
        setShowFertileGraveModal(false);
        setIsFertileGraveMinimized(false);
      }
      if (card.cardId === 31) {
        setSummonModalFromZone(fromZone);
        setElementalAmuletCard(card);
        setIsElementalAmuletMinimized(false);
        return;
      }
      const computed = computeSummonCost(createRuleContext(state), viewerPlayer, card, 'HAND');
      if (needsManualDiscountChoice(viewerPlayer, computed)) {
        setSummonModalFromZone(fromZone);
        setSummonDiscountCard(card);
        setIsSummonDiscountMinimized(false);
        return;
      }
      sendCommand({
        playerId: viewerPlayer.id,
        type: 'SUMMON_CARD',
        cardInstanceId: card.instanceId,
        ...(fromZone !== 'HAND' ? { fromZone } : {}),
      });
    },
    [
      captureSummonCardRect,
      elementalAmuletCard?.instanceId,
      guardMinimizedAction,
      isElementalAmuletMinimized,
      isSummonDiscountMinimized,
      sendCommand,
      state,
      summonDiscountCard?.instanceId,
      viewerPlayer,
    ],
  );

  const handleSummonHandCard = useCallback(
    (card: CardInstance) => handleSummonFromZone(card, 'HAND'),
    [handleSummonFromZone],
  );

  const handleRequestEndTurn = () => {
    if (endTurnWarnings !== null && isEndTurnWarningsMinimized) {
      setIsEndTurnWarningsMinimized(false);
      return;
    }
    if (guardMinimizedAction()) return;
    const warnings: string[] = [];
    if (
      selectedDieFace &&
      selectedDieFace.summonGauge > 0 &&
      !viewerPlayer.turnFlags.dieStarUsed &&
      !viewerPlayer.turnFlags.steadfastDieUsed &&
      !viewerPlayer.turnFlags.destinyDieUsed
    ) {
      warnings.push('本轮季节骰上的【★ 召唤等级 +1】尚未使用');
    }
    if (
      selectedDieFace &&
      selectedDieFace.drawCard &&
      !viewerPlayer.turnFlags.dieDrawUsed &&
      !viewerPlayer.turnFlags.steadfastDieUsed &&
      !viewerPlayer.turnFlags.destinyDieUsed
    ) {
      warnings.push('本轮季节骰上的【🃏 抽 1 张牌】尚未使用');
    }
    if (isEnhancedTransmuteActive && spendableEnergyTotal > 0 && !hasTransmutedThisRound) {
      warnings.push(
        `本回合已激活【◯ 强化晶化 (+${enhancedTransmuteStacks}/枚)】，但尚未晶化任何能量`,
      );
    }
    if (warnings.length > 0) {
      setEndTurnWarnings(warnings);
      setIsEndTurnWarningsMinimized(false);
    } else {
      sendCommand({ playerId: viewerPlayer.id, type: 'END_TURN' });
    }
  };

  const seasonChrome = SEASON_CHROME_THEMES[state.board.season];
  const viewerBoardTheme = getPlayerBoardTheme(viewerPlayer.color);

  return (
    <div className="relative h-screen w-screen overflow-hidden flex flex-col bg-slate-950 text-slate-100">
      {/* 四季氛围背景平滑交叉淡入淡出层（解决 CSS 渐变背景切换生硬跳变的问题） */}
      <div className="pointer-events-none absolute inset-0 z-0" aria-hidden="true">
        {SEASONS_ORDER.map((seasonKey) => (
          <div
            key={seasonKey}
            className={`absolute inset-0 transition-opacity duration-1000 ease-out ${
              state.board.season === seasonKey ? 'opacity-100' : 'opacity-0'
            }`}
            style={{ background: SEASON_BACKDROP_STYLES[seasonKey] }}
          />
        ))}
        {isPreludePhase && (
          <SeasonBattlefieldBackdrop season={state.board.season} variant="subtle" />
        )}
      </div>

      {/* ==================== 1. 顶部四季年轮状态栏 (56px) ==================== */}
      <header className="relative h-14 shrink-0 px-4 bg-[linear-gradient(180deg,rgba(12,18,34,0.96)_0%,rgba(6,10,22,0.95)_100%)] flex items-center justify-between gap-3 z-10 shadow-[0_4px_20px_rgba(2,6,23,0.65)]">
        {/* 底边随季变色的黄铜秘纹细光带 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] transition-all duration-700"
          style={{ background: seasonChrome.headerLine }}
        />

        {/* 四季时间轴 (年 I-III + 四季分组 1-12 格年轮轨) */}
        <div data-tutorial-target="season-timeline" className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              key={
                activeSeasonTransition?.yearChanged
                  ? `year-${activeSeasonTransition.id}`
                  : activeTournamentOpening
                    ? `year-${activeTournamentOpening.id}`
                    : `year-${state.board.year}`
              }
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-gradient-to-b from-amber-500/25 to-amber-900/35 border border-amber-300/55 text-amber-100 font-extrabold text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] transition-all ${
                activeSeasonTransition?.yearChanged || activeTournamentOpening ? 'year-badge-shift' : ''
              }`}
            >
              <span className="text-[10px] text-amber-300/90" aria-hidden="true">✦</span>
              第 {state.board.year} 年
            </span>
            <span
              key={
                activeSeasonTransition
                  ? `season-${activeSeasonTransition.id}`
                  : activeTournamentOpening
                    ? `season-${activeTournamentOpening.id}`
                    : `season-${state.board.season}`
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border font-bold text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] transition-all ${seasonMeta.badgeClass} ${
                activeSeasonTransition || activeTournamentOpening ? 'season-badge-shift' : ''
              }`}
            >
              <SeasonGlyphIcon season={state.board.season} className="w-3 h-3" />
              {seasonMeta.zh}季 · 第 {state.board.round} 轮
            </span>
            {endgameWarning.tier !== 'NONE' && (
              <span
                title={endgameWarning.detail}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-extrabold whitespace-nowrap ${
                  endgameWarning.tier === 'FINAL_ROUND_CERTAIN'
                    ? 'bg-rose-500/25 border-rose-400/75 text-rose-100'
                    : 'bg-amber-500/25 border-amber-400/70 text-amber-100'
                }`}
              >
                ⏳ {endgameWarning.badgeLabel}
              </span>
            )}
          </div>

          <div className="hidden lg:flex items-center gap-1 bg-slate-950/75 px-2 py-1 rounded-xl border border-amber-200/15 shadow-[inset_0_2px_6px_rgba(0,0,0,0.6)]">
            {SEASONS_ORDER.map((quadSeason, qIdx) => {
              const isCurrentQuad = state.board.season === quadSeason;
              const quadMonths = [qIdx * 3 + 1, qIdx * 3 + 2, qIdx * 3 + 3];
              return (
                <div
                  key={quadSeason}
                  className={`flex items-center gap-0.5 px-1 py-0.5 rounded-lg transition-colors ${
                    isCurrentQuad ? 'bg-white/[0.06] ring-1 ring-white/10' : ''
                  }`}
                >
                  <SeasonGlyphIcon
                    season={quadSeason}
                    className={`w-2.5 h-2.5 mr-0.5 ${isCurrentQuad ? 'opacity-100' : 'opacity-55'}`}
                  />
                  {quadMonths.map((month) => {
                    const s = quadSeason;
                    const active = state.board.month === month;
                    const isNewSeasonWaveDot = Boolean(
                      activeSeasonTransition && activeSeasonTransition.toSeason === s,
                    );
                    const isProjectedTarget =
                      Boolean(timeDiePreview) &&
                      !timeDiePreview!.skippedByBootGameEnd &&
                      timeDiePreview!.steps > 0 &&
                      timeDiePreview!.toMonth === month;
                    const isTraversed =
                      Boolean(timeDiePreview) &&
                      !timeDiePreview!.skippedByBootGameEnd &&
                      timeDiePreview!.traversedMonths.includes(month);
                    const dotColor =
                      s === 'winter'
                        ? 'bg-sky-500/35 border-sky-400/50'
                        : s === 'spring'
                          ? 'bg-emerald-500/35 border-emerald-400/50'
                          : s === 'summer'
                            ? 'bg-amber-500/35 border-amber-400/50'
                            : 'bg-rose-500/35 border-rose-400/50';
                    const tooltip =
                      isProjectedTarget && timeDiePreview
                        ? `第 ${month} 格（${SEASON_LABELS[s].zh}）· 本轮时间骰落点（+${timeDiePreview.steps} 格${
                            timeDiePreview.triggersGameEnd
                              ? '，触发终局'
                              : timeDiePreview.unlocksLibraryYear
                                ? `，跨入第 ${timeDiePreview.unlocksLibraryYear} 年`
                                : timeDiePreview.crossedSeasonBoundary
                                  ? `，换季至${SEASON_LABELS[timeDiePreview.toSeason].zh}季`
                                  : ''
                          }）`
                        : isTraversed
                          ? `第 ${month} 格（${SEASON_LABELS[s].zh}）· 本轮时间骰途经格`
                          : `第 ${month} 格（${SEASON_LABELS[s].zh}）`;
                    return (
                      <span
                        key={
                          active && trackMovePulseKey > 0
                            ? `${month}-hop-${trackMovePulseKey}`
                            : isNewSeasonWaveDot && activeSeasonTransition
                              ? `${month}-wave-${activeSeasonTransition.id}`
                              : month
                        }
                        title={tooltip}
                        style={
                          isNewSeasonWaveDot && !active
                            ? { animationDelay: `${((month - 1) % 3) * 110}ms` }
                            : undefined
                        }
                        className={`relative w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center border transition-all ${dotColor} ${
                          active
                            ? `ring-2 ring-amber-200 border-white scale-115 text-white bg-white/30 shadow-[0_0_10px_rgba(253,224,71,0.55)] z-10 ${
                                trackMovePulseKey > 0 ? 'time-track-hop' : ''
                              }`
                            : isProjectedTarget
                              ? 'ring-2 ring-amber-300 border-amber-200 bg-rose-500/55 text-white scale-110 time-target-pulse z-10'
                              : isTraversed
                                ? 'ring-1 ring-amber-300/75 border-amber-300/80 bg-rose-500/30 text-amber-100'
                                : isNewSeasonWaveDot
                                  ? 'text-white season-dot-wave'
                                  : 'text-slate-300/90'
                        }`}
                      >
                        {month}
                      </span>
                    );
                  })}
                </div>
              );
            })}
            {timeDiePreview && (
              <span
                className={`ml-1 px-2 py-0.5 rounded-lg text-[10px] font-extrabold border whitespace-nowrap ${
                  timeDiePreview.triggersGameEnd
                    ? 'bg-rose-500/25 border-rose-400/70 text-rose-200'
                    : timeDiePreview.crossedYearBoundary
                      ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                      : timeDiePreview.crossedSeasonBoundary
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                        : 'bg-slate-800/90 border-slate-700 text-slate-300'
                }`}
                title="本轮结束后时间轴预计推进落点"
              >
                {timeDiePreview.skippedByBootGameEnd
                  ? '轮末终局'
                  : timeDiePreview.triggersGameEnd
                    ? `+${timeDiePreview.steps} → 终局`
                    : timeDiePreview.crossedYearBoundary
                      ? `+${timeDiePreview.steps} → 第${timeDiePreview.toYear}年·${SEASON_LABELS[timeDiePreview.toSeason].zh}${timeDiePreview.toMonth}`
                      : `+${timeDiePreview.steps} → ${SEASON_LABELS[timeDiePreview.toSeason].zh}${timeDiePreview.toMonth}`}
              </span>
            )}
          </div>
        </div>

        {/* 当季晶化汇率炼金牌匾 + 牌库/弃牌/公共池计数 */}
        <div className="flex items-center gap-2.5 text-xs">
          <div
            data-tutorial-target="transmute-rates"
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl border transition-all shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] ${
              isEnhancedTransmuteActive
                ? 'bg-fuchsia-950/75 border-fuchsia-400/75 shadow-[0_0_12px_rgba(232,121,249,0.28)]'
                : 'bg-slate-950/75 border-amber-200/20'
            } ${
              recentBonusFlash?.bonusType === 'ENHANCED_TRANSMUTATION'
                ? 'bonus-activated-flash'
                : activeSeasonTransition
                  ? 'season-rates-shift'
                  : ''
            }`}
            title={
              isEnhancedTransmuteActive || state.board.activeEnchantmentId === 'EK_07_IOS_BOUNTY'
                ? `当季基础晶化汇率${
                    state.board.activeEnchantmentId === 'EK_07_IOS_BOUNTY'
                      ? ' + 伊奥的恩赐 (+1/枚)'
                      : ''
                  }${
                    isEnhancedTransmuteActive
                      ? ` + 本回合强化晶化 (+${enhancedTransmuteStacks}/枚)`
                      : ''
                  }`
                : '当季晶化转化谱（1 / 2 / 3 水晶）'
            }
          >
            <span className="text-amber-200/75 font-semibold hidden xl:inline">晶化谱</span>
            {ELEMENTS_ORDER.map((el) => {
              const ek07Bonus = state.board.activeEnchantmentId === 'EK_07_IOS_BOUNTY' ? 1 : 0;
              const baseRate = getEffectiveBaseTransmutationRate(state, viewerPlayer, {
                source: 'RESERVE',
                element: el,
              });
              const rate = baseRate + enhancedTransmuteStacks + ek07Bonus;
              return (
                <button
                  key={el}
                  type="button"
                  onClick={() => setInspectingTokenElement(el)}
                  title={`点击 3D 盘玩【${ELEMENT_LABELS[el].zh}能量标记】（当季晶化 ${rate} 水晶）`}
                  className={`inline-flex items-center gap-0.5 rounded-full px-1 py-0.5 hover:bg-white/10 transition-colors cursor-pointer ${
                    baseRate === 3 && !isEnhancedTransmuteActive
                      ? 'bg-amber-400/12 ring-1 ring-amber-300/35'
                      : ''
                  }`}
                >
                  <ElementIcon element={el} size="xs" />
                  <span
                    className={`font-bold ${
                      isEnhancedTransmuteActive
                        ? 'text-fuchsia-200'
                        : baseRate === 3
                          ? 'text-amber-300'
                          : baseRate === 2
                            ? 'text-fuchsia-200'
                            : 'text-slate-400'
                    }`}
                  >
                    {rate}
                  </span>
                </button>
              );
            })}
            {isEnhancedTransmuteActive && (
              <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-fuchsia-500/30 border border-fuchsia-300/60 text-fuchsia-100 text-[10px] font-extrabold whitespace-nowrap">
                强化+{enhancedTransmuteStacks}
              </span>
            )}
          </div>

          <div className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-xl bg-slate-950/75 border border-amber-200/15 text-slate-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <span>牌库 <strong className="text-slate-100">{state.drawPile.length}</strong></span>
            <span className="text-amber-300/30">✦</span>
            <span title="官方规则：弃牌堆面朝下暗置不可翻看">暗置弃牌 <strong className="text-slate-100">{state.discardPile.length}</strong></span>
          </div>

          {state.config.finiteEnergyPool && (
            <div
              className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-950/75 border border-amber-200/15 text-[11px] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
              title="有限公共能量池剩余库存"
            >
              <span className="text-amber-200/70 font-semibold">池</span>
              {ELEMENTS_ORDER.map((el) => (
                <button
                  key={el}
                  type="button"
                  onClick={() => setInspectingTokenElement(el)}
                  title={`点击 3D 盘玩【${ELEMENT_LABELS[el].zh}能量标记】（公共池剩余 ${state.energyStockpile[el]} 枚）`}
                  className="inline-flex items-center gap-0.5 text-slate-200 rounded-full px-0.5 py-0.5 hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <ElementIcon element={el} size="xs" />
                  {state.energyStockpile[el]}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 右侧工具键 */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isOnlineMatch && (
            <>
              <span
                className={`hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border ${
                  online.status === 'CONNECTED'
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    : 'bg-amber-500/20 border-amber-400/40 text-amber-200 attention-pulse-once'
                }`}
                title="权威联机状态与房间号"
              >
                {online.status === 'CONNECTED' ? (
                  <Wifi className="w-3 h-3" />
                ) : (
                  <WifiOff className="w-3 h-3" />
                )}
                {online.room?.roomCode ?? '联机'}
                {isSpectator && (
                  <span className="inline-flex items-center gap-0.5 ml-1 text-sky-300">
                    <Eye className="w-3 h-3" />
                    观战
                  </span>
                )}
              </span>
              {!isSpectator && online.playerClocks[viewerPlayer.id] !== undefined && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-mono font-bold border ${
                    online.clockActivePlayerIds.includes(viewerPlayer.id)
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                  title="你的剩余棋钟时间"
                >
                  <Clock className="w-3 h-3" />
                  {formatClock(online.playerClocks[viewerPlayer.id])}
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowChat((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/15 border border-sky-400/40 text-sky-200 hover:bg-sky-500/25 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">聊天</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={toggleCoach}
            title={coachEnabled ? '关闭实时新手助手提示条' : '开启实时新手助手提示条'}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
              coachEnabled
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/30'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:border-slate-500'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">助手</span>
          </button>
          <button
            type="button"
            onClick={() => setShowRulebook(true)}
            title="打开《四季物语》图文规则指南"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25 cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">规则</span>
          </button>
          {!isOnlineMatch ? (
            <button
              type="button"
              disabled={!canUndo}
              onClick={undo}
              title="安全撤销（仅在未触发抽牌/重掷/对手中断时可用）"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 border border-slate-700 hover:border-slate-500 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            >
              <Undo2 className="w-3.5 h-3.5" />
              撤销
            </button>
          ) : (
            onlineUndoEnabled && (
              <button
                type="button"
                disabled={!canUndo}
                onClick={() => setShowOnlineUndoConfirm(true)}
                title={
                  canUndo
                    ? `点击查看影响范围并发起悔棋：可撤回「${onlineUndoPreview?.actionSummary ?? '上一步操作'}」（每人每局仅限 ${onlineUndoMax} 次）`
                    : (online.undoState?.cannotRequestReason ?? '当前不可悔棋')
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 border border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/25 shadow-sm shadow-emerald-950/40 disabled:bg-slate-800 disabled:border-slate-700 disabled:text-slate-400 disabled:opacity-45 disabled:shadow-none cursor-pointer disabled:cursor-not-allowed"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>
                  悔棋
                  {onlineMyRemainingUndos !== undefined && (
                    <span className="ml-1 font-mono text-[11px] opacity-90">
                      ({onlineMyRemainingUndos}/{onlineUndoMax})
                    </span>
                  )}
                </span>
              </button>
            )
          )}
          <button
            type="button"
            onClick={() => setShowLog((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 border border-slate-700 hover:border-slate-500 cursor-pointer"
          >
            <ScrollText className="w-3.5 h-3.5" />
            日志
          </button>
          <button
            type="button"
            onClick={returnToHome}
            title="返回首页"
            className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 hover:border-rose-400/60 text-slate-300 hover:text-white cursor-pointer"
          >
            <Home className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* 联机暂停（玩家断线保护窗口）或等待他人响应中断提示条 */}
      {isOnlineMatch && online.room?.status === 'PAUSED' && (
        <div className="relative z-[1] shrink-0 bg-amber-950/90 border-b border-amber-500/40 px-4 py-1.5 text-xs text-amber-200 flex items-center justify-center gap-2">
          <WifiOff className="w-3.5 h-3.5 text-amber-400" />
          <span>有玩家暂时掉线，对局已进入断线保护暂停，等待重连恢复…</span>
        </div>
      )}
      {isOnlineMatch &&
        actionTurnPrompt.mode === 'INACTIVE' &&
        topInterrupt &&
        (isSpectator || topInterrupt.targetPlayerId !== viewerPlayer.id) && (
          <div className="relative z-[1] shrink-0 bg-indigo-950/90 border-b border-indigo-400/40 px-4 py-1.5 text-xs text-indigo-200 flex items-center justify-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
            <span>
              正在等待{' '}
              <strong>
                {state.players.find((p) => p.id === topInterrupt.targetPlayerId)?.name ?? '对手'}
              </strong>{' '}
              响应强制中断（对方棋钟计费中）…
            </span>
          </div>
        )}

      {/* 扩展全局结界、命运骰与复制体常驻信息条 */}
      {!isPreludePhase && (activeEnchantment || lastDestinyFace || showReplicaBadge) && (
        <div
          className={`relative z-[1] px-4 py-1.5 bg-violet-950/55 border-b border-violet-500/35 flex flex-wrap items-center justify-between gap-2 text-xs ${
            enchantmentJustSealed ? 'enchantment-strip-land' : ''
          }`}
        >
          {activeEnchantment ? (
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded-md bg-violet-500/25 border border-violet-400/50 text-[11px] font-extrabold text-violet-200 shrink-0">
                全局结界 #{activeEnchantment.numberInSet} · {activeEnchantment.nameZh}
              </span>
              <span
                className="text-[11px] text-violet-100/90 truncate"
                title={activeEnchantment.summaryZh}
              >
                {activeEnchantment.summaryZh}
              </span>
            </div>
          ) : (
            <div />
          )}

          {state.board.activeEnchantmentId === 'EK_10_VISION_OF_DESTINY' && (() => {
            const topCard = state.drawPile[state.drawPile.length - 1];
            const secondCard = state.drawPile[state.drawPile.length - 2];
            const canDiscardTop =
              isViewerFreeTurn &&
              viewerPlayer.turnFlags.mandatoryDieResolved &&
              !viewerPlayer.turnFlags.visionDiscardUsedThisTurn &&
              viewerPlayer.crystals >= 5 &&
              Boolean(topCard && topCard.cardId > 0);
            return (
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[10px] font-bold text-amber-200/90">牌库顶明置：</span>
                {topCard && topCard.cardId > 0 && (
                  <button
                    type="button"
                    onMouseEnter={() => setHoveredCard({ cardId: topCard.cardId, instance: topCard })}
                    onMouseLeave={() => setHoveredCard(null)}
                    className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/50 text-[11px] font-bold text-amber-100 cursor-pointer"
                  >
                    ① 顶：{getCardDefinition(topCard.cardId).nameZh}
                  </button>
                )}
                {secondCard && secondCard.cardId > 0 && (
                  <button
                    type="button"
                    onMouseEnter={() =>
                      setHoveredCard({ cardId: secondCard.cardId, instance: secondCard })
                    }
                    onMouseLeave={() => setHoveredCard(null)}
                    className="px-2 py-0.5 rounded-md bg-slate-800/80 border border-slate-600/70 text-[11px] font-semibold text-slate-200 cursor-pointer"
                  >
                    ② 次：{getCardDefinition(secondCard.cardId).nameZh}
                  </button>
                )}
                <button
                  type="button"
                  disabled={!canDiscardTop}
                  onClick={() =>
                    sendCommand({
                      playerId: viewerPlayer.id,
                      type: 'USE_ENCHANTMENT_ACTION',
                      action: 'VISION_DISCARD_TOP',
                    })
                  }
                  className="px-2.5 py-0.5 rounded-md text-[11px] font-extrabold bg-fuchsia-500/25 hover:bg-fuchsia-500/35 border border-fuchsia-400/60 text-fuchsia-100 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  付 5 水晶弃顶牌
                </button>
              </div>
            );
          })()}

          {state.board.activeEnchantmentId === 'POD_07_FERTILE_GRAVE' && (
            <div className="flex items-center gap-2 shrink-0">
              {viewerPlayer.usedFertileGrave ? (
                <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-slate-800/80 border border-slate-600/70 text-slate-400">
                  沃土坟场（本局已用）
                </span>
              ) : (
                <button
                  type="button"
                  disabled={state.discardPile.filter((c) => c.cardId > 0).length === 0}
                  onClick={() => {
                    if (showFertileGraveModal && isFertileGraveMinimized) {
                      setIsFertileGraveMinimized(false);
                      return;
                    }
                    if (guardMinimizedAction()) return;
                    setShowFertileGraveModal(true);
                    setIsFertileGraveMinimized(false);
                  }}
                  className="px-2.5 py-0.5 rounded-md text-[11px] font-extrabold bg-amber-500/25 hover:bg-amber-500/35 border border-amber-400/60 text-amber-100 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  沃土坟场：翻看并从弃牌堆召唤 ({state.discardPile.length} 张)
                </button>
              )}
            </div>
          )}

          {(destinyDieActive || lastDestinyFace || showReplicaBadge) && (
            <div className="flex items-center gap-2 shrink-0">
              {(destinyDieActive || lastDestinyFace) && (() => {
                const fmt = lastDestinyFace ? formatDestinyFace(lastDestinyFace) : null;
                return (
                  <button
                    type="button"
                    onClick={() => setInspectDestinyDieOpen(true)}
                    className="px-2.5 py-0.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/55 text-[11px] font-bold text-amber-200 cursor-pointer transition-colors"
                    title={
                      fmt
                        ? `${fmt.descriptionZh}（点击打开 3D 命运之骰全景检视）`
                        : '点击打开 3D 命运之骰全景检视全部 6 面'
                    }
                  >
                    {fmt ? `✦ 命运骰：${fmt.labelZh}` : '✦ 3D 检视命运骰'}
                  </button>
                );
              })()}
              {showReplicaBadge && (
                <span
                  className="px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-400/45 text-[11px] font-bold text-cyan-200"
                  title="全局复制体牌库剩余数量（离场直接移出游戏，不回池）"
                >
                  复制体余量 {state.board.replicaStockpileRemaining}/10
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== 主体：序章轮抽/分堆 或 锦标赛四象限桌面 ==================== */}
      {isPreludePhase ? (
        <div className="relative z-[1] flex-1 min-h-0 flex flex-col overflow-hidden">
          <PreludeStage
            state={state}
            viewerPlayerId={viewerPlayer.id}
            isBotTurn={isBotTurn}
            isSpectator={isSpectator}
            suppressTurnCallout={showEnchantmentDrawRitual || showSpecialAbilityDrawRitual}
            enchantmentJustSealed={enchantmentJustSealed}
            tokensJustSealed={tokensJustSealed}
          />
        </div>
      ) : (
        <div className="relative z-[1] flex-1 min-h-0 flex overflow-hidden">
        {/* 2. 左侧对手摘要栏 (270px) */}
        <aside
          data-tutorial-target="opponents-panel"
          className={`w-[270px] shrink-0 border-r border-amber-200/15 bg-[linear-gradient(180deg,rgba(7,11,24,0.68)_0%,rgba(4,7,17,0.78)_100%)] p-3 overflow-y-auto space-y-3 shadow-[inset_-1px_0_0_rgba(251,191,36,0.05)] ${
            effectiveTournamentOpeningActive ? 'tournament-enter-left' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-200/80">
              <span className="text-[10px] text-amber-300/75" aria-hidden="true">✦</span>
              <span>对手席 ({opponents.length})</span>
            </div>
            {state.board.pendingGameEndAfterRound && (
              <span className="px-1.5 py-0.5 rounded bg-rose-500/25 text-rose-200 border border-rose-400/40 text-[10px]">
                本轮末终局
              </span>
            )}
          </div>

          {opponents.map((opp) => {
            const isOppActing = expectedActorId === opp.id;
            const oppDie = state.board.currentRoundDice.find((d) => d.id === opp.selectedDieId);
            const oppCap = getReserveCapacity(createRuleContext(state), opp);
            const oppNetwork = isOnlineMatch ? getOnlinePlayerNetwork(opp.id) : null;
            const oppOrder = turnOrderByPlayerId[opp.id];
            const oppTheme = getPlayerBoardTheme(opp.color);
            return (
              <div
                key={opp.id}
                data-opponent-id={opp.id}
                style={{ background: oppTheme.surfaceBg }}
                className={`relative overflow-hidden rounded-2xl border p-3 space-y-2.5 transition-all shadow-[0_6px_18px_rgba(2,6,23,0.5),inset_0_1px_0_rgba(255,255,255,0.07)] ${
                  isOppActing
                    ? 'border-amber-300/90 ring-1 ring-amber-400/55 shadow-[0_0_20px_rgba(251,191,36,0.18)]'
                    : oppTheme.borderCls
                }`}
              >
                {/* 顶部秘社纹章色带 + 四角雕花 */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r ${oppTheme.crestBand}`}
                />
                <ArcaneCornerFiligree color={oppTheme.filigreeColor} size={12} inset={4} />

                <div className="relative space-y-1.5">
                  {/* 第一行：玩家名称 + 在线状态与网络延迟 */}
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <SorcererMedallion color={opp.color} size="sm" />
                      <span title={opp.name} className="text-sm font-bold text-white truncate">
                        {opp.name}
                      </span>
                      {botPlayerIds.has(opp.id) && (
                        <Bot className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      )}
                    </div>
                    {isOnlineMatch && !botPlayerIds.has(opp.id) && oppNetwork && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          title={oppNetwork.isOnline ? '在线' : '已掉线（保护中）'}
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            oppNetwork.isOnline ? 'bg-emerald-400' : 'bg-rose-500 attention-pulse-once'
                          }`}
                        />
                        <PlayerLatencyBadge
                          latencyMs={oppNetwork.latencyMs}
                          online={oppNetwork.isOnline}
                        />
                      </div>
                    )}
                  </div>

                  {/* 第二行：顺位角标、扩展能力标记 + 计时器、水晶 */}
                  <div className="flex items-center justify-between gap-1.5 flex-wrap">
                    <div className="flex items-center gap-1 min-w-0">
                      {oppOrder && (
                        <PlayerOrderBadge
                          entry={oppOrder}
                          totalPlayers={state.players.length}
                          phase={state.phase}
                          showDoneCheck
                        />
                      )}
                      {opp.specialAbilityTokenId && (() => {
                        const tdef = getSpecialAbilityTokenDefinition(opp.specialAbilityTokenId);
                        return (
                          <span
                            title={`能力标记 #${tdef.tokenNumber}：${tdef.summaryZh}（${opp.specialAbilityTokenUsed ? '已使用翻面' : tdef.isPermanentPassive ? '永久常时' : '未使用'}）`}
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold border shrink-0 ${
                              tdef.isPermanentPassive
                                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                                : opp.specialAbilityTokenUsed
                                  ? 'bg-slate-800 border-slate-600 text-slate-400 line-through'
                                  : 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                            }`}
                          >
                            标记#{tdef.tokenNumber}
                          </span>
                        );
                      })()}
                    </div>
                    <div className="flex items-center gap-1 shrink-0 ml-auto">
                      {isOnlineMatch && online.playerClocks[opp.id] !== undefined && (
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            online.clockActivePlayerIds.includes(opp.id)
                              ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                              : 'bg-slate-950 border-slate-800 text-slate-400'
                          }`}
                        >
                          {formatClock(online.playerClocks[opp.id])}
                        </span>
                      )}
                      <span
                        data-crystal-anchor={opp.id}
                        className={`relative inline-flex rounded-full ${
                          pulsingCrystalPlayers.has(opp.id)
                            ? (pulsingCrystalPlayers.get(opp.id)?.delta ?? 0) < 0
                              ? 'crystal-loss-pulse'
                              : 'crystal-gain-pulse'
                            : ''
                        }`}
                      >
                        <CrystalBadge value={opp.crystals} size="sm" />
                      </span>
                      {destinyDieActive && (
                        <span
                          data-destiny-anchor={opp.id}
                          title="命运点（终局最高者 +20 分，并列第一各 +10 分）"
                          className={`px-1.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-[10px] font-extrabold text-amber-200 transition-all ${
                            pulsingDestinyPlayers.has(opp.id) ? 'destiny-gain-pulse' : ''
                          }`}
                        >
                          ✦{opp.destinyPoints}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="relative grid grid-cols-3 divide-x divide-white/8 text-[11px] text-slate-300 bg-slate-950/70 border border-white/10 rounded-xl py-1.5 shadow-[inset_0_2px_6px_rgba(0,0,0,0.55)]">
                  <div
                    data-gauge-anchor={opp.id}
                    className={`px-1.5 text-center transition-all ${
                      pulsingGaugePlayers.has(opp.id) ? 'gauge-gain-pulse bg-amber-500/20 rounded' : ''
                    }`}
                  >
                    <span className="text-slate-400 text-[10px]">等级 </span>
                    <strong className="text-amber-300 font-mono">{opp.inPlay.length}/{opp.summoningGauge}</strong>
                  </div>
                  <div className="px-1.5 text-center">
                    <span className="text-slate-400 text-[10px]">手牌 </span>
                    <strong className="text-sky-300 font-mono">{opp.hand.length}</strong>
                  </div>
                  <div className="px-1.5 text-center">
                    <span className="text-slate-400 text-[10px]">奖励 </span>
                    <strong className="text-rose-300 font-mono">{opp.bonusesUsed}/3</strong>
                  </div>
                </div>

                {opp.turnFlags.transmuteBonusFromAction > 0 && (
                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-fuchsia-500/20 border border-fuchsia-400/50 text-fuchsia-200 text-[10px] font-bold">
                    <Sparkles className="w-3 h-3 text-fuchsia-300" />
                    本回合强化晶化 +{opp.turnFlags.transmuteBonusFromAction}/枚
                  </div>
                )}

                {/* 对手储备区 + 本轮选骰 */}
                <div className="flex items-center justify-between gap-2">
                  <div
                    data-reserve-anchor={opp.id}
                    className={`flex flex-wrap items-center gap-1 min-h-[22px] rounded-lg px-0.5 ${
                      pulsingReserveLossPlayers.has(opp.id) ? 'reserve-loss-pulse' : ''
                    }`}
                  >
                    <span className="text-[10px] text-slate-400 mr-0.5">
                      储备({opp.reserve.length}/{oppCap}):
                    </span>
                    {opp.reserve.length === 0 ? (
                      <span className="text-[10px] text-slate-500">空</span>
                    ) : (
                      opp.reserve.map((el, i) => {
                        const isHiddenSlot = hiddenReserveSlotsByPlayer.get(opp.id)?.has(i) ?? false;
                        const isArrivedSlot = arrivedReserveSlotsByPlayer.get(opp.id)?.has(i) ?? false;
                        return (
                          <button
                            key={i}
                            type="button"
                            data-reserve-slot-index={i}
                            data-reserve-element={el}
                            onClick={() => setInspectingTokenElement(el)}
                            title={`点击 3D 盘玩【${ELEMENT_LABELS[el].zh}能量标记】`}
                            className={`inline-flex rounded-full transition-[opacity,transform] duration-150 hover:scale-110 cursor-pointer ${
                              isHiddenSlot ? 'opacity-0 pointer-events-none' : 'opacity-100'
                            } ${isArrivedSlot ? 'reserve-slot-land' : ''}`}
                          >
                            <ElementIcon element={el} size="xs" />
                          </button>
                        );
                      })
                    )}
                  </div>
                  {(oppDie || destinyRollByPlayerThisRound.has(opp.id)) && (() => {
                    const oppDestinyRoll = destinyRollByPlayerThisRound.get(opp.id);
                    const oppReplacedWithDestiny = Boolean(
                      opp.turnFlags.destinyDieUsed ||
                        oppDestinyRoll?.source === 'REPLACE_SEASON_DIE',
                    );
                    const oppStackedDestiny = Boolean(
                      !oppReplacedWithDestiny && oppDestinyRoll,
                    );
                    const oppDieHidden =
                      hiddenPickedDiePlayerIds.has(opp.id) ||
                      hiddenDestinyDiePlayerIds.has(opp.id);
                    const oppDieArrived =
                      arrivedPickedDiePlayers.has(opp.id) ||
                      arrivedDestinyDiePlayers.has(opp.id);
                    return (
                      <div
                        data-player-die-anchor={opp.id}
                        className={`shrink-0 flex items-center gap-1 rounded-xl transition-opacity duration-150 ${
                          oppDieHidden
                            ? 'opacity-0 pointer-events-none'
                            : 'opacity-100'
                        } ${
                          oppDieArrived
                            ? 'die-pick-land'
                            : pulsingDiePlayers.has(opp.id)
                              ? 'die-resource-emit'
                              : ''
                        }`}
                      >
                        {oppReplacedWithDestiny ? (
                          <div data-destiny-die-anchor={opp.id} className="inline-flex">
                            <DestinyDieView
                              faceIndex={oppDestinyRoll?.faceIndex ?? 5}
                              size="sm"
                              badgeText="命运骰"
                              rolledByName={opp.name}
                              forceOfDestinyBonus={isForceOfDestinyActive}
                            />
                          </div>
                        ) : (
                          <>
                            {oppDie && <SeasonDieView die={oppDie} size="sm" />}
                            {oppStackedDestiny && oppDestinyRoll && (
                              <div data-destiny-die-anchor={opp.id} className="inline-flex">
                                <DestinyDieView
                                  faceIndex={oppDestinyRoll.faceIndex}
                                  size="sm"
                                  badgeText="命运+"
                                  rolledByName={opp.name}
                                  forceOfDestinyBonus={isForceOfDestinyActive}
                                />
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* 对手场上缩略卡牌阵列 */}
                <div className="relative space-y-1.5 pt-0.5">
                  <ArcaneDivider className="opacity-70" />
                  <div className="text-[10px] font-semibold text-slate-400 flex items-center justify-between">
                    <span>场上卡牌 ({opp.inPlay.length})</span>
                    <span className="text-[9px] text-slate-500">{oppTheme.houseZh}</span>
                  </div>
                  {opp.inPlay.length === 0 ? (
                    <div className="text-[11px] text-slate-600 italic">尚未召唤卡牌</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {opp.inPlay.map((card) => {
                        const isFlyingIn = hiddenInPlayCardIds.has(card.instanceId);
                        const arrivedCat = arrivedInPlayCards.get(card.instanceId);
                        return (
                          <div
                            key={card.instanceId}
                            data-inplay-card-id={card.instanceId}
                            className={`transition-opacity duration-150 ${
                              isFlyingIn ? 'opacity-0 pointer-events-none' : 'opacity-100'
                            } ${
                              arrivedCat === 'ITEM'
                                ? 'card-summon-land-item'
                                : arrivedCat === 'FAMILIAR'
                                  ? 'card-summon-land-familiar'
                                  : ''
                            }`}
                          >
                            <PowerCard
                              cardId={card.cardId}
                              instance={card}
                              playerCount={state.config.playerCount}
                              useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                              isSilenced={isCardSilenced(state, card)}
                              compact
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </aside>

        {/* 右侧主区域：左侧纵置顺位轨 + 中央舞台 + 右侧竖装卡兜 + 底部控制台 */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* ==================== 2.5 游戏主区域左侧纵置顺位轨 ==================== */}
          <TurnOrderBar
            orientation="vertical"
            phaseLabel={
              showPoolDrawRitual
                ? '开局抽骰池'
                : state.phase === 'ROUND_ROLL_DICE'
                  ? '掷骰仪式'
                  : state.phase === 'ROUND_PICK_DICE'
                    ? '选骰阶段'
                    : effectiveTimeDieSealBeat
                      ? '时间骰锁定'
                      : state.phase === 'PLAYER_TURN'
                        ? '个人回合'
                        : state.phase === 'ROUND_END'
                          ? '轮次结算'
                          : state.phase === 'GAME_OVER'
                            ? '对局结束'
                            : `阶段：${state.phase}`
            }
            entries={turnOrderEntries}
            viewerPlayerId={viewerPlayer.id}
            botPlayerIds={botPlayerIds}
            phase={state.phase}
            isBotTurn={isBotTurn}
            isSpectator={isSpectator}
            showPoolDrawRitual={showPoolDrawRitual}
            isTimeDieSealBeat={effectiveTimeDieSealBeat}
            season={state.board.season}
          />

          {/* ==================== 3. 中央主桌面区 (Flex-1) ==================== */}
          <main
            className={`flex-1 min-h-0 relative overflow-hidden flex flex-col ${
              effectiveTournamentOpeningActive ? 'tournament-enter-center' : ''
            }`}
          >
            {/* 四季实景战场背景层（WebP 轻量化资源 + 平滑跨季淡入淡出 + 暗调渐晕保可读性） */}
            <SeasonBattlefieldBackdrop season={state.board.season} variant="battlefield" />
            {/* 棋盘四角黄铜秘纹内框（随四季色调流转） */}
            <BattlefieldCornerFrame season={state.board.season} />

            {/* 个人行动阶段多层醒目行动提示（横幅 + 无遮挡居中大浮层 + 边缘金辉 + 提示音 + 联机标签页标题） */}
            <div className="relative z-[1] shrink-0">
              <ActionTurnPrompt
                prompt={actionTurnPrompt}
                isOnlineMatch={isOnlineMatch}
                isSpectator={isSpectator}
                soundEnabled={diceSoundEnabled}
                isPrivacyShieldOpen={privacyShieldForPlayerId !== null}
                suppressCallout={tutorialActive}
                stateVersion={state.version}
                isInterruptMinimized={isInterruptMinimized}
                onExpandInterrupt={handleExpandInterrupt}
                canDieStar={canDieStarNow}
                canDieDraw={canDieDrawNow}
                canTransmute={isViewerFreeTurn && canTransmuteNow && spendableEnergyTotal > 0}
                seasonBadgeClass={seasonMeta.badgeClass}
              />
              <EndgameWarningBanner
                warning={endgameWarning}
                soundEnabled={diceSoundEnabled}
                suppressCallout={
                  tutorialActive ||
                  privacyShieldForPlayerId !== null ||
                  showPoolDrawRitual ||
                  effectiveTimeDieSealBeat
                }
              />
            </div>

            {/* 实时新手助手提示条（可在顶部开关；教学引导激活或时间骰观察期自动隐藏不抢焦点） */}
            {showSmartCoachSlot && (
              <div
                className={`relative z-[1] px-4 shrink-0 ${
                  actionTurnPrompt.mode !== 'INACTIVE' ? 'pt-2.5' : 'pt-4'
                }`}
              >
                <SmartCoachBanner state={state} viewerId={viewerPlayer.id} />
              </div>
            )}

            {/* 中央舞台双层区域：底层为「己方战场 + 侧边收纳骰池」，上层为「展开态 3D 丝绒掷骰池」 */}
            <div className="relative z-[1] flex-1 min-h-0 flex overflow-hidden">
              {/* 己方战场区（PLAYER_TURN 常驻，或在选骰/掷骰阶段将骰池收到一边时完整显现） */}
              <div
                aria-hidden={!isBattlefieldVisible}
                className={`flex-1 min-w-0 min-h-0 overflow-y-auto px-4 pb-4 ${
                  showSmartCoachSlot
                    ? 'pt-0'
                    : actionTurnPrompt.mode !== 'INACTIVE'
                      ? 'pt-3'
                      : 'pt-4'
                } flex flex-col transition-opacity duration-250 ease-out ${
                  isBattlefieldVisible
                    ? 'opacity-100 visible pointer-events-auto'
                    : 'opacity-0 invisible pointer-events-none'
                }`}
              >
                <div
                  data-tutorial-target={isBattlefieldVisible ? 'battlefield' : undefined}
                  className="flex-1 flex flex-col"
                >
                  <div className="flex items-center justify-between gap-3 mb-2.5">
                    <div className="flex flex-col gap-1 min-w-0">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-100 drop-shadow-[0_1px_4px_rgba(2,6,23,0.95)] flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-xl border bg-gradient-to-r ${seasonChrome.plaqueBg} shadow-[0_2px_10px_rgba(2,6,23,0.55),inset_0_1px_0_rgba(255,255,255,0.08)]`}
                        >
                          <SorcererMedallion color={viewerPlayer.color} size="xs" />
                          <span>{viewerPlayer.name} 的战场</span>
                          <span className="px-1.5 py-0.2 rounded-md bg-amber-400/15 border border-amber-300/40 text-amber-200 font-mono text-[11px] font-extrabold">
                            ★ {viewerPlayer.inPlay.length}/{viewerPlayer.summoningGauge}
                          </span>
                        </span>
                        {isDiceArenaDocked && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/50 text-[10px] font-bold">
                            <Eye className="w-3 h-3 text-amber-300" />
                            观察战场中 · 骰池已收至右侧
                          </span>
                        )}
                        {handOfFortuneCount > 0 && (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 text-[10px]">
                            财富之手减费生效 (-{handOfFortuneCount} 能量，最低 1)
                          </span>
                        )}
                        {isEnhancedTransmuteActive && (
                          <span className="px-2 py-0.5 rounded-full bg-fuchsia-500/25 text-fuchsia-100 border border-fuchsia-400/70 text-[10px] font-extrabold inline-flex items-center gap-1 bonus-transmute-glow">
                            <Sparkles className="w-3 h-3 text-fuchsia-300" />
                            强化晶化已激活（常规晶化每枚 +{enhancedTransmuteStacks} 水晶）
                          </span>
                        )}
                      </h3>
                      <span className="text-[11px] text-slate-300/90 drop-shadow-[0_1px_3px_rgba(2,6,23,0.95)]">
                        {isDiceArenaDocked
                          ? '选骰阶段仅供查看己方战场与手牌规划，悬停卡牌可放大检视详情；右侧可实时关注骰池进度'
                          : '金色呼吸边框卡牌可点击直接激活（横置 90°）'}
                      </span>
                    </div>

                    {/* 右上角时间骰浮层（与战场标题同行，节省垂直空间；骰池停靠态已由右侧栏展示，避免重复） */}
                    {!showDiceArena && unpickedDie && timeDiePreview && (
                      <div
                        data-tutorial-target="time-die"
                        className="relative shrink-0 flex items-center gap-2.5 px-3 py-1.5 rounded-2xl bg-[linear-gradient(155deg,rgba(26,14,24,0.92)_0%,rgba(9,13,26,0.94)_100%)] border border-rose-300/40 shadow-[0_6px_18px_rgba(2,6,23,0.65),inset_0_1px_0_rgba(253,164,175,0.16)]"
                      >
                        <ArcaneCornerFiligree color="rgba(253, 164, 175, 0.36)" size={11} inset={3} />
                        <div className="text-right space-y-0.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <span className="text-[10px] font-bold text-rose-300">本轮时间骰</span>
                            {!timeDiePreview.skippedByBootGameEnd && unpickedDiePips !== null && (
                              <PipsView pips={unpickedDiePips} />
                            )}
                          </div>
                          <div className="text-[11px] font-bold text-slate-100 flex items-center gap-1 justify-end">
                            {timeDiePreview.skippedByBootGameEnd ? (
                              <span className="text-rose-200">轮末直接终局（跳过推进）</span>
                            ) : (
                              <>
                                <span className="text-amber-300">+{timeDiePreview.steps} 格</span>
                                <span className="text-slate-500">→</span>
                                <span
                                  className={
                                    timeDiePreview.triggersGameEnd
                                      ? 'text-rose-300'
                                      : timeDiePreview.crossedYearBoundary
                                        ? 'text-amber-200'
                                        : timeDiePreview.crossedSeasonBoundary
                                          ? 'text-emerald-300'
                                          : 'text-slate-200'
                                  }
                                >
                                  {timeDiePreview.triggersGameEnd
                                    ? '越过 12 格（终局）'
                                    : timeDiePreview.crossedYearBoundary
                                      ? `第 ${timeDiePreview.toYear} 年·${SEASON_LABELS[timeDiePreview.toSeason].zh} ${timeDiePreview.toMonth}`
                                      : `${SEASON_LABELS[timeDiePreview.toSeason].zh}季·第 ${timeDiePreview.toMonth} 格`}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                        <SeasonDieView die={unpickedDie} isTimeDie size="sm" />
                      </div>
                    )}
                  </div>

                  {viewerPlayer.inPlay.length === 0 ? (
                    <div className="flex-1 rounded-2xl border border-dashed border-amber-200/25 bg-slate-950/15 flex flex-col items-center justify-center gap-2.5 p-4">
                      <div className="inline-flex items-center gap-2 text-[11px] font-bold tracking-[0.2em] text-amber-200/75 uppercase drop-shadow-[0_1px_4px_rgba(2,6,23,0.95)]">
                        <SeasonGlyphIcon season={state.board.season} className="w-3.5 h-3.5" />
                        <span>希迪特召唤法阵</span>
                        <SeasonGlyphIcon season={state.board.season} className="w-3.5 h-3.5" />
                      </div>
                      <span className="px-4 py-2 rounded-full bg-slate-950/70 border border-amber-200/20 text-sm text-slate-200/95 shadow-[0_6px_20px_rgba(2,6,23,0.65)] backdrop-blur-[2px]">
                        战场空空如也 —— 提升召唤等级（★）并收集能量，从下方手牌点击召唤你的力量卡牌！
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-3 content-start pb-2">
                      {viewerPlayer.inPlay.map((card) => {
                        const actCheck = getCardActivatability(state, viewerPlayer.id, card.instanceId);
                        const isFlyingIn = hiddenInPlayCardIds.has(card.instanceId);
                        const arrivedCat = arrivedInPlayCards.get(card.instanceId);
                        return (
                          <div
                            key={card.instanceId}
                            data-inplay-card-id={card.instanceId}
                            className={`transition-opacity duration-150 ${
                              isFlyingIn ? 'opacity-0 pointer-events-none' : 'opacity-100'
                            } ${
                              arrivedCat === 'ITEM'
                                ? 'card-summon-land-item'
                                : arrivedCat === 'FAMILIAR'
                                  ? 'card-summon-land-familiar'
                                  : ''
                            }`}
                          >
                            <PowerCard
                              cardId={card.cardId}
                              instance={card}
                              playerCount={state.config.playerCount}
                              useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                              isSilenced={isCardSilenced(state, card)}
                              actionable={isViewerFreeTurn && actCheck.canActivate}
                              disabledReason={actCheck.canActivate ? undefined : actCheck.reason}
                              onClick={
                                isViewerFreeTurn && actCheck.canActivate
                                  ? () => {
                                      if (guardMinimizedAction()) return;
                                      sendCommand({
                                        playerId: viewerPlayer.id,
                                        type: 'ACTIVATE_CARD',
                                        cardInstanceId: card.instanceId,
                                      });
                                    }
                                  : undefined
                              }
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* #89 预言家奥图斯：公共明置召唤区 */}
                  {(() => {
                    const otusCards = state.board.otusZone.flatMap((entry) => entry.cards);
                    if (otusCards.length === 0) return null;
                    return (
                      <div className="mt-3 rounded-2xl border border-amber-400/45 bg-amber-950/20 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-extrabold text-amber-200 flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                            奥图斯公共召唤区（{otusCards.length} 张明置）
                          </span>
                          <span className="text-[11px] text-amber-200/80">
                            {viewerPlayer.turnFlags.summonedFromOtusThisTurn
                              ? '本回合已从奥图斯区召唤 1 张'
                              : '任何玩家每回合限从此处召唤 1 张'}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2.5">
                          {otusCards.map((card) => {
                            const summonCheck = getCardSummonability(
                              state,
                              viewerPlayer.id,
                              card.instanceId,
                              undefined,
                              'OTUS',
                            );
                            const canSummonOtus = isViewerFreeTurn && summonCheck.canSummon;
                            return (
                              <PowerCard
                                key={card.instanceId}
                                cardId={card.cardId}
                                instance={card}
                                playerCount={state.config.playerCount}
                                useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                                energyDiscount={handOfFortuneCount}
                                actionable={canSummonOtus}
                                disabledReason={
                                  summonCheck.canSummon ? undefined : summonCheck.reason
                                }
                                onClick={
                                  canSummonOtus
                                    ? () => handleSummonFromZone(card, 'OTUS')
                                    : undefined
                                }
                              />
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* 骰池侧边停靠栏（收起时平滑停靠在战场右侧，实时同步选骰进度与剩余骰面） */}
              {canMinimizeDiceArena && (
                <DiceArenaDock
                  state={state}
                  viewerPlayerId={viewerPlayer.id}
                  isBotTurn={isBotTurn}
                  isSpectator={isSpectator}
                  isTimeDieSealBeat={effectiveTimeDieSealBeat}
                  active={isDiceArenaDocked}
                  onExpand={handleExpandDiceArena}
                  onSkipSealBeat={skipTimeDieSealBeat}
                />
              )}

              {/* 掷骰池 / 开局抽骰池 / 选骰与时间骰封存中央舞台（收起时保持挂载以保留 3D 骰子状态与倒计时，平滑向右滑出） */}
              {showDiceArena && (
                <div
                  aria-hidden={isDiceArenaDocked}
                  className={`absolute inset-0 z-20 overflow-y-auto px-4 pb-4 ${
                    showSmartCoachSlot ? 'pt-0' : 'pt-4'
                  } flex flex-col transition-[transform,opacity,visibility] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isDiceArenaDocked
                      ? 'translate-x-[102%] scale-[0.96] opacity-0 invisible pointer-events-none'
                      : `translate-x-0 scale-100 opacity-100 visible pointer-events-auto ${
                          effectiveTournamentOpeningActive ? 'tournament-enter-arena' : ''
                        }`
                  }`}
                >
                  <DiceArenaStage
                    state={state}
                    viewerPlayerId={viewerPlayer.id}
                    isBotTurn={isBotTurn}
                    isSpectator={isSpectator}
                    showPoolDrawRitual={showPoolDrawRitual}
                    isTimeDieSealBeat={effectiveTimeDieSealBeat}
                    sealTimerPausedExternally={
                      privacyShieldForPlayerId !== null || effectiveOpeningCurtain
                    }
                    canMinimize={canMinimizeDiceArena}
                    isMinimized={isDiceArenaDocked}
                    onMinimize={handleMinimizeDiceArena}
                    onSubModalOpenChange={setIsDiceSubModalOpen}
                    onCompletePoolDraw={completePoolDrawRitual}
                    onRollSeasonDice={handleRollSeasonDice}
                    onPickDie={handlePickDieFromArena}
                    onSkipSealBeat={skipTimeDieSealBeat}
                  />
                </div>
              )}
            </div>
          </main>

          {/* ==================== 3.5 侧边竖装奥术卡兜与暗置弃牌槽 ==================== */}
          <CardDeckPouch
            season={state.board.season}
            drawPileCount={state.drawPile.length}
            discardPileCount={state.discardPile.length}
            canDieDraw={canDieDrawNow}
            canEnhancedDraw={canEnhancedDrawNow}
            dieDrawUsed={viewerPlayer.turnFlags.dieDrawUsed}
            isExtracting={isExtractingFromPouch}
            isReceivingDiscard={isReceivingDiscard}
            elevateAboveRevealBackdrop={Boolean(
              !showLog &&
                !showChat &&
                visibleInterrupt &&
                !isInterruptMinimized &&
                (visibleInterrupt.type === 'CHOOSE_CARDS_FROM_REVEAL' ||
                  visibleInterrupt.type === 'DISTRIBUTE_CARDS' ||
                  (visibleInterrupt.type === 'CHOOSE_CARD_MODE_OR_OPTION' &&
                    visibleInterrupt.onResolveEffectId === 'CARD_34_CRYSTAL_ORB_PEEK_DECISION')),
            )}
            pouchCardAnchorRef={pouchCardAnchorRef}
            pouchLipAnchorRef={pouchLipAnchorRef}
            discardAnchorRef={discardAnchorRef}
            onDieDraw={handleDieDrawFromPouch}
            onEnhancedDraw={handleEnhancedDrawFromPouch}
          />
          </div>

          {/* ==================== 4. 底部玩家控制台 (~260px) ==================== */}
          <section
            className={`relative h-[260px] shrink-0 border-t grid grid-cols-12 gap-3 px-4 py-3 z-10 transition-[border-color,background-color,box-shadow] duration-300 bg-[linear-gradient(180deg,rgba(10,15,28,0.96)_0%,rgba(4,7,17,0.98)_100%)] ${
              isViewerFreeTurn
                ? 'border-amber-400/75 shadow-[0_-8px_28px_rgba(251,191,36,0.16)] action-console-active-glow'
                : 'border-amber-200/20 shadow-[0_-6px_22px_rgba(2,6,23,0.65)]'
            } ${effectiveTournamentOpeningActive ? 'tournament-enter-bottom' : ''}`}
          >
            {/* 左：个人法术板（秘社纹章、水晶、嵌入式能量槽、分段召唤轨、4项奖励石碑） */}
            <div
              data-tutorial-target="player-panel"
              style={{ background: viewerBoardTheme.surfaceBg }}
              className={`relative col-span-4 xl:col-span-3 flex flex-col justify-between border rounded-2xl p-3 overflow-y-auto shadow-[0_4px_18px_rgba(2,6,23,0.6),inset_0_1px_0_rgba(255,255,255,0.08)] ${viewerBoardTheme.borderCls}`}
            >
              {/* 个人法术板顶缘色带 + 四角秘纹雕花 */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-0 top-0 h-[2.5px] rounded-t-2xl bg-gradient-to-r ${viewerBoardTheme.crestBand}`}
              />
              <ArcaneCornerFiligree color={viewerBoardTheme.filigreeColor} size={13} inset={4} />

              <div className="relative flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <SorcererMedallion color={viewerPlayer.color} size="sm" />
                    <span className="font-bold text-sm text-white truncate">{viewerPlayer.name}</span>
                    {isViewerFreeTurn && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/70 text-[10px] font-black text-amber-200 shrink-0">
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-amber-300" />
                        </span>
                        你的回合
                      </span>
                    )}
                    {viewerTurnOrder && (
                      <PlayerOrderBadge
                        entry={viewerTurnOrder}
                        totalPlayers={state.players.length}
                        phase={state.phase}
                        showFirstLabel
                        showRankSuffix
                        showDoneCheck
                        size="sm"
                      />
                    )}
                  </div>
                  {isOnlineMatch && !botPlayerIds.has(viewerPlayer.id) && (() => {
                    const viewerNetwork = getOnlinePlayerNetwork(viewerPlayer.id);
                    return (
                      <PlayerLatencyBadge
                        latencyMs={viewerNetwork.latencyMs}
                        online={viewerNetwork.isOnline}
                        className="mt-0.5 pl-5"
                      />
                    );
                  })()}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {destinyDieActive && (
                    <span
                      data-destiny-anchor={viewerPlayer.id}
                      title="你的命运点（终局最高者 +20 分，并列第一各 +10 分）"
                      className={`px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/55 text-xs font-extrabold text-amber-200 transition-all ${
                        pulsingDestinyPlayers.has(viewerPlayer.id) ? 'destiny-gain-pulse' : ''
                      }`}
                    >
                      ✦ {viewerPlayer.destinyPoints} 命运
                    </span>
                  )}
                  <span
                    data-crystal-anchor={viewerPlayer.id}
                    className={`relative inline-flex rounded-full shrink-0 ${
                      pulsingCrystalPlayers.has(viewerPlayer.id)
                        ? (pulsingCrystalPlayers.get(viewerPlayer.id)?.delta ?? 0) < 0
                          ? 'crystal-loss-pulse'
                          : 'crystal-gain-pulse'
                        : ''
                    }`}
                  >
                    <CrystalBadge value={viewerPlayer.crystals} size="md" />
                  </span>
                </div>
              </div>

              {/* 能量储备槽 (7 或 10 格) */}
              <div
                className={`space-y-1 rounded-xl transition-all ${
                  recentBonusFlash?.bonusType === 'EXCHANGE_ENERGY'
                    ? 'ring-2 ring-emerald-400/80 bg-emerald-500/10 px-1.5 py-1 -mx-1.5 bonus-activated-flash'
                    : pulsingReserveLossPlayers.has(viewerPlayer.id)
                      ? 'ring-1 ring-rose-400/75 bg-rose-500/10 px-1.5 py-1 -mx-1.5 reserve-loss-pulse'
                      : ''
                }`}
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 inline-flex items-center gap-1.5">
                    <span>
                      能量储备 ({viewerPlayer.reserve.length}/{reserveCap})
                    </span>
                    {recentBonusFlash?.bonusType === 'EXCHANGE_ENERGY' && (
                      <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/25 border border-emerald-400/60 text-emerald-200 text-[9px] font-extrabold">
                        转换完成 ✓
                      </span>
                    )}
                  </span>
                  {reserveCap === 10 && (
                    <span className="text-[10px] text-violet-300">附魔魔典封顶 10</span>
                  )}
                </div>
                <div
                  data-reserve-anchor={viewerPlayer.id}
                  className="flex flex-wrap gap-1.5 px-1.5 py-1 rounded-xl bg-slate-950/55 border border-white/8 shadow-[inset_0_2px_6px_rgba(0,0,0,0.65)]"
                >
                  {Array.from({ length: reserveCap }, (_, slotIdx) => {
                    const el = viewerPlayer.reserve[slotIdx];
                    const isGrimoireSlot = slotIdx >= 7;
                    const isHiddenSlot =
                      hiddenReserveSlotsByPlayer.get(viewerPlayer.id)?.has(slotIdx) ?? false;
                    const isArrivedSlot =
                      arrivedReserveSlotsByPlayer.get(viewerPlayer.id)?.has(slotIdx) ?? false;
                    return (
                      <div
                        key={slotIdx}
                        data-reserve-slot-index={slotIdx}
                        data-reserve-element={el ?? undefined}
                        className={`relative w-6 h-6 rounded-full flex items-center justify-center border transition-colors ${
                          isGrimoireSlot
                            ? 'border-violet-400/55 bg-violet-950/55 shadow-[inset_0_2px_5px_rgba(15,5,35,0.85)]'
                            : 'border-amber-200/20 bg-slate-950/90 shadow-[inset_0_2px_5px_rgba(0,0,0,0.9)]'
                        } ${isArrivedSlot ? 'reserve-slot-land border-sky-300/90' : ''}`}
                      >
                        {el ? (
                          <button
                            type="button"
                            onClick={() => setInspectingTokenElement(el)}
                            title={`点击 3D 盘玩【${ELEMENT_LABELS[el].zh}能量标记】`}
                            className={`inline-flex rounded-full transition-[opacity,transform] duration-150 hover:scale-115 cursor-pointer ${
                              isHiddenSlot ? 'opacity-0 pointer-events-none' : 'opacity-100'
                            }`}
                          >
                            <ElementIcon element={el} size="xs" />
                          </button>
                        ) : (
                          <span
                            aria-hidden="true"
                            className={`w-1 h-1 rotate-45 ${
                              isGrimoireSlot ? 'bg-violet-400/50' : 'bg-amber-200/20'
                            }`}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 召唤等级条 (0–15) */}
              <div
                data-gauge-anchor={viewerPlayer.id}
                className={`space-y-1 rounded-xl transition-all ${
                  recentBonusFlash?.bonusType === 'INCREASE_SUMMONING_GAUGE'
                    ? 'ring-2 ring-amber-400/85 bg-amber-500/15 px-1.5 py-1 -mx-1.5 bonus-activated-flash'
                    : pulsingGaugePlayers.has(viewerPlayer.id)
                      ? 'ring-2 ring-amber-400/85 bg-amber-500/15 px-1.5 py-1 -mx-1.5 gauge-gain-pulse'
                      : ''
                }`}
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 inline-flex items-center gap-1.5">
                    <span>召唤等级</span>
                    {turnBonusCounts.INCREASE_SUMMONING_GAUGE > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-amber-500/25 border border-amber-400/60 text-amber-200 text-[9px] font-extrabold">
                        奖励 +{turnBonusCounts.INCREASE_SUMMONING_GAUGE}
                      </span>
                    )}
                  </span>
                  <span className="font-bold text-amber-300">
                    已用 {viewerPlayer.inPlay.length} / 上限 {viewerPlayer.summoningGauge} (满 {MAX_SUMMONING_GAUGE})
                  </span>
                </div>
                <div className="relative h-2.5 rounded-full bg-slate-950/90 border border-amber-200/20 overflow-hidden flex shadow-[inset_0_1px_4px_rgba(0,0,0,0.85)]">
                  <div
                    className="bg-gradient-to-r from-violet-600 via-purple-500 to-fuchsia-400 transition-all shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                    style={{ width: `${(viewerPlayer.inPlay.length / MAX_SUMMONING_GAUGE) * 100}%` }}
                  />
                  <div
                    className="bg-gradient-to-r from-amber-500/90 to-yellow-300/90 transition-all shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]"
                    style={{
                      width: `${(Math.max(0, viewerPlayer.summoningGauge - viewerPlayer.inPlay.length) / MAX_SUMMONING_GAUGE) * 100}%`,
                    }}
                  />
                  {/* 星轨刻度分隔线 (每 3 格一道淡金刻度) */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex justify-evenly"
                  >
                    {[1, 2, 3, 4].map((tick) => (
                      <span key={tick} className="w-px h-full bg-slate-950/60" />
                    ))}
                  </div>
                </div>
              </div>

              {/* 4 项奖励行动 */}
              <div data-tutorial-target="bonus-actions" className="space-y-1">
                <div className="flex items-center justify-between text-[10px] text-slate-400 gap-1">
                  <span className="inline-flex items-center gap-1.5">
                    <span>
                      奖励行动 ({viewerPlayer.bonusesUsed}/{MAX_BONUSES_PER_GAME})
                    </span>
                    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                      {Array.from({ length: MAX_BONUSES_PER_GAME }, (_, idx) => (
                        <span
                          key={idx}
                          className={`w-2 h-2 rounded-full border ${
                            idx < viewerPlayer.bonusesUsed
                              ? 'bg-rose-400 border-rose-200 shadow-[0_0_6px_rgba(251,113,133,0.65)]'
                              : 'bg-slate-800 border-slate-600'
                          }`}
                        />
                      ))}
                    </span>
                  </span>
                  <span className="text-rose-300 truncate">
                    当前 -{BONUS_ACTION_PENALTIES[viewerPlayer.bonusesUsed]} 分
                    {viewerPlayer.bonusesUsed < 3
                      ? ` → -${BONUS_ACTION_PENALTIES[viewerPlayer.bonusesUsed + 1]}`
                      : '（已满）'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    disabled={
                      !isViewerFreeTurn ||
                      viewerPlayer.bonusesUsed >= 3 ||
                      spendableEnergyTotal < 2
                    }
                    onClick={() => {
                      if (showExchange && isExchangeMinimized) {
                        setIsExchangeMinimized(false);
                        return;
                      }
                      if (guardMinimizedAction()) return;
                      setShowExchange(true);
                      setIsExchangeMinimized(false);
                    }}
                    className={`px-1.5 py-1 rounded-lg text-[10px] font-semibold border transition-all flex items-center justify-between gap-1 cursor-pointer disabled:cursor-not-allowed shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] ${
                      turnBonusCounts.EXCHANGE_ENERGY > 0
                        ? 'bg-emerald-500/20 border-emerald-400/75 text-emerald-100 hover:border-emerald-300 disabled:opacity-65'
                        : 'bg-slate-950/65 border-amber-200/18 text-slate-200 hover:border-amber-400/70 hover:bg-slate-900/80 disabled:opacity-35'
                    } ${
                      recentBonusFlash?.bonusType === 'EXCHANGE_ENERGY'
                        ? 'bonus-activated-flash'
                        : ''
                    }`}
                  >
                    <span className="truncate">⇄ 元素转换 (2换2)</span>
                    {turnBonusCounts.EXCHANGE_ENERGY > 0 && (
                      <span className="shrink-0 px-1 rounded bg-emerald-400/30 text-emerald-100 text-[9px] font-extrabold">
                        ✓{turnBonusCounts.EXCHANGE_ENERGY > 1 ? `×${turnBonusCounts.EXCHANGE_ENERGY}` : ''}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={!isViewerFreeTurn || viewerPlayer.bonusesUsed >= 3}
                    onClick={() => {
                      openBonusConfirm('ENHANCED_TRANSMUTATION');
                    }}
                    title={
                      isEnhancedTransmuteActive
                        ? `本回合强化晶化已生效（每枚 +${enhancedTransmuteStacks} 水晶），再次确认可继续叠加`
                        : '点击确认激活：开启本回合晶化权限并使每次常规晶化每枚 +1 水晶'
                    }
                    className={`px-1.5 py-1 rounded-lg text-[10px] font-semibold border transition-all flex items-center justify-between gap-1 cursor-pointer disabled:cursor-not-allowed shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] ${
                      isEnhancedTransmuteActive
                        ? 'bg-fuchsia-500/25 border-fuchsia-400 text-fuchsia-100 ring-1 ring-fuchsia-400/60 shadow-[0_0_10px_rgba(232,121,249,0.3)] hover:bg-fuchsia-500/35 disabled:opacity-80'
                        : 'bg-slate-950/65 border-amber-200/18 text-slate-200 hover:border-amber-400/70 hover:bg-slate-900/80 disabled:opacity-35'
                    } ${
                      recentBonusFlash?.bonusType === 'ENHANCED_TRANSMUTATION'
                        ? 'bonus-activated-flash'
                        : ''
                    }`}
                  >
                    <span className="truncate">
                      {isEnhancedTransmuteActive ? '◯ 强化晶化' : '◯ 强化晶化 (+1/枚)'}
                    </span>
                    {isEnhancedTransmuteActive && (
                      <span className="shrink-0 px-1 rounded bg-fuchsia-400/35 text-white text-[9px] font-extrabold">
                        已激活+{enhancedTransmuteStacks}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={
                      !isViewerFreeTurn ||
                      viewerPlayer.bonusesUsed >= 3 ||
                      viewerPlayer.summoningGauge >= MAX_SUMMONING_GAUGE
                    }
                    onClick={() => {
                      openBonusConfirm('INCREASE_SUMMONING_GAUGE');
                    }}
                    className={`px-1.5 py-1 rounded-lg text-[10px] font-semibold border transition-all flex items-center justify-between gap-1 cursor-pointer disabled:cursor-not-allowed shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] ${
                      turnBonusCounts.INCREASE_SUMMONING_GAUGE > 0
                        ? 'bg-amber-500/20 border-amber-400/75 text-amber-100 hover:border-amber-300 disabled:opacity-65'
                        : 'bg-slate-950/65 border-amber-200/18 text-slate-200 hover:border-amber-400/70 hover:bg-slate-900/80 disabled:opacity-35'
                    } ${
                      recentBonusFlash?.bonusType === 'INCREASE_SUMMONING_GAUGE'
                        ? 'bonus-activated-flash'
                        : ''
                    }`}
                  >
                    <span className="truncate">★ 召唤等级 +1</span>
                    {turnBonusCounts.INCREASE_SUMMONING_GAUGE > 0 && (
                      <span className="shrink-0 px-1 rounded bg-amber-400/30 text-amber-100 text-[9px] font-extrabold">
                        ✓+{turnBonusCounts.INCREASE_SUMMONING_GAUGE}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={
                      !isViewerFreeTurn ||
                      viewerPlayer.bonusesUsed >= 3 ||
                      !selectedDieFace?.drawCard ||
                      viewerPlayer.turnFlags.dieDrawUsed ||
                      viewerPlayer.turnFlags.steadfastDieUsed ||
                      viewerPlayer.turnFlags.destinyDieUsed
                    }
                    onClick={() => {
                      openBonusConfirm('ENHANCED_DRAW');
                    }}
                    title="前置条件：所选季节骰必须带有抽牌图标且尚未抽牌（点击后需确认）"
                    className={`px-1.5 py-1 rounded-lg text-[10px] font-semibold border transition-all flex items-center justify-between gap-1 cursor-pointer disabled:cursor-not-allowed shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] ${
                      turnBonusCounts.ENHANCED_DRAW > 0
                        ? 'bg-violet-500/20 border-violet-400/75 text-violet-100 disabled:opacity-70'
                        : 'bg-slate-950/65 border-amber-200/18 text-slate-200 hover:border-amber-400/70 hover:bg-slate-900/80 disabled:opacity-35'
                    } ${
                      recentBonusFlash?.bonusType === 'ENHANCED_DRAW'
                        ? 'bonus-activated-flash'
                        : ''
                    }`}
                  >
                    <span className="truncate">🃏 强化抽牌 (2选1)</span>
                    {turnBonusCounts.ENHANCED_DRAW > 0 && (
                      <span className="shrink-0 px-1 rounded bg-violet-400/30 text-violet-100 text-[9px] font-extrabold">
                        ✓
                      </span>
                    )}
                  </button>
                  {state.board.activeEnchantmentId === 'EK_08_OLAFS_KNOWLEDGE' && (
                    <button
                      type="button"
                      disabled={
                        !isViewerFreeTurn ||
                        viewerPlayer.bonusesUsed >= 3 ||
                        state.drawPile.length + state.discardPile.length === 0
                      }
                      onClick={() => openBonusConfirm('OLAF_DRAW_CARD')}
                      title="结界【奥拉夫的知识】第 5 项奖励行动：抽 1 张牌，选留或弃置"
                      className={`col-span-2 px-2 py-1 rounded-lg text-[10px] font-semibold border transition-all flex items-center justify-between gap-1 cursor-pointer disabled:cursor-not-allowed ${
                        turnBonusCounts.OLAF_DRAW_CARD > 0
                          ? 'bg-violet-500/20 border-violet-400/75 text-violet-100 disabled:opacity-70'
                          : 'bg-violet-950/50 border-violet-500/50 text-violet-100 hover:border-amber-400/70 disabled:opacity-35'
                      }`}
                    >
                      <span className="truncate">📖 奥拉夫抽牌 (抽1留/弃)</span>
                      {turnBonusCounts.OLAF_DRAW_CARD > 0 && (
                        <span className="shrink-0 px-1 rounded bg-violet-400/30 text-violet-100 text-[9px] font-extrabold">
                          ✓+{turnBonusCounts.OLAF_DRAW_CARD}
                        </span>
                      )}
                    </button>
                  )}
                </div>

                {/* 扩展 1：个人特殊能力标记槽位 */}
                {viewerTokenDef && (
                  <div className="mt-1.5 pt-1.5 border-t border-slate-800/90 flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      disabled={!isViewerFreeTurn || !viewerTokenCheck.canUse}
                      onClick={() => {
                        if (guardMinimizedAction()) return;
                        setConfirmingTokenUse(true);
                      }}
                      title={
                        isViewerFreeTurn && viewerTokenCheck.canUse
                          ? `点击发动能力标记 #${viewerTokenDef.tokenNumber}：${viewerTokenDef.summaryZh}`
                          : `${viewerTokenDef.summaryZh}（${!viewerTokenCheck.canUse ? viewerTokenCheck.reason : '当前非本人自由行动阶段'}）`
                      }
                      className={`w-full px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center justify-between gap-1.5 transition-all cursor-pointer disabled:cursor-not-allowed ${
                        viewerTokenDef.isPermanentPassive
                          ? 'bg-emerald-950/60 border-emerald-400/50 text-emerald-200'
                          : viewerPlayer.specialAbilityTokenUsed
                            ? 'bg-slate-900/70 border-slate-700 text-slate-400'
                            : isViewerFreeTurn && viewerTokenCheck.canUse
                              ? 'bg-gradient-to-r from-violet-500/25 to-amber-500/25 border-amber-400 text-amber-100 hover:brightness-115 shadow-sm shadow-amber-500/15'
                              : 'bg-slate-800/70 border-slate-700 text-slate-400 opacity-65'
                      }`}
                    >
                      <span className="truncate">
                        ✦ 标记#{viewerTokenDef.tokenNumber}：{viewerTokenDef.summaryZh}
                      </span>
                      <span className="shrink-0 px-1 rounded bg-slate-950/60 text-[9px]">
                        {viewerTokenDef.isPermanentPassive
                          ? '常时'
                          : viewerPlayer.specialAbilityTokenUsed
                            ? `已用 (${typeof viewerTokenDef.prestigeModifier === 'number' && viewerTokenDef.prestigeModifier >= 0 ? '+' : ''}${viewerTokenDef.prestigeModifier}分)`
                            : '发动'}
                      </span>
                    </button>
                  </div>
                )}

                {viewerPlayer.privatePeek && (
                  <button
                    type="button"
                    onClick={() => setShowPrivatePeekModal(true)}
                    className="mt-1.5 w-full px-2 py-1 rounded-lg text-[10px] font-bold bg-sky-500/20 border border-sky-400/50 text-sky-100 hover:bg-sky-500/30 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    查看本回合私密检视 ({viewerPlayer.privatePeek.cards.length} 张)
                  </button>
                )}
              </div>
            </div>

            {/* 中：丝绒手牌槽 + 藏书 II / III 烫金扣 */}
            <div
              data-tutorial-target="hand-area"
              className="relative col-span-5 xl:col-span-6 flex flex-col min-w-0 bg-[radial-gradient(ellipse_90%_100%_at_50%_100%,rgba(28,39,62,0.58)_0%,rgba(7,11,24,0.9)_100%)] border border-amber-200/18 rounded-2xl p-2.5 overflow-hidden shadow-[inset_0_2px_14px_rgba(0,0,0,0.65)]"
            >
              <ArcaneCornerFiligree color="rgba(251, 191, 36, 0.24)" size={12} inset={4} />
              <div className="relative flex items-center justify-between gap-2 mb-1.5 shrink-0">
                <span className="text-xs font-bold text-amber-100/95 inline-flex items-center gap-1.5">
                  <span className="text-[10px] text-amber-300/80" aria-hidden="true">✦</span>
                  <span>手牌 ({viewerPlayer.hand.length})</span>
                  <span className="text-[10px] font-normal text-slate-400 ml-1">
                    终局残留每张 -5 分 · 悬停放大详情
                  </span>
                </span>
                <div data-tutorial-target="library-buttons" className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-library-btn="2"
                    onClick={() => {
                      setPeekLibrary(2);
                      setIsPeekLibraryMinimized(false);
                    }}
                    disabled={viewerPlayer.libraryYear2.length === 0}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-gradient-to-b from-sky-950/90 to-slate-950/95 border border-sky-400/40 text-sky-100 hover:border-sky-300/80 shadow-[inset_0_1px_0_rgba(186,230,253,0.16)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors ${
                      openingSealedLibraryFlash[2] ? 'opening-library-seal-sky' : ''
                    }`}
                  >
                    <BookOpen className="w-3 h-3 text-sky-300" />
                    藏书 II ({viewerPlayer.libraryYear2.length})
                  </button>
                  <button
                    type="button"
                    data-library-btn="3"
                    onClick={() => {
                      setPeekLibrary(3);
                      setIsPeekLibraryMinimized(false);
                    }}
                    disabled={viewerPlayer.libraryYear3.length === 0}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-gradient-to-b from-amber-950/90 to-slate-950/95 border border-amber-400/45 text-amber-100 hover:border-amber-300/85 shadow-[inset_0_1px_0_rgba(253,230,138,0.18)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors ${
                      openingSealedLibraryFlash[3] ? 'opening-library-seal-amber' : ''
                    }`}
                  >
                    <BookOpen className="w-3 h-3 text-amber-300" />
                    藏书 III ({viewerPlayer.libraryYear3.length})
                  </button>
                </div>
              </div>

              <HandCardTray
                cards={viewerPlayer.hand}
                state={state}
                viewerPlayerId={viewerPlayer.id}
                isViewerFreeTurn={isViewerFreeTurn}
                handOfFortuneCount={handOfFortuneCount}
                opponentArcanoLeechTax={opponentArcanoLeechTax}
                hiddenHandCardIds={mergedHiddenHandCardIds}
                arrivedHandCardIds={mergedArrivedHandCardIds}
                hasBlockingModal={hasExpandedBlockingModal}
                onSummonCard={handleSummonHandCard}
              />
            </div>

            {/* 右：本轮骰台、施法行动清单、炼金晶化与回合封印 */}
            <div
              className={`relative col-span-3 flex flex-col justify-between rounded-2xl p-3 border transition-colors duration-300 shadow-[0_4px_18px_rgba(2,6,23,0.6),inset_0_1px_0_rgba(255,255,255,0.07)] ${
                isViewerFreeTurn
                  ? 'bg-[linear-gradient(160deg,rgba(42,29,14,0.88)_0%,rgba(14,19,35,0.95)_58%,rgba(7,10,22,0.98)_100%)] border-amber-400/60 shadow-[inset_0_0_24px_rgba(251,191,36,0.09)]'
                  : 'bg-[linear-gradient(160deg,rgba(16,23,42,0.9)_0%,rgba(8,12,24,0.96)_100%)] border-amber-200/18'
              }`}
            >
              <ArcaneCornerFiligree
                color={isViewerFreeTurn ? 'rgba(251, 191, 36, 0.45)' : 'rgba(251, 191, 36, 0.22)'}
                size={12}
                inset={4}
              />
              <div data-tutorial-target="die-actions" className="flex items-start gap-2.5">
                {(() => {
                  const viewerDestinyRoll = destinyRollByPlayerThisRound.get(viewerPlayer.id);
                  const viewerReplacedWithDestiny = Boolean(viewerPlayer.turnFlags.destinyDieUsed);
                  const viewerStackedDestiny = Boolean(
                    !viewerReplacedWithDestiny && viewerDestinyRoll,
                  );
                  const viewerDieHidden =
                    hiddenPickedDiePlayerIds.has(viewerPlayer.id) ||
                    hiddenDestinyDiePlayerIds.has(viewerPlayer.id);
                  const viewerDieArrived =
                    arrivedPickedDiePlayers.has(viewerPlayer.id) ||
                    arrivedDestinyDiePlayers.has(viewerPlayer.id);

                  if (viewerReplacedWithDestiny) {
                    const destinyFaceIdx =
                      viewerDestinyRoll?.faceIndex ??
                      (state.board.lastDestinyDieRoll?.playerId === viewerPlayer.id
                        ? state.board.lastDestinyDieRoll.faceIndex
                        : 5);
                    return (
                      <div
                        data-player-die-anchor={viewerPlayer.id}
                        data-destiny-die-anchor={viewerPlayer.id}
                        className={`relative shrink-0 rounded-2xl transition-opacity duration-150 ${
                          viewerDieHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
                        } ${
                          viewerDieArrived
                            ? 'die-pick-land'
                            : pulsingDiePlayers.has(viewerPlayer.id)
                              ? 'die-resource-emit'
                              : ''
                        }`}
                      >
                        <DestinyDieView
                          faceIndex={destinyFaceIdx}
                          size="sm"
                          badgeText="命运骰"
                          rolledByName={viewerPlayer.name}
                          forceOfDestinyBonus={isForceOfDestinyActive}
                        />
                      </div>
                    );
                  }

                  if (selectedDie) {
                    return (
                      <div
                        data-player-die-anchor={viewerPlayer.id}
                        className={`relative shrink-0 flex items-center gap-1 rounded-2xl transition-opacity duration-150 ${
                          viewerDieHidden
                            ? 'opacity-0 pointer-events-none'
                            : viewerPlayer.turnFlags.steadfastDieUsed
                              ? 'opacity-45 grayscale'
                              : 'opacity-100'
                        } ${
                          viewerDieArrived
                            ? 'die-pick-land'
                            : pulsingDiePlayers.has(viewerPlayer.id)
                              ? 'die-resource-emit'
                              : ''
                        }`}
                        title={
                          viewerPlayer.turnFlags.steadfastDieUsed
                            ? '本回合已启用坚定之骰，季节骰全部行动已跳过'
                            : undefined
                        }
                      >
                        <SeasonDieView die={selectedDie} size="sm" />
                        {viewerStackedDestiny && viewerDestinyRoll && (
                          <div data-destiny-die-anchor={viewerPlayer.id} className="inline-flex">
                            <DestinyDieView
                              faceIndex={viewerDestinyRoll.faceIndex}
                              size="sm"
                              badgeText="命运+"
                              rolledByName={viewerPlayer.name}
                              forceOfDestinyBonus={isForceOfDestinyActive}
                            />
                          </div>
                        )}
                        {viewerPlayer.turnFlags.steadfastDieUsed && (
                          <span className="absolute inset-x-0 bottom-0.5 mx-auto w-fit px-1 py-0.2 rounded bg-slate-950/90 border border-amber-400/50 text-[9px] font-extrabold text-amber-200">
                            已跳过
                          </span>
                        )}
                      </div>
                    );
                  }

                  return (
                    <div
                      data-player-die-anchor={viewerPlayer.id}
                      className="w-16 h-16 rounded-2xl border border-dashed border-amber-200/25 bg-slate-950/65 shadow-[inset_0_2px_8px_rgba(0,0,0,0.75)] flex flex-col items-center justify-center gap-0.5 text-[10px] text-slate-400 text-center p-1 shrink-0"
                    >
                      <span className="text-amber-300/45 text-xs" aria-hidden="true">✦</span>
                      <span>未选骰</span>
                    </div>
                  );
                })()}

                <div className="flex-1 flex flex-col gap-1.5 min-w-0">
                  {viewerPlayer.turnFlags.destinyDieUsed && (
                    <div className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-400/50 text-[10px] font-bold text-amber-200 truncate">
                      ✦ 已改掷命运骰
                      {lastDestinyFace &&
                      state.board.lastDestinyDieRoll?.playerId === viewerPlayer.id
                        ? `：${formatDestinyFace(lastDestinyFace).labelZh}`
                        : '（季节骰已跳过）'}
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={
                      !isViewerFreeTurn ||
                      !selectedDieFace?.summonGauge ||
                      viewerPlayer.turnFlags.dieStarUsed ||
                      viewerPlayer.turnFlags.steadfastDieUsed ||
                      viewerPlayer.turnFlags.destinyDieUsed
                    }
                    onClick={() => {
                      if (guardMinimizedAction()) return;
                      sendCommand({ playerId: viewerPlayer.id, type: 'USE_DIE_STAR' });
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-bold border text-left transition-all cursor-pointer disabled:cursor-not-allowed ${
                      isViewerFreeTurn &&
                      selectedDieFace?.summonGauge &&
                      !viewerPlayer.turnFlags.dieStarUsed &&
                      !viewerPlayer.turnFlags.steadfastDieUsed &&
                      !viewerPlayer.turnFlags.destinyDieUsed
                        ? 'bg-yellow-500/20 border-yellow-400 text-yellow-200 hover:bg-yellow-500/30'
                        : 'bg-slate-800/70 border-slate-700 text-slate-500 opacity-50'
                    }`}
                  >
                    ★ 召唤等级 +1 {viewerPlayer.turnFlags.dieStarUsed ? '✓' : ''}
                  </button>

                  <button
                    type="button"
                    disabled={
                      !isViewerFreeTurn ||
                      !selectedDieFace?.drawCard ||
                      viewerPlayer.turnFlags.dieDrawUsed ||
                      viewerPlayer.turnFlags.steadfastDieUsed ||
                      viewerPlayer.turnFlags.destinyDieUsed
                    }
                    onClick={() => {
                      if (guardMinimizedAction()) return;
                      sendCommand({ playerId: viewerPlayer.id, type: 'USE_DIE_DRAW' });
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-bold border text-left transition-all cursor-pointer disabled:cursor-not-allowed ${
                      isViewerFreeTurn &&
                      selectedDieFace?.drawCard &&
                      !viewerPlayer.turnFlags.dieDrawUsed &&
                      !viewerPlayer.turnFlags.steadfastDieUsed &&
                      !viewerPlayer.turnFlags.destinyDieUsed
                        ? 'bg-violet-500/20 border-violet-400 text-violet-200 hover:bg-violet-500/30'
                        : 'bg-slate-800/70 border-slate-700 text-slate-500 opacity-50'
                    }`}
                  >
                    🃏 骰面抽 1 张牌 {viewerPlayer.turnFlags.dieDrawUsed ? '✓' : ''}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  data-tutorial-target="transmute-btn"
                  disabled={
                    !isViewerFreeTurn ||
                    !canTransmuteNow ||
                    spendableEnergyTotal === 0
                  }
                  onClick={() => {
                    if (showTransmute && isTransmuteMinimized) {
                      setIsTransmuteMinimized(false);
                      return;
                    }
                    if (guardMinimizedAction()) return;
                    setShowTransmute(true);
                    setIsTransmuteMinimized(false);
                  }}
                  className={`w-full py-2 px-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:cursor-not-allowed ${
                    isViewerFreeTurn &&
                    canTransmuteNow &&
                    spendableEnergyTotal > 0
                      ? isEnhancedTransmuteActive
                        ? 'bg-gradient-to-r from-fuchsia-500/35 via-pink-500/30 to-amber-500/30 border-fuchsia-300 text-white hover:brightness-115 bonus-transmute-glow'
                        : 'bg-fuchsia-500/25 border-fuchsia-400 text-fuchsia-100 hover:bg-fuchsia-500/35'
                      : isEnhancedTransmuteActive
                        ? 'bg-fuchsia-950/60 border-fuchsia-400/60 text-fuchsia-200 opacity-85'
                        : 'bg-slate-800 border-slate-700 text-slate-500 opacity-50'
                  } ${
                    recentBonusFlash?.bonusType === 'ENHANCED_TRANSMUTATION'
                      ? 'bonus-activated-flash'
                      : ''
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  {isEnhancedTransmuteActive ? (
                    <>
                      <span>
                        {spendableEnergyTotal > 0 ? '◯ 晶化能量' : '◯ 强化晶化生效中（暂无能量）'}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-full bg-fuchsia-400/35 border border-fuchsia-200/70 text-white text-[10px] font-extrabold leading-none">
                        +{enhancedTransmuteStacks}/枚
                      </span>
                    </>
                  ) : (
                    <span>◯ 晶化能量（本回合持续有效）</span>
                  )}
                </button>

                <button
                  type="button"
                  data-tutorial-target="end-turn-btn"
                  disabled={!isViewerFreeTurn}
                  onClick={handleRequestEndTurn}
                  className="w-full py-2.5 rounded-xl font-extrabold text-sm bg-gradient-to-b from-amber-400 via-amber-500 to-orange-600 border border-amber-200/65 text-slate-950 hover:brightness-110 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed shadow-[0_4px_14px_rgba(245,158,11,0.3),inset_0_1px_0_rgba(255,255,255,0.45)] transition-all"
                >
                  ✦ 结束本回合
                </button>
              </div>
            </div>
          </section>
        </div>
        </div>
      )}

      {/* ==================== 浮层与模态路由 (z-20 ~ z-50) ==================== */}
      <CardHoverInspector />
      <CoachHighlightRing targetId={coachHighlightTarget} depKey={state.version} />
      <TutorialSpotlightOverlay
        state={state}
        hideForSealBeat={effectiveTimeDieSealBeat}
        hasBlockingModal={hasAnyModalOpen}
      />

      {/* 顶部错误/奖励激活/命运之骰反馈浮层 */}
      {(toastMessage || bonusBanner || destinyRollBanner) && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[80] flex flex-col items-center gap-2 max-w-[92vw]">
          {destinyRollBanner && (
            <div
              key={destinyRollBanner.id}
              role="status"
              className="bonus-banner-enter flex items-center gap-2.5 px-4 py-2.5 rounded-2xl border backdrop-blur-md shadow-2xl bg-amber-950/95 border-amber-400/80 text-amber-100 shadow-amber-500/20"
            >
              <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-extrabold">{destinyRollBanner.headline}</div>
                <div className="text-[11px] opacity-90">{destinyRollBanner.detail}</div>
              </div>
              <button
                type="button"
                onClick={() => setDestinyRollBanner(null)}
                aria-label="关闭命运之骰提示"
                className="p-1 rounded-lg hover:bg-white/10 opacity-75 hover:opacity-100 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {bonusBanner && (
            <div
              key={bonusBanner.id}
              role="status"
              className={`bonus-banner-enter flex items-center gap-2.5 px-4 py-2.5 rounded-2xl border backdrop-blur-md shadow-2xl ${
                bonusBanner.accent === 'fuchsia'
                  ? 'bg-fuchsia-950/95 border-fuchsia-400/80 text-fuchsia-100 shadow-fuchsia-500/20'
                  : bonusBanner.accent === 'emerald'
                    ? 'bg-emerald-950/95 border-emerald-400/80 text-emerald-100 shadow-emerald-500/20'
                    : bonusBanner.accent === 'violet'
                      ? 'bg-violet-950/95 border-violet-400/80 text-violet-100 shadow-violet-500/20'
                      : 'bg-amber-950/95 border-amber-400/80 text-amber-100 shadow-amber-500/20'
              }`}
            >
              <CheckCircle2 className="w-4.5 h-4.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-extrabold leading-tight">{bonusBanner.title}</div>
                <div className="text-[11px] opacity-85 leading-snug mt-0.5">
                  {bonusBanner.detail}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBonusBanner(null)}
                aria-label="关闭提示"
                className="p-1 rounded-lg hover:bg-white/10 opacity-75 hover:opacity-100 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {toastMessage && (
            <div
              role="status"
              className={`px-4 py-2 rounded-xl border text-xs font-semibold shadow-2xl ${
                toastTone === 'success'
                  ? 'bg-emerald-950/95 border-emerald-400/60 text-emerald-100'
                  : toastTone === 'info'
                    ? 'bg-slate-900/95 border-sky-400/50 text-sky-100'
                    : 'bg-rose-950/95 border-rose-400/60 text-rose-100'
              }`}
            >
              {toastMessage}
            </div>
          )}
        </div>
      )}

      {/* 藏书 II / III 私密检视弹窗 */}
      {peekLibrary !== null && (
        <PeekableModal
          minimized={isPeekLibraryMinimized}
          onMinimizedChange={setIsPeekLibraryMinimized}
          dockTitle={`藏书 ${peekLibrary === 2 ? 'II（第 2 年）' : 'III（第 3 年）'}`}
          dockBadge="观察战局中"
          dockSubtitle="点击展开查看藏书"
          accent={peekLibrary === 2 ? 'sky' : 'amber'}
          dockStackIndex={peekLibraryDockIndex}
          onClose={() => {
            setPeekLibrary(null);
            setIsPeekLibraryMinimized(false);
          }}
          enableShortcut={
            shortcutAllowedBase &&
            state.phase !== 'GAME_OVER' &&
            !visibleInterrupt &&
            !showTransmute &&
            !showExchange &&
            pendingBonusConfirm === null &&
            elementalAmuletCard === null &&
            summonDiscountCard === null &&
            endTurnWarnings === null
          }
          backdropClassName="z-30 bg-slate-950/75 backdrop-blur-sm"
          panelClassName="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 space-y-4 shadow-2xl"
        >
          {({ peekButton, dragHeaderProps }) => (
            <>
              <div
                onPointerDown={dragHeaderProps.onPointerDown}
                title={dragHeaderProps.title}
                className={`flex items-center justify-between gap-2 border-b border-slate-700 pb-3 ${dragHeaderProps.className}`}
              >
                <h3 className="font-bold text-white">
                  {viewerPlayer.name} 的藏书 {peekLibrary === 2 ? 'II（第 2 年解锁）' : 'III（第 3 年解锁）'}
                </h3>
                <div className="flex items-center gap-1.5 shrink-0">
                  {peekButton}
                  <button
                    type="button"
                    onClick={() => {
                      setPeekLibrary(null);
                      setIsPeekLibraryMinimized(false);
                    }}
                    className="text-slate-400 hover:text-white px-2 py-1 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap justify-center gap-3">
                {(peekLibrary === 2 ? viewerPlayer.libraryYear2 : viewerPlayer.libraryYear3).map(
                  (card) => (
                    <PowerCard
                      key={card.instanceId}
                      cardId={card.cardId}
                      instance={card}
                      playerCount={state.config.playerCount}
                      useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                    />
                  ),
                )}
              </div>
            </>
          )}
        </PeekableModal>
      )}

      {/* 晶化计算器弹窗 */}
      {showTransmute && (
        <TransmuteModal
          state={state}
          player={viewerPlayer}
          minimized={isTransmuteMinimized}
          onMinimizedChange={(next) => {
            setIsTransmuteMinimized(next);
            if (!next) setPeekLibrary(null);
          }}
          enableShortcut={shortcutAllowedBase && !visibleInterrupt && peekLibrary === null}
          onClose={() => {
            setShowTransmute(false);
            setIsTransmuteMinimized(false);
          }}
          onConfirm={(items) => {
            captureTransmuteSourceRects(items);
            sendCommand({
              playerId: viewerPlayer.id,
              type: 'TRANSMUTE_ENERGY',
              items,
            });
            setShowTransmute(false);
            setIsTransmuteMinimized(false);
          }}
        />
      )}

      {/* #31 元素护符动态自选费用弹窗 */}
      {elementalAmuletCard && (
        <ElementalAmuletModal
          state={state}
          player={viewerPlayer}
          card={elementalAmuletCard}
          minimized={isElementalAmuletMinimized}
          onMinimizedChange={(next) => {
            setIsElementalAmuletMinimized(next);
            if (!next) setPeekLibrary(null);
          }}
          enableShortcut={shortcutAllowedBase && !visibleInterrupt && peekLibrary === null}
          onClose={() => {
            setElementalAmuletCard(null);
            setIsElementalAmuletMinimized(false);
          }}
          onConfirm={(_chosenElements, payment) => {
            sendCommand({
              playerId: viewerPlayer.id,
              type: 'SUMMON_CARD',
              cardInstanceId: elementalAmuletCard.instanceId,
              ...(summonModalFromZone !== 'HAND' ? { fromZone: summonModalFromZone } : {}),
              payment,
            });
            setElementalAmuletCard(null);
            setIsElementalAmuletMinimized(false);
            setSummonModalFromZone('HAND');
          }}
        />
      )}

      {/* #20 财富之手多方案自选减费弹窗（仅存在 >= 2 种合法减费组合时弹出） */}
      {summonDiscountCard && (
        <SummonDiscountModal
          state={state}
          player={viewerPlayer}
          card={summonDiscountCard}
          minimized={isSummonDiscountMinimized}
          onMinimizedChange={(next) => {
            setIsSummonDiscountMinimized(next);
            if (!next) setPeekLibrary(null);
          }}
          enableShortcut={shortcutAllowedBase && !visibleInterrupt && peekLibrary === null}
          onClose={() => {
            setSummonDiscountCard(null);
            setIsSummonDiscountMinimized(false);
          }}
          onConfirm={(payment) => {
            if (summonModalFromZone === 'HAND') {
              captureSummonCardRect(summonDiscountCard.instanceId);
            }
            sendCommand({
              playerId: viewerPlayer.id,
              type: 'SUMMON_CARD',
              cardInstanceId: summonDiscountCard.instanceId,
              ...(summonModalFromZone !== 'HAND' ? { fromZone: summonModalFromZone } : {}),
              payment,
            });
            setSummonDiscountCard(null);
            setIsSummonDiscountMinimized(false);
            setSummonModalFromZone('HAND');
          }}
        />
      )}

      {/* POD_07 沃土坟场：翻看弃牌堆并限 1 次直接召唤 */}
      {showFertileGraveModal && (
        <PeekableModal
          minimized={isFertileGraveMinimized}
          onMinimizedChange={setIsFertileGraveMinimized}
          dockTitle="沃土坟场（弃牌堆召唤）"
          dockBadge="观察战局中"
          dockSubtitle={`弃牌堆共 ${state.discardPile.length} 张牌`}
          accent="amber"
          onClose={() => {
            setShowFertileGraveModal(false);
            setIsFertileGraveMinimized(false);
          }}
          enableShortcut={shortcutAllowedBase && !visibleInterrupt && peekLibrary === null}
          backdropClassName="z-40 bg-slate-950/75 backdrop-blur-sm"
          panelClassName="w-full max-w-4xl max-h-[85vh] flex flex-col rounded-2xl border border-amber-400/50 bg-slate-900 shadow-2xl p-5 space-y-4"
        >
          {({ peekButton, dragHeaderProps }) => {
            const discardCards = state.discardPile.filter((c) => c.cardId > 0);
            return (
              <>
                <div
                  onPointerDown={dragHeaderProps.onPointerDown}
                  title={dragHeaderProps.title}
                  className={`flex items-center justify-between gap-2 border-b border-slate-700 pb-3 ${dragHeaderProps.className}`}
                >
                  <div>
                    <h3 className="text-base font-extrabold text-amber-200">
                      全局结界 · 沃土坟场（从弃牌堆直接召唤）
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      每位玩家每局游戏限 1 次：支付正常召唤费用，从弃牌堆直接召唤 1 张力量卡牌（仅本人行动阶段可点击召唤）。
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {peekButton}
                    <button
                      type="button"
                      onClick={() => {
                        setShowFertileGraveModal(false);
                        setIsFertileGraveMinimized(false);
                      }}
                      className="text-slate-400 hover:text-white text-sm px-2 py-1 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto flex flex-wrap gap-3 py-1">
                  {discardCards.length === 0 ? (
                    <div className="w-full text-center text-sm text-slate-500 py-8">
                      当前弃牌堆暂无可召唤卡牌
                    </div>
                  ) : (
                    discardCards.map((card) => {
                      const check = getCardSummonability(
                        state,
                        viewerPlayer.id,
                        card.instanceId,
                        undefined,
                        'DISCARD',
                      );
                      const canSummonNow = isViewerFreeTurn && check.canSummon;
                      return (
                        <PowerCard
                          key={card.instanceId}
                          cardId={card.cardId}
                          instance={card}
                          playerCount={state.config.playerCount}
                          useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                          energyDiscount={handOfFortuneCount}
                          actionable={canSummonNow}
                          disabledReason={check.canSummon ? undefined : check.reason}
                          onClick={
                            canSummonNow
                              ? () => handleSummonFromZone(card, 'DISCARD')
                              : undefined
                          }
                        />
                      );
                    })
                  )}
                </div>
              </>
            );
          }}
        </PeekableModal>
      )}

      {/* 奖励行动确认弹窗（强化晶化 / 召唤等级 +1 / 强化抽牌） */}
      {pendingBonusConfirm && (
        <BonusActionConfirmModal
          state={state}
          player={viewerPlayer}
          bonusType={pendingBonusConfirm}
          spendableEnergyTotal={spendableEnergyTotal}
          minimized={isBonusConfirmMinimized}
          onMinimizedChange={(next) => {
            setIsBonusConfirmMinimized(next);
            if (!next) setPeekLibrary(null);
          }}
          enableShortcut={shortcutAllowedBase && !visibleInterrupt && peekLibrary === null}
          onClose={() => {
            setPendingBonusConfirm(null);
            setIsBonusConfirmMinimized(false);
          }}
          onConfirm={() => {
            const confirmedType = pendingBonusConfirm;
            setPendingBonusConfirm(null);
            setIsBonusConfirmMinimized(false);
            sendCommand({
              playerId: viewerPlayer.id,
              type: 'USE_BONUS_ACTION',
              bonusType: confirmedType,
            });
          }}
        />
      )}

      {/* 元素转换奖励弹窗 */}
      {showExchange && (
        <ExchangeEnergyModal
          state={state}
          player={viewerPlayer}
          minimized={isExchangeMinimized}
          onMinimizedChange={(next) => {
            setIsExchangeMinimized(next);
            if (!next) setPeekLibrary(null);
          }}
          enableShortcut={shortcutAllowedBase && !visibleInterrupt && peekLibrary === null}
          onClose={() => {
            setShowExchange(false);
            setIsExchangeMinimized(false);
          }}
          onConfirm={(exchangeOut, exchangeIn) => {
            captureExchangeSourceRects(exchangeOut);
            sendCommand({
              playerId: viewerPlayer.id,
              type: 'USE_BONUS_ACTION',
              bonusType: 'EXCHANGE_ENERGY',
              exchangeOut,
              exchangeIn,
            });
            setShowExchange(false);
            setIsExchangeMinimized(false);
          }}
        />
      )}

      {/* 四元素 3D 标记物盘玩/鉴赏弹窗（按需懒加载，关闭即零开销） */}
      {inspectingTokenElement && (
        <Suspense fallback={null}>
          <ElementTokenInspectModal
            initialElement={inspectingTokenElement}
            liveContext={tokenLiveContext}
            onClose={() => setInspectingTokenElement(null)}
          />
        </Suspense>
      )}

      {/* 回合结束防呆检查弹窗 */}
      {endTurnWarnings && (
        <PeekableModal
          minimized={isEndTurnWarningsMinimized}
          onMinimizedChange={(next) => {
            setIsEndTurnWarningsMinimized(next);
            if (!next) setPeekLibrary(null);
          }}
          dockTitle="回合结束确认"
          dockBadge="观察战局中"
          dockSubtitle={`有 ${endTurnWarnings.length} 项未用效果 · 点击展开`}
          accent="amber"
          onClose={() => {
            setEndTurnWarnings(null);
            setIsEndTurnWarningsMinimized(false);
          }}
          enableShortcut={shortcutAllowedBase && !visibleInterrupt && peekLibrary === null}
          backdropClassName="z-40 bg-slate-950/75 backdrop-blur-sm"
          panelClassName="w-full max-w-md rounded-2xl border border-amber-400/50 bg-slate-900 p-6 space-y-4 shadow-2xl"
        >
          {({ peekButton, dragHeaderProps }) => (
            <>
              <div
                onPointerDown={dragHeaderProps.onPointerDown}
                title={dragHeaderProps.title}
                className={`flex items-center justify-between gap-2 ${dragHeaderProps.className}`}
              >
                <div className="flex items-center gap-2 text-amber-300 font-bold">
                  <AlertTriangle className="w-5 h-5" />
                  回合结束防呆提醒
                </div>
                {peekButton}
              </div>
              <ul className="space-y-1.5 text-sm text-slate-200 list-disc pl-5">
                {endTurnWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEndTurnWarnings(null);
                    setIsEndTurnWarningsMinimized(false);
                  }}
                  className="px-4 py-2 rounded-xl text-sm font-semibold bg-slate-700 hover:bg-slate-600 cursor-pointer"
                >
                  返回继续操作
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEndTurnWarnings(null);
                    setIsEndTurnWarningsMinimized(false);
                    sendCommand({ playerId: viewerPlayer.id, type: 'END_TURN' });
                  }}
                  className="px-4 py-2 rounded-xl text-sm font-bold bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  确认结束回合
                </button>
              </div>
            </>
          )}
        </PeekableModal>
      )}

      {/* 对局日志抽屉 */}
      {showLog && <GameLogDrawer state={state} logs={logs} onClose={() => setShowLog(false)} />}

      {/* 联机房间聊天抽屉 */}
      {isOnlineMatch && (
        <OnlineChatDrawer
          open={showChat}
          onClose={() => setShowChat(false)}
          messages={online.chatMessages}
          onSend={sendOnlineChat}
          roomCode={online.room?.roomCode}
        />
      )}

      {/* 强制中断响应模态层 (仅当栈顶是本人真人玩家且未处于隐私遮罩/封存仪式时弹出) */}
      {visibleInterrupt && (
        <InterruptModalRouter
          state={state}
          task={visibleInterrupt}
          minimized={isInterruptMinimized}
          onMinimizedChange={(next) => {
            setIsInterruptMinimized(next);
            if (!next) setPeekLibrary(null);
          }}
          enableShortcut={shortcutAllowedBase && peekLibrary === null}
          hiddenRevealCardIds={hiddenRevealCardIds}
          arrivedRevealCardIds={arrivedRevealCardIds}
          onBeforeResolveReveal={() => {
            captureRevealCardRects();
            captureRevealCardRectsForVfx();
          }}
        />
      )}

      {/* 扩展开局全局结界抽取 / 3D 翻牌启封仪式浮层 */}
      <EnchantmentDrawVfxLayer
        payload={enchantmentDrawPayload}
        soundEnabled={diceSoundEnabled}
        onComplete={handleCompleteEnchantmentReveal}
      />

      {/* 扩展开局秘密暗抽 3 枚个人特殊能力标记 3D 翻牌仪式浮层 */}
      <SpecialAbilityDrawVfxLayer
        payload={specialAbilityDrawPayload}
        soundEnabled={diceSoundEnabled}
        onComplete={handleCompleteTokenDrawReveal}
      />

      {/* 卡牌从侧边卡兜抽出 / 翻面 / 飞入手牌与弃牌袋的全局动画浮层 */}
      {!isPreludePhase && (
        <>
          <TournamentOpeningVfxLayer
            opening={activeTournamentOpening}
            playerCount={state.config.playerCount}
            useBgaBalanceErrata={state.config.useBgaBalanceErrata}
            soundEnabled={diceSoundEnabled}
            onCurtainOpen={handleOpeningCurtainOpen}
            onHandCardLand={handleOpeningHandCardLand}
            onLibrarySealed={handleOpeningLibrarySealed}
            onComplete={handleOpeningComplete}
          />
          <SeasonTransitionVfxLayer
            transition={activeSeasonTransition}
            soundEnabled={diceSoundEnabled}
            onComplete={handleSeasonTransitionComplete}
          />
          <CardDrawFlightLayer
            flights={cardDrawFlights}
            season={state.board.season}
            playerCount={state.config.playerCount}
            useBgaBalanceErrata={state.config.useBgaBalanceErrata}
            soundEnabled={diceSoundEnabled}
            pouchCardAnchorRef={pouchCardAnchorRef}
            pouchLipAnchorRef={pouchLipAnchorRef}
            discardAnchorRef={discardAnchorRef}
            onFlightComplete={handleFlightComplete}
          />
          <TransmuteVfxLayer
            effects={transmuteEffects}
            crystalPulses={pulsingCrystalPlayers}
            soundEnabled={diceSoundEnabled}
            onCrystalImpact={handleCrystalImpact}
            onComplete={handleTransmuteComplete}
          />
          <ResourceEffectVfxLayer
            conversions={energyConversionEffects}
            removals={energyRemovalEffects}
            crystalFlows={crystalFlowEffects}
            soundEnabled={diceSoundEnabled}
            onConversionSlotLand={handleConversionSlotLand}
            onConversionComplete={handleConversionComplete}
            onReserveLossPulse={handleReserveLossPulse}
            onRemovalComplete={handleRemovalComplete}
            onCrystalImpact={handleCrystalImpact}
            onCrystalFlowComplete={handleCrystalFlowComplete}
          />
          <DiePickFlightLayer
            flights={diePickFlights}
            soundEnabled={diceSoundEnabled}
            onFlightLand={handleDiePickLand}
            onFlightComplete={handleDiePickComplete}
          />
          <DestinyDieReplaceVfxLayer
            items={destinyReplaceVfxItems}
            soundEnabled={diceSoundEnabled}
            onLand={handleDestinyVfxLand}
            onComplete={handleDestinyVfxComplete}
          />
          <DiceResourceVfxLayer
            effects={diceResourceEffects}
            reservePulses={pulsingReservePlayers}
            gaugePulses={pulsingGaugePlayers}
            destinyPointPulses={pulsingDestinyPlayers}
            soundEnabled={diceSoundEnabled}
            onEnergySlotLand={handleDiceEnergySlotLand}
            onCrystalImpact={handleCrystalImpact}
            onGaugeImpact={handleDiceGaugeImpact}
            onDestinyPointImpact={handleDiceDestinyPointImpact}
            onComplete={handleDiceResourceComplete}
          />
          <CardSummonFlightLayer
            flights={summonFlights}
            playerCount={state.config.playerCount}
            useBgaBalanceErrata={state.config.useBgaBalanceErrata}
            soundEnabled={diceSoundEnabled}
            onFlightComplete={handleSummonFlightComplete}
          />
        </>
      )}

      {/* 扩展 2：顶栏点击打开的 3D 命运之骰全景检视窗 */}
      {inspectDestinyDieOpen && (
        <DestinyDieInspectModal
          faceIndex={state.board.lastDestinyDieRoll?.faceIndex ?? 5}
          rolledByName={
            state.board.lastDestinyDieRoll
              ? state.players.find((p) => p.id === state.board.lastDestinyDieRoll?.playerId)?.name
              : undefined
          }
          forceOfDestinyBonus={isForceOfDestinyActive}
          onClose={() => setInspectDestinyDieOpen(false)}
        />
      )}

      {/* 热座传机防偷看隐私遮罩 */}
      {privacyShieldForPlayerId && state.phase !== 'GAME_OVER' && (
        <div className="fixed inset-0 z-50 bg-slate-950 flex flex-col items-center justify-center p-6 text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-300">
            <Shield className="w-9 h-9" />
          </div>
          <div className="space-y-1.5">
            <div className="text-xs uppercase tracking-widest text-slate-400">
              热座传机隐私保护
            </div>
            <h2 className="text-2xl font-extrabold text-white">
              请将设备移交给{' '}
              <span className="text-amber-300">
                {state.players.find((p) => p.id === privacyShieldForPlayerId)?.name}
              </span>
            </h2>
            <p className="text-sm text-slate-400">
              {topInterrupt
                ? '有一项待响应卡牌中断需要你决策'
                : state.phase === 'PRELUDE_DRAFT'
                  ? `序章轮抽第 ${state.prelude?.draftRound ?? 1} 轮：请私密挑选 1 张力量卡牌`
                  : state.phase === 'PRELUDE_SPLIT'
                    ? '序章藏书分堆：请私密将牌分为第 1/2/3 年藏书'
                    : state.phase === 'PRELUDE_TOKEN_PICK'
                      ? '序章能力标记：请私密从 3 枚特殊能力标记中挑选 1 枚'
                      : state.phase === 'PRELUDE_TWIST_OF_FATE'
                        ? '序章《命运捉弄》：请从 2 张额外力量牌中挑选 1 张进入藏书'
                        : '轮到你的操作阶段'}
            </p>
          </div>
          <button
            type="button"
            onClick={confirmPrivacyShield}
            className="px-7 py-3 rounded-2xl font-extrabold text-sm bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer shadow-lg shadow-amber-500/20"
          >
            我已就位，显示桌面
          </button>
        </div>
      )}

      {/* 扩展 1：发动个人特殊能力标记二次确认弹窗 */}
      {confirmingTokenUse && viewerTokenDef && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setConfirmingTokenUse(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-amber-400/45 bg-slate-900 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-amber-200">
                发动能力标记 #{viewerTokenDef.tokenNumber}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmingTokenUse(false)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-white leading-relaxed">{viewerTokenDef.summaryZh}</p>
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 text-xs text-amber-200">
              本局仅可使用 <strong>1 次</strong>；发动后标记翻面，终局声望修正为：
              <strong>
                {typeof viewerTokenDef.prestigeModifier === 'number'
                  ? `${viewerTokenDef.prestigeModifier >= 0 ? '+' : ''}${viewerTokenDef.prestigeModifier} 声望`
                  : '常时生效'}
              </strong>
            </div>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmingTokenUse(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmingTokenUse(false);
                  sendCommand({
                    playerId: viewerPlayer.id,
                    type: 'USE_SPECIAL_ABILITY_TOKEN',
                  });
                }}
                className="px-5 py-2 rounded-xl text-xs font-extrabold bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 hover:brightness-110 cursor-pointer"
              >
                确认发动
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 扩展 1：私密检视弹窗（#57 艾奥里斯雕像 / SAT_11 偷看对手手牌） */}
      {showPrivatePeekModal && viewerPlayer.privatePeek && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowPrivatePeekModal(false)}
        >
          <div
            className="w-full max-w-3xl max-h-[85vh] overflow-y-auto rounded-2xl border border-sky-400/45 bg-slate-900 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-sky-200 flex items-center gap-2">
                <Eye className="w-4 h-4" />
                {viewerPlayer.privatePeek.title}
              </h3>
              <button
                type="button"
                onClick={() => setShowPrivatePeekModal(false)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {viewerPlayer.privatePeek.cards.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-6">当前无可检视的卡牌。</p>
            ) : (
              <div className="flex flex-wrap justify-center gap-3">
                {viewerPlayer.privatePeek.cards.map((entry) => {
                  const ownerName = entry.ownerId
                    ? state.players.find((p) => p.id === entry.ownerId)?.name
                    : undefined;
                  return (
                    <div key={entry.cardInstanceId} className="flex flex-col items-center gap-1">
                      {ownerName && (
                        <span className="text-[11px] font-bold text-amber-200">{ownerName}</span>
                      )}
                      <PowerCard
                        cardId={entry.cardId}
                        playerCount={state.config.playerCount}
                        useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                      />
                    </div>
                  );
                })}
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowPrivatePeekModal(false)}
                className="px-5 py-2 rounded-xl text-xs font-extrabold bg-sky-500 text-slate-950 hover:bg-sky-400 cursor-pointer"
              >
                收起（本回合可随时重看）
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 联机悔棋发起前：影响范围二次确认弹窗 */}
      {isOnlineMatch && showOnlineUndoConfirm && canUndo && !onlinePendingUndo && (
        <OnlineUndoConfirmModal
          previewAction={onlineUndoPreview}
          remainingUndos={onlineMyRemainingUndos ?? onlineUndoMax}
          maxUndos={onlineUndoMax}
          otherHumanNames={otherOnlineHumanNames}
          onCancel={() => setShowOnlineUndoConfirm(false)}
          onConfirm={() => {
            setShowOnlineUndoConfirm(false);
            undo();
          }}
        />
      )}

      {/* 联机协商悔棋确认弹窗 */}
      {onlinePendingUndo && (
        <OnlineUndoModal
          pending={onlinePendingUndo}
          myPlayerId={online.playerId}
          seats={online.room?.seats ?? []}
          onRespond={respondOnlineUndo}
        />
      )}

      {/* 终局算分结算大屏 */}
      {state.phase === 'GAME_OVER' && (
        <GameOverScreen
          state={state}
          viewerPlayerId={viewerPlayer.id}
          minimized={isGameOverMinimized}
          onMinimizedChange={(next) => {
            setIsGameOverMinimized(next);
            if (!next) setPeekLibrary(null);
          }}
          enableShortcut={!showRulebook && peekLibrary === null}
        />
      )}
    </div>
  );
}
