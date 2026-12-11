import type { CardInstance, GameState } from '@seasons/engine';
import { getCardDefinition } from '@seasons/game-data';
import { ArrowRight, BookOpen, Bot, CheckCircle2, Layers, Sparkles, Wand2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useGameStore } from '../store/gameStore';
import {
  buildDraftedCardsSignature,
  createInitialSplitAssignments,
  getSplitColumnCards,
  type YearBucket,
} from '../utils/preludeSplit';
import { buildTurnOrderLookup, computeRoundTurnOrder } from '../utils/turnOrder';
import { PlayerLatencyBadge } from './PlayerLatencyBadge';
import { PowerCard } from './PowerCard';
import { PlayerOrderBadge } from './TurnOrderBar';

interface Props {
  state: GameState;
  viewerPlayerId: string;
  isBotTurn: boolean;
}

export function PreludeStage({ state, viewerPlayerId, isBotTurn }: Props) {
  const sendCommand = useGameStore((s) => s.sendCommand);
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
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [showDraftedDrawer, setShowDraftedDrawer] = useState(true);

  // Split UI state: cardInstanceId -> 0 (pool) | 1 | 2 | 3
  const [assignments, setAssignments] = useState<Record<string, YearBucket>>({});
  const [focusedCardId, setFocusedCardId] = useState<string | null>(null);

  const currentPack: CardInstance[] = useMemo(
    () => prelude?.draftPacks[viewerPlayerId] ?? [],
    [prelude, viewerPlayerId],
  );
  const draftedCards: CardInstance[] = useMemo(
    () => prelude?.draftedCards[viewerPlayerId] ?? [],
    [prelude, viewerPlayerId],
  );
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

  // Reset local selection when player / draftRound / phase changes
  useEffect(() => {
    setSelectedDraftId(null);
  }, [viewerPlayerId, prelude?.draftRound, state.phase]);

  // Reset split assignments only when entering PRELUDE_SPLIT, switching viewer, or the drafted card IDs actually change
  useEffect(() => {
    if (state.phase === 'PRELUDE_SPLIT') {
      const cardIds = draftedCardIdsKey ? draftedCardIdsKey.split('|') : [];
      setAssignments(createInitialSplitAssignments(cardIds));
      setFocusedCardId(cardIds[0] ?? null);
    }
  }, [state.phase, viewerPlayerId, draftedCardIdsKey]);

  const draftedStats = useMemo(() => {
    let items = 0;
    let familiars = 0;
    let totalPrestige = 0;
    for (const c of draftedCards) {
      const def = getCardDefinition(c.cardId);
      if (def.category === 'ITEM') items += 1;
      else familiars += 1;
      totalPrestige += def.prestigePoints;
    }
    return { items, familiars, totalPrestige };
  }, [draftedCards]);

  const bucketCounts = useMemo(() => {
    const counts = { 0: 0, 1: 0, 2: 0, 3: 0 };
    for (const c of draftedCards) {
      const b = assignments[c.instanceId] ?? 0;
      counts[b] += 1;
    }
    return counts;
  }, [draftedCards, assignments]);

  const assignCardToBucket = useCallback(
    (cardId: string, bucket: YearBucket) => {
      if (mySubmitted) return;
      setAssignments((prev) => {
        if (bucket !== 0) {
          const currentInBucket = Object.entries(prev).filter(
            ([id, b]) => b === bucket && id !== cardId,
          ).length;
          if (currentInBucket >= 3) {
            return prev;
          }
        }
        return { ...prev, [cardId]: bucket };
      });
    },
    [mySubmitted],
  );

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

  // ==================== 阶段 1：序章 9 选 9 轮抽 ====================
  if (state.phase === 'PRELUDE_DRAFT') {
    const myLockedId = prelude.pendingDraftPicks[viewerPlayerId];
    const viewerIdx = state.players.findIndex((p) => p.id === viewerPlayerId);
    const nextClockwisePlayer = state.players[(viewerIdx + 1) % state.players.length]!;

    return (
      <div className="flex-1 min-h-0 flex flex-col gap-4 p-4 overflow-y-auto">
        {/* 顶部轮抽进度横幅 */}
        <div className="rounded-2xl border border-amber-400/35 bg-slate-900/90 px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-lg">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-amber-500/20 text-amber-200 border border-amber-400/40">
                <Sparkles className="w-3.5 h-3.5" />
                序章 · 9 选 9 力量卡牌轮抽
              </span>
              <span className="text-xs font-bold text-slate-300">
                第 {prelude.draftRound} / 8 轮选牌（第 9 张自动收入）
              </span>
            </div>
            <p className="text-xs text-slate-300 flex items-center gap-1.5 flex-wrap">
              当前操作：<strong className="text-white">{viewerPlayer.name}</strong>
              <span className="text-slate-500">·</span>
              选定 1 张后，其余牌包顺时针传给
              <strong className="text-sky-300 inline-flex items-center gap-1">
                <ArrowRight className="w-3 h-3" />
                {nextClockwisePlayer.name}
              </strong>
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
                  className={`inline-flex flex-col px-2.5 py-1 rounded-xl text-xs font-semibold border ${
                    locked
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
        <div className="rounded-2xl border border-slate-700/80 bg-slate-900/75 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-white">
                {viewerPlayer.name} 的当前轮抽包（剩余 {currentPack.length} 张）
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                悬停任意卡牌放大查看详细效果与官方裁定；点击选中后确认锁定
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
                    onClick={() =>
                      sendCommand({ playerId: viewerPlayerId, type: 'DRAFT_CANCEL_LOCK' })
                    }
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 border border-slate-600 text-slate-200 hover:border-amber-400 cursor-pointer"
                  >
                    取消锁定重选
                  </button>
                )}
                <button
                  type="button"
                  disabled={!selectedDraftId || myLockedId !== null}
                  onClick={() => {
                    if (!selectedDraftId) return;
                    sendCommand({
                      playerId: viewerPlayerId,
                      type: 'DRAFT_PICK_CARD',
                      cardInstanceId: selectedDraftId,
                    });
                  }}
                  className="px-5 py-2 rounded-xl text-xs font-extrabold bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 hover:brightness-110 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed shadow-md"
                >
                  确认选定该牌
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap justify-center gap-3 py-1">
            {currentPack.map((card) => {
              const isSelected = selectedDraftId === card.instanceId || myLockedId === card.instanceId;
              return (
                <PowerCard
                  key={card.instanceId}
                  cardId={card.cardId}
                  instance={card}
                  playerCount={state.config.playerCount}
                  useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                  actionable={!isBotTurn && myLockedId === null}
                  selected={isSelected}
                  onClick={
                    !isBotTurn && myLockedId === null
                      ? () => setSelectedDraftId(card.instanceId)
                      : undefined
                  }
                />
              );
            })}
          </div>
        </div>

        {/* 可折叠已选牌抽屉 + 构成统计条 */}
        <div className="rounded-2xl border border-slate-700/80 bg-slate-950/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowDraftedDrawer((v) => !v)}
              className="inline-flex items-center gap-2 text-xs font-extrabold text-slate-200 hover:text-white cursor-pointer"
            >
              <Layers className="w-4 h-4 text-violet-300" />
              已选牌库（{draftedCards.length} / 9）
              <span className="text-[11px] font-normal text-slate-400">
                {showDraftedDrawer ? '收起 ▲' : '展开 ▼'}
              </span>
            </button>

            <div className="flex items-center gap-3 text-xs">
              <span className="px-2 py-0.5 rounded bg-violet-500/20 border border-violet-400/35 text-violet-200">
                魔器 {draftedStats.items}
              </span>
              <span className="px-2 py-0.5 rounded bg-orange-500/20 border border-orange-400/35 text-orange-200">
                神仆 {draftedStats.familiars}
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/35 text-amber-200">
                牌面总声望 {draftedStats.totalPrestige}
              </span>
            </div>
          </div>

          {showDraftedDrawer && (
            <div className="flex flex-wrap gap-2.5 pt-1">
              {draftedCards.length === 0 ? (
                <div className="text-xs text-slate-500 italic py-2">
                  尚未选定任何卡牌，请从上方当前轮抽包中挑选你的第 1 张牌。
                </div>
              ) : (
                draftedCards.map((card) => (
                  <PowerCard
                    key={card.instanceId}
                    cardId={card.cardId}
                    instance={card}
                    playerCount={state.config.playerCount}
                    useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                    compact
                  />
                ))
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== 阶段 2：三年藏书 3+3+3 分堆 ====================
  const isReadyToSubmit =
    !mySubmitted && bucketCounts[1] === 3 && bucketCounts[2] === 3 && bucketCounts[3] === 3;

  const handleAutoFill = () => {
    if (mySubmitted) return;
    const next: Record<string, YearBucket> = {};
    draftedCards.forEach((c, idx) => {
      next[c.instanceId] = (Math.floor(idx / 3) + 1) as 1 | 2 | 3;
    });
    setAssignments(next);
  };

  const handleResetSplit = () => {
    if (mySubmitted) return;
    const next: Record<string, YearBucket> = {};
    for (const c of draftedCards) next[c.instanceId] = 0;
    setAssignments(next);
  };

  const handleSubmitSplit = () => {
    if (!isReadyToSubmit) return;
    const y1 = draftedCards.filter((c) => assignments[c.instanceId] === 1).map((c) => c.instanceId);
    const y2 = draftedCards.filter((c) => assignments[c.instanceId] === 2).map((c) => c.instanceId);
    const y3 = draftedCards.filter((c) => assignments[c.instanceId] === 3).map((c) => c.instanceId);
    if (y1.length !== 3 || y2.length !== 3 || y3.length !== 3) return;
    sendCommand({
      playerId: viewerPlayerId,
      type: 'SPLIT_LIBRARIES',
      year1: [y1[0]!, y1[1]!, y1[2]!],
      year2: [y2[0]!, y2[1]!, y2[2]!],
      year3: [y3[0]!, y3[1]!, y3[2]!],
    });
  };

  const unassignedCards = mySubmitted
    ? []
    : draftedCards.filter((c) => (assignments[c.instanceId] ?? 0) === 0);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-4 p-4 overflow-y-auto">
      {/* 顶部藏书分堆横幅 */}
      <div className="rounded-2xl border border-emerald-400/35 bg-slate-900/90 px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-lg">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-emerald-500/20 text-emerald-200 border border-emerald-400/40">
              <BookOpen className="w-3.5 h-3.5" />
              序章 · 构筑三年藏书（3 + 3 + 3）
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
            将 9 张轮抽牌分为第 1 年初始手牌（3 张）、第 2 年藏书 II（3 张）与第 3 年藏书 III（3 张）。点击卡牌下方按钮或按键盘{' '}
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
                    className={`inline-flex flex-col px-2.5 py-1 rounded-xl text-xs font-semibold border ${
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
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-200 px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/40">
              <CheckCircle2 className="w-4 h-4 text-emerald-300" />
              已锁定三年藏书，等待其他玩家完成分堆…
            </span>
          ) : (
            <>
              <button
                type="button"
                onClick={handleAutoFill}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 border border-slate-600 text-slate-200 hover:border-amber-400 cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5 text-amber-300" />
                一键均分
              </button>
              <button
                type="button"
                onClick={handleResetSplit}
                className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 border border-slate-700 text-slate-300 hover:border-slate-500 cursor-pointer"
              >
                重置
              </button>
              <button
                type="button"
                disabled={!isReadyToSubmit}
                onClick={handleSubmitSplit}
                className="px-5 py-2 rounded-xl text-xs font-extrabold bg-gradient-to-r from-emerald-400 to-teal-400 text-slate-950 hover:brightness-110 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed shadow-md"
              >
                锁定三年藏书 ({bucketCounts[1]}/{bucketCounts[2]}/{bucketCounts[3]})
              </button>
            </>
          )}
        </div>
      </div>

      {/* 未分配池 */}
      {unassignedCards.length > 0 && (
        <div className="rounded-2xl border border-slate-700/80 bg-slate-900/75 p-4 space-y-3">
          <div className="text-xs font-bold text-slate-300">
            待分配卡牌 ({unassignedCards.length}) — 点击卡牌聚焦，按 1/2/3 或直接点下方年份按钮分配：
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            {unassignedCards.map((card) => (
              <div key={card.instanceId} className="flex flex-col items-center gap-1.5">
                <PowerCard
                  cardId={card.cardId}
                  instance={card}
                  playerCount={state.config.playerCount}
                  useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                  selected={focusedCardId === card.instanceId}
                  onClick={() => setFocusedCardId(card.instanceId)}
                />
                <div className="flex items-center gap-1">
                  {([1, 2, 3] as const).map((yr) => (
                    <button
                      key={yr}
                      type="button"
                      disabled={bucketCounts[yr] >= 3 || isBotTurn}
                      onClick={() => assignCardToBucket(card.instanceId, yr)}
                      className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-800 border border-slate-600 hover:border-amber-400 hover:text-amber-200 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                    >
                      第{yr}年
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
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
              badge: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
            },
            {
              year: 2 as const,
              title: '第 2 年 · 藏书 II',
              subtitle: '跨入第 2 年时自动入手，适合中期爆发与交互牌',
              accent: 'border-sky-400/50 bg-sky-950/20',
              badge: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
            },
            {
              year: 3 as const,
              title: '第 3 年 · 藏书 III',
              subtitle: '跨入第 3 年时自动入手，适合高费大点数与终局计分牌',
              accent: 'border-violet-400/50 bg-violet-950/20',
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
          return (
            <div
              key={col.year}
              className={`rounded-2xl border p-4 flex flex-col gap-3 ${col.accent}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-extrabold text-white">{col.title}</h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">{col.subtitle}</p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-lg text-xs font-extrabold border shrink-0 ${
                    colCards.length === 3
                      ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                      : col.badge
                  }`}
                >
                  {colCards.length} / 3
                </span>
              </div>

              <div className="flex flex-wrap justify-center gap-2.5 flex-1 content-start">
                {colCards.length === 0 ? (
                  <div className="w-full py-8 rounded-xl border border-dashed border-slate-700/80 text-center text-xs text-slate-500">
                    尚未放入卡牌
                  </div>
                ) : (
                  colCards.map((card) => (
                    <div key={card.instanceId} className="flex flex-col items-center gap-1">
                      <PowerCard
                        cardId={card.cardId}
                        instance={card}
                        playerCount={state.config.playerCount}
                        useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                        onClick={
                          mySubmitted || isBotTurn
                            ? undefined
                            : () => assignCardToBucket(card.instanceId, 0)
                        }
                      />
                      {!mySubmitted && !isBotTurn && (
                        <button
                          type="button"
                          onClick={() => assignCardToBucket(card.instanceId, 0)}
                          className="text-[10px] text-slate-400 hover:text-rose-300 cursor-pointer"
                        >
                          移回待分配
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
