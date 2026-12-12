import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import {
  createInitialGameState,
  createRuleContext,
  dispatch,
  finalizeGameScoring,
  getCardActivatability,
  getReserveCapacity,
  projectEventsForViewer,
  projectStateForViewer,
  type CardInstance,
  type GameState,
} from '../index';
import type { EnchantmentId } from '@seasons/game-data';

function makeCard(cardId: number, instanceId: string, ownerId: string | null = null): CardInstance {
  return { instanceId, cardId, ownerId, isTapped: false, storedEnergies: [] };
}

function makeTurnState(overrides?: {
  enchantmentId?: EnchantmentId | null;
  playerCount?: 2 | 3 | 4;
}): GameState {
  const playerCount = overrides?.playerCount ?? 2;
  const players = Array.from({ length: playerCount }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `Player ${idx + 1}`,
  }));
  const { state } = createInitialGameState({
    config: {
      playerCount,
      difficulty: 'ARCHMAGE',
      expansions: ['ENCHANTED_KINGDOM'],
      enchantmentMode: overrides?.enchantmentId ? 'SPECIFIED' : 'NONE',
      specifiedEnchantmentId: overrides?.enchantmentId ?? undefined,
      enableSpecialAbilityTokens: false,
      seed: 101,
    },
    players,
    initialFirstPlayerIndex: 0,
  });

  return produce(state, (draft) => {
    draft.phase = 'PLAYER_TURN';
    draft.prelude = null;
    draft.firstPlayerIndex = 0;
    draft.activePlayerIndex = 0;
    draft.playersActedThisPhase = 0;
    const dice = draft.board.seasonDicePool.winter.map((d) => ({ ...d, currentFaceIndex: 0 }));
    draft.board.currentRoundDice = dice;
    draft.board.unpickedDieId = dice[dice.length - 1]!.id;
    for (let i = 0; i < draft.players.length; i++) {
      draft.players[i]!.selectedDieId = dice[i]!.id;
      draft.players[i]!.summoningGauge = 8;
      draft.players[i]!.turnFlags.mandatoryDieResolved = true;
      draft.players[i]!.turnFlags.dieOfMaliceChecked = true;
    }
  });
}

describe('E1-M4: Enchanted Kingdom 20 Power Cards (#51-#70) & Cross-Card Interactions', () => {
  it('#51 Heart of Argos + #52 Horn of Plenty: stores 1 earth/turn on activation, releases at round end, Horn discards earth for +5 crystals', () => {
    let state = makeTurnState();
    state = produce(state, (d) => {
      d.players[0]!.inPlay = [
        makeCard(51, 'heart1', 'p1'),
        makeCard(52, 'horn1', 'p1'),
        makeCard(43, 'idol1', 'p1'), // activatable item
      ];
      d.players[0]!.reserve = [];
    });

    // Activate #43 Idol -> triggers #51 Heart of Argos to store 1 earth on card
    let r = dispatch(state, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'idol1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    state = r.state;
    const heart = state.players[0]!.inPlay.find((c) => c.instanceId === 'heart1')!;
    expect(heart.storedEnergies).toEqual(['earth']);

    // End p1 & p2 turns -> ROUND_END triggers both #51 & #52 -> RESOLVE_SIMULTANEOUS_TRIGGERS!
    r = dispatch(state, { playerId: 'p1', type: 'END_TURN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, { playerId: 'p2', type: 'END_TURN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    state = r.state;

    expect(state.interruptStack[0]?.type).toBe('RESOLVE_SIMULTANEOUS_TRIGGERS');
    // Resolve Heart of Argos FIRST so earth moves to reserve, then Horn of Plenty discards earth for +5 crystals!
    r = dispatch(state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: state.interruptStack[0]!.id,
      choice: { cardInstanceId: 'heart1' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    state = r.state;
    expect(state.players[0]!.crystals).toBe(5);
    expect(state.players[0]!.reserve).toEqual([]);
  });

  it('#53 Fairy Monolith: stores 1 reserve energy at round end (frozen), retrieves >=1 on activate', () => {
    let state = makeTurnState();
    state = produce(state, (d) => {
      d.players[0]!.inPlay = [makeCard(53, 'mono1', 'p1')];
      d.players[0]!.reserve = ['fire', 'water'];
    });
    // Round end -> store 'fire' on monolith
    let r = dispatch(state, { playerId: 'p1', type: 'END_TURN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, { playerId: 'p2', type: 'END_TURN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    state = r.state;
    expect(state.interruptStack[0]?.onResolveEffectId).toBe('CARD_53_FAIRY_MONOLITH_STORE');
    r = dispatch(state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: state.interruptStack[0]!.id,
      choice: { element: 'fire' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const mono = r.state.players[0]!.inPlay.find((c) => c.instanceId === 'mono1')!;
    expect(mono.storedEnergies).toEqual(['fire']);
    expect(r.state.players[0]!.reserve).toEqual(['water']);

    // Activate on a player turn to retrieve 'fire'
    const turnState = produce(r.state, (d) => {
      d.phase = 'PLAYER_TURN';
      d.activePlayerIndex = 0;
      d.players[0]!.turnFlags.mandatoryDieResolved = true;
      d.players[0]!.inPlay[0]!.isTapped = false;
    });
    let r2 = dispatch(turnState, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'mono1' });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    r2 = dispatch(r2.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r2.state.interruptStack[0]!.id,
      choice: { elements: ['fire'] },
    });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.state.players[0]!.reserve).toEqual(['water', 'fire']);
    expect(r2.state.players[0]!.inPlay[0]!.storedEnergies).toEqual([]);
  });

  it("#54 Selenia's Codex: bounces own energy-costed item (and allows 0-cost items under EK_05 Nature Spirit)", () => {
    let state = makeTurnState();
    state = produce(state, (d) => {
      d.players[0]!.hand = [makeCard(54, 'codex1', 'p1')];
      d.players[0]!.inPlay = [
        makeCard(66, 'tel0', 'p1'), // 0-cost item (ineligible normally)
        makeCard(3, 'earth_am', 'p1'), // 2-earth item (eligible)
        makeCard(67, 'hawk', 'p1'), // familiar (ineligible)
      ];
      d.players[0]!.reserve = ['water', 'air'];
    });
    let r = dispatch(state, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'codex1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const task = r.state.interruptStack[0]!;
    expect(task.payload.eligibleItemInstanceIds).toEqual(['earth_am']);

    // Under EK_05 Nature Spirit, 0-cost item #66 ALSO becomes eligible!
    let ek5 = makeTurnState({ enchantmentId: 'EK_05_NATURE_SPIRIT' });
    ek5 = produce(ek5, (d) => {
      d.players[0]!.hand = [makeCard(54, 'codex2', 'p1')];
      d.players[0]!.inPlay = [makeCard(66, 'tel0', 'p1')];
      d.players[0]!.reserve = ['water', 'air', 'fire']; // +1 any energy for EK_05
    });
    const rEk5 = dispatch(ek5, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'codex2' });
    expect(rEk5.ok).toBe(true);
    if (!rEk5.ok) return;
    expect(rEk5.state.interruptStack[0]?.payload.eligibleItemInstanceIds).toEqual(['tel0']);
  });

  it('#55 Scroll of Ishtar & #58 Familiar Catcher: public reveal search, skips #31 Elemental Amulet, supports 1 retry with element change', () => {
    let state = makeTurnState();
    state = produce(state, (d) => {
      d.players[0]!.hand = [makeCard(55, 'scroll1', 'p1')];
      d.players[0]!.reserve = ['fire', 'fire'];
      // Deck top = end of array: #31 (skipped!) -> #2 (fire item, 1st match) -> #3 (earth item, 2nd match on retry)
      d.drawPile = [
        makeCard(3, 'earth_match'),
        makeCard(2, 'fire_match'),
        makeCard(31, 'elem_amulet'),
      ];
      d.discardPile = [];
    });

    let r = dispatch(state, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'scroll1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Choose 'fire'
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { element: 'fire' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const searchTask = r.state.interruptStack[0]!;
    expect(searchTask.type).toBe('RESOLVE_DECK_SEARCH_KEEP_OR_RETRY');
    expect((searchTask.payload.matchedCard as CardInstance).instanceId).toBe('fire_match');

    // Retry and switch element to 'earth' -> 2nd match forced into hand!
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: searchTask.id,
      choice: { action: 'RETRY', nextElement: 'earth' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.hand.map((c) => c.instanceId)).toEqual(['earth_match']);
    expect(r.state.interruptStack).toHaveLength(0);

    // #58 Familiar Catcher
    let s58 = makeTurnState();
    s58 = produce(s58, (d) => {
      d.players[0]!.hand = [makeCard(58, 'catcher1', 'p1')];
      d.players[0]!.reserve = ['fire', 'air'];
      d.drawPile = [makeCard(69, 'warden_fam'), makeCard(3, 'item_skip')];
      d.discardPile = [];
    });
    let r58 = dispatch(s58, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'catcher1' });
    expect(r58.ok).toBe(true);
    if (!r58.ok) return;
    expect((r58.state.interruptStack[0]!.payload.matchedCard as CardInstance).instanceId).toBe(
      'warden_fam',
    );
    r58 = dispatch(r58.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r58.state.interruptStack[0]!.id,
      choice: { action: 'KEEP' },
    });
    expect(r58.ok).toBe(true);
    if (!r58.ok) return;
    expect(r58.state.players[0]!.hand.map((c) => c.instanceId)).toEqual(['warden_fam']);
  });

  it("#56 Mesodae's Lantern: blocked from free-summon effects, reduces reserve cap by 1, +3 crystals at round end", () => {
    let state = makeTurnState();
    state = produce(state, (d) => {
      // Test blocked on #24 Potion of Dreams when only #56 is in hand
      d.players[0]!.inPlay = [makeCard(24, 'dream1', 'p1')];
      d.players[0]!.hand = [makeCard(56, 'lantern1', 'p1')];
    });
    expect(
      dispatch(state, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'dream1' }).ok,
    ).toBe(false);

    // Normal summon reduces capacity 7 -> 6 and triggers overflow if reserve has 7
    let s2 = makeTurnState();
    s2 = produce(s2, (d) => {
      d.players[0]!.inPlay = [makeCard(56, 'lantern1', 'p1')];
    });
    expect(getReserveCapacity(createRuleContext(s2), s2.players[0]!)).toBe(6);

    // Round end grants +3 crystals
    let r = dispatch(s2, { playerId: 'p1', type: 'END_TURN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, { playerId: 'p2', type: 'END_TURN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.crystals).toBe(3);
  });

  it('#57 Statue of Eolis: reserve cap -1, season change gives choice of 1 energy OR +2 crystals & private peek top deck', () => {
    let state = makeTurnState();
    state = produce(state, (d) => {
      d.board.month = 3; // winter -> spring on next shift
      d.players[0]!.inPlay = [makeCard(57, 'eolis1', 'p1')];
      d.players[0]!.hand = [makeCard(7, 'boots1', 'p1')];
    });
    expect(getReserveCapacity(createRuleContext(state), state.players[0]!)).toBe(6);

    let r = dispatch(state, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'boots1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { delta: 1 },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.interruptStack[0]?.onResolveEffectId).toBe('CARD_57_STATUE_OF_EOLIS');

    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { mode: 'CRYSTALS_AND_PEEK' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.crystals).toBe(2);
    expect(r.state.players[0]!.privatePeek?.cards).toHaveLength(1);
    expect(r.state.players[0]!.privatePeek?.cards[0]!.cardInstanceId).toBe(
      r.state.drawPile[r.state.drawPile.length - 1]!.instanceId,
    );
  });

  it("#59 Io's Transmuter: grants transmute when die yields crystals & gives +2 at round end only if used without other transmute source", () => {
    let state = makeTurnState();
    // Configure p1's die to have crystals > 0 and canTransmute = false
    state = produce(state, (d) => {
      const die = d.board.currentRoundDice[0]!;
      const crystalOnlyIdx = die.faces.findIndex((f) => f.crystals > 0 && !f.canTransmute);
      if (crystalOnlyIdx !== -1) {
        die.currentFaceIndex = crystalOnlyIdx;
      } else {
        (die.faces as unknown as Array<Record<string, unknown>>)[0] = {
          pips: 1,
          energies: [],
          crystals: 3,
          summonGauge: 0,
          drawCard: false,
          canTransmute: false,
        };
        die.currentFaceIndex = 0;
      }
      d.players[0]!.inPlay = [makeCard(59, 'io1', 'p1')];
      d.players[0]!.reserve = ['water'];
      d.players[0]!.turnFlags.canTransmuteThisTurn = false;
      d.players[0]!.turnFlags.hasNonIoTransmuteSource = false;
      d.players[0]!.turnFlags.canTransmuteViaIoTransmuter = true;
    });

    let r = dispatch(state, {
      playerId: 'p1',
      type: 'TRANSMUTE_ENERGY',
      items: [{ source: 'RESERVE', element: 'water' }],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const crystalsAfterTransmute = r.state.players[0]!.crystals;
    expect(r.state.players[0]!.inPlay[0]!.metadata?.ioTriggeredThisRound).toBe(true);

    // End round -> +2 crystals
    r = dispatch(r.state, { playerId: 'p1', type: 'END_TURN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, { playerId: 'p2', type: 'END_TURN' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.crystals).toBe(crystalsAfterTransmute + 2);
  });

  it('#60 Throne of Renewal + #63 Shield of Zira: no-op with empty hand; shield replacement still grants draw + bonus rollback', () => {
    // Empty hand -> no draw, no rollback
    let empty = makeTurnState();
    empty = produce(empty, (d) => {
      d.players[0]!.bonusesUsed = 2;
      d.players[0]!.hand = [makeCard(60, 'throne0', 'p1')];
      d.players[0]!.reserve = ['water', 'fire', 'fire'];
    });
    const rEmpty = dispatch(empty, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'throne0' });
    expect(rEmpty.ok).toBe(true);
    if (!rEmpty.ok) return;
    expect(rEmpty.state.players[0]!.bonusesUsed).toBe(2);
    expect(rEmpty.state.players[0]!.hand).toHaveLength(0);

    // With hand card + Shield of Zira -> replace discard with shield (+10 crystals), keep hand card, still draw 1 & rollback bonus!
    let withShield = makeTurnState();
    withShield = produce(withShield, (d) => {
      d.players[0]!.bonusesUsed = 2;
      d.players[0]!.inPlay = [makeCard(63, 'shield1', 'p1')];
      d.players[0]!.hand = [makeCard(60, 'throne1', 'p1'), makeCard(3, 'keep_me', 'p1')];
      d.players[0]!.reserve = ['water', 'fire', 'fire'];
    });
    let r = dispatch(withShield, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'throne1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Pick 'keep_me' to discard -> Shield of Zira intercepts!
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { kind: 'HAND', cardInstanceId: 'keep_me' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.interruptStack[0]?.type).toBe('CONFIRM_SHIELD_OF_ZIRA');

    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { useShieldInstanceId: 'shield1' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.crystals).toBe(10);
    expect(r.state.players[0]!.bonusesUsed).toBe(1);
    expect(r.state.players[0]!.hand).toHaveLength(2); // keep_me saved + 1 drawn!
    expect(r.state.players[0]!.inPlay.some((c) => c.instanceId === 'shield1')).toBe(false);
  });

  it('#61 Potion of Resurrection + #63 Shield of Zira: peeks top 5 of discard (never sees self), rest to bottom, shield keeps potion in play', () => {
    let state = makeTurnState();
    state = produce(state, (d) => {
      d.players[0]!.inPlay = [makeCard(61, 'res1', 'p1'), makeCard(63, 'shield1', 'p1')];
      d.discardPile = [
        makeCard(1, 'd0'),
        makeCard(2, 'd1'),
        makeCard(3, 'd2'),
        makeCard(4, 'd3'),
        makeCard(5, 'd4'),
        makeCard(6, 'd5'), // top of discard!
      ];
    });

    let r = dispatch(state, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'res1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const revealed = r.state.interruptStack[0]!.payload.revealedCards as CardInstance[];
    expect(revealed.map((c) => c.instanceId)).toEqual(['d5', 'd4', 'd3', 'd2', 'd1']);

    // Pick d5 -> triggers Shield of Zira confirmation for sacrificing res1!
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { selectedInstanceIds: ['d5'] },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.interruptStack[0]?.type).toBe('CONFIRM_SHIELD_OF_ZIRA');

    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { useShieldInstanceId: 'shield1' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.hand.map((c) => c.instanceId)).toEqual(['d5']);
    // Potion stays in play (tapped), Shield sacrificed +10 crystals!
    const pot = r.state.players[0]!.inPlay.find((c) => c.instanceId === 'res1');
    expect(pot?.isTapped).toBe(true);
    expect(r.state.players[0]!.crystals).toBe(10);
    // Unselected d4..d1 went to bottom of discardPile before d0, while shield1 went to top
    expect(r.state.discardPile[r.state.discardPile.length - 1]!.instanceId).toBe('shield1');
    expect(r.state.discardPile[0]!.instanceId).toBe('d4');
  });

  it('#62 Jewel of the Ancients: locks 1 of 3 same-element energies; scores +35 at >=3 or -10 crystals otherwise', () => {
    let state = makeTurnState();
    state = produce(state, (d) => {
      d.players[0]!.inPlay = [makeCard(62, 'jewel1', 'p1')];
      d.players[0]!.reserve = ['fire', 'fire', 'fire'];
      d.energyStockpile.fire = 17; // 20 - 3
    });
    let r = dispatch(state, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'jewel1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { element: 'fire' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.inPlay[0]!.storedEnergies).toEqual(['fire']);
    expect(r.state.energyStockpile.fire).toBe(19); // 2 returned to pool, 1 locked on card

    // Score with 3 stored -> +35 endGameBonus
    const scored3 = produce(r.state, (d) => {
      d.players[0]!.inPlay[0]!.storedEnergies = ['fire', 'fire', 'water'];
      finalizeGameScoring({
        state: d,
        config: d.config,
        events: [],
        getCardScript: (id) => createRuleContext(d).getCardScript(id),
        markUndoUnsafe: () => {},
        pushInterrupt: () => {
          throw new Error('unexpected');
        },
        enqueueEvent: () => {},
        addEndGameBonus: (pid, amt) => {
          d.endGameBonuses[pid] = (d.endGameBonuses[pid] ?? 0) + amt;
        },
      });
    });
    expect(scored3.endGameBonuses.p1).toBe(35);
  });

  it('#64 Steadfast Die + #15 Die of Malice coexistence: allows rerolling with Malice then choosing Steadfast option & disables die star/draw', () => {
    let state = makeTurnState();
    state = produce(state, (d) => {
      d.phase = 'ROUND_PICK_DICE';
      d.activePlayerIndex = 1;
      d.playersActedThisPhase = 1;
      d.players[1]!.selectedDieId = null;
      d.players[0]!.inPlay = [makeCard(64, 'steadfast1', 'p1'), makeCard(15, 'malice1', 'p1')];
      d.players[0]!.summoningGauge = 3;
    });
    // p2 picks last die -> starts p1 turn -> pushes CHOOSE_STEADFAST_DIE_OPTION!
    let r = dispatch(state, {
      playerId: 'p2',
      type: 'PICK_DIE',
      dieId: state.board.currentRoundDice[1]!.id,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.interruptStack[0]?.type).toBe('CHOOSE_STEADFAST_DIE_OPTION');

    // Reroll with Malice first (+2 crystals), window stays open
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { mode: 'REROLL_MALICE', maliceCardInstanceId: 'malice1' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.crystals).toBe(2);
    expect(r.state.interruptStack[0]?.type).toBe('CHOOSE_STEADFAST_DIE_OPTION');

    // Now pick STEADFAST_GAUGE (+1 summoning gauge, skips die completely)
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { mode: 'STEADFAST_GAUGE' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.summoningGauge).toBe(4);
    expect(r.state.players[0]!.turnFlags.steadfastDieUsed).toBe(true);
    expect(dispatch(r.state, { playerId: 'p1', type: 'USE_DIE_STAR' }).ok).toBe(false);
  });

  it('#65 Amulet of Time, #66 Arcane Telescope, #67 Argos Hawk', () => {
    // #65: gain 2 energies, then discard X & redraw X
    let s65 = makeTurnState();
    s65 = produce(s65, (d) => {
      d.players[0]!.hand = [makeCard(65, 'aot1', 'p1'), makeCard(1, 'h1', 'p1'), makeCard(2, 'h2', 'p1')];
      d.players[0]!.reserve = ['water', 'water'];
    });
    let r = dispatch(s65, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'aot1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.interruptStack[r.state.interruptStack.length - 1]?.type).toBe('CHOOSE_GAIN_ENERGY');
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[r.state.interruptStack.length - 1]!.id,
      choice: { elements: ['fire', 'air'] },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.interruptStack[0]?.type).toBe('CHOOSE_MULTI_DISCARD_FOR_REDRAW');
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { cardInstanceIds: ['h1', 'h2'] },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.hand).toHaveLength(2);
    expect(r.state.players[0]!.hand.some((c) => c.instanceId === 'h1')).toBe(false);

    // #66 Arcane Telescope: pay 2 crystals, reorder top 3
    let s66 = makeTurnState();
    s66 = produce(s66, (d) => {
      d.players[0]!.crystals = 4;
      d.players[0]!.inPlay = [makeCard(66, 'tel1', 'p1')];
    });
    const t0 = s66.drawPile[s66.drawPile.length - 1]!.instanceId;
    const t1 = s66.drawPile[s66.drawPile.length - 2]!.instanceId;
    const t2 = s66.drawPile[s66.drawPile.length - 3]!.instanceId;
    r = dispatch(s66, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'tel1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.crystals).toBe(2);
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { orderedInstanceIds: [t1, t2, t0] },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.drawPile[r.state.drawPile.length - 1]!.instanceId).toBe(t1);

    // #67 Argos Hawk: summon +10c +1g; activate -> opponents -1g +6c, sacrifices self
    let s67 = makeTurnState();
    s67 = produce(s67, (d) => {
      d.players[0]!.hand = [makeCard(67, 'hawk1', 'p1')];
      d.players[0]!.reserve = ['earth', 'air'];
      d.players[0]!.summoningGauge = 4;
      d.players[1]!.summoningGauge = 5;
    });
    r = dispatch(s67, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'hawk1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.crystals).toBe(10);
    expect(r.state.players[0]!.summoningGauge).toBe(5);
    r = dispatch(r.state, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'hawk1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[1]!.summoningGauge).toBe(4);
    expect(r.state.players[1]!.crystals).toBe(6);
    expect(r.state.players[0]!.inPlay).toHaveLength(0);
  });

  it('#68 Raven the Usurper: mimics opponent Grimoire/Statue, keeps 2 prestige & FAMILIAR category, self-destructs (or loses mimic via Shield) when target leaves play', () => {
    let state = makeTurnState();
    state = produce(state, (d) => {
      d.players[0]!.hand = [makeCard(68, 'raven1', 'p1')];
      d.players[0]!.inPlay = [makeCard(63, 'shield1', 'p1')];
      // 1 fire for Raven + 2 water 2 earth for opponent's #18 Grimoire
      d.players[0]!.reserve = ['fire', 'water', 'water', 'earth', 'earth'];
      d.players[1]!.inPlay = [makeCard(18, 'opp_grim', 'p2')];
      d.players[1]!.hand = [makeCard(10, 'syllas', 'p2')];
    });

    let r = dispatch(state, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'raven1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.interruptStack[0]?.type).toBe('CHOOSE_RAVEN_TARGET');

    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { targetCardInstanceId: 'opp_grim' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Grimoire onSummon immediately triggers CHOOSE_GAIN_ENERGY(2) AND raises reserve capacity to 10!
    expect(getReserveCapacity(createRuleContext(r.state), r.state.players[0]!)).toBe(10);
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { elements: ['water', 'water'] },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;

    // Now simulate opponent's Grimoire leaving play via p1 summoning #10 Syllas -> triggers Raven self-destruct -> p1 saves Raven with Shield of Zira!
    const sLeave = produce(r.state, (d) => {
      d.players[0]!.hand = [makeCard(10, 'p1_syllas', 'p1')];
      d.players[0]!.reserve = ['fire', 'fire', 'fire'];
    });
    r = dispatch(sLeave, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'p1_syllas' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // p2 sacrifices opp_grim
    r = dispatch(r.state, {
      playerId: 'p2',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { cardInstanceId: 'opp_grim' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Raven self-destruct intercepted by p1's Shield of Zira!
    expect(r.state.interruptStack[0]?.type).toBe('CONFIRM_SHIELD_OF_ZIRA');
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { useShieldInstanceId: 'shield1' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const savedRaven = r.state.players[0]!.inPlay.find((c) => c.instanceId === 'raven1');
    expect(savedRaven).toBeDefined();
    expect(savedRaven?.metadata?.mimickedCardId).toBeUndefined();
    expect(getReserveCapacity(createRuleContext(r.state), r.state.players[0]!)).toBe(7);
  });

  it('#69 Warden of Argos & #70 Ratty Nightshade', () => {
    // #69: all players discard 1 hand card
    let s69 = makeTurnState();
    s69 = produce(s69, (d) => {
      d.players[0]!.hand = [makeCard(69, 'warden1', 'p1'), makeCard(1, 'p1_h', 'p1')];
      d.players[0]!.reserve = ['air'];
      d.players[1]!.hand = [makeCard(2, 'p2_h', 'p2')];
    });
    let r = dispatch(s69, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'warden1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { mode: 'DISCARD_1_HAND' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // p1 discards first, then p2
    expect(r.state.interruptStack[r.state.interruptStack.length - 1]?.targetPlayerId).toBe('p1');
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[r.state.interruptStack.length - 1]!.id,
      choice: { kind: 'HAND', cardInstanceId: 'p1_h' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p2',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { kind: 'HAND', cardInstanceId: 'p2_h' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.hand).toHaveLength(0);
    expect(r.state.players[1]!.hand).toHaveLength(0);

    // #70 Ratty Nightshade: 3-player costs 4 crystals, steals up to 2 from each opponent then checks overflow
    let s70 = makeTurnState({ playerCount: 3 });
    s70 = produce(s70, (d) => {
      d.players[0]!.crystals = 4;
      d.players[0]!.hand = [makeCard(70, 'ratty1', 'p1')];
      d.players[0]!.reserve = ['water', 'water', 'water', 'water', 'water']; // 5
      d.players[1]!.reserve = ['fire', 'earth', 'air'];
      d.players[2]!.reserve = ['air', 'fire'];
    });
    r = dispatch(s70, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'ratty1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.crystals).toBe(0);
    // Steal 2 from p2
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[r.state.interruptStack.length - 1]!.id,
      choice: { elements: ['fire', 'earth'] },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Steal 2 from p3 -> total reserve = 9 > 7 -> pushes DISCARD_EXCESS_ENERGY!
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[r.state.interruptStack.length - 1]!.id,
      choice: { elements: ['air', 'fire'] },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.reserve).toHaveLength(9);
    expect(r.state.interruptStack[0]?.type).toBe('DISCARD_EXCESS_ENERGY');
  });

  it('Code Review Regressions: #37+#63 batch exclusion, Fog-of-War Shield/continuationPayload masking, #15+#64/#32, #59 live lifecycle, 2x Raven serial Shield queue', () => {
    // 1. #37 Dragon Skull + #63 Shield of Zira in same 3-card batch: Shield cannot replace an earlier card in the same batch
    let s37 = makeTurnState();
    s37 = produce(s37, (d) => {
      d.players[0]!.inPlay = [
        makeCard(37, 'skull1', 'p1'),
        makeCard(63, 'shield1', 'p1'),
        makeCard(1, 'amulet1', 'p1'),
      ];
    });
    let r = dispatch(s37, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'skull1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { cardInstanceIds: ['skull1', 'shield1', 'amulet1'] },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Must not prompt CONFIRM_SHIELD_OF_ZIRA using shield1; all 3 sacrificed, +15 crystals only
    expect(r.state.interruptStack).toHaveLength(0);
    expect(r.state.players[0]!.inPlay).toHaveLength(0);
    expect(r.state.players[0]!.crystals).toBe(15);

    // 2. Fog of War: #65 Amulet of Time batch hand discard + #63 Shield masks continuationPayload & SHIELD_OF_ZIRA_REPLACED event
    let s65 = makeTurnState();
    s65 = produce(s65, (d) => {
      d.players[0]!.hand = [
        makeCard(65, 'aot1', 'p1'),
        makeCard(22, 'secret_h1', 'p1'),
        makeCard(45, 'secret_h2', 'p1'),
      ];
      d.players[0]!.inPlay = [makeCard(63, 'shield1', 'p1')];
      d.players[0]!.reserve = ['water', 'water'];
    });
    r = dispatch(s65, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'aot1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[r.state.interruptStack.length - 1]!.id,
      choice: { elements: ['fire', 'air'] },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { cardInstanceIds: ['secret_h1', 'secret_h2'] },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.interruptStack[0]?.type).toBe('CONFIRM_SHIELD_OF_ZIRA');
    const oppView = projectStateForViewer(r.state, 'p2');
    const oppTask = oppView.interruptStack[0]!;
    expect(oppTask.payload.continuationPayload).toBeUndefined();
    expect(oppTask.payload.cardInstanceId).toBeUndefined();
    // Resolve using Shield -> event must mask savedCardInstanceId for opponent & spectator
    const rShield = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { useShieldInstanceId: 'shield1' },
    });
    expect(rShield.ok).toBe(true);
    if (!rShield.ok) return;
    const oppEvents = projectEventsForViewer(rShield.events, 'p2');
    const shieldEv = oppEvents.find((e) => e.type === 'SHIELD_OF_ZIRA_REPLACED');
    expect(shieldEv?.type === 'SHIELD_OF_ZIRA_REPLACED' && shieldEv.savedCardInstanceId).toBe('hidden');

    // 3. #15 Die of Malice blocked after Steadfast Die & preserves #32 Tree of Light transmutation
    let s15 = makeTurnState();
    s15 = produce(s15, (d) => {
      d.players[0]!.inPlay = [makeCard(15, 'mal1', 'p1'), makeCard(32, 'tree1', 'p1')];
      d.players[0]!.reserve = ['fire'];
      const die = d.board.currentRoundDice[0]!;
      die.faces[0] = { ...die.faces[0]!, energies: [], crystals: 0, canTransmute: false, drawCard: true, summonGauge: 0 };
      die.currentFaceIndex = 0;
      d.players[0]!.selectedDieId = die.id;
      d.players[0]!.turnFlags.steadfastDieUsed = true;
    });
    expect(getCardActivatability(s15, 'p1', 'mal1').canActivate).toBe(false);

    const s15Tree = produce(s15, (d) => {
      d.players[0]!.turnFlags.steadfastDieUsed = false;
    });
    r = dispatch(s15Tree, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'tree1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { mode: 'ENABLE_TRANSMUTE', energySource: { source: 'RESERVE', element: 'fire' } },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.turnFlags.hasNonIoTransmuteSource).toBe(true);
    r = dispatch(r.state, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'mal1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Tree of Light transmutation must survive Die of Malice reroll!
    expect(r.state.players[0]!.turnFlags.canTransmuteThisTurn).toBe(true);

    // 4. #59 Io's Transmuter mid-turn summon enables transmutation & bounce disables + clears metadata
    let s59 = makeTurnState();
    s59 = produce(s59, (d) => {
      const die = d.board.currentRoundDice[0]!;
      die.faces[0] = { ...die.faces[0]!, crystals: 3, canTransmute: false };
      die.currentFaceIndex = 0;
      d.players[0]!.selectedDieId = die.id;
      d.players[0]!.hand = [makeCard(59, 'io59', 'p1'), makeCard(54, 'codex54', 'p1')];
      d.players[0]!.reserve = ['water', 'water', 'earth', 'fire'];
      d.players[0]!.summoningGauge = 5;
      d.players[0]!.turnFlags.canTransmuteThisTurn = false;
      d.players[0]!.turnFlags.canTransmuteViaIoTransmuter = false;
      d.players[0]!.turnFlags.hasNonIoTransmuteSource = false;
    });
    // Summon #59 mid-turn (cost 1 fire 1 air) -> immediately allowed to transmute!
    r = dispatch(s59, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'io59' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'TRANSMUTE_ENERGY',
      items: [{ source: 'RESERVE', element: 'water' }],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.inPlay.find((c) => c.instanceId === 'io59')?.metadata?.ioTriggeredThisRound).toBe(true);
    // Bounce #59 with #54 Selenia's Codex (cost 1 water 1 air) -> ioTriggeredThisRound cleared & can no longer transmute!
    const s59Bounce = produce(r.state, (d) => {
      d.players[0]!.reserve = ['water', 'air', 'fire'];
    });
    r = dispatch(s59Bounce, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'codex54' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { cardInstanceId: 'io59' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0]!.hand.find((c) => c.instanceId === 'io59')?.metadata?.ioTriggeredThisRound).toBeUndefined();
    const illegalTransmute = dispatch(r.state, {
      playerId: 'p1',
      type: 'TRANSMUTE_ENERGY',
      items: [{ source: 'RESERVE', element: 'fire' }],
    });
    expect(illegalTransmute.ok).toBe(false);

    // 5. 2x #68 Raven mimicking same item + 1x #63 Shield of Zira serializes cleanly (no stale availableShieldIds)
    let sRav = makeTurnState();
    sRav = produce(sRav, (d) => {
      const r1 = makeCard(68, 'rav1', 'p1');
      r1.metadata = { mimickedCardId: 2, mimickedInstanceId: 'opp_item' };
      const r2 = makeCard(68, 'rav2', 'p1');
      r2.metadata = { mimickedCardId: 2, mimickedInstanceId: 'opp_item' };
      d.players[0]!.inPlay = [r1, r2, makeCard(63, 'sh1', 'p1')];
      d.players[1]!.inPlay = [makeCard(2, 'opp_item', 'p2'), makeCard(25, 'pot25', 'p2')];
      d.activePlayerIndex = 1;
    });
    // p2 bounces opp_item by activating #54 or sacrificing via #10; easiest: p2 summons #54 Codex
    sRav = produce(sRav, (d) => {
      d.players[1]!.hand = [makeCard(54, 'p2_codex', 'p2')];
      d.players[1]!.reserve = ['water', 'air'];
      d.players[1]!.summoningGauge = 5;
    });
    r = dispatch(sRav, { playerId: 'p2', type: 'SUMMON_CARD', cardInstanceId: 'p2_codex' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = dispatch(r.state, {
      playerId: 'p2',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { cardInstanceId: 'opp_item' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Exactly 1 CONFIRM_SHIELD_OF_ZIRA on stack (serialized!)
    expect(r.state.interruptStack).toHaveLength(1);
    expect(r.state.interruptStack[0]?.type).toBe('CONFIRM_SHIELD_OF_ZIRA');
    // Save rav1 with sh1 -> rav2 automatically sacrificed with NO stale second shield prompt!
    r = dispatch(r.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: r.state.interruptStack[0]!.id,
      choice: { useShieldInstanceId: 'sh1' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.interruptStack).toHaveLength(0);
    expect(r.state.players[0]!.inPlay.map((c) => c.instanceId)).toEqual(['rav1']);
    expect(r.state.players[0]!.inPlay[0]?.metadata?.mimickedCardId).toBeUndefined();
  });
});
