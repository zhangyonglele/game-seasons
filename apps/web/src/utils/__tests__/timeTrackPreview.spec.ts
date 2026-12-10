import { describe, expect, it } from 'vitest';
import { computeTimeDieAdvancePreview } from '../timeTrackPreview';

describe('computeTimeDieAdvancePreview', () => {
  it('computes intra-season advancement accurately', () => {
    const preview = computeTimeDieAdvancePreview({
      year: 1,
      month: 1,
      pips: 2,
    });

    expect(preview.fromSeason).toBe('winter');
    expect(preview.toYear).toBe(1);
    expect(preview.toMonth).toBe(3);
    expect(preview.toSeason).toBe('winter');
    expect(preview.traversedMonths).toEqual([2, 3]);
    expect(preview.crossedSeasonBoundary).toBe(false);
    expect(preview.crossedYearBoundary).toBe(false);
    expect(preview.unlocksLibraryYear).toBeNull();
    expect(preview.triggersGameEnd).toBe(false);
    // Still at month 3 of winter: 1 more step crosses into spring (month 4)
    expect(preview.monthsLeftInSeasonAfterMove).toBe(1);
  });

  it('detects season boundary crossing and new rare element', () => {
    const preview = computeTimeDieAdvancePreview({
      year: 1,
      month: 2,
      pips: 3,
    });

    expect(preview.fromSeason).toBe('winter');
    expect(preview.toYear).toBe(1);
    expect(preview.toMonth).toBe(5);
    expect(preview.toSeason).toBe('spring');
    expect(preview.traversedMonths).toEqual([3, 4, 5]);
    expect(preview.crossedSeasonBoundary).toBe(true);
    expect(preview.crossedYearBoundary).toBe(false);
    expect(preview.toSeasonRareElement).toBe('fire');
    expect(preview.toSeasonChart.fire).toBe(3);
  });

  it('detects year 1 -> year 2 boundary crossing and library II unlock', () => {
    const preview = computeTimeDieAdvancePreview({
      year: 1,
      month: 11,
      pips: 2,
    });

    expect(preview.fromSeason).toBe('autumn');
    expect(preview.toYear).toBe(2);
    expect(preview.toMonth).toBe(1);
    expect(preview.toSeason).toBe('winter');
    expect(preview.traversedMonths).toEqual([12, 1]);
    expect(preview.crossedSeasonBoundary).toBe(true);
    expect(preview.crossedYearBoundary).toBe(true);
    expect(preview.unlocksLibraryYear).toBe(2);
    expect(preview.triggersGameEnd).toBe(false);
  });

  it('detects year 2 -> year 3 boundary crossing and library III unlock', () => {
    const preview = computeTimeDieAdvancePreview({
      year: 2,
      month: 12,
      pips: 3,
    });

    expect(preview.toYear).toBe(3);
    expect(preview.toMonth).toBe(3);
    expect(preview.toSeason).toBe('winter');
    expect(preview.traversedMonths).toEqual([1, 2, 3]);
    expect(preview.crossedYearBoundary).toBe(true);
    expect(preview.unlocksLibraryYear).toBe(3);
    expect(preview.triggersGameEnd).toBe(false);
  });

  it('detects year 3 game end while still flagging season boundary crossing', () => {
    const preview = computeTimeDieAdvancePreview({
      year: 3,
      month: 10,
      pips: 3,
    });

    expect(preview.toYear).toBe(3);
    expect(preview.toMonth).toBe(1);
    expect(preview.toSeason).toBe('winter');
    expect(preview.traversedMonths).toEqual([11, 12, 1]);
    expect(preview.crossedSeasonBoundary).toBe(true);
    expect(preview.crossedYearBoundary).toBe(true);
    expect(preview.unlocksLibraryYear).toBeNull();
    expect(preview.triggersGameEnd).toBe(true);
    expect(preview.monthsLeftInSeasonAfterMove).toBe(0);
  });

  it('respects pendingGameEndAfterRound from Temporal Boots', () => {
    const preview = computeTimeDieAdvancePreview({
      year: 3,
      month: 1,
      pips: 3,
      pendingGameEndAfterRound: true,
    });

    expect(preview.skippedByBootGameEnd).toBe(true);
    expect(preview.triggersGameEnd).toBe(true);
    expect(preview.traversedMonths).toEqual([]);
    expect(preview.steps).toBe(0);
  });
});
