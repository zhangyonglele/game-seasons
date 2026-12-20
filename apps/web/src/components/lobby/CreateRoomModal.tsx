import {
  ALL_ENCHANTMENT_DEFINITIONS,
  EK_ENCHANTMENT_DEFINITIONS,
  POD_ENCHANTMENT_DEFINITIONS,
  type EnchantmentId,
  type PlayerCount,
} from '@seasons/game-data';
import {
  createDefaultGameConfig,
  type EnchantmentMode,
  type GameConfig,
  type GameDifficulty,
} from '@seasons/protocol';
import { Clock, Crown, Dices, Lock, Plus, Sparkles, Undo2, Users, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CLOCK_PRESETS, DIFFICULTY_META } from './lobbyHelpers';

interface CreateRoomModalProps {
  open: boolean;
  defaultNickname: string;
  onClose: () => void;
  onCreate: (options: {
    config: GameConfig;
    roomName?: string;
    password?: string;
    turnClockInitialSec: number;
    turnClockIncrementSec: number;
  }) => void;
}

export function CreateRoomModal({
  open,
  defaultNickname,
  onClose,
  onCreate,
}: CreateRoomModalProps) {
  const [roomName, setRoomName] = useState('');
  const [playerCount, setPlayerCount] = useState<PlayerCount>(2);
  const [difficulty, setDifficulty] = useState<GameDifficulty>('ARCHMAGE');
  const [clockPresetIdx, setClockPresetIdx] = useState(1);
  const [useBgaBalanceErrata, setUseBgaBalanceErrata] = useState(true);
  const [finiteEnergyPool, setFiniteEnergyPool] = useState(true);
  const [manualDiceRoll, setManualDiceRoll] = useState(true);
  const [allowUndo, setAllowUndo] = useState(false);
  const [enableEK, setEnableEK] = useState(false);
  const [enablePOD, setEnablePOD] = useState(false);
  const [enchantmentMode, setEnchantmentMode] = useState<EnchantmentMode>('RANDOM');
  const [specifiedEnchantmentId, setSpecifiedEnchantmentId] = useState<EnchantmentId>(
    EK_ENCHANTMENT_DEFINITIONS[0]!.id,
  );
  const [enableSpecialAbilityTokens, setEnableSpecialAbilityTokens] = useState(true);
  const [password, setPassword] = useState('');

  useEffect(() => {
    if (open) {
      setAllowUndo(false);
      setPassword('');
    }
  }, [open]);

  if (!open) return null;

  const ekActive = enableEK && difficulty !== 'APPRENTICE';
  const podActive = enablePOD && difficulty !== 'APPRENTICE';
  const anyExpansionActive = ekActive || podActive;
  const availableEnchantments =
    ekActive && podActive
      ? ALL_ENCHANTMENT_DEFINITIONS
      : ekActive
        ? EK_ENCHANTMENT_DEFINITIONS
        : podActive
          ? POD_ENCHANTMENT_DEFINITIONS
          : [];
  const effectiveSpecifiedEnchantmentId =
    availableEnchantments.find((e) => e.id === specifiedEnchantmentId)?.id ??
    availableEnchantments[0]?.id;

  const handleSubmit = () => {
    const preset = CLOCK_PRESETS[clockPresetIdx]!;
    const expansions: Array<'ENCHANTED_KINGDOM' | 'PATH_OF_DESTINY'> = [];
    if (ekActive) expansions.push('ENCHANTED_KINGDOM');
    if (podActive) expansions.push('PATH_OF_DESTINY');
    onCreate({
      roomName: roomName.trim() || `${defaultNickname || '大法师'}的牌桌`,
      config: createDefaultGameConfig({
        playerCount,
        difficulty,
        useBgaBalanceErrata,
        finiteEnergyPool,
        manualDiceRoll,
        allowUndo,
        expansions,
        enchantmentMode: anyExpansionActive ? enchantmentMode : 'NONE',
        specifiedEnchantmentId:
          anyExpansionActive && enchantmentMode === 'SPECIFIED'
            ? effectiveSpecifiedEnchantmentId
            : undefined,
        enableSpecialAbilityTokens: anyExpansionActive ? enableSpecialAbilityTokens : false,
      }),
      password: password.trim() || undefined,
      turnClockInitialSec: preset.initial,
      turnClockIncrementSec: preset.inc,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-3xl border border-amber-400/30 bg-slate-900/95 shadow-2xl shadow-black/60 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-amber-950/50 via-slate-900 to-indigo-950/50 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300">
              <Plus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-white">开设新牌桌</h3>
              <p className="text-xs text-slate-400">
                开设后会立刻展示在大厅列表中，其他玩家可一键入座
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white cursor-pointer"
            aria-label="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* 房间名称 */}
          <div>
            <label className="text-xs font-bold text-slate-300 block mb-1.5">
              牌桌名称（公开显示在大厅）
            </label>
            <input
              type="text"
              maxLength={36}
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder={`${defaultNickname || '大法师'}的牌桌（例如：新手友好局 / 晚间大法师切磋）`}
              className="w-full rounded-xl bg-slate-950/80 border border-slate-700 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
          </div>

          {/* 参战人数 */}
          <div>
            <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5 mb-1.5">
              <Users className="w-3.5 h-3.5 text-sky-400" />
              席位人数
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {([2, 3, 4] as PlayerCount[]).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => setPlayerCount(cnt)}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                    playerCount === cnt
                      ? 'bg-sky-500/20 border-sky-400 text-sky-100 shadow-sm shadow-sky-500/15'
                      : 'bg-slate-950/60 border-slate-700/80 text-slate-400 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  <div>{cnt} 人局</div>
                  <div className="text-[10px] font-normal opacity-75 mt-0.5">
                    {cnt + 1} 颗季节骰
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* 规则模式 */}
          <div>
            <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5 mb-1.5">
              <Crown className="w-3.5 h-3.5 text-amber-400" />
              卡池与规则模式
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(['ARCHMAGE', 'MAGICIAN', 'APPRENTICE'] as const).map((id) => {
                const meta = DIFFICULTY_META[id];
                const active = difficulty === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDifficulty(id)}
                    className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      active
                        ? 'bg-amber-500/15 border-amber-400 text-amber-100'
                        : 'bg-slate-950/60 border-slate-700/80 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-extrabold">{meta.label}</span>
                    </div>
                    <div className="text-[10px] text-amber-300/90 mt-0.5">{meta.cardsLabel}</div>
                    <p className="text-[10px] text-slate-400 mt-1 leading-snug">{meta.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 扩展配置：魔法王国 & 命运之路 */}
          <div className="rounded-2xl border border-violet-500/30 bg-violet-950/20 p-3.5 space-y-2.5">
            <label
              className={`flex items-start gap-2.5 ${
                difficulty === 'APPRENTICE' ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <input
                type="checkbox"
                disabled={difficulty === 'APPRENTICE'}
                checked={enableEK && difficulty !== 'APPRENTICE'}
                onChange={(e) => setEnableEK(e.target.checked)}
                className="mt-0.5 accent-violet-500"
              />
              <div>
                <div className="text-xs font-extrabold text-violet-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-violet-300" />
                  启用扩展 1：魔法王国（+40 牌 · 10 结界 · 12 能力标记）
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {difficulty === 'APPRENTICE'
                    ? '切换至魔法师或大法师模式即可启用'
                    : '混入 #51–#70 力量牌并提升公共能量池至 20/色'}
                </div>
              </div>
            </label>

            <label
              className={`flex items-start gap-2.5 pt-2 border-t border-violet-500/15 ${
                difficulty === 'APPRENTICE' ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <input
                type="checkbox"
                disabled={difficulty === 'APPRENTICE'}
                checked={enablePOD && difficulty !== 'APPRENTICE'}
                onChange={(e) => setEnablePOD(e.target.checked)}
                className="mt-0.5 accent-amber-400"
              />
              <div>
                <div className="text-xs font-extrabold text-amber-200 flex items-center gap-1.5">
                  <Dices className="w-3.5 h-3.5 text-amber-300" />
                  启用扩展 2：命运之路（+42 牌 · 10 结界 · 6 标记 · 命运骰）
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {difficulty === 'APPRENTICE'
                    ? '切换至魔法师或大法师模式即可启用'
                    : '混入 #71–#91 力量牌（含放逐者伊格拉穆尔）、命运骰、陷阱、锁死与复制体机制'}
                </div>
              </div>
            </label>

            {anyExpansionActive && (
              <div className="pt-2 border-t border-violet-500/20 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <div className="text-[11px] font-bold text-violet-200 mb-1">全局结界</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['RANDOM', 'SPECIFIED', 'NONE'] as EnchantmentMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setEnchantmentMode(mode)}
                        className={`py-1 px-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          enchantmentMode === mode
                            ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                            : 'bg-slate-950/60 border-slate-700 text-slate-400'
                        }`}
                      >
                        {mode === 'RANDOM' ? '随机' : mode === 'SPECIFIED' ? '指定' : '关闭'}
                      </button>
                    ))}
                  </div>
                  {enchantmentMode === 'SPECIFIED' && (
                    <select
                      value={effectiveSpecifiedEnchantmentId ?? ''}
                      onChange={(e) => setSpecifiedEnchantmentId(e.target.value as EnchantmentId)}
                      className="mt-1.5 w-full rounded-lg bg-slate-950 border border-violet-500/40 px-2 py-1 text-[11px] text-violet-100"
                    >
                      {availableEnchantments.map((ench) => (
                        <option key={ench.id} value={ench.id}>
                          [{ench.expansionSet === 'PATH_OF_DESTINY' ? '命运之路' : '魔法王国'}] #
                          {ench.numberInSet} {ench.nameZh}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-950/50 border border-violet-500/20 text-xs text-violet-100 cursor-pointer self-start">
                  <input
                    type="checkbox"
                    checked={enableSpecialAbilityTokens}
                    onChange={(e) => setEnableSpecialAbilityTokens(e.target.checked)}
                    className="accent-violet-500"
                  />
                  <span>启用个人特殊能力标记</span>
                </label>
              </div>
            )}
          </div>

          {/* 棋钟预设 */}
          <div>
            <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5 mb-1.5">
              <Clock className="w-3.5 h-3.5 text-violet-400" />
              思考棋钟（每回合加秒）
            </label>
            <div className="grid grid-cols-3 gap-2">
              {CLOCK_PRESETS.map((p, idx) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setClockPresetIdx(idx)}
                  className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    clockPresetIdx === idx
                      ? 'bg-violet-500/20 border-violet-400 text-violet-100'
                      : 'bg-slate-950/60 border-slate-700/80 text-slate-400 hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* 联机协商悔棋专属配置卡 */}
          <div
            className={`rounded-2xl border p-3.5 transition-all space-y-2.5 ${
              allowUndo
                ? 'border-emerald-400/50 bg-emerald-950/25 shadow-sm shadow-emerald-950/40'
                : 'border-slate-700/80 bg-slate-950/55 hover:border-slate-600'
            }`}
          >
            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={allowUndo}
                  onChange={(e) => setAllowUndo(e.target.checked)}
                  className="mt-1 accent-emerald-400"
                />
                <div>
                  <div className="text-xs font-extrabold text-white flex items-center gap-1.5 flex-wrap">
                    <Undo2
                      className={`w-3.5 h-3.5 ${allowUndo ? 'text-emerald-300' : 'text-slate-400'}`}
                    />
                    <span>开启联机协商悔棋</span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        allowUndo
                          ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                          : 'bg-slate-800 border-slate-700 text-slate-400'
                      }`}
                    >
                      {allowUndo ? '已开启 · 每人每局 1 次' : '默认关闭'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                    适合熟人好友局防止手滑误操作；关闭时局内将隐藏悔棋按钮。
                  </p>
                </div>
              </div>
            </label>

            <div className="rounded-xl bg-slate-950/70 border border-slate-800/90 px-3 py-2.5 text-[11px] text-slate-300 space-y-1.5 leading-relaxed">
              <div className="font-bold text-slate-200">悔棋规则与影响范围：</div>
              <ul className="space-y-1 text-slate-400 list-disc pl-4">
                <li>
                  <span className="text-slate-200 font-semibold">可回退范围：</span>
                  撤回你刚执行的最新 1 步操作（含选骰、抽牌、召唤、晶化、中断选择或刚结束回合）；若期间人机已自动行动会一并回退；一旦其他真人玩家行动后即不可撤回。
                </li>
                <li>
                  <span className="text-slate-200 font-semibold">协商与棋钟：</span>
                  发起后自动暂停全员棋钟，需其他在线真人玩家全员同意（30 秒超时自动取消；纯人机房立即生效）。成功后撤销该步加秒并还原对手期间耗时，但不退还发起者自己的思考耗时。
                </li>
                <li>
                  <span className="text-slate-200 font-semibold">次数限制：</span>
                  每人每局仅限成功悔棋 <span className="text-emerald-300 font-bold">1 次</span>
                  （仅全员同意并回退后消耗；被拒绝、主动撤回或超时均不消耗）。
                </li>
              </ul>
            </div>
          </div>

          {/* 细节开关 */}
          <div className="grid grid-cols-3 gap-2">
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-slate-200 cursor-pointer hover:border-slate-700">
              <input
                type="checkbox"
                checked={manualDiceRoll}
                onChange={(e) => setManualDiceRoll(e.target.checked)}
                className="accent-amber-400"
              />
              <span className="inline-flex items-center gap-1">
                <Dices className="w-3.5 h-3.5 text-amber-300" />
                手摇掷骰
              </span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-slate-200 cursor-pointer hover:border-slate-700">
              <input
                type="checkbox"
                checked={useBgaBalanceErrata}
                onChange={(e) => setUseBgaBalanceErrata(e.target.checked)}
                className="accent-amber-400"
              />
              <span>BGA 勘误</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-slate-200 cursor-pointer hover:border-slate-700">
              <input
                type="checkbox"
                checked={finiteEnergyPool}
                onChange={(e) => setFiniteEnergyPool(e.target.checked)}
                className="accent-amber-400"
              />
              <span>有限能量池</span>
            </label>
          </div>

          {/* 可选密码 */}
          <div>
            <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5 mb-1.5">
              <Lock className="w-3.5 h-3.5 text-slate-400" />
              房间密码（可选）
            </label>
            <input
              type="password"
              maxLength={32}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="留空为公开牌桌，大厅内所有玩家均可一键入座"
              className="w-full rounded-xl bg-slate-950/80 border border-slate-700 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-950/70 border-t border-slate-800 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 text-slate-300 hover:text-white border border-slate-700 cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-extrabold bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 text-slate-950 hover:brightness-110 shadow-lg shadow-amber-500/20 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            开设牌桌并入座
          </button>
        </div>
      </div>
    </div>
  );
}
