import type { PlayerCount } from '@seasons/game-data';
import { createDefaultGameConfig, type GameConfig, type GameDifficulty } from '@seasons/protocol';
import { Clock, Crown, Dices, Lock, Plus, Sparkles, Users, X } from 'lucide-react';
import { useState } from 'react';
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
  const [password, setPassword] = useState('');

  if (!open) return null;

  const handleSubmit = () => {
    const preset = CLOCK_PRESETS[clockPresetIdx]!;
    onCreate({
      roomName: roomName.trim() || `${defaultNickname || '大法师'}的牌桌`,
      config: createDefaultGameConfig({
        playerCount,
        difficulty,
        useBgaBalanceErrata,
        finiteEnergyPool,
        manualDiceRoll,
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
