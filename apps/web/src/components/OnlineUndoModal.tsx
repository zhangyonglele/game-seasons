import type { PendingUndoRequest, RoomSeat, UndoPreviewAction } from '@seasons/protocol';
import {
  Check,
  Clock,
  History,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';

interface OnlineUndoConfirmModalProps {
  previewAction: UndoPreviewAction | null;
  remainingUndos: number;
  maxUndos: number;
  otherHumanNames: string[];
  onCancel: () => void;
  onConfirm: () => void;
}

export function OnlineUndoConfirmModal({
  previewAction,
  remainingUndos,
  maxUndos,
  otherHumanNames,
  onCancel,
  onConfirm,
}: OnlineUndoConfirmModalProps) {
  const isSoloVsBot = otherHumanNames.length === 0;
  const actionSummary = previewAction?.actionSummary ?? '上一步操作';
  const includesBotActions = Boolean(previewAction?.includesBotActions);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="online-undo-confirm-title"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-emerald-400/45 bg-slate-900/95 shadow-2xl shadow-black/70 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-950/55 via-slate-900 to-slate-900 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
              <Undo2 className="w-5 h-5" />
            </div>
            <div>
              <h3 id="online-undo-confirm-title" className="text-sm font-extrabold text-white">
                确认发起联机悔棋
              </h3>
              <p className="text-[11px] text-slate-400">
                剩余可用次数：
                <span className="font-mono font-bold text-emerald-300 ml-1">
                  {remainingUndos}/{maxUndos}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="关闭悔棋确认弹窗"
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* 即将撤回的目标操作 */}
          <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5 space-y-2">
            <div className="text-[11px] font-bold text-slate-400">即将撤回你的最新 1 步操作</div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-xs font-extrabold text-emerald-200">
                <RotateCcw className="w-3.5 h-3.5" />
                {actionSummary}
              </span>
              {includesBotActions && (
                <span className="inline-flex items-center px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-[11px] font-bold text-amber-200">
                  含后续人机行动一并回退
                </span>
              )}
            </div>
          </div>

          {/* 影响范围明细 */}
          <div className="rounded-xl bg-slate-950/60 border border-slate-800/90 p-3.5 space-y-2.5">
            <div className="text-xs font-extrabold text-slate-200">本次悔棋的影响范围</div>
            <div className="space-y-2 text-[11px] text-slate-300 leading-relaxed">
              <div className="flex items-start gap-2">
                <History className="w-3.5 h-3.5 text-emerald-300 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-white">牌局状态回退：</span>
                  牌面、手牌、能量、骰子、回合归属与该步触发的抽牌/中断
                  {includesBotActions ? '以及随后人机执行的全部行动' : ''}
                  将完整回退至该操作之前，对局日志同步回退。
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-white">棋钟变化：</span>
                  {isSoloVsBot
                    ? '若该步曾触发回合/中断加秒将被撤销，且不会退还你行动后的额外思考耗时。'
                    : '等待对手确认期间全员棋钟自动暂停；若同意，将撤销你的该步加秒并退还对手期间耗时（不退还你自己的思考耗时）。'}
                </div>
              </div>
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-sky-300 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-white">次数与表决：</span>
                  {isSoloVsBot ? (
                    <>
                      当前房间无其他真人玩家，确认后将
                      <span className="text-amber-300 font-bold">
                        立即回退并消耗你本局唯一的 1 次悔棋机会
                      </span>
                      （{remainingUndos}→{Math.max(0, remainingUndos - 1)}）。
                    </>
                  ) : (
                    <>
                      将向{' '}
                      <span className="text-amber-200 font-bold">
                        {otherHumanNames.join('、')}
                      </span>{' '}
                      发起确认（30 秒超时）。
                      <span className="text-emerald-300 font-bold">
                        仅全员同意并执行成功后消耗 1 次机会
                      </span>
                      （{remainingUndos}→{Math.max(0, remainingUndos - 1)}）；被拒绝、主动撤回或超时均不消耗。
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer transition-colors"
            >
              暂不悔棋
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold bg-gradient-to-r from-emerald-500 to-teal-400 text-slate-950 hover:brightness-110 shadow-lg shadow-emerald-500/20 cursor-pointer transition-all"
            >
              <Undo2 className="w-4 h-4" />
              {isSoloVsBot ? '确认立即悔棋' : '确认发起请求'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface OnlineUndoModalProps {
  pending: PendingUndoRequest;
  myPlayerId: string | null;
  seats: RoomSeat[];
  onRespond: (requestId: string, decision: 'APPROVE' | 'REJECT' | 'CANCEL') => void;
}

function computeLocalDeadline(pending: PendingUndoRequest): number {
  const serverNow = pending.serverNow ?? pending.createdAt;
  const remainingFromServer = Math.max(0, pending.expiresAt - serverNow);
  return Date.now() + remainingFromServer;
}

export function OnlineUndoModal({
  pending,
  myPlayerId,
  seats,
  onRespond,
}: OnlineUndoModalProps) {
  const [localDeadlineMs, setLocalDeadlineMs] = useState(() => computeLocalDeadline(pending));
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [submittedRequestId, setSubmittedRequestId] = useState<string | null>(null);

  useEffect(() => {
    setLocalDeadlineMs(computeLocalDeadline(pending));
    setNowMs(Date.now());
  }, [pending.requestId, pending.serverNow, pending.expiresAt, pending.createdAt]);

  useEffect(() => {
    setSubmittedRequestId(null);
  }, [pending.requestId]);

  useEffect(() => {
    const handle = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(handle);
  }, [pending.requestId]);

  const totalMs = Math.max(1000, pending.expiresAt - pending.createdAt);
  const remainingMs = Math.max(0, localDeadlineMs - nowMs);
  const remainingSec = Math.ceil(remainingMs / 1000);
  const progressPct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));

  const isRequester = Boolean(myPlayerId && pending.requesterId === myPlayerId);
  const isApprover = Boolean(myPlayerId && pending.approverIds.includes(myPlayerId));
  const myVote = myPlayerId ? pending.votes[myPlayerId] : undefined;
  const needsMyDecision = isApprover && myVote === 'PENDING';
  const isSubmitting = submittedRequestId === pending.requestId;

  const submitDecision = (decision: 'APPROVE' | 'REJECT' | 'CANCEL') => {
    if (isSubmitting) return;
    setSubmittedRequestId(pending.requestId);
    onRespond(pending.requestId, decision);
  };

  const getSeatName = (playerId: string) =>
    seats.find((s) => s.playerId === playerId)?.nickname ?? '在线玩家';

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="online-undo-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-emerald-400/40 bg-slate-900/95 shadow-2xl shadow-black/70 overflow-hidden">
        {/* 顶部倒计时进度条 */}
        <div className="h-1 w-full bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-emerald-400 via-amber-300 to-rose-400 transition-[width] duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-950/50 via-slate-900 to-slate-900 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
              <Undo2 className="w-5 h-5" />
            </div>
            <div>
              <h3 id="online-undo-modal-title" className="text-sm font-extrabold text-white">
                协商悔棋请求
              </h3>
              <p className="text-[11px] text-slate-400">
                等待确认期间对局棋钟已自动暂停
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono font-bold bg-slate-950 border border-slate-700 text-amber-300 shrink-0">
            <Clock className="w-3.5 h-3.5" />
            {remainingSec}s
          </span>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-3.5 space-y-2">
            <div className="text-sm text-slate-100 leading-relaxed">
              <span className="font-extrabold text-amber-300">{pending.requesterName}</span>{' '}
              请求悔棋，申请回退其刚执行的操作：
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-xs font-bold text-emerald-200">
                <RotateCcw className="w-3.5 h-3.5" />
                {pending.actionSummary}
              </div>
              {pending.includesBotActions && (
                <span className="inline-flex items-center px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-[11px] font-semibold text-amber-200">
                  含后续人机行动一并回退
                </span>
              )}
            </div>
          </div>

          {/* 明确列出同意/拒绝的影响范围 */}
          <div className="rounded-xl bg-slate-950/55 border border-slate-800/90 p-3 space-y-1.5 text-[11px] text-slate-300 leading-relaxed">
            <div className="font-bold text-slate-200">同意后的影响范围：</div>
            <div className="flex items-start gap-2">
              <History className="w-3.5 h-3.5 text-emerald-300 shrink-0 mt-0.5" />
              <span>
                <strong className="text-white">牌局回退：</strong>
                回退至「{pending.actionSummary}」之前
                {pending.includesBotActions ? '（期间人机行动同步回退）' : ''}，回合归属与牌面状态一并还原。
              </span>
            </div>
            <div className="flex items-start gap-2">
              <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
              <span>
                <strong className="text-white">棋钟还原：</strong>
                你在此期间消耗的思考时间将全额退还，对方该步获得的加秒会被撤销。
              </span>
            </div>
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-sky-300 shrink-0 mt-0.5" />
              <span>
                <strong className="text-white">次数与规则：</strong>
                同意后消耗 {pending.requesterName} 本局唯一 1 次悔棋机会（1→0）；拒绝则对局照常继续且对方不可对同一步重复发起。
              </span>
            </div>
          </div>

          {/* 确认进度列表 */}
          <div className="space-y-2">
            <div className="text-[11px] font-bold text-slate-400">
              确认进度（需其他在线真人玩家全员同意）
            </div>
            <div className="space-y-1.5">
              {pending.approverIds.map((approverId) => {
                const vote = pending.votes[approverId] ?? 'PENDING';
                const isMe = approverId === myPlayerId;
                return (
                  <div
                    key={approverId}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950/60 border border-slate-800 text-xs"
                  >
                    <span className="font-semibold text-slate-200">
                      {getSeatName(approverId)}
                      {isMe && <span className="ml-1.5 text-[10px] text-sky-300">(我)</span>}
                    </span>
                    {vote === 'APPROVED' ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-300">
                        <Check className="w-3.5 h-3.5" />
                        已同意
                      </span>
                    ) : vote === 'REJECTED' ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-300">
                        <X className="w-3.5 h-3.5" />
                        已拒绝
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                        <Clock className="w-3 h-3" />
                        待确认…
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 底部操作区 */}
          {needsMyDecision ? (
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => submitDecision('REJECT')}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold bg-rose-950/70 hover:bg-rose-900/80 text-rose-200 border border-rose-500/40 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                <X className="w-4 h-4" />
                拒绝悔棋
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => submitDecision('APPROVE')}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold bg-gradient-to-r from-emerald-500 to-teal-400 text-slate-950 hover:brightness-110 shadow-lg shadow-emerald-500/20 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed transition-all"
              >
                <Check className="w-4 h-4" />
                同意悔棋
              </button>
            </div>
          ) : isRequester ? (
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs text-slate-400">正在等待对手确认…</span>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => submitDecision('CANCEL')}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
              >
                撤回请求
              </button>
            </div>
          ) : isApprover ? (
            <div className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-emerald-950/35 border border-emerald-500/30 text-xs font-semibold text-emerald-200">
              <Check className="w-4 h-4" />
              你已同意，正在等待其余玩家确认…
            </div>
          ) : (
            <div className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-slate-400">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-300" />
              观战中：正在等待参战玩家完成悔棋确认…
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
