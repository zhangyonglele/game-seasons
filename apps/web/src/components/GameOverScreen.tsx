import { isDieOfDestinyEnabled, type FinalPlayerScore, type GameState } from '@seasons/engine';
import { Crown, FastForward, Home, RotateCcw, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../store/gameStore';
import {
  SETTLEMENT_CATEGORY_META,
  buildSettlementCeremonyPlan,
  computeRunningTotalsAtCategories,
  getScoreCategoryDelta,
  type SettlementCategoryKey,
} from '../utils/settlementVfx';
import { subscribeVfxFrame } from '../utils/vfxRuntime';
import {
  playSettlementWaveImpact,
  playSettlementWaveLaunch,
  playVictoryFanfare,
} from '../utils/vfxSound';
import {
  ArcaneCornerFiligree,
  ArcaneDivider,
  SorcererMedallion,
  getPlayerBoardTheme,
} from './ArcaneTheme';
import { PeekableModal } from './PeekableModal';
import { SettlementVfxLayer } from './SettlementVfxLayer';

interface Props {
  state: GameState;
  viewerPlayerId?: string;
  minimized: boolean;
  onMinimizedChange: (minimized: boolean) => void;
  enableShortcut?: boolean;
}

type CeremonyStage = 'TALLYING' | 'CORONATION' | 'DONE';

function formatSignedDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : `${delta}`;
}

export function GameOverScreen({
  state,
  viewerPlayerId,
  minimized,
  onMinimizedChange,
  enableShortcut = true,
}: Props) {
  const matchOptions = useGameStore((s) => s.matchOptions);
  const startLocalMatch = useGameStore((s) => s.startLocalMatch);
  const returnToHome = useGameStore((s) => s.returnToHome);
  const isOnlineMatch = useGameStore((s) => s.isOnlineMatch);
  const online = useGameStore((s) => s.online);
  const rematchOnlineGame = useGameStore((s) => s.rematchOnlineGame);
  const leaveOnlineRoom = useGameStore((s) => s.leaveOnlineRoom);
  const diceSoundEnabled = useGameStore((s) => s.diceSoundEnabled);

  const isOnlineHost = Boolean(
    isOnlineMatch && online.room && online.room.hostId === online.playerId,
  );

  const effectiveViewerId = viewerPlayerId ?? state.players[0]?.id ?? '';

  // 排名排序后的终局分数（用于加冕后榜单与胜者展示）
  const rankedScores = useMemo<FinalPlayerScore[]>(() => {
    return [...(state.finalScores ?? [])].sort((a, b) => {
      if (b.totalPrestige !== a.totalPrestige) return b.totalPrestige - a.totalPrestige;
      return b.cardsInPlayCount - a.cardsInPlayCount;
    });
  }, [state.finalScores]);

  // 按原始座位顺序排列的分数（用于顶部记分卡与计分阶段防剧透、锚点零位移）
  const seatOrderedScores = useMemo<FinalPlayerScore[]>(() => {
    const byId = new Map((state.finalScores ?? []).map((sc) => [sc.playerId, sc]));
    const ordered: FinalPlayerScore[] = [];
    for (const p of state.players) {
      const sc = byId.get(p.id);
      if (sc) ordered.push(sc);
    }
    return ordered.length > 0 ? ordered : rankedScores;
  }, [state.finalScores, state.players, rankedScores]);

  const winnerIds = useMemo(() => state.winnerIds ?? [], [state.winnerIds]);
  const winnerSet = useMemo(() => new Set(winnerIds), [winnerIds]);
  const showDestinyColumn = useMemo(
    () =>
      isDieOfDestinyEnabled(state.board.activeEnchantmentId) ||
      rankedScores.some((s) => (s.destinyPoints ?? 0) > 0 || (s.destinyBonus ?? 0) > 0),
    [state.board.activeEnchantmentId, rankedScores],
  );
  const winnerNames = useMemo(
    () =>
      rankedScores
        .filter((s) => winnerSet.has(s.playerId))
        .map((s) => state.players.find((p) => p.id === s.playerId)?.name ?? s.playerId),
    [rankedScores, winnerSet, state.players],
  );

  const plan = useMemo(
    () => buildSettlementCeremonyPlan(seatOrderedScores, showDestinyColumn),
    [seatOrderedScores, showDestinyColumn],
  );

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const [runId, setRunId] = useState(1);
  const [startTimeMs, setStartTimeMs] = useState(() =>
    typeof performance !== 'undefined' ? performance.now() : Date.now(),
  );
  const [stage, setStage] = useState<CeremonyStage>(() =>
    prefersReducedMotion ? 'DONE' : 'TALLYING',
  );
  const [activeWaveCategory, setActiveWaveCategory] = useState<SettlementCategoryKey | null>(null);
  const [revealedCategories, setRevealedCategories] = useState<Set<SettlementCategoryKey>>(() => {
    if (prefersReducedMotion) {
      return new Set(plan.waves.map((w) => w.category));
    }
    return new Set();
  });
  const [displayedTotals, setDisplayedTotals] = useState<Record<string, number>>(() =>
    computeRunningTotalsAtCategories(seatOrderedScores, new Set(), prefersReducedMotion),
  );
  const [hitPulseByPlayer, setHitPulseByPlayer] = useState<Record<string, number>>({});

  // 平滑滚分插值状态（由共享 RAF 驱动，不产生额外定时器竞争）
  const tweenFromRef = useRef<Record<string, number>>({});
  const tweenToRef = useRef<Record<string, number>>({});
  const tweenStartMsRef = useRef<number>(0);
  const tweenDurationMs = 300;
  const displayedTotalsRef = useRef<Record<string, number>>(displayedTotals);
  displayedTotalsRef.current = displayedTotals;

  const isCrowned = stage === 'CORONATION' || stage === 'DONE';
  const isCeremonyRunning = !minimized && stage !== 'DONE';
  const activeWaveSet = useMemo(
    () => new Set(plan.waves.map((w) => w.category)),
    [plan.waves],
  );

  const snapToFinal = useCallback(() => {
    const allCats = new Set(plan.waves.map((w) => w.category));
    setRevealedCategories(allCats);
    setActiveWaveCategory(null);
    const finals = computeRunningTotalsAtCategories(seatOrderedScores, allCats, true);
    tweenFromRef.current = finals;
    tweenToRef.current = finals;
    setDisplayedTotals(finals);
    setStage('DONE');
  }, [plan.waves, seatOrderedScores]);

  const replayCeremony = useCallback(() => {
    const zeros: Record<string, number> = {};
    for (const sc of seatOrderedScores) {
      zeros[sc.playerId] = 0;
    }
    tweenFromRef.current = zeros;
    tweenToRef.current = zeros;
    setDisplayedTotals(zeros);
    setRevealedCategories(new Set());
    setActiveWaveCategory(null);
    setHitPulseByPlayer({});
    setStartTimeMs(typeof performance !== 'undefined' ? performance.now() : Date.now());
    setStage('TALLYING');
    setRunId((n) => n + 1);
  }, [seatOrderedScores]);

  // 收起「观察战局」时自动收束为完成态，避免切回榜单时卡在半途
  useEffect(() => {
    if (minimized && stage !== 'DONE') {
      snapToFinal();
    }
  }, [minimized, stage, snapToFinal]);

  // 键盘空格 / 回车可一键跳过正在播放的飞分仪式
  useEffect(() => {
    if (!enableShortcut || minimized || stage !== 'TALLYING') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        snapToFinal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enableShortcut, minimized, stage, snapToFinal]);

  // 统一时间轴调度：同步飞分起飞音效、命中滚分、加冕礼乐与自然收束（TALLYING -> CORONATION 期间单条 RAF 连续运行不重启）
  useEffect(() => {
    if (!isCeremonyRunning) return;

    const launchedWaves = new Set<number>();
    const impactedWaves = new Set<number>();
    let coronationFired = false;
    const revealedLocal = new Set<SettlementCategoryKey>();

    const unsubscribe = subscribeVfxFrame((now) => {
      const elapsed = now - startTimeMs;
      if (elapsed < 0) return;

      // 1. 触发各波次起飞提示与音效
      for (const wave of plan.waves) {
        if (!launchedWaves.has(wave.waveIndex) && elapsed >= wave.startMs) {
          launchedWaves.add(wave.waveIndex);
          setActiveWaveCategory(wave.category);
          const isPenalty = SETTLEMENT_CATEGORY_META[wave.category].isPenaltyCategory;
          playSettlementWaveLaunch(diceSoundEnabled, isPenalty);
        }

        // 2. 飞分抵达记分板：揭晓维度、驱动滚分插值、触发命中脉冲与音效
        if (!impactedWaves.has(wave.waveIndex) && elapsed >= wave.impactMs) {
          impactedWaves.add(wave.waveIndex);
          revealedLocal.add(wave.category);
          setRevealedCategories(new Set(revealedLocal));

          const nextTargets = computeRunningTotalsAtCategories(
            seatOrderedScores,
            revealedLocal,
            false,
          );
          tweenFromRef.current = { ...displayedTotalsRef.current };
          tweenToRef.current = nextTargets;
          tweenStartMsRef.current = now;

          setHitPulseByPlayer((prev) => {
            const next = { ...prev };
            for (const c of wave.contributions) {
              next[c.playerId] = (next[c.playerId] ?? 0) + 1;
            }
            return next;
          });

          const isPenalty = SETTLEMENT_CATEGORY_META[wave.category].isPenaltyCategory;
          playSettlementWaveImpact(diceSoundEnabled, wave.waveIndex, isPenalty);
        }
      }

      // 3. 更新实时滚动分数数字（仅当存在未完成的滚分插值时）
      if (tweenStartMsRef.current > 0) {
        const t = Math.min(1, (now - tweenStartMsRef.current) / tweenDurationMs);
        const eased = 1 - Math.pow(1 - t, 3);
        const nextDisplay: Record<string, number> = {};
        let changed = false;

        for (const sc of seatOrderedScores) {
          const fromVal = tweenFromRef.current[sc.playerId] ?? 0;
          const toVal = tweenToRef.current[sc.playerId] ?? fromVal;
          const curVal = t >= 1 ? toVal : Math.round(fromVal + (toVal - fromVal) * eased);
          nextDisplay[sc.playerId] = curVal;
          if (curVal !== displayedTotalsRef.current[sc.playerId]) {
            changed = true;
          }
        }
        if (changed) {
          setDisplayedTotals(nextDisplay);
        }
        if (t >= 1) {
          tweenStartMsRef.current = 0;
        }
      }

      // 4. 触发大法师加冕仪式
      if (!coronationFired && elapsed >= plan.coronationMs) {
        coronationFired = true;
        const allCats = new Set(plan.waves.map((w) => w.category));
        setRevealedCategories(allCats);
        setActiveWaveCategory(null);
        const finals = computeRunningTotalsAtCategories(seatOrderedScores, allCats, true);
        tweenFromRef.current = finals;
        tweenToRef.current = finals;
        tweenStartMsRef.current = 0;
        setDisplayedTotals(finals);
        setStage('CORONATION');
        playVictoryFanfare(diceSoundEnabled);
      }

      // 5. 庆典粒子播毕，彻底收束退订 RAF（零空转）
      if (elapsed >= plan.completeMs) {
        setStage('DONE');
      }
    });

    return () => {
      unsubscribe();
    };
  }, [diceSoundEnabled, isCeremonyRunning, plan, runId, seatOrderedScores, startTimeMs]);

  const activeCategoryMeta = activeWaveCategory
    ? SETTLEMENT_CATEGORY_META[activeWaveCategory]
    : null;

  const isCategoryRevealed = (cat: SettlementCategoryKey) =>
    isCrowned || !activeWaveSet.has(cat) || revealedCategories.has(cat);

  const tableRows = isCrowned ? rankedScores : seatOrderedScores;

  const gridColsClass =
    seatOrderedScores.length === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : seatOrderedScores.length === 3
        ? 'grid-cols-1 sm:grid-cols-3'
        : 'grid-cols-2 lg:grid-cols-4';

  return (
    <>
      {/* 60fps 跨容器飞分与加冕星辉 Canvas 浮层 */}
      <SettlementVfxLayer
        plan={plan}
        viewerPlayerId={effectiveViewerId}
        winnerIds={winnerIds}
        runId={runId}
        active={!minimized && stage !== 'DONE'}
        startTimeMs={startTimeMs}
      />

      <PeekableModal
        minimized={minimized}
        onMinimizedChange={onMinimizedChange}
        dockTitle="终局算分结算"
        dockBadge="复盘战局中"
        dockSubtitle={`胜者：${winnerNames.join(' & ')} · 点击返回榜单`}
        accent="amber"
        enableShortcut={enableShortcut}
        backdropClassName="z-50 bg-slate-950/78 backdrop-blur-[3px] overflow-y-auto"
        panelClassName="relative w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-3xl border border-amber-300/45 bg-[linear-gradient(170deg,rgba(17,22,40,0.97)_0%,rgba(9,13,26,0.98)_55%,rgba(6,8,18,0.99)_100%)] shadow-[0_24px_70px_rgba(2,6,23,0.88),inset_0_1px_0_rgba(253,230,138,0.18)] p-6 sm:p-7 space-y-5"
      >
        {({ peekButton, dragHeaderProps }) => (
          <>
            <ArcaneCornerFiligree color="rgba(251, 191, 36, 0.36)" size={18} inset={8} />

            {/* ==================== 顶部加冕标题栏 ==================== */}
            <div
              onPointerDown={dragHeaderProps.onPointerDown}
              title={dragHeaderProps.title}
              className={`relative text-center space-y-2 ${dragHeaderProps.className}`}
            >
              <div className="flex items-center justify-end gap-2 sm:absolute sm:right-0 sm:top-0">
                {!isCrowned ? (
                  <button
                    type="button"
                    onClick={snapToFinal}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-500/20 border border-amber-300/60 text-amber-100 hover:bg-amber-500/30 transition-colors cursor-pointer"
                  >
                    <FastForward className="w-3.5 h-3.5" />
                    跳过动画
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={replayCeremony}
                    title="重播水晶与声望飞入记分板的结算仪式动画"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800/90 border border-amber-300/35 text-amber-200 hover:bg-slate-700/90 hover:border-amber-300/70 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    重播结算
                  </button>
                )}
                {peekButton}
              </div>

              {/* 冠军皇冠纹章（Canvas 加冕光环锚点） */}
              <div
                key={isCrowned ? `crown-bloom-${runId}` : `crown-wait-${runId}`}
                data-settlement-crown="true"
                className={`inline-flex items-center justify-center w-14 h-14 rounded-2xl border transition-all duration-500 ${
                  isCrowned
                    ? 'bg-gradient-to-b from-amber-300/35 via-amber-500/25 to-orange-700/30 border-amber-200/80 text-amber-200 settlement-crown-bloom'
                    : 'bg-slate-900/90 border-amber-400/35 text-amber-300/75'
                }`}
              >
                <Crown className="w-8 h-8" />
              </div>

              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-wide text-white drop-shadow-[0_2px_12px_rgba(251,191,36,0.2)]">
                {isCrowned ? '三年锦标赛圆满落幕' : '三年锦标赛 · 终局声望结算'}
              </h2>

              {isCrowned ? (
                <p
                  key={`winner-banner-${runId}`}
                  className="text-lg font-extrabold bg-gradient-to-r from-amber-100 via-yellow-300 to-amber-200 bg-clip-text text-transparent settlement-chip-pop"
                >
                  大法师桂冠：{winnerNames.join(' & ')}
                  {winnerNames.length > 1 ? '（共享胜利）' : ''}
                </p>
              ) : (
                <p className="text-sm font-bold text-amber-200/90 flex items-center justify-center gap-2 min-h-[28px]">
                  {activeCategoryMeta ? (
                    <span
                      key={activeCategoryMeta.key}
                      className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full border text-xs font-extrabold settlement-chip-pop ${activeCategoryMeta.chipClass}`}
                    >
                      <span>{activeCategoryMeta.symbol}</span>
                      <span>正在结算：{activeCategoryMeta.labelZh}</span>
                    </span>
                  ) : (
                    <span className="text-slate-300">正在汇总诸位大法师的三年声望…</span>
                  )}
                </p>
              )}

              <p className="text-xs text-slate-400">
                共历经 {state.board.round} 轮 · 对局种子 #{state.initialSeed} · 平局决胜依据：场上已召唤卡牌总数
              </p>

              {/* 结算仪式进度条（仅展示本局实际触发的非零维度） */}
              {plan.waves.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                  {plan.waves.map((wave) => {
                    const meta = SETTLEMENT_CATEGORY_META[wave.category];
                    const done = isCategoryRevealed(wave.category);
                    const current = !isCrowned && activeWaveCategory === wave.category;
                    return (
                      <span
                        key={wave.category}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all duration-300 ${
                          current
                            ? `${meta.chipClass} scale-105 shadow-sm`
                            : done
                              ? 'bg-slate-800/80 border-amber-300/25 text-slate-200'
                              : 'bg-slate-950/60 border-slate-800 text-slate-500'
                        }`}
                      >
                        <span>{meta.symbol}</span>
                        <span>{meta.shortLabelZh}</span>
                      </span>
                    );
                  })}
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all duration-300 ${
                      isCrowned
                        ? 'bg-amber-400/25 border-amber-300/75 text-amber-100 shadow-sm'
                        : 'bg-slate-950/60 border-slate-800 text-slate-500'
                    }`}
                  >
                    <Crown className="w-2.5 h-2.5" />
                    加冕
                  </span>
                </div>
              )}
            </div>

            <ArcaneDivider />

            {/* ==================== 中段：法师实时记分席（接收飞行光球的目标面板） ==================== */}
            <div className={`grid gap-3 ${gridColsClass}`}>
              {seatOrderedScores.map((sc) => {
                const player = state.players.find((p) => p.id === sc.playerId)!;
                const boardTheme = getPlayerBoardTheme(player.color);
                const isWinner = winnerSet.has(sc.playerId);
                const showWinnerAura = isCrowned && isWinner;
                const displayTotal = displayedTotals[sc.playerId] ?? 0;
                const barPercent = Math.max(
                  displayTotal > 0 ? 6 : 2,
                  Math.min(100, (Math.max(0, displayTotal) / plan.maxScoreScale) * 100),
                );
                const hitKey = hitPulseByPlayer[sc.playerId] ?? 0;

                return (
                  <div
                    key={sc.playerId}
                    style={{ background: boardTheme.surfaceBg }}
                    className={`relative overflow-hidden rounded-2xl border p-3.5 space-y-2.5 transition-all duration-500 ${
                      showWinnerAura
                        ? 'border-amber-300/95 settlement-winner-card-reveal'
                        : boardTheme.borderCls
                    }`}
                  >
                    {/* 秘社顶部色带 + 微雕四角 */}
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r ${
                        showWinnerAura
                          ? 'from-amber-400 via-yellow-200 to-orange-400'
                          : boardTheme.crestBand
                      }`}
                    />
                    <ArcaneCornerFiligree
                      color={showWinnerAura ? 'rgba(253, 224, 71, 0.55)' : boardTheme.filigreeColor}
                      size={12}
                      inset={4}
                    />

                    {/* 玩家名称 + 冠军角标 */}
                    <div className="relative flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <SorcererMedallion color={player.color} size="sm" />
                        <span className="font-bold text-sm text-white truncate">{player.name}</span>
                      </div>
                      {showWinnerAura ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-400/30 to-orange-400/25 border border-amber-300/80 text-amber-100 text-[10px] font-black shrink-0 settlement-chip-pop">
                          <Crown className="w-3 h-3 text-amber-300" />
                          冠军
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {boardTheme.houseZh}
                        </span>
                      )}
                    </div>

                    {/* 实时滚分数字（飞行光球精准落点锚点） */}
                    <div className="relative flex items-baseline justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-400">累计声望</span>
                      <div
                        data-settlement-target={sc.playerId}
                        key={`score-${sc.playerId}-${hitKey}-${isCrowned ? 'f' : 't'}`}
                        className={`font-mono text-3xl font-black tracking-tight tabular-nums ${
                          showWinnerAura ? 'text-amber-200' : 'text-amber-300'
                        } ${hitKey > 0 ? 'settlement-score-hit' : ''}`}
                      >
                        {displayTotal}
                      </div>
                    </div>

                    {/* 动态声望进度条 */}
                    <div className="relative h-2 rounded-full bg-slate-950/85 border border-white/10 overflow-hidden shadow-[inset_0_1px_4px_rgba(0,0,0,0.85)]">
                      <div
                        className={`h-full rounded-full transition-[width] duration-300 ease-out ${
                          showWinnerAura
                            ? 'bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.65)]'
                            : 'bg-gradient-to-r from-violet-500 via-fuchsia-400 to-amber-300'
                        }`}
                        style={{ width: `${barPercent}%` }}
                      />
                    </div>

                    {/* 已飞入入账的分数来源胶囊 */}
                    <div className="relative flex flex-wrap gap-1 min-h-[22px]">
                      {plan.waves.map((wave) => {
                        if (!isCategoryRevealed(wave.category)) return null;
                        const delta = getScoreCategoryDelta(sc, wave.category);
                        if (delta === 0) return null;
                        const meta = SETTLEMENT_CATEGORY_META[wave.category];
                        const isNeg = delta < 0;
                        return (
                          <span
                            key={`${wave.category}-${runId}`}
                            className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-md border text-[10px] font-bold font-mono settlement-chip-pop ${
                              isNeg
                                ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                                : meta.chipClass
                            }`}
                            title={meta.labelZh}
                          >
                            <span>{meta.symbol}</span>
                            <span>{formatSignedDelta(delta)}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* ==================== 下段：逐项算分明细表 ==================== */}
            <div className="overflow-x-auto rounded-2xl border border-amber-200/20 bg-slate-950/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-900/90 text-slate-300 text-xs uppercase border-b border-amber-200/15">
                  <tr>
                    <th className="px-3.5 py-2.5">排名</th>
                    <th className="px-3.5 py-2.5">法师</th>
                    <th
                      className={`px-3.5 py-2.5 text-right transition-colors ${
                        activeWaveCategory === 'crystals' ? 'text-fuchsia-200 bg-fuchsia-500/15' : ''
                      }`}
                    >
                      水晶
                    </th>
                    <th
                      className={`px-3.5 py-2.5 text-right transition-colors ${
                        activeWaveCategory === 'cardPrestige' ? 'text-sky-200 bg-sky-500/15' : ''
                      }`}
                    >
                      场上牌分
                    </th>
                    <th
                      className={`px-3.5 py-2.5 text-right transition-colors ${
                        activeWaveCategory === 'endGameBonus'
                          ? 'text-emerald-200 bg-emerald-500/15'
                          : ''
                      }`}
                    >
                      终局牌加分
                    </th>
                    <th
                      className={`px-3.5 py-2.5 text-right transition-colors ${
                        activeWaveCategory === 'specialAbilityBonus'
                          ? 'text-violet-200 bg-violet-500/15'
                          : ''
                      }`}
                    >
                      能力标记
                    </th>
                    {showDestinyColumn && (
                      <th
                        className={`px-3.5 py-2.5 text-right text-amber-200 transition-colors ${
                          activeWaveCategory === 'destinyBonus'
                            ? 'text-amber-100 bg-amber-500/20'
                            : ''
                        }`}
                      >
                        命运点奖励
                      </th>
                    )}
                    <th
                      className={`px-3.5 py-2.5 text-right transition-colors ${
                        activeWaveCategory === 'handPenalty' ? 'text-rose-200 bg-rose-500/15' : ''
                      }`}
                    >
                      手牌罚分
                    </th>
                    <th
                      className={`px-3.5 py-2.5 text-right transition-colors ${
                        activeWaveCategory === 'bonusPenalty' ? 'text-rose-200 bg-rose-500/15' : ''
                      }`}
                    >
                      奖励扣分
                    </th>
                    <th className="px-3.5 py-2.5 text-right">场上牌数</th>
                    <th className="px-3.5 py-2.5 text-right text-amber-300">最终声望</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {tableRows.map((sc, idx) => {
                    const player = state.players.find((p) => p.id === sc.playerId)!;
                    const isWinner = winnerSet.has(sc.playerId);
                    const rowWinnerHighlight = isCrowned && isWinner;
                    return (
                      <tr
                        key={sc.playerId}
                        className={`transition-colors duration-300 ${
                          rowWinnerHighlight
                            ? 'bg-amber-500/12 text-white font-semibold'
                            : 'text-slate-300'
                        }`}
                      >
                        <td className="px-3.5 py-2.5">
                          {!isCrowned ? (
                            <span className="text-slate-500 font-mono text-xs">—</span>
                          ) : isWinner ? (
                            <span className="inline-flex items-center gap-1 text-amber-300 font-bold">
                              <Crown className="w-4 h-4" /> #1
                            </span>
                          ) : (
                            `#${idx + 1}`
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <span className="inline-flex items-center gap-1.5">
                            <SorcererMedallion color={player.color} size="xs" />
                            <span>{player.name}</span>
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-right text-fuchsia-300 font-mono">
                          {isCategoryRevealed('crystals') ? `+${sc.crystals}` : '···'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right text-sky-300 font-mono">
                          {isCategoryRevealed('cardPrestige')
                            ? sc.cardPrestige >= 0
                              ? `+${sc.cardPrestige}`
                              : sc.cardPrestige
                            : '···'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right text-emerald-300 font-mono">
                          {isCategoryRevealed('endGameBonus') ? `+${sc.endGameBonus}` : '···'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right text-violet-300 font-mono">
                          {isCategoryRevealed('specialAbilityBonus')
                            ? (sc.specialAbilityBonus ?? 0) >= 0
                              ? `+${sc.specialAbilityBonus ?? 0}`
                              : sc.specialAbilityBonus
                            : '···'}
                        </td>
                        {showDestinyColumn && (
                          <td className="px-3.5 py-2.5 text-right text-amber-300 font-mono">
                            {isCategoryRevealed('destinyBonus') ? (
                              <>
                                ✦{sc.destinyPoints ?? 0}
                                {(sc.destinyBonus ?? 0) > 0 ? ` (+${sc.destinyBonus})` : ''}
                              </>
                            ) : (
                              '···'
                            )}
                          </td>
                        )}
                        <td className="px-3.5 py-2.5 text-right text-rose-300 font-mono">
                          {isCategoryRevealed('handPenalty') ? `-${sc.handPenalty}` : '···'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right text-rose-300 font-mono">
                          {isCategoryRevealed('bonusPenalty') ? `-${sc.bonusPenalty}` : '···'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right text-slate-300">
                          {sc.cardsInPlayCount} 张
                        </td>
                        <td className="px-3.5 py-2.5 text-right text-xl font-extrabold font-mono text-amber-300 tabular-nums">
                          {displayedTotals[sc.playerId] ?? 0}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* ==================== 底部操作按钮 ==================== */}
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {!isOnlineMatch && matchOptions && (
                <button
                  type="button"
                  onClick={() =>
                    startLocalMatch({
                      ...matchOptions,
                      seed: undefined,
                    })
                  }
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl font-extrabold bg-gradient-to-b from-amber-400 via-amber-500 to-orange-600 border border-amber-200/65 text-slate-950 hover:brightness-110 shadow-[0_4px_14px_rgba(245,158,11,0.3),inset_0_1px_0_rgba(255,255,255,0.45)] cursor-pointer transition-all"
                >
                  <RotateCcw className="w-4 h-4" />
                  再来一局
                </button>
              )}
              {isOnlineHost && (
                <button
                  type="button"
                  onClick={rematchOnlineGame}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl font-extrabold bg-gradient-to-b from-amber-400 via-amber-500 to-orange-600 border border-amber-200/65 text-slate-950 hover:brightness-110 shadow-[0_4px_14px_rgba(245,158,11,0.3),inset_0_1px_0_rgba(255,255,255,0.45)] cursor-pointer transition-all"
                >
                  <RotateCcw className="w-4 h-4" />
                  再来一局（返回备战室）
                </button>
              )}
              {isOnlineMatch && (
                <button
                  type="button"
                  onClick={leaveOnlineRoom}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold bg-slate-800/90 text-slate-100 border border-slate-600/80 hover:bg-slate-700 cursor-pointer transition-colors"
                >
                  返回联机大厅
                </button>
              )}
              <button
                type="button"
                onClick={returnToHome}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold bg-slate-800/90 text-slate-100 border border-slate-600/80 hover:bg-slate-700 cursor-pointer transition-colors"
              >
                <Home className="w-4 h-4" />
                返回首页配置
              </button>
            </div>
          </>
        )}
      </PeekableModal>
    </>
  );
}
