import {
  BONUS_ACTION_PENALTIES,
  DIE_OF_DESTINY_FACES,
  EK_ENCHANTMENT_DEFINITIONS,
  EK_SPECIAL_ABILITY_TOKENS,
  ELEMENTS_ORDER,
  HAND_PENALTY_PER_CARD,
  POD_ENCHANTMENT_DEFINITIONS,
  POD_SPECIAL_ABILITY_TOKENS,
  SEASONS_ORDER,
  getSeasonTransmutationChart,
} from '@seasons/game-data';
import {
  BookOpen,
  Compass,
  Dices,
  Flame,
  GraduationCap,
  Layers,
  Sparkles,
  Trophy,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { ELEMENT_LABELS, SEASON_LABELS, formatDestinyFace } from '../data/cardTexts';
import { useGameStore } from '../store/gameStore';
import { CrystalBadge, ElementIcon, PipsView, TimingBadge } from './ElementIcon';

type RuleTab =
  | 'overview'
  | 'dice'
  | 'seasons'
  | 'cards'
  | 'bonuses'
  | 'scoring'
  | 'ek'
  | 'pod'
  | 'undo';

const TABS: readonly { id: RuleTab; label: string; icon: typeof BookOpen }[] = [
  { id: 'overview', label: '3 分钟速通', icon: Compass },
  { id: 'dice', label: '季节骰与时间', icon: Dices },
  { id: 'seasons', label: '四季与晶化', icon: Flame },
  { id: 'cards', label: '卡牌与触发', icon: Layers },
  { id: 'bonuses', label: '4 项奖励行动', icon: Sparkles },
  { id: 'scoring', label: '算分与心法', icon: Trophy },
  { id: 'ek', label: '扩展 1：魔法王国', icon: Sparkles },
  { id: 'pod', label: '扩展 2：命运之路', icon: Dices },
  { id: 'undo', label: '联机悔棋规则', icon: Undo2 },
];

export function RulebookModal() {
  const showRulebook = useGameStore((s) => s.showRulebook);
  const setShowRulebook = useGameStore((s) => s.setShowRulebook);
  const startTutorialMatch = useGameStore((s) => s.startTutorialMatch);
  const hasActiveMatch = useGameStore((s) => s.gameState !== null);

  const [tab, setTab] = useState<RuleTab>('overview');

  useEffect(() => {
    if (!showRulebook) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowRulebook(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showRulebook, setShowRulebook]);

  if (!showRulebook) return null;

  return (
    <div
      className="modal-backdrop-enter fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4"
      onClick={() => setShowRulebook(false)}
    >
      <div
        className="modal-panel-enter w-full max-w-4xl max-h-[88vh] flex flex-col rounded-3xl border border-amber-400/40 bg-slate-900 shadow-2xl overflow-hidden text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div className="px-6 py-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-white">《四季物语》新手图文规则指南</h2>
              <p className="text-xs text-slate-400">
                随时查阅核心流程、骰面符号、四季晶化汇率与终局计分
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowRulebook(false)}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 导航标签 */}
        <div className="px-6 py-2.5 border-b border-slate-800 bg-slate-950/30 flex flex-wrap gap-1.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  active
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-slate-800/60 border-slate-700/80 text-slate-300 hover:border-slate-500'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* 主内容区 */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-sm leading-relaxed">
          {/* ==================== 1. 3 分钟速通 ==================== */}
          {tab === 'overview' && (
            <div className="space-y-5">
              <div className="rounded-2xl p-4 bg-gradient-to-r from-amber-500/15 via-slate-800/80 to-indigo-500/15 border border-amber-400/30">
                <div className="text-xs font-bold text-amber-300 mb-1">一句话看懂四季物语</div>
                <p className="text-slate-100">
                  你是一名参加<strong>三年魔法锦标赛</strong>的法师：每轮挑一颗季节骰拿<strong>元素能量、召唤等级或晶化机会</strong>，
                  把 9 张<strong>力量卡牌</strong>召唤上场构建得分引擎，同时趁高价季节把多余能量<strong>晶化成水晶</strong>。
                  第 3 年结束时，<strong>水晶 + 场上卡牌声望</strong>总分最高者获胜！
                </p>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">
                  每一轮的 4 个固定步骤
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    {
                      step: '01',
                      title: '掷出季节骰',
                      desc: '系统按当前季节掷出「人数 + 1」颗季节骰（如 2 人局掷 3 颗）。',
                    },
                    {
                      step: '02',
                      title: '轮流选骰',
                      desc: '从起始玩家起顺时针每人挑 1 颗；最后没人选的那颗变成「时间骰」。',
                    },
                    {
                      step: '03',
                      title: '依次自由行动',
                      desc: '骰面能量/水晶自动入账，随后不限顺序：升等级、抽牌、召唤卡牌、激活卡牌、晶化、奖励行动。',
                    },
                    {
                      step: '04',
                      title: '轮末时间推进',
                      desc: '按时间骰底部 1~3 个黑点推进月份；跨季刷新汇率，跨年解锁藏书 II/III，第 3 年末算总分！',
                    },
                  ].map((item) => (
                    <div
                      key={item.step}
                      className="rounded-2xl p-3.5 bg-slate-800/70 border border-slate-700/80 space-y-1.5"
                    >
                      <div className="text-xs font-black text-amber-300">STEP {item.step}</div>
                      <div className="font-bold text-white">{item.title}</div>
                      <p className="text-xs text-slate-300">{item.desc}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 rounded-2xl bg-slate-800/50 border border-slate-700/70 space-y-1">
                  <div className="font-bold text-sky-300">能量储备区上限 = 7</div>
                  <p className="text-slate-300">
                    收集来的水/土/火/风能量存在个人储备区，最多 7 枚（打出《附魔魔典》可扩到 10 枚），超出必须当场弃掉。
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-800/50 border border-slate-700/70 space-y-1">
                  <div className="font-bold text-amber-300">召唤等级 = 场上卡位</div>
                  <p className="text-slate-300">
                    开局召唤等级为 0，必须先通过骰面 ★、卡牌或奖励行动提升等级，才能把牌摆上战场（满级 15）。
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-800/50 border border-slate-700/70 space-y-1">
                  <div className="font-bold text-violet-300">3 + 3 + 3 藏书节奏</div>
                  <p className="text-slate-300">
                    学徒模式每人 9 张预设牌：第 1 年拿 3 张，进入第 2/3 年自动把藏书 II/III 加入手牌。
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* ==================== 2. 季节骰与时间 ==================== */}
          {tab === 'dice' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-300">
                每个季节有专属颜色的季节骰（冬蓝 / 春绿 / 夏金 / 秋红），上面印着不同的资源与行动图标：
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700 flex items-start gap-3">
                  <div className="flex gap-1 pt-0.5 shrink-0">
                    <ElementIcon element="water" size="sm" />
                    <ElementIcon element="earth" size="sm" />
                    <ElementIcon element="fire" size="sm" />
                    <ElementIcon element="air" size="sm" />
                  </div>
                  <div>
                    <div className="font-bold text-white text-xs">元素能量（水 / 土 / 火 / 风）</div>
                    <p className="text-xs text-slate-300 mt-0.5">
                      轮到你时<strong>自动入账</strong>。用于支付召唤卡牌的费用，或在有晶化权限时卖成水晶。
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700 flex items-start gap-3">
                  <div className="pt-0.5 shrink-0">
                    <CrystalBadge value={3} size="sm" />
                  </div>
                  <div>
                    <div className="font-bold text-white text-xs">水晶（分数兼货币）</div>
                    <p className="text-xs text-slate-300 mt-0.5">
                      轮到你时<strong>自动入账</strong>。1 水晶 = 终局 1 声望点，同时也是某些卡牌的召唤费用。
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700 flex items-start gap-3">
                  <span className="px-2 py-0.5 rounded-full bg-yellow-400/25 border border-yellow-300/60 text-yellow-200 font-bold text-xs shrink-0">
                    ★
                  </span>
                  <div>
                    <div className="font-bold text-white text-xs">召唤等级 +1（需手动点击）</div>
                    <p className="text-xs text-slate-300 mt-0.5">
                      回合内点右下角按钮生效，让你的战场最大卡牌上限 +1。前期最抢手！
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700 flex items-start gap-3">
                  <span className="px-2 py-0.5 rounded-full bg-violet-400/25 border border-violet-300/60 text-violet-100 font-bold text-xs shrink-0">
                    🃏
                  </span>
                  <div>
                    <div className="font-bold text-white text-xs">抽 1 张力量牌（需手动点击）</div>
                    <p className="text-xs text-slate-300 mt-0.5">
                      从公共牌库摸 1 张牌入手（注意：终局打不完留在手里每张 -5 分，第 3 年末慎抽！）。
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700 flex items-start gap-3">
                  <span className="px-2 py-0.5 rounded bg-amber-400/25 text-amber-200 font-bold text-xs shrink-0">
                    ◯
                  </span>
                  <div>
                    <div className="font-bold text-white text-xs">晶化光环（本回合持续有效）</div>
                    <p className="text-xs text-slate-300 mt-0.5">
                      骰子带金色光圈与 ◯ 角标，代表你<strong>整个回合随时可以晶化任意数量能量</strong>换成水晶！
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700 flex items-start gap-3">
                  <div className="px-2 py-1 rounded-full bg-white/15 shrink-0">
                    <PipsView pips={3} />
                  </div>
                  <div>
                    <div className="font-bold text-white text-xs">底部黑点（1 / 2 / 3 格时间）</div>
                    <p className="text-xs text-slate-300 mt-0.5">
                      选走骰子的玩家<strong>不触发</strong>黑点；只有没人选的那颗「时间骰」会在轮末按黑点数推进季节！
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-sky-500/10 border border-sky-400/30 text-xs text-sky-100">
                <strong>控速小技巧：</strong>如果你领先或手里缺牌想快点进入第 2 年拿藏书 II，可以故意把「3 点」骰留给系统当时间骰；
                反之如果想慢慢运营，就优先拿走 3 点骰、留下 1 点骰！
              </div>
            </div>
          )}

          {/* ==================== 3. 四季与晶化 ==================== */}
          {tab === 'seasons' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-300">
                每个季节都有 <strong>1 种稀有元素（该季骰子绝对摇不出来！）</strong>，它在当季晶化价值高达{' '}
                <strong className="text-amber-300">3 水晶</strong>！囤积前几季便宜的元素、等到高价季节晶化，是《四季物语》最经典的致富手段：
              </p>

              <div className="overflow-x-auto rounded-2xl border border-slate-700/80">
                <table className="w-full text-xs text-center border-collapse">
                  <thead>
                    <tr className="bg-slate-950/80 text-slate-300 border-b border-slate-700">
                      <th className="py-2.5 px-3 text-left">季节（月份格）</th>
                      {ELEMENTS_ORDER.map((el) => (
                        <th key={el} className="py-2.5 px-3">
                          <div className="inline-flex items-center gap-1">
                            <ElementIcon element={el} size="xs" />
                            <span>{ELEMENT_LABELS[el].zh}</span>
                          </div>
                        </th>
                      ))}
                      <th className="py-2.5 px-3 text-left">当季 3 水晶稀有元素</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {SEASONS_ORDER.map((season, idx) => {
                      const chart = getSeasonTransmutationChart(season);
                      const rareEl = ELEMENTS_ORDER.find((el) => chart[el] === 3)!;
                      const months = `${idx * 3 + 1}–${idx * 3 + 3} 格`;
                      return (
                        <tr key={season} className="bg-slate-900/60">
                          <td className="py-2.5 px-3 text-left font-bold">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-lg border text-xs ${SEASON_LABELS[season].badgeClass}`}
                            >
                              {SEASON_LABELS[season].zh}季
                            </span>
                            <span className="text-slate-400 font-normal ml-2">{months}</span>
                          </td>
                          {ELEMENTS_ORDER.map((el) => {
                            const rate = chart[el];
                            return (
                              <td key={el} className="py-2.5 px-3">
                                <span
                                  className={`inline-flex items-center justify-center w-7 h-7 rounded-full font-extrabold ${
                                    rate === 3
                                      ? 'bg-amber-400/25 text-amber-200 border border-amber-400/60'
                                      : rate === 2
                                        ? 'bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-400/40'
                                        : 'bg-slate-800 text-slate-400'
                                  }`}
                                >
                                  {rate}
                                </span>
                              </td>
                            );
                          })}
                          <td className="py-2.5 px-3 text-left">
                            <div className="inline-flex items-center gap-1.5 text-amber-200 font-bold">
                              <ElementIcon element={rareEl} size="xs" />
                              {ELEMENT_LABELS[rareEl].zh}（本季骰面不产出）
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-2xl bg-slate-800/60 border border-slate-700">
                  <div className="font-bold text-amber-300 mb-1">换季与跨年会发生什么？</div>
                  <p className="text-slate-300">
                    每次跨过季节边界，所有「换季触发」的常时牌（如《贪婪的菲格里姆》《时间沙漏》）按顺时针结算。
                    每次从第 12 格跨回第 1 格进入新一年，你的【藏书 II】或【藏书 III】会自动加入手牌！
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-800/60 border border-slate-700">
                  <div className="font-bold text-fuchsia-300 mb-1">如何叠加晶化收益？</div>
                  <p className="text-slate-300">
                    基础 1/2/3 水晶之外，场上的《伊奥的钱袋》每张再让每枚能量 <strong>+1 水晶</strong>，
                    本回合使用奖励行动「强化晶化」也能每枚再 <strong>+1 水晶</strong>，甚至能让 1 枚能量卖到 5~6 水晶！
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* ==================== 4. 卡牌与触发 ==================== */}
          {tab === 'cards' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-2xl bg-violet-950/35 border border-violet-500/40 space-y-1">
                  <div className="font-bold text-violet-200 text-sm">紫色顶边：魔器（ITEM）</div>
                  <p className="text-slate-300">
                    多为增益自身经济、抽牌、减费、扩容、晶化加成的法宝，构筑流畅的个人引擎。
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-orange-950/35 border border-orange-500/40 space-y-1">
                  <div className="font-bold text-orange-200 text-sm">橙色顶边：神仆（FAMILIAR）</div>
                  <p className="text-slate-300">
                    多带强交互效果（如让对手献祭卡牌、偷对手水晶、逼对手花税费等），往往有高额声望！
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2.5">
                  5 种卡牌触发时机图标
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                  {[
                    {
                      timing: 'SUMMON' as const,
                      desc: '卡牌从手牌召唤上场的瞬间立刻结算一次（例如加召唤等级、抽牌、得水晶）。',
                    },
                    {
                      timing: 'ACTIVATE' as const,
                      desc: '每轮可在自己回合点一次横置激活（卡牌倾斜 90°），下轮开始自动重置恢复。',
                    },
                    {
                      timing: 'ONGOING' as const,
                      desc: '只要留在场上就持续生效（如减费、轮末加分、换季触发、每次召唤加分）。',
                    },
                    {
                      timing: 'END_GAME' as const,
                      desc: '第 3 年比赛结束算分时触发额外加分（如《拉格菲尔德头盔》+20 分）。',
                    },
                    {
                      timing: 'NONE' as const,
                      desc: '无特殊文字效果，主打超高性价比的纯粹声望点数！',
                    },
                  ].map((item) => (
                    <div
                      key={item.timing}
                      className="p-3 rounded-xl bg-slate-800/70 border border-slate-700/80 space-y-1.5"
                    >
                      <TimingBadge timing={item.timing} />
                      <p className="text-slate-300">{item.desc}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-800/60 border border-slate-700 text-xs text-slate-300 space-y-1">
                <div className="font-bold text-amber-200">实用操作提示</div>
                <p>
                  • 手牌或战场上的卡牌出现<strong className="text-amber-300">金色呼吸边框</strong>时，表示你现在可以直接点击召唤或激活！
                </p>
                <p>
                  • 鼠标悬停在任意卡牌上超过 0.2 秒，屏幕侧边会弹出高清中文详解与官方 FAQ 裁定。
                </p>
                <p>
                  • 少数卡牌（如《水之护符》）底缘带有<strong>独立能量容器</strong>，里面的能量不占用你的 7 格个人储备上限！
                </p>
              </div>
            </div>
          )}

          {/* ==================== 5. 4 项奖励行动 ==================== */}
          {tab === 'bonuses' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-300">
                在你的个人回合内，随时可以点击左下角使用<strong>奖励行动</strong>救急。
                整局游戏每人<strong>最多使用 3 次</strong>（同一种可以重复用），但会在终局按累计使用次数扣减声望：
              </p>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {BONUS_ACTION_PENALTIES.map((pen, count) => (
                  <div
                    key={count}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 flex items-center gap-2"
                  >
                    <span className="text-slate-400">累计 {count} 次</span>
                    <span className={`font-extrabold ${pen === 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {pen === 0 ? '0 扣分' : `-${pen} 分`}
                    </span>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700 space-y-1">
                  <div className="font-bold text-white">⇄ 元素转换（2 换 2）</div>
                  <p className="text-slate-300">
                    弃掉任意 2 枚已有能量，换成任意 2 枚你想要的元素能量。差 1~2 枚特定颜色就能打出核心神牌时超好用！
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700 space-y-1">
                  <div className="font-bold text-white">◯ 强化晶化（+1 水晶/枚）</div>
                  <p className="text-slate-300">
                    立即开启本回合晶化权限，且本回合每次晶化<strong>每枚能量额外 +1 水晶</strong>！
                    一次卖 6~7 枚能量就能净赚 6~7 水晶，直接抵消掉第一次 -5 罚分还倒赚！
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700 space-y-1">
                  <div className="font-bold text-white">★ 召唤等级 +1</div>
                  <p className="text-slate-300">
                    立刻把召唤等级 +1。当场上卡位满且这轮没抢到 ★ 骰、急需把大牌压下去时使用。
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700 space-y-1">
                  <div className="font-bold text-white">🃏 强化抽牌（2 选 1）</div>
                  <p className="text-slate-300">
                    <strong>前置条件</strong>：你本轮选的骰子必须带有 🃏 抽牌图标且尚未点抽牌。触发后改为摸 2 张牌选 1 张留手、另 1 张暗弃。
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* ==================== 6. 算分与心法 ==================== */}
          {tab === 'scoring' && (
            <div className="space-y-4">
              <div className="rounded-2xl p-4 bg-slate-950/80 border border-amber-400/35">
                <div className="text-xs font-bold text-amber-300 mb-2">终局总声望计算公式</div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                  <span className="px-2.5 py-1 rounded-lg bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-400/40">
                    水晶总数
                  </span>
                  <span>+</span>
                  <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-200 border border-amber-400/40">
                    场上卡牌声望之和
                  </span>
                  <span>+</span>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-200 border border-emerald-400/40">
                    终局效果加分
                  </span>
                  <span>−</span>
                  <span className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-200 border border-rose-400/40">
                    残留手牌 × {HAND_PENALTY_PER_CARD}
                  </span>
                  <span>−</span>
                  <span className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-200 border border-rose-400/40">
                    奖励行动扣分 (0/5/12/20)
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-2">
                  平局决胜：总声望相同时，比较场上已召唤卡牌数量多者获胜；若仍相同则共享冠军。
                </p>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  新手立刻变强的 5 条实战心法
                </h3>
                <div className="space-y-2 text-xs">
                  {[
                    '第 1 年疯狂抢 ★ 召唤等级：前期有等级才能早早把「常时收益牌」（如春神权杖、伊奥钱袋、财富之手）拍上场，滚雪球 3 年！',
                    '不要轻易卖 1 水晶的便宜元素：如果储备区还有空位，留着便宜元素等跨季升值到 2~3 水晶，或者拿来付卡牌费用。',
                    '偷看藏书 II / III 提前囤色：点击手牌区上方的【藏书 II / III】，提前一季把明年大牌需要的能量攒好，跨年立刻拍出！',
                    '奖励行动别怕用第 1 次，但慎用第 3 次：第 1 次仅 -5 分（往往换来 10+ 分收益），但用到第 3 次总计 -20 分压力很大。',
                    '第 3 年最后 3 格进入“清仓冲刺”：别再盲目抽牌！优先把手里能出的牌全打光（免 -5 罚分），再用 ◯ 晶化把多余能量全变水晶！',
                  ].map((tip, i) => (
                    <div
                      key={i}
                      className="p-3 rounded-xl bg-slate-800/60 border border-slate-700/80 flex items-start gap-2.5"
                    >
                      <span className="w-5 h-5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 font-extrabold text-[11px] flex items-center justify-center shrink-0">
                        {i + 1}
                      </span>
                      <span className="text-slate-200">{tip}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ==================== Tab 7: 扩展 1：魔法王国 ==================== */}
          {tab === 'ek' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-violet-400/35 bg-violet-950/30 p-4 space-y-2">
                <h3 className="text-sm font-extrabold text-violet-200">
                  扩展 1：魔法王国（Enchanted Kingdom）核心机制
                </h3>
                <ul className="text-xs text-slate-200 space-y-1.5 list-disc pl-4">
                  <li>
                    <strong>20 种新力量牌（#51–#70，计 40 张）</strong>：与魔法师（01–30）或大法师（01–50）牌池混洗，公共能量池每色由 16 枚扩容至 <strong>20 枚</strong>。
                  </li>
                  <li>
                    <strong>全局结界牌（10 张）</strong>：开局抽取 1 张明置桌面，改写序章规则（元素构筑 / 进阶体验 / 自然选择）或整局锦标赛规则。
                  </li>
                  <li>
                    <strong>个人特殊能力标记（12 枚）</strong>：序章前每人暗抽 3 枚预览，分堆后秘密 3 选 1 并同步公开；整局限发动 1 次（必须在结算季节骰后），翻面后按背面数字在终局加/减声望分（标记 #5 为永久常时，终局手牌每张改为 +3 分）。
                  </li>
                  <li>
                    <strong>两大核心联动牌</strong>：<em>《齐拉之盾》</em>可替代任意弃手牌或献祭场上牌（含药水自献祭）并 +10 水晶；<em>《篡位者渡鸦》</em>复制对手魔器效果但永保神仆类别与 2 声望分，原卡离场时自动自毁。
                  </li>
                </ul>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-violet-300">
                  10 张全局结界牌速查
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {EK_ENCHANTMENT_DEFINITIONS.map((e) => (
                    <div
                      key={e.id}
                      className="p-2.5 rounded-xl bg-slate-800/70 border border-slate-700/80 space-y-0.5"
                    >
                      <div className="font-bold text-white flex items-center justify-between">
                        <span>
                          #{e.numberInSet} {e.nameZh}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200">
                          {e.affectsPhase === 'PRELUDE' ? '序章' : '锦标赛'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-snug">{e.summaryZh}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  12 枚个人特殊能力标记速查
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {EK_SPECIAL_ABILITY_TOKENS.map((t) => (
                    <div
                      key={t.id}
                      className="p-2.5 rounded-xl bg-slate-800/70 border border-slate-700/80 flex items-start justify-between gap-2"
                    >
                      <div>
                        <span className="font-bold text-amber-200">#{t.tokenNumber} </span>
                        <span className="text-slate-200">{t.summaryZh}</span>
                      </div>
                      <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] font-bold text-amber-300">
                        {t.prestigeModifier === 'HAND_CARD_PLUS_3'
                          ? '手牌+3/张'
                          : `${t.prestigeModifier >= 0 ? '+' : ''}${t.prestigeModifier}分`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ==================== Tab 8: 扩展 2：命运之路 ==================== */}
          {tab === 'pod' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-amber-400/35 bg-amber-950/25 p-4 space-y-2">
                <h3 className="text-sm font-extrabold text-amber-200">
                  扩展 2：命运之路（Path of Destiny）核心机制
                </h3>
                <ul className="text-xs text-slate-200 space-y-1.5 list-disc pl-4">
                  <li>
                    <strong>21 种新力量牌（#71–#91，计 42 张，含推广卡《放逐者伊格拉穆尔》）</strong>：可单独与基础版混洗，或与扩展 1《魔法王国》双扩同开（共 91 种力量牌）。
                  </li>
                  <li>
                    <strong>命运之骰（Die of Destiny）</strong>：当翻出启用命运骰的全局结界（如 #1 神圣命运）时启用。个人回合执行季节骰前，可放弃季节骰的全部行动而改掷 1 次命运之骰并累积命运点；终局命运点唯一最高者 <strong>+20 声望</strong>，并列第一各 <strong>+10 声望</strong>（0 命运点不计分）。
                  </li>
                  <li>
                    <strong>复制体（Replica #999，全局限量 10 张）</strong>：由《乌尔姆复制机》生成，视为 7 声望魔器；一旦离场（献祭/收回/弃置）直接移出游戏，永不进入手牌或弃牌堆。
                  </li>
                  <li>
                    <strong>陷阱、锁死与公共召唤区</strong>：<em>《乌尔姆心灵牢笼》</em>拦截下张进场牌逼迫弃置或献祭；<em>《阿戈斯缠绕藤》</em>锁死对手神仆使其全部效果失效；<em>《预言家奥图斯》</em>开启全员每回合可召 1 张的公共召唤区。
                  </li>
                </ul>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  命运之骰 6 面速查
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                  {DIE_OF_DESTINY_FACES.map((f) => {
                    const fmt = formatDestinyFace(f);
                    return (
                      <div
                        key={f.faceIndex}
                        className="p-2.5 rounded-xl bg-slate-800/70 border border-amber-400/25 space-y-0.5"
                      >
                        <div className="font-bold text-amber-200">{fmt.labelZh}</div>
                        <p className="text-[11px] text-slate-300 leading-snug">{fmt.descriptionZh}</p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-violet-300">
                  10 张命运之路全局结界牌速查
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {POD_ENCHANTMENT_DEFINITIONS.map((e) => (
                    <div
                      key={e.id}
                      className="p-2.5 rounded-xl bg-slate-800/70 border border-slate-700/80 space-y-0.5"
                    >
                      <div className="font-bold text-white flex items-center justify-between gap-1">
                        <span>
                          #{e.numberInSet} {e.nameZh}
                        </span>
                        <div className="flex items-center gap-1">
                          {e.enablesDieOfDestiny && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200">
                              启用命运骰
                            </span>
                          )}
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200">
                            {e.affectsPhase === 'PRELUDE' ? '序章' : '锦标赛'}
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-snug">{e.summaryZh}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  6 枚命运之路个人特殊能力标记速查（#13–#18）
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {POD_SPECIAL_ABILITY_TOKENS.map((t) => (
                    <div
                      key={t.id}
                      className="p-2.5 rounded-xl bg-slate-800/70 border border-slate-700/80 flex items-start justify-between gap-2"
                    >
                      <div>
                        <span className="font-bold text-amber-200">#{t.tokenNumber} </span>
                        <span className="text-slate-200">{t.summaryZh}</span>
                        {t.requiresDieOfDestiny && (
                          <span className="ml-1 text-[10px] text-amber-300">（需命运骰）</span>
                        )}
                      </div>
                      <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] font-bold text-amber-300">
                        {t.prestigeModifier === 'HAND_CARD_PLUS_3'
                          ? '手牌+3/张'
                          : `${t.prestigeModifier >= 0 ? '+' : ''}${t.prestigeModifier}分`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ==================== 9. 联机悔棋规则 ==================== */}
          {tab === 'undo' && (
            <div className="space-y-4">
              <div className="rounded-2xl p-4 bg-gradient-to-r from-emerald-500/15 via-slate-800/80 to-teal-500/15 border border-emerald-400/35">
                <h3 className="text-base font-extrabold text-emerald-200 flex items-center gap-2">
                  <Undo2 className="w-4 h-4" />
                  联机协商悔棋（房间可选 · 每人每局 1 次）
                </h3>
                <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                  开设联机牌桌时默认<strong>关闭</strong>，房主可在开房弹窗或开局前的等待桌勾选「开启联机协商悔棋」。大厅房卡与等待桌都会展示醒目的「允许悔棋」标识；关闭时对局顶栏不显示悔棋按钮。
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="rounded-2xl p-4 bg-slate-950/60 border border-emerald-500/30 space-y-2">
                  <div className="font-extrabold text-emerald-300">✓ 支持回退的操作范围</div>
                  <ul className="space-y-1.5 text-slate-300 list-disc pl-4 leading-relaxed">
                    <li>
                      回退你刚刚执行的<strong>最新 1 步真人操作</strong>：包括选错季节骰、掷骰、召唤/激活卡牌、晶化能量、使用奖励行动/特殊能力标记、中断选择，甚至<strong>刚点击了结束回合</strong>。
                    </li>
                    <li>
                      若你在该步之后紧接着由<strong>人机（AI）自动行动</strong>，悔棋会连同人机的后续行动与随机种子一并干净回退。
                    </li>
                    <li>
                      对局日志会精准回退至该步之前，不会丢失更早的历史记录。
                    </li>
                  </ul>
                </div>

                <div className="rounded-2xl p-4 bg-slate-950/60 border border-rose-500/30 space-y-2">
                  <div className="font-extrabold text-rose-300">✕ 不可悔棋的边界条件</div>
                  <ul className="space-y-1.5 text-slate-300 list-disc pl-4 leading-relaxed">
                    <li>
                      <strong>其他真人玩家已行动</strong>：一旦下一位真人玩家执行了任何操作，你之前的动作即锁定，无法跨人回退。
                    </li>
                    <li>
                      <strong>本局次数已用完（0/1）</strong>：每位玩家整局仅限成功悔棋 1 次，重启断线重连后依然保持计数，不会重置。
                    </li>
                    <li>
                      <strong>对局已结束 / 暂停 / 观战</strong>：终局算分后、断线暂停期间或观战身份均不可发起；序章未满员锁定自带免费取消，不占用悔棋次数。
                    </li>
                  </ul>
                </div>
              </div>

              <div className="rounded-2xl p-4 bg-slate-950/65 border border-slate-800 space-y-2.5 text-xs">
                <div className="font-extrabold text-amber-200">协商表决、棋钟与防骚扰机制</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-slate-300">
                  <div className="rounded-xl p-3 bg-slate-900/80 border border-slate-800 space-y-1">
                    <div className="font-bold text-white">1. 全员同意生效</div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      2–4 人联机需其他在线真人玩家<strong>全员同意</strong>（30 秒内未确认自动取消）；纯人机桌无其他真人审批者，确认后立即生效。
                    </p>
                  </div>
                  <div className="rounded-xl p-3 bg-slate-900/80 border border-slate-800 space-y-1">
                    <div className="font-bold text-white">2. 棋钟公平结算</div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      等待表决期间全员棋钟自动暂停。同意回滚后会<strong>退还对手期间消耗的时间</strong>并撤销你的该步加秒，但不退还发起者自己的思考耗时。
                    </p>
                  </div>
                  <div className="rounded-xl p-3 bg-slate-900/80 border border-slate-800 space-y-1">
                    <div className="font-bold text-white">3. 次数与防刷保护</div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      仅全员同意并执行成功后消耗 1 次机会；拒绝/撤回/超时不消耗。同一步被拒或超时后锁定不可再刷，取消后也有冷却与次数上限。
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl px-4 py-2.5 bg-slate-950/50 border border-slate-800 text-[11px] text-slate-400">
                提示：<strong className="text-slate-200">本地单机 / 热座模式</strong>仍保留原有的「安全撤销」（无需对手确认，仅限本回合未触发抽牌/重掷/对手中断的纯确定性操作）。
              </div>
            </div>
          )}
        </div>

        {/* 底部操作栏 */}
        <div className="px-6 py-3.5 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setShowRulebook(false);
              startTutorialMatch();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/30 cursor-pointer"
          >
            <GraduationCap className="w-4 h-4" />
            {hasActiveMatch ? '重新开启一局新手教学局' : '边玩边学：进入新手教学局'}
          </button>

          <button
            type="button"
            onClick={() => setShowRulebook(false)}
            className="px-5 py-2 rounded-xl text-xs font-extrabold bg-amber-400 text-slate-950 hover:bg-amber-300 cursor-pointer"
          >
            我明白了，返回游戏
          </button>
        </div>
      </div>
    </div>
  );
}
