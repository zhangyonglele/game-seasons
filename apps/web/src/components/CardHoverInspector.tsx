import {
  ELEMENTS_ORDER,
  getBaseResourceCost,
  getCardDefinition,
  getEffectiveCardTimings,
  type ElementType,
} from '@seasons/game-data';
import { getCardText } from '../data/cardTexts';
import { useGameStore } from '../store/gameStore';
import { CrystalBadge, ElementIcon, TimingBadge } from './ElementIcon';

export function CardHoverInspector() {
  const hoveredCard = useGameStore((s) => s.hoveredCard);
  const gameState = useGameStore((s) => s.gameState);

  if (!hoveredCard) return null;

  const def = getCardDefinition(hoveredCard.cardId);
  const text = getCardText(hoveredCard.cardId);
  const playerCount = gameState?.config.playerCount ?? 2;
  const errata = gameState?.config.useBgaBalanceErrata ?? true;
  const baseCost = getBaseResourceCost(def, playerCount, errata);
  const timings = getEffectiveCardTimings(def, errata);
  const isItem = def.category === 'ITEM';

  const energies: ElementType[] = [];
  if (baseCost.energies) {
    for (const el of ELEMENTS_ORDER) {
      const n = baseCost.energies[el] ?? 0;
      for (let i = 0; i < n; i++) energies.push(el);
    }
  }

  return (
    <div className="fixed right-4 top-16 z-[55] w-72 pointer-events-none rounded-2xl border-2 bg-slate-900/95 backdrop-blur-md shadow-2xl p-4 transition-opacity duration-150 border-slate-600/80">
      <div
        className={`h-1.5 -mx-4 -mt-4 mb-3 rounded-t-xl ${
          isItem ? 'bg-violet-500' : 'bg-orange-500'
        }`}
      />
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-base font-bold text-white leading-tight">{def.nameZh}</h4>
          <p className="text-xs text-slate-400">
            #{String(def.id).padStart(2, '0')} · {def.nameEn}
          </p>
        </div>
        <span className="px-2 py-0.5 rounded-lg bg-amber-400/20 border border-amber-400/50 text-amber-200 font-extrabold text-sm">
          {def.prestigePoints} 分
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
        <span
          className={`text-[11px] px-2 py-0.5 rounded font-semibold ${
            isItem ? 'bg-violet-500/25 text-violet-200' : 'bg-orange-500/25 text-orange-200'
          }`}
        >
          {isItem ? '魔器 (ITEM)' : '神仆 (FAMILIAR)'}
        </span>
        {timings.map((t) => (
          <TimingBadge key={t} timing={t} />
        ))}
      </div>

      <div className="mt-3 pt-2.5 border-t border-slate-700/80 flex items-center gap-1.5 text-xs text-slate-300">
        <span className="text-slate-400">召唤费用：</span>
        {energies.length === 0 && (baseCost.crystals ?? 0) === 0 ? (
          <span className="text-emerald-300 font-semibold">免费 (0)</span>
        ) : (
          <div className="flex flex-wrap items-center gap-1">
            {energies.map((el, i) => (
              <ElementIcon key={i} element={el} size="sm" />
            ))}
            {(baseCost.crystals ?? 0) > 0 && <CrystalBadge value={baseCost.crystals!} size="sm" />}
          </div>
        )}
      </div>

      <div className="mt-3 text-xs leading-relaxed text-slate-100 bg-slate-800/70 rounded-lg p-2.5 border border-slate-700/60">
        {text.summary}
      </div>

      {text.ruling && (
        <div className="mt-2.5 text-[11px] leading-relaxed text-amber-200/90 bg-amber-500/10 rounded-lg p-2 border border-amber-400/25">
          <span className="font-semibold">官方裁定：</span>
          {text.ruling}
        </div>
      )}

      {hoveredCard.instance && typeof hoveredCard.instance.metadata?.mimickedCardId === 'number' && (() => {
        const mDef = getCardDefinition(hoveredCard.instance!.metadata!.mimickedCardId as number);
        const mText = getCardText(mDef.id);
        return (
          <div className="mt-2.5 text-xs text-violet-100 bg-violet-950/65 rounded-lg p-2.5 border border-violet-400/40 space-y-1">
            <div className="font-bold text-violet-200">
              渡鸦拟态中：{mDef.nameZh} (#{mDef.id})
            </div>
            <div className="text-[11px] leading-snug text-violet-100/90">{mText.summary}</div>
          </div>
        );
      })()}

      {hoveredCard.instance && hoveredCard.instance.storedEnergies.length > 0 && (
        <div className="mt-2.5 text-xs text-sky-200 bg-sky-950/60 rounded-lg p-2 border border-sky-400/30">
          <div className="font-semibold mb-1">独立容器当前能量（不计储备区）：</div>
          <div className="flex flex-wrap gap-1">
            {hoveredCard.instance.storedEnergies.map((el, i) => (
              <ElementIcon key={i} element={el} size="sm" showLabel />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
