import {
  ELEMENTS_ORDER,
  type ElementType,
  type PlayerCount,
} from '@seasons/game-data';
import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  createRuleContext,
  dispatch,
  getReserveCapacity,
  type CardInstance,
  type GameState,
} from '../index';

function cloneState<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function makeCard(cardId: number, ownerId: string, suffix = 't1'): CardInstance {
  return {
    instanceId: `test_c_${cardId}_${suffix}`,
    cardId,
    ownerId,
    isTapped: false,
    storedEnergies: [],
  };
}

/**
 * 构建一个干净的 PLAYER_TURN 沙盒状态（p1 当前行动，无限或有限能量池可配，召唤等级充足）。
 */
function setupTurnSandbox(options?: {
  playerCount?: PlayerCount;
  useBgaBalanceErrata?: boolean;
  finiteEnergyPool?: boolean;
  seed?: number;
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
      useBgaBalanceErrata: options?.useBgaBalanceErrata ?? true,
      finiteEnergyPool: options?.finiteEnergyPool ?? false,
      seed: options?.seed ?? 101,
    },
    players,
    initialFirstPlayerIndex: 0,
  });

  const s = cloneState(state);
  s.phase = 'PLAYER_TURN';
  s.activePlayerIndex = 0;
  s.playersActedThisPhase = 0;
  for (let i = 0; i < s.players.length; i++) {
    s.players[i]!.selectedDieId = s.board.currentRoundDice[i]!.id;
    s.players[i]!.summoningGauge = 10;
    s.players[i]!.hand = [];
    s.players[i]!.inPlay = [];
    s.players[i]!.reserve = [];
    s.players[i]!.crystals = 0;
    s.players[i]!.turnFlags.dieOfMaliceChecked = true;
    s.players[i]!.turnFlags.mandatoryDieResolved = true;
  }
  s.board.unpickedDieId = s.board.currentRoundDice[playerCount]!.id;
  return s;
}

describe('M2 Apprentice Cards 01–30 Spec Matrix', () => {
  // ==================== Batch 2A (7 张) ====================
  describe('Batch 2A: Pure numeric, end-game, and single modifiers (#01, #03, #08, #19, #22, #28, #29)', () => {
    it('#01 Amulet of Air: +2 summoning gauge capped at 15', () => {
      const s = setupTurnSandbox();
      s.players[0]!.summoningGauge = 14;
      s.players[0]!.reserve = ['air', 'air'];
      s.players[0]!.hand = [makeCard(1, 'p1')];

      const res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_1_t1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.summoningGauge).toBe(15);
    });

    it('#03 Amulet of Earth & #29 Olaf Blessed Statue & #22 Runic Cube of Eolis', () => {
      const s = setupTurnSandbox();
      s.players[0]!.reserve = ['earth', 'earth', 'water', 'water', 'water'];
      s.players[0]!.crystals = 20;
      s.players[0]!.hand = [makeCard(3, 'p1'), makeCard(29, 'p1'), makeCard(22, 'p1')];

      let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_3_t1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(29);

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'SUMMON_CARD',
        cardInstanceId: 'test_c_29_t1',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(49);

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'SUMMON_CARD',
        cardInstanceId: 'test_c_22_t1',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(29);
      expect(res.state.players[0]!.inPlay).toHaveLength(3);
    });

    it('#08 Purse of Io: adds +1 crystal per transmuted energy (stackable with 2 copies & enhanced)', () => {
      const s = setupTurnSandbox();
      s.players[0]!.inPlay = [makeCard(8, 'p1', '1'), makeCard(8, 'p1', '2')];
      s.players[0]!.reserve = ['water']; // winter water base = 1
      s.players[0]!.turnFlags.canTransmuteThisTurn = true;
      s.players[0]!.turnFlags.transmuteBonusFromAction = 1; // +1 from bonus, +2 from 2 Purses => 4

      const res = dispatch(s, {
        playerId: 'p1',
        type: 'TRANSMUTE_ENERGY',
        items: [{ source: 'RESERVE', element: 'water' }],
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(4);
    });

    it('#19 Ragfield Helm: +20 end-game bonus ONLY when strictly unique max inPlay (no tie)', () => {
      const sTie = setupTurnSandbox();
      sTie.board.year = 3;
      sTie.board.pendingGameEndAfterRound = true;
      sTie.activePlayerIndex = 1;
      sTie.playersActedThisPhase = 1;
      sTie.players[0]!.inPlay = [makeCard(19, 'p1')];
      sTie.players[1]!.inPlay = [makeCard(1, 'p2')]; // tied at 1 card

      const resTie = dispatch(sTie, { playerId: 'p2', type: 'END_TURN' });
      expect(resTie.ok).toBe(true);
      if (!resTie.ok) return;
      expect(resTie.state.finalScores!.find((x) => x.playerId === 'p1')!.endGameBonus).toBe(0);

      const sWin = cloneState(sTie);
      sWin.players[0]!.inPlay.push(makeCard(3, 'p1')); // 2 vs 1 -> strictly unique max
      const resWin = dispatch(sWin, { playerId: 'p2', type: 'END_TURN' });
      expect(resWin.ok).toBe(true);
      if (!resWin.ok) return;
      expect(resWin.state.finalScores!.find((x) => x.playerId === 'p1')!.endGameBonus).toBe(20);
    });

    it('#28 Scepter of Greatness: counts OTHER items only (2nd Scepter counts 1st Scepter, excludes familiars)', () => {
      const s = setupTurnSandbox();
      s.players[0]!.inPlay = [makeCard(28, 'p1', 'first'), makeCard(10, 'p1', 'fam')]; // 1 item + 1 familiar
      s.players[0]!.reserve = ['water', 'earth', 'fire', 'air'];
      s.players[0]!.hand = [makeCard(28, 'p1', 'second')];

      const res = dispatch(s, {
        playerId: 'p1',
        type: 'SUMMON_CARD',
        cardInstanceId: 'test_c_28_second',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(3); // only 1 other ITEM (#28 first)
    });
  });

  // ==================== Batch 2B (13 张) ====================
  describe('Batch 2B: Ongoing, draw, cost reduction, and solo activations', () => {
    it('#02 Amulet of Fire: reveals 4, keeps 1, discards 3 face-down', () => {
      const s = setupTurnSandbox();
      s.players[0]!.reserve = ['fire', 'fire'];
      s.players[0]!.hand = [makeCard(2, 'p1')];
      const initialDiscardCount = s.discardPile.length;

      const r1 = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_2_t1' });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;
      const top = r1.state.interruptStack[0]!;
      expect(top.type).toBe('CHOOSE_CARDS_FROM_REVEAL');
      const revealed = top.payload.revealedCards as CardInstance[];
      expect(revealed).toHaveLength(4);

      const r2 = dispatch(r1.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: top.id,
        choice: { selectedInstanceIds: [revealed[0]!.instanceId] },
      });
      expect(r2.ok).toBe(true);
      if (!r2.ok) return;
      expect(r2.state.players[0]!.hand.map((c) => c.instanceId)).toContain(revealed[0]!.instanceId);
      expect(r2.state.discardPile.length).toBe(initialDiscardCount + 3);
    });

    it('#05 Balance of Ishtar: respects BGA (2c / 3->9) vs 2012 legacy (6c / 4->12) + Purse of Io', () => {
      // BGA mode
      const sBga = setupTurnSandbox({ useBgaBalanceErrata: true });
      sBga.players[0]!.inPlay = [makeCard(5, 'p1'), makeCard(8, 'p1')];
      sBga.players[0]!.reserve = ['fire', 'fire', 'fire'];
      const rBga = dispatch(sBga, {
        playerId: 'p1',
        type: 'ACTIVATE_CARD',
        cardInstanceId: 'test_c_5_t1',
      });
      expect(rBga.ok).toBe(true);
      if (!rBga.ok) return;
      expect(rBga.state.players[0]!.crystals).toBe(12); // 3 * (3 + 1 Purse) = 12
      expect(rBga.state.players[0]!.reserve).toHaveLength(0);

      // Legacy 2012 mode: 3 same energy cannot activate; 4 same energy -> 12 crystals
      const sOld = setupTurnSandbox({ useBgaBalanceErrata: false });
      sOld.players[0]!.inPlay = [makeCard(5, 'p1')];
      sOld.players[0]!.reserve = ['fire', 'fire', 'fire'];
      const rFail = dispatch(sOld, {
        playerId: 'p1',
        type: 'ACTIVATE_CARD',
        cardInstanceId: 'test_c_5_t1',
      });
      expect(rFail.ok).toBe(false);

      const sOld4 = cloneState(sOld);
      sOld4.players[0]!.reserve.push('fire');
      const rOld = dispatch(sOld4, {
        playerId: 'p1',
        type: 'ACTIVATE_CARD',
        cardInstanceId: 'test_c_5_t1',
      });
      expect(rOld.ok).toBe(true);
      if (!rOld.ok) return;
      expect(rOld.state.players[0]!.crystals).toBe(12);
    });

    it('#06 Staff of Spring & #30 Yjang Forgotten Vase: do NOT trigger on self summon, DO trigger on hand summon', () => {
      const s = setupTurnSandbox();
      s.players[0]!.reserve = ['earth', 'earth', 'earth', 'water', 'earth', 'fire'];
      s.players[0]!.hand = [makeCard(6, 'p1'), makeCard(30, 'p1'), makeCard(7, 'p1')];

      // Summon #06 Staff of Spring -> should NOT gain 3 crystals from itself
      let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_6_t1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(0);

      // Summon #30 Yjang Vase -> triggers #06 (+3 crystals), does NOT trigger #30 itself
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'SUMMON_CARD',
        cardInstanceId: 'test_c_30_t1',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(3);
      expect(res.state.interruptStack).toHaveLength(0);

      // Summon #07 Boots (0 cost) -> triggers BOTH #06 (+3) and #30 (gain 1 energy) + Boots shift
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'SUMMON_CARD',
        cardInstanceId: 'test_c_7_t1',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      // Boots pushes CHOOSE_TEMPORAL_SHIFT first on top
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_TEMPORAL_SHIFT');
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { delta: 1 },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      // Simultaneous triggers (#06 & #30) prompt player to pick order
      expect(res.state.interruptStack[0]!.type).toBe('RESOLVE_SIMULTANEOUS_TRIGGERS');
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { cardInstanceId: 'test_c_6_t1' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(6);
      // Remaining trigger #30 automatically pushed CHOOSE_GAIN_ENERGY(1)
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_GAIN_ENERGY');
    });

    it('2x #30 Yjang Forgotten Vase (or #06 + #30): do NOT prompt RESOLVE_SIMULTANEOUS_TRIGGERS when opponent summons or on free summon, and auto-resolve identical Vases on own hand summon', () => {
      const s = setupTurnSandbox();
      // p1 has TWO #30 Yjang's Forgotten Vases + #06 Staff of Spring; p2 is the active player
      s.activePlayerIndex = 1;
      s.players[0]!.inPlay = [
        makeCard(30, 'p1', 'v1'),
        makeCard(30, 'p1', 'v2'),
        makeCard(6, 'p1', 's1'),
      ];
      s.players[1]!.hand = [makeCard(7, 'p2', 'boots')];

      // p2 summons #07 Boots from hand -> only p2's CHOOSE_TEMPORAL_SHIFT, NO interrupt for p1!
      let res = dispatch(s, {
        playerId: 'p2',
        type: 'SUMMON_CARD',
        cardInstanceId: 'test_c_7_boots',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack).toHaveLength(1);
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_TEMPORAL_SHIFT');
      expect(res.state.interruptStack[0]!.targetPlayerId).toBe('p2');
      expect(res.state.pendingTriggers).toHaveLength(0);

      res = dispatch(res.state, {
        playerId: 'p2',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { delta: 1 },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack).toHaveLength(0);
      expect(res.state.players[0]!.crystals).toBe(0);
      expect(res.state.players[0]!.reserve).toHaveLength(0);

      // Now test p1's own turn with 2x #30 Yjang's Forgotten Vase:
      // 1) Free summon via #24 Potion of Dreams -> NO RESOLVE_SIMULTANEOUS_TRIGGERS!
      const sFree = setupTurnSandbox();
      sFree.players[0]!.inPlay = [
        makeCard(30, 'p1', 'v1'),
        makeCard(30, 'p1', 'v2'),
        makeCard(6, 'p1', 's1'),
        makeCard(24, 'p1', 'dream'),
      ];
      sFree.players[0]!.hand = [makeCard(22, 'p1', 'cube')];
      res = dispatch(sFree, {
        playerId: 'p1',
        type: 'ACTIVATE_CARD',
        cardInstanceId: 'test_c_24_dream',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_CARD_MODE_OR_OPTION');
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { cardInstanceId: 'test_c_22_cube' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack).toHaveLength(0);
      expect(res.state.pendingTriggers).toHaveLength(0);
      expect(res.state.players[0]!.crystals).toBe(0);

      // 2) Normal hand summon with 2x identical #30 -> directly prompts 2x CHOOSE_GAIN_ENERGY without pointless order prompt
      const sOwn = setupTurnSandbox();
      sOwn.players[0]!.crystals = 20;
      sOwn.players[0]!.inPlay = [makeCard(30, 'p1', 'v1'), makeCard(30, 'p1', 'v2')];
      sOwn.players[0]!.hand = [makeCard(22, 'p1', 'cube')];
      res = dispatch(sOwn, {
        playerId: 'p1',
        type: 'SUMMON_CARD',
        cardInstanceId: 'test_c_22_cube',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack).toHaveLength(1);
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_GAIN_ENERGY');

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { elements: ['water'] },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack).toHaveLength(1);
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_GAIN_ENERGY');

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { elements: ['fire'] },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack).toHaveLength(0);
      expect(res.state.players[0]!.reserve).toEqual(['water', 'fire']);
    });

    it('#13 Wondrous Chest & #14 Beggar Horn: check ONLY player.reserve (ignore #04 Amulet of Water)', () => {
      const s = setupTurnSandbox();
      s.activePlayerIndex = 1;
      s.playersActedThisPhase = 1;
      const waterAmulet = makeCard(4, 'p1');
      waterAmulet.storedEnergies = ['water', 'water', 'water', 'water']; // 4 in container, 0 in reserve!
      s.players[0]!.inPlay = [waterAmulet, makeCard(13, 'p1'), makeCard(14, 'p1')];
      s.players[0]!.reserve = []; // reserve = 0 -> #13 does NOT trigger, #14 DOES trigger!

      let res = dispatch(s, { playerId: 'p2', type: 'END_TURN' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      // Simultaneous triggers for #13 and #14
      expect(res.state.interruptStack[0]!.type).toBe('RESOLVE_SIMULTANEOUS_TRIGGERS');
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { cardInstanceId: 'test_c_13_t1' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      // #13 gave 0 crystals because reserve < 4 (ignored water amulet!), and #14 pushed CHOOSE_GAIN_ENERGY
      expect(res.state.players[0]!.crystals).toBe(0);
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_GAIN_ENERGY');
    });

    it('#16 Kairn the Destroyer: discards 1 energy (can use Water Amulet), opponents lose 4 clamped at 0', () => {
      const s = setupTurnSandbox({ playerCount: 3 });
      const waterAmulet = makeCard(4, 'p1');
      waterAmulet.storedEnergies = ['fire'];
      s.players[0]!.inPlay = [makeCard(16, 'p1'), waterAmulet];
      s.players[1]!.crystals = 10;
      s.players[2]!.crystals = 2;

      const res = dispatch(s, {
        playerId: 'p1',
        type: 'ACTIVATE_CARD',
        cardInstanceId: 'test_c_16_t1',
        payload: {
          energySource: { source: 'CARD', cardInstanceId: waterAmulet.instanceId, element: 'fire' },
        },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[1]!.crystals).toBe(6);
      expect(res.state.players[2]!.crystals).toBe(0);
      expect(res.state.players[0]!.inPlay.find((c) => c.cardId === 4)!.storedEnergies).toHaveLength(0);
    });

    it('#18 Bespelled Grimoire: gains 2 energy on summon & caps reserve at 10 (non-stacking with 2 copies)', () => {
      const s = setupTurnSandbox();
      s.players[0]!.reserve = ['water', 'earth'];
      s.players[0]!.inPlay = [makeCard(18, 'p1', 'first')];
      s.players[0]!.hand = [makeCard(18, 'p1', 'second')];

      const r1 = dispatch(s, {
        playerId: 'p1',
        type: 'SUMMON_CARD',
        cardInstanceId: 'test_c_18_second',
      });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;
      expect(getReserveCapacity(createRuleContext(r1.state), r1.state.players[0]!)).toBe(10);
      expect(r1.state.interruptStack[0]!.type).toBe('CHOOSE_GAIN_ENERGY');
      expect(r1.state.interruptStack[0]!.payload.count).toBe(2);
    });

    it('#20 Hand of Fortune: reduces energy cost by 1 (min 1 energy, never reduces crystals)', () => {
      const s = setupTurnSandbox();
      s.players[0]!.inPlay = [makeCard(20, 'p1')];
      s.players[0]!.reserve = ['air']; // #01 costs 2 air -> reduced to 1 air
      s.players[0]!.hand = [makeCard(1, 'p1')];

      const res = dispatch(s, {
        playerId: 'p1',
        type: 'SUMMON_CARD',
        cardInstanceId: 'test_c_1_t1',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.reserve).toHaveLength(0);
    });

    it('#23 Potion of Power, #25 Potion of Knowledge, #26 Potion of Life (does NOT grant ongoing transmutation)', () => {
      const s = setupTurnSandbox();
      s.players[0]!.summoningGauge = 3;
      s.players[0]!.inPlay = [makeCard(23, 'p1'), makeCard(25, 'p1'), makeCard(26, 'p1'), makeCard(8, 'p1')];
      const waterAmulet = makeCard(4, 'p1');
      waterAmulet.storedEnergies = ['water', 'water'];
      s.players[0]!.inPlay.push(waterAmulet);
      s.players[0]!.reserve = ['fire', 'earth'];
      s.players[0]!.turnFlags.canTransmuteThisTurn = false;

      // #23 Power: sacrifice self, draw 1 mandatory, gauge +2
      let res = dispatch(s, {
        playerId: 'p1',
        type: 'ACTIVATE_CARD',
        cardInstanceId: 'test_c_23_t1',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.hand).toHaveLength(1);
      expect(res.state.players[0]!.summoningGauge).toBe(5);
      expect(res.state.players[0]!.inPlay.some((c) => c.cardId === 23)).toBe(false);

      // #26 Life: sacrifice self, transmute ONLY reserve (2 * (4 + 1 Purse) = 10), water amulet untouched, canTransmute stays FALSE
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'ACTIVATE_CARD',
        cardInstanceId: 'test_c_26_t1',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(10);
      expect(res.state.players[0]!.reserve).toHaveLength(0);
      expect(res.state.players[0]!.turnFlags.canTransmuteThisTurn).toBe(false);
      expect(res.state.players[0]!.inPlay.find((c) => c.cardId === 4)!.storedEnergies).toHaveLength(2);

      // #25 Knowledge: sacrifice self, choose 5 energies
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'ACTIVATE_CARD',
        cardInstanceId: 'test_c_25_t1',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_GAIN_ENERGY');
      expect(res.state.interruptStack[0]!.payload.count).toBe(5);
    });

    it('#27 Hourglass of Time: triggers CHOOSE_GAIN_ENERGY(1) on season change', () => {
      const s = setupTurnSandbox();
      s.board.month = 3; // winter month 3 -> advancing 1 crosses into spring
      s.players[0]!.inPlay = [makeCard(27, 'p1')];
      s.players[0]!.hand = [makeCard(7, 'p1')]; // Boots shift +1

      let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_7_t1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { delta: 1 },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.board.season).toBe('spring');
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_GAIN_ENERGY');
    });
  });

  // ==================== Batch 2C (5 张) ====================
  describe('Batch 2C: Independent container, free summon, reroll interception, temporal shift', () => {
    it('#04 Amulet of Water: stores 4 energies outside reserve; EXCHANGE_ENERGY new tokens go to reserve only', () => {
      const s = setupTurnSandbox({ finiteEnergyPool: true });
      s.players[0]!.reserve = ['water', 'water'];
      s.energyStockpile.water -= 2;
      s.players[0]!.hand = [makeCard(4, 'p1')];

      let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_4_t1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const top = res.state.interruptStack[0]!;
      expect(top.type).toBe('CHOOSE_GAIN_ENERGY');
      expect(top.payload.target).toBe('CARD_CONTAINER');

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: top.id,
        choice: { elements: ['fire', 'fire', 'air', 'earth'] },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const amulet = res.state.players[0]!.inPlay.find((c) => c.cardId === 4)!;
      expect(amulet.storedEnergies).toEqual(['fire', 'fire', 'air', 'earth']);
      expect(res.state.players[0]!.reserve).toEqual([]);

      // Exchange 2 energies from Water Amulet -> new 2 energies MUST enter reserve (not Water Amulet)
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'USE_BONUS_ACTION',
        bonusType: 'EXCHANGE_ENERGY',
        exchangeOut: [
          { source: 'CARD', cardInstanceId: amulet.instanceId, element: 'fire' },
          { source: 'CARD', cardInstanceId: amulet.instanceId, element: 'fire' },
        ],
        exchangeIn: ['water', 'water'],
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.inPlay.find((c) => c.cardId === 4)!.storedEnergies).toEqual([
        'air',
        'earth',
      ]);
      expect(res.state.players[0]!.reserve).toEqual(['water', 'water']);
    });

    it('#07 Temporal Boots: blocks backward underflow at Y1M1; sets delayed game end at Y3M12 -> skips time die', () => {
      // Y1M1 underflow guard
      const s1 = setupTurnSandbox();
      s1.board.year = 1;
      s1.board.month = 1;
      s1.players[0]!.hand = [makeCard(7, 'p1')];
      const r1 = dispatch(s1, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_7_t1' });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;
      expect(r1.state.interruptStack[0]!.payload.validDeltas).toEqual([1, 2, 3]);

      const badBack = dispatch(r1.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: r1.state.interruptStack[0]!.id,
        choice: { delta: -1 },
      });
      expect(badBack.ok).toBe(false);

      // Y3M12 forward +2 -> triggers season change immediately & sets pendingGameEndAfterRound = true
      const s3 = setupTurnSandbox();
      s3.board.year = 3;
      s3.board.month = 12;
      s3.board.season = 'autumn';
      s3.players[0]!.hand = [makeCard(7, 'p1')];
      let r3 = dispatch(s3, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_7_t1' });
      expect(r3.ok).toBe(true);
      if (!r3.ok) return;
      r3 = dispatch(r3.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: r3.state.interruptStack[0]!.id,
        choice: { delta: 2 },
      });
      expect(r3.ok).toBe(true);
      if (!r3.ok) return;
      expect(r3.state.board.season).toBe('winter');
      expect(r3.state.board.pendingGameEndAfterRound).toBe(true);
      expect(r3.state.phase).toBe('PLAYER_TURN'); // remaining players still finish round!
    });

    it('#09 Divine Chalice: free summons (exempts #06/#30), respects gauge, and chains nested #09', () => {
      const s = setupTurnSandbox();
      s.players[0]!.summoningGauge = 5;
      s.players[0]!.inPlay = [makeCard(6, 'p1')]; // Staff of Spring should NOT trigger on Chalice free summon
      s.players[0]!.reserve = ['water', 'earth', 'fire', 'air'];
      s.players[0]!.hand = [makeCard(9, 'p1', 'first')];

      // Put another Divine Chalice (#09) and Amulet of Earth (#03) at top of drawPile (popped from end!)
      const nestedChalice = makeCard(9, 'p1', 'nested');
      nestedChalice.ownerId = null;
      const earthAmulet = makeCard(3, 'p1', 'free');
      earthAmulet.ownerId = null;
      s.drawPile.push(
        earthAmulet,
        makeCard(22, 'p1', 'd1'),
        makeCard(22, 'p1', 'd2'),
        makeCard(22, 'p1', 'd3'),
        nestedChalice,
        makeCard(1, 'p1', 'd4'),
        makeCard(1, 'p1', 'd5'),
        makeCard(1, 'p1', 'd6'),
      );

      // Summon 1st Chalice from hand -> #06 triggers (+3) and Chalice draws top 4 (incl. nestedChalice)
      let res = dispatch(s, {
        playerId: 'p1',
        type: 'SUMMON_CARD',
        cardInstanceId: 'test_c_9_first',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_CARDS_FROM_REVEAL');

      // Pick nestedChalice -> free summons nestedChalice -> draws next 4 (incl. earthAmulet)
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { selectedInstanceIds: ['test_c_9_nested'] },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_CARDS_FROM_REVEAL');

      // Pick earthAmulet -> free summons (+9 crystals), #06 triggers ONLY ONCE for the initial hand Chalice (+3)
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { selectedInstanceIds: ['test_c_3_free'] },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(12); // +3 (1st hand Chalice) + 9 (free Earth Amulet)
      expect(res.state.players[0]!.inPlay.map((c) => c.cardId)).toEqual([6, 9, 9, 3]);
    });

    it('#15 Die of Malice: pre-turn reroll interception (supports 2 copies) & blocks mid-turn reroll when die had resources', () => {
      const { state: init } = createInitialGameState({
        config: { playerCount: 2, difficulty: 'APPRENTICE', seed: 303 },
        players: [
          { id: 'p1', name: 'P1' },
          { id: 'p2', name: 'P2' },
        ],
        initialFirstPlayerIndex: 0,
      });
      const s = cloneState(init);
      s.players[0]!.inPlay = [makeCard(15, 'p1', 'a'), makeCard(15, 'p1', 'b')];

      let res = dispatch(s, {
        playerId: 'p1',
        type: 'PICK_DIE',
        dieId: s.board.currentRoundDice[0]!.id,
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      res = dispatch(res.state, {
        playerId: 'p2',
        type: 'PICK_DIE',
        dieId: s.board.currentRoundDice[1]!.id,
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      // Entering p1 turn MUST pause with CONFIRM_DIE_OF_MALICE_BEFORE_DIE before resolving die resources
      expect(res.state.interruptStack[0]!.type).toBe('CONFIRM_DIE_OF_MALICE_BEFORE_DIE');
      expect(res.state.players[0]!.turnFlags.mandatoryDieResolved).toBe(false);

      // Activate 1st Die of Malice -> +2 crystals, prompts for 2nd copy before resolving die!
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { activateCardInstanceId: 'test_c_15_a' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(2);
      expect(res.state.interruptStack[0]!.type).toBe('CONFIRM_DIE_OF_MALICE_BEFORE_DIE');

      // Activate 2nd Die of Malice -> +2 more crystals, then resolves new die face
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { activateCardInstanceId: 'test_c_15_b' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBeGreaterThanOrEqual(4);
      expect(res.state.players[0]!.turnFlags.mandatoryDieResolved).toBe(true);

      // Mid-turn summoning #15 when selected die had energy/crystals CANNOT activate #15
      const sMid = setupTurnSandbox();
      const die0 = sMid.board.currentRoundDice[0]!;
      die0.currentFaceIndex = die0.faces.findIndex((f) => f.energies.length > 0);
      sMid.players[0]!.inPlay = [makeCard(15, 'p1', 'mid')];
      const blocked = dispatch(sMid, {
        playerId: 'p1',
        type: 'ACTIVATE_CARD',
        cardInstanceId: 'test_c_15_mid',
      });
      expect(blocked.ok).toBe(false);
    });

    it('#24 Potion of Dreams: sacrifices self first (freeing 1 gauge slot), clears ONLY reserve, free summons from hand', () => {
      const s = setupTurnSandbox();
      s.players[0]!.summoningGauge = 2; // full (2/2) with Potion + Water Amulet!
      const waterAmulet = makeCard(4, 'p1');
      waterAmulet.storedEnergies = ['air', 'fire'];
      s.players[0]!.inPlay = [makeCard(24, 'p1'), waterAmulet];
      s.players[0]!.reserve = ['water', 'earth'];
      s.players[0]!.hand = [makeCard(22, 'p1')]; // 20-crystal Runic Cube!

      const res = dispatch(s, {
        playerId: 'p1',
        type: 'ACTIVATE_CARD',
        cardInstanceId: 'test_c_24_t1',
        payload: { targetCardInstanceId: 'test_c_22_t1' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.reserve).toEqual([]);
      expect(res.state.players[0]!.inPlay.map((c) => c.cardId)).toEqual([4, 22]);
      expect(res.state.players[0]!.inPlay.find((c) => c.cardId === 4)!.storedEnergies).toEqual([
        'air',
        'fire',
      ]);
    });
  });

  // ==================== Batch 2D (5 张) ====================
  describe('Batch 2D: Cross-player interrupts & interactive familiars (#10, #11, #12, #17, #21)', () => {
    it('#10 Syllas the Faithful: pushes opponent sacrifices in reverse order so clockwise-first responds first', () => {
      const s = setupTurnSandbox({ playerCount: 3 });
      s.players[0]!.reserve = ['fire', 'fire', 'fire'];
      s.players[0]!.hand = [makeCard(10, 'p1')];
      s.players[1]!.inPlay = [makeCard(1, 'p2')];
      s.players[2]!.inPlay = [makeCard(3, 'p3')];

      let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_10_t1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      // Stack has p3 at bottom, p2 at top (clockwise order p2 -> p3)
      expect(res.state.interruptStack).toHaveLength(2);
      expect(res.state.interruptStack[1]!.targetPlayerId).toBe('p2');

      res = dispatch(res.state, {
        playerId: 'p2',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[1]!.id,
        choice: { cardInstanceId: 'test_c_1_t1' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[1]!.inPlay).toHaveLength(0);
      expect(res.state.interruptStack[0]!.targetPlayerId).toBe('p3');

      res = dispatch(res.state, {
        playerId: 'p3',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { cardInstanceId: 'test_c_3_t1' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[2]!.inPlay).toHaveLength(0);
      expect(res.state.interruptStack).toHaveLength(0);
    });

    it('#11 Figrim the Avaricious: scales cost by playerCount (3/6/9) and steals 1 crystal clamped at 0 on season change', () => {
      const s = setupTurnSandbox({ playerCount: 3 });
      s.players[0]!.crystals = 6; // 3-player cost = 6 crystals
      s.players[0]!.hand = [makeCard(11, 'p1'), makeCard(7, 'p1')];
      s.players[1]!.crystals = 5;
      s.players[2]!.crystals = 0; // opponent at 0 crystals gives 0
      s.board.month = 3;

      let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_11_t1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(0);

      res = dispatch(res.state, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_7_t1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { delta: 1 },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.players[0]!.crystals).toBe(1);
      expect(res.state.players[1]!.crystals).toBe(4);
      expect(res.state.players[2]!.crystals).toBe(0);
    });

    it('#12 Naria the Prophetess: draws N cards and assigns 1 to each player', () => {
      const s = setupTurnSandbox({ playerCount: 3 });
      s.players[0]!.crystals = 3;
      s.players[0]!.hand = [makeCard(12, 'p1')];

      const r1 = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_12_t1' });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;
      const top = r1.state.interruptStack[0]!;
      expect(top.type).toBe('DISTRIBUTE_CARDS');
      const revealed = top.payload.revealedCards as CardInstance[];
      expect(revealed).toHaveLength(3);

      const r2 = dispatch(r1.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: top.id,
        choice: {
          assignments: {
            p1: revealed[0]!.instanceId,
            p2: revealed[1]!.instanceId,
            p3: revealed[2]!.instanceId,
          },
        },
      });
      expect(r2.ok).toBe(true);
      if (!r2.ok) return;
      expect(r2.state.players[0]!.hand.map((c) => c.instanceId)).toEqual([revealed[0]!.instanceId]);
      expect(r2.state.players[1]!.hand.map((c) => c.instanceId)).toEqual([revealed[1]!.instanceId]);
      expect(r2.state.players[2]!.hand.map((c) => c.instanceId)).toEqual([revealed[2]!.instanceId]);
    });

    it('#17 Amsug Longneck: bounces ITEMs clockwise, clears #04 container, triggers overflow when bouncing #18 Grimoire', () => {
      const s = setupTurnSandbox({ playerCount: 2, finiteEnergyPool: true });
      s.players[0]!.reserve = ['water', 'air'];
      s.energyStockpile.water -= 1;
      s.energyStockpile.air -= 1;

      const p1WaterAmulet = makeCard(4, 'p1');
      p1WaterAmulet.storedEnergies = ['fire', 'fire'];
      s.energyStockpile.fire -= 2;
      s.players[0]!.inPlay = [p1WaterAmulet];
      s.players[0]!.hand = [makeCard(17, 'p1')];

      // p2 has Grimoire (#18) and 9 reserve energies -> bouncing Grimoire lowers cap to 7 -> immediate overflow of 2!
      s.players[1]!.inPlay = [makeCard(18, 'p2')];
      s.players[1]!.reserve = ['earth', 'earth', 'earth', 'earth', 'earth', 'water', 'water', 'water', 'water'];
      s.energyStockpile.earth -= 5;
      s.energyStockpile.water -= 4;

      let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_17_t1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      // Stack: [p2 PLAYER_BOUNCE_ITEM, p1 PLAYER_BOUNCE_ITEM]
      expect(res.state.interruptStack).toHaveLength(2);
      expect(res.state.interruptStack[1]!.targetPlayerId).toBe('p1');

      // p1 bounces Water Amulet -> stored energies returned to pool!
      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[1]!.id,
        choice: { cardInstanceId: p1WaterAmulet.instanceId },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.energyStockpile.fire).toBe(16);
      expect(res.state.players[0]!.hand.find((c) => c.cardId === 4)!.storedEnergies).toEqual([]);

      // p2 bounces Grimoire -> cap drops 10->7 -> immediately pushes DISCARD_EXCESS_ENERGY(2)
      res = dispatch(res.state, {
        playerId: 'p2',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { cardInstanceId: 'test_c_18_t1' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack[0]!.type).toBe('DISCARD_EXCESS_ENERGY');
      expect(res.state.interruptStack[0]!.targetPlayerId).toBe('p2');
      expect(res.state.interruptStack[0]!.payload.excessCount).toBe(2);
    });

    it('#21 Lewis Greyface: copies opponent reserve (including Grimoire) but excludes Water Amulet, triggers overflow if needed', () => {
      const s = setupTurnSandbox({ playerCount: 2 });
      s.players[0]!.reserve = ['fire', 'air', 'water', 'water']; // spends fire+air, left with 2 water
      s.players[0]!.hand = [makeCard(21, 'p1')];

      const oppWaterAmulet = makeCard(4, 'p2');
      oppWaterAmulet.storedEnergies = ['fire', 'fire', 'fire', 'fire'];
      s.players[1]!.inPlay = [makeCard(18, 'p2'), oppWaterAmulet];
      s.players[1]!.reserve = ['earth', 'earth', 'earth', 'earth', 'earth', 'earth', 'earth', 'earth']; // 8 in reserve (via Grimoire)

      let res = dispatch(s, { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'test_c_21_t1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.state.interruptStack[0]!.type).toBe('CHOOSE_OPPONENT_TARGET');

      res = dispatch(res.state, {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: res.state.interruptStack[0]!.id,
        choice: { targetPlayerId: 'p2' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      // p1 now has 2 water + 8 earth = 10 > 7 (none of opp's fire from Water Amulet!) -> excess 3
      expect(res.state.players[0]!.reserve).toHaveLength(10);
      expect(res.state.players[0]!.reserve.filter((e: ElementType) => e === 'fire')).toHaveLength(0);
      expect(res.state.interruptStack[0]!.type).toBe('DISCARD_EXCESS_ENERGY');
      expect(res.state.interruptStack[0]!.payload.excessCount).toBe(3);
      // sanity check ELEMENTS_ORDER import used
      expect(ELEMENTS_ORDER).toHaveLength(4);
    });
  });
});
