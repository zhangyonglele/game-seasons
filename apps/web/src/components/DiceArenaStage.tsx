import {
  SEASON_DICE_POOL,
  SEASONS_ORDER,
  type Season,
  type SeasonDie,
} from '@seasons/game-data';
import type { GameState } from '@seasons/engine';
import {
  ArrowDown,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  Dices,
  Eye,
  FastForward,
  PanelRightClose,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SEASON_LABELS } from '../data/cardTexts';
import { useGameStore } from '../store/gameStore';
import {
  playDicePickClaim,
  playDicePoolDraw,
  playDiceShakeRattle,
  playDiceTrayCast,
  playDiceYourTurnChime,
  playTimeDieSeal,
} from '../utils/diceSound';
import { computeDiceTurnPromptState } from '../utils/diceTurnPrompt';
import { computeTimeDieAdvancePreview } from '../utils/timeTrackPreview';
import { formatDieFaceCompact } from './dice3d/faceSummary';
import { PipsView } from './ElementIcon';
import { SeasonDieView } from './SeasonDieView';
import { TimeDieAdvancePreview } from './TimeDieAdvancePreview';

export interface DiceArenaStageProps {
  state: GameState;
  viewerPlayerId: string;
  isBotTurn: boolean;
  /** 联机观战态（无操作权，不应弹出「轮到你」提示或允许点击选骰） */
  isSpectator?: boolean;
  /** 开局四季骰池抽取仪式阶段（Round 1 首次进入） */
  showPoolDrawRitual: boolean;
  /** 所有玩家选完骰后，保留掷骰池展示「时间骰锁定 + 推进预览」观察阶段再进入个人回合 */
  isTimeDieSealBeat: boolean;
  /** 外部覆盖层（如热座隐私遮罩）处于开启状态时，暂停时间骰观察倒计时 */
  sealTimerPausedExternally?: boolean;
  /** 是否允许将骰池收起至侧边以观察己方战场 */
  canMinimize?: boolean;
  /** 当前是否处于侧边收起状态（保持挂载但隐藏锚点与局部交互） */
  isMinimized?: boolean;
  onMinimize?: () => void;
  /** 内部子弹窗（本局骰池弹窗 / 3D 骰子检视弹窗）开关状态变化，供外层协调快捷键 */
  onSubModalOpenChange?: (open: boolean) => void;
  onCompletePoolDraw: () => void;
  onRollSeasonDice: () => void;
  onPickDie: (dieId: string) => void;
  onSkipSealBeat: () => void;
}

const FELT_THEMES: Record<
  Season,
  {
    feltBg: string;
    ringStroke: string;
    plaqueAccent: string;
    glowSpot: string;
    pouchBorder: string;
    pouchBg: string;
  }
> = {
  winter: {
    feltBg:
      'radial-gradient(ellipse at 50% 42%, rgba(23, 56, 98, 0.96) 0%, rgba(11, 28, 54, 0.98) 62%, rgba(6, 15, 32, 1) 100%)',
    ringStroke: 'rgba(125, 211, 252, 0.2)',
    plaqueAccent: 'text-sky-200 border-sky-400/40 bg-sky-950/80',
    glowSpot: 'rgba(56, 189, 248, 0.18)',
    pouchBorder: 'border-sky-400/45',
    pouchBg: 'from-sky-950/75 to-slate-950/90',
  },
  spring: {
    feltBg:
      'radial-gradient(ellipse at 50% 42%, rgba(16, 74, 52, 0.96) 0%, rgba(9, 40, 30, 0.98) 62%, rgba(5, 22, 17, 1) 100%)',
    ringStroke: 'rgba(110, 231, 183, 0.2)',
    plaqueAccent: 'text-emerald-200 border-emerald-400/40 bg-emerald-950/80',
    glowSpot: 'rgba(52, 211, 153, 0.18)',
    pouchBorder: 'border-emerald-400/45',
    pouchBg: 'from-emerald-950/75 to-slate-950/90',
  },
  summer: {
    feltBg:
      'radial-gradient(ellipse at 50% 42%, rgba(94, 58, 16, 0.95) 0%, rgba(52, 31, 10, 0.98) 62%, rgba(28, 16, 6, 1) 100%)',
    ringStroke: 'rgba(252, 211, 77, 0.22)',
    plaqueAccent: 'text-amber-200 border-amber-400/45 bg-amber-950/80',
    glowSpot: 'rgba(251, 191, 36, 0.2)',
    pouchBorder: 'border-amber-400/45',
    pouchBg: 'from-amber-950/75 to-slate-950/90',
  },
  autumn: {
    feltBg:
      'radial-gradient(ellipse at 50% 42%, rgba(92, 24, 38, 0.96) 0%, rgba(52, 13, 22, 0.98) 62%, rgba(28, 7, 13, 1) 100%)',
    ringStroke: 'rgba(253, 164, 175, 0.2)',
    plaqueAccent: 'text-rose-200 border-rose-400/45 bg-rose-950/80',
    glowSpot: 'rgba(244, 63, 94, 0.18)',
    pouchBorder: 'border-rose-400/45',
    pouchBg: 'from-rose-950/75 to-slate-950/90',
  },
};

const PLAYER_BADGE_COLORS: Record<string, string> = {
  blue: 'border-sky-400/70 bg-sky-500/20 text-sky-100',
  green: 'border-emerald-400/70 bg-emerald-500/20 text-emerald-100',
  yellow: 'border-amber-400/70 bg-amber-500/20 text-amber-100',
  red: 'border-rose-400/70 bg-rose-500/20 text-rose-100',
};

const PLAYER_DOT_COLORS: Record<string, string> = {
  blue: 'bg-sky-400',
  green: 'bg-emerald-400',
  yellow: 'bg-amber-400',
  red: 'bg-rose-400',
};

/**
 * 为掷骰池内的每颗落盘骰子生成确定性且自然微错落的抛掷轨迹与落点偏角，
 * 避免重叠的同时保留真实扔进丝绒盘的散落感。
 */
function getDiceLandingMotion(round: number, idx: number, total: number) {
  const seed = (round * 37 + idx * 19 + total * 11) % 97;
  const normA = ((seed * 13) % 100) / 100 - 0.5; // -0.5 .. 0.5
  const normB = ((seed * 29) % 100) / 100 - 0.5;
  const spreadDir = total > 1 ? idx / (total - 1) - 0.5 : 0;

  return {
    throwX: `${Math.round(-spreadDir * 140 + normA * 70)}px`,
    throwY: `${Math.round(-135 - Math.abs(normB) * 55)}px`,
    landOffsetY: Math.round(normB * 22),
    landRot: `${Math.round(normA * 10)}deg`,
    delayMs: idx * 95,
  };
}

export const DiceArenaStage = memo(function DiceArenaStage({
  state,
  viewerPlayerId,
  isBotTurn,
  isSpectator = false,
  showPoolDrawRitual,
  isTimeDieSealBeat,
  sealTimerPausedExternally = false,
  canMinimize = false,
  isMinimized = false,
  onMinimize,
  onSubModalOpenChange,
  onCompletePoolDraw,
  onRollSeasonDice,
  onPickDie,
  onSkipSealBeat,
}: DiceArenaStageProps) {
  const diceSoundEnabled = useGameStore((s) => s.diceSoundEnabled);
  const toggleDiceSound = useGameStore((s) => s.toggleDiceSound);
  const isOnlineMatch = useGameStore((s) => s.isOnlineMatch);

  // 开局四季骰池抽取仪式状态（0=未抽, 1..4=已揭晓的季节数）
  const [drawnSeasonsCount, setDrawnSeasonsCount] = useState(0);
  const [isDrawingPool, setIsDrawingPool] = useState(false);

  // 按住蓄力摇骰状态
  const [isChargingRoll, setIsChargingRoll] = useState(false);
  const [chargeProgress, setChargeProgress] = useState(0);
  const chargeStartRef = useRef<number | null>(null);
  const chargeRafRef = useRef<number | null>(null);
  const rattleIntervalRef = useRef<number | null>(null);

  // 随时查看本局四季骰池弹窗
  const [showPoolDrawerModal, setShowPoolDrawerModal] = useState(false);

  // 时间骰观察期间：悬停时间骰或打开 3D 检视窗时自动暂停倒计时
  const [isHoveringTimeDie, setIsHoveringTimeDie] = useState(false);
  const [openInspectCount, setOpenInspectCount] = useState(0);
  const handleInspectOpenChange = useCallback((open: boolean) => {
    setOpenInspectCount((c) => Math.max(0, c + (open ? 1 : -1)));
  }, []);

  // 选骰阶段（尤其是仅剩 2 颗骰、轮到最后一位玩家决定时间骰时），悬停某颗骰子预览另一颗成为时间骰的推进效果
  const [hoveredPickDieId, setHoveredPickDieId] = useState<string | null>(null);

  // 记录刚刚被选走的骰子，给一个小幅光环提示
  const [recentlyPickedDieId, setRecentlyPickedDieId] = useState<string | null>(null);
  const prevPickedCountRef = useRef(0);

  // 轮到本人掷骰/选骰时的居中大号入场提示浮层与浏览器标签页标题提醒
  const [turnCallout, setTurnCallout] = useState<{
    key: number;
    headline: string;
    subtitle: string;
    roundTag: string;
    variant: 'amber' | 'urgent';
  } | null>(null);
  const calloutSeqRef = useRef(0);
  const lastAnnouncedStepKeyRef = useRef<string | null>(null);
  const prevPhaseForPromptRef = useRef(state.phase);
  const initialDocTitleRef = useRef<string | null>(null);
  const promptTimersRef = useRef<number[]>([]);

  const schedulePromptTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      promptTimersRef.current = promptTimersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    promptTimersRef.current.push(id);
    return id;
  }, []);

  useEffect(() => {
    return () => {
      promptTimersRef.current.forEach((id) => window.clearTimeout(id));
      promptTimersRef.current = [];
    };
  }, []);

  const season = state.board.season;
  const seasonMeta = SEASON_LABELS[season];
  const felt = FELT_THEMES[season];
  const seasonPoolDice = state.board.seasonDicePool[season];
  const firstPlayer = state.players[state.firstPlayerIndex]!;
  const activePlayer = state.players[state.activePlayerIndex]!;

  // 若轮到真人做本轮最后一次选骰（场上仅剩 2 颗未选骰），悬停其中一颗即可实时预览另一颗成为时间骰的推进结果
  const unpickedDice = useMemo(
    () =>
      state.board.currentRoundDice.filter(
        (d) => !state.players.some((p) => p.selectedDieId === d.id),
      ),
    [state.board.currentRoundDice, state.players],
  );

  const diceTurnPrompt = useMemo(
    () =>
      computeDiceTurnPromptState({
        phase: state.phase,
        year: state.board.year,
        round: state.board.round,
        seasonLabel: seasonMeta.zh,
        players: state.players,
        firstPlayerIndex: state.firstPlayerIndex,
        activePlayerIndex: state.activePlayerIndex,
        viewerPlayerId,
        totalDiceCount: seasonPoolDice.length,
        unpickedDiceCount: unpickedDice.length,
        isBotTurn,
        isSpectator,
        showPoolDrawRitual,
        isTimeDieSealBeat,
      }),
    [
      state.phase,
      state.board.year,
      state.board.round,
      seasonMeta.zh,
      state.players,
      state.firstPlayerIndex,
      state.activePlayerIndex,
      viewerPlayerId,
      seasonPoolDice.length,
      unpickedDice.length,
      isBotTurn,
      isSpectator,
      showPoolDrawRitual,
      isTimeDieSealBeat,
    ],
  );

  const isHumanRollTurn = diceTurnPrompt.isMyRoll;
  const isHumanPickTurn = diceTurnPrompt.isMyPick;

  const isBotRolling =
    !showPoolDrawRitual && !isTimeDieSealBeat && state.phase === 'ROUND_ROLL_DICE' && isBotTurn;

  // 本轮选骰顺时针顺位表
  const pickOrderPlayers = useMemo(() => {
    const n = state.players.length;
    return Array.from({ length: n }, (_, offset) => state.players[(state.firstPlayerIndex + offset) % n]!);
  }, [state.players, state.firstPlayerIndex]);

  // 检测有玩家选走骰子时播放清脆认领音效 + 高亮
  useEffect(() => {
    const pickedPlayers = state.players.filter((p) => p.selectedDieId !== null);
    if (pickedPlayers.length > prevPickedCountRef.current && state.board.currentRoundDice.length > 0) {
      playDicePickClaim(diceSoundEnabled);
      const newest = pickedPlayers[pickedPlayers.length - 1];
      if (newest?.selectedDieId) {
        setRecentlyPickedDieId(newest.selectedDieId);
      }
    }
    prevPickedCountRef.current = pickedPlayers.length;
  }, [state.players, state.board.currentRoundDice.length, diceSoundEnabled]);

  // 时间骰封存节拍开始时播放钟摆回响
  useEffect(() => {
    if (isTimeDieSealBeat) {
      playTimeDieSeal(diceSoundEnabled);
    }
  }, [isTimeDieSealBeat, diceSoundEnabled]);

  // Bot 掷骰阶段：进入时播放轻微摇骰声，切入 ROUND_PICK_DICE 时播放抛落撞击声
  const prevPhaseRef = useRef(state.phase);
  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = state.phase;
    if (prev === 'ROUND_ROLL_DICE' && state.phase === 'ROUND_PICK_DICE') {
      playDiceTrayCast(diceSoundEnabled, state.board.currentRoundDice.length);
    }
  }, [state.phase, state.board.currentRoundDice.length, diceSoundEnabled]);

  useEffect(() => {
    if (!isBotRolling) return;
    playDiceShakeRattle(diceSoundEnabled);
  }, [isBotRolling, diceSoundEnabled]);

  // 清理蓄力定时器
  const stopChargingTimers = useCallback(() => {
    if (chargeRafRef.current !== null) {
      cancelAnimationFrame(chargeRafRef.current);
      chargeRafRef.current = null;
    }
    if (rattleIntervalRef.current !== null) {
      window.clearInterval(rattleIntervalRef.current);
      rattleIntervalRef.current = null;
    }
    chargeStartRef.current = null;
  }, []);

  useEffect(() => {
    return () => stopChargingTimers();
  }, [stopChargingTimers]);

  // 当阶段离开 ROUND_ROLL_DICE 时强制结束蓄力态
  useEffect(() => {
    if (!isHumanRollTurn && isChargingRoll) {
      stopChargingTimers();
      setIsChargingRoll(false);
      setChargeProgress(0);
    }
  }, [isHumanRollTurn, isChargingRoll, stopChargingTimers]);

  const handleStartCharge = () => {
    if (!isHumanRollTurn || isChargingRoll) return;
    setTurnCallout(null);
    setIsChargingRoll(true);
    setChargeProgress(12);
    chargeStartRef.current = performance.now();
    playDiceShakeRattle(diceSoundEnabled);

    rattleIntervalRef.current = window.setInterval(() => {
      playDiceShakeRattle(diceSoundEnabled);
    }, 155);

    const tick = (now: number) => {
      if (chargeStartRef.current === null) return;
      const elapsed = now - chargeStartRef.current;
      const pct = Math.min(100, 12 + (elapsed / 680) * 88);
      setChargeProgress(pct);
      if (pct < 100) {
        chargeRafRef.current = requestAnimationFrame(tick);
      }
    };
    chargeRafRef.current = requestAnimationFrame(tick);
  };

  const handleReleaseCast = () => {
    if (!isChargingRoll) return;
    stopChargingTimers();
    setIsChargingRoll(false);
    setChargeProgress(0);
    if (isHumanRollTurn) {
      onRollSeasonDice();
    }
  };

  const handleCancelCharge = () => {
    if (!isChargingRoll) return;
    stopChargingTimers();
    setIsChargingRoll(false);
    setChargeProgress(0);
  };

  // 开局抽取四季骰池动画驱动
  const handleStartPoolDraw = () => {
    if (isDrawingPool || drawnSeasonsCount >= 4) return;
    setIsDrawingPool(true);
    setDrawnSeasonsCount(0);

    SEASONS_ORDER.forEach((_, idx) => {
      window.setTimeout(() => {
        setDrawnSeasonsCount(idx + 1);
        playDicePoolDraw(diceSoundEnabled, idx);
        if (idx === SEASONS_ORDER.length - 1) {
          setIsDrawingPool(false);
        }
      }, 180 + idx * 290);
    });
  };

  const handlePickDieClick = useCallback(
    (dieId: string) => {
      setTurnCallout(null);
      onPickDie(dieId);
    },
    [onPickDie],
  );

  // 轮到本人掷骰或从池中选骰时，弹出居中无遮挡大号入场提示 + 边缘金辉 + 奥术唤醒铃声
  useEffect(() => {
    const prevPhase = prevPhaseForPromptRef.current;
    prevPhaseForPromptRef.current = state.phase;

    if (!diceTurnPrompt.isMyAction || !diceTurnPrompt.stepKey) {
      setTurnCallout(null);
      if (diceTurnPrompt.mode === 'INACTIVE' || diceTurnPrompt.mode === 'SEAL_BEAT') {
        lastAnnouncedStepKeyRef.current = null;
      }
      return;
    }

    // 热座隐私遮罩开启期间暂不触发，待玩家点击确认解锁后再醒目提醒
    if (sealTimerPausedExternally) return;

    if (lastAnnouncedStepKeyRef.current === diceTurnPrompt.stepKey) return;
    lastAnnouncedStepKeyRef.current = diceTurnPrompt.stepKey;

    const calloutKey = ++calloutSeqRef.current;
    const justRolledIntoMyPick =
      prevPhase === 'ROUND_ROLL_DICE' && state.phase === 'ROUND_PICK_DICE' && diceTurnPrompt.isMyPick;
    const chimeDelayMs = justRolledIntoMyPick ? 420 : diceTurnPrompt.isMyPick ? 160 : 120;

    const subtitle = isMinimized
      ? `骰池已收起至右侧 · 点击「展开骰池」或按 V 键立即${diceTurnPrompt.isMyRoll ? '掷骰' : '选骰'}`
      : diceTurnPrompt.subtitle;

    setTurnCallout({
      key: calloutKey,
      headline: diceTurnPrompt.actionHeadline,
      subtitle,
      roundTag: diceTurnPrompt.roundTag,
      variant: diceTurnPrompt.isLastPick ? 'urgent' : 'amber',
    });

    schedulePromptTimer(() => {
      playDiceYourTurnChime(diceSoundEnabled, diceTurnPrompt.isLastPick);
    }, chimeDelayMs);

    schedulePromptTimer(() => {
      setTurnCallout((curr) => (curr && curr.key === calloutKey ? null : curr));
    }, 2650);
  }, [
    state.phase,
    diceTurnPrompt,
    sealTimerPausedExternally,
    isMinimized,
    diceSoundEnabled,
    schedulePromptTimer,
  ]);

  // 联机对局轮到本人掷骰/选骰时，同步更新浏览器标签页标题，切屏也能第一时间感知
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (initialDocTitleRef.current === null) {
      initialDocTitleRef.current = document.title;
    }
    const baseTitle = initialDocTitleRef.current;

    if (isOnlineMatch && diceTurnPrompt.isMyAction) {
      document.title = diceTurnPrompt.isLastPick
        ? `🔔【${diceTurnPrompt.shortActionLabel}】${baseTitle}`
        : `✦【${diceTurnPrompt.shortActionLabel}】${baseTitle}`;
    } else {
      document.title = baseTitle;
    }

    return () => {
      if (initialDocTitleRef.current !== null) {
        document.title = initialDocTitleRef.current;
      }
    };
  }, [
    isOnlineMatch,
    diceTurnPrompt.isMyAction,
    diceTurnPrompt.isLastPick,
    diceTurnPrompt.shortActionLabel,
  ]);

  const timeDie = state.board.currentRoundDice.find((d) => d.id === state.board.unpickedDieId);
  const dicePerSeason = state.board.seasonDicePool.winter.length;

  const isViewerLastPick = diceTurnPrompt.isLastPick;

  const hoverProjectedTimeDie = useMemo(() => {
    if (!isViewerLastPick || !hoveredPickDieId) return null;
    if (!unpickedDice.some((d) => d.id === hoveredPickDieId)) return null;
    return unpickedDice.find((d) => d.id !== hoveredPickDieId) ?? null;
  }, [isViewerLastPick, hoveredPickDieId, unpickedDice]);

  const hoverProjectedPreview = useMemo(() => {
    if (!hoverProjectedTimeDie) return null;
    const face = hoverProjectedTimeDie.faces[hoverProjectedTimeDie.currentFaceIndex]!;
    return computeTimeDieAdvancePreview({
      year: state.board.year,
      month: state.board.month,
      pips: face.pips,
      pendingGameEndAfterRound: state.board.pendingGameEndAfterRound,
    });
  }, [hoverProjectedTimeDie, state.board.year, state.board.month, state.board.pendingGameEndAfterRound]);

  // 离开选骰态时清理悬停状态
  useEffect(() => {
    if (!isHumanPickTurn) {
      setHoveredPickDieId(null);
    }
  }, [isHumanPickTurn]);

  // 离开时间骰观察态时清理悬停状态
  useEffect(() => {
    if (!isTimeDieSealBeat) {
      setIsHoveringTimeDie(false);
    }
  }, [isTimeDieSealBeat]);

  // 通知外层是否有内部子弹窗（本局骰池 / 3D 检视窗）打开，避免 V 快捷键误触发
  const hasOpenSubModal = showPoolDrawerModal || openInspectCount > 0;
  useEffect(() => {
    onSubModalOpenChange?.(hasOpenSubModal);
  }, [hasOpenSubModal, onSubModalOpenChange]);

  useEffect(() => {
    return () => {
      onSubModalOpenChange?.(false);
    };
  }, [onSubModalOpenChange]);

  // 收起至侧边时清理瞬时悬停/蓄力/子弹窗状态，避免滑出后状态残留
  useEffect(() => {
    if (!isMinimized) return;
    stopChargingTimers();
    setIsChargingRoll(false);
    setChargeProgress(0);
    setHoveredPickDieId(null);
    setIsHoveringTimeDie(false);
    setShowPoolDrawerModal(false);
  }, [isMinimized, stopChargingTimers]);

  // ==================== 视图 A：开局「四季骰池抽取仪式」 ====================
  if (showPoolDrawRitual) {
    const allRevealed = drawnSeasonsCount >= 4;
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-4 py-2 px-2">
        <div className="w-full max-w-4xl rounded-[28px] p-1.5 bg-gradient-to-b from-[#5b371e] via-[#351e10] to-[#231209] shadow-[0_24px_65px_rgba(0,0,0,0.75)] border border-amber-500/40">
          <div
            className="relative rounded-[22px] p-5 sm:p-6 border border-amber-300/20 overflow-hidden space-y-5"
            style={{
              background:
                'radial-gradient(ellipse at 50% 18%, rgba(30, 41, 78, 0.96) 0%, rgba(12, 18, 36, 0.99) 70%)',
              boxShadow: 'inset 0 12px 32px rgba(0, 0, 0, 0.72)',
            }}
          >
            {/* 顶栏标题与音效/跳过 */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
              <div className="space-y-0.5">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-200">
                  <Sparkles className="w-3.5 h-3.5" />
                  开局仪式 · 抽取本局四季骰池
                </div>
                <h2 className="text-lg sm:text-xl font-extrabold text-white">
                  每季 5 颗实体骰中随机抽取 {dicePerSeason} 颗投入本局
                </h2>
                <p className="text-xs text-slate-300">
                  {state.config.playerCount} 人局每季启用 {dicePerSeason} 颗季节骰（余下{' '}
                  {5 - dicePerSeason} 颗封箱休眠），整局 3 年都将使用这组抽出的专属骰池。
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleDiceSound}
                  title={diceSoundEnabled ? '关闭骰子音效' : '开启骰子音效'}
                  className="p-2 rounded-xl bg-slate-900/80 border border-slate-700 text-slate-300 hover:text-amber-200 hover:border-amber-400/50 cursor-pointer"
                >
                  {diceSoundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={onCompletePoolDraw}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900/80 border border-slate-700 text-slate-300 hover:text-white hover:border-slate-500 cursor-pointer"
                >
                  <FastForward className="w-3.5 h-3.5" />
                  跳过直接掷骰
                </button>
              </div>
            </div>

            {/* 四季丝绒骰袋阵列 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {SEASONS_ORDER.map((s, sIdx) => {
                const sMeta = SEASON_LABELS[s];
                const sFelt = FELT_THEMES[s];
                const allFive = SEASON_DICE_POOL[s];
                const drawnIds = new Set(state.board.seasonDicePool[s].map((d) => d.id));
                const isRevealed = drawnSeasonsCount > sIdx;

                return (
                  <div
                    key={s}
                    className={`rounded-2xl border p-3.5 bg-gradient-to-br transition-all duration-500 ${
                      isRevealed
                        ? `${sFelt.pouchBorder} ${sFelt.pouchBg} shadow-lg`
                        : 'border-slate-700/70 from-slate-900/80 to-slate-950/90'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-lg border text-xs font-extrabold ${sMeta.badgeClass}`}
                        >
                          {sMeta.zh}季骰袋
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {isRevealed ? `已抽出 ${dicePerSeason}/5 颗` : '5 颗待抽取'}
                        </span>
                      </div>
                      {isRevealed ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-300">
                          <Check className="w-3.5 h-3.5" />
                          已入池
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-500">封存中…</span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1.5 min-h-[78px]">
                      {allFive.map((tpl, dIdx) => {
                        const isPicked = drawnIds.has(tpl.id);
                        const dieObj: SeasonDie = { ...tpl, currentFaceIndex: 0 };

                        if (!isRevealed) {
                          return (
                            <div
                              key={tpl.id}
                              className={`flex-1 h-[74px] rounded-xl border border-dashed border-slate-700/80 bg-slate-950/60 flex flex-col items-center justify-center gap-1 text-slate-500 ${
                                isDrawingPool ? 'animate-pulse' : ''
                              }`}
                            >
                              <Dices className="w-4 h-4 opacity-50" />
                              <span className="text-[10px] font-mono">#{dIdx + 1}</span>
                            </div>
                          );
                        }

                        if (!isPicked) {
                          return (
                            <div
                              key={tpl.id}
                              className="flex-1 h-[74px] rounded-xl border border-slate-800/80 bg-slate-950/55 flex flex-col items-center justify-center gap-0.5 opacity-40"
                              title={`${sMeta.zh}季 #${dIdx + 1} 本局未抽中（封箱休眠）`}
                            >
                              <span className="text-[10px] font-mono text-slate-400">#{dIdx + 1}</span>
                              <span className="text-[9px] text-slate-500">休眠</span>
                            </div>
                          );
                        }

                        return (
                          <div
                            key={tpl.id}
                            style={{ animationDelay: `${dIdx * 65}ms` }}
                            className="pool-die-reveal flex-1 flex flex-col items-center justify-center rounded-xl bg-white/[0.04] border border-amber-300/30 py-0.5"
                            title={`已抽中！点击可 3D 检视 ${sMeta.zh}季骰 #${dIdx + 1} 全部 6 面`}
                          >
                            <SeasonDieView die={dieObj} size="sm" />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 底部仪式主按钮 */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-400">
                {allRevealed
                  ? '提示：点击任意已抽出的 3D 骰子可放大检视它的全部 6 面构成。'
                  : '点击右侧按钮依次揭晓冬、春、夏、秋四季的本局专属骰池。'}
              </p>

              {!allRevealed ? (
                <button
                  type="button"
                  disabled={isDrawingPool}
                  onClick={handleStartPoolDraw}
                  className="px-6 py-3 rounded-2xl font-extrabold text-sm bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 hover:brightness-110 disabled:opacity-60 cursor-pointer shadow-lg shadow-amber-500/25 flex items-center gap-2 transition-transform active:scale-95"
                >
                  <Sparkles className="w-4 h-4" />
                  {isDrawingPool ? '正在抽取四季骰池…' : '抽取本局四季骰池'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onCompletePoolDraw}
                  className="px-7 py-3 rounded-2xl font-extrabold text-sm bg-gradient-to-r from-emerald-400 to-teal-300 text-slate-950 hover:brightness-110 cursor-pointer shadow-lg shadow-emerald-500/25 flex items-center gap-2 transition-transform active:scale-95"
                >
                  <Dices className="w-4 h-4" />
                  进入第 1 轮 · 掷骰池
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 视图 B：胡桃木丝绒掷骰池（掷骰 / 落盘选骰 / 时间骰封存） ====================
  const showSideTimePreview = isTimeDieSealBeat && timeDie !== null;

  const turnCalloutPortal =
    turnCallout && typeof document !== 'undefined'
      ? createPortal(
          <>
            <div
              key={`dice-edge-${turnCallout.key}`}
              aria-hidden="true"
              className="draft-turn-edge-flash pointer-events-none fixed inset-0 z-[64]"
              style={{
                background:
                  turnCallout.variant === 'urgent'
                    ? 'radial-gradient(ellipse 85% 75% at 50% 50%, rgba(2,6,23,0) 54%, rgba(251,146,60,0.28) 100%)'
                    : 'radial-gradient(ellipse 85% 75% at 50% 50%, rgba(2,6,23,0) 56%, rgba(251,191,36,0.24) 100%)',
              }}
            />
            <div
              key={`dice-callout-${turnCallout.key}`}
              aria-live="assertive"
              className="pointer-events-none fixed inset-x-0 top-20 sm:top-24 z-[65] flex justify-center px-4"
            >
              <div
                className={`draft-turn-callout relative overflow-hidden min-w-[300px] sm:min-w-[420px] max-w-[92vw] rounded-3xl border-2 px-7 py-5 text-center ${
                  turnCallout.variant === 'urgent'
                    ? 'border-orange-300/95 bg-gradient-to-b from-slate-950/98 via-amber-950/96 to-slate-950/98 shadow-[0_0_58px_rgba(251,146,60,0.52),0_22px_48px_rgba(2,6,23,0.88)]'
                    : 'border-amber-300/95 bg-gradient-to-b from-slate-950/98 via-amber-950/95 to-slate-950/98 shadow-[0_0_54px_rgba(251,191,36,0.46),0_22px_48px_rgba(2,6,23,0.88)]'
                }`}
              >
                <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-400/20 border border-amber-300/55 text-amber-200 mb-2">
                  <BellRing className="w-3.5 h-3.5" />
                  {turnCallout.roundTag}
                </div>
                <div className="text-2xl sm:text-3xl font-black tracking-wide bg-clip-text text-transparent bg-gradient-to-r from-amber-100 via-yellow-200 to-orange-300">
                  {turnCallout.headline}
                </div>
                <div className="mt-1.5 text-xs sm:text-sm font-semibold text-amber-100/90">
                  {turnCallout.subtitle}
                </div>
              </div>
            </div>
          </>,
          document.body,
        )
      : null;

  return (
    <div className="@container w-full flex-1 flex flex-col items-center justify-start gap-3 pt-1.5 sm:pt-3 pb-2 px-2">
      {/* 顶部醒目行动状态横幅：强对比区分「轮到你选骰/掷骰！」与「等待对手 / 已选完」 */}
      <div className={`w-full ${showSideTimePreview ? 'max-w-[1280px]' : 'max-w-4xl'}`}>
        {diceTurnPrompt.isMyAction ? (
          <div
            role="status"
            aria-live="polite"
            className={`relative rounded-2xl border-2 px-4 py-2.5 sm:px-5 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors duration-300 ${
              diceTurnPrompt.isLastPick
                ? `border-orange-300/95 bg-gradient-to-r from-amber-500/30 via-orange-500/22 to-rose-500/25 ${isMinimized ? '' : 'draft-turn-beacon'}`
                : `border-amber-300/95 bg-gradient-to-r from-amber-500/26 via-yellow-500/15 to-orange-500/24 ${isMinimized ? '' : 'draft-turn-beacon'}`
            }`}
          >
            {/* 斜向星辉扫光（收起隐藏态停帧，独立裁剪层避免截断外光环） */}
            {!isMinimized && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
              >
                <div className="draft-turn-shimmer absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-amber-200/20 to-transparent" />
              </div>
            )}

            <div className="relative flex items-center gap-3 min-w-0">
              <div
                className={`relative shrink-0 w-10 h-10 rounded-2xl border flex items-center justify-center shadow-lg ${
                  diceTurnPrompt.isLastPick
                    ? 'bg-orange-400/25 border-orange-200/85 text-orange-100'
                    : 'bg-amber-400/25 border-amber-200/85 text-amber-100'
                }`}
              >
                <BellRing className="w-5 h-5" />
                <span className="absolute -top-1 -right-1 flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-300 opacity-90" />
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-300 ring-2 ring-slate-950" />
                </span>
              </div>

              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg sm:text-2xl font-black tracking-wide text-amber-50 drop-shadow-[0_1px_10px_rgba(251,191,36,0.5)]">
                    {diceTurnPrompt.actionHeadline}
                  </h2>
                  {diceTurnPrompt.isLastPick ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-gradient-to-r from-orange-400 to-amber-300 text-slate-950 shadow-md animate-pulse">
                      <Clock className="w-3 h-3" />
                      末位选骰 · 决定时间骰
                    </span>
                  ) : diceTurnPrompt.isMyPick ? (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-slate-950/60 border border-amber-200/50 text-amber-100">
                      剩余 {unpickedDice.length} 颗可选
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-slate-950/60 border border-amber-200/50 text-amber-100">
                      {seasonPoolDice.length} 颗{seasonMeta.zh}季骰待掷
                    </span>
                  )}
                </div>
                <p className="text-xs text-amber-100/90 font-medium leading-snug truncate sm:whitespace-normal">
                  {diceTurnPrompt.subtitle}
                </p>
              </div>
            </div>

            <div className="relative flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
              <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${felt.plaqueAccent}`}>
                {diceTurnPrompt.roundTag}
              </span>
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-300 text-slate-950 shadow-md shadow-amber-500/30">
                {diceTurnPrompt.isMyPick ? (
                  <>
                    <ArrowDown className="w-3.5 h-3.5 animate-bounce" />
                    点击下方骰子
                  </>
                ) : (
                  <>
                    <Dices className="w-3.5 h-3.5" />
                    点击池内掷骰
                  </>
                )}
              </span>
            </div>
          </div>
        ) : (
          <div
            className={`rounded-2xl border px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-all duration-300 ${
              diceTurnPrompt.mode === 'SEAL_BEAT'
                ? 'border-rose-400/45 bg-rose-950/35'
                : diceTurnPrompt.isViewerAlreadyPicked
                  ? 'border-emerald-400/40 bg-emerald-950/30'
                  : 'border-slate-700/75 bg-slate-900/75'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`shrink-0 w-8 h-8 rounded-xl border flex items-center justify-center ${
                  diceTurnPrompt.mode === 'SEAL_BEAT'
                    ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                    : diceTurnPrompt.isViewerAlreadyPicked
                      ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-600/80 bg-slate-800/80 text-slate-300'
                }`}
              >
                {diceTurnPrompt.isViewerAlreadyPicked ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <Clock className="w-4 h-4" />
                )}
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-100 tracking-tight truncate">
                    {diceTurnPrompt.actionHeadline}
                  </h2>
                  {diceTurnPrompt.isViewerUpNext && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-500/20 border border-sky-400/50 text-sky-200 animate-pulse">
                      下一位轮到你
                    </span>
                  )}
                  {isSpectator && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-950/70 border border-sky-400/40 text-sky-200">
                      <Eye className="w-3 h-3" />
                      观战中
                    </span>
                  )}
                </div>
                <p className="text-[11px] sm:text-xs text-slate-300/85 truncate">
                  {diceTurnPrompt.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
              <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${felt.plaqueAccent}`}>
                {diceTurnPrompt.roundTag}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[11px] font-semibold">
                <Crown className="w-3 h-3" />
                起始：{firstPlayer.name}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* ==================== 核心舞台区：胡桃木丝绒掷骰池（时间骰封存时宽屏右侧并排展示推进预览） ==================== */}
      <div
        className={`w-full flex flex-col items-center justify-center gap-3.5 ${
          showSideTimePreview
            ? 'max-w-[1280px] @[880px]:flex-row @[880px]:items-stretch'
            : 'max-w-4xl'
        }`}
      >
        {/* 胡桃木边框 + 丝绒内胆掷骰池（始终维持稳定 DOM 位次，避免进入封存期时重挂载 3D 骰子） */}
        <div
          data-tutorial-target={isMinimized ? undefined : 'dice-stage'}
          className={`relative w-full max-w-4xl flex flex-col rounded-[34px] p-2.5 bg-gradient-to-b from-[#694024] via-[#3e2313] to-[#26140a] transition-shadow duration-300 ${
            diceTurnPrompt.isMyAction && !isMinimized
              ? 'dice-tray-active-glow shadow-[0_26px_70px_rgba(0,0,0,0.78),0_0_0_2px_rgba(253,224,71,0.72)]'
              : 'shadow-[0_26px_70px_rgba(0,0,0,0.78),0_0_0_1px_rgba(251,191,36,0.32)]'
          } ${showSideTimePreview ? '@[880px]:flex-1 @[880px]:min-w-0' : ''}`}
        >
          {/* 四角黄铜铆钉 */}
          <span className="pointer-events-none absolute top-3 left-3 w-2.5 h-2.5 rounded-full bg-gradient-to-br from-amber-200 to-amber-700 shadow" />
          <span className="pointer-events-none absolute top-3 right-3 w-2.5 h-2.5 rounded-full bg-gradient-to-br from-amber-200 to-amber-700 shadow" />
          <span className="pointer-events-none absolute bottom-3 left-3 w-2.5 h-2.5 rounded-full bg-gradient-to-br from-amber-200 to-amber-700 shadow" />
          <span className="pointer-events-none absolute bottom-3 right-3 w-2.5 h-2.5 rounded-full bg-gradient-to-br from-amber-200 to-amber-700 shadow" />

          {/* 内嵌丝绒池底（flex-1 随外框与右侧预览等高 + 固定最小高度，确保全程尺寸稳定不跳动） */}
          <div
            className={`relative flex-1 rounded-[26px] min-h-[304px] py-5 flex flex-col items-center justify-center overflow-hidden border transition-colors ${
              diceTurnPrompt.isMyAction ? 'border-amber-300/55' : 'border-amber-300/20'
            } ${showSideTimePreview ? 'px-3 @[1080px]:px-6' : 'px-4 sm:px-8'} ${
              isHumanRollTurn ? 'cursor-pointer' : ''
            }`}
          style={{
            background: felt.feltBg,
            boxShadow:
              'inset 0 14px 36px rgba(0, 0, 0, 0.85), inset 0 -8px 22px rgba(0, 0, 0, 0.65), inset 0 0 0 1px rgba(255, 255, 255, 0.06)',
          }}
          onPointerDown={isHumanRollTurn ? handleStartCharge : undefined}
          onPointerUp={isHumanRollTurn ? handleReleaseCast : undefined}
          onPointerLeave={isHumanRollTurn ? handleCancelCharge : undefined}
          onPointerCancel={isHumanRollTurn ? handleCancelCharge : undefined}
        >
          {/* 顶部聚光与法阵底纹 */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(circle at 50% 45%, ${felt.glowSpot} 0%, transparent 64%)`,
            }}
          />
          <svg
            viewBox="0 0 400 220"
            className="pointer-events-none absolute inset-0 w-full h-full opacity-75"
            aria-hidden="true"
          >
            <ellipse
              cx="200"
              cy="110"
              rx="168"
              ry="84"
              fill="none"
              stroke={felt.ringStroke}
              strokeWidth="1.2"
              strokeDasharray="6 6"
            />
            <ellipse
              cx="200"
              cy="110"
              rx="112"
              ry="56"
              fill="none"
              stroke={felt.ringStroke}
              strokeWidth="1"
            />
            <circle cx="200" cy="110" r="24" fill="none" stroke={felt.ringStroke} strokeWidth="0.9" />
          </svg>

          {/* 池壁右上角小工具：收起看战场 + 查看本局骰池 + 音效开关 */}
          <div
            className="absolute top-3 right-3 z-20 flex items-center gap-1.5"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
          >
            {canMinimize && onMinimize && (
              <button
                type="button"
                onClick={onMinimize}
                className="group inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/55 hover:border-amber-300/85 text-[11px] font-bold text-amber-100 cursor-pointer backdrop-blur-sm transition-all shadow-sm"
                title="将骰池收至右侧边栏，随时查看己方战场与卡牌布局（快捷键 V）"
              >
                <Eye className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>收起看战场</span>
                <PanelRightClose className="w-3.5 h-3.5 text-amber-300/90 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowPoolDrawerModal(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-950/65 hover:bg-slate-900/90 border border-white/15 text-[11px] font-semibold text-slate-200 cursor-pointer backdrop-blur-sm"
              title="检视本局已抽出的四季骰池"
            >
              <Dices className="w-3 h-3 text-amber-300" />
              本局骰池
            </button>
            <button
              type="button"
              onClick={toggleDiceSound}
              className="p-1.5 rounded-full bg-slate-950/65 hover:bg-slate-900/90 border border-white/15 text-slate-200 hover:text-amber-200 cursor-pointer backdrop-blur-sm"
              title={diceSoundEnabled ? '静音骰子音效' : '开启骰子音效'}
            >
              {diceSoundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* 池壁左上角铭牌 */}
          <div className="pointer-events-none absolute top-3 left-3.5 z-10 px-2.5 py-1 rounded-full bg-slate-950/55 border border-amber-300/20 text-[10px] font-bold tracking-wider text-amber-100/85 uppercase">
            {seasonMeta.zh}季丝绒掷骰池 · {seasonPoolDice.length} 骰
          </div>

          {/* ---------- 子状态 1：ROUND_ROLL_DICE（待摇骰/抛掷） ---------- */}
          {state.phase === 'ROUND_ROLL_DICE' && !isTimeDieSealBeat && (
            <div className="relative z-10 min-h-[264px] flex flex-col items-center justify-center gap-4 w-full py-1">
              {/* 悬浮待掷骰群（按住摇骰时高频震动与 3D 翻滚） */}
              <div
                className={`flex flex-wrap items-center justify-center gap-4 sm:gap-6 px-6 py-4 rounded-full border transition-all duration-200 ${
                  isChargingRoll || isBotRolling
                    ? 'dice-cup-shake border-amber-300/65 bg-amber-500/12 shadow-[0_0_45px_rgba(251,191,36,0.32)]'
                    : 'border-white/10 bg-slate-950/25'
                }`}
              >
                {seasonPoolDice.map((die) => (
                  <div key={die.id} className="relative">
                    <SeasonDieView
                      die={die}
                      size="md"
                      idleSpinMode={isMinimized ? 'none' : isChargingRoll || isBotRolling ? 'shake' : 'float'}
                      disableInspect
                    />
                  </div>
                ))}
              </div>

              {/* 蓄力条 + 仪式感主触发按钮 */}
              {isHumanRollTurn ? (
                <div className="flex flex-col items-center gap-2.5">
                  {/* 蓄力进度槽 */}
                  <div className="w-56 h-1.5 rounded-full bg-slate-950/75 border border-white/10 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-amber-400 via-yellow-200 to-orange-400 transition-[width] duration-75"
                      style={{ width: `${chargeProgress}%` }}
                    />
                  </div>

                  <button
                    type="button"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onRollSeasonDice();
                      }
                    }}
                    className={`px-7 py-3 rounded-2xl font-extrabold text-sm flex items-center gap-2.5 shadow-xl transition-all select-none cursor-pointer ${
                      isChargingRoll
                        ? 'bg-gradient-to-r from-yellow-300 via-amber-400 to-orange-400 text-slate-950 scale-105 shadow-amber-400/45'
                        : 'bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 hover:brightness-110 shadow-amber-500/30'
                    }`}
                  >
                    <Dices className={`w-5 h-5 ${isChargingRoll ? 'animate-spin' : ''}`} />
                    {isChargingRoll
                      ? '松手！将季节骰掷入池中'
                      : `按住摇骰蓄力 · 掷出 ${seasonPoolDice.length} 颗${seasonMeta.zh}季骰`}
                  </button>

                  <span className="text-[11px] text-slate-300/90">
                    在丝绒池内任意位置<strong>长按摇动后松手</strong>，或<strong>直接轻点</strong>即可抛掷
                  </span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-slate-950/70 border border-cyan-400/40 text-xs font-bold text-cyan-200 animate-pulse">
                  <Dices className="w-4 h-4 animate-spin" />
                  {firstPlayer.name} 正在摇动{seasonMeta.zh}季骰，即将掷入池中…
                </div>
              )}
            </div>
          )}

          {/* ---------- 子状态 2：ROUND_PICK_DICE 或 时间骰封存节拍（骰子已落盘） ---------- */}
          {(state.phase === 'ROUND_PICK_DICE' || isTimeDieSealBeat) && (
            <div className="relative z-10 min-h-[264px] w-full flex flex-col items-center justify-between gap-2 pt-3 pb-0.5">
              <div
                className={`flex-1 flex flex-wrap items-center justify-center ${
                  showSideTimePreview
                    ? 'gap-3.5 @[1080px]:gap-6 @[1220px]:gap-8 px-0 @[1080px]:px-2'
                    : 'gap-5 sm:gap-8 px-2'
                }`}
              >
                {state.board.currentRoundDice.map((die, idx) => {
                  const owner = state.players.find((p) => p.selectedDieId === die.id);
                  const isFinalTimeDie = isTimeDieSealBeat && die.id === state.board.unpickedDieId;
                  const isProjectedTimeDie =
                    hoverProjectedTimeDie !== null && hoverProjectedTimeDie.id === die.id;
                  const canPick = !isMinimized && !isTimeDieSealBeat && !owner && isHumanPickTurn;
                  const isHoveredPickable = canPick && hoveredPickDieId === die.id;
                  const motion = getDiceLandingMotion(
                    state.board.round,
                    idx,
                    state.board.currentRoundDice.length,
                  );
                  const face = die.faces[die.currentFaceIndex]!;

                  return (
                    <div
                      key={`${state.board.year}-${state.board.round}-${die.id}`}
                      onMouseEnter={() => {
                        if (isFinalTimeDie) setIsHoveringTimeDie(true);
                        if (canPick) setHoveredPickDieId(die.id);
                      }}
                      onMouseLeave={() => {
                        if (isFinalTimeDie) setIsHoveringTimeDie(false);
                        if (hoveredPickDieId === die.id) setHoveredPickDieId(null);
                      }}
                      style={
                        {
                          '--throw-x': motion.throwX,
                          '--throw-y': motion.throwY,
                          '--land-rot': motion.landRot,
                          animationDelay: `${motion.delayMs}ms`,
                          marginTop: `${motion.landOffsetY}px`,
                        } as React.CSSProperties
                      }
                      className={`dice-throw-in relative w-[152px] shrink-0 flex flex-col items-center gap-1.5 transition-transform duration-300 ${
                        isFinalTimeDie
                          ? 'scale-105 z-20'
                          : isTimeDieSealBeat && owner
                            ? 'scale-90 opacity-65'
                            : owner
                              ? 'scale-95 opacity-80'
                              : ''
                      }`}
                    >
                      {/* 落盘瞬间冲击波纹 */}
                      <div
                        style={{ animationDelay: `${motion.delayMs + 220}ms` }}
                        className="tray-impact-ring pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-32 h-32 rounded-full border-2 border-amber-300/50"
                        aria-hidden="true"
                      />

                      {/* 时间骰封存光环 */}
                      {isFinalTimeDie && (
                        <div
                          className="time-die-seal-pulse pointer-events-none absolute -inset-2.5 rounded-3xl"
                          aria-hidden="true"
                        />
                      )}

                      {/* 最后一选悬停预测：提示另一颗骰将留作时间骰 */}
                      {isProjectedTimeDie && (
                        <div
                          className="pointer-events-none absolute -inset-2 rounded-3xl border-2 border-dashed border-rose-400/80 bg-rose-500/10 animate-pulse"
                          aria-hidden="true"
                        />
                      )}

                      {/* 轮到自己选骰时，悬停某颗可选骰显现醒目「点击选此骰」浮标（零布局抖动） */}
                      {isHoveredPickable && (
                        <div className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 z-30 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-400 text-slate-950 text-[10px] font-black shadow-lg shadow-amber-500/40 whitespace-nowrap">
                          点击选此骰
                        </div>
                      )}

                      <div data-tray-die-id={isMinimized ? undefined : die.id} className="inline-flex">
                        <SeasonDieView
                          die={die}
                          size="lg"
                          selectable={canPick}
                          takenByName={owner?.name}
                          isTimeDie={isFinalTimeDie || isProjectedTimeDie}
                          rollKey={`${state.board.year}-${state.board.round}`}
                          rollOnMount
                          staggerIndex={idx}
                          hideHoverHint
                          onClick={canPick ? () => handlePickDieClick(die.id) : undefined}
                          onInspectOpenChange={handleInspectOpenChange}
                        />
                      </div>

                      {/* 骰子下方定高定宽居中速览槽（徽章文字变化绝不撑动骰子行宽或高） */}
                      <div className="h-7 w-full flex items-center justify-center overflow-visible">
                        {isFinalTimeDie ? (
                          <div className="h-6 px-3 rounded-full bg-rose-600/90 border border-amber-300/70 text-[11px] font-extrabold text-white shadow-lg inline-flex items-center gap-1.5 whitespace-nowrap">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            本轮时间骰 · 推进 {face.pips} 格
                          </div>
                        ) : isProjectedTimeDie ? (
                          <div className="h-6 px-2.5 rounded-full bg-rose-950/90 border border-rose-400/70 text-[11px] font-bold text-rose-100 inline-flex items-center gap-1.5 shadow whitespace-nowrap">
                            <Clock className="w-3 h-3 text-amber-300 shrink-0" />
                            <span>将留作时间骰 · +{face.pips} 格</span>
                          </div>
                        ) : owner ? (
                          <div
                            className={`h-6 px-2.5 rounded-full border text-[11px] font-bold inline-flex items-center gap-1.5 shadow whitespace-nowrap ${
                              PLAYER_BADGE_COLORS[owner.color] ?? 'border-slate-500 bg-slate-800 text-white'
                            } ${recentlyPickedDieId === die.id ? 'ring-2 ring-amber-300/80' : ''}`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${PLAYER_DOT_COLORS[owner.color] ?? 'bg-white'}`}
                            />
                            {owner.name} 已选取
                          </div>
                        ) : canPick ? (
                          <button
                            type="button"
                            onClick={() => handlePickDieClick(die.id)}
                            className={`h-6 px-2.5 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1.5 shadow whitespace-nowrap cursor-pointer transition-all ${
                              isHoveredPickable
                                ? 'bg-amber-400/95 border-amber-200 text-slate-950 shadow-amber-400/40 scale-105'
                                : 'bg-amber-950/85 border-amber-300/75 text-amber-50 ring-1 ring-amber-400/30 shadow-[0_0_14px_rgba(251,191,36,0.28)] hover:border-amber-200'
                            }`}
                          >
                            <span>{formatDieFaceCompact(face)}</span>
                            <span className={isHoveredPickable ? 'text-slate-700' : 'text-amber-300/70'}>|</span>
                            <PipsView pips={face.pips} />
                          </button>
                        ) : (
                          <div className="h-6 px-2.5 rounded-full bg-slate-950/75 border border-white/12 text-[11px] text-slate-200 inline-flex items-center gap-1.5 shadow whitespace-nowrap">
                            <span>{formatDieFaceCompact(face)}</span>
                            <span className="text-slate-500">|</span>
                            <PipsView pips={face.pips} />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 池底定高提示槽（h-9 严格锁高，悬停尾选预告/常规提示/时间骰封存切换零跳动） */}
              <div className="h-9 w-full flex items-center justify-center shrink-0">
                {isTimeDieSealBeat && timeDie ? (
                  <div className="h-8 px-3.5 rounded-full bg-rose-950/85 border border-rose-400/50 text-xs text-rose-100 inline-flex items-center gap-2 shadow-md max-w-full">
                    <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0 animate-pulse" />
                    <span className="truncate">
                      剩余未选骰已锁定为<strong>本轮时间骰（+{timeDie.faces[timeDie.currentFaceIndex]!.pips} 格）</strong>，
                      <span className="hidden @[880px]:inline">右侧</span>
                      <span className="@[880px]:hidden">下方</span>
                      可查看 12 格推进预览
                    </span>
                  </div>
                ) : hoverProjectedPreview ? (
                  <div className="h-8 px-3.5 rounded-full bg-rose-950/85 border border-rose-400/50 text-xs text-rose-100 inline-flex items-center gap-2 shadow-md max-w-full">
                    <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span className="truncate">
                      若选此骰，剩余时间骰将推进{' '}
                      <strong className="text-amber-300">+{hoverProjectedPreview.steps} 格</strong>：
                      {SEASON_LABELS[hoverProjectedPreview.fromSeason].zh} {hoverProjectedPreview.fromMonth}{' '}
                      →{' '}
                      <strong className="text-white">
                        {hoverProjectedPreview.triggersGameEnd
                          ? '越过 12 格（本轮末终局！）'
                          : `第 ${hoverProjectedPreview.toYear} 年·${SEASON_LABELS[hoverProjectedPreview.toSeason].zh} ${hoverProjectedPreview.toMonth}`}
                      </strong>
                      {hoverProjectedPreview.unlocksLibraryYear
                        ? `（跨年解锁藏书 ${hoverProjectedPreview.unlocksLibraryYear === 2 ? 'II' : 'III'}）`
                        : hoverProjectedPreview.crossedSeasonBoundary && !hoverProjectedPreview.triggersGameEnd
                          ? `（触发换季！）`
                          : ''}
                    </span>
                  </div>
                ) : isHumanPickTurn ? (
                  <div className="h-7 px-3.5 rounded-full bg-amber-500/20 border border-amber-300/60 text-xs font-bold text-amber-100 inline-flex items-center gap-1.5 shadow-sm max-w-full">
                    <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span className="truncate">
                      {isViewerLastPick
                        ? '末位选骰：悬停任意骰子预览另一颗留作时间骰的推进，按住可 360° 翻看，轻点选取'
                        : '轮到你选骰：轻点任意高亮 3D 骰子或下方标签即可收入掌心（按住可 360° 翻看 6 面）'}
                    </span>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-300/85 truncate max-w-full">
                    {`正在等待 ${activePlayer.name} 挑选季节骰…`}
                  </p>
                )}
              </div>
            </div>
          )}
          </div>
        </div>

        {/* 时间骰封存期：宽屏并排展示在掷骰池右侧，无需滚动即可同时查看 3D 骰子与 12 格推进预览；窄屏自动回落至下方 */}
        {showSideTimePreview && timeDie && (
          <div className="w-full max-w-4xl @[880px]:w-[318px] @[1060px]:w-[350px] @[1200px]:w-[376px] @[880px]:shrink-0 flex">
            <TimeDieAdvancePreview
              year={state.board.year}
              month={state.board.month}
              pips={timeDie.faces[timeDie.currentFaceIndex]!.pips}
              pendingGameEndAfterRound={state.board.pendingGameEndAfterRound}
              firstPlayerName={firstPlayer.name}
              firstPlayerColor={firstPlayer.color}
              diceSoundEnabled={diceSoundEnabled}
              externalPaused={
                sealTimerPausedExternally ||
                isHoveringTimeDie ||
                openInspectCount > 0 ||
                showPoolDrawerModal
              }
              onProceed={onSkipSealBeat}
            />
          </div>
        )}
      </div>

      {/* ==================== 池下区域：非封存期显示选骰顺位仪轨条（置于池外，绝不撑动上方掷骰池大小与位置） ==================== */}
      {!showSideTimePreview && (
        <div className="w-full max-w-4xl flex flex-wrap items-center justify-center gap-2">
        {pickOrderPlayers.map((p, idx) => {
          const pickedDie = state.board.currentRoundDice.find((d) => d.id === p.selectedDieId);
          const isCurrentActor =
            !isTimeDieSealBeat &&
            (state.phase === 'ROUND_ROLL_DICE' || state.phase === 'ROUND_PICK_DICE') &&
            activePlayer.id === p.id;
          const isViewerActingHere = isCurrentActor && p.id === viewerPlayerId && diceTurnPrompt.isMyAction;
          return (
            <div
              key={p.id}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs transition-all ${
                isViewerActingHere
                  ? 'border-amber-300 bg-amber-500/25 text-amber-50 shadow-[0_0_16px_rgba(251,191,36,0.35)]'
                  : isCurrentActor
                    ? 'border-amber-400 bg-amber-500/15 text-amber-100 shadow-md shadow-amber-500/15'
                    : pickedDie
                      ? 'border-emerald-400/40 bg-slate-900/80 text-slate-100'
                      : 'border-slate-700/80 bg-slate-950/60 text-slate-400'
              }`}
            >
              <span className="text-[10px] font-mono text-slate-400">#{idx + 1}</span>
              <span className={`w-2 h-2 rounded-full ${PLAYER_DOT_COLORS[p.color] ?? 'bg-slate-400'}`} />
              <span className="font-bold max-w-[110px] truncate">{p.name}</span>
              {pickedDie ? (
                <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-200 text-[10px] font-semibold">
                  {formatDieFaceCompact(pickedDie.faces[pickedDie.currentFaceIndex]!)}
                </span>
              ) : isViewerActingHere ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-black text-amber-200">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-300 opacity-85" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-300" />
                  </span>
                  {state.phase === 'ROUND_ROLL_DICE' ? '轮到你掷' : '轮到你选'}
                </span>
              ) : isCurrentActor ? (
                <span className="text-[10px] font-bold text-amber-300 animate-pulse">
                  {state.phase === 'ROUND_ROLL_DICE' ? '待掷骰' : '选骰中'}
                </span>
              ) : (
                <span className="text-[10px] text-slate-500">待选</span>
              )}
            </div>
          );
        })}

        {/* 末尾时间骰槽 */}
        <div
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs transition-all ${
            timeDie
              ? 'border-rose-400/70 bg-rose-500/20 text-rose-100 shadow-md'
              : 'border-dashed border-rose-400/35 bg-slate-950/50 text-rose-300/75'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span className="font-bold">时间骰</span>
          {timeDie ? (
            <span className="font-extrabold text-amber-200">
              +{timeDie.faces[timeDie.currentFaceIndex]!.pips} 格
            </span>
          ) : (
            <span className="text-[10px] opacity-80">留待最后 1 颗</span>
          )}
        </div>
      </div>
      )}

      {/* ==================== 随时查看「本局四季骰池」弹窗 ==================== */}
      {showPoolDrawerModal && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowPoolDrawerModal(false)}
        >
          <div
            className="w-full max-w-3xl rounded-3xl border border-slate-700 bg-slate-900/95 p-5 sm:p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-white">本局已抽出的四季骰池</h3>
                <p className="text-xs text-slate-400">
                  每季共 {dicePerSeason} 颗在役骰（点击任意骰子可 3D 放大检视全部 6 面）
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPoolDrawerModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {SEASONS_ORDER.map((s) => {
                const sMeta = SEASON_LABELS[s];
                const isCurrentSeason = s === season;
                return (
                  <div
                    key={s}
                    className={`rounded-2xl border p-3 space-y-2 ${
                      isCurrentSeason
                        ? 'border-amber-400/60 bg-slate-800/80'
                        : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`px-2 py-0.5 rounded-lg border text-xs font-bold ${sMeta.badgeClass}`}>
                        {sMeta.zh}季
                      </span>
                      {isCurrentSeason && (
                        <span className="text-[10px] font-bold text-amber-300">当前季节</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {state.board.seasonDicePool[s].map((die) => (
                        <SeasonDieView key={die.id} die={die} size="sm" />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {turnCalloutPortal}
    </div>
  );
});
