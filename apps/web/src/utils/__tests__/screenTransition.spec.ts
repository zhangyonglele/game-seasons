import { describe, expect, it } from 'vitest';
import {
  BACKWARD_ENTER_MS,
  BACKWARD_EXIT_MS,
  FORWARD_ENTER_MS,
  FORWARD_EXIT_MS,
  INSTANT_SWAP_ENTER_MS,
  resolveAppScreen,
  resolveTransitionDirection,
  resolveTransitionPlan,
} from '../screenTransition';

describe('screenTransition', () => {
  it('resolves top-level app screens by priority (game > lobby > home)', () => {
    expect(resolveAppScreen(false, false)).toBe('home');
    expect(resolveAppScreen(false, true)).toBe('lobby');
    expect(resolveAppScreen(true, false)).toBe('game');
    expect(resolveAppScreen(true, true)).toBe('game');
  });

  it('determines forward and backward directions consistently', () => {
    expect(resolveTransitionDirection('home', 'lobby')).toBe('forward');
    expect(resolveTransitionDirection('home', 'game')).toBe('forward');
    expect(resolveTransitionDirection('lobby', 'game')).toBe('forward');

    expect(resolveTransitionDirection('lobby', 'home')).toBe('backward');
    expect(resolveTransitionDirection('game', 'home')).toBe('backward');
    expect(resolveTransitionDirection('game', 'lobby')).toBe('backward');
  });

  it('builds a two-phase forward plan when leaving home to lobby or game', () => {
    expect(
      resolveTransitionPlan('home', 'lobby', {
        canHoldOutgoing: true,
        reducedMotion: false,
      }),
    ).toEqual({
      from: 'home',
      to: 'lobby',
      direction: 'forward',
      tone: 'lobby',
      exitMs: FORWARD_EXIT_MS,
      enterMs: FORWARD_ENTER_MS,
      instantSwap: false,
    });

    expect(
      resolveTransitionPlan('home', 'game', {
        canHoldOutgoing: true,
        reducedMotion: false,
      }),
    ).toEqual({
      from: 'home',
      to: 'game',
      direction: 'forward',
      tone: 'game',
      exitMs: FORWARD_EXIT_MS,
      enterMs: FORWARD_ENTER_MS,
      instantSwap: false,
    });
  });

  it('builds a snappy backward plan when returning from lobby to home', () => {
    expect(
      resolveTransitionPlan('lobby', 'home', {
        canHoldOutgoing: true,
        reducedMotion: false,
      }),
    ).toEqual({
      from: 'lobby',
      to: 'home',
      direction: 'backward',
      tone: 'home',
      exitMs: BACKWARD_EXIT_MS,
      enterMs: BACKWARD_ENTER_MS,
      instantSwap: false,
    });
  });

  it('falls back to instant swap with dissolve enter when outgoing screen cannot be held', () => {
    expect(
      resolveTransitionPlan('game', 'home', {
        canHoldOutgoing: false,
        reducedMotion: false,
      }),
    ).toEqual({
      from: 'game',
      to: 'home',
      direction: 'backward',
      tone: 'home',
      exitMs: 0,
      enterMs: INSTANT_SWAP_ENTER_MS,
      instantSwap: true,
    });
  });

  it('skips animation durations when prefers-reduced-motion is enabled', () => {
    expect(
      resolveTransitionPlan('home', 'game', {
        canHoldOutgoing: true,
        reducedMotion: true,
      }),
    ).toEqual({
      from: 'home',
      to: 'game',
      direction: 'forward',
      tone: 'game',
      exitMs: 0,
      enterMs: 0,
      instantSwap: true,
    });
  });
});
