import { createInitialGameState, dispatch, pickRandomBotCommand } from '@seasons/engine';
import { describe, expect, it } from 'vitest';
import { getLiveCoachAdvice } from '../smartCoach';
import {
  TUTORIAL_PLAYER_ID,
  TUTORIAL_SEED,
  TUTORIAL_STEPS,
  resolveTutorialStepIndex,
} from '../tutorialConfig';

function createTutorialGame(seed = TUTORIAL_SEED) {
  return createInitialGameState({
    config: {
      playerCount: 2,
      difficulty: 'APPRENTICE',
      useBgaBalanceErrata: true,
      finiteEnergyPool: true,
      seed,
    },
    players: [
      { id: TUTORIAL_PLAYER_ID, name: '你（魔法学徒）', presetDeckIndex: 0 },
      { id: 'p2', name: '教学导师 Bot', presetDeckIndex: 1 },
    ],
    initialFirstPlayerIndex: 0,
  }).state;
}

describe('Embedded Game Tutorial & Smart Coach', () => {
  it('curated TUTORIAL_SEED yields an ideal Round 1 with ★ + ◯ + energy die and human going first', () => {
    const state = createTutorialGame();
    expect(state.phase).toBe('ROUND_PICK_DICE');
    expect(state.players[state.activePlayerIndex]?.id).toBe(TUTORIAL_PLAYER_ID);
    expect(state.board.currentRoundDice).toHaveLength(3);

    // 验证玩家起手牌包含 0 费时光之靴 (#07) 和风之护符 (#01)
    const p1 = state.players[0]!;
    expect(p1.hand.map((c) => c.cardId)).toEqual([1, 2, 7]);

    // 至少有一颗骰子同时带 ★ 召唤等级 + ◯ 晶化光环 + 至少 1 枚能量，方便首轮完整教学闭环
    const hasIdealStarTransmuteDie = state.board.currentRoundDice.some((die) => {
      const f = die.faces[die.currentFaceIndex]!;
      return f.summonGauge > 0 && f.canTransmute && f.energies.length > 0;
    });

    if (!hasIdealStarTransmuteDie) {
      // 输出可用种子候选，方便调优
      const candidates: number[] = [];
      for (let s = 1; s <= 200; s++) {
        const st = createTutorialGame(s);
        const ok = st.board.currentRoundDice.some((die) => {
          const f = die.faces[die.currentFaceIndex]!;
          return f.summonGauge > 0 && f.canTransmute && f.energies.length > 0;
        });
        if (ok) {
          candidates.push(s);
          if (candidates.length >= 5) break;
        }
      }
      throw new Error(
        `TUTORIAL_SEED=${TUTORIAL_SEED} lacks a ★+◯+energy die in Round 1. Good seed candidates: ${candidates.join(', ')}`,
      );
    }

    expect(hasIdealStarTransmuteDie).toBe(true);
  });

  it('auto-advances through every interactive action step in a real Round 1 playthrough', () => {
    let state = createTutorialGame();
    const botRng = { rngState: 20261209 };

    // Step 0 (welcome) & Step 1 (read-hand) are info steps -> stay put until user clicks Next
    expect(resolveTutorialStepIndex(state, 0)).toBe(0);
    expect(resolveTutorialStepIndex(state, 1)).toBe(1);

    // Step 2: pick-die (action)
    const pickIdx = TUTORIAL_STEPS.findIndex((s) => s.id === 'pick-die');
    expect(resolveTutorialStepIndex(state, pickIdx)).toBe(pickIdx);

    const starDie = state.board.currentRoundDice.find((d) => {
      const f = d.faces[d.currentFaceIndex]!;
      return f.summonGauge > 0 && f.canTransmute && f.energies.length > 0;
    })!;
    const pickRes = dispatch(state, {
      playerId: TUTORIAL_PLAYER_ID,
      type: 'PICK_DIE',
      dieId: starDie.id,
    });
    expect(pickRes.ok).toBe(true);
    if (!pickRes.ok) return;
    state = pickRes.state;

    // Bot picks the 2nd die -> transitions into Player 1's PLAYER_TURN
    const botCmd = pickRandomBotCommand(state, botRng);
    const botRes = dispatch(state, botCmd);
    expect(botRes.ok).toBe(true);
    if (!botRes.ok) return;
    state = botRes.state;

    // Now pick-die completes -> advances to Step 3 (die-resources-and-star)
    const starStepIdx = TUTORIAL_STEPS.findIndex((s) => s.id === 'die-resources-and-star');
    expect(resolveTutorialStepIndex(state, pickIdx)).toBe(starStepIdx);

    // Player clicks USE_DIE_STAR
    const starRes = dispatch(state, {
      playerId: TUTORIAL_PLAYER_ID,
      type: 'USE_DIE_STAR',
    });
    expect(starRes.ok).toBe(true);
    if (!starRes.ok) return;
    state = starRes.state;

    // Advances to summon-first-card
    const summonStepIdx = TUTORIAL_STEPS.findIndex((s) => s.id === 'summon-first-card');
    expect(resolveTutorialStepIndex(state, starStepIdx)).toBe(summonStepIdx);

    // Player summons 0-cost #07 Temporal Boots -> pushes CHOOSE_TEMPORAL_SHIFT interrupt
    const boots = state.players[0]!.hand.find((c) => c.cardId === 7)!;
    const summonRes = dispatch(state, {
      playerId: TUTORIAL_PLAYER_ID,
      type: 'SUMMON_CARD',
      cardInstanceId: boots.instanceId,
    });
    expect(summonRes.ok).toBe(true);
    if (!summonRes.ok) return;
    state = summonRes.state;

    // While interrupt is open, summon-first-card waits for interrupt resolution
    expect(state.interruptStack.length).toBe(1);
    expect(resolveTutorialStepIndex(state, summonStepIdx)).toBe(summonStepIdx);

    // Resolve Temporal Boots (+1 month)
    const topTask = state.interruptStack[0]!;
    const resolveRes = dispatch(state, {
      playerId: TUTORIAL_PLAYER_ID,
      type: 'RESOLVE_INTERRUPT',
      interruptId: topTask.id,
      choice: { delta: 1 },
    });
    expect(resolveRes.ok).toBe(true);
    if (!resolveRes.ok) return;
    state = resolveRes.state;

    // Now summon-first-card completes -> advances to transmute-and-rates (info)
    const transmuteInfoIdx = TUTORIAL_STEPS.findIndex((s) => s.id === 'transmute-and-rates');
    expect(resolveTutorialStepIndex(state, summonStepIdx)).toBe(transmuteInfoIdx);

    // Jump to end-turn-and-time (action) and end turn
    const endTurnStepIdx = TUTORIAL_STEPS.findIndex((s) => s.id === 'end-turn-and-time');
    expect(resolveTutorialStepIndex(state, endTurnStepIdx)).toBe(endTurnStepIdx);

    const endRes = dispatch(state, {
      playerId: TUTORIAL_PLAYER_ID,
      type: 'END_TURN',
    });
    expect(endRes.ok).toBe(true);
    if (!endRes.ok) return;
    state = endRes.state;

    // Advances to complete!
    const completeIdx = TUTORIAL_STEPS.findIndex((s) => s.id === 'complete');
    expect(resolveTutorialStepIndex(state, endTurnStepIdx)).toBe(completeIdx);
  });

  it('Smart Coach produces accurate, context-aware advice across all phases', () => {
    const botIds = new Set(['p2']);
    let state = createTutorialGame();
    const botRng = { rngState: 20261209 };

    // 1. Pick die phase: gauge is 0, should recommend ★ die
    const pickAdvice = getLiveCoachAdvice(state, TUTORIAL_PLAYER_ID, botIds);
    expect(pickAdvice.phaseTag).toContain('选骰');
    expect(pickAdvice.headline).toContain('★');

    // Pick star + transmute die & let Bot pick
    const starDie = state.board.currentRoundDice.find((d) => {
      const f = d.faces[d.currentFaceIndex]!;
      return f.summonGauge > 0 && f.canTransmute && f.energies.length > 0;
    })!;
    state = (dispatch(state, { playerId: TUTORIAL_PLAYER_ID, type: 'PICK_DIE', dieId: starDie.id }) as { ok: true; state: typeof state }).state;
    state = (dispatch(state, pickRandomBotCommand(state, botRng)) as { ok: true; state: typeof state }).state;

    // 2. Player turn before clicking ★: should prioritize USE_DIE_STAR
    const starAdvice = getLiveCoachAdvice(state, TUTORIAL_PLAYER_ID, botIds);
    expect(starAdvice.headline).toContain('★');
    expect(starAdvice.suggestions.some((s) => s.highlightTarget === 'die-actions')).toBe(true);

    // Click ★
    state = (dispatch(state, { playerId: TUTORIAL_PLAYER_ID, type: 'USE_DIE_STAR' }) as { ok: true; state: typeof state }).state;

    // 3. After ★: #07 Temporal Boots is summonable -> should suggest summoning it
    const summonAdvice = getLiveCoachAdvice(state, TUTORIAL_PLAYER_ID, botIds);
    expect(summonAdvice.headline).toContain('可以召唤');
    expect(summonAdvice.suggestions.some((s) => s.text.includes('时光之靴'))).toBe(true);

    // Summon #07 -> Temporal shift interrupt advice
    const boots = state.players[0]!.hand.find((c) => c.cardId === 7)!;
    state = (dispatch(state, { playerId: TUTORIAL_PLAYER_ID, type: 'SUMMON_CARD', cardInstanceId: boots.instanceId }) as { ok: true; state: typeof state }).state;
    const interruptAdvice = getLiveCoachAdvice(state, TUTORIAL_PLAYER_ID, botIds);
    expect(interruptAdvice.phaseTag).toContain('时光之靴');

    // Resolve interrupt -> End turn -> Bot's turn advice
    state = (dispatch(state, {
      playerId: TUTORIAL_PLAYER_ID,
      type: 'RESOLVE_INTERRUPT',
      interruptId: state.interruptStack[0]!.id,
      choice: { delta: 1 },
    }) as { ok: true; state: typeof state }).state;
    state = (dispatch(state, { playerId: TUTORIAL_PLAYER_ID, type: 'END_TURN' }) as { ok: true; state: typeof state }).state;

    const botTurnAdvice = getLiveCoachAdvice(state, TUTORIAL_PLAYER_ID, botIds);
    expect(botTurnAdvice.phaseTag).toContain('对手');
  });

  it('guides manual dice roll phase before picking in Smart Coach', () => {
    const botIds = new Set(['p2']);
    const { state } = createInitialGameState({
      config: {
        playerCount: 2,
        difficulty: 'APPRENTICE',
        useBgaBalanceErrata: true,
        finiteEnergyPool: true,
        manualDiceRoll: true,
        seed: TUTORIAL_SEED,
      },
      players: [
        { id: TUTORIAL_PLAYER_ID, name: '你（魔法学徒）', presetDeckIndex: 0 },
        { id: 'p2', name: '教学导师 Bot', presetDeckIndex: 1 },
      ],
      initialFirstPlayerIndex: 0,
    });

    expect(state.phase).toBe('ROUND_ROLL_DICE');
    const rollAdvice = getLiveCoachAdvice(state, TUTORIAL_PLAYER_ID, botIds);
    expect(rollAdvice.phaseTag).toContain('掷骰');
    expect(rollAdvice.suggestions.some((s) => s.highlightTarget === 'dice-stage')).toBe(true);

    const rolled = dispatch(state, { playerId: TUTORIAL_PLAYER_ID, type: 'ROLL_SEASON_DICE' });
    expect(rolled.ok).toBe(true);
    if (!rolled.ok) return;
    expect(rolled.state.phase).toBe('ROUND_PICK_DICE');
  });
});
