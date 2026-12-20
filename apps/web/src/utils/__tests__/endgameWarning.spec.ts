import { createInitialGameState, type GameState } from '@seasons/engine';
import { describe, expect, it } from 'vitest';
import { computeEndgameWarningState } from '../endgameWarning';
import { computeTimeDieAdvancePreview } from '../timeTrackPreview';

function makeState(overrides: {
  phase?: GameState['phase'];
  year?: 1 | 2 | 3;
  month?: number;
  round?: number;
  pendingGameEndAfterRound?: boolean;
}): GameState {
  const { state: s } = createInitialGameState({
    config: {
      playerCount: 2,
      difficulty: 'APPRENTICE',
      seed: 12345,
    },
    players: [
      { id: 'p1', name: '法师甲', color: 'blue' },
      { id: 'p2', name: '法师乙', color: 'red' },
    ],
  });
  s.phase = overrides.phase ?? 'PLAYER_TURN';
  s.board.year = overrides.year ?? 3;
  s.board.month = overrides.month ?? 10;
  s.board.round = overrides.round ?? 14;
  s.board.pendingGameEndAfterRound = overrides.pendingGameEndAfterRound ?? false;
  return s;
}

describe('computeEndgameWarningState', () => {
  it('returns NONE during Year 1/2, prelude, or GAME_OVER', () => {
    const y2 = makeState({ year: 2, month: 12 });
    const y2Preview = computeTimeDieAdvancePreview({ year: 2, month: 12, pips: 2 });
    expect(
      computeEndgameWarningState({ state: y2, timeDiePreview: y2Preview, viewerHandCount: 2 }).tier,
    ).toBe('NONE');

    const over = makeState({ phase: 'GAME_OVER', year: 3, month: 12 });
    expect(
      computeEndgameWarningState({ state: over, timeDiePreview: null, viewerHandCount: 0 }).tier,
    ).toBe('NONE');
  });

  it('triggers NEXT_ROUND_CERTAIN when this round ends on Year 3 Month 12', () => {
    const s = makeState({ year: 3, month: 10, round: 15 });
    const preview = computeTimeDieAdvancePreview({ year: 3, month: 10, pips: 2 }); // lands on M12
    const warning = computeEndgameWarningState({
      state: s,
      timeDiePreview: preview,
      viewerHandCount: 3,
    });

    expect(warning.tier).toBe('NEXT_ROUND_CERTAIN');
    expect(warning.badgeLabel).toBe('下轮终局');
    expect(warning.detail).toContain('-15 分');
    expect(warning.monthsRemainingAfterThisRound).toBe(0);
  });

  it('triggers NEXT_ROUND_POSSIBLE when this round ends on Year 3 Month 10 or 11', () => {
    const s = makeState({ year: 3, month: 9, round: 14 });
    const preview = computeTimeDieAdvancePreview({ year: 3, month: 9, pips: 2 }); // lands on M11
    const warning = computeEndgameWarningState({
      state: s,
      timeDiePreview: preview,
      viewerHandCount: 0,
    });

    expect(warning.tier).toBe('NEXT_ROUND_POSSIBLE');
    expect(warning.detail).toContain('≥ 2 点');
    expect(warning.monthsRemainingAfterThisRound).toBe(1);
  });

  it('triggers FINAL_ROUND_CERTAIN when time die crosses Month 12 or Temporal Boots set pendingGameEndAfterRound', () => {
    const s1 = makeState({ year: 3, month: 11, round: 16 });
    const preview1 = computeTimeDieAdvancePreview({ year: 3, month: 11, pips: 2 });
    expect(
      computeEndgameWarningState({ state: s1, timeDiePreview: preview1, viewerHandCount: 1 }).tier,
    ).toBe('FINAL_ROUND_CERTAIN');

    const s2 = makeState({
      year: 3,
      month: 1,
      round: 16,
      pendingGameEndAfterRound: true,
    });
    const preview2 = computeTimeDieAdvancePreview({
      year: 3,
      month: 1,
      pips: 1,
      pendingGameEndAfterRound: true,
    });
    const w2 = computeEndgameWarningState({
      state: s2,
      timeDiePreview: preview2,
      viewerHandCount: 2,
    });
    expect(w2.tier).toBe('FINAL_ROUND_CERTAIN');
    expect(w2.detail).toContain('时光之靴');
  });

  it('triggers FINAL_ROUND_CERTAIN during dice roll/pick when already on Year 3 Month 12', () => {
    const s = makeState({ phase: 'ROUND_ROLL_DICE', year: 3, month: 12, round: 17 });
    const w = computeEndgameWarningState({ state: s, timeDiePreview: null, viewerHandCount: 1 });
    expect(w.tier).toBe('FINAL_ROUND_CERTAIN');
  });

  it('triggers NEXT_ROUND_POSSIBLE during dice roll when on Year 3 Month 10 or 11', () => {
    const s = makeState({ phase: 'ROUND_ROLL_DICE', year: 3, month: 11, round: 16 });
    const w = computeEndgameWarningState({ state: s, timeDiePreview: null, viewerHandCount: 0 });
    expect(w.tier).toBe('NEXT_ROUND_POSSIBLE');
    expect(w.detail).toContain('≥ 2 点');
  });
});
