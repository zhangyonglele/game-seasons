/**
 * 全站唯一共享 Web AudioContext 管理器（自动空闲挂起 + 后台即时休眠）。
 *
 * 避免多个音效模块各自创建独立 AudioContext 并在静默期持续以 ~375Hz 唤醒 CoreAudio 实时线程，
 * 消除无声发呆期间的后台 CPU 功耗与发热，同时保持连续交互零延迟听感。
 */

export const DEFAULT_AUDIO_IDLE_SUSPEND_MS = 3000;

let sharedAudioCtx: AudioContext | null = null;
let idleSuspendTimer: ReturnType<typeof setTimeout> | null = null;
let suspendDeadlineMs = 0;
let visibilityBound = false;

function clearIdleTimer(): void {
  if (idleSuspendTimer !== null) {
    clearTimeout(idleSuspendTimer);
    idleSuspendTimer = null;
  }
}

function suspendNow(): void {
  clearIdleTimer();
  suspendDeadlineMs = 0;
  if (sharedAudioCtx && sharedAudioCtx.state === 'running') {
    void sharedAudioCtx.suspend().catch(() => {
      // 忽略浏览器状态竞争异常
    });
  }
}

function handleVisibilityChange(): void {
  if (typeof document !== 'undefined' && document.hidden) {
    suspendNow();
  }
}

function scheduleIdleSuspend(holdMs: number): void {
  const now = Date.now();
  const nextDeadline = now + Math.max(500, holdMs);
  if (nextDeadline < suspendDeadlineMs && idleSuspendTimer !== null) {
    return;
  }
  suspendDeadlineMs = nextDeadline;
  clearIdleTimer();
  idleSuspendTimer = setTimeout(() => {
    idleSuspendTimer = null;
    suspendDeadlineMs = 0;
    if (sharedAudioCtx && sharedAudioCtx.state === 'running') {
      void sharedAudioCtx.suspend().catch(() => {
        // 忽略浏览器状态竞争异常
      });
    }
  }, Math.max(500, nextDeadline - now));
}

/**
 * 获取全局唯一共享 AudioContext，并在指定静默窗口结束后自动 suspend() 释放音频硬件线程。
 * @param holdMs 本次音效预计持续时间 + 静默宽限毫秒数（默认 3000ms）
 */
export function getSharedAudioContext(
  holdMs: number = DEFAULT_AUDIO_IDLE_SUSPEND_MS,
): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new Ctx();
    }
    if (!visibilityBound && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
      visibilityBound = true;
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {
        // 自动播放策略受限时静默降级
      });
    }
    scheduleIdleSuspend(holdMs);
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/** 仅供测试重置内部单例与定时器状态 */
export function __resetSharedAudioContextForTest(): void {
  clearIdleTimer();
  suspendDeadlineMs = 0;
  if (visibilityBound && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    visibilityBound = false;
  }
  sharedAudioCtx = null;
}
