import type { GameDifficulty, LobbyPlayerStatus, RoomStatus } from '@seasons/protocol';
import { Bot } from 'lucide-react';

export const CLOCK_PRESETS = [
  { label: '休闲 15+30s', shortLabel: '15m+30s', initial: 900, inc: 30 },
  { label: '标准 10+15s', shortLabel: '10m+15s', initial: 600, inc: 15 },
  { label: '快棋 5+10s', shortLabel: '5m+10s', initial: 300, inc: 10 },
] as const;

export const DIFFICULTY_META: Record<
  GameDifficulty,
  {
    label: string;
    shortLabel: string;
    cardsLabel: string;
    desc: string;
    badgeClass: string;
  }
> = {
  ARCHMAGE: {
    label: '大法师全卡',
    shortLabel: '大法师',
    cardsLabel: '01–50 全卡',
    desc: '全 50 张力量卡 + 序章 9 选 9 轮抽与藏书分年',
    badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-400/35',
  },
  MAGICIAN: {
    label: '魔法师轮抽',
    shortLabel: '魔法师',
    cardsLabel: '01–30 基础卡',
    desc: '01–30 卡池 + 序章 9 选 9 轮抽与藏书分年',
    badgeClass: 'bg-violet-500/15 text-violet-200 border-violet-400/35',
  },
  APPRENTICE: {
    label: '学徒预设',
    shortLabel: '学徒',
    cardsLabel: '跳过轮抽',
    desc: '固定预设牌组，开局直接掷骰进入三年锦标赛',
    badgeClass: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35',
  },
};

export interface SeatTheme {
  seasonName: string;
  seatLabel: string;
  ringClass: string;
  bgClass: string;
  accentTextClass: string;
  avatarGrad: string;
  dotClass: string;
}

export const SEAT_THEMES: readonly SeatTheme[] = [
  {
    seasonName: '冬',
    seatLabel: '1号位 · 冬',
    ringClass: 'border-sky-400/45',
    bgClass: 'from-sky-950/50 via-slate-900/90 to-slate-900/95',
    accentTextClass: 'text-sky-300',
    avatarGrad: 'from-sky-400 to-indigo-500',
    dotClass: 'bg-sky-400',
  },
  {
    seasonName: '春',
    seatLabel: '2号位 · 春',
    ringClass: 'border-emerald-400/45',
    bgClass: 'from-emerald-950/50 via-slate-900/90 to-slate-900/95',
    accentTextClass: 'text-emerald-300',
    avatarGrad: 'from-emerald-400 to-teal-500',
    dotClass: 'bg-emerald-400',
  },
  {
    seasonName: '夏',
    seatLabel: '3号位 · 夏',
    ringClass: 'border-amber-400/45',
    bgClass: 'from-amber-950/50 via-slate-900/90 to-slate-900/95',
    accentTextClass: 'text-amber-300',
    avatarGrad: 'from-amber-400 to-orange-500',
    dotClass: 'bg-amber-400',
  },
  {
    seasonName: '秋',
    seatLabel: '4号位 · 秋',
    ringClass: 'border-rose-400/45',
    bgClass: 'from-rose-950/50 via-slate-900/90 to-slate-900/95',
    accentTextClass: 'text-rose-300',
    avatarGrad: 'from-rose-400 to-pink-500',
    dotClass: 'bg-rose-400',
  },
];

const AVATAR_GRADIENTS = [
  'from-sky-400 to-indigo-500',
  'from-emerald-400 to-teal-500',
  'from-amber-400 to-orange-500',
  'from-rose-400 to-pink-500',
  'from-violet-400 to-purple-500',
  'from-cyan-400 to-blue-500',
];

function hashString(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function getAvatarGradient(seed: string, seatIndex?: number): string {
  if (seatIndex !== undefined && seatIndex >= 0 && seatIndex < SEAT_THEMES.length) {
    return SEAT_THEMES[seatIndex]!.avatarGrad;
  }
  return AVATAR_GRADIENTS[hashString(seed) % AVATAR_GRADIENTS.length]!;
}

export function MageAvatar({
  name,
  seed,
  isBot = false,
  online,
  seatIndex,
  size = 'md',
}: {
  name: string;
  seed: string;
  isBot?: boolean;
  online?: boolean;
  seatIndex?: number;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  const sizeClass =
    size === 'xs'
      ? 'w-6 h-6 text-[10px]'
      : size === 'sm'
        ? 'w-8 h-8 text-xs'
        : size === 'lg'
          ? 'w-12 h-12 text-base'
          : 'w-9 h-9 text-sm';

  const dotSize = size === 'xs' ? 'w-2 h-2' : size === 'lg' ? 'w-3.5 h-3.5' : 'w-2.5 h-2.5';
  const grad = isBot ? 'from-cyan-500 to-sky-600' : getAvatarGradient(seed, seatIndex);
  const initial = (name.trim()[0] ?? '法').toUpperCase();

  return (
    <div className="relative shrink-0">
      <div
        className={`${sizeClass} rounded-full bg-gradient-to-br ${grad} flex items-center justify-center font-extrabold text-slate-950 shadow-inner ring-2 ring-white/15 select-none`}
      >
        {isBot ? <Bot className={size === 'xs' ? 'w-3 h-3' : size === 'lg' ? 'w-6 h-6' : 'w-4 h-4'} /> : initial}
      </div>
      {online !== undefined && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 ${dotSize} rounded-full border-2 border-slate-900 ${
            online
              ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]'
              : 'bg-slate-500'
          }`}
        />
      )}
    </div>
  );
}

export function getRoomStatusMeta(
  status: RoomStatus,
  seatCount: number,
  maxSeats: number,
): { label: string; className: string; dotClass: string } {
  if (status === 'WAITING') {
    const missing = Math.max(0, maxSeats - seatCount);
    if (missing > 0) {
      return {
        label: `招募中 · 缺 ${missing} 人`,
        className: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40',
        dotClass: 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.75)]',
      };
    }
    return {
      label: '已满员 · 待开局',
      className: 'bg-amber-500/15 text-amber-200 border-amber-400/40',
      dotClass: 'bg-amber-400',
    };
  }
  if (status === 'IN_GAME' || status === 'STARTING') {
    return {
      label: '激战中',
      className: 'bg-sky-500/15 text-sky-300 border-sky-400/40',
      dotClass: 'bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.75)]',
    };
  }
  if (status === 'PAUSED') {
    return {
      label: '暂停等待重连',
      className: 'bg-amber-500/15 text-amber-300 border-amber-400/40',
      dotClass: 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.75)]',
    };
  }
  if (status === 'FINISHED') {
    return {
      label: '已完结',
      className: 'bg-slate-700/60 text-slate-300 border-slate-600',
      dotClass: 'bg-slate-400',
    };
  }
  return {
    label: status,
    className: 'bg-slate-800 text-slate-400 border-slate-700',
    dotClass: 'bg-slate-500',
  };
}

export function getPlayerStatusMeta(status: LobbyPlayerStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'IN_LOBBY':
      return {
        label: '大厅闲逛',
        className: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
      };
    case 'IN_ROOM':
      return {
        label: '备战中',
        className: 'bg-amber-500/15 text-amber-200 border-amber-400/35',
      };
    case 'IN_GAME':
      return {
        label: '对局中',
        className: 'bg-sky-500/15 text-sky-300 border-sky-400/35',
      };
    case 'SPECTATING':
      return {
        label: '观战中',
        className: 'bg-violet-500/15 text-violet-200 border-violet-400/35',
      };
  }
}

export function formatClockLabel(initialSec: number, incrementSec: number): string {
  const mins = Math.floor(initialSec / 60);
  return `${mins}m+${incrementSec}s`;
}

export function formatChatTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 15) return '刚刚活跃';
  if (diffSec < 60) return `${diffSec}秒前`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}小时前`;
}

const MAGE_TITLES = ['冬之学徒', '春之贤者', '夏之术士', '秋之旅人', '星象学徒', '秘法行者'];

export function generateDefaultMageNickname(): string {
  const title = MAGE_TITLES[Math.floor(Math.random() * MAGE_TITLES.length)]!;
  const num = Math.floor(10 + Math.random() * 89);
  return `${title}${num}`;
}
