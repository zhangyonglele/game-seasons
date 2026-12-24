import { WifiOff } from 'lucide-react';

export interface LatencyQualityMeta {
  level: 'offline' | 'measuring' | 'excellent' | 'good' | 'fair' | 'poor';
  label: string;
  connectionLabel: string;
  textClass: string;
  barActiveClass: string;
  bars: number;
}

export function getLatencyQuality(
  latencyMs: number | null | undefined,
  online = true,
): LatencyQualityMeta {
  if (!online) {
    return {
      level: 'offline',
      label: '离线',
      connectionLabel: '暂时离线',
      textClass: 'text-rose-400/90',
      barActiveClass: 'bg-rose-500/80',
      bars: 0,
    };
  }
  if (latencyMs === null || latencyMs === undefined || !Number.isFinite(latencyMs)) {
    return {
      level: 'measuring',
      label: '测速中',
      connectionLabel: '正在测速…',
      textClass: 'text-slate-400',
      barActiveClass: 'bg-slate-500',
      bars: 0,
    };
  }
  if (latencyMs < 80) {
    return {
      level: 'excellent',
      label: '极佳',
      connectionLabel: '连接极佳',
      textClass: 'text-emerald-400',
      barActiveClass: 'bg-emerald-400',
      bars: 4,
    };
  }
  if (latencyMs < 160) {
    return {
      level: 'good',
      label: '良好',
      connectionLabel: '连接良好',
      textClass: 'text-amber-300',
      barActiveClass: 'bg-amber-300',
      bars: 3,
    };
  }
  if (latencyMs < 300) {
    return {
      level: 'fair',
      label: '较慢',
      connectionLabel: '网络较慢',
      textClass: 'text-orange-400',
      barActiveClass: 'bg-orange-400',
      bars: 2,
    };
  }
  return {
    level: 'poor',
    label: '偏高',
    connectionLabel: '延迟偏高',
    textClass: 'text-rose-400',
    barActiveClass: 'bg-rose-400',
    bars: 1,
  };
}

interface PlayerLatencyBadgeProps {
  latencyMs: number | null | undefined;
  online?: boolean;
  className?: string;
}

const BAR_HEIGHTS = ['h-[3px]', 'h-[5px]', 'h-[7px]', 'h-[9px]'] as const;

/**
 * 联机玩家网络延迟指示器（展示在玩家名称下方）：
 * 四格信号柱 + 毫秒数，按延迟分级着色（<80ms 绿 / <160ms 黄 / <300ms 橙 / >=300ms 红）。
 */
export function PlayerLatencyBadge({
  latencyMs,
  online = true,
  className = '',
}: PlayerLatencyBadgeProps) {
  const meta = getLatencyQuality(latencyMs, online);
  const roundedMs =
    latencyMs !== null && latencyMs !== undefined && Number.isFinite(latencyMs)
      ? Math.max(0, Math.round(latencyMs))
      : null;

  const tooltip = !online
    ? '玩家已掉线（等待重连）'
    : roundedMs !== null
      ? `网络延迟：${roundedMs} ms（${meta.label}）`
      : '正在检测网络延迟…';

  return (
    <div
      title={tooltip}
      className={`inline-flex items-center gap-1 text-[10px] leading-tight font-mono font-semibold select-none ${meta.textClass} ${className}`}
    >
      {!online ? (
        <>
          <WifiOff className="w-2.5 h-2.5 shrink-0" />
          <span>已掉线</span>
        </>
      ) : (
        <>
          <span
            aria-hidden="true"
            className={`inline-flex items-end gap-[1.5px] h-[9px] shrink-0 ${
              meta.level === 'measuring' ? 'attention-pulse-once' : ''
            }`}
          >
            {BAR_HEIGHTS.map((heightClass, idx) => (
              <span
                key={idx}
                className={`w-[2px] rounded-[1px] ${heightClass} ${
                  idx < meta.bars ? meta.barActiveClass : 'bg-slate-600/60'
                }`}
              />
            ))}
          </span>
          <span>{roundedMs !== null ? `${roundedMs} ms` : '-- ms'}</span>
        </>
      )}
    </div>
  );
}
