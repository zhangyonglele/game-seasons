import { ELEMENTS_ORDER, type ElementType } from '@seasons/game-data';
import type { GameDifficulty } from '@seasons/protocol';
import {
  BookOpen,
  ChevronRight,
  Globe,
  GraduationCap,
  Swords,
} from 'lucide-react';
import { Suspense, lazy, useState } from 'react';
import { readSavedOnlineSessionHint } from '../adapters/WebSocketAdapter';
import { ELEMENT_LABELS } from '../data/cardTexts';
import { useGameStore } from '../store/gameStore';
import { ElementIcon } from './ElementIcon';
import { HomeShowcasePanel } from './home/HomeShowcasePanel';
import { LocalMatchSetupModal } from './home/LocalMatchSetupModal';

const ElementTokenInspectModal = lazy(() => import('./ElementTokenInspectModal'));

export function HomeSetupScreen() {
  const startLocalMatch = useGameStore((s) => s.startLocalMatch);
  const startTutorialMatch = useGameStore((s) => s.startTutorialMatch);
  const setShowRulebook = useGameStore((s) => s.setShowRulebook);
  const openOnlineLobby = useGameStore((s) => s.openOnlineLobby);

  const [localModalOpen, setLocalModalOpen] = useState(false);
  const [selectedDifficulty, setSelectedDifficulty] = useState<GameDifficulty>('ARCHMAGE');
  const [inspectingTokenElement, setInspectingTokenElement] = useState<ElementType | null>(null);
  const savedOnlineHint = readSavedOnlineSessionHint();

  const openLocalSetup = (difficulty: GameDifficulty = 'ARCHMAGE') => {
    setSelectedDifficulty(difficulty);
    setLocalModalOpen(true);
  };

  const onlineSubtitle =
    savedOnlineHint.authMode === 'account' && savedOnlineHint.accountId
      ? `已记住轻账号（${savedOnlineHint.nickname || savedOnlineHint.accountId}）· 排行榜与跨设备续玩`
      : savedOnlineHint.hasSavedToken
        ? '已保留游客重连凭证 · 排行榜、轻账号与观战'
        : '跨设备权威联机 · 轻账号、排行榜与断线重连';

  const menuItems = [
    {
      id: 'local',
      title: '本地对战',
      subtitle: '单人挑战 Bot · 2–4 人同屏热座',
      icon: Swords,
      primary: true,
      accentText: 'text-amber-300',
      accentBar: 'bg-amber-400',
      onClick: () => openLocalSetup(selectedDifficulty),
    },
    {
      id: 'online',
      title: '多人联机大厅',
      subtitle: onlineSubtitle,
      icon: Globe,
      primary: false,
      accentText: 'text-sky-300',
      accentBar: 'bg-sky-400',
      onClick: () => openOnlineLobby(),
    },
    {
      id: 'tutorial',
      title: '新手引导局',
      subtitle: '3 分钟手把手交互教学 · 实时新手助手',
      icon: GraduationCap,
      primary: false,
      accentText: 'text-emerald-300',
      accentBar: 'bg-emerald-400',
      onClick: () => startTutorialMatch(),
    },
    {
      id: 'rulebook',
      title: '图文规则书',
      subtitle: '完整流程、骰面图解、晶化汇率与算分',
      icon: BookOpen,
      primary: false,
      accentText: 'text-violet-300',
      accentBar: 'bg-violet-400',
      onClick: () => setShowRulebook(true),
    },
  ] as const;

  return (
    <div className="relative min-h-full w-full overflow-x-hidden bg-[#060913] text-slate-100">
      {/* 氛围背景层：四季微光与星盘纹饰 */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        {/* 四季柔和光晕（纯径向渐变，替代高功耗大半径 blur-[140px] 高斯模糊层） */}
        <div
          className="absolute -top-32 -left-24 w-[44rem] h-[44rem] rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(14, 165, 233, 0.14) 0%, rgba(14, 165, 233, 0) 68%)',
          }}
        />
        <div
          className="absolute top-1/4 right-[-8rem] w-[46rem] h-[46rem] rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(245, 158, 11, 0.13) 0%, rgba(245, 158, 11, 0) 68%)',
          }}
        />
        <div
          className="absolute -bottom-40 left-1/3 w-[40rem] h-[40rem] rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(16, 185, 129, 0.11) 0%, rgba(16, 185, 129, 0) 68%)',
          }}
        />
        <div
          className="absolute bottom-[-8rem] right-1/4 w-[36rem] h-[36rem] rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(244, 63, 94, 0.11) 0%, rgba(244, 63, 94, 0) 68%)',
          }}
        />

        {/* 低透明度四季星盘几何纹样（静止展示，首页零 GPU 空转） */}
        <svg
          viewBox="0 0 800 800"
          className="absolute -right-40 top-1/2 -translate-y-1/2 w-[760px] h-[760px] text-amber-200/[0.045]"
          fill="none"
        >
          <circle cx="400" cy="400" r="360" stroke="currentColor" strokeWidth="1" />
          <circle
            cx="400"
            cy="400"
            r="310"
            stroke="currentColor"
            strokeWidth="1"
            strokeDasharray="6 10"
          />
          <circle cx="400" cy="400" r="230" stroke="currentColor" strokeWidth="1" />
          <circle cx="400" cy="400" r="140" stroke="currentColor" strokeWidth="1" />
          <line x1="400" y1="20" x2="400" y2="780" stroke="currentColor" strokeWidth="1" />
          <line x1="20" y1="400" x2="780" y2="400" stroke="currentColor" strokeWidth="1" />
          <line x1="131" y1="131" x2="669" y2="669" stroke="currentColor" strokeWidth="0.75" />
          <line x1="669" y1="131" x2="131" y2="669" stroke="currentColor" strokeWidth="0.75" />
          <polygon
            points="400,60 440,360 740,400 440,440 400,740 360,440 60,400 360,360"
            stroke="currentColor"
            strokeWidth="0.8"
          />
        </svg>

        {/* 暗角渐变收束视线 */}
        <div className="absolute inset-0 bg-gradient-to-b from-slate-950/30 via-transparent to-slate-950/75" />
      </div>

      {/* 主布局：左（上标题 + 下选单） / 右（规则与模式简介） */}
      <main className="relative z-10 mx-auto max-w-7xl min-h-screen px-6 py-8 sm:px-10 lg:px-14 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
        {/* 左侧列：左上标题 + 左下选单 */}
        <div className="lg:col-span-5 flex flex-col justify-between gap-12 lg:py-2">
          {/* 左上区域：游戏标题 */}
          <header className="space-y-5">
            <div className="inline-flex items-center gap-2.5">
              <div className="flex items-center -space-x-1">
                {ELEMENTS_ORDER.map((el) => (
                  <button
                    key={el}
                    type="button"
                    onClick={() => setInspectingTokenElement(el)}
                    title={`点击 3D 盘玩【${ELEMENT_LABELS[el].zh}能量标记】`}
                    className="ring-2 ring-[#060913] rounded-full transition-transform hover:scale-125 hover:z-10 cursor-pointer"
                  >
                    <ElementIcon element={el} size="xs" />
                  </button>
                ))}
              </div>
              <span className="text-[11px] font-semibold tracking-[0.18em] uppercase text-slate-400">
                基础版 + 魔法王国 + 命运之路 · 91 种卡池
              </span>
            </div>

            <div>
              <h1 className="text-5xl sm:text-6xl font-black tracking-[0.06em] leading-none bg-gradient-to-b from-white via-amber-50 to-amber-200/85 bg-clip-text text-transparent drop-shadow-[0_6px_24px_rgba(251,191,36,0.14)]">
                四季物语
              </h1>
              <div className="mt-3 text-xs sm:text-sm font-semibold tracking-[0.44em] uppercase text-amber-300/75">
                S E A S O N S
              </div>
            </div>

            <div className="w-16 h-px bg-gradient-to-r from-amber-400/70 via-amber-300/30 to-transparent" />

            <p className="text-sm text-slate-400 leading-relaxed max-w-sm">
              三年十二季魔法锦标赛。轮抽季节骰、驾驭四元素，构筑你的大法师传世魔典。
            </p>
          </header>

          {/* 左下区域：游戏主选单 */}
          <div className="space-y-6">
            <nav aria-label="游戏主选单" className="space-y-2.5">
              {menuItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onClick}
                    className={`group relative w-full text-left rounded-2xl px-5 py-4 transition-all duration-200 cursor-pointer flex items-center justify-between gap-4 border overflow-hidden ${
                      item.primary
                        ? 'bg-gradient-to-r from-amber-500/18 via-amber-500/10 to-slate-900/60 border-amber-400/45 hover:border-amber-300/80 hover:from-amber-500/25 shadow-lg shadow-amber-950/30'
                        : 'bg-slate-900/40 border-slate-800/80 hover:bg-slate-900/75 hover:border-slate-600/90'
                    }`}
                  >
                    {/* 左侧悬浮/激活指示条 */}
                    <span
                      className={`absolute left-0 top-3 bottom-3 w-1 rounded-r-full transition-all duration-200 ${
                        item.primary
                          ? `${item.accentBar} opacity-90`
                          : `${item.accentBar} opacity-0 group-hover:opacity-85`
                      }`}
                    />

                    <div className="flex items-center gap-4 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border transition-colors ${
                          item.primary
                            ? 'bg-amber-400/20 border-amber-300/45 text-amber-200'
                            : 'bg-slate-950/70 border-slate-800 group-hover:border-slate-700 ' +
                              item.accentText
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div
                          className={`text-base font-extrabold tracking-wide transition-colors ${
                            item.primary
                              ? 'text-amber-100 group-hover:text-white'
                              : 'text-slate-100 group-hover:text-white'
                          }`}
                        >
                          {item.title}
                        </div>
                        <div className="text-xs text-slate-400 group-hover:text-slate-300 transition-colors mt-0.5 truncate">
                          {item.subtitle}
                        </div>
                      </div>
                    </div>

                    <ChevronRight
                      className={`w-4 h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-1 ${
                        item.primary
                          ? 'text-amber-300'
                          : 'text-slate-600 group-hover:text-slate-300'
                      }`}
                    />
                  </button>
                );
              })}
            </nav>

            <p className="text-[11px] text-slate-500 pl-1">
              纯 TypeScript 确定性规则引擎 · 支持序章 9 选 9 轮抽与 3+3+3 分年藏书
            </p>
          </div>
        </div>

        {/* 右侧区域：规则与模式简介 */}
        <div className="lg:col-span-7 flex items-center">
          <HomeShowcasePanel
            onOpenRulebook={() => setShowRulebook(true)}
            onConfigureDifficulty={(diff) => openLocalSetup(diff)}
            onOpenOnlineLobby={() => openOnlineLobby()}
            onStartTutorial={() => startTutorialMatch()}
            onInspectElement={(el) => setInspectingTokenElement(el)}
          />
        </div>
      </main>

      {/* 本地对战配置弹窗 */}
      <LocalMatchSetupModal
        open={localModalOpen}
        initialDifficulty={selectedDifficulty}
        onClose={() => setLocalModalOpen(false)}
        onStartMatch={(opts) => {
          setLocalModalOpen(false);
          startLocalMatch(opts);
        }}
      />

      {/* 四元素 3D 标记物盘玩/鉴赏弹窗（懒加载） */}
      {inspectingTokenElement && (
        <Suspense fallback={null}>
          <ElementTokenInspectModal
            initialElement={inspectingTokenElement}
            onClose={() => setInspectingTokenElement(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
