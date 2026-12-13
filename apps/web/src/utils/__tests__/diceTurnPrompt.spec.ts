import { describe, expect, it } from 'vitest';
import { computeDiceTurnPromptState } from '../diceTurnPrompt';

const FOUR_PLAYERS = [
  { id: 'p1', name: '鬼屎张', selectedDieId: null as string | null },
  { id: 'p2', name: 'yyl', selectedDieId: null as string | null },
  { id: 'p3', name: 'Tianzx', selectedDieId: null as string | null },
  { id: 'p4', name: '永乐', selectedDieId: null as string | null },
];

describe('computeDiceTurnPromptState', () => {
  it('activates MY_PICK prompt with stable stepKey when it is the viewer turn to pick', () => {
    const result = computeDiceTurnPromptState({
      phase: 'ROUND_PICK_DICE',
      year: 1,
      round: 4,
      seasonLabel: '夏',
      players: [
        { id: 'p1', name: '鬼屎张', selectedDieId: 'summer_1' },
        { id: 'p2', name: 'yyl', selectedDieId: 'summer_2' },
        { id: 'p3', name: 'Tianzx', selectedDieId: null },
        { id: 'p4', name: '永乐', selectedDieId: null },
      ],
      firstPlayerIndex: 0,
      activePlayerIndex: 2,
      viewerPlayerId: 'p3',
      totalDiceCount: 5,
      unpickedDiceCount: 3,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
    });

    expect(result.mode).toBe('MY_PICK');
    expect(result.isMyAction).toBe(true);
    expect(result.isMyPick).toBe(true);
    expect(result.isLastPick).toBe(false);
    expect(result.stepKey).toBe('p3:1:4:MY_PICK');
    expect(result.actionHeadline).toBe('轮到你选骰了！');
    expect(result.shortActionLabel).toBe('该你选骰');
    expect(result.subtitle).toContain('剩余 3 颗');
  });

  it('flags isLastPick and time-die hint when only 2 unpicked dice remain on viewer turn', () => {
    const result = computeDiceTurnPromptState({
      phase: 'ROUND_PICK_DICE',
      year: 1,
      round: 4,
      seasonLabel: '夏',
      players: [
        { id: 'p1', name: '鬼屎张', selectedDieId: 'summer_1' },
        { id: 'p2', name: 'yyl', selectedDieId: 'summer_2' },
        { id: 'p3', name: 'Tianzx', selectedDieId: 'summer_3' },
        { id: 'p4', name: '永乐', selectedDieId: null },
      ],
      firstPlayerIndex: 0,
      activePlayerIndex: 3,
      viewerPlayerId: 'p4',
      totalDiceCount: 5,
      unpickedDiceCount: 2,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
    });

    expect(result.mode).toBe('MY_PICK');
    expect(result.isMyPick).toBe(true);
    expect(result.isLastPick).toBe(true);
    expect(result.shortActionLabel).toBe('末位选骰！');
    expect(result.subtitle).toContain('时间骰');
  });

  it('reports up-next heads-up when exactly 1 player is picking before viewer', () => {
    const result = computeDiceTurnPromptState({
      phase: 'ROUND_PICK_DICE',
      year: 1,
      round: 4,
      seasonLabel: '夏',
      players: [
        { id: 'p1', name: '鬼屎张', selectedDieId: 'summer_1' },
        { id: 'p2', name: 'yyl', selectedDieId: 'summer_2' },
        { id: 'p3', name: 'Tianzx', selectedDieId: null },
        { id: 'p4', name: '永乐', selectedDieId: null },
      ],
      firstPlayerIndex: 0,
      activePlayerIndex: 2,
      viewerPlayerId: 'p4',
      totalDiceCount: 5,
      unpickedDiceCount: 3,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
    });

    expect(result.mode).toBe('WAITING_PICK');
    expect(result.isMyAction).toBe(false);
    expect(result.isViewerAlreadyPicked).toBe(false);
    expect(result.playersAheadCount).toBe(1);
    expect(result.isViewerUpNext).toBe(true);
    expect(result.stepKey).toBeNull();
    expect(result.actionHeadline).toContain('Tianzx');
    expect(result.subtitle).toContain('下一位就轮到你选骰');
  });

  it('correctly wraps turn order around firstPlayerIndex when counting players ahead', () => {
    // 顺位: p3 (#1, active) -> p4 (#2) -> p1 (#3, viewer) -> p2 (#4)
    const result = computeDiceTurnPromptState({
      phase: 'ROUND_PICK_DICE',
      year: 2,
      round: 7,
      seasonLabel: '冬',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 2,
      activePlayerIndex: 2,
      viewerPlayerId: 'p1',
      totalDiceCount: 5,
      unpickedDiceCount: 5,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
    });

    expect(result.mode).toBe('WAITING_PICK');
    expect(result.playersAheadCount).toBe(2);
    expect(result.isViewerUpNext).toBe(false);
    expect(result.subtitle).toContain('前方还有 2 位玩家选骰');
  });

  it('switches to calm already-picked waiting state once viewer has picked a die', () => {
    const result = computeDiceTurnPromptState({
      phase: 'ROUND_PICK_DICE',
      year: 1,
      round: 4,
      seasonLabel: '夏',
      players: [
        { id: 'p1', name: '鬼屎张', selectedDieId: 'summer_1' },
        { id: 'p2', name: 'yyl', selectedDieId: null },
        { id: 'p3', name: 'Tianzx', selectedDieId: null },
        { id: 'p4', name: '永乐', selectedDieId: null },
      ],
      firstPlayerIndex: 0,
      activePlayerIndex: 1,
      viewerPlayerId: 'p1',
      totalDiceCount: 5,
      unpickedDiceCount: 4,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
    });

    expect(result.mode).toBe('WAITING_PICK');
    expect(result.isViewerAlreadyPicked).toBe(true);
    expect(result.playersAheadCount).toBe(0);
    expect(result.isViewerUpNext).toBe(false);
    expect(result.actionHeadline).toBe('你已完成选骰 · 等待其余玩家');
  });

  it('activates MY_ROLL prompt when viewer is first player during ROUND_ROLL_DICE', () => {
    const result = computeDiceTurnPromptState({
      phase: 'ROUND_ROLL_DICE',
      year: 1,
      round: 1,
      seasonLabel: '冬',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 0,
      viewerPlayerId: 'p1',
      totalDiceCount: 5,
      unpickedDiceCount: 5,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
    });

    expect(result.mode).toBe('MY_ROLL');
    expect(result.isMyAction).toBe(true);
    expect(result.isMyRoll).toBe(true);
    expect(result.stepKey).toBe('p1:1:1:MY_ROLL');
    expect(result.shortActionLabel).toBe('该你掷骰');
  });

  it('suppresses action prompt for spectators and bot turns even when activePlayerId matches viewerPlayerId', () => {
    const spectatorRes = computeDiceTurnPromptState({
      phase: 'ROUND_PICK_DICE',
      year: 1,
      round: 4,
      seasonLabel: '夏',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 0,
      viewerPlayerId: 'p1',
      totalDiceCount: 5,
      unpickedDiceCount: 5,
      isBotTurn: false,
      isSpectator: true,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
    });

    expect(spectatorRes.mode).toBe('WAITING_PICK');
    expect(spectatorRes.isMyAction).toBe(false);
    expect(spectatorRes.stepKey).toBeNull();
    expect(spectatorRes.subtitle).toContain('观战模式');

    const botRes = computeDiceTurnPromptState({
      phase: 'ROUND_ROLL_DICE',
      year: 1,
      round: 4,
      seasonLabel: '夏',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 0,
      viewerPlayerId: 'p1',
      totalDiceCount: 5,
      unpickedDiceCount: 5,
      isBotTurn: true,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
    });

    expect(botRes.mode).toBe('WAITING_ROLL');
    expect(botRes.isMyAction).toBe(false);
    expect(botRes.stepKey).toBeNull();
  });

  it('returns SEAL_BEAT and INACTIVE during seal beat and pool draw ritual', () => {
    const sealRes = computeDiceTurnPromptState({
      phase: 'PLAYER_TURN',
      year: 1,
      round: 4,
      seasonLabel: '夏',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 0,
      viewerPlayerId: 'p1',
      totalDiceCount: 5,
      unpickedDiceCount: 1,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: true,
    });
    expect(sealRes.mode).toBe('SEAL_BEAT');
    expect(sealRes.isMyAction).toBe(false);

    const ritualRes = computeDiceTurnPromptState({
      phase: 'ROUND_ROLL_DICE',
      year: 1,
      round: 1,
      seasonLabel: '冬',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 0,
      viewerPlayerId: 'p1',
      totalDiceCount: 5,
      unpickedDiceCount: 5,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: true,
      isTimeDieSealBeat: false,
    });
    expect(ritualRes.mode).toBe('INACTIVE');
    expect(ritualRes.isMyAction).toBe(false);
  });
});
