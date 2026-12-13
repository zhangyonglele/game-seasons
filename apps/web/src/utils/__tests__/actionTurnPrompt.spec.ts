import { describe, expect, it } from 'vitest';
import { computeActionTurnPromptState } from '../actionTurnPrompt';

const FOUR_PLAYERS = [
  { id: 'p1', name: '鬼屎张' },
  { id: 'p2', name: 'yyl' },
  { id: 'p3', name: 'Tianzx' },
  { id: 'p4', name: '永乐' },
];

describe('computeActionTurnPromptState', () => {
  it('activates MY_TURN prompt with callout and stable stepKey on viewer free turn', () => {
    const result = computeActionTurnPromptState({
      phase: 'PLAYER_TURN',
      year: 1,
      round: 3,
      seasonLabel: '春',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 1,
      playersActedThisPhase: 1,
      viewerPlayerId: 'p2',
      topInterrupt: null,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
      isOnlineMatch: true,
    });

    expect(result.mode).toBe('MY_TURN');
    expect(result.isMyAction).toBe(true);
    expect(result.isMyFreeTurn).toBe(true);
    expect(result.isLastActorInRound).toBe(false);
    expect(result.shouldShowCallout).toBe(true);
    expect(result.shouldPlayAlert).toBe(true);
    expect(result.viewerRank).toBe(2);
    expect(result.stepKey).toBe('p2:1:3:MY_TURN');
    expect(result.actionHeadline).toBe('轮到你行动了！');
    expect(result.shortActionLabel).toBe('该你行动');
  });

  it('flags isLastActorInRound when viewer is the final player to act in the round', () => {
    const result = computeActionTurnPromptState({
      phase: 'PLAYER_TURN',
      year: 2,
      round: 6,
      seasonLabel: '夏',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 1,
      activePlayerIndex: 0,
      playersActedThisPhase: 3,
      viewerPlayerId: 'p1',
      topInterrupt: null,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
      isOnlineMatch: true,
    });

    expect(result.mode).toBe('MY_TURN');
    expect(result.isLastActorInRound).toBe(true);
    expect(result.viewerRank).toBe(4);
    expect(result.shortActionLabel).toBe('末位行动！');
    expect(result.subtitle).toContain('时间骰');
  });

  it('reuses the same stepKey and suppresses duplicate alert for self-triggered own-turn interrupt', () => {
    const result = computeActionTurnPromptState({
      phase: 'PLAYER_TURN',
      year: 1,
      round: 3,
      seasonLabel: '春',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 1,
      playersActedThisPhase: 1,
      viewerPlayerId: 'p2',
      topInterrupt: { id: 'int-1', targetPlayerId: 'p2', title: '占卜棱镜' },
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
      isOnlineMatch: true,
    });

    expect(result.mode).toBe('MY_TURN_INTERRUPT');
    expect(result.isMyAction).toBe(true);
    expect(result.isMyFreeTurn).toBe(false);
    expect(result.isMyCrossTurnInterrupt).toBe(false);
    expect(result.shouldShowCallout).toBe(false);
    expect(result.shouldPlayAlert).toBe(false);
    expect(result.stepKey).toBe('p2:1:3:MY_TURN');
    expect(result.subtitle).toContain('占卜棱镜');
  });

  it('triggers urgent MY_INTERRUPT alert when an opponent turn or ROUND_END interrupts viewer', () => {
    const oppTurnRes = computeActionTurnPromptState({
      phase: 'PLAYER_TURN',
      year: 1,
      round: 4,
      seasonLabel: '夏',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 0,
      playersActedThisPhase: 0,
      viewerPlayerId: 'p3',
      topInterrupt: { id: 'int-42', targetPlayerId: 'p3' },
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
      isOnlineMatch: true,
    });

    expect(oppTurnRes.mode).toBe('MY_INTERRUPT');
    expect(oppTurnRes.isMyAction).toBe(true);
    expect(oppTurnRes.isMyCrossTurnInterrupt).toBe(true);
    expect(oppTurnRes.shouldShowCallout).toBe(false);
    expect(oppTurnRes.shouldPlayAlert).toBe(true);
    expect(oppTurnRes.stepKey).toBe('p3:INTERRUPT:int-42');
    expect(oppTurnRes.shortActionLabel).toBe('需你响应！');
    expect(oppTurnRes.subtitle).toContain('鬼屎张');

    const roundEndRes = computeActionTurnPromptState({
      phase: 'ROUND_END',
      year: 1,
      round: 4,
      seasonLabel: '夏',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 3,
      playersActedThisPhase: 4,
      viewerPlayerId: 'p3',
      topInterrupt: { id: 'int-99', targetPlayerId: 'p3' },
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
      isOnlineMatch: false,
    });

    expect(roundEndRes.mode).toBe('MY_INTERRUPT');
    expect(roundEndRes.stepKey).toBe('p3:INTERRUPT:int-99');
    expect(roundEndRes.subtitle).toContain('轮末结算');
  });

  it('reports up-next heads-up and handles wraparound firstPlayerIndex while waiting', () => {
    // 顺位: p3 (#1, active) -> p4 (#2) -> p1 (#3, viewer) -> p2 (#4)
    const twoAhead = computeActionTurnPromptState({
      phase: 'PLAYER_TURN',
      year: 2,
      round: 7,
      seasonLabel: '冬',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 2,
      activePlayerIndex: 2,
      playersActedThisPhase: 0,
      viewerPlayerId: 'p1',
      topInterrupt: null,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
      isOnlineMatch: true,
    });

    expect(twoAhead.mode).toBe('WAITING_TURN');
    expect(twoAhead.playersAheadCount).toBe(2);
    expect(twoAhead.isViewerUpNext).toBe(false);
    expect(twoAhead.isViewerDoneThisRound).toBe(false);
    expect(twoAhead.viewerRank).toBe(3);
    expect(twoAhead.subtitle).toContain('前方还有 2 位玩家行动');

    // p4 (#2, active) -> p1 (#3, viewer) is up next!
    const upNext = computeActionTurnPromptState({
      phase: 'PLAYER_TURN',
      year: 2,
      round: 7,
      seasonLabel: '冬',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 2,
      activePlayerIndex: 3,
      playersActedThisPhase: 1,
      viewerPlayerId: 'p1',
      topInterrupt: null,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
      isOnlineMatch: true,
    });

    expect(upNext.mode).toBe('WAITING_TURN');
    expect(upNext.playersAheadCount).toBe(1);
    expect(upNext.isViewerUpNext).toBe(true);
    expect(upNext.shortActionLabel).toBe('即将轮到你');
    expect(upNext.subtitle).toContain('下一位就轮到你行动');
  });

  it('switches to calm done waiting state after viewer finishes their turn', () => {
    const doneRes = computeActionTurnPromptState({
      phase: 'PLAYER_TURN',
      year: 1,
      round: 2,
      seasonLabel: '冬',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 2,
      playersActedThisPhase: 2,
      viewerPlayerId: 'p1',
      topInterrupt: null,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
      isOnlineMatch: true,
    });

    expect(doneRes.mode).toBe('WAITING_TURN');
    expect(doneRes.isViewerDoneThisRound).toBe(true);
    expect(doneRes.playersAheadCount).toBe(0);
    expect(doneRes.isViewerUpNext).toBe(false);
    expect(doneRes.actionHeadline).toBe('你已完成本轮行动 · 等待其余玩家');
  });

  it('reports WAITING_INTERRUPT accurately when waiting for another player to respond', () => {
    const waitingRes = computeActionTurnPromptState({
      phase: 'PLAYER_TURN',
      year: 1,
      round: 2,
      seasonLabel: '冬',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 0,
      playersActedThisPhase: 0,
      viewerPlayerId: 'p1',
      topInterrupt: { id: 'int-7', targetPlayerId: 'p2' },
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
      isOnlineMatch: true,
    });

    expect(waitingRes.mode).toBe('WAITING_INTERRUPT');
    expect(waitingRes.isMyAction).toBe(false);
    expect(waitingRes.actionHeadline).toContain('yyl');
    expect(waitingRes.subtitle).toContain('回到你的行动回合');
  });

  it('suppresses prompts for spectators, bot turns, dice/prelude/game-over, and seal beat', () => {
    const spectatorRes = computeActionTurnPromptState({
      phase: 'PLAYER_TURN',
      year: 1,
      round: 2,
      seasonLabel: '冬',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 0,
      playersActedThisPhase: 0,
      viewerPlayerId: 'p1',
      topInterrupt: null,
      isBotTurn: false,
      isSpectator: true,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
      isOnlineMatch: true,
    });
    expect(spectatorRes.mode).toBe('WAITING_TURN');
    expect(spectatorRes.isMyAction).toBe(false);
    expect(spectatorRes.viewerRank).toBeNull();
    expect(spectatorRes.actionHeadline).toContain('观战中');

    const botRes = computeActionTurnPromptState({
      phase: 'PLAYER_TURN',
      year: 1,
      round: 2,
      seasonLabel: '冬',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 0,
      playersActedThisPhase: 0,
      viewerPlayerId: 'p1',
      topInterrupt: null,
      isBotTurn: true,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
      isOnlineMatch: false,
    });
    expect(botRes.mode).toBe('WAITING_TURN');
    expect(botRes.isMyAction).toBe(false);
    expect(botRes.stepKey).toBeNull();

    const sealRes = computeActionTurnPromptState({
      phase: 'PLAYER_TURN',
      year: 1,
      round: 2,
      seasonLabel: '冬',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 0,
      playersActedThisPhase: 0,
      viewerPlayerId: 'p1',
      topInterrupt: null,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: true,
      isOnlineMatch: true,
    });
    expect(sealRes.mode).toBe('INACTIVE');
    expect(sealRes.isMyAction).toBe(false);

    const pickRes = computeActionTurnPromptState({
      phase: 'ROUND_PICK_DICE',
      year: 1,
      round: 2,
      seasonLabel: '冬',
      players: FOUR_PLAYERS,
      firstPlayerIndex: 0,
      activePlayerIndex: 0,
      playersActedThisPhase: 0,
      viewerPlayerId: 'p1',
      topInterrupt: null,
      isBotTurn: false,
      isSpectator: false,
      showPoolDrawRitual: false,
      isTimeDieSealBeat: false,
      isOnlineMatch: true,
    });
    expect(pickRes.mode).toBe('INACTIVE');
  });
});
