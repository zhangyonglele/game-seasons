import {
  SEASONS_ORDER,
  getRareElementForSeason,
  type ElementType,
  type Season,
} from '@seasons/game-data';
import type { GameDifficulty } from '@seasons/protocol';
import {
  ArrowRight,
  BookOpen,
  Compass,
  Crown,
  Globe,
  GraduationCap,
  Layers,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { ELEMENT_LABELS, SEASON_LABELS } from '../../data/cardTexts';
import { ElementIcon } from '../ElementIcon';
import { DIFFICULTY_OPTIONS } from './LocalMatchSetupModal';

type ShowcaseTab = 'rules' | 'modes';

const SEASON_ACCENT: Record<
  Season,
  { border: string; bg: string; label: string; months: string }
> = {
  winter: {
    border: 'border-sky-400/25',
    bg: 'bg-sky-950/25',
    label: 'text-sky-300',
    months: '1–3 月',
  },
  spring: {
    border: 'border-emerald-400/25',
    bg: 'bg-emerald-950/25',
    label: 'text-emerald-300',
    months: '4–6 月',
  },
  summer: {
    border: 'border-amber-400/25',
    bg: 'bg-amber-950/25',
    label: 'text-amber-300',
    months: '7–9 月',
  },
  autumn: {
    border: 'border-rose-400/25',
    bg: 'bg-rose-950/25',
    label: 'text-rose-300',
    months: '10–12 月',
  },
};

const ROUND_STEPS = [
  {
    num: '01',
    title: '掷骰轮选',
    desc: '按当季掷出「人数 + 1」颗季节骰，轮流挑 1 颗，余下成为时间骰。',
  },
  {
    num: '02',
    title: '收集能量',
    desc: '立即结算骰面元素、水晶、抽牌或提升召唤等级（上限 15）。',
  },
  {
    num: '03',
    title: '召唤构筑',
    desc: '支付能量打出 9 张力量卡牌构建连携，或趁高价季节晶化变现。',
  },
  {
    num: '04',
    title: '四季流转',
    desc: '依时间骰 1–3 点推进月份，跨季刷新汇率，跨年解锁 II/III 年藏书。',
  },
] as const;

interface HomeShowcasePanelProps {
  onOpenRulebook: () => void;
  onConfigureDifficulty: (difficulty: GameDifficulty) => void;
  onOpenOnlineLobby: () => void;
  onStartTutorial: () => void;
  onInspectElement?: (element: ElementType) => void;
}

export function HomeShowcasePanel({
  onOpenRulebook,
  onConfigureDifficulty,
  onOpenOnlineLobby,
  onStartTutorial,
  onInspectElement,
}: HomeShowcasePanelProps) {
  const [tab, setTab] = useState<ShowcaseTab>('rules');

  return (
    <section
      aria-label="规则与模式简介"
      className="w-full rounded-3xl border border-slate-800/80 bg-slate-900/55 backdrop-blur-xl shadow-2xl shadow-black/40 overflow-hidden flex flex-col"
    >
      {/* 顶部标签栏 */}
      <div className="px-6 sm:px-8 pt-6 pb-4 border-b border-slate-800/70 flex items-center justify-between gap-4">
        <div className="inline-flex p-1 rounded-2xl bg-slate-950/75 border border-slate-800/90">
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              tab === 'rules'
                ? 'bg-amber-400/15 text-amber-200 border border-amber-400/35 shadow-sm'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            核心玩法
          </button>
          <button
            type="button"
            onClick={() => setTab('modes')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              tab === 'modes'
                ? 'bg-amber-400/15 text-amber-200 border border-amber-400/35 shadow-sm'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            模式与难度
          </button>
        </div>

        <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
          2–4 人 · 约 25–45 分钟
        </span>
      </div>

      {/* 内容区 */}
      <div className="p-6 sm:p-8 flex-1 flex flex-col justify-between gap-6">
        {tab === 'rules' ? (
          <>
            {/* 一句话目标 */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-amber-300/80">
                TOURNAMENT OVERVIEW
              </div>
              <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
                在这场历时<strong className="text-white font-semibold">三年十二季</strong>
                的魔法锦标赛中，你将借助季节骰汇聚元素能量、召唤
                <strong className="text-white font-semibold"> 9 张力量卡牌</strong>
                构建引擎，并在高价季节将能量晶化为水晶。第三年结束时，
                <strong className="text-amber-200 font-semibold">水晶 + 场上卡牌声望</strong>
                总分最高者加冕王国大法师。
              </p>
            </div>

            {/* 单轮四步节奏 */}
            <div className="space-y-3">
              <div className="text-xs font-bold text-slate-400 tracking-wide">每轮核心节奏</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ROUND_STEPS.map((step) => (
                  <div
                    key={step.num}
                    className="rounded-2xl bg-slate-950/45 border border-slate-800/80 p-4 space-y-1.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-black tracking-wider text-amber-300/90">
                        {step.num}
                      </span>
                      <span className="text-sm font-bold text-white">{step.title}</span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{step.desc}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* 四季稀缺晶化一览 */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-400 tracking-wide">
                  四季轮转与稀缺晶化
                </span>
                <span className="text-[11px] text-slate-500">
                  稀缺元素晶化可得 ×3 水晶
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {SEASONS_ORDER.map((season) => {
                  const seasonMeta = SEASON_LABELS[season];
                  const accent = SEASON_ACCENT[season];
                  const rareElement = getRareElementForSeason(season);
                  const rareLabel = ELEMENT_LABELS[rareElement].zh;
                  return (
                    <button
                      key={season}
                      type="button"
                      onClick={() => onInspectElement?.(rareElement)}
                      title={`点击 3D 盘玩【${rareLabel}能量标记】`}
                      className={`rounded-2xl border text-left transition-[transform,border-color] hover:-translate-y-0.5 hover:border-white/30 cursor-pointer ${accent.border} ${accent.bg} px-3.5 py-3 flex flex-col gap-2`}
                    >
                      <div className="flex items-baseline justify-between">
                        <span className={`text-sm font-extrabold ${accent.label}`}>
                          {seasonMeta.zh}季
                        </span>
                        <span className="text-[10px] text-slate-500">{accent.months}</span>
                      </div>
                      <div className="flex items-center justify-between pt-1 border-t border-white/5">
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                          <ElementIcon element={rareElement} size="xs" />
                          <span>{rareLabel}</span>
                        </span>
                        <span className="text-[11px] font-bold text-fuchsia-300">×3</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 底部关键规则速记 + 图文规则入口 */}
            <div className="pt-4 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                <span>能量上限 7 枚</span>
                <span className="text-slate-700">·</span>
                <span>3+3+3 藏书节奏</span>
                <span className="text-slate-700">·</span>
                <span>终局滞留手牌每张 -5 分</span>
              </div>
              <button
                type="button"
                onClick={onOpenRulebook}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300 hover:text-amber-200 transition-colors cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                查看完整图文规则
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        ) : (
          <>
            {/* 卡池与难度 */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-300">
                  <Crown className="w-3.5 h-3.5 text-amber-300" />
                  卡池与难度模式
                </div>
                <span className="text-[11px] text-slate-500">点击卡片可直接配置本地对局</span>
              </div>

              <div className="space-y-2.5">
                {DIFFICULTY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onConfigureDifficulty(opt.id)}
                    className="group w-full text-left rounded-2xl bg-slate-950/45 hover:bg-slate-950/80 border border-slate-800/80 hover:border-amber-400/45 px-4 py-3.5 transition-all cursor-pointer flex items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-extrabold text-white group-hover:text-amber-200 transition-colors">
                          {opt.title}
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/12 border border-amber-400/30 text-amber-300">
                          {opt.badge}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">{opt.desc}</p>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-slate-500 group-hover:text-amber-300 transition-colors">
                      配置
                      <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* 对战方式 */}
            <div className="space-y-3">
              <div className="text-xs font-bold text-slate-300">对战方式</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => onConfigureDifficulty('ARCHMAGE')}
                  className="text-left rounded-2xl bg-slate-950/40 hover:bg-slate-950/75 border border-slate-800/80 hover:border-slate-600 p-4 space-y-2 transition-all cursor-pointer"
                >
                  <Users className="w-4 h-4 text-amber-300" />
                  <div className="text-xs font-extrabold text-white">单人 / 同屏热座</div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    随时与 Bot 切磋，或 2–4 人同屏热座（支持防偷看遮罩）。
                  </p>
                </button>

                <button
                  type="button"
                  onClick={onOpenOnlineLobby}
                  className="text-left rounded-2xl bg-slate-950/40 hover:bg-slate-950/75 border border-slate-800/80 hover:border-sky-400/45 p-4 space-y-2 transition-all cursor-pointer"
                >
                  <Globe className="w-4 h-4 text-sky-300" />
                  <div className="text-xs font-extrabold text-white">多人联机大厅</div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    权威服务端同步，支持公开建房、邀请码入座、计时与观战。
                  </p>
                </button>

                <button
                  type="button"
                  onClick={onStartTutorial}
                  className="text-left rounded-2xl bg-slate-950/40 hover:bg-slate-950/75 border border-slate-800/80 hover:border-emerald-400/45 p-4 space-y-2 transition-all cursor-pointer"
                >
                  <GraduationCap className="w-4 h-4 text-emerald-300" />
                  <div className="text-xs font-extrabold text-white">新手引导局</div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    3 分钟高亮手把手教学，对局全程配备实时「新手助手」。
                  </p>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
