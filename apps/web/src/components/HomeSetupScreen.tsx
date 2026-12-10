import type { PlayerCount } from '@seasons/game-data';
import type { GameDifficulty } from '@seasons/protocol';
import {
  BookOpen,
  Bot,
  Crown,
  Dices,
  Globe,
  GraduationCap,
  Play,
  Shield,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { useGameStore, type SeatConfig } from '../store/gameStore';

const INITIAL_SEATS: SeatConfig[] = [
  { id: 'p1', name: '玩家 1（冬之学徒）', isBot: false },
  { id: 'p2', name: '陪练 Bot（春之学徒）', isBot: true },
  { id: 'p3', name: '玩家 3（夏之学徒）', isBot: true },
  { id: 'p4', name: '玩家 4（秋之学徒）', isBot: true },
];

export function HomeSetupScreen() {
  const startLocalMatch = useGameStore((s) => s.startLocalMatch);
  const startTutorialMatch = useGameStore((s) => s.startTutorialMatch);
  const setShowRulebook = useGameStore((s) => s.setShowRulebook);
  const openOnlineLobby = useGameStore((s) => s.openOnlineLobby);

  const [playerCount, setPlayerCount] = useState<PlayerCount>(2);
  const [difficulty, setDifficulty] = useState<GameDifficulty>('ARCHMAGE');
  const [seats, setSeats] = useState<SeatConfig[]>(INITIAL_SEATS);
  const [useBgaBalanceErrata, setUseBgaBalanceErrata] = useState(true);
  const [finiteEnergyPool, setFiniteEnergyPool] = useState(true);
  const [hotseatPrivacyShield, setHotseatPrivacyShield] = useState(true);
  const [manualDiceRoll, setManualDiceRoll] = useState(true);

  const activeSeats = seats.slice(0, playerCount);

  const updateSeat = (idx: number, patch: Partial<SeatConfig>) => {
    setSeats((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const handleQuickMode = (mode: 'solo-bot' | 'hotseat-2p') => {
    setPlayerCount(2);
    if (mode === 'solo-bot') {
      setSeats((prev) => [
        { ...prev[0]!, name: '我（大法师）', isBot: false },
        { ...prev[1]!, name: '陪练 Bot', isBot: true },
        prev[2]!,
        prev[3]!,
      ]);
      setHotseatPrivacyShield(false);
    } else {
      setSeats((prev) => [
        { ...prev[0]!, name: '玩家 1', isBot: false },
        { ...prev[1]!, name: '玩家 2', isBot: false },
        prev[2]!,
        prev[3]!,
      ]);
      setHotseatPrivacyShield(true);
    }
  };

  return (
    <div className="min-h-full bg-gradient-to-br from-slate-950 via-indigo-950/60 to-slate-950 flex items-center justify-center p-6">
      <div className="w-full max-w-3xl rounded-3xl border border-slate-700/80 bg-slate-900/90 backdrop-blur-xl shadow-2xl p-8 space-y-6">
        {/* 标题头 */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-400/30 mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              完整基础版 · 01–50 全卡实装 · 9 选 9 序章轮抽与藏书分堆
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight text-white">
              四季物语 <span className="text-slate-400 font-light">Seasons</span>
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              纯 TypeScript 确定性规则引擎驱动 · 支持单人人机、本地热座与跨设备权威联机对战
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openOnlineLobby()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-lg shadow-sky-900/40 hover:from-sky-400 hover:to-indigo-400 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              多人联机大厅
            </button>
            <button
              type="button"
              onClick={() => handleQuickMode('solo-bot')}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-sky-500/15 text-sky-200 border border-sky-400/30 hover:bg-sky-500/25 cursor-pointer"
            >
              单人 vs Bot
            </button>
            <button
              type="button"
              onClick={() => handleQuickMode('hotseat-2p')}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-violet-500/15 text-violet-200 border border-violet-400/30 hover:bg-violet-500/25 cursor-pointer"
            >
              双人热座
            </button>
          </div>
        </div>

        {/* 新手引导与规则速查横幅 */}
        <div className="rounded-2xl border border-emerald-400/35 bg-gradient-to-r from-emerald-950/55 via-slate-900/90 to-amber-950/45 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-white">
                第一次玩《四季物语》？手把手 3 分钟上手！
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                进入交互式教学局，跟着高亮引导亲手完成选骰、升等级、召唤卡牌与晶化，对局全程配备实时「新手助手」。
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowRulebook(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-800/90 border border-slate-600 text-slate-200 hover:border-amber-400/60 hover:text-white cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-amber-300" />
              图文规则
            </button>
            <button
              type="button"
              onClick={startTutorialMatch}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-emerald-400 text-slate-950 hover:bg-emerald-300 shadow-md shadow-emerald-500/20 cursor-pointer"
            >
              <GraduationCap className="w-4 h-4" />
              开启新手引导局
            </button>
          </div>
        </div>

        {/* 游戏难度与卡池模式选择 */}
        <div className="space-y-2.5">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-200">
            <Crown className="w-4 h-4 text-amber-300" />
            难度与卡池模式
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(
              [
                {
                  id: 'ARCHMAGE' as const,
                  title: '大法师竞技版',
                  badge: '完整 01–50',
                  desc: '全 50 张卡池 + 序章 9 选 9 轮抽 & 3+3+3 分年',
                },
                {
                  id: 'MAGICIAN' as const,
                  title: '魔法师轮抽版',
                  badge: '基础 01–30',
                  desc: '01–30 卡池 + 序章 9 选 9 轮抽 & 3+3+3 分年',
                },
                {
                  id: 'APPRENTICE' as const,
                  title: '学徒预设模式',
                  badge: '跳过轮抽',
                  desc: '01–30 固定预设牌组，开局直接掷骰进入锦标赛',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDifficulty(opt.id)}
                className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                  difficulty === opt.id
                    ? 'bg-amber-500/20 border-amber-400 text-amber-100 shadow-sm shadow-amber-500/10'
                    : 'bg-slate-800/70 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-extrabold">{opt.title}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-950/60 border border-slate-600/60 text-amber-300">
                    {opt.badge}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1 leading-snug">{opt.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* 玩家人数选择 */}
        <div className="space-y-2.5">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-200">
            <Users className="w-4 h-4 text-amber-300" />
            参战人数（每季可用骰数 = 人数 + 1）
          </label>
          <div className="grid grid-cols-3 gap-3">
            {([2, 3, 4] as PlayerCount[]).map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => setPlayerCount(cnt)}
                className={`py-2.5 rounded-xl font-bold text-sm border transition-all cursor-pointer ${
                  playerCount === cnt
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-slate-800/70 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                {cnt} 人局（{cnt + 1} 颗季节骰）
              </button>
            ))}
          </div>
        </div>

        {/* 座位昵称与真人/Bot 切换 */}
        <div className="space-y-2.5">
          <div className="text-sm font-bold text-slate-200">法师座位与操控方式</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {activeSeats.map((seat, idx) => (
              <div
                key={seat.id}
                className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-800/80 border border-slate-700"
              >
                <input
                  type="text"
                  value={seat.name}
                  onChange={(e) => updateSeat(idx, { name: e.target.value })}
                  className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-sm text-white focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  onClick={() => updateSeat(idx, { isBot: !seat.isBot })}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer shrink-0 ${
                    seat.isBot
                      ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                      : 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                  }`}
                  title="点击切换真人操控 / 随机陪练 Bot"
                >
                  {seat.isBot ? <Bot className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
                  {seat.isBot ? 'Bot' : '真人'}
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* 规则选项 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-950/25 border border-amber-500/35 cursor-pointer">
            <input
              type="checkbox"
              checked={manualDiceRoll}
              onChange={(e) => setManualDiceRoll(e.target.checked)}
              className="mt-1 accent-amber-500"
            />
            <div>
              <div className="text-xs font-bold text-amber-200 flex items-center gap-1">
                <Dices className="w-3.5 h-3.5 text-amber-300" />
                抽骰与掷骰池仪式
              </div>
              <div className="text-[11px] text-slate-300 mt-0.5">
                开局抽取四季骰池，每轮在胡桃木丝绒池中亲手摇骰抛掷与封存时间骰
              </div>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-800/60 border border-slate-700/80 cursor-pointer">
            <input
              type="checkbox"
              checked={useBgaBalanceErrata}
              onChange={(e) => setUseBgaBalanceErrata(e.target.checked)}
              className="mt-1 accent-amber-500"
            />
            <div>
              <div className="text-xs font-bold text-white">BGA 平衡勘误版</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                #05 天平 2 费 / #31 元素护符风 +1 召唤 / #43 神仆雕像入场 +10 水晶
              </div>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-800/60 border border-slate-700/80 cursor-pointer">
            <input
              type="checkbox"
              checked={finiteEnergyPool}
              onChange={(e) => setFiniteEnergyPool(e.target.checked)}
              className="mt-1 accent-amber-500"
            />
            <div>
              <div className="text-xs font-bold text-white">严格有限能量池</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                还原实体桌游每色 16 枚上限（关闭则为无限池）
              </div>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-800/60 border border-slate-700/80 cursor-pointer">
            <input
              type="checkbox"
              checked={hotseatPrivacyShield}
              onChange={(e) => setHotseatPrivacyShield(e.target.checked)}
              className="mt-1 accent-amber-500"
            />
            <div>
              <div className="text-xs font-bold text-white flex items-center gap-1">
                <Shield className="w-3.5 h-3.5 text-amber-300" />
                热座传机遮罩
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                多真人切换视角时先遮屏防偷看手牌与藏书
              </div>
            </div>
          </label>
        </div>

        {/* 开局按钮 */}
        <button
          type="button"
          onClick={() =>
            startLocalMatch({
              playerCount,
              difficulty,
              seats: activeSeats,
              useBgaBalanceErrata,
              finiteEnergyPool,
              hotseatPrivacyShield,
              manualDiceRoll,
            })
          }
          className="w-full py-3.5 rounded-2xl font-extrabold text-base bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 text-slate-950 hover:brightness-110 shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 cursor-pointer"
        >
          <Play className="w-5 h-5 fill-current" />
          开启三年魔法锦标赛
        </button>
      </div>
    </div>
  );
}
