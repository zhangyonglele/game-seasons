import type { RecoverableRoomSummary } from '@seasons/protocol';
import {
  DoorOpen,
  Eye,
  Lock,
  LogIn,
  RotateCcw,
  Swords,
  Users,
  X,
} from 'lucide-react';

interface RejoinRoomModalProps {
  room: RecoverableRoomSummary | null;
  onAccept: () => void;
  onDismiss: (leaveServerRoom?: boolean) => void;
}

function getRoomStatusMeta(status: RecoverableRoomSummary['status']): {
  label: string;
  className: string;
} {
  if (status === 'PAUSED') {
    return {
      label: '对局暂停 · 等待重连',
      className: 'bg-amber-500/15 text-amber-200 border-amber-400/40',
    };
  }
  if (status === 'IN_GAME' || status === 'STARTING') {
    return {
      label: '对局激战中',
      className: 'bg-rose-500/15 text-rose-200 border-rose-400/40',
    };
  }
  if (status === 'FINISHED') {
    return {
      label: '对局已结算',
      className: 'bg-slate-800 text-slate-300 border-slate-700',
    };
  }
  return {
    label: '招募等待中',
    className: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/40',
  };
}

export function RejoinRoomModal({ room, onAccept, onDismiss }: RejoinRoomModalProps) {
  if (!room) return null;

  const isSpectator = room.role === 'SPECTATOR';
  const isInMatch =
    room.status === 'IN_GAME' || room.status === 'PAUSED' || room.status === 'STARTING';
  const isSoloBotMatch = !isSpectator && isInMatch && room.otherHumanCount === 0;
  const statusMeta = getRoomStatusMeta(room.status);

  const title = isSpectator
    ? '检测到之前观战中的牌桌'
    : isInMatch
      ? '检测到未结束的联机对局'
      : '检测到原联机牌桌';

  const subtitle = isSpectator
    ? '是否继续回到该房间观战？你也可以先留在大厅或直接退出观战。'
    : isInMatch
      ? '系统已为你保留原席位与对局进度，请选择是否立即回到原对局。'
      : '你之前仍在以下牌桌中，请选择回到牌桌或留在大厅。';

  const primaryLabel = isSpectator
    ? '继续观战'
    : isInMatch
      ? '回到原对局'
      : '回到原牌桌';

  const leaveLabel = isSpectator
    ? '退出观战'
    : !isInMatch
      ? '退出原牌桌'
      : isSoloBotMatch
        ? '关闭该人机牌桌'
        : '暂不提醒（保留席位）';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-700/80 bg-slate-900 shadow-2xl overflow-hidden">
        {/* 顶部标题栏 */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-amber-400/20 to-sky-500/20 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
              {isSpectator ? (
                <Eye className="w-4 h-4" />
              ) : isInMatch ? (
                <Swords className="w-4 h-4" />
              ) : (
                <RotateCcw className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-white truncate">{title}</h2>
              <p className="text-[11px] text-slate-400 leading-snug mt-0.5">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onDismiss(false)}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="关闭弹窗，暂留大厅"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 房间摘要卡片 + 操作选框 */}
        <div className="p-5 space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-950/75 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-white truncate">{room.roomName}</div>
                <div className="mt-1 flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-lg bg-slate-800 text-amber-300 border border-slate-700">
                    #{room.roomCode}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusMeta.className}`}
                  >
                    {statusMeta.label}
                  </span>
                </div>
              </div>

              <span
                className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  isSpectator
                    ? 'bg-sky-500/15 text-sky-200 border-sky-400/35'
                    : 'bg-amber-500/15 text-amber-200 border-amber-400/35'
                }`}
              >
                {isSpectator ? '观战者' : '对局席位'}
              </span>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-slate-400 pt-1 border-t border-slate-800/80">
              <span className="inline-flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-slate-500" />
                席位 {room.seatedCount} / {room.playerCount}
              </span>
              {room.hasPassword && (
                <span className="inline-flex items-center gap-1 text-amber-300/90">
                  <Lock className="w-3 h-3" />
                  加密房间（原成员免密）
                </span>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onAccept}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 hover:brightness-110 text-slate-950 shadow-lg shadow-amber-500/20 cursor-pointer"
            >
              {isSpectator ? (
                <Eye className="w-4 h-4" />
              ) : (
                <LogIn className="w-4 h-4" />
              )}
              {primaryLabel}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onDismiss(false)}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
              >
                暂留大厅
              </button>
              <button
                type="button"
                onClick={() => onDismiss(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-950/90 hover:bg-rose-950/60 text-slate-300 hover:text-rose-200 border border-slate-800 hover:border-rose-500/40 cursor-pointer"
              >
                <DoorOpen className="w-3.5 h-3.5" />
                {leaveLabel}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
