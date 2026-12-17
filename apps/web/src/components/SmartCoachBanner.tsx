import type { GameState } from '@seasons/engine';
import { BookOpen, ChevronDown, ChevronUp, Compass, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useGameStore } from '../store/gameStore';
import { getLiveCoachAdvice, type CoachAdvice } from '../tutorial/smartCoach';

interface Props {
  state: GameState;
  viewerId: string;
}

const TONE_STYLE: Record<CoachAdvice['tone'], { border: string; badge: string; icon: string }> = {
  amber: {
    border: 'border-amber-400/40 bg-slate-900/85',
    badge: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
    icon: 'text-amber-300',
  },
  emerald: {
    border: 'border-emerald-400/45 bg-slate-900/85',
    badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    icon: 'text-emerald-300',
  },
  sky: {
    border: 'border-sky-400/40 bg-slate-900/85',
    badge: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
    icon: 'text-sky-300',
  },
  violet: {
    border: 'border-violet-400/45 bg-slate-900/85',
    badge: 'bg-violet-500/20 text-violet-200 border-violet-400/40',
    icon: 'text-violet-300',
  },
  rose: {
    border: 'border-rose-400/45 bg-slate-900/85',
    badge: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
    icon: 'text-rose-300',
  },
};

export function SmartCoachBanner({ state, viewerId }: Props) {
  const coachEnabled = useGameStore((s) => s.coachEnabled);
  const tutorialActive = useGameStore((s) => s.tutorialActive);
  const botPlayerIds = useGameStore((s) => s.botPlayerIds);
  const toggleCoach = useGameStore((s) => s.toggleCoach);
  const setShowRulebook = useGameStore((s) => s.setShowRulebook);
  const setCoachHighlightTarget = useGameStore((s) => s.setCoachHighlightTarget);

  const [expanded, setExpanded] = useState(true);

  const advice = useMemo(
    () => getLiveCoachAdvice(state, viewerId, botPlayerIds),
    [state, viewerId, botPlayerIds],
  );

  // 教学引导浮卡激活时不重复显示，终局时隐藏
  if (!coachEnabled || tutorialActive || state.phase === 'GAME_OVER') {
    return null;
  }

  const tone = TONE_STYLE[advice.tone];

  return (
    <div
      className={`mb-3 rounded-2xl border bg-slate-900/94 shadow-lg transition-[border-color,background-color] ${tone.border}`}
    >
      <div className="px-3.5 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Compass className={`w-4 h-4 shrink-0 ${tone.icon}`} />
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${tone.badge}`}
          >
            新手助手 · {advice.phaseTag}
          </span>
          <span className="text-xs font-bold text-white truncate">{advice.headline}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowRulebook(true)}
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-slate-800/90 border border-slate-700 text-slate-300 hover:text-white hover:border-amber-400/50 cursor-pointer"
          >
            <BookOpen className="w-3 h-3 text-amber-300" />
            速查规则
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? '折叠建议详情' : '展开建议详情'}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={toggleCoach}
            title="暂时关闭新手助手（可随时从顶部重新开启）"
            className="p-1 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {expanded && (
        <div className="px-3.5 pb-2.5 pt-0.5 space-y-2 border-t border-slate-800/80">
          <p className="text-[11px] text-slate-300 leading-relaxed">{advice.detail}</p>
          {advice.suggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {advice.suggestions.map((sug, idx) => (
                <div
                  key={idx}
                  onMouseEnter={() =>
                    sug.highlightTarget ? setCoachHighlightTarget(sug.highlightTarget) : undefined
                  }
                  onMouseLeave={() => setCoachHighlightTarget(null)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] bg-slate-950/75 border border-slate-700/80 text-slate-200 transition-colors ${
                    sug.highlightTarget ? 'hover:border-amber-400/70 hover:text-white cursor-help' : ''
                  }`}
                  title={sug.highlightTarget ? '悬停此处将为你高亮对应的桌面区域' : undefined}
                >
                  <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px] shrink-0">
                    {sug.tag}
                  </span>
                  <span>{sug.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
