import { SEASONS_ORDER, type Season } from '@seasons/game-data';
import { memo, useEffect, useState } from 'react';
import autumnBgUrl from '../assets/backgrounds/battlefield-autumn.webp';
import springBgUrl from '../assets/backgrounds/battlefield-spring.webp';
import summerBgUrl from '../assets/backgrounds/battlefield-summer.webp';
import winterBgUrl from '../assets/backgrounds/battlefield-winter.webp';

export const SEASON_BATTLEFIELD_BG_URLS: Record<Season, string> = {
  winter: winterBgUrl,
  spring: springBgUrl,
  summer: summerBgUrl,
  autumn: autumnBgUrl,
};

/**
 * 每季叠加在实景底图之上的轻度氛围压暗与顶部/边缘渐晕遮罩：
 * 既完整保留四角季节景致（冬松冰晶、春蕨繁花、夏萤古柱、秋枫红叶）与中央星盘雕刻，
 * 又确保上方标题、空场提示与场上力量卡牌在所有季节下均具备高对比度与清晰可读性。
 */
const SEASON_SCRIM_STYLES: Record<Season, string> = {
  winter:
    'radial-gradient(ellipse 78% 68% at 50% 48%, rgba(2, 6, 23, 0.24) 0%, rgba(2, 6, 23, 0.48) 72%, rgba(2, 6, 23, 0.76) 100%), linear-gradient(180deg, rgba(2, 6, 23, 0.56) 0%, rgba(8, 47, 73, 0.14) 24%, rgba(2, 6, 23, 0.16) 76%, rgba(2, 6, 23, 0.52) 100%)',
  spring:
    'radial-gradient(ellipse 78% 68% at 50% 48%, rgba(2, 6, 23, 0.24) 0%, rgba(2, 6, 23, 0.48) 72%, rgba(2, 6, 23, 0.76) 100%), linear-gradient(180deg, rgba(2, 6, 23, 0.56) 0%, rgba(6, 78, 59, 0.14) 24%, rgba(2, 6, 23, 0.16) 76%, rgba(2, 6, 23, 0.52) 100%)',
  summer:
    'radial-gradient(ellipse 78% 68% at 50% 48%, rgba(2, 6, 23, 0.22) 0%, rgba(2, 6, 23, 0.46) 72%, rgba(2, 6, 23, 0.76) 100%), linear-gradient(180deg, rgba(2, 6, 23, 0.56) 0%, rgba(120, 53, 15, 0.14) 24%, rgba(2, 6, 23, 0.16) 76%, rgba(2, 6, 23, 0.52) 100%)',
  autumn:
    'radial-gradient(ellipse 78% 68% at 50% 48%, rgba(2, 6, 23, 0.2) 0%, rgba(2, 6, 23, 0.44) 72%, rgba(2, 6, 23, 0.74) 100%), linear-gradient(180deg, rgba(2, 6, 23, 0.54) 0%, rgba(136, 19, 55, 0.14) 24%, rgba(2, 6, 23, 0.14) 76%, rgba(2, 6, 23, 0.5) 100%)',
};

interface SeasonBattlefieldBackdropProps {
  season: Season;
  /** battlefield: 完整战场主视觉；subtle: 序章等辅助舞台使用的轻度氛围层 */
  variant?: 'battlefield' | 'subtle';
}

/**
 * 四季战场实景背景层：
 * - 优先加载当前季节的轻量化 WebP 资源（单张仅 53~87 KB），底层由 GameBoard 的 CSS 渐变零延迟兜底；
 * - 首屏渲染完成后在浏览器空闲时段预热其余三季贴图，确保换季时 1s 交叉淡入淡出丝滑无卡顿。
 */
export const SeasonBattlefieldBackdrop = memo(function SeasonBattlefieldBackdrop({
  season,
  variant = 'battlefield',
}: SeasonBattlefieldBackdropProps) {
  const [activatedSeasons, setActivatedSeasons] = useState<Record<Season, boolean>>(() => ({
    winter: season === 'winter',
    spring: season === 'spring',
    summer: season === 'summer',
    autumn: season === 'autumn',
  }));
  const [loadedSeasons, setLoadedSeasons] = useState<Record<Season, boolean>>({
    winter: false,
    spring: false,
    summer: false,
    autumn: false,
  });

  // 切换季节时确保目标季节立即挂载加载
  useEffect(() => {
    setActivatedSeasons((prev) => (prev[season] ? prev : { ...prev, [season]: true }));
  }, [season]);

  // 浏览器空闲时静默预加载其余三季（避免与首屏脚本/3D 骰子抢带宽，同时保证换季瞬间无闪烁）
  useEffect(() => {
    const activateAll = () => {
      setActivatedSeasons({
        winter: true,
        spring: true,
        summer: true,
        autumn: true,
      });
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(activateAll, { timeout: 2200 });
      return () => {
        win.cancelIdleCallback?.(idleId);
      };
    }

    const timerId = window.setTimeout(activateAll, 1400);
    return () => window.clearTimeout(timerId);
  }, []);

  const imageOpacityClass = variant === 'subtle' ? 'opacity-45' : 'opacity-90';

  return (
    <div
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      {SEASONS_ORDER.map((seasonKey) => {
        const isCurrent = season === seasonKey;
        const isActivated = activatedSeasons[seasonKey];
        const isLoaded = loadedSeasons[seasonKey];

        return (
          <div
            key={seasonKey}
            className={`absolute inset-0 transition-opacity duration-1000 ease-out ${
              isCurrent ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {isActivated && (
              <img
                src={SEASON_BATTLEFIELD_BG_URLS[seasonKey]}
                alt=""
                draggable={false}
                decoding="async"
                fetchPriority={isCurrent ? 'high' : 'low'}
                onLoad={() =>
                  setLoadedSeasons((prev) =>
                    prev[seasonKey] ? prev : { ...prev, [seasonKey]: true },
                  )
                }
                className={`h-full w-full object-cover object-center transition-opacity duration-500 ease-out ${
                  isLoaded ? imageOpacityClass : 'opacity-0'
                }`}
              />
            )}
            <div
              className="absolute inset-0"
              style={{ background: SEASON_SCRIM_STYLES[seasonKey] }}
            />
          </div>
        );
      })}
    </div>
  );
});
