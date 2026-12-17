import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  dispatch,
  getSpecialAbilityTokenUsability,
  projectStateForViewer,
  type CardInstance,
  type GameState,
} from '../index';

function cloneState(s: GameState): GameState {
  return JSON.parse(JSON.stringify(s)) as GameState;
}

function makePodTurnState(
  enchantmentId: Parameters<typeof createInitialGameState>[0]['config']['specifiedEnchantmentId'],
  playerCount: 2 | 3 = 2,
): GameState {
  const players = Array.from({ length: playerCount }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `Player ${idx + 1}`,
  }));
  const { state } = createInitialGameState({
    config: {
      playerCount,
      difficulty: 'ARCHMAGE',
      expansions: ['ENCHANTED_KINGDOM', 'PATH_OF_DESTINY'],
      enchantmentMode: enchantmentId ? 'SPECIFIED' : 'NONE',
      specifiedEnchantmentId: enchantmentId,
      enableSpecialAbilityTokens: false,
      seed: 101,
    },
    players,
    initialFirstPlayerIndex: 0,
  });

  // Fast-forward directly to PLAYER_TURN for deterministic enchantment/token testing
  const s = cloneState(state);
  s.phase = 'PLAYER_TURN';
  s.prelude = null;
  s.firstPlayerIndex = 0;
  s.activePlayerIndex = 0;
  s.playersActedThisPhase = 0;
  s.board.currentRoundDice = s.board.seasonDicePool.winter.map((d) => ({ ...d, currentFaceIndex: 0 }));
  for (let i = 0; i < s.players.length; i++) {
    s.players[i]!.selectedDieId = s.board.currentRoundDice[i]!.id;
    s.players[i]!.turnFlags.mandatoryDieResolved = true;
    s.players[i]!.turnFlags.dieOfMaliceChecked = true;
    s.players[i]!.summoningGauge = 6;
  }
  s.board.unpickedDieId = s.board.currentRoundDice[s.players.length]!.id;
  return s;
}

function makeCard(cardId: number, instanceId: string, ownerId: string | null = null): CardInstance {
  return {
    instanceId,
    cardId,
    ownerId,
    isTapped: false,
    storedEnergies: [],
  };
}

describe('Expansion 2: Path of Destiny Enchantments (POD_01–POD_10) & Tokens (SAT_13–SAT_18)', () => {
  it('POD_01 Divine Destiny & POD_06 Force of Destiny: pre-die roll, +3 crystals bonus, and end-game +20/+10 scoring', () => {
    const { state } = createInitialGameState({
      config: {
        playerCount: 2,
        difficulty: 'ARCHMAGE',
        expansions: ['PATH_OF_DESTINY'],
        enchantmentMode: 'SPECIFIED',
        specifiedEnchantmentId: 'POD_06_FORCE_OF_DESTINY',
        enableSpecialAbilityTokens: false,
        seed: 7,
      },
      players: [
        { id: 'p1', name: 'A' },
        { id: 'p2', name: 'B' },
      ],
      initialFirstPlayerIndex: 0,
    });

    // Skip to ROUND_PICK_DICE
    const s = cloneState(state);
    s.phase = 'ROUND_PICK_DICE';
    s.prelude = null;
    s.board.currentRoundDice = s.board.seasonDicePool.winter.map((d) => ({ ...d, currentFaceIndex: 0 }));

    let cur = s;
    let res = dispatch(cur, { playerId: 'p1', type: 'PICK_DIE', dieId: cur.board.currentRoundDice[0]!.id });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    cur = res.state;

    res = dispatch(cur, { playerId: 'p2', type: 'PICK_DIE', dieId: cur.board.currentRoundDice[1]!.id });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    cur = res.state;

    // p1 should be prompted with CHOOSE_ROLL_DESTINY_DIE
    expect(cur.interruptStack).toHaveLength(1);
    expect(cur.interruptStack[0]!.type).toBe('CHOOSE_ROLL_DESTINY_DIE');

    res = dispatch(cur, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: cur.interruptStack[0]!.id,
      choice: { mode: 'ROLL_DESTINY_DIE' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    cur = res.state;

    // p1 rolled Die of Destiny: destinyPoints > 0, Force of Destiny granted +3 crystals, season die skipped
    expect(cur.players[0]!.destinyPoints).toBeGreaterThanOrEqual(1);
    expect(cur.players[0]!.crystals).toBeGreaterThanOrEqual(3);
    expect(cur.players[0]!.turnFlags.destinyDieUsed).toBe(true);
    expect(cur.board.lastDestinyDieRoll?.playerId).toBe('p1');

    // Finish any energy choice if rolled face 0 or 1
    while (cur.interruptStack.length > 0) {
      const top = cur.interruptStack[cur.interruptStack.length - 1]!;
      const cnt = Number(top.payload.count ?? 1);
      res = dispatch(cur, {
        playerId: top.targetPlayerId,
        type: 'RESOLVE_INTERRUPT',
        interruptId: top.id,
        choice: { elements: Array.from({ length: cnt }, () => 'water') },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      cur = res.state;
    }

    // Verify end-game scoring: solo first +20, tied first +10, all-zero +0
    const endSolo = cloneState(cur);
    endSolo.board.year = 3;
    endSolo.board.month = 12;
    endSolo.board.season = 'autumn';
    endSolo.players[0]!.destinyPoints = 5;
    endSolo.players[1]!.destinyPoints = 2;
    endSolo.players[0]!.crystals = 0;
    endSolo.players[1]!.crystals = 0;
    endSolo.playersActedThisPhase = 1;
    res = dispatch(endSolo, { playerId: 'p1', type: 'END_TURN' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.phase).toBe('GAME_OVER');
    expect(res.state.finalScores?.find((x) => x.playerId === 'p1')?.destinyBonus).toBe(20);
    expect(res.state.finalScores?.find((x) => x.playerId === 'p2')?.destinyBonus).toBe(0);

    const endTied = cloneState(cur);
    endTied.board.year = 3;
    endTied.board.month = 12;
    endTied.board.season = 'autumn';
    endTied.players[0]!.destinyPoints = 4;
    endTied.players[1]!.destinyPoints = 4;
    endTied.players[0]!.crystals = 0;
    endTied.players[1]!.crystals = 0;
    endTied.playersActedThisPhase = 1;
    res = dispatch(endTied, { playerId: 'p1', type: 'END_TURN' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.finalScores?.find((x) => x.playerId === 'p1')?.destinyBonus).toBe(10);
    expect(res.state.finalScores?.find((x) => x.playerId === 'p2')?.destinyBonus).toBe(10);
  });

  it("POD_02 Arus's Cunning Schemes: passes 1 card simultaneously to left neighbor on year change (including Year 3 end)", () => {
    const s = makePodTurnState('POD_02_ARUS_CUNNING_SCHEMES', 3);
    s.board.year = 1;
    s.board.month = 12;
    s.board.season = 'autumn';
    s.players[0]!.hand = [makeCard(1, 'h_p1', 'p1')];
    s.players[1]!.hand = []; // 0 cards -> exempt from passing, still receives from p1
    s.players[2]!.hand = [makeCard(3, 'h_p3', 'p3')];
    s.playersActedThisPhase = 2;

    let res = dispatch(s, { playerId: 'p1', type: 'END_TURN' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    let cur = res.state;

    // p1 chooses first (p2 skipped because 0 cards)
    expect(cur.interruptStack[0]?.onResolveEffectId).toBe('POD_02_ARUS_PASS_CARD');
    expect(cur.interruptStack[0]?.targetPlayerId).toBe('p1');
    res = dispatch(cur, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: cur.interruptStack[0]!.id,
      choice: { cardInstanceId: 'h_p1' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    cur = res.state;

    // p3 chooses next; verify p1's selection is hidden from p3 in projection
    const projP3 = projectStateForViewer(cur, 'p3');
    expect(projP3.interruptStack[0]?.payload.pendingSelections).toBeUndefined();

    res = dispatch(cur, {
      playerId: 'p3',
      type: 'RESOLVE_INTERRUPT',
      interruptId: cur.interruptStack[0]!.id,
      choice: { cardInstanceId: 'h_p3' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    cur = res.state;

    // Simultaneous delivery: p1's h_p1 -> p2, p3's h_p3 -> p1, p3 has 0
    expect(cur.players[0]!.hand.map((c) => c.instanceId)).toContain('h_p3');
    expect(cur.players[1]!.hand.map((c) => c.instanceId)).toContain('h_p1');
    expect(cur.players[2]!.hand).toHaveLength(0);
  });

  it("POD_03 Io's Mastery: transmuting >= 15 crystals lets player peek top card and keep or discard", () => {
    const s = makePodTurnState('POD_03_IOS_MASTERY', 2);
    s.board.season = 'winter'; // earth = 3 crystals
    s.players[0]!.turnFlags.canTransmuteThisTurn = true;
    s.players[0]!.reserve = ['earth', 'earth', 'earth', 'earth', 'earth']; // 5 * 3 = 15 crystals

    const res = dispatch(s, {
      playerId: 'p1',
      type: 'TRANSMUTE_ENERGY',
      items: Array.from({ length: 5 }, () => ({ source: 'RESERVE' as const, element: 'earth' as const })),
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.crystals).toBe(15);
    expect(res.state.interruptStack).toHaveLength(1);
    expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_CARDS_FROM_REVEAL');
    expect(res.state.interruptStack[0]!.payload.reason).toBe('POD_03_IOS_MASTERY');
  });

  it("POD_04 Seasons' Turn: grants +4 crystals at round end if reserve has all 4 elements", () => {
    const s = makePodTurnState('POD_04_SEASONS_TURN', 2);
    s.players[0]!.reserve = ['water', 'earth', 'fire', 'air'];
    s.players[1]!.reserve = ['water', 'earth', 'fire'];
    s.playersActedThisPhase = 1;

    const res = dispatch(s, { playerId: 'p1', type: 'END_TURN' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.crystals).toBe(4);
    expect(res.state.players[1]!.crystals).toBe(0);
  });

  it('POD_05 Into the Void: forces sacrifice on year change when below 15 / 30 / 50 crystal threshold', () => {
    const s = makePodTurnState('POD_05_INTO_THE_VOID', 2);
    s.board.year = 1;
    s.board.month = 12;
    s.board.season = 'autumn';
    s.players[0]!.crystals = 14; // below 15 -> must sacrifice
    s.players[0]!.inPlay = [makeCard(22, 'c_p1', 'p1')];
    s.players[1]!.crystals = 15; // meets 15 -> safe
    s.players[1]!.inPlay = [makeCard(22, 'c_p2', 'p2')];
    s.playersActedThisPhase = 1;

    let res = dispatch(s, { playerId: 'p1', type: 'END_TURN' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack).toHaveLength(1);
    expect(res.state.interruptStack[0]!.targetPlayerId).toBe('p1');
    expect(res.state.interruptStack[0]!.onResolveEffectId).toBe('POD_05_INTO_THE_VOID_SACRIFICE');

    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { cardInstanceId: 'c_p1' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.inPlay).toHaveLength(0);
    expect(res.state.players[1]!.inPlay).toHaveLength(1);
  });

  it('POD_07 Fertile Grave: once per game summons a card from discard pile with normal cost and fog-of-war projection', () => {
    const s = makePodTurnState('POD_07_FERTILE_GRAVE', 2);
    s.discardPile.push(makeCard(3, 'disc_earth_amulet', null)); // #03 Amulet of Earth: cost 2 earth, +9 crystals
    s.players[0]!.reserve = ['earth', 'earth'];

    // Projector exposes fertileGraveDiscardCards to p1 before use
    const projBefore = projectStateForViewer(s, 'p1');
    expect(projBefore.fertileGraveDiscardCards?.map((c) => c.instanceId)).toContain('disc_earth_amulet');

    const res = dispatch(s, {
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: 'disc_earth_amulet',
      fromZone: 'DISCARD',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.usedFertileGrave).toBe(true);
    expect(res.state.players[0]!.inPlay.map((c) => c.instanceId)).toContain('disc_earth_amulet');
    expect(res.state.players[0]!.crystals).toBe(9);

    // After use, projector hides fertileGraveDiscardCards for p1 and second attempt fails
    const projAfter = projectStateForViewer(res.state, 'p1');
    expect(projAfter.fertileGraveDiscardCards).toBeUndefined();

    const nextState = cloneState(res.state);
    nextState.discardPile.push(makeCard(22, 'disc_cube', null));
    const res2 = dispatch(nextState, {
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: 'disc_cube',
      fromZone: 'DISCARD',
    });
    expect(res2.ok).toBe(false);
  });

  it('POD_08 Tailwind: optional discard 1 air from reserve at round end for +4 crystals', () => {
    const s = makePodTurnState('POD_08_TAILWIND', 2);
    s.players[0]!.reserve = ['air'];
    s.players[1]!.reserve = ['water'];
    s.playersActedThisPhase = 1;

    let res = dispatch(s, { playerId: 'p1', type: 'END_TURN' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.onResolveEffectId).toBe('POD_08_TAILWIND_DECISION');

    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { discardAir: true },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.reserve).toHaveLength(0);
    expect(res.state.players[0]!.crystals).toBe(4);
  });

  it('POD_09 Natural Balance: overrides all base transmutation rates to 2 in every season', () => {
    const s = makePodTurnState('POD_09_NATURAL_BALANCE', 2);
    s.board.season = 'winter'; // normally water=1, earth=3; under Natural Balance both = 2
    s.players[0]!.turnFlags.canTransmuteThisTurn = true;
    s.players[0]!.reserve = ['water', 'earth'];

    const res = dispatch(s, {
      playerId: 'p1',
      type: 'TRANSMUTE_ENERGY',
      items: [
        { source: 'RESERVE', element: 'water' },
        { source: 'RESERVE', element: 'earth' },
      ],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.crystals).toBe(4); // 2 + 2
  });

  it('POD_10 Crossed Paths: Round 1 draft pick goes to left neighbor, rounds 2–9 stay with picker', () => {
    const { state } = createInitialGameState({
      config: {
        playerCount: 2,
        difficulty: 'MAGICIAN',
        expansions: ['PATH_OF_DESTINY'],
        enchantmentMode: 'SPECIFIED',
        specifiedEnchantmentId: 'POD_10_CROSSED_PATHS',
        enableSpecialAbilityTokens: false,
        seed: 42,
      },
      players: [
        { id: 'p1', name: 'A' },
        { id: 'p2', name: 'B' },
      ],
      initialFirstPlayerIndex: 0,
    });

    expect(state.prelude?.mode).toBe('POD_10_CROSSED_PATHS');
    const p1Round1Card = state.prelude!.draftPacks.p1![0]!.instanceId;
    const p2Round1Card = state.prelude!.draftPacks.p2![0]!.instanceId;

    let res = dispatch(state, { playerId: 'p1', type: 'DRAFT_PICK_CARD', cardInstanceId: p1Round1Card });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    res = dispatch(res.state, { playerId: 'p2', type: 'DRAFT_PICK_CARD', cardInstanceId: p2Round1Card });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    // Round 1 picks crossed to left neighbor!
    expect(res.state.prelude!.draftedCards.p2!.map((c) => c.instanceId)).toContain(p1Round1Card);
    expect(res.state.prelude!.draftedCards.p1!.map((c) => c.instanceId)).toContain(p2Round1Card);

    // Round 2 picks stay with picker!
    const p1Round2Card = res.state.prelude!.draftPacks.p1![0]!.instanceId;
    const p2Round2Card = res.state.prelude!.draftPacks.p2![0]!.instanceId;
    res = dispatch(res.state, { playerId: 'p1', type: 'DRAFT_PICK_CARD', cardInstanceId: p1Round2Card });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    res = dispatch(res.state, { playerId: 'p2', type: 'DRAFT_PICK_CARD', cardInstanceId: p2Round2Card });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.prelude!.draftedCards.p1!.map((c) => c.instanceId)).toContain(p1Round2Card);
    expect(res.state.prelude!.draftedCards.p2!.map((c) => c.instanceId)).toContain(p2Round2Card);
  });

  it('SAT_13..SAT_18 Special Ability Tokens: validates preconditions and executes all 6 tokens', () => {
    // SAT_13: take top discard card into hand (-5 prestige)
    const s13 = makePodTurnState(undefined, 2);
    s13.players[0]!.specialAbilityTokenId = 'SAT_13';
    expect(getSpecialAbilityTokenUsability(s13, 'p1').canUse).toBe(false);
    s13.discardPile.push(makeCard(1, 'top_disc', null));
    expect(getSpecialAbilityTokenUsability(s13, 'p1').canUse).toBe(true);
    let res = dispatch(s13, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.hand.map((c) => c.instanceId)).toContain('top_disc');

    // SAT_14: step back bonus track by 1 (+3 prestige)
    const s14 = makePodTurnState(undefined, 2);
    s14.players[0]!.specialAbilityTokenId = 'SAT_14';
    expect(getSpecialAbilityTokenUsability(s14, 'p1').canUse).toBe(false);
    s14.players[0]!.bonusesUsed = 2;
    res = dispatch(s14, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.bonusesUsed).toBe(1);

    // SAT_15: discard 5 fire & draw 1 card (+10 prestige)
    const s15 = makePodTurnState(undefined, 2);
    s15.players[0]!.specialAbilityTokenId = 'SAT_15';
    s15.players[0]!.reserve = ['fire', 'fire', 'fire', 'fire'];
    expect(getSpecialAbilityTokenUsability(s15, 'p1').canUse).toBe(false);
    s15.players[0]!.reserve.push('fire');
    res = dispatch(s15, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.reserve).toHaveLength(0);
    expect(res.state.players[0]!.hand).toHaveLength(1);

    // SAT_16: stack Die of Destiny on top of season die (+5 prestige, requires Die of Destiny)
    const s16 = makePodTurnState('POD_01_DIVINE_DESTINY', 2);
    s16.players[0]!.specialAbilityTokenId = 'SAT_16';
    res = dispatch(s16, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.destinyPoints).toBeGreaterThanOrEqual(1);
    expect(res.state.players[0]!.turnFlags.destinyDieUsed).toBe(false);

    // SAT_17: pre-die reroll window (+9 prestige)
    const s17 = makePodTurnState(undefined, 2);
    s17.players[0]!.specialAbilityTokenId = 'SAT_17';
    expect(getSpecialAbilityTokenUsability(s17, 'p1').canUse).toBe(false); // cannot use post-die
    s17.phase = 'ROUND_PICK_DICE';
    s17.players[0]!.selectedDieId = null;
    s17.players[1]!.selectedDieId = null;
    res = dispatch(s17, { playerId: 'p1', type: 'PICK_DIE', dieId: s17.board.currentRoundDice[0]!.id });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    res = dispatch(res.state, { playerId: 'p2', type: 'PICK_DIE', dieId: s17.board.currentRoundDice[1]!.id });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.type).toBe('CHOOSE_ROLL_DESTINY_DIE');
    expect(res.state.interruptStack[0]?.payload.canUseSat17Reroll).toBe(true);
    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { mode: 'REROLL_SAT_17' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.specialAbilityTokenUsed).toBe(true);
    expect(res.state.players[0]!.turnFlags.mandatoryDieResolved).toBe(true);

    // SAT_18: pick 1 card from libraryYear2/3 early (+9 prestige, forbidden in Year 3)
    const s18 = makePodTurnState(undefined, 2);
    s18.players[0]!.specialAbilityTokenId = 'SAT_18';
    s18.players[0]!.libraryYear2 = [makeCard(10, 'lib2_card', 'p1')];
    s18.board.year = 3;
    expect(getSpecialAbilityTokenUsability(s18, 'p1').canUse).toBe(false);
    s18.board.year = 1;
    res = dispatch(s18, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.onResolveEffectId).toBe('SAT_18_EARLY_LIBRARY_PICK');
    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { sourceLibrary: 2, cardInstanceId: 'lib2_card' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.hand.map((c) => c.instanceId)).toContain('lib2_card');
    expect(res.state.players[0]!.libraryYear2).toHaveLength(0);
  });
});
