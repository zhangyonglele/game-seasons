import type { GameState } from '@seasons/engine';
import type { Season } from '@seasons/game-data';
import {
  BellRing,
  Check,
  Clock,
  Dices,
  PanelRightOpen,
  Sparkles,
} from 'lucide-react';
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { SEASON_LABELS } from '../data/cardTexts';
import { computeTimeDieAdvancePreview } from '../utils/timeTrackPreview';
import { formatDieFaceDetails } from './dice3d/faceSummary';
import { CrystalBadge, ElementIcon, PipsView } from './ElementIcon';

export interface DiceArenaDockProps {
  state: GameState;
  viewerPlayerId: string;
  isBotTurn: boolean;
  /** 联机观战态（无操作权） */
  isSpectator?: boolean;
  isTimeDieSealBeat: boolean;
  /** 是否处于可见停靠状态（仅可见时挂载 data-tray-die-id / data-tutorial-target 锚点） */
  active: boolean;
  onExpand: () => void;
  onSkipSealBeat: () => void;
}

const SEASON_DOCK_THEMES: Record<
  Season,
  {
    feltBg: string;
    border: string;
    headerBadge: string;
    dieChip: string;
  }
> = {
  winter: {
    feltBg:
      'linear-gradient(180deg, rgba(14, 38, 72, 0.96) 0%, rgba(8, 22, 44, 0.98) 65%, rgba(5, 13, 28, 0.99) 100%)',
    border: 'border-sky-400/35',
    headerBadge: 'bg-sky-500/20 border-sky-400/45 text-sky-200',
    dieChip: 'border-sky-400/35 bg-sky-950/60',
  },
  spring: {
    feltBg:
      'linear-gradient(180deg, rgba(13, 58, 42, 0.96) 0%, rgba(8, 34, 25, 0.98) 65%, rgba(5, 20, 15, 0.99) 100%)',
    border: 'border-emerald-400/35',
    headerBadge: 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200',
    dieChip: 'border-emerald-400/35 bg-emerald-950/60',
  },
  summer: {
    feltBg:
      'linear-gradient(180deg, rgba(78, 48, 14, 0.96) 0%, rgba(44, 26, 9, 0.98) 65%, rgba(24, 14, 5, 0.99) 100%)',
    border: 'border-amber-400/40',
    headerBadge: 'bg-amber-500/20 border-amber-400/45 text-amber-200',
    dieChip: 'border-amber-400/35 bg-amber-950/60',
  },
  autumn: {
    feltBg:
      'linear-gradient(180deg, rgba(78, 20, 32, 0.96) 0%, rgba(44, 11, 19, 0.98) 65%, rgba(24, 6, 11, 0.99) 100%)',
    border: 'border-rose-400/40',
    headerBadge: 'bg-rose-500/20 border-rose-400/45 text-rose-200',
    dieChip: 'border-rose-400/35 bg-rose-950/60',
  },
};

const PLAYER_DOT_COLORS: Record<string, string> = {
  blue: 'bg-sky-400',
  green: 'bg-emerald-400',
  yellow: 'bg-amber-400',
  red: 'bg-rose-400',
};

const PLAYER_OWNER_PILL: Record<string, string> = {
  blue: 'border-sky-400/50 bg-sky-500/15 text-sky-200',
  green: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
  yellow: 'border-amber-400/50 bg-amber-500/15 text-amber-200',
  red: 'border-rose-400/50 bg-rose-500/15 text-rose-200',
};

const DOCK_SWIPE_OPEN_THRESHOLD = 44;

function isInteractiveChild(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('button, a, input, select, textarea, [role="button"]'));
}

/**
 * 骰池收起至战场右侧时的实时停靠面板：
 * - 完整保留己方战场视野的同时，实时同步本轮剩余骰面、他人选骰进度与轮次顺位；
 * - 轮到本人选骰/掷骰时高亮提醒，点击展开按钮或向左拖拽面板即可无闪烁恢复 3D 丝绒掷骰池；
 * - 停靠态下提供 data-tray-die-id 锚点，使对手选骰飞入动效自然从侧边骰池起飞。
 */
export const DiceArenaDock = memo(function DiceArenaDock({
  state,
  viewerPlayerId,
  isBotTurn,
  isSpectator = false,
  isTimeDieSealBeat,
  active,
  onExpand,
  onSkipSealBeat,
}: DiceArenaDockProps) {
  const season = state.board.season;
  const seasonMeta = SEASON_LABELS[season];
  const theme = SEASON_DOCK_THEMES[season];
  const firstPlayer = state.players[state.firstPlayerIndex]!;
  const activePlayer = state.players[state.activePlayerIndex]!;
  const seasonPoolDice = state.board.seasonDicePool[season];

  const isHumanRollTurn =
    !isSpectator &&
    !isTimeDieSealBeat &&
    state.phase === 'ROUND_ROLL_DICE' &&
    !isBotTurn &&
    activePlayer.id === viewerPlayerId;

  const isHumanPickTurn =
    !isSpectator &&
    !isTimeDieSealBeat &&
    state.phase === 'ROUND_PICK_DICE' &&
    !isBotTurn &&
    activePlayer.id === viewerPlayerId;

  const isViewerActionNeeded = isHumanRollTurn || isHumanPickTurn;

  const pickOrderPlayers = useMemo(() => {
    const n = state.players.length;
    return Array.from(
      { length: n },
      (_, offset) => state.players[(state.firstPlayerIndex + offset) % n]!,
    );
  }, [state.players, state.firstPlayerIndex]);

  const unpickedCount = useMemo(
    () =>
      state.board.currentRoundDice.filter(
        (d) => !state.players.some((p) => p.selectedDieId === d.id),
      ).length,
    [state.board.currentRoundDice, state.players],
  );

  const timeDie = state.board.currentRoundDice.find((d) => d.id === state.board.unpickedDieId);
  const timeDiePreview = useMemo(() => {
    if (!isTimeDieSealBeat || !timeDie) return null;
    const face = timeDie.faces[timeDie.currentFaceIndex]!;
    return computeTimeDieAdvancePreview({
      year: state.board.year,
      month: state.board.month,
      pips: face.pips,
      pendingGameEndAfterRound: state.board.pendingGameEndAfterRound,
    });
  }, [
    isTimeDieSealBeat,
    timeDie,
    state.board.year,
    state.board.month,
    state.board.pendingGameEndAfterRound,
  ]);

  // 支持向左滑动停靠条快捷展开骰池（拖动期直控 DOM transform，0 次 React 逐像素重渲染）
  const asideRef = useRef<HTMLElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const swipedRef = useRef(false);

  const handleDockPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!active || e.button !== 0 || isInteractiveChild(e.target)) return;

      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      let latestDx = 0;
      swipedRef.current = false;

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!dragging) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          if (dx < -8 && Math.abs(dx) > Math.abs(dy) * 1.15) {
            dragging = true;
            setIsDragging(true);
          } else {
            cleanup();
            return;
          }
        }
        latestDx = Math.min(0, Math.max(-120, dx));
        if (asideRef.current) {
          asideRef.current.style.transform = `translate3d(${latestDx}px, 0, 0)`;
        }
      };

      const onUp = () => {
        cleanup();
        if (dragging) {
          swipedRef.current = true;
          if (asideRef.current) {
            asideRef.current.style.transform = '';
          }
          if (Math.abs(latestDx) >= DOCK_SWIPE_OPEN_THRESHOLD) {
            onExpand();
          }
          setIsDragging(false);
        }
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [active, onExpand],
  );

  return (
    <aside
      ref={asideRef}
      aria-label="已收起的季节骰池"
      data-tutorial-target={active ? 'dice-stage' : undefined}
      onPointerDown={handleDockPointerDown}
      className={`shrink-0 h-full py-2.5 pr-2.5 flex flex-col select-none ${
        isDragging
          ? 'transition-none'
          : 'transition-[width,opacity,transform,padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
      } ${
        active
          ? 'w-[244px] xl:w-[266px] opacity-100 translate-x-0 pointer-events-auto'
          : 'w-0 pr-0 opacity-0 translate-x-6 overflow-hidden pointer-events-none'
      }`}
    >
      {/* 胡桃木描边外框 */}
      <div
        className={`relative flex-1 min-h-0 flex flex-col rounded-2xl p-1 bg-gradient-to-b from-[#694024] via-[#3e2313] to-[#26140a] shadow-[-10px_8px_28px_rgba(0,0,0,0.62)] border ${
          isViewerActionNeeded
            ? 'border-amber-300/85 modal-dock-pulse'
            : 'border-amber-500/40'
        }`}
      >
        {/* 内嵌丝绒停靠体 */}
        <div
          className={`flex-1 min-h-0 flex flex-col rounded-[14px] border overflow-hidden ${theme.border}`}
          style={{ background: theme.feltBg }}
        >
          {/* 顶部：季节标牌 + 展开主按钮 */}
          <div className="p-2.5 pb-2 border-b border-white/10 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-1.5">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${theme.headerBadge}`}
              >
                <Dices className="w-3 h-3 shrink-0" />
                {seasonMeta.zh}季骰池
              </span>
              <span className="text-[10px] text-slate-400 font-medium">
                第{state.board.year}年 · 第{state.board.round}轮
              </span>
            </div>

            <button
              type="button"
              onClick={onExpand}
              title="展开 3D 丝绒掷骰池（快捷键 V，或向左拖动侧栏）"
              className={`group w-full py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-[0.98] ${
                isViewerActionNeeded
                  ? 'bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 shadow-lg shadow-amber-500/30 hover:brightness-110'
                  : 'bg-amber-500/18 hover:bg-amber-500/28 border border-amber-400/55 hover:border-amber-300/80 text-amber-100'
              }`}
            >
              <PanelRightOpen className="w-3.5 h-3.5 shrink-0 transition-transform duration-200 group-hover:-translate-x-0.5" />
              <span>
                {isHumanPickTurn
                  ? '展开骰池 · 立即选骰'
                  : isHumanRollTurn
                    ? '展开骰池 · 掷季节骰'
                    : isTimeDieSealBeat
                      ? '展开时间骰预览'
                      : '展开骰池'}
              </span>
              <span
                className={`ml-0.5 px-1 py-0.2 rounded text-[9px] font-mono ${
                  isViewerActionNeeded
                    ? 'bg-slate-950/20 text-slate-950'
                    : 'bg-slate-950/55 text-amber-200/85'
                }`}
              >
                V
              </span>
            </button>
          </div>

          {/* 实时状态条 */}
          <div
            className={`px-2.5 py-2 border-b border-white/10 shrink-0 transition-colors ${
              isViewerActionNeeded
                ? 'bg-gradient-to-r from-amber-500/28 via-yellow-500/18 to-orange-500/24'
                : 'bg-slate-950/45'
            }`}
          >
            <div className="flex items-center justify-between gap-1.5 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0">
                {isViewerActionNeeded ? (
                  <BellRing className="w-3.5 h-3.5 text-amber-300 shrink-0 animate-bounce" />
                ) : (
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isTimeDieSealBeat
                        ? 'bg-rose-400 animate-pulse'
                        : 'bg-cyan-400 animate-pulse'
                    }`}
                  />
                )}
                <span
                  className={`truncate ${
                    isViewerActionNeeded
                      ? 'font-black text-amber-100'
                      : isTimeDieSealBeat
                        ? 'font-bold text-rose-200'
                        : 'font-bold text-slate-200'
                  }`}
                >
                  {isTimeDieSealBeat
                    ? '时间骰已封存'
                    : state.phase === 'ROUND_ROLL_DICE'
                      ? isHumanRollTurn
                        ? '轮到你掷出季节骰了！'
                        : `等待 ${firstPlayer.name} 掷骰…`
                      : isHumanPickTurn
                        ? '轮到你从池中选骰了！'
                        : `${activePlayer.name} 选骰中…`}
                </span>
              </div>

              {(state.phase === 'ROUND_PICK_DICE' || isTimeDieSealBeat) && (
                <span className="shrink-0 text-[10px] font-mono text-slate-300">
                  剩 {unpickedCount}/{state.board.currentRoundDice.length}
                </span>
              )}
            </div>
          </div>

          {/* 中部主体：本轮骰面实时清单（或待掷态摘要） */}
          <div className="flex-1 min-h-0 overflow-y-auto px-2 py-2 space-y-1.5">
            {state.phase === 'ROUND_ROLL_DICE' && !isTimeDieSealBeat ? (
              <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3 text-center space-y-2">
                <div className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300">
                  <Dices className={`w-4 h-4 ${isHumanRollTurn ? '' : 'animate-spin'}`} />
                </div>
                <div className="text-xs font-bold text-slate-100">
                  {seasonPoolDice.length} 颗{seasonMeta.zh}季骰待掷入池
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {isHumanRollTurn
                    ? '查看完己方战场后，点击上方按钮展开丝绒池进行蓄力掷骰。'
                    : `正在观察 ${firstPlayer.name} 掷骰，骰面落盘后会实时显示在此处。`}
                </p>
              </div>
            ) : (
              state.board.currentRoundDice.map((die) => {
                const owner = state.players.find((p) => p.selectedDieId === die.id);
                const face = die.faces[die.currentFaceIndex]!;
                const isFinalTimeDie =
                  isTimeDieSealBeat && die.id === state.board.unpickedDieId;
                const isAvailable = !owner && !isTimeDieSealBeat;
                const detailTooltip = formatDieFaceDetails(face).join('\n');

                return (
                  <button
                    key={die.id}
                    type="button"
                    data-tray-die-id={active ? die.id : undefined}
                    onClick={onExpand}
                    title={`${detailTooltip}\n\n点击展开 3D 骰池${isAvailable && isHumanPickTurn ? '并挑选此骰' : ''}`}
                    className={`w-full text-left rounded-xl border px-2.5 py-2 transition-all cursor-pointer ${
                      isFinalTimeDie
                        ? 'border-rose-400/80 bg-rose-950/75 shadow-md shadow-rose-500/15'
                        : owner
                          ? 'border-slate-700/60 bg-slate-950/55 opacity-60 hover:opacity-85'
                          : isHumanPickTurn
                            ? `${theme.dieChip} hover:border-amber-300/85 hover:bg-slate-900/85 ring-1 ring-amber-400/25`
                            : `${theme.dieChip} hover:border-white/35`
                    }`}
                  >
                    {/* 第一行：骰面图标集合 */}
                    <div className="flex flex-wrap items-center gap-1">
                      {face.energies.map((el, idx) => (
                        <ElementIcon key={idx} element={el} size="xs" />
                      ))}
                      {face.crystals > 0 && (
                        <CrystalBadge value={face.crystals} size="xs" />
                      )}
                      {face.summonGauge > 0 && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-yellow-500/20 border border-yellow-400/50 text-yellow-200 text-[10px] font-extrabold leading-none">
                          ★+{face.summonGauge}
                        </span>
                      )}
                      {face.drawCard && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-violet-500/25 border border-violet-400/50 text-violet-100 text-[10px] font-bold leading-none">
                          🃏抽牌
                        </span>
                      )}
                      {face.canTransmute && (
                        <span
                          title="本回合获得晶化能量权限"
                          className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-fuchsia-500/20 border border-fuchsia-400/50 text-fuchsia-200 text-[10px] font-bold leading-none"
                        >
                          ◯晶化
                        </span>
                      )}
                    </div>

                    {/* 第二行：时间点数 + 归属/状态标签 */}
                    <div className="mt-1.5 flex items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                        <PipsView pips={face.pips} />
                        <span>+{face.pips}格</span>
                      </span>

                      {isFinalTimeDie ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-rose-500/30 border border-rose-300/70 text-[10px] font-extrabold text-rose-100">
                          <Clock className="w-2.5 h-2.5 text-amber-300" />
                          时间骰
                        </span>
                      ) : owner ? (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-bold max-w-[116px] ${
                            PLAYER_OWNER_PILL[owner.color] ??
                            'border-slate-600 bg-slate-800 text-slate-200'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              PLAYER_DOT_COLORS[owner.color] ?? 'bg-white'
                            }`}
                          />
                          <span className="truncate">{owner.name}</span>
                        </span>
                      ) : isHumanPickTurn ? (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/55 text-[10px] font-bold text-amber-200">
                          <Sparkles className="w-2.5 h-2.5" />
                          可选
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400">待选</span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* 底部：时间骰推进快捷操作 或 选骰顺位微缩条 */}
          <div className="p-2 border-t border-white/10 bg-slate-950/60 shrink-0 space-y-1.5">
            {isTimeDieSealBeat && timeDiePreview ? (
              <>
                <div className="text-[10px] text-rose-100/90 leading-snug text-center">
                  {timeDiePreview.skippedByBootGameEnd
                    ? '本轮末直接终局'
                    : timeDiePreview.triggersGameEnd
                      ? `+${timeDiePreview.steps} 格 → 越过 12 格（终局）`
                      : `+${timeDiePreview.steps} 格 → 第${timeDiePreview.toYear}年·${SEASON_LABELS[timeDiePreview.toSeason].zh}${timeDiePreview.toMonth}`}
                </div>
                <button
                  type="button"
                  onClick={onSkipSealBeat}
                  className="w-full py-1.5 px-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-extrabold cursor-pointer transition-colors"
                >
                  立即进入个人回合 →
                </button>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-center gap-1">
                  {pickOrderPlayers.map((p, idx) => {
                    const hasPicked = p.selectedDieId !== null;
                    const isActing =
                      (state.phase === 'ROUND_ROLL_DICE' || state.phase === 'ROUND_PICK_DICE') &&
                      activePlayer.id === p.id;
                    return (
                      <span
                        key={p.id}
                        title={`#${idx + 1} ${p.name}${hasPicked ? '（已选）' : isActing ? '（行动中）' : '（待选）'}`}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] max-w-[96px] ${
                          isActing
                            ? 'border-amber-400/80 bg-amber-500/20 text-amber-100 font-bold'
                            : hasPicked
                              ? 'border-emerald-400/35 bg-emerald-950/40 text-emerald-200'
                              : 'border-slate-700/70 bg-slate-900/60 text-slate-400'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            PLAYER_DOT_COLORS[p.color] ?? 'bg-slate-400'
                          }`}
                        />
                        <span className="truncate">{p.name}</span>
                        {hasPicked && <Check className="w-2.5 h-2.5 text-emerald-300 shrink-0" />}
                      </span>
                    );
                  })}
                </div>
                <div className="text-[9px] text-center text-slate-400/90">
                  观察战场中 · 点击任意骰或按 V 展开
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
});
