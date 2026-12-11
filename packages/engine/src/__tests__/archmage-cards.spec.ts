import type { ElementType, PlayerCount } from '@seasons/game-data';
import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  dispatch,
  getCardActivatability,
  getCardSummonability,
  type CardInstance,
  type GameState,
} from '../index';

function cloneState(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

function makeCard(cardId: number, copy: 1 | 2 = 1, ownerId: string | null = 'p1'): CardInstance {
  return {
    instanceId: `card_${String(cardId).padStart(2, '0')}_${copy}`,
    cardId,
    ownerId,
    isTapped: false,
    storedEnergies: [],
  };
}

function createTurnState(options?: {
  playerCount?: PlayerCount;
  useBgaBalanceErrata?: boolean;
  finiteEnergyPool?: boolean;
  year?: 1 | 2 | 3;
  month?: number;
  season?: 'winter' | 'spring' | 'summer' | 'autumn';
}): GameState {
  const playerCount = options?.playerCount ?? 2;
  const players = Array.from({ length: playerCount }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `P${idx + 1}`,
  }));

  const { state } = createInitialGameState({
    config: {
      playerCount,
      difficulty: 'APPRENTICE',
      seed: 12345,
      useBgaBalanceErrata: options?.useBgaBalanceErrata ?? true,
      finiteEnergyPool: options?.finiteEnergyPool ?? true,
    },
    players,
    initialFirstPlayerIndex: 0,
  });

  // Pick dice to enter P1's PLAYER_TURN cleanly
  let cur = state;
  for (let i = 0; i < playerCount; i++) {
    const pid = `p${i + 1}`;
    const taken = new Set(cur.players.map((p) => p.selectedDieId).filter(Boolean));
    const die = cur.board.currentRoundDice.find((d) => !taken.has(d.id))!;
    const res = dispatch(cur, { playerId: pid, type: 'PICK_DIE', dieId: die.id });
    if (!res.ok) throw new Error(res.message);
    cur = res.state;
  }

  // Clone and clean resources/cards for deterministic unit test setup
  const clean: GameState = cloneState(cur);
  clean.interruptStack = [];
  clean.pendingTriggers = [];
  clean.board.year = options?.year ?? 1;
  clean.board.month = options?.month ?? 1;
  clean.board.season = options?.season ?? 'winter';
  clean.energyStockpile = { water: 16, earth: 16, fire: 16, air: 16 };
  for (const p of clean.players) {
    p.crystals = 0;
    p.summoningGauge = 10;
    p.reserve = [];
    p.hand = [];
    p.inPlay = [];
    p.libraryYear2 = [];
    p.libraryYear3 = [];
    p.turnFlags.canTransmuteThisTurn = false;
  }
  return clean;
}

function setReserve(state: GameState, playerId: string, energies: ElementType[]): void {
  const p = state.players.find((x) => x.id === playerId)!;
  p.reserve = [...energies];
  if (state.config.finiteEnergyPool) {
    for (const el of energies) {
      state.energyStockpile[el] = Math.max(0, state.energyStockpile[el] - 1);
    }
  }
}

describe('M4 Archmage Cards (31–50) Comprehensive Matrix', () => {
  describe('Batch 4A (#32, #37, #43, #44, #45, #46, #48)', () => {
    it('#32 Tree of Light: supports both pay-3-crystals->gain-1-energy and discard-1-energy->enable-transmute', () => {
      const s1 = createTurnState();
      const tree1 = makeCard(32, 1, 'p1');
      s1.players[0]!.inPlay.push(tree1);
      s1.players[0]!.crystals = 5;

      let res = dispatch(s1, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: tree1.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const int1 = res.state.interruptStack[0]!;
      expect(int1.onResolveEffectId).toBe('CARD_32_TREE_OF_LIGHT');

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: int1.id,
        choice: { mode: 'GAIN_ENERGY' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(2);

      const gainInt = res.state.interruptStack[0]!;
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: gainInt.id,
        choice: { elements: ['earth'] },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.reserve).toEqual(['earth']);

      // Branch B: discard 1 energy from Water Amulet -> enable transmutation
      const s2 = createTurnState();
      const tree2 = makeCard(32, 1, 'p1');
      const amulet = makeCard(4, 1, 'p1');
      amulet.storedEnergies = ['water'];
      s2.energyStockpile.water -= 1;
      s2.players[0]!.inPlay.push(tree2, amulet);

      res = dispatch(s2, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: tree2.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: {
          mode: 'ENABLE_TRANSMUTE',
          energySource: { source: 'CARD', cardInstanceId: amulet.instanceId, element: 'water' },
        },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.turnFlags.canTransmuteThisTurn).toBe(true);
      expect(res.state.players[0]!.inPlay.find((c) => c.cardId === 4)!.storedEnergies).toEqual([]);
    });

    it('#37 Dragon Skull: sacrifices 3 in-play cards (can include self) for 15 crystals without #08 Purse of Io bonus', () => {
      const s = createTurnState();
      const skull = makeCard(37, 1, 'p1');
      const purse = makeCard(8, 1, 'p1');
      const cube = makeCard(22, 1, 'p1');
      s.players[0]!.inPlay.push(skull, purse);
      expect(getCardActivatability(s, 'p1', skull.instanceId).canActivate).toBe(false);

      s.players[0]!.inPlay.push(cube);
      expect(getCardActivatability(s, 'p1', skull.instanceId).canActivate).toBe(true);

      let res = dispatch(s, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: skull.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { cardInstanceIds: [skull.instanceId, purse.instanceId, cube.instanceId] },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.inPlay).toHaveLength(0);
      expect(res.state.players[0]!.crystals).toBe(15); // No Purse of Io bonus
    });

    it('#43 Idol of the Familiar: respects BGA vs 2012 errata on summon and allows 0-familiar activation triggering #41', () => {
      // BGA errata = true -> +10 on summon
      const sBga = createTurnState({ useBgaBalanceErrata: true });
      const idol1 = makeCard(43, 1, 'p1');
      sBga.players[0]!.hand.push(idol1);
      setReserve(sBga, 'p1', ['water', 'earth', 'fire', 'air']);
      // Opponent has #41 Thieving Fairies
      sBga.players[1]!.inPlay.push(makeCard(41, 1, 'p2'));

      let res = dispatch(sBga, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: idol1.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(10);

      // 0 familiars in play -> STILL legal to activate! Yields 0 crystals, triggers opponent #41 (+2 crystals to P2, -1 from P1)
      expect(getCardActivatability(res.state, 'p1', idol1.instanceId).canActivate).toBe(true);
      res = dispatch(res.state, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: idol1.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(9);
      expect(res.state.players[1]!.crystals).toBe(2);

      // 2012 legacy = false -> 0 on summon, +N on activate
      const sLegacy = createTurnState({ useBgaBalanceErrata: false });
      const idol2 = makeCard(43, 1, 'p1');
      sLegacy.players[0]!.hand.push(idol2);
      sLegacy.players[0]!.inPlay.push(makeCard(10, 1, 'p1'), makeCard(11, 1, 'p1'));
      setReserve(sLegacy, 'p1', ['water', 'earth', 'fire', 'air']);

      res = dispatch(sLegacy, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: idol2.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(0);

      res = dispatch(res.state, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: idol2.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(2);
    });

    it('#44 Necrotic Kriss: discards hand familiar or sacrifices in-play familiar for 4 any energies', () => {
      const s = createTurnState();
      const kriss = makeCard(44, 1, 'p1');
      const familiarInHand = makeCard(10, 1, 'p1');
      s.players[0]!.inPlay.push(kriss);
      expect(getCardActivatability(s, 'p1', kriss.instanceId).canActivate).toBe(false);

      s.players[0]!.hand.push(familiarInHand);
      expect(getCardActivatability(s, 'p1', kriss.instanceId).canActivate).toBe(true);

      let res = dispatch(s, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: kriss.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { zone: 'HAND', cardInstanceId: familiarInHand.instanceId },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.hand).toHaveLength(0);

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { elements: ['water', 'earth', 'fire', 'air'] },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.reserve).toEqual(['water', 'earth', 'fire', 'air']);
    });

    it('#45 Lantern of Xidit & #46 Sealed Chest of Urm: end-game scoring with Grimoire, Hourglass, containers, and Damned Soul', () => {
      // Year 3 Month 12 (autumn), unpicked die has >= 1 pip -> crosses season to winter -> triggers Hourglass (#27) BEFORE game end!
      const s = createTurnState({ year: 3, month: 12, season: 'autumn' });
      const lantern = makeCard(45, 1, 'p1');
      const chest = makeCard(46, 1, 'p1');
      const grimoire = makeCard(18, 1, 'p1');
      const hourglass = makeCard(27, 1, 'p1');
      const waterAmulet = makeCard(4, 1, 'p1');
      waterAmulet.storedEnergies = ['water', 'water']; // MUST NOT count for Lantern
      const cauldron = makeCard(35, 1, 'p1');
      cauldron.storedEnergies = ['fire', 'fire']; // MUST NOT count for Lantern
      s.energyStockpile.water -= 2;
      s.energyStockpile.fire -= 2;

      // Put 8 energies in reserve (allowed by Grimoire cap 10) + 1 familiar in HAND (does not break Chest!)
      setReserve(s, 'p1', ['air', 'air', 'air', 'air', 'earth', 'earth', 'fire', 'water']);
      s.players[0]!.inPlay.push(lantern, chest, grimoire, hourglass, waterAmulet, cauldron);
      s.players[0]!.hand.push(makeCard(10, 1, 'p1')); // familiar in hand

      // P2 also has Chest #46 BUT has Damned Soul of Onys #50 (FAMILIAR) in play -> breaks P2's Chest!
      s.players[1]!.inPlay.push(makeCard(46, 2, 'p2'), makeCard(50, 1, 'p2'));

      // Finish round: P1 END_TURN -> P2 END_TURN -> ROUND_END -> season change triggers #27 Hourglass -> GAME_OVER
      let res = dispatch(s, { playerId: 'p1', type: 'END_TURN' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      res = dispatch(res.state, { playerId: 'p2', type: 'END_TURN' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      // Resolve Year 3 end-of-year season change Hourglass #27 (+1 energy -> 9 total in reserve!)
      expect(res.state.interruptStack).toHaveLength(1);
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { elements: ['earth'] },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.state.phase).toBe('GAME_OVER');
      const p1Score = res.state.finalScores!.find((x) => x.playerId === 'p1')!;
      const p2Score = res.state.finalScores!.find((x) => x.playerId === 'p2')!;

      // P1: Lantern = 9 reserve * 3 = 27 (Water Amulet & Cauldron ignored) + Chest = 20 => 47 endGameBonus
      expect(p1Score.endGameBonus).toBe(47);
      // P2: Chest broken by #50 Damned Soul of Onys => 0 endGameBonus
      expect(p2Score.endGameBonus).toBe(0);
    });

    it('#48 Pendant of Ragnor: gains 1 energy per other ITEM in play (2nd copy counts 1st)', () => {
      const s = createTurnState();
      const p1First = makeCard(48, 1, 'p1');
      const familiar = makeCard(10, 1, 'p1');
      const p1Second = makeCard(48, 2, 'p1');
      s.players[0]!.inPlay.push(p1First, familiar);
      s.players[0]!.hand.push(p1Second);
      setReserve(s, 'p1', ['water', 'fire', 'air']);

      let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: p1Second.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack[0]!.payload.count).toBe(1); // counts 1st Pendant, ignores familiar & self

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { elements: ['earth'] },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.reserve).toEqual(['earth']);
    });
  });

  describe('Batch 4B (#31, #34, #35, #36, #42, #47)', () => {
    it('#31 Elemental Amulet: requires 1..4 distinct elements, works with #20 discount, and triggers all 4 on FREE_EFFECT', () => {
      const s = createTurnState({ useBgaBalanceErrata: true });
      const ea = makeCard(31, 1, 'p1');
      const handOfFortune = makeCard(20, 1, 'p1');
      s.players[0]!.inPlay.push(handOfFortune);
      s.players[0]!.hand.push(ea);
      setReserve(s, 'p1', ['water']); // Only 1 water, but with #20 we can choose ['water', 'earth'] and pay 1 water!

      // Reject 0 chosen elements
      const badZero = dispatch(s, {
        playerId: 'p1',
        type: 'SUMMON_CARD',
        cardInstanceId: ea.instanceId,
        payment: { chosenElements: [] },
      });
      expect(badZero.ok).toBe(false);

      // Choose ['water', 'earth']: Hand of Fortune discounts 'earth', pays 1 'water', triggers BOTH earth (+5c) & water (+2 energy)
      let res = dispatch(s, {
        playerId: 'p1',
        type: 'SUMMON_CARD',
        cardInstanceId: ea.instanceId,
        payment: { chosenElements: ['water', 'earth'] },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(5);
      expect(res.state.players[0]!.reserve).toEqual([]); // Water already spent before gaining 2
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_GAIN_ENERGY');
      expect(res.state.interruptStack[0]!.payload.count).toBe(2);

      // Free summon via #09 Divine Chalice -> triggers ALL 4 elements!
      const sFree = createTurnState({ useBgaBalanceErrata: true });
      const chalice = makeCard(9, 1, 'p1');
      const eaFree = makeCard(31, 2, 'p1');
      sFree.players[0]!.summoningGauge = 5;
      sFree.players[0]!.hand.push(chalice);
      setReserve(sFree, 'p1', ['water', 'earth', 'fire', 'air']);
      // Put eaFree near top of drawPile
      sFree.drawPile.push(makeCard(22, 2, null), makeCard(29, 2, null), makeCard(28, 2, null), eaFree);

      res = dispatch(sFree, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: chalice.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const gaugeBefore = res.state.players[0]!.summoningGauge;
      const handBefore = res.state.players[0]!.hand.length;

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { selectedInstanceIds: [eaFree.instanceId] },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(5); // earth
      expect(res.state.players[0]!.hand.length).toBe(handBefore + 1); // fire
      expect(res.state.players[0]!.summoningGauge).toBe(gaugeBefore + 1); // air (BGA)
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_GAIN_ENERGY'); // water (+2)
    });

    it('#34 Crystal Orb: locks branch A (peek -> put back or summon for full 4 energies, unaffected by #20) vs branch B (3c blind discard)', () => {
      // Branch A: Peek & Summon for 4 energies (even with #20 Hand of Fortune, MUST pay 4, NOT 3!)
      const s = createTurnState();
      const orb = makeCard(34, 1, 'p1');
      const handOfFortune = makeCard(20, 1, 'p1');
      const leech = makeCard(33, 1, 'p2');
      const topCard = makeCard(29, 2, null); // Olaf's Blessed Statue (+20c)
      s.players[0]!.inPlay.push(orb, handOfFortune);
      s.players[1]!.inPlay.push(leech); // P1 has 0 crystals, FREE_EFFECT must bypass Arcano Leech!
      s.drawPile.push(topCard);
      setReserve(s, 'p1', ['water', 'earth', 'fire']); // Only 3 energies -> CANNOT summon even with Hand of Fortune!

      let res = dispatch(s, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: orb.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { branch: 'PEEK' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack[0]!.payload.canFreeSummon).toBe(false);

      // Put back on top of drawPile
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { action: 'PUT_BACK' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.drawPile[res.state.drawPile.length - 1]!.instanceId).toBe(topCard.instanceId);

      // Now give 4th energy & untap Orb -> Peek & Summon bypasses Arcano Leech with 0 crystals!
      const s2 = cloneState(res.state);
      s2.players[0]!.inPlay.find((c) => c.cardId === 34)!.isTapped = false;
      s2.players[0]!.reserve.push('air');
      s2.energyStockpile.air -= 1;

      res = dispatch(s2, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: orb.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { branch: 'PEEK' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { action: 'SUMMON' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.reserve).toHaveLength(0);
      expect(res.state.players[0]!.crystals).toBe(20); // Olaf summoned free!
      expect(res.state.players[1]!.crystals).toBe(0); // Arcano Leech did NOT trigger!

      // Branch B: 3 crystals -> blind discard face-down
      const s3 = createTurnState();
      const orb3 = makeCard(34, 1, 'p1');
      const hiddenTop = makeCard(22, 2, null);
      s3.players[0]!.inPlay.push(orb3);
      s3.players[0]!.crystals = 4;
      s3.drawPile.push(hiddenTop);

      res = dispatch(s3, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: orb3.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { branch: 'BLIND_DISCARD' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(1);
      const discardEv = res.events.find((e) => e.type === 'CARD_DISCARDED');
      expect(discardEv && discardEv.type === 'CARD_DISCARDED' && discardEv.faceUp).toBe(false);
    });

    it('#35 Glutton Cauldron: isolates container from reserve and bursts on 7th token with +15c (no #08) & overflow check', () => {
      const s = createTurnState();
      const cauldron = makeCard(35, 1, 'p1');
      const purse = makeCard(8, 1, 'p1');
      cauldron.storedEnergies = ['water', 'water', 'earth', 'earth', 'fire', 'fire'];
      s.energyStockpile.water -= 2;
      s.energyStockpile.earth -= 2;
      s.energyStockpile.fire -= 2;
      s.players[0]!.inPlay.push(cauldron, purse);
      // 3 tokens currently in reserve -> after loading 1 (leaving 2) and bursting 7 back -> 9 > cap 7 -> overflow 2!
      setReserve(s, 'p1', ['air', 'air', 'air']);

      let res = dispatch(s, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: cauldron.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      // Cauldron sacrificed, +15 crystals (no Purse bonus), 9 energies in reserve, DISCARD_EXCESS_ENERGY pushed!
      expect(res.state.players[0]!.inPlay.some((c) => c.cardId === 35)).toBe(false);
      expect(res.state.players[0]!.crystals).toBe(15);
      expect(res.state.players[0]!.reserve).toHaveLength(9);
      expect(res.state.interruptStack[0]!.type).toBe('DISCARD_EXCESS_ENERGY');

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { elements: ['air', 'air'] },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.reserve).toHaveLength(7);
    });

    it('#36 Vampiric Crown: forces DRAW on empty hand, yields 0 energy on <=0 prestige, and publicly reveals discarded card', () => {
      // Empty hand forces draw; negative prestige card (#42 = -10) yields 0 energy
      const s = createTurnState();
      const crown = makeCard(36, 1, 'p1');
      const cursed = makeCard(42, 1, null);
      s.players[0]!.hand.push(crown);
      setReserve(s, 'p1', ['water', 'air']);
      s.drawPile.push(cursed);

      let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: crown.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.hand.map((c) => c.instanceId)).toEqual([cursed.instanceId]);
      expect(res.state.interruptStack).toHaveLength(0); // -10 prestige -> 0 energies

      // Non-empty hand choosing DISCARD of #22 (30 prestige? use #01 = 6 prestige) -> public discard + 6 energies
      const s2 = createTurnState();
      const crown2 = makeCard(36, 1, 'p1');
      const amuletAir = makeCard(1, 1, 'p1'); // 6 prestige
      s2.players[0]!.hand.push(crown2, amuletAir);
      setReserve(s2, 'p1', ['water', 'air']);

      res = dispatch(s2, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: crown2.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { mode: 'DISCARD', cardInstanceId: amuletAir.instanceId },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const discardEv = res.events.find((e) => e.type === 'CARD_DISCARDED');
      expect(discardEv && discardEv.type === 'CARD_DISCARDED' && discardEv.faceUp).toBe(true);
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_GAIN_ENERGY');
      expect(res.state.interruptStack[0]!.payload.count).toBe(6);
    });

    it('#42 Cursed Treatise of Arus: wipes reserve on SACRIFICE (not Water Amulet/Cauldron), but NOT on BOUNCE', () => {
      const s = createTurnState();
      const treatise = makeCard(42, 1, 'p1');
      const waterAmulet = makeCard(4, 1, 'p1');
      waterAmulet.storedEnergies = ['water'];
      s.energyStockpile.water -= 1;
      const amsug = makeCard(17, 1, 'p2');
      s.players[0]!.inPlay.push(treatise, waterAmulet);
      setReserve(s, 'p1', ['fire', 'earth']);

      // Bounce via #17 Amsug -> reserve MUST remain intact!
      const sBounce = cloneState(s);
      sBounce.activePlayerIndex = 1;
      sBounce.players[1]!.hand.push(amsug);
      setReserve(sBounce, 'p2', ['water', 'air']);
      let res = dispatch(sBounce, { playerId: 'p2', type: 'SUMMON_CARD', cardInstanceId: amsug.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { cardInstanceId: treatise.instanceId },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.reserve).toEqual(['fire', 'earth']);

      // Sacrifice via #10 Syllas -> reserve MUST be wiped, Water Amulet stays intact!
      const sSac = cloneState(s);
      sSac.activePlayerIndex = 1;
      const syllas = makeCard(10, 1, 'p2');
      sSac.players[1]!.hand.push(syllas);
      setReserve(sSac, 'p2', ['fire', 'fire', 'fire']);
      res = dispatch(sSac, { playerId: 'p2', type: 'SUMMON_CARD', cardInstanceId: syllas.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { cardInstanceId: treatise.instanceId },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.reserve).toEqual([]);
      expect(res.state.players[0]!.inPlay.find((c) => c.cardId === 4)!.storedEnergies).toEqual(['water']);
    });

    it('#47 Mirror of the Seasons: converts X identical reserve tokens for X crystals and respects finite pool', () => {
      const s = createTurnState({ finiteEnergyPool: true });
      const mirror = makeCard(47, 1, 'p1');
      s.players[0]!.inPlay.push(mirror);
      s.players[0]!.crystals = 5;
      setReserve(s, 'p1', ['water', 'water', 'water', 'fire']);
      s.energyStockpile.earth = 2; // only 2 earth left in pool

      let res = dispatch(s, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: mirror.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      // Reject 3 earth (pool only has 2)
      const failPool = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { fromElement: 'water', toElement: 'earth', count: 3 },
      });
      expect(failPool.ok).toBe(false);

      // Succeed with 2 water -> 2 earth for 2 crystals
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { fromElement: 'water', toElement: 'earth', count: 2 },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(3);
      expect(res.state.players[0]!.reserve.filter((e) => e === 'earth')).toHaveLength(2);
      expect(res.state.players[0]!.reserve.filter((e) => e === 'water')).toHaveLength(1);
    });
  });

  describe('Batch 4C (#33, #38, #39, #40, #41, #49, #50)', () => {
    it('#33 Arcano Leech + #49 Sid Nightshade: blocks 0-cost summons at 0 crystals and pays tax BEFORE checking strict lead', () => {
      const s = createTurnState();
      const leech = makeCard(33, 1, 'p2');
      const boots = makeCard(7, 1, 'p1'); // 0-cost card!
      const sid = makeCard(49, 1, 'p1');
      s.players[1]!.inPlay.push(leech);
      s.players[0]!.hand.push(boots, sid);
      setReserve(s, 'p1', ['earth']);

      // At 0 crystals, P1 cannot even summon 0-cost Temporal Boots!
      expect(getCardSummonability(s, 'p1', boots.instanceId).canSummon).toBe(false);

      // Give P1 11 crystals and P2 10 crystals -> P1 leads by 1 BEFORE tax,
      // but paying 1 tax makes P1=10 and P2=11 -> Sid MUST NOT trigger!
      s.players[0]!.crystals = 11;
      s.players[1]!.crystals = 10;
      let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: sid.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(10);
      expect(res.state.players[1]!.crystals).toBe(11);

      // When P1 has 13 vs P2 10 -> after 1 tax P1=12 > P2=11 -> Sid steals 5 -> P1=17, P2=6!
      const s2 = createTurnState();
      s2.players[1]!.inPlay.push(makeCard(33, 1, 'p2'));
      const sid2 = makeCard(49, 1, 'p1');
      s2.players[0]!.hand.push(sid2);
      setReserve(s2, 'p1', ['earth']);
      s2.players[0]!.crystals = 13;
      s2.players[1]!.crystals = 10;

      res = dispatch(s2, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: sid2.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(17);
      expect(res.state.players[1]!.crystals).toBe(6);
    });

    it('#38 Demon of Argos: reduces opponent gauge & draws in clockwise playing order without sacrificing over-limit cards', () => {
      const s = createTurnState({ playerCount: 3 });
      // P2 is active player -> clockwise opponents are P3 FIRST, then P1!
      s.activePlayerIndex = 1;
      const demon = makeCard(38, 1, 'p2');
      s.players[1]!.hand.push(demon);
      setReserve(s, 'p2', ['water', 'earth', 'fire', 'air']);

      // P3 has gauge 2 and 2 cards in play -> after -1, gauge=1 < inPlay=2 (NO sacrifice!)
      s.players[2]!.summoningGauge = 2;
      s.players[2]!.inPlay.push(makeCard(22, 1, 'p3'), makeCard(29, 1, 'p3'));
      s.players[0]!.summoningGauge = 3;

      const cardForP1 = makeCard(1, 2, null);
      const cardForP3 = makeCard(2, 2, null);
      s.drawPile.push(cardForP1, cardForP3); // top of deck is cardForP3 -> goes to P3 first!

      const res = dispatch(s, { playerId: 'p2', type: 'SUMMON_CARD', cardInstanceId: demon.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.state.players[2]!.summoningGauge).toBe(1);
      expect(res.state.players[2]!.inPlay).toHaveLength(2); // No forced sacrifice
      expect(res.state.players[2]!.hand.map((c) => c.instanceId)).toEqual([cardForP3.instanceId]);
      expect(res.state.players[0]!.summoningGauge).toBe(2);
      expect(res.state.players[0]!.hand.map((c) => c.instanceId)).toEqual([cardForP1.instanceId]);
    });

    it('#39 Titus Deepgaze: collects from paying opponents FIRST, then sacrifices self if any opponent had 0 crystals', () => {
      const s = createTurnState({ playerCount: 3 });
      const titus = makeCard(39, 1, 'p1');
      s.players[0]!.inPlay.push(titus);
      s.players[1]!.crystals = 4; // can pay 1
      s.players[2]!.crystals = 0; // broke!

      let res = dispatch(s, { playerId: 'p1', type: 'END_TURN' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      res = dispatch(res.state, { playerId: 'p2', type: 'END_TURN' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      res = dispatch(res.state, { playerId: 'p3', type: 'END_TURN' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.state.players[0]!.crystals).toBe(1); // Collected from P2 before sacrifice
      expect(res.state.players[1]!.crystals).toBe(3);
      expect(res.state.players[0]!.inPlay.some((c) => c.cardId === 39)).toBe(false);
    });

    it('#40 Air Elemental: converts opponent reserve (incl. Grimoire, excl. containers) to air respecting finite air pool', () => {
      const s = createTurnState({ finiteEnergyPool: true });
      const airEl = makeCard(40, 1, 'p1');
      s.players[0]!.hand.push(airEl);
      setReserve(s, 'p1', ['air', 'air', 'air']);

      const oppAmulet = makeCard(4, 1, 'p2');
      oppAmulet.storedEnergies = ['water'];
      s.energyStockpile.water -= 1;
      s.players[1]!.inPlay.push(makeCard(18, 1, 'p2'), oppAmulet);
      setReserve(s, 'p2', ['water', 'earth', 'fire', 'earth']);

      // Limit air pool so after P1 spends 3 air (returned to pool -> +3), let's set stockpile.air = 0 before summon
      // Actually P1 spends 3 air which returns 3 air to stockpile! So set stockpile.air = 0 -> after spend it becomes 3,
      // wait: let's test pool exhaustion by setting stockpile.air = 0 and P2 having 5 non-air tokens!
      s.players[1]!.reserve.push('fire');
      s.energyStockpile.fire -= 1;
      s.energyStockpile.air = 0; // After P1 pays 3 air -> stockpile.air becomes 3 -> converts 3 of P2's 5 non-air!

      const res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: airEl.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[1]!.reserve.filter((e) => e === 'air')).toHaveLength(3);
      expect(res.state.players[1]!.reserve).toHaveLength(5);
      expect(res.state.energyStockpile.air).toBe(0);
      // Opponent's Water Amulet container MUST remain untouched
      expect(res.state.players[1]!.inPlay.find((c) => c.cardId === 4)!.storedEnergies).toEqual(['water']);
    });

    it('#50 Damned Soul of Onys: +10c/+1W only once on summon, passes ignoring gauge, resets untapped, triggers #41 each pass, -3c at round end', () => {
      const s = createTurnState({ playerCount: 3 });
      const soul = makeCard(50, 1, 'p1');
      s.players[0]!.hand.push(soul);
      setReserve(s, 'p1', ['water']);

      // P2 has summoningGauge = 0 (full!) and water to pass onward; P3 has #41 Thieving Fairies
      s.players[1]!.summoningGauge = 0;
      setReserve(s, 'p2', ['water']);
      s.players[2]!.inPlay.push(makeCard(41, 1, 'p3'));

      // P1 summons #50 -> +10c and +1 water
      let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: soul.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(10);
      expect(res.state.players[0]!.reserve).toEqual(['water']);

      // P1 immediately activates #50 -> passes to P2 (despite P2 gauge=0!), triggers P3's #41 (+2c to P3, -1c from P1)
      res = dispatch(res.state, { playerId: 'p1', type: 'ACTIVATE_CARD', cardInstanceId: soul.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(9);
      expect(res.state.players[2]!.crystals).toBe(2);
      // P2 did NOT receive summon +10c, HAS soul untapped on board despite gauge 0
      expect(res.state.players[1]!.crystals).toBe(0);
      const soulOnP2 = res.state.players[1]!.inPlay.find((c) => c.cardId === 50)!;
      expect(soulOnP2).toBeDefined();
      expect(soulOnP2.isTapped).toBe(false);

      // P1 ends turn -> P2's turn -> P2 activates #50 in the SAME round to pass to P3!
      // P2 has 0 crystals -> still can activate -> P3's #41 still gets +1 extra crystal!
      res = dispatch(res.state, { playerId: 'p1', type: 'END_TURN' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      // Clear any die-gained crystals on P2 to test 0-crystal activation cleanly
      const sP2 = cloneState(res.state);
      sP2.players[1]!.crystals = 0;

      res = dispatch(sP2, { playerId: 'p2', type: 'ACTIVATE_CARD', cardInstanceId: soul.instanceId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[2]!.crystals).toBe(3); // +1 extra from #41 when P2 had 0 crystals!
      expect(res.state.players[2]!.inPlay.some((c) => c.cardId === 50)).toBe(true);

      // End round -> P3 holds #50 at round end -> loses 3 crystals!
      const p3CrystalsBeforeEnd = res.state.players[2]!.crystals;
      res = dispatch(res.state, { playerId: 'p2', type: 'END_TURN' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const p3AfterDie = res.state.players[2]!.crystals;
      res = dispatch(res.state, { playerId: 'p3', type: 'END_TURN' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[2]!.crystals).toBe(Math.max(0, p3AfterDie - 3));
      expect(p3CrystalsBeforeEnd).toBe(3);
    });

    it('2x #41 Thieving Fairies: does NOT prompt RESOLVE_SIMULTANEOUS_TRIGGERS when owner activates a card, and auto-resolves both on opponent activation', () => {
      const s = createTurnState({ playerCount: 2 });
      const ownKairn = makeCard(16, 1, 'p1');
      s.players[0]!.inPlay.push(makeCard(41, 1, 'p1'), makeCard(41, 2, 'p1'), ownKairn);
      s.players[0]!.crystals = 10;
      setReserve(s, 'p1', ['fire']);

      // Owner activates own card -> neither #41 should enqueue or prompt
      let res = dispatch(s, {
        playerId: 'p1',
        type: 'ACTIVATE_CARD',
        cardInstanceId: ownKairn.instanceId,
        payload: { energySource: { source: 'RESERVE', element: 'fire' } },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.pendingTriggers).toHaveLength(0);
      expect(res.state.interruptStack).toHaveLength(0);
      expect(res.state.players[0]!.crystals).toBe(10);

      // Opponent activates a card -> both identical #41 resolve automatically (+2c +2c = +4c to p1, -2c to p2)
      const sOpp = createTurnState({ playerCount: 2 });
      sOpp.activePlayerIndex = 1;
      const oppKairn = makeCard(16, 1, 'p2');
      sOpp.players[0]!.inPlay.push(makeCard(41, 1, 'p1'), makeCard(41, 2, 'p1'));
      sOpp.players[0]!.crystals = 10;
      sOpp.players[1]!.inPlay.push(oppKairn);
      sOpp.players[1]!.crystals = 5;
      setReserve(sOpp, 'p2', ['fire']);

      res = dispatch(sOpp, {
        playerId: 'p2',
        type: 'ACTIVATE_CARD',
        cardInstanceId: oppKairn.instanceId,
        payload: { energySource: { source: 'RESERVE', element: 'fire' } },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack).toHaveLength(0);
      // p1 starts 10 -> Kairn -4 = 6 -> 2x #41 (+2 each) = 10; p2 starts 5 -> -2 = 3
      expect(res.state.players[0]!.crystals).toBe(10);
      expect(res.state.players[1]!.crystals).toBe(3);
    });
  });
});
