import type { ActionContext } from './context';

export interface PendingContinuationEntry {
  id: string;
  payload: Record<string, unknown>;
}

export type EngineContinuationHandler = (
  ctx: ActionContext,
  payload: Record<string, unknown>,
) => void;

const continuationHandlers = new Map<string, EngineContinuationHandler>();

/**
 * 注册可序列化的引擎续体处理器（在 interruptStack 清空后自动依次执行）。
 */
export function registerEngineContinuation(
  id: string,
  handler: EngineContinuationHandler,
): void {
  continuationHandlers.set(id, handler);
}

/**
 * 将续体压入队列头部（支持嵌套多步结算，如 #74 远古药剂、#86 拉格菲尔德之仆、#90 狡诈夜影）。
 */
export function prependContinuations(
  ctx: ActionContext,
  entries: readonly PendingContinuationEntry[],
): void {
  if (entries.length === 0) return;
  ctx.state.pendingContinuations.unshift(...entries);
}

/**
 * 当中断栈清空时，持续排空 pendingContinuations 队列。
 */
export function drainPendingContinuations(ctx: ActionContext): void {
  while (
    ctx.state.interruptStack.length === 0 &&
    ctx.state.pendingContinuations.length > 0
  ) {
    const next = ctx.state.pendingContinuations.shift()!;
    const handler = continuationHandlers.get(next.id);
    if (handler) {
      handler(ctx, next.payload);
    }
  }
}
