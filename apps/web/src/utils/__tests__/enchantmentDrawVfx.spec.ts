import { createInitialGameState } from '@seasons/engine';
import { describe, expect, it } from 'vitest';
import {
  buildEnchantmentDrawPayload,
  buildEnchantmentRevealParticles,
  resolveEnchantmentPoolCount,
  shouldShowEnchantmentDrawRitual,
} from '../enchantmentDrawVfx';

describe('enchantmentDrawVfx', () => {
  it('computes enchantment pool counts for single and combined expansions', () => {
    expect(resolveEnchantmentPoolCount(['ENCHANTED_KINGDOM'])).toBe(10);
    expect(resolveEnchantmentPoolCount(['PATH_OF_DESTINY'])).toBe(10);
    expect(resolveEnchantmentPoolCount(['ENCHANTED_KINGDOM', 'PATH_OF_DESTINY'])).toBe(20);
  });

  it('guards when the enchantment draw ritual should appear', () => {
    expect(
      shouldShowEnchantmentDrawRitual({
        enchantmentRevealDone: false,
        activeEnchantmentId: 'EK_05_NATURE_SPIRIT',
        phase: 'PRELUDE_DRAFT',
      }),
    ).toBe(true);

    expect(
      shouldShowEnchantmentDrawRitual({
        enchantmentRevealDone: true,
        activeEnchantmentId: 'EK_05_NATURE_SPIRIT',
        phase: 'PRELUDE_DRAFT',
      }),
    ).toBe(false);

    expect(
      shouldShowEnchantmentDrawRitual({
        enchantmentRevealDone: false,
        activeEnchantmentId: null,
        phase: 'PRELUDE_DRAFT',
      }),
    ).toBe(false);

    expect(
      shouldShowEnchantmentDrawRitual({
        enchantmentRevealDone: false,
        activeEnchantmentId: 'POD_01_DIVINE_DESTINY',
        phase: 'GAME_OVER',
      }),
    ).toBe(false);
  });

  it('builds random and specified enchantment draw payloads from initial game state', () => {
    const randomState = createInitialGameState({
      config: {
        playerCount: 2,
        difficulty: 'ARCHMAGE',
        expansions: ['ENCHANTED_KINGDOM', 'PATH_OF_DESTINY'],
        enchantmentMode: 'RANDOM',
        seed: 202612,
      },
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
    }).state;

    const randomPayload = buildEnchantmentDrawPayload(randomState, 'ench-1');
    expect(randomPayload).not.toBeNull();
    expect(randomPayload?.mode).toBe('RANDOM');
    expect(randomPayload?.poolCount).toBe(20);
    expect(randomPayload?.isPreludePhase).toBe(true);
    expect(randomPayload?.enchantment.id).toBe(randomState.board.activeEnchantmentId);

    const specifiedState = createInitialGameState({
      config: {
        playerCount: 2,
        difficulty: 'MAGICIAN',
        expansions: ['PATH_OF_DESTINY'],
        enchantmentMode: 'SPECIFIED',
        specifiedEnchantmentId: 'POD_06_FORCE_OF_DESTINY',
        seed: 202613,
      },
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
    }).state;

    const specifiedPayload = buildEnchantmentDrawPayload(specifiedState, 'ench-2');
    expect(specifiedPayload?.mode).toBe('SPECIFIED');
    expect(specifiedPayload?.poolCount).toBe(10);
    expect(specifiedPayload?.enchantment.id).toBe('POD_06_FORCE_OF_DESTINY');
    expect(specifiedPayload?.enchantment.enablesDieOfDestiny).toBe(true);

    const noEnchState = createInitialGameState({
      config: {
        playerCount: 2,
        difficulty: 'ARCHMAGE',
        expansions: ['ENCHANTED_KINGDOM'],
        enchantmentMode: 'NONE',
        seed: 202614,
      },
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
    }).state;
    expect(buildEnchantmentDrawPayload(noEnchState, 'ench-3')).toBeNull();
  });

  it('generates deterministic stardust particles for the reveal burst', () => {
    const a = buildEnchantmentRevealParticles(42);
    const b = buildEnchantmentRevealParticles(42);
    expect(a).toHaveLength(10);
    expect(a).toEqual(b);
  });
});
