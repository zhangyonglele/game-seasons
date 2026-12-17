import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  dispatch,
  getCardActivatability,
  isCardSilenced,
  type CardInstance,
  type GameState,
} from '../index';

function cloneState(s: GameState): GameState {
  return JSON.parse(JSON.stringify(s)) as GameState;
}

function makePodState(playerCount: 2 | 3 = 2): GameState {
  const players = Array.from({ length: playerCount }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `Player ${idx + 1}`,
  }));
  const { state } = createInitialGameState({
    config: {
      playerCount,
      difficulty: 'ARCHMAGE',
      expansions: ['ENCHANTED_KINGDOM', 'PATH_OF_DESTINY'],
      enchantmentMode: 'NONE',
      enableSpecialAbilityTokens: false,
      seed: 2026,
    },
    players,
    initialFirstPlayerIndex: 0,
  });

  const s = cloneState(state);
  s.phase = 'PLAYER_TURN';
  s.prelude = null;
  s.firstPlayerIndex = 0;
  s.activePlayerIndex = 0;
  s.playersActedThisPhase = 0;
  s.board.season = 'winter';
  s.board.month = 1;
  s.board.currentRoundDice = s.board.seasonDicePool.winter.map((d) => ({ ...d, currentFaceIndex: 0 }));
  for (let i = 0; i < s.players.length; i++) {
    s.players[i]!.selectedDieId = s.board.currentRoundDice[i]!.id;
    s.players[i]!.turnFlags.mandatoryDieResolved = true;
    s.players[i]!.turnFlags.dieOfMaliceChecked = true;
    s.players[i]!.summoningGauge = 8;
  }
  s.board.unpickedDieId = s.board.currentRoundDice[s.players.length]!.id;
  return s;
}

function makeCard(
  cardId: number,
  instanceId: string,
  ownerId: string | null = null,
  extra?: Partial<CardInstance>,
): CardInstance {
  return {
    instanceId,
    cardId,
    ownerId,
    isTapped: false,
    storedEnergies: [],
    ...extra,
  };
}

describe('Expansion 2: Path of Destiny Power Cards (#71–#91 + #999 Replica)', () => {
  it('#71 Dragonsoul: pays 1 crystal to straighten a tapped non-Dragonsoul card (blocks another #71 or Raven mimicking #71)', () => {
    const s = makePodState();
    s.players[0]!.crystals = 3;
    s.players[0]!.inPlay = [
      makeCard(71, 'ds_1', 'p1'),
      makeCard(71, 'ds_2', 'p1', { isTapped: true }),
      makeCard(68, 'raven_ds', 'p1', { isTapped: true, metadata: { mimickedCardId: 71 } }),
    ];
    // Cannot activate when only tapped cards are Dragonsoul or Raven mimicking Dragonsoul
    expect(getCardActivatability(s, 'p1', 'ds_1').canActivate).toBe(false);

    s.players[0]!.inPlay.push(makeCard(16, 'kairn_1', 'p1', { isTapped: true }));
    expect(getCardActivatability(s, 'p1', 'ds_1').canActivate).toBe(true);

    const res = dispatch(s, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'ds_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.crystals).toBe(2);
    expect(res.state.players[0]!.inPlay.find((c) => c.instanceId === 'kairn_1')?.isTapped).toBe(false);
    expect(res.state.players[0]!.inPlay.find((c) => c.instanceId === 'ds_1')?.isTapped).toBe(true);
  });

  it('#72 Magma Core: triggers +1 fire on opponent normal summon (cross-player overflow) & activates for +3 fire + sacrifice', () => {
    const s = makePodState();
    s.players[1]!.inPlay = [makeCard(72, 'magma_p2', 'p2')];
    s.players[1]!.reserve = ['water', 'water', 'water', 'water', 'water', 'water', 'water']; // full 7
    s.players[0]!.hand = [makeCard(71, 'free_item', 'p1')]; // cost 0

    let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'free_item' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // p2 gained 1 fire -> 8 > 7 -> cross-player overflow targeting p2
    expect(res.state.interruptStack[0]?.type).toBe('DISCARD_EXCESS_ENERGY');
    expect(res.state.interruptStack[0]?.targetPlayerId).toBe('p2');

    // Activate Magma Core on p1's own turn
    const s2 = makePodState();
    s2.players[0]!.inPlay = [makeCard(72, 'magma_p1', 'p1')];
    res = dispatch(s2, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'magma_p1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.reserve.filter((e) => e === 'fire')).toHaveLength(3);
    expect(res.state.players[0]!.inPlay).toHaveLength(0);
  });

  it('#73 Twist of Fate: runs PRELUDE_TWIST_OF_FATE between draft and split, removes remaining copies from deck', () => {
    const { state } = createInitialGameState({
      config: {
        playerCount: 2,
        difficulty: 'MAGICIAN',
        expansions: ['PATH_OF_DESTINY'],
        enchantmentMode: 'NONE',
        enableSpecialAbilityTokens: false,
        seed: 55,
      },
      players: [
        { id: 'p1', name: 'A' },
        { id: 'p2', name: 'B' },
      ],
      initialFirstPlayerIndex: 0,
    });

    // Force draft round 8 with 2 cards left so p1 drafts Twist of Fate (#73)
    const s = cloneState(state);
    s.prelude!.draftRound = 8;
    const twistCard = makeCard(73, 'card_73_test_1', null);
    s.prelude!.draftPacks.p1 = [twistCard, makeCard(1, 'pack_p1_b', null)];
    s.prelude!.draftPacks.p2 = [makeCard(2, 'pack_p2_a', null), makeCard(3, 'pack_p2_b', null)];
    s.prelude!.draftedCards.p1 = Array.from({ length: 7 }, (_, i) => makeCard(4, `d1_${i}`, 'p1'));
    s.prelude!.draftedCards.p2 = Array.from({ length: 7 }, (_, i) => makeCard(5, `d2_${i}`, 'p2'));
    s.drawPile.push(makeCard(73, 'card_73_in_deck', null));

    let res = dispatch(s, { playerId: 'p1', type: 'DRAFT_PICK_CARD', cardInstanceId: 'card_73_test_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    res = dispatch(res.state, { playerId: 'p2', type: 'DRAFT_PICK_CARD', cardInstanceId: 'pack_p2_a' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.state.phase).toBe('PRELUDE_TWIST_OF_FATE');
    expect(res.state.interruptStack[0]?.type).toBe('RESOLVE_TWIST_OF_FATE');
    expect(res.state.interruptStack[0]?.targetPlayerId).toBe('p1');
    const revealed = res.state.interruptStack[0]!.payload.revealedCards as CardInstance[];
    expect(revealed).toHaveLength(2);
    expect(revealed.every((c) => c.cardId !== 73)).toBe(true);

    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { keepCardInstanceId: revealed[0]!.instanceId },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.phase).toBe('PRELUDE_SPLIT');
    expect(res.state.prelude!.draftedCards.p1).toHaveLength(9);
    // All #73 copies removed from drawPile and discardPile
    expect(res.state.drawPile.some((c) => c.cardId === 73)).toBe(false);
    expect(res.state.discardPile.some((c) => c.cardId === 73)).toBe(false);
  });

  it('#74 Potion of the Ancients: executes 2 chosen modes in exact order (GAIN_4_ENERGY -> overflow -> TRANSMUTE_RESERVE) then sacrifices self', () => {
    const s = makePodState();
    s.players[0]!.inPlay = [makeCard(74, 'pot_anc', 'p1'), makeCard(8, 'purse_1', 'p1')]; // Purse of Io (+1/energy)
    s.players[0]!.reserve = ['water', 'water', 'water', 'water']; // 4 in reserve -> +4 = 8 -> overflow 1 -> 7 * (4+1) = 35 crystals!

    let res = dispatch(s, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'pot_anc' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.type).toBe('CHOOSE_ANCIENTS_POTION_TWO_MODES');

    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { firstMode: 'GAIN_4_ENERGY', secondMode: 'TRANSMUTE_RESERVE' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.type).toBe('CHOOSE_GAIN_ENERGY');

    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { elements: ['fire', 'fire', 'fire', 'fire'] },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Overflow interrupt must run BEFORE secondMode (TRANSMUTE_RESERVE)!
    expect(res.state.interruptStack[0]?.type).toBe('DISCARD_EXCESS_ENERGY');
    expect(res.state.players[0]!.crystals).toBe(0);

    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { elements: ['water'] },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.crystals).toBe(35); // 7 * 5
    expect(res.state.players[0]!.reserve).toHaveLength(0);
    expect(res.state.players[0]!.inPlay.some((c) => c.instanceId === 'pot_anc')).toBe(false);
    expect(res.state.players[0]!.turnFlags.canTransmuteThisTurn).toBe(false);
  });

  it("#75 Ethiel's Fountain & #76 Dial of Colof & #82 Chrono-Ring: round-end timing and time-track triggers", () => {
    const s = makePodState();
    s.players[0]!.hand = [];
    s.players[0]!.libraryYear2 = [makeCard(1, 'y2_1', 'p1')];
    s.board.month = 12;
    s.board.season = 'autumn';
    // Force unpicked die face to have 3 pips
    const unpicked = s.board.currentRoundDice.find((d) => d.id === s.board.unpickedDieId)!;
    const threePipFaceIdx = unpicked.faces.findIndex((f) => f.pips === 3);
    unpicked.currentFaceIndex = threePipFaceIdx;

    s.players[0]!.inPlay = [
      makeCard(75, 'fountain', 'p1'),
      makeCard(76, 'colof', 'p1'),
      makeCard(82, 'chrono', 'p1'),
    ];
    s.players[1]!.inPlay = []; // p1 has more cards than p2 -> Dial of Colof triggers!
    s.playersActedThisPhase = 1;

    let res = dispatch(s, { playerId: 'p1', type: 'END_TURN' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Ethiel's Fountain already granted +3 BEFORE year 2 library unlock!
    expect(res.state.players[0]!.crystals).toBe(3);
    // Dial of Colof asks whether to reroll unpicked time die
    expect(res.state.interruptStack[0]?.onResolveEffectId).toBe('CARD_76_COLOF_REROLL');

    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { reroll: false },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Time die moved 3 pips -> Chrono-Ring triggers!
    expect(res.state.interruptStack[0]?.onResolveEffectId).toBe('CARD_82_CHRONO_RING');

    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { mode: 'CRYSTALS_4' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.crystals).toBe(7); // 3 + 4
    expect(res.state.board.year).toBe(2);
    expect(res.state.players[0]!.hand.map((c) => c.instanceId)).toContain('y2_1');
  });

  it('#77 Chalice of Eternity: stores 1 energy at round end and activates with 4 energies to free-summon 1 of top 4', () => {
    const s = makePodState();
    s.players[0]!.inPlay = [
      makeCard(77, 'chalice', 'p1', { storedEnergies: ['water', 'earth', 'fire', 'air'] }),
    ];
    s.drawPile.push(
      makeCard(1, 'top_a', null),
      makeCard(3, 'top_b', null),
      makeCard(22, 'top_c', null),
      makeCard(56, 'top_lantern', null), // cannotEnterPlayViaOtherCards
    );

    let res = dispatch(s, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'chalice' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.inPlay[0]!.storedEnergies).toHaveLength(0);
    expect(res.state.interruptStack[0]?.onResolveEffectId).toBe('CARD_77_CHALICE_FREE_SUMMON');

    // Reject #56 Mesodae's Lantern
    const badRes = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { selectedInstanceIds: ['top_lantern'] },
    });
    expect(badRes.ok).toBe(false);

    // Free summon #03 Amulet of Earth (+9 crystals)
    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { selectedInstanceIds: ['top_b'] },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.inPlay.some((c) => c.instanceId === 'top_b')).toBe(true);
    expect(res.state.players[0]!.crystals).toBe(9);
  });

  it('#78 Staff of Winter: winter universal earth for cost, transmutation (3/energy), & Horn of Plenty; activates by discarding hand ITEM for 3 energy', () => {
    const s = makePodState();
    s.board.season = 'winter';
    s.players[0]!.inPlay = [makeCard(78, 'winter_staff', 'p1')];
    s.players[0]!.reserve = ['water', 'fire', 'air'];
    s.players[0]!.hand = [
      makeCard(3, 'earth_amulet', 'p1'), // costs 2 earth!
      makeCard(22, 'cube_in_hand', 'p1'), // ITEM in hand for activation
    ];

    // Summon #03 (cost 2 earth) using water + fire from reserve in winter!
    let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'earth_amulet' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.reserve).toHaveLength(1);

    // Transmute remaining air in reserve during winter -> 3 crystals (earth rate) instead of 1!
    const s2 = cloneState(res.state);
    s2.players[0]!.turnFlags.canTransmuteThisTurn = true;
    res = dispatch(s2, {
      playerId: 'p1',
      type: 'TRANSMUTE_ENERGY',
      items: [{ source: 'RESERVE', element: s2.players[0]!.reserve[0]! }],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.crystals).toBe(12); // 9 from #03 + 3 from winter earth transmute

    // Activate Staff of Winter: discard ITEM from hand -> gain 3 energy
    res = dispatch(res.state, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'winter_staff' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.type).toBe('CHOOSE_DISCARD_HAND_CARD');
    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { kind: 'HAND', cardInstanceId: 'cube_in_hand' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.type).toBe('CHOOSE_GAIN_ENERGY');
    expect(res.state.interruptStack[0]?.payload.count).toBe(3);
  });

  it('#79 Sepulchral Amulet: splits top 3 discard cards to hand / top of deck / bottom of deck', () => {
    const s = makePodState();
    s.discardPile = [
      makeCard(1, 'd_1', null),
      makeCard(2, 'd_2', null),
      makeCard(3, 'd_3', null),
    ];
    s.players[0]!.reserve = ['fire', 'fire'];
    s.players[0]!.hand = [makeCard(79, 'sep_1', 'p1')];

    let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'sep_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.type).toBe('ARRANGE_SEPULCHRAL_THREE');

    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { toHandId: 'd_3', toTopDeckId: 'd_2', toBottomDeckId: 'd_1' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.hand.map((c) => c.instanceId)).toContain('d_3');
    expect(res.state.drawPile[res.state.drawPile.length - 1]?.instanceId).toBe('d_2');
    expect(res.state.drawPile[0]?.instanceId).toBe('d_1');
  });

  it("#80 Eolis's Replicator & #999 Replica: creates 7-pt Replica, removes from game on bounce/sacrifice (never discard/hand)", () => {
    const s = makePodState();
    s.players[0]!.inPlay = [makeCard(80, 'rep_1', 'p1')];
    s.players[0]!.reserve = ['water'];

    let res = dispatch(s, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'rep_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.board.replicaStockpileRemaining).toBe(9);
    const replica = res.state.players[0]!.inPlay.find((c) => c.cardId === 999);
    expect(replica).toBeDefined();

    // Summon #17 Amsug Longneck and choose the Replica to bounce -> removed from game (not in hand, not in discard!)
    const s2 = cloneState(res.state);
    s2.players[0]!.hand = [makeCard(17, 'amsug_1', 'p1')];
    s2.players[0]!.reserve = ['water', 'air'];
    res = dispatch(s2, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'amsug_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { cardInstanceId: replica!.instanceId },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.hand.some((c) => c.cardId === 999)).toBe(false);
    expect(res.state.discardPile.some((c) => c.cardId === 999)).toBe(false);
    expect(res.events.some((e) => e.type === 'CARD_REMOVED_FROM_GAME' && e.cardId === 999)).toBe(true);
  });

  it('#81 Estorian Harp: discards 2 same-color energies for +1 gauge & +3 crystals even when gauge is already 15', () => {
    const s = makePodState();
    s.players[0]!.summoningGauge = 15;
    s.players[0]!.inPlay = [makeCard(81, 'harp_1', 'p1')];
    s.players[0]!.reserve = ['fire', 'fire'];

    const res = dispatch(s, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'harp_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.summoningGauge).toBe(15);
    expect(res.state.players[0]!.crystals).toBe(3);
    expect(res.state.players[0]!.reserve).toHaveLength(0);
  });

  it("#83 Arus's Mimicry & #84 Carnivora Strombosea: sacrifice/discard for +12 crystals; 0-reserve peek with gauge floor", () => {
    const s = makePodState();
    s.players[0]!.hand = [makeCard(83, 'mimic_1', 'p1')]; // no other hand cards -> can sacrifice self!
    s.players[0]!.reserve = ['water', 'earth', 'air'];

    let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'mimic_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.type).toBe('CHOOSE_DISCARD_HAND_CARD');
    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { kind: 'IN_PLAY', cardInstanceId: 'mimic_1' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.crystals).toBe(12);

    // #84 Carnivora Strombosea: gauge full forbids TAKE_TO_HAND, gauge > inPlay allows TAKE_TO_HAND (-1 gauge)
    const s2 = makePodState();
    s2.players[0]!.inPlay = [makeCard(84, 'carn_1', 'p1')];
    s2.players[0]!.summoningGauge = 1; // full -> cannot take to hand
    s2.players[0]!.reserve = [];
    s2.playersActedThisPhase = 1;

    res = dispatch(s2, { playerId: 'p1', type: 'END_TURN' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.onResolveEffectId).toBe('CARD_84_CARNIVORA');
    expect(res.state.interruptStack[0]?.payload.canDrawToHand).toBe(false);

    const badTake = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { action: 'TAKE_TO_HAND' },
    });
    expect(badTake.ok).toBe(false);

    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { action: 'PUT_BACK' },
    });
    expect(res.ok).toBe(true);
  });

  it('#85 Urmian Psychic Cage: intercepts next summon (Option A discards incoming with no refund; Option B sacrifices another card and summons)', () => {
    const s = makePodState();
    s.players[1]!.inPlay = [makeCard(85, 'cage_p2', 'p2', { metadata: { hasTrapToken: true } })];
    s.players[0]!.inPlay = [makeCard(22, 'cube_p1', 'p1')];
    s.players[0]!.hand = [makeCard(3, 'earth_am_1', 'p1')]; // cost 2 earth, +9 crystals onSummon
    s.players[0]!.reserve = ['earth', 'earth'];

    let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'earth_am_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.type).toBe('RESOLVE_URMIAN_TRAP');
    // Cost already paid, onSummon NOT yet triggered
    expect(res.state.players[0]!.reserve).toHaveLength(0);
    expect(res.state.players[0]!.crystals).toBe(0);

    // Branch A: discard incoming card, no refund, trap token consumed
    const resA = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { action: 'DISCARD_INCOMING' },
    });
    expect(resA.ok).toBe(true);
    if (!resA.ok) return;
    expect(resA.state.players[0]!.crystals).toBe(0);
    expect(resA.state.players[0]!.inPlay.some((c) => c.instanceId === 'earth_am_1')).toBe(false);
    expect(resA.state.players[1]!.inPlay[0]!.metadata?.hasTrapToken).toBe(false);

    // Branch B: sacrifice cube_p1 -> earth_am_1 enters play and grants +9 crystals!
    const resB = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { action: 'SACRIFICE_IN_PLAY', sacrificeCardInstanceId: 'cube_p1' },
    });
    expect(resB.ok).toBe(true);
    if (!resB.ok) return;
    expect(resB.state.players[0]!.inPlay.some((c) => c.instanceId === 'cube_p1')).toBe(false);
    expect(resB.state.players[0]!.inPlay.some((c) => c.instanceId === 'earth_am_1')).toBe(true);
    expect(resB.state.players[0]!.crystals).toBe(9);
  });

  it('#86 Servant of Ragfield & #89 Otus the Oracle: clockwise >=10 crystal draw/gauge choice & public Otus summon zone', () => {
    const s = makePodState();
    s.players[0]!.crystals = 10;
    s.players[1]!.crystals = 9; // below 10 -> skipped
    s.players[0]!.reserve = ['fire', 'air'];
    s.players[0]!.hand = [makeCard(86, 'serv_1', 'p1')];

    let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'serv_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.onResolveEffectId).toBe('CARD_86_SERVANT_DECISION');
    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { action: 'DISCARD_FOR_GAUGE' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.summoningGauge).toBe(9);

    // #89 Otus the Oracle
    const s2 = makePodState();
    s2.drawPile.push(makeCard(1, 'otus_c1', null), makeCard(3, 'otus_c2', null));
    s2.players[0]!.reserve = ['water', 'air', 'earth', 'earth'];
    s2.players[0]!.hand = [makeCard(89, 'otus_1', 'p1')];

    res = dispatch(s2, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'otus_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.board.otusZone).toHaveLength(1);
    expect(res.state.board.otusZone[0]!.cards).toHaveLength(2);

    // Summon #03 from Otus zone (counts as normal summon!)
    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: 'otus_c2',
      fromZone: 'OTUS',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.crystals).toBe(9);
    expect(res.state.players[0]!.turnFlags.summonedFromOtusThisTurn).toBe(true);

    // Second summon from Otus in the same turn is rejected
    const res2 = dispatch(res.state, {
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: 'otus_c1',
      fromZone: 'OTUS',
    });
    expect(res2.ok).toBe(false);
  });

  it('#87 Argosian Tangleweed & #88 Io\'s Minion: deadbolt silences opponent familiar (including Arcano Leech & Io\'s Minion), unlocks on leave play, Io\'s Minion blocks crystal gain & transfers left', () => {
    const s = makePodState();
    s.players[1]!.inPlay = [makeCard(33, 'leech_p2', 'p2')]; // normally taxes +1 crystal
    s.players[0]!.crystals = 1; // pay 1 tax to summon #87
    s.players[0]!.reserve = ['earth', 'air'];
    s.players[0]!.hand = [makeCard(87, 'tangle_1', 'p1'), makeCard(71, 'free_after', 'p1')];

    let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'tangle_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.onResolveEffectId).toBe('CARD_87_TANGLEWEED_TARGET');
    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { targetCardInstanceId: 'leech_p2' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(isCardSilenced(res.state, res.state.players[1]!.inPlay[0]!)).toBe(true);

    // Now p1 has 0 crystals, yet CAN summon free_after because leech_p2 is silenced!
    res = dispatch(res.state, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'free_after' });
    expect(res.ok).toBe(true);

    // #88 Io's Minion: initial summon +1 air & +1 gauge, blocks all crystal gain, activates (1 air) to transfer left
    const s2 = makePodState();
    s2.players[0]!.reserve = ['air'];
    s2.players[0]!.hand = [
      makeCard(88, 'minion_1', 'p1'),
      makeCard(29, 'olaf_statue', 'p1'), // +20 crystals -> should be BLOCKED!
    ];
    res = dispatch(s2, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'minion_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.summoningGauge).toBe(9);
    expect(res.state.players[0]!.reserve).toEqual(['air']);

    // Try gaining crystals via #29 Olaf's Blessed Statue -> blocked to 0!
    const s3 = cloneState(res.state);
    s3.players[0]!.reserve.push('water', 'water', 'water');
    res = dispatch(s3, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'olaf_statue' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.crystals).toBe(0);
    expect(res.events.some((e) => e.type === 'CRYSTAL_GAIN_BLOCKED' && e.blockedAmount === 20)).toBe(true);

    // Activate Io's Minion (pay 1 air) -> straightens and transfers to p2 (ignoring p2's summoning gauge!)
    const s4 = cloneState(res.state);
    s4.players[1]!.summoningGauge = 0;
    res = dispatch(s4, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: 'minion_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.inPlay.some((c) => c.instanceId === 'minion_1')).toBe(false);
    const passed = res.state.players[1]!.inPlay.find((c) => c.instanceId === 'minion_1');
    expect(passed).toBeDefined();
    expect(passed?.isTapped).toBe(false);
  });

  it('#90 Crafty Nightshade & #91 Igramul the Banisher: gives 1 hand card to opponent with fewest inPlay; declares name, reveals hands, discards all copies, gains cost energies once', () => {
    const s = makePodState(3);
    s.players[0]!.inPlay = []; // even though p1 has 0, must give to opponent with fewest!
    s.players[1]!.inPlay = [makeCard(22, 'p2_c1', 'p2'), makeCard(22, 'p2_c2', 'p2')];
    s.players[2]!.inPlay = [makeCard(22, 'p3_c1', 'p3')]; // fewest among opponents (1 < 2)
    s.players[0]!.reserve = ['fire'];
    s.players[0]!.hand = [makeCard(90, 'nightshade_1', 'p1')];

    let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'nightshade_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[0]!.hand).toHaveLength(2);
    expect(res.state.interruptStack[0]?.onResolveEffectId).toBe('CARD_90_NIGHTSHADE_GIVE');
    expect(res.state.interruptStack[0]?.payload.eligibleRecipientIds).toEqual(['p3']);

    const giftId = res.state.players[0]!.hand[0]!.instanceId;
    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { cardInstanceId: giftId, targetPlayerId: 'p3' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.players[2]!.hand.map((c) => c.instanceId)).toContain(giftId);

    // #91 Igramul the Banisher: 3-player game, declare #72 Magma Core (cost 2 fire in 3p), opponents discard 2 copies total -> p1 gains 2 fire ONCE!
    const s2 = makePodState(3);
    s2.players[0]!.crystals = 3;
    s2.players[0]!.hand = [makeCard(91, 'igramul_1', 'p1')];
    s2.players[1]!.hand = [makeCard(72, 'm_p2', 'p2'), makeCard(1, 'other_p2', 'p2')];
    s2.players[2]!.hand = [makeCard(72, 'm_p3', 'p3')];

    res = dispatch(s2, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'igramul_1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.interruptStack[0]?.type).toBe('DECLARE_IGRAMUL_CARD_NAME');

    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: res.state.interruptStack[0]!.id,
      choice: { declaredCardId: 72 },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.events.some((e) => e.type === 'HAND_REVEALED' && e.declaredCardId === 72)).toBe(true);
    expect(res.state.players[1]!.hand.map((c) => c.instanceId)).toEqual(['other_p2']);
    expect(res.state.players[2]!.hand).toHaveLength(0);
    // Only gains 2 fire ONCE (even though 2 copies were discarded!)
    expect(res.state.players[0]!.reserve).toEqual(['fire', 'fire']);
  });
});
