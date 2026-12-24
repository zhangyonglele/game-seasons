import {
  ALL_ENCHANTMENT_DEFINITIONS,
  EK_ENCHANTMENT_DEFINITIONS,
  POD_ENCHANTMENT_DEFINITIONS,
  type EnchantmentId,
  type PlayerCount,
} from '@seasons/game-data';
import type { EnchantmentMode, ExpansionId, GameDifficulty } from '@seasons/protocol';
import {
  Bot,
  ChevronDown,
  Crown,
  Dices,
  Play,
  Shield,
  SlidersHorizontal,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { LocalMatchOptions, SeatConfig } from '../../store/gameStore';

const INITIAL_SEATS: SeatConfig[] = [
  { id: 'p1', name: '玩家 1（冬之学徒）', isBot: false },
  { id: 'p2', name: '陪练 Bot（春之学徒）', isBot: true },
  { id: 'p3', name: '玩家 3（夏之学徒）', isBot: true },
  { id: 'p4', name: '玩家 4（秋之学徒）', isBot: true },
];

export const DIFFICULTY_OPTIONS: readonly {
  id: GameDifficulty;
  title: string;
  badge: string;
  desc: string;
}[] = [
  {
    id: 'ARCHMAGE',
    title: '大法师竞技版',
    badge: '01–50 全卡',
    desc: '全 50 张卡池 + 序章 9 选 9 轮抽与 3+3+3 分年',
  },
  {
    id: 'MAGICIAN',
    title: '魔法师轮抽版',
    badge: '01–30 基础',
    desc: '01–30 核心卡池 + 序章 9 选 9 轮抽与 3+3+3 分年',
  },
  {
    id: 'APPRENTICE',
    title: '学徒预设模式',
    badge: '跳过轮抽',
    desc: '01–30 固定预设牌组，开局直接掷骰进入锦标赛',
  },
];

interface LocalMatchSetupModalProps {
  open: boolean;
  initialDifficulty?: GameDifficulty;
  onClose: () => void;
  onStartMatch: (options: LocalMatchOptions) => void;
}

export function LocalMatchSetupModal({
  open,
  initialDifficulty = 'ARCHMAGE',
  onClose,
  onStartMatch,
}: LocalMatchSetupModalProps) {
  const [playerCount, setPlayerCount] = useState<PlayerCount>(2);
  const [difficulty, setDifficulty] = useState<GameDifficulty>(initialDifficulty);
  const [seats, setSeats] = useState<SeatConfig[]>(INITIAL_SEATS);
  const [useBgaBalanceErrata, setUseBgaBalanceErrata] = useState(true);
  const [finiteEnergyPool, setFiniteEnergyPool] = useState(true);
  const [hotseatPrivacyShield, setHotseatPrivacyShield] = useState(false);
  const [manualDiceRoll, setManualDiceRoll] = useState(true);
  const [enableEK, setEnableEK] = useState(false);
  const [enablePOD, setEnablePOD] = useState(false);
  const [enchantmentMode, setEnchantmentMode] = useState<EnchantmentMode>('RANDOM');
  const [specifiedEnchantmentId, setSpecifiedEnchantmentId] = useState<EnchantmentId>(
    EK_ENCHANTMENT_DEFINITIONS[0]!.id,
  );
  const [enableSpecialAbilityTokens, setEnableSpecialAbilityTokens] = useState(true);
  const [showAdvancedRules, setShowAdvancedRules] = useState(false);

  const availableEnchantments =
    enableEK && enablePOD
      ? ALL_ENCHANTMENT_DEFINITIONS
      : enablePOD
        ? POD_ENCHANTMENT_DEFINITIONS
        : EK_ENCHANTMENT_DEFINITIONS;
  const effectiveSpecifiedEnchantmentId: EnchantmentId = availableEnchantments.some(
    (e) => e.id === specifiedEnchantmentId,
  )
    ? specifiedEnchantmentId
    : availableEnchantments[0]!.id;

  useEffect(() => {
    if (open) {
      setDifficulty(initialDifficulty);
    }
  }, [open, initialDifficulty]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeSeats = seats.slice(0, playerCount);

  const updateSeat = (idx: number, patch: Partial<SeatConfig>) => {
    setSeats((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const applyQuickPreset = (mode: 'solo-bot' | 'hotseat-2p') => {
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

  const handleStart = () => {
    const ekActive = enableEK && difficulty !== 'APPRENTICE';
    const podActive = enablePOD && difficulty !== 'APPRENTICE';
    const anyExpActive = ekActive || podActive;
    const expansions: ExpansionId[] = [
      ...(ekActive ? (['ENCHANTED_KINGDOM'] as const) : []),
      ...(podActive ? (['PATH_OF_DESTINY'] as const) : []),
    ];
    onStartMatch({
      playerCount,
      difficulty,
      seats: activeSeats,
      useBgaBalanceErrata,
      finiteEnergyPool,
      hotseatPrivacyShield,
      manualDiceRoll,
      expansions,
      enchantmentMode: anyExpActive ? enchantmentMode : 'NONE',
      specifiedEnchantmentId:
        anyExpActive && enchantmentMode === 'SPECIFIED'
          ? effectiveSpecifiedEnchantmentId
          : undefined,
      enableSpecialAbilityTokens: anyExpActive ? enableSpecialAbilityTokens : false,
    });
  };

  return (
    <div
      className="modal-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-slate-950/84 p-4"
      onClick={onClose}
    >
      <div
        className="modal-panel-enter w-full max-w-2xl max-h-[90vh] flex flex-col rounded-3xl border border-amber-400/30 bg-slate-900/95 shadow-2xl shadow-black/70 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div className="px-6 py-4 bg-gradient-to-r from-amber-950/40 via-slate-900 to-indigo-950/40 border-b border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-extrabold text-white tracking-tight">本地对战配置</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              自由切换单人陪练 Bot 或 2–4 人同屏热座，自定义卡池与规则细节
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => applyQuickPreset('solo-bot')}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/15 text-sky-200 border border-sky-400/30 hover:bg-sky-500/25 transition-colors cursor-pointer"
            >
              单人 vs Bot
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset('hotseat-2p')}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-violet-500/15 text-violet-200 border border-violet-400/30 hover:bg-violet-500/25 transition-colors cursor-pointer"
            >
              双人热座
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer ml-1"
              aria-label="关闭本地对战配置"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 主体配置 */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* 难度与卡池模式 */}
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
              <Crown className="w-3.5 h-3.5 text-amber-300" />
              难度与卡池模式
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {DIFFICULTY_OPTIONS.map((opt) => {
                const selected = difficulty === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDifficulty(opt.id)}
                    className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      selected
                        ? 'bg-amber-500/15 border-amber-400 text-amber-100 shadow-sm shadow-amber-500/10'
                        : 'bg-slate-950/50 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-extrabold">{opt.title}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded border ${
                          selected
                            ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                            : 'bg-slate-900 border-slate-700 text-slate-400'
                        }`}
                      >
                        {opt.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1.5 leading-snug">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 参战人数 */}
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
              <Users className="w-3.5 h-3.5 text-amber-300" />
              参战人数（每季季节骰 = 人数 + 1）
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {([2, 3, 4] as PlayerCount[]).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => setPlayerCount(cnt)}
                  className={`py-2.5 px-3 rounded-xl font-bold text-xs sm:text-sm border transition-all cursor-pointer ${
                    playerCount === cnt
                      ? 'bg-amber-500/15 border-amber-400 text-amber-200'
                      : 'bg-slate-950/50 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {cnt} 人局 · {cnt + 1} 颗骰
                </button>
              ))}
            </div>
          </div>

          {/* 法师座位 */}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-300">
              法师座位与操控方式
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {activeSeats.map((seat, idx) => (
                <div
                  key={seat.id}
                  className="flex items-center gap-2 p-2 rounded-xl bg-slate-950/60 border border-slate-800"
                >
                  <input
                    type="text"
                    value={seat.name}
                    onChange={(e) => updateSeat(idx, { name: e.target.value })}
                    className="flex-1 min-w-0 bg-slate-900 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={() => updateSeat(idx, { isBot: !seat.isBot })}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer shrink-0 transition-colors ${
                      seat.isBot
                        ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200 hover:bg-cyan-500/25'
                        : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/25'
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

          {/* 扩展包选择：扩展 1 魔法王国 + 扩展 2 命运之路 */}
          <div className="rounded-2xl border border-violet-500/30 bg-violet-950/20 p-4 space-y-3">
            <label
              className={`flex items-start justify-between gap-3 ${
                difficulty === 'APPRENTICE' ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  disabled={difficulty === 'APPRENTICE'}
                  checked={enableEK && difficulty !== 'APPRENTICE'}
                  onChange={(e) => setEnableEK(e.target.checked)}
                  className="mt-1 accent-violet-500"
                />
                <div>
                  <div className="text-xs font-extrabold text-violet-200 flex flex-wrap items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-violet-300" />
                    扩展 1：魔法王国（Enchanted Kingdom）
                    <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/30 text-[10px] text-violet-200">
                      +40 牌 · 10 结界 · 12 能力标记
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {difficulty === 'APPRENTICE'
                      ? '学徒预设模式仅使用固定基础牌组；切换至「魔法师」或「大法师」即可启用扩展包。'
                      : '混入 #51–#70 力量牌、公共能量池扩容至 20/色，并启用全局结界与个人特殊能力标记。'}
                  </div>
                </div>
              </div>
            </label>

            <label
              className={`flex items-start justify-between gap-3 pt-2.5 border-t border-violet-500/20 ${
                difficulty === 'APPRENTICE' ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  disabled={difficulty === 'APPRENTICE'}
                  checked={enablePOD && difficulty !== 'APPRENTICE'}
                  onChange={(e) => setEnablePOD(e.target.checked)}
                  className="mt-1 accent-rose-500"
                />
                <div>
                  <div className="text-xs font-extrabold text-rose-200 flex flex-wrap items-center gap-1.5">
                    <Dices className="w-3.5 h-3.5 text-rose-300" />
                    扩展 2：命运之路（Path of Destiny）
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/30 text-[10px] text-rose-200">
                      +42 牌 · 10 结界 · 6 能力标记 · 命运骰
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {difficulty === 'APPRENTICE'
                      ? '切换至「魔法师」或「大法师」即可启用命运之路（支持单开或与魔法王国混玩）。'
                      : '混入 #71–#91 力量牌（含放逐者伊格拉穆尔）、命运骰子、复制体牌池、陷阱与锁死机制。'}
                  </div>
                </div>
              </div>
            </label>

            {(enableEK || enablePOD) && difficulty !== 'APPRENTICE' && (
              <div className="pt-2 border-t border-violet-500/20 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="text-[11px] font-bold text-violet-200 mb-1.5">全局结界牌</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['RANDOM', 'SPECIFIED', 'NONE'] as EnchantmentMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setEnchantmentMode(mode)}
                        className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                          enchantmentMode === mode
                            ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                            : 'bg-slate-950/60 border-slate-700 text-slate-400 hover:text-white'
                        }`}
                      >
                        {mode === 'RANDOM' ? '随机抽取' : mode === 'SPECIFIED' ? '指定结界' : '关闭'}
                      </button>
                    ))}
                  </div>
                  {enchantmentMode === 'SPECIFIED' && (
                    <select
                      value={effectiveSpecifiedEnchantmentId}
                      onChange={(e) => setSpecifiedEnchantmentId(e.target.value as EnchantmentId)}
                      className="mt-2 w-full rounded-lg bg-slate-950 border border-violet-500/40 px-2.5 py-1.5 text-xs text-violet-100 focus:outline-none focus:border-violet-400"
                    >
                      {availableEnchantments.map((ench) => (
                        <option key={ench.id} value={ench.id}>
                          [{ench.expansionSet === 'PATH_OF_DESTINY' ? '二扩' : '一扩'} #{ench.numberInSet}] {ench.nameZh} ({ench.affectsPhase === 'PRELUDE' ? '序章' : '锦标赛'})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-950/50 border border-violet-500/20 cursor-pointer self-start">
                  <input
                    type="checkbox"
                    checked={enableSpecialAbilityTokens}
                    onChange={(e) => setEnableSpecialAbilityTokens(e.target.checked)}
                    className="mt-0.5 accent-violet-500"
                  />
                  <div>
                    <div className="text-xs font-bold text-violet-100">个人特殊能力标记</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                      序章暗抽 3 枚，分堆后秘密 3 选 1 并同步公开
                    </div>
                  </div>
                </label>
              </div>
            )}
          </div>

          {/* 高级规则开关（折叠收纳，减少视觉拥挤） */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/40 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvancedRules((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="w-3.5 h-3.5 text-amber-300" />
                高级规则选项
                <span className="text-[11px] font-normal text-slate-500">
                  （{manualDiceRoll ? '手动掷骰' : '自动掷骰'} ·{' '}
                  {useBgaBalanceErrata ? 'BGA 平衡版' : '2012 原版'} ·{' '}
                  {finiteEnergyPool ? '有限能量池' : '无限能量池'}）
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform ${
                  showAdvancedRules ? 'rotate-180' : ''
                }`}
              />
            </button>

            {showAdvancedRules && (
              <div className="px-4 pb-4 pt-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5 border-t border-slate-800/80">
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-950/20 border border-amber-500/25 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={manualDiceRoll}
                    onChange={(e) => setManualDiceRoll(e.target.checked)}
                    className="mt-0.5 accent-amber-500"
                  />
                  <div>
                    <div className="text-xs font-bold text-amber-200 flex items-center gap-1">
                      <Dices className="w-3.5 h-3.5 text-amber-300" />
                      抽骰与掷骰池仪式
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                      开局抽取四季骰池，每轮亲手摇骰抛掷与封存时间骰
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-900/70 border border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useBgaBalanceErrata}
                    onChange={(e) => setUseBgaBalanceErrata(e.target.checked)}
                    className="mt-0.5 accent-amber-500"
                  />
                  <div>
                    <div className="text-xs font-bold text-white">BGA 平衡勘误版</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                      #05 天平 2 费 / #31 护符风 +1 召唤 / #43 神仆 +10 水晶
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-900/70 border border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={finiteEnergyPool}
                    onChange={(e) => setFiniteEnergyPool(e.target.checked)}
                    className="mt-0.5 accent-amber-500"
                  />
                  <div>
                    <div className="text-xs font-bold text-white">严格有限能量池</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                      还原实体桌游每色 16 枚上限（关闭则为无限池）
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-900/70 border border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hotseatPrivacyShield}
                    onChange={(e) => setHotseatPrivacyShield(e.target.checked)}
                    className="mt-0.5 accent-amber-500"
                  />
                  <div>
                    <div className="text-xs font-bold text-white flex items-center gap-1">
                      <Shield className="w-3.5 h-3.5 text-amber-300" />
                      热座传机遮罩
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                      多真人同屏切换视角时先遮屏防偷看手牌与藏书
                    </div>
                  </div>
                </label>
              </div>
            )}
          </div>
        </div>

        {/* 底部行动栏 */}
        <div className="px-6 py-4 border-t border-slate-800 bg-slate-950/60 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleStart}
            className="px-6 py-2.5 rounded-xl font-extrabold text-sm bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 text-slate-950 hover:brightness-110 shadow-lg shadow-amber-500/20 inline-flex items-center gap-2 transition-all cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            开启三年魔法锦标赛
          </button>
        </div>
      </div>
    </div>
  );
}
