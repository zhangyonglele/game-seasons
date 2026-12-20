import { getCardSummonability, type CardInstance, type GameState } from '@seasons/engine';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useGameStore } from '../store/gameStore';
import { PowerCard } from './PowerCard';

interface HandCardTrayProps {
  cards: CardInstance[];
  state: GameState;
  viewerPlayerId: string;
  isViewerFreeTurn: boolean;
  handOfFortuneCount: number;
  opponentArcanoLeechTax: number;
  hiddenHandCardIds: ReadonlySet<string>;
  arrivedHandCardIds: ReadonlySet<string>;
  hasBlockingModal: boolean;
  onSummonCard: (card: CardInstance) => void;
}

interface HoveredHandAnchor {
  instanceId: string;
  rect: {
    left: number;
    bottom: number;
    width: number;
    height: number;
  };
}

/** 浮出卡牌本体宽度 (172px) * 最终缩放 (1.16) 的半宽 + 视口安全边距 */
const FLOATING_CARD_SAFE_HALF_WIDTH = Math.ceil((172 * 1.16) / 2) + 12;

export const HandCardTray = memo(function HandCardTray({
  cards,
  state,
  viewerPlayerId,
  isViewerFreeTurn,
  handOfFortuneCount,
  opponentArcanoLeechTax,
  hiddenHandCardIds,
  arrivedHandCardIds,
  hasBlockingModal,
  onSummonCard,
}: HandCardTrayProps) {
  const setHoveredCard = useGameStore((s) => s.setHoveredCard);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState<HoveredHandAnchor | null>(null);

  const openCardAtElement = useCallback(
    (instanceId: string, el: HTMLElement | null) => {
      if (!el || hasBlockingModal || hiddenHandCardIds.has(instanceId)) return;
      const target = cards.find((c) => c.instanceId === instanceId);
      if (!target || target.cardId <= 0) return;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      setHovered({
        instanceId,
        rect: {
          left: r.left,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        },
      });
    },
    [cards, hasBlockingModal, hiddenHandCardIds],
  );

  // 弹窗打开或视口尺寸变化时立刻收起浮出卡牌，防止锚点错位
  useEffect(() => {
    if (hasBlockingModal) {
      setHovered(null);
    }
  }, [hasBlockingModal]);

  useEffect(() => {
    const handleResize = () => setHovered(null);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const activeHoveredCard =
    hovered && !hasBlockingModal && !hiddenHandCardIds.has(hovered.instanceId)
      ? (cards.find((c) => c.instanceId === hovered.instanceId) ?? null)
      : null;

  // 若手牌已打出/移出导致目标消失，及时清理状态
  useEffect(() => {
    if (hovered && !activeHoveredCard) {
      setHovered(null);
    }
  }, [hovered, activeHoveredCard]);

  // 同步右上角 CardHoverInspector（查看官方裁定），由手牌托盘统一管理避免双定时器竞争
  useEffect(() => {
    if (!activeHoveredCard) {
      setHoveredCard(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setHoveredCard({ cardId: activeHoveredCard.cardId, instance: activeHoveredCard });
    }, 240);
    return () => {
      window.clearTimeout(timer);
      setHoveredCard(null);
    };
  }, [activeHoveredCard, setHoveredCard]);

  const handleFloatingMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    const related = e.relatedTarget as HTMLElement | null;
    const nextSlot = related?.closest?.('[data-hand-card-id]') as HTMLElement | null;
    const nextId = nextSlot?.getAttribute('data-hand-card-id');
    if (nextId && nextId !== hovered?.instanceId && !hiddenHandCardIds.has(nextId)) {
      openCardAtElement(nextId, nextSlot);
      return;
    }
    setHovered(null);
  };

  const renderFloatingPortal = () => {
    if (!hovered || !activeHoveredCard || typeof document === 'undefined') return null;

    const check = getCardSummonability(state, viewerPlayerId, activeHoveredCard.instanceId);
    const canSummonNow = isViewerFreeTurn && check.canSummon;
    const rawCenterX = hovered.rect.left + hovered.rect.width / 2;
    const clampedCenterX = Math.max(
      FLOATING_CARD_SAFE_HALF_WIDTH,
      Math.min(window.innerWidth - FLOATING_CARD_SAFE_HALF_WIDTH, rawCenterX),
    );
    const bottomOffset = Math.max(8, window.innerHeight - hovered.rect.bottom);

    return createPortal(
      <div
        style={{
          position: 'fixed',
          left: clampedCenterX,
          bottom: bottomOffset,
          transform: 'translateX(-50%)',
          zIndex: 29,
        }}
        className="pt-1 pb-1"
        onMouseLeave={handleFloatingMouseLeave}
        onWheel={(e) => {
          const scroller = scrollContainerRef.current;
          if (scroller && scroller.scrollWidth > scroller.clientWidth) {
            const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
            if (delta !== 0) {
              scroller.scrollLeft += delta;
              setHovered(null);
            }
          }
        }}
      >
        <div
          key={activeHoveredCard.instanceId}
          data-floating-hand-card-id={activeHoveredCard.instanceId}
          className="hand-card-popout"
        >
          <PowerCard
            cardId={activeHoveredCard.cardId}
            instance={activeHoveredCard}
            playerCount={state.config.playerCount}
            useBgaBalanceErrata={state.config.useBgaBalanceErrata}
            energyDiscount={handOfFortuneCount}
            summonTaxCrystals={opponentArcanoLeechTax}
            actionable={canSummonNow}
            disabledReason={check.canSummon ? undefined : check.reason}
            variant="floating"
            disableHoverInspector
            onClick={
              canSummonNow
                ? () => {
                    setHovered(null);
                    setHoveredCard(null);
                    onSummonCard(activeHoveredCard);
                  }
                : undefined
            }
          />
        </div>
      </div>,
      document.body,
    );
  };

  return (
    <>
      <div
        ref={scrollContainerRef}
        onScroll={() => {
          if (hovered) setHovered(null);
        }}
        className="flex-1 flex items-center gap-2.5 overflow-x-auto overflow-y-hidden pb-1 px-1"
      >
        {cards.length === 0 ? (
          <div className="w-full text-center text-xs text-slate-500">手牌已打空（0 罚分）</div>
        ) : (
          cards.map((card) => {
            const isHiddenPlaceholder = card.cardId <= 0;
            const check = isHiddenPlaceholder
              ? ({ canSummon: false, reason: '暗置手牌（观战视角隐藏）' } as const)
              : getCardSummonability(state, viewerPlayerId, card.instanceId);
            const canSummonNow = !isHiddenPlaceholder && isViewerFreeTurn && check.canSummon;
            const isFlyingIntoHand = hiddenHandCardIds.has(card.instanceId);
            const isJustArrived = arrivedHandCardIds.has(card.instanceId);
            const isPoppedOut = activeHoveredCard?.instanceId === card.instanceId;

            return (
              <div
                key={card.instanceId}
                data-hand-card-id={card.instanceId}
                onMouseEnter={
                  isHiddenPlaceholder
                    ? undefined
                    : (e) => openCardAtElement(card.instanceId, e.currentTarget)
                }
                onMouseMove={
                  isHiddenPlaceholder
                    ? undefined
                    : (e) => {
                        if (!hovered) openCardAtElement(card.instanceId, e.currentTarget);
                      }
                }
                className={`shrink-0 transition-opacity duration-150 ${
                  isFlyingIntoHand
                    ? 'opacity-0 pointer-events-none'
                    : isPoppedOut
                      ? 'opacity-0'
                      : 'opacity-100'
                } ${isJustArrived && !isPoppedOut ? 'card-arrival-glow' : ''}`}
              >
                <PowerCard
                  cardId={card.cardId}
                  instance={card}
                  playerCount={state.config.playerCount}
                  useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                  energyDiscount={handOfFortuneCount}
                  summonTaxCrystals={opponentArcanoLeechTax}
                  actionable={canSummonNow}
                  disabledReason={check.canSummon ? undefined : check.reason}
                  variant="hand"
                  disableHoverInspector
                  onClick={
                    canSummonNow
                      ? () => {
                          setHovered(null);
                          onSummonCard(card);
                        }
                      : undefined
                  }
                />
              </div>
            );
          })
        )}
      </div>

      {renderFloatingPortal()}
    </>
  );
});
