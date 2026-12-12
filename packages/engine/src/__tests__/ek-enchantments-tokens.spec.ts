import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  dispatch,
  finalizeGameScoring,
  projectEventsForViewer,
  projectStateForViewer,
  type CardInstance,
  type GameState,
} from '../index';
import type { EnchantmentId, SpecialAbilityTokenId } from '@seasons/game-data';
import { produce } from 'immer';

function makeEKGame(overrides?: {
  playerCount?: 2 | 3 | 4;
  enchantmentMode?: 'NONE' | 'RANDOM' | 'SPECIFIED';
  specifiedEnchantmentId?: EnchantmentId;
  enableSpecialAbilityTokens?: boolean;
  seed?: number;
}) {
  const playerCount = overrides?.playerCount ?? 2;
  const players = Array.from({ length: playerCount }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `Player ${idx + 1}`,
  }));
  return createInitialGameState({
    config: {
      playerCount,
      difficulty: 'ARCHMAGE',
      expansions: ['ENCHANTED_KINGDOM'],
      enchantmentMode: overrides?.enchantmentMode ?? 'NONE',
      specifiedEnchantmentId: overrides?.specifiedEnchantmentId,
      enableSpecialAbilityTokens: overrides?.enableSpecialAbilityTokens ?? false,
      seed: overrides?.seed ?? 42,
    },
    players,
    initialFirstPlayerIndex: 0,
  });
}

function makeReadyTurnState(overrides?: {
  enchantmentId?: EnchantmentId | null;
  tokenP1?: SpecialAbilityTokenId | null;
  tokenP2?: SpecialAbilityTokenId | null;
}): GameState {
  const { state } = makeEKGame({
    enchantmentMode: overrides?.enchantmentId ? 'SPECIFIED' : 'NONE',
    specifiedEnchantmentId: overrides?.enchantmentId ?? undefined,
    enableSpecialAbilityTokens: false,
  });

  return produce(state, (draft) => {
    draft.phase = 'PLAYER_TURN';
    draft.prelude = null;
    draft.firstPlayerIndex = 0;
    draft.activePlayerIndex = 0;
    draft.playersActedThisPhase = 0;
    const die1 = { ...draft.board.seasonDicePool.winter[0]!, currentFaceIndex: 0 };
    const die2 = { ...draft.board.seasonDicePool.winter[1]!, currentFaceIndex: 0 };
    const die3 = { ...draft.board.seasonDicePool.winter[2]!, currentFaceIndex: 0 };
    draft.board.currentRoundDice = [die1, die2, die3];
    draft.board.unpickedDieId = die3.id;
    draft.players[0]!.selectedDieId = die1.id;
    draft.players[1]!.selectedDieId = die2.id;
    draft.players[0]!.turnFlags.mandatoryDieResolved = true;
    draft.players[0]!.turnFlags.dieOfMaliceChecked = true;
    draft.players[0]!.summoningGauge = 6;
    draft.players[1]!.summoningGauge = 6;
    draft.players[0]!.specialAbilityTokenId = overrides?.tokenP1 ?? null;
    draft.players[1]!.specialAbilityTokenId = overrides?.tokenP2 ?? null;
  });
}

function makeCard(cardId: number, instanceId: string, ownerId: string | null = null): CardInstance {
  return { instanceId, cardId, ownerId, isTapped: false, storedEnergies: [] };
}

describe('E1-M3: Enchanted Kingdom 10 Enchantments & 12 Special Ability Tokens', () => {
  it('initializes 140-card pool and 20-per-element stockpile when Enchanted Kingdom is enabled', () => {
    const { state } = makeEKGame({
      enchantmentMode: 'SPECIFIED',
      specifiedEnchantmentId: 'EK_07_IOS_BOUNTY',
      enableSpecialAbilityTokens: true,
    });
    expect(state.energyStockpile).toEqual({ water: 20, earth: 20, fire: 20, air: 20 });
    expect(state.board.activeEnchantmentId).toBe('EK_07_IOS_BOUNTY');
    // 140 total: 2 * 9 in draft packs + 122 in drawPile
    const totalCards =
      state.drawPile.length +
      state.players.reduce((s, p) => s + (state.prelude?.draftPacks[p.id]?.length ?? 0), 0);
    expect(totalCards).toBe(140);
    // Each player got 3 distinct special ability token candidates
    expect(state.players[0]!.specialAbilityCandidates).toHaveLength(3);
    expect(state.players[1]!.specialAbilityCandidates).toHaveLength(3);
    expect(
      new Set([
        ...state.players[0]!.specialAbilityCandidates,
        ...state.players[1]!.specialAbilityCandidates,
      ]).size,
    ).toBe(6);
  });

  it('EK_01 Elemental Construction: 18-choose-9 simultaneous build, unselected reshuffled into drawPile, then 3+3+3 + token pick', () => {
    let { state } = makeEKGame({
      enchantmentMode: 'SPECIFIED',
      specifiedEnchantmentId: 'EK_01_ELEMENTAL_CONSTRUCTION',
      enableSpecialAbilityTokens: true,
    });
    expect(state.prelude?.mode).toBe('EK_01_SELECT_9_OF_18');
    expect(state.prelude?.draftPacks.p1).toHaveLength(18);
    expect(state.prelude?.draftPacks.p2).toHaveLength(18);

    // Fog-of-war: p1 sees own 3 candidates, p2's candidates hidden
    const projP1 = projectStateForViewer(state, 'p1');
    expect(projP1.players[0]!.specialAbilityCandidates).toHaveLength(3);
    expect(projP1.players[1]!.specialAbilityCandidates).toBeNull();

    const p1Pick = state.prelude!.draftPacks.p1!.slice(0, 9).map((c) => c.instanceId);
    const p2Pick = state.prelude!.draftPacks.p2!.slice(0, 9).map((c) => c.instanceId);

    let r = dispatch(state, {
      playerId: 'p1',
      type: 'ELEMENTAL_CONSTRUCTION_SUBMIT',
      selectedCardInstanceIds: p1Pick,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    state = r.state;
    expect(state.phase).toBe('PRELUDE_DRAFT');

    r = dispatch(state, {
      playerId: 'p2',
      type: 'ELEMENTAL_CONSTRUCTION_SUBMIT',
      selectedCardInstanceIds: p2Pick,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    state = r.state;
    expect(state.phase).toBe('PRELUDE_SPLIT');
    expect(state.prelude?.draftedCards.p1).toHaveLength(9);
    // 140 - 18 kept = 122 in drawPile
    expect(state.drawPile).toHaveLength(122);

    // Submit 3+3+3 splits
    for (const pid of ['p1', 'p2']) {
      const ids = state.prelude!.draftedCards[pid]!.map((c) => c.instanceId);
      const splitRes = dispatch(state, {
        playerId: pid,
        type: 'SPLIT_LIBRARIES',
        year1: ids.slice(0, 3),
        year2: ids.slice(3, 6),
        year3: ids.slice(6, 9),
      });
      expect(splitRes.ok).toBe(true);
      if (!splitRes.ok) return;
      state = splitRes.state;
    }

    expect(state.phase).toBe('PRELUDE_TOKEN_PICK');
    const t1 = state.players[0]!.specialAbilityCandidates[0]!;
    const t2 = state.players[1]!.specialAbilityCandidates[1]!;

    r = dispatch(state, { playerId: 'p1', type: 'PICK_SPECIAL_ABILITY_TOKEN', tokenId: t1 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    state = r.state;
    // Before reveal, p2 cannot see p1's chosen token
    const projP2Mid = projectStateForViewer(state, 'p2');
    expect(projP2Mid.prelude?.tokenPickLockedByPlayer.p1).toBe(true);
    expect(projP2Mid.players[0]!.specialAbilityTokenId).toBeNull();

    r = dispatch(state, { playerId: 'p2', type: 'PICK_SPECIAL_ABILITY_TOKEN', tokenId: t2 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    state = r.state;
    expect(state.phase).toBe('ROUND_PICK_DICE');
    expect(state.players[0]!.specialAbilityTokenId).toBe(t1);
    expect(state.players[1]!.specialAbilityTokenId).toBe(t2);
    expect(state.players[0]!.specialAbilityCandidates).toEqual([]);
  });

  it('EK_02 Extended Experience: 12-card draft and 4+4+4 library split', () => {
    let { state } = makeEKGame({
      enchantmentMode: 'SPECIFIED',
      specifiedEnchantmentId: 'EK_02_EXTENDED_EXPERIENCE',
    });
    expect(state.prelude?.mode).toBe('EK_02_DRAFT_12');
    expect(state.prelude?.splitSize).toBe(4);
    expect(state.prelude?.draftPacks.p1).toHaveLength(12);

    while (state.phase === 'PRELUDE_DRAFT') {
      for (const p of state.players) {
        const card = state.prelude!.draftPacks[p.id]![0]!;
        const r = dispatch(state, {
          playerId: p.id,
          type: 'DRAFT_PICK_CARD',
          cardInstanceId: card.instanceId,
        });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        state = r.state;
      }
    }

    expect(state.phase).toBe('PRELUDE_SPLIT');
    expect(state.prelude?.draftedCards.p1).toHaveLength(12);

    // Reject 3+3+3 under EK_02
    const p1Ids = state.prelude!.draftedCards.p1!.map((c) => c.instanceId);
    const badSplit = dispatch(state, {
      playerId: 'p1',
      type: 'SPLIT_LIBRARIES',
      year1: p1Ids.slice(0, 3),
      year2: p1Ids.slice(3, 6),
      year3: p1Ids.slice(6, 9),
    });
    expect(badSplit.ok).toBe(false);

    // Accept 4+4+4
    for (const p of state.players) {
      const ids = state.prelude!.draftedCards[p.id]!.map((c) => c.instanceId);
      const r = dispatch(state, {
        playerId: p.id,
        type: 'SPLIT_LIBRARIES',
        year1: ids.slice(0, 4),
        year2: ids.slice(4, 8),
        year3: ids.slice(8, 12),
      });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      state = r.state;
    }
    expect(state.phase).toBe('ROUND_PICK_DICE');
    expect(state.players[0]!.hand).toHaveLength(4);
    expect(state.players[0]!.libraryYear2).toHaveLength(4);
    expect(state.players[0]!.libraryYear3).toHaveLength(4);
  });

  it('EK_03 Natural Selection: deal 11 -> discard 1 -> 10-card draft -> discard 1 -> 3+3+3', () => {
    let { state } = makeEKGame({
      enchantmentMode: 'SPECIFIED',
      specifiedEnchantmentId: 'EK_03_NATURAL_SELECTION',
    });
    expect(state.prelude?.naturalSelectionStage).toBe('INITIAL_DISCARD_1');
    expect(state.prelude?.draftPacks.p1).toHaveLength(11);

    // Stage 1: initial discard 1
    for (const p of state.players) {
      const r = dispatch(state, {
        playerId: p.id,
        type: 'DRAFT_PICK_CARD',
        cardInstanceId: state.prelude!.draftPacks[p.id]![0]!.instanceId,
      });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      state = r.state;
    }
    expect(state.discardPile).toHaveLength(2);
    expect(state.prelude?.naturalSelectionStage).toBe('DRAFT_10');
    expect(state.prelude?.draftPacks.p1).toHaveLength(10);

    // Stage 2: 10-card draft (9 rounds + auto 10th)
    while (state.prelude?.naturalSelectionStage === 'DRAFT_10') {
      for (const p of state.players) {
        const r = dispatch(state, {
          playerId: p.id,
          type: 'DRAFT_PICK_CARD',
          cardInstanceId: state.prelude!.draftPacks[p.id]![0]!.instanceId,
        });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        state = r.state;
      }
    }
    expect(state.prelude?.naturalSelectionStage).toBe('FINAL_DISCARD_1');
    expect(state.prelude?.draftedCards.p1).toHaveLength(10);

    // Stage 3: discard 1 of 10 drafted
    for (const p of state.players) {
      const r = dispatch(state, {
        playerId: p.id,
        type: 'DRAFT_PICK_CARD',
        cardInstanceId: state.prelude!.draftedCards[p.id]![0]!.instanceId,
      });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      state = r.state;
    }
    expect(state.phase).toBe('PRELUDE_SPLIT');
    expect(state.prelude?.draftedCards.p1).toHaveLength(9);
    expect(state.discardPile).toHaveLength(4);
  });

  it('EK_04 Entangling Roots: limits normal hand summons to 1 per turn', () => {
    let state = makeReadyTurnState({ enchantmentId: 'EK_04_ENTANGLING_ROOTS' });
    state = produce(state, (d) => {
      d.players[0]!.hand = [makeCard(66, 't1', 'p1'), makeCard(66, 't2', 'p1')];
    });
    const r1 = dispatch(state, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 't1' });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    const r2 = dispatch(r1.state, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 't2' });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.errorCode).toBe('CARD_CONDITION_NOT_MET');
  });

  it('EK_05 Nature Spirit: adds 1 any-energy cost (reducible by #20 Hand of Fortune when original >= 2)', () => {
    let state = makeReadyTurnState({ enchantmentId: 'EK_05_NATURE_SPIRIT' });
    state = produce(state, (d) => {
      // #66 Arcane Telescope is 0-cost normally -> under EK_05 requires 1 any energy
      d.players[0]!.hand = [makeCard(66, 't0', 'p1'), makeCard(63, 's1', 'p1')];
      d.players[0]!.reserve = [];
    });

    // 0 energy -> cannot summon 0-cost card under EK_05
    expect(
      dispatch(state, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 't0' }).ok,
    ).toBe(false);

    // Give 1 fire + #20 Hand of Fortune -> 0-cost card still costs 1 (min 1 clamp!),
    // while #63 (1 air + 1 any = 2) can be reduced by Hand of Fortune to 1 air!
    state = produce(state, (d) => {
      d.players[0]!.inPlay = [makeCard(20, 'hof', 'p1')];
      d.players[0]!.reserve = ['fire'];
    });
    const r0 = dispatch(state, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 't0' });
    expect(r0.ok).toBe(true);
    if (!r0.ok) return;
    expect(r0.state.players[0]!.reserve).toEqual([]);

    // Now test 1-air card (#63) with Hand of Fortune + only 1 air in reserve -> succeeds!
    const state2 = produce(state, (d) => {
      d.players[0]!.reserve = ['air'];
    });
    const r1 = dispatch(state2, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 's1' });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.state.players[0]!.reserve).toEqual([]);
  });

  it("EK_06 Argos' Embrace: deducts 5 crystals on card added to hand, or forces discard/sacrifice if <= 4", () => {
    let state = makeReadyTurnState({
      enchantmentId: 'EK_06_ARGOS_EMBRACE',
      tokenP1: 'SAT_01',
    });
    state = produce(state, (d) => {
      d.players[0]!.crystals = 6;
      d.players[0]!.hand = [makeCard(3, 'h1', 'p1')];
    });
    // Use SAT_01 to draw 1 and keep it -> deducts 5 crystals (6 -> 1)
    let r = dispatch(state, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const rev = r.state.interruptStack[0]!;
    const drawnId = (rev.payload.revealedCards as CardInstance[])[0]!.instanceId;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: rev.id,
      choice: { selectedInstanceIds: [drawnId] },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.crystals).toBe(1);
    expect(r.state.interruptStack).toHaveLength(0);

    // Now with only 1 crystal, draw via #23 Potion of Power -> forces discard/sacrifice interrupt
    const s2 = produce(r.state, (d) => {
      d.players[0]!.inPlay = [makeCard(23, 'pot23', 'p1')];
    });
    const r2 = dispatch(s2, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'pot23' });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.state.interruptStack[0]?.type).toBe('CHOOSE_DISCARD_HAND_CARD');
    expect(r2.state.interruptStack[0]?.payload.allowSacrificeInPlay).toBe(true);
  });

  it("EK_07 Io's Bounty & EK_08 Olaf's Knowledge", () => {
    let state = makeReadyTurnState({ enchantmentId: 'EK_07_IOS_BOUNTY' });
    state = produce(state, (d) => {
      d.board.season = 'winter'; // water rate = 1
      d.players[0]!.turnFlags.canTransmuteThisTurn = true;
      d.players[0]!.reserve = ['water', 'water'];
    });
    const r = dispatch(state, {
      playerId: 'p1',
      type: 'TRANSMUTE_ENERGY',
      items: [
        { source: 'RESERVE', element: 'water' },
        { source: 'RESERVE', element: 'water' },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 2 * (1 base + 1 Io's Bounty) = 4
    expect(r.state.players[0]!.crystals).toBe(4);

    // EK_08 Olaf's Knowledge unlocks 5th bonus action
    const sOlaf = makeReadyTurnState({ enchantmentId: 'EK_08_OLAFS_KNOWLEDGE' });
    const rOlaf = dispatch(sOlaf, {
      playerId: 'p1',
      type: 'USE_BONUS_ACTION',
      bonusType: 'OLAF_DRAW_CARD',
    });
    expect(rOlaf.ok).toBe(true);
    if (!rOlaf.ok) return;
    expect(rOlaf.state.players[0]!.bonusesUsed).toBe(1);
    expect(rOlaf.state.interruptStack[0]?.type).toBe('CHOOSE_CARDS_FROM_REVEAL');
  });

  it('EK_09 Drought: triggers once per year on Spring->Summer only for strict crystal leader (ties exempt)', () => {
    // Tied leaders -> exempt
    let tied = makeReadyTurnState({ enchantmentId: 'EK_09_DROUGHT', tokenP1: 'SAT_10' });
    tied = produce(tied, (d) => {
      d.board.month = 6;
      d.board.season = 'spring';
      d.players[0]!.crystals = 10;
      d.players[1]!.crystals = 10;
    });
    let r = dispatch(tied, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { delta: 2 },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.board.month).toBe(8);
    expect(r.state.interruptStack).toHaveLength(0);

    // Strict leader with card in play -> gets choice to reduce reserve or sacrifice
    let strict = produce(tied, (d) => {
      d.players[0]!.crystals = 15;
      d.players[0]!.inPlay = [makeCard(3, 'e1', 'p1')];
    });
    r = dispatch(strict, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { delta: 2 },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.interruptStack[0]?.onResolveEffectId).toBe('EK_09_DROUGHT_DECISION');

    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { mode: 'REDUCE_RESERVE' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.permanentReservePenalty).toBe(1);
  });

  it('EK_10 Vision of Destiny: exposes top 2 drawPile cards publicly and allows paying 5 crystals once/turn to discard top', () => {
    let state = makeReadyTurnState({ enchantmentId: 'EK_10_VISION_OF_DESTINY' });
    state = produce(state, (d) => {
      d.players[0]!.crystals = 10;
    });
    const topCard = state.drawPile[state.drawPile.length - 1]!;
    const secondCard = state.drawPile[state.drawPile.length - 2]!;

    const projSpec = projectStateForViewer(state, null);
    expect(projSpec.visibleTopDeckCards?.map((c) => c.instanceId)).toEqual([
      topCard.instanceId,
      secondCard.instanceId,
    ]);

    const r1 = dispatch(state, {
      playerId: 'p1',
      type: 'USE_ENCHANTMENT_ACTION',
      action: 'VISION_DISCARD_TOP',
    });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.state.players[0]!.crystals).toBe(5);
    expect(r1.state.discardPile[r1.state.discardPile.length - 1]!.instanceId).toBe(
      topCard.instanceId,
    );
    expect(r1.state.drawPile[r1.state.drawPile.length - 1]!.instanceId).toBe(
      secondCard.instanceId,
    );

    // Second time same turn rejected
    const r2 = dispatch(r1.state, {
      playerId: 'p1',
      type: 'USE_ENCHANTMENT_ACTION',
      action: 'VISION_DISCARD_TOP',
    });
    expect(r2.ok).toBe(false);
  });

  it('Special Ability Tokens SAT_04, SAT_05 (scoring), SAT_07, SAT_08, SAT_11 (private peek fog-of-war), SAT_12 (reorder top 3)', () => {
    // SAT_04 gauge -1 blocked if gauge == inPlay.length
    let s4 = makeReadyTurnState({ tokenP1: 'SAT_04' });
    s4 = produce(s4, (d) => {
      d.players[0]!.summoningGauge = 1;
      d.players[0]!.inPlay = [makeCard(3, 'c1', 'p1')];
    });
    expect(dispatch(s4, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' }).ok).toBe(false);

    // SAT_08 discard 4 water (+18 end game)
    let s8 = makeReadyTurnState({ tokenP1: 'SAT_08' });
    s8 = produce(s8, (d) => {
      d.players[0]!.reserve = ['water', 'water', 'water', 'water'];
    });
    const r8 = dispatch(s8, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(r8.ok).toBe(true);
    if (!r8.ok) return;
    expect(r8.state.players[0]!.reserve).toEqual([]);
    expect(r8.state.players[0]!.specialAbilityTokenUsed).toBe(true);

    // SAT_11 private peek opponent hands (Fog-of-War!)
    let s11 = makeReadyTurnState({ tokenP1: 'SAT_11' });
    s11 = produce(s11, (d) => {
      d.players[1]!.hand = [makeCard(56, 'opp_lantern', 'p2')];
    });
    const r11 = dispatch(s11, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(r11.ok).toBe(true);
    if (!r11.ok) return;
    expect(projectStateForViewer(r11.state, 'p1').players[0]!.privatePeek?.cards).toHaveLength(1);
    expect(projectStateForViewer(r11.state, 'p2').players[0]!.privatePeek).toBeNull();
    const evForP2 = projectEventsForViewer(r11.events, 'p2').find(
      (e) => e.type === 'PRIVATE_PEEK_CARDS',
    );
    expect(evForP2 && evForP2.type === 'PRIVATE_PEEK_CARDS' ? evForP2.cards : undefined).toBeUndefined();

    // SAT_12 reorder top 3
    const s12 = makeReadyTurnState({ tokenP1: 'SAT_12' });
    const top3Before = [
      s12.drawPile[s12.drawPile.length - 1]!.instanceId,
      s12.drawPile[s12.drawPile.length - 2]!.instanceId,
      s12.drawPile[s12.drawPile.length - 3]!.instanceId,
    ];
    let r12 = dispatch(s12, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(r12.ok).toBe(true);
    if (!r12.ok) return;
    // Reversed order: top3Before[2] becomes new top!
    r12 = dispatch(r12.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r12.state.interruptStack[0]!.id,
      choice: { orderedInstanceIds: [top3Before[2], top3Before[1], top3Before[0]] },
    });
    expect(r12.ok).toBe(true);
    if (!r12.ok) return;
    expect(r12.state.drawPile[r12.state.drawPile.length - 1]!.instanceId).toBe(top3Before[2]);
    expect(r12.state.drawPile[r12.state.drawPile.length - 3]!.instanceId).toBe(top3Before[0]);

    // SAT_05 permanent passive scoring (+3 per hand card instead of -5) + SAT_08 (+18)
    let scoreState = produce(r8.state, (d) => {
      d.players[1]!.specialAbilityTokenId = 'SAT_05';
      d.players[1]!.hand = [makeCard(1, 'h1', 'p2'), makeCard(2, 'h2', 'p2')];
    });
    scoreState = produce(scoreState, (d) => {
      finalizeGameScoring({
        state: d,
        config: d.config,
        events: [],
        getCardScript: () => ({}),
        markUndoUnsafe: () => {},
        pushInterrupt: () => {
          throw new Error('unexpected');
        },
        enqueueEvent: () => {},
        addEndGameBonus: () => {},
      });
    });
    const p1Score = scoreState.finalScores!.find((s) => s.playerId === 'p1')!;
    const p2Score = scoreState.finalScores!.find((s) => s.playerId === 'p2')!;
    expect(p1Score.specialAbilityBonus).toBe(18);
    expect(p2Score.handPenalty).toBe(0);
    expect(p2Score.specialAbilityBonus).toBe(6); // 2 * +3
    expect(p2Score.totalPrestige).toBe(6);
  });

  it('Code Review Regressions: EK_09 backward rewind & tie lock, Year-3 wrap-around rewind, EK_07 on #05/#26, EK_10 top-2 sync & peek FoW', () => {
    // 1. EK_09 Drought: Year 1 tie consumes Year 1 AND backward rewind Year 2 Winter -> Year 1 Autumn does NOT trigger Drought
    let sDrought = makeReadyTurnState({ enchantmentId: 'EK_09_DROUGHT', tokenP1: 'SAT_10' });
    sDrought = produce(sDrought, (d) => {
      d.board.year = 1;
      d.board.month = 6;
      d.board.season = 'spring';
      d.players[0]!.crystals = 10;
      d.players[1]!.crystals = 10;
    });
    let r = dispatch(sDrought, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { delta: 2 },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.interruptStack).toHaveLength(0);
    expect(r.state.board.droughtTriggeredYears).toContain(1);

    // Backward rewind from Year 2 Month 1 (Winter) -> Year 1 Month 11 (Autumn) with solo leader must NOT trigger Drought
    let sRewind = makeReadyTurnState({ enchantmentId: 'EK_09_DROUGHT', tokenP1: 'SAT_10' });
    sRewind = produce(sRewind, (d) => {
      d.board.year = 2;
      d.board.month = 1;
      d.board.season = 'winter';
      d.board.droughtTriggeredYears = [];
      d.players[0]!.crystals = 25;
      d.players[1]!.crystals = 5;
    });
    r = dispatch(sRewind, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { delta: -2 },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.board.year).toBe(1);
    expect(r.state.board.month).toBe(11);
    expect(r.state.board.season).toBe('autumn');
    expect(r.state.interruptStack).toHaveLength(0);

    // 2. Year-3 overflow (+2 past month 12) then backward rewind (-2) returns to Year 3 Month 11 & clears pendingGameEndAfterRound
    let sY3 = makeReadyTurnState({ tokenP1: 'SAT_10', tokenP2: 'SAT_10' });
    sY3 = produce(sY3, (d) => {
      d.board.year = 3;
      d.board.month = 11;
      d.board.season = 'autumn';
    });
    r = dispatch(sY3, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { delta: 2 },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.board.pendingGameEndAfterRound).toBe(true);
    expect(r.state.board.month).toBe(1);
    // Now rewind -2 via p1's Temporal Boots (#07) in the same round -> back to Year 3 Month 11, NOT Year 2!
    const sY3Back = produce(r.state, (d) => {
      d.players[0]!.hand = [makeCard(7, 'boots1', 'p1')];
      d.players[0]!.summoningGauge = 5;
    });
    r = dispatch(sY3Back, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'boots1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { delta: -2 },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.board.year).toBe(3);
    expect(r.state.board.month).toBe(11);
    expect(r.state.board.season).toBe('autumn');
    expect(r.state.board.pendingGameEndAfterRound).toBe(false);

    // 3. EK_07 Io's Bounty applies +1/energy to #05 Balance of Ishtar & #26 Potion of Life
    let sEk07 = makeReadyTurnState({ enchantmentId: 'EK_07_IOS_BOUNTY' });
    sEk07 = produce(sEk07, (d) => {
      d.players[0]!.inPlay = [makeCard(5, 'bal1', 'p1'), makeCard(26, 'life1', 'p1')];
      d.players[0]!.reserve = ['fire', 'fire', 'fire', 'water'];
    });
    r = dispatch(sEk07, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'bal1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 3 fire * (3 + 1 EK_07) = 12 crystals
    expect(r.state.players[0]!.crystals).toBe(12);
    r = dispatch(r.state, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'life1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 1 water * (4 + 1 EK_07) = 5 crystals -> total 17
    expect(r.state.players[0]!.crystals).toBe(17);

    // 4. EK_10 Vision of Destiny: hides deeper deck cards during SAT_12 reorder AND reshuffles bottom when drawPile hits 1
    let sEk10 = makeReadyTurnState({ enchantmentId: 'EK_10_VISION_OF_DESTINY', tokenP1: 'SAT_12' });
    sEk10 = produce(sEk10, (d) => {
      d.players[0]!.crystals = 10;
      const top2 = d.drawPile.slice(-2);
      const rest = d.drawPile.slice(0, -2);
      d.drawPile = top2;
      d.discardPile = rest;
    });
    // Discard 1 top card -> drawPile would drop to 1, must immediately reshuffle discard underneath to keep 2 visible!
    r = dispatch(sEk10, {
      playerId: 'p1',
      type: 'USE_ENCHANTMENT_ACTION',
      action: 'VISION_DISCARD_TOP',
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.drawPile.length).toBeGreaterThanOrEqual(2);
    expect(projectStateForViewer(r.state, 'p2').visibleTopDeckCards).toHaveLength(2);

    // Activate SAT_12 -> while REORDER_TOP_DECK_CARDS is pending, visibleTopDeckCards must be [] (no deeper card leak!)
    r = dispatch(r.state, { playerId: 'p1', type: 'USE_SPECIAL_ABILITY_TOKEN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(projectStateForViewer(r.state, 'p1').visibleTopDeckCards).toEqual([]);
    expect(projectStateForViewer(r.state, 'p2').visibleTopDeckCards).toEqual([]);
  });
});
