export type AppScreen = 'home' | 'lobby' | 'game';
export type TransitionDirection = 'forward' | 'backward';
export type TransitionPhase = 'idle' | 'exiting' | 'entering';

export interface ScreenTransitionPlan {
  from: AppScreen;
  to: AppScreen;
  direction: TransitionDirection;
  tone: AppScreen;
  exitMs: number;
  enterMs: number;
  instantSwap: boolean;
}

const SCREEN_DEPTH: Record<AppScreen, number> = {
  home: 0,
  lobby: 1,
  game: 2,
};

export const FORWARD_EXIT_MS = 200;
export const FORWARD_ENTER_MS = 340;
export const BACKWARD_EXIT_MS = 170;
export const BACKWARD_ENTER_MS = 310;
export const INSTANT_SWAP_ENTER_MS = 340;

export function resolveAppScreen(hasGameState: boolean, showOnlineLobby: boolean): AppScreen {
  if (hasGameState) return 'game';
  if (showOnlineLobby) return 'lobby';
  return 'home';
}

export function resolveTransitionDirection(
  from: AppScreen,
  to: AppScreen,
): TransitionDirection {
  return SCREEN_DEPTH[to] >= SCREEN_DEPTH[from] ? 'forward' : 'backward';
}

export function resolveTransitionPlan(
  from: AppScreen,
  to: AppScreen,
  options: { canHoldOutgoing: boolean; reducedMotion: boolean },
): ScreenTransitionPlan {
  const direction = resolveTransitionDirection(from, to);

  if (options.reducedMotion) {
    return {
      from,
      to,
      direction,
      tone: to,
      exitMs: 0,
      enterMs: 0,
      instantSwap: true,
    };
  }

  if (!options.canHoldOutgoing) {
    return {
      from,
      to,
      direction,
      tone: to,
      exitMs: 0,
      enterMs: INSTANT_SWAP_ENTER_MS,
      instantSwap: true,
    };
  }

  return {
    from,
    to,
    direction,
    tone: to,
    exitMs: direction === 'forward' ? FORWARD_EXIT_MS : BACKWARD_EXIT_MS,
    enterMs: direction === 'forward' ? FORWARD_ENTER_MS : BACKWARD_ENTER_MS,
    instantSwap: false,
  };
}
