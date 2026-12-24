import { describe, expect, it } from 'vitest';
import {
  buildSpecialAbilityDrawPayload,
  formatTokenPrestigeModifier,
  resolveSpecialAbilityPoolCount,
  shouldShowSpecialAbilityDrawRitual,
} from '../specialAbilityDrawVfx';

describe('specialAbilityDrawVfx', () => {
  it('computes special ability token pool counts for single and combined expansions', () => {
    expect(resolveSpecialAbilityPoolCount(['ENCHANTED_KINGDOM'])).toBe(12);
    expect(resolveSpecialAbilityPoolCount(['PATH_OF_DESTINY'])).toBe(6);
    expect(resolveSpecialAbilityPoolCount(['ENCHANTED_KINGDOM', 'PATH_OF_DESTINY'])).toBe(18);
  });

  it('guards when the personal special ability draw ritual should appear', () => {
    expect(
      shouldShowSpecialAbilityDrawRitual({
        revealedPlayerIds: [],
        viewerPlayerId: 'p1',
        candidates: ['SAT_01', 'SAT_05', 'SAT_09'],
        phase: 'PRELUDE_DRAFT',
        isSpectator: false,
        isBotViewer: false,
        blockedByOtherOverlay: false,
      }),
    ).toBe(true);

    // Blocked while Global Enchantment or Hotseat Privacy Shield is visible
    expect(
      shouldShowSpecialAbilityDrawRitual({
        revealedPlayerIds: [],
        viewerPlayerId: 'p1',
        candidates: ['SAT_01', 'SAT_05', 'SAT_09'],
        phase: 'PRELUDE_DRAFT',
        isSpectator: false,
        isBotViewer: false,
        blockedByOtherOverlay: true,
      }),
    ).toBe(false);

    // Already shown for this player
    expect(
      shouldShowSpecialAbilityDrawRitual({
        revealedPlayerIds: ['p1'],
        viewerPlayerId: 'p1',
        candidates: ['SAT_01', 'SAT_05', 'SAT_09'],
        phase: 'PRELUDE_DRAFT',
        isSpectator: false,
        isBotViewer: false,
        blockedByOtherOverlay: false,
      }),
    ).toBe(false);

    // Still shown for Player 2 in hotseat when Player 1 has already seen theirs
    expect(
      shouldShowSpecialAbilityDrawRitual({
        revealedPlayerIds: ['p1'],
        viewerPlayerId: 'p2',
        candidates: ['SAT_02', 'SAT_06', 'SAT_10'],
        phase: 'PRELUDE_DRAFT',
        isSpectator: false,
        isBotViewer: false,
        blockedByOtherOverlay: false,
      }),
    ).toBe(true);

    // Never shown for spectators or empty candidates
    expect(
      shouldShowSpecialAbilityDrawRitual({
        revealedPlayerIds: [],
        viewerPlayerId: 'p1',
        candidates: ['SAT_01', 'SAT_05', 'SAT_09'],
        phase: 'PRELUDE_DRAFT',
        isSpectator: true,
        isBotViewer: false,
        blockedByOtherOverlay: false,
      }),
    ).toBe(false);

    expect(
      shouldShowSpecialAbilityDrawRitual({
        revealedPlayerIds: [],
        viewerPlayerId: 'p1',
        candidates: [],
        phase: 'PRELUDE_DRAFT',
        isSpectator: false,
        isBotViewer: false,
        blockedByOtherOverlay: false,
      }),
    ).toBe(false);
  });

  it('builds payload and formats prestige modifiers cleanly', () => {
    const payload = buildSpecialAbilityDrawPayload({
      id: 'tok-p1',
      playerId: 'p1',
      playerName: '玩家 1',
      candidates: ['SAT_05', 'SAT_08', 'SAT_13'],
      expansions: ['ENCHANTED_KINGDOM', 'PATH_OF_DESTINY'],
      isHotseatSecret: true,
    });

    expect(payload).not.toBeNull();
    expect(payload?.poolCount).toBe(18);
    expect(payload?.tokens.map((t) => t.tokenNumber)).toEqual([5, 8, 13]);
    expect(formatTokenPrestigeModifier(payload!.tokens[0]!)).toEqual({
      label: '常时 · 残余手牌 +3 分/张',
      tone: 'emerald',
    });
    expect(formatTokenPrestigeModifier(payload!.tokens[1]!)).toEqual({
      label: '使用后 +18 声望',
      tone: 'sky',
    });
    expect(formatTokenPrestigeModifier(payload!.tokens[2]!)).toEqual({
      label: '使用后 -5 声望',
      tone: 'rose',
    });
  });
});
