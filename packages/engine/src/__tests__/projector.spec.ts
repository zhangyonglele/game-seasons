import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  dispatch,
  materializeProjectedStateForUI,
  projectEventForViewer,
  projectEventsForViewer,
  projectStateForViewer,
  type CardInstance,
  type GameState,
} from '../index';

function makeCard(cardId: number, copy = 1, ownerId: string | null = null): CardInstance {
  return {
    instanceId: `card_${String(cardId).padStart(2, '0')}_${copy}`,
    cardId,
    ownerId,
    isTapped: false,
    storedEnergies: [],
  };
}

function createThreePlayerTurnState(allowPublicDiscardView = false): GameState {
  const { state } = createInitialGameState({
    config: {
      playerCount: 3,
      difficulty: 'APPRENTICE',
      seed: 424242,
      allowPublicDiscardView,
    },
    players: [
      { id: 'p1', name: 'Alice', presetDeckIndex: 0 },
      { id: 'p2', name: 'Bob', presetDeckIndex: 1 },
      { id: 'p3', name: 'Carol', presetDeckIndex: 2 },
    ],
    initialFirstPlayerIndex: 0,
  });

  // 所有玩家完成选骰进入 PLAYER_TURN
  let cur = state;
  for (const pid of ['p1', 'p2', 'p3']) {
    const pickedIds = new Set(cur.players.map((p) => p.selectedDieId).filter(Boolean));
    const die = cur.board.currentRoundDice.find((d) => !pickedIds.has(d.id))!;
    const res = dispatch(cur, {
      playerId: pid,
      type: 'PICK_DIE',
      dieId: die.id,
    });
    expect(res.ok).toBe(true);
    if (res.ok) cur = res.state;
  }

  // 返回深拷贝以便测试中自由构造各卡边界状态（Immer 默认冻结返回值）
  return JSON.parse(JSON.stringify(cur)) as GameState;
}

describe('M5 Task 5.1 — State & Event Fog-of-War Projector (9 Sensitive Domains)', () => {
  it('Domain 1 & 2: strips drawPile contents, rngState, and active-game seed from all viewers; reveals seed only at GAME_OVER', () => {
    const state = createThreePlayerTurnState();
    const firstDrawCard = state.drawPile[0]!;

    for (const viewer of ['p1', 'p2', null] as const) {
      const projected = projectStateForViewer(state, viewer);
      const rawJson = JSON.stringify(projected);

      expect(projected.drawPileCount).toBe(state.drawPile.length);
      expect('drawPile' in projected).toBe(false);
      expect('rngState' in projected).toBe(false);
      expect(projected.initialSeed).toBeUndefined();
      expect(projected.config.seed).toBeUndefined();
      expect(rawJson).not.toContain(firstDrawCard.instanceId);
      expect(rawJson).not.toContain('424242');
    }

    // GAME_STARTED 事件在对局进行中脱敏 seed，终局时公开 seed
    const startedEvent = {
      type: 'GAME_STARTED' as const,
      playerIds: ['p1', 'p2', 'p3'],
      seed: 424242,
    };
    const activeEvent = projectEventForViewer(startedEvent, 'p1', { authState: state });
    expect(activeEvent.type === 'GAME_STARTED' && activeEvent.seed).toBe(0);

    const gameOverState: GameState = { ...state, phase: 'GAME_OVER' };
    const overProjected = projectStateForViewer(gameOverState, 'p1');
    expect(overProjected.initialSeed).toBe(424242);
    const overEvent = projectEventForViewer(startedEvent, 'p1', { authState: gameOverState });
    expect(overEvent.type === 'GAME_STARTED' && overEvent.seed).toBe(424242);
  });

  it('Domain 3: isolates prelude draftPacks, draftedCards, and pendingDraftPicks per viewer', () => {
    const { state } = createInitialGameState({
      config: { playerCount: 3, difficulty: 'ARCHMAGE', seed: 909 },
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
        { id: 'p3', name: 'Carol' },
      ],
      initialFirstPlayerIndex: 0,
    });

    const p1Pack = state.prelude!.draftPacks['p1']!;
    const p2Pack = state.prelude!.draftPacks['p2']!;

    // p1 锁定了第一张牌
    const r1 = dispatch(state, {
      playerId: 'p1',
      type: 'DRAFT_PICK_CARD',
      cardInstanceId: p1Pack[0]!.instanceId,
    });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    // 视角 p1：看见自己的轮抽包和自己的锁定卡，绝不看见 p2 的轮抽包
    const viewP1 = projectStateForViewer(r1.state, 'p1');
    const jsonP1 = JSON.stringify(viewP1);
    expect(viewP1.prelude!.myDraftPack.length).toBe(9);
    expect(viewP1.prelude!.myPendingDraftPickId).toBe(p1Pack[0]!.instanceId);
    expect(viewP1.prelude!.draftLockedByPlayer['p1']).toBe(true);
    expect(viewP1.prelude!.draftLockedByPlayer['p2']).toBe(false);
    for (const c of p2Pack) {
      expect(jsonP1).not.toContain(c.instanceId);
    }

    // 视角 p2：只看见 p1 已锁定 (true)，绝不知道 p1 锁了哪张牌、也看不到 p1 的轮抽包
    const viewP2 = projectStateForViewer(r1.state, 'p2');
    const jsonP2 = JSON.stringify(viewP2);
    expect(viewP2.prelude!.myDraftPack.length).toBe(9);
    expect(viewP2.prelude!.myPendingDraftPickId).toBeNull();
    expect(viewP2.prelude!.draftLockedByPlayer['p1']).toBe(true);
    for (const c of p1Pack) {
      expect(jsonP2).not.toContain(c.instanceId);
    }

    // 观战者视角：看不到任何人的轮抽包或已选牌，仅见进度
    const viewSpec = projectStateForViewer(r1.state, null);
    expect(viewSpec.prelude!.myDraftPack).toEqual([]);
    expect(viewSpec.prelude!.myDraftedCards).toEqual([]);
    expect(viewSpec.prelude!.draftLockedByPlayer['p1']).toBe(true);
    expect(viewSpec.prelude!.draftPackSizes['p1']).toBe(9);
  });

  it('Domain 4 & 5: isolates opponent hand and libraryYear2/3 while preserving own cards and counts', () => {
    const state = createThreePlayerTurnState();
    const p1 = state.players.find((p) => p.id === 'p1')!;
    const p2 = state.players.find((p) => p.id === 'p2')!;

    const viewP1 = projectStateForViewer(state, 'p1');
    const jsonP1 = JSON.stringify(viewP1);

    const p1Self = viewP1.players.find((p) => p.id === 'p1')!;
    const p2Opp = viewP1.players.find((p) => p.id === 'p2')!;

    expect(p1Self.hand).toHaveLength(p1.hand.length);
    expect(p1Self.libraryYear2).toHaveLength(p1.libraryYear2.length);
    expect(p1Self.libraryYear3).toHaveLength(p1.libraryYear3.length);

    expect(p2Opp.hand).toBeNull();
    expect(p2Opp.handCount).toBe(p2.hand.length);
    expect(p2Opp.libraryYear2).toBeNull();
    expect(p2Opp.libraryYear2Count).toBe(p2.libraryYear2.length);
    expect(p2Opp.libraryYear3).toBeNull();
    expect(p2Opp.libraryYear3Count).toBe(p2.libraryYear3.length);

    // 确认 p2 的所有隐藏手牌与藏书实例 ID 均未出现在 p1 序列化载荷中
    for (const hiddenCard of [...p2.hand, ...p2.libraryYear2, ...p2.libraryYear3]) {
      expect(jsonP1).not.toContain(hiddenCard.instanceId);
    }

    // 观战者视角：所有玩家手牌与藏书均为 null，仅保留张数
    const viewSpec = projectStateForViewer(state, null);
    for (const p of viewSpec.players) {
      expect(p.hand).toBeNull();
      expect(p.libraryYear2).toBeNull();
      expect(p.libraryYear3).toBeNull();
      expect(p.handCount).toBeGreaterThan(0);
    }

    // 物化为 UI 兼容状态后长度一致且不含任何真实对手卡牌 ID
    const uiState = materializeProjectedStateForUI(viewP1);
    const uiP2 = uiState.players.find((p) => p.id === 'p2')!;
    expect(uiP2.hand).toHaveLength(p2.hand.length);
    expect(uiP2.hand.every((c) => c.cardId === 0)).toBe(true);
  });

  it('Domain 6: hides face-down discardPile by default, and only exposes face-up discards when allowPublicDiscardView is enabled', () => {
    const faceDownCard = makeCard(19, 1, null);
    faceDownCard.metadata = { discardedFaceUp: false };
    const faceUpCard = makeCard(28, 2, null);
    faceUpCard.metadata = { discardedFaceUp: true };

    // 1. 默认官方规则（allowPublicDiscardView = false）：弃牌堆完全暗置
    const officialState = createThreePlayerTurnState(false);
    officialState.discardPile = [faceDownCard, faceUpCard];
    const officialView = projectStateForViewer(officialState, 'p1');
    const officialJson = JSON.stringify(officialView);
    expect(officialView.discardPileCount).toBe(2);
    expect(officialView.publicDiscardCards).toBeUndefined();
    expect(officialJson).not.toContain(faceDownCard.instanceId);
    expect(officialJson).not.toContain(faceUpCard.instanceId);

    // 2. 休闲开关开启（allowPublicDiscardView = true）：仅暴露曾面朝上进入弃牌堆的记录，暗置弃牌依旧隐藏
    const casualState = createThreePlayerTurnState(true);
    casualState.discardPile = [faceDownCard, faceUpCard];
    const casualView = projectStateForViewer(casualState, 'p1');
    const casualJson = JSON.stringify(casualView);
    expect(casualView.discardPileCount).toBe(2);
    expect(casualView.publicDiscardCards).toHaveLength(1);
    expect(casualView.publicDiscardCards![0]!.instanceId).toBe(faceUpCard.instanceId);
    expect(casualJson).not.toContain(faceDownCard.instanceId);
  });

  it('Domain 7: hides Fire Amulet (#02) & Divine Chalice (#09) revealedCards and face-down discarded cards from opponents/spectators', () => {
    const state = createThreePlayerTurnState();
    const p1 = state.players[0]!;
    p1.summoningGauge = 5;
    p1.reserve = ['fire', 'fire', 'water', 'earth'];
    const fireAmulet = makeCard(2, 1, 'p1');
    p1.hand = [fireAmulet];
    // 在牌库顶放置 4 张特定牌便于断言
    const top4 = [makeCard(41, 1), makeCard(42, 1), makeCard(43, 1), makeCard(44, 1)];
    state.drawPile.push(...top4);

    const summonRes = dispatch(state, {
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: fireAmulet.instanceId,
    });
    expect(summonRes.ok).toBe(true);
    if (!summonRes.ok) return;

    const topInterrupt = summonRes.state.interruptStack.at(-1)!;
    expect(topInterrupt.type).toBe('CHOOSE_CARDS_FROM_REVEAL');

    // 发起者 p1 可见全部 4 张亮出牌
    const viewP1 = projectStateForViewer(summonRes.state, 'p1');
    const p1Reveal = viewP1.interruptStack.at(-1)!.payload.revealedCards as CardInstance[];
    expect(p1Reveal).toHaveLength(4);

    // 对手 p2 与观战者绝不可看到任何亮出牌 ID，仅可见数量 4
    for (const viewer of ['p2', null] as const) {
      const viewOther = projectStateForViewer(summonRes.state, viewer);
      const otherPayload = viewOther.interruptStack.at(-1)!.payload;
      expect('revealedCards' in otherPayload).toBe(false);
      expect(otherPayload.revealedCardCount).toBe(4);
      const raw = JSON.stringify(viewOther);
      for (const c of top4) {
        expect(raw).not.toContain(c.instanceId);
      }
    }

    // p1 选留第 1 张，其余 3 张暗置弃置 -> 校验事件脱敏
    const resolveRes = dispatch(summonRes.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: topInterrupt.id,
      choice: { selectedInstanceIds: [p1Reveal[0]!.instanceId] },
    });
    expect(resolveRes.ok).toBe(true);
    if (!resolveRes.ok) return;

    const eventsForP2 = projectEventsForViewer(resolveRes.events, 'p2', {
      authState: resolveRes.state,
    });
    const drawnEv = eventsForP2.find((e) => e.type === 'CARD_DRAWN');
    expect(drawnEv && drawnEv.type === 'CARD_DRAWN' && drawnEv.cardInstanceId).toBe('hidden');
    expect(drawnEv && drawnEv.type === 'CARD_DRAWN' && drawnEv.cardId).toBeUndefined();

    const discardEvs = eventsForP2.filter((e) => e.type === 'CARD_DISCARDED');
    expect(discardEvs).toHaveLength(3);
    for (const ev of discardEvs) {
      if (ev.type === 'CARD_DISCARDED') {
        expect(ev.faceUp).toBe(false);
        expect(ev.cardInstanceId).toBe('hidden');
        expect(ev.cardId).toBeUndefined();
      }
    }
  });

  it('Domain 8: Crystal Orb (#34) Peek visible only to owner; Blind Discard hidden from EVERYONE including owner', () => {
    const state = createThreePlayerTurnState();
    const p1 = state.players[0]!;
    p1.crystals = 10;
    const orb = makeCard(34, 1, 'p1');
    p1.inPlay = [orb];
    const secretTopA = makeCard(47, 1);
    const secretTopB = makeCard(48, 1);
    state.drawPile.push(secretTopB, secretTopA);

    // 激活水晶球 -> 分支 A 窥视
    const actA = dispatch(state, {
      playerId: 'p1',
      type: 'ACTIVATE_CARD',
      cardInstanceId: orb.instanceId,
    });
    expect(actA.ok).toBe(true);
    if (!actA.ok) return;

    const peekRes = dispatch(actA.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: actA.state.interruptStack.at(-1)!.id,
      choice: { branch: 'PEEK' },
    });
    expect(peekRes.ok).toBe(true);
    if (!peekRes.ok) return;

    // 仅发起者可见窥视牌
    const viewP1 = projectStateForViewer(peekRes.state, 'p1');
    const p1Peeked = viewP1.interruptStack.at(-1)!.payload.revealedCards as CardInstance[];
    expect(p1Peeked).toHaveLength(1);
    expect(p1Peeked[0]!.cardId).toBe(47);

    // 对手与观战者绝不可见窥视牌
    for (const viewer of ['p2', null] as const) {
      const v = projectStateForViewer(peekRes.state, viewer);
      expect(JSON.stringify(v)).not.toContain(secretTopA.instanceId);
      expect(v.interruptStack.at(-1)!.payload.revealedCardCount).toBe(1);
    }

    // 退回至激活前，改走分支 B 盲弃（付 3 水晶盲弃牌库顶）
    const blindRes = dispatch(actA.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: actA.state.interruptStack.at(-1)!.id,
      choice: { branch: 'BLIND_DISCARD' },
    });
    expect(blindRes.ok).toBe(true);
    if (!blindRes.ok) return;

    // 盲弃事件：连发起者 p1 本人也不可见牌面与 instanceId！
    for (const viewer of ['p1', 'p2', null] as const) {
      const evs = projectEventsForViewer(blindRes.events, viewer, {
        authState: blindRes.state,
      });
      const disc = evs.find((e) => e.type === 'CARD_DISCARDED');
      expect(disc).toBeDefined();
      if (disc && disc.type === 'CARD_DISCARDED') {
        expect(disc.faceUp).toBe(false);
        expect(disc.cardInstanceId).toBe('hidden');
        expect(disc.cardId).toBeUndefined();
      }
      expect(JSON.stringify(evs)).not.toContain(secretTopA.instanceId);
    }
  });

  it('Domain 9: Naria (#12) distributes secretly (initiator + recipient see card, 3rd party blind); Vampiric Crown (#36) reveals publicly to all', () => {
    const state = createThreePlayerTurnState();
    const p1 = state.players[0]!;
    p1.summoningGauge = 5;
    p1.crystals = 10;
    p1.reserve = ['water', 'earth', 'fire', 'air', 'water'];

    const naria = makeCard(12, 1, 'p1');
    const crown = makeCard(36, 1, 'p1');
    const handToDiscard = makeCard(28, 1, 'p1');
    p1.hand = [naria, crown, handToDiscard];

    const nariaCards = [makeCard(31, 1), makeCard(32, 1), makeCard(33, 1)];
    const crownDrawCard = makeCard(22, 2);
    state.drawPile.push(crownDrawCard, ...nariaCards);

    // 1. 召唤先知娜莉亚 (#12)
    const sumNaria = dispatch(state, {
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: naria.instanceId,
    });
    expect(sumNaria.ok).toBe(true);
    if (!sumNaria.ok) return;

    const nariaTask = sumNaria.state.interruptStack.at(-1)!;
    // 分牌中断期间：仅 p1 可见 3 张待分配牌
    expect(
      (projectStateForViewer(sumNaria.state, 'p1').interruptStack.at(-1)!.payload
        .revealedCards as CardInstance[]).length,
    ).toBe(3);
    expect(JSON.stringify(projectStateForViewer(sumNaria.state, 'p2'))).not.toContain(
      nariaCards[0]!.instanceId,
    );

    // 分配：p1 得 33, p2 得 32, p3 得 31
    const distRes = dispatch(sumNaria.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: nariaTask.id,
      choice: {
        assignments: {
          p1: nariaCards[2]!.instanceId,
          p2: nariaCards[1]!.instanceId,
          p3: nariaCards[0]!.instanceId,
        },
      },
    });
    expect(distRes.ok).toBe(true);
    if (!distRes.ok) return;

    // 校验娜莉亚分牌事件视野：
    // - 发起者 p1：全部 3 张去向均可见
    const p1DistEvs = projectEventsForViewer(distRes.events, 'p1', { authState: distRes.state })
      .filter((e) => e.type === 'CARD_DRAWN');
    expect(p1DistEvs).toHaveLength(3);
    expect(p1DistEvs.every((e) => e.type === 'CARD_DRAWN' && e.cardId !== undefined)).toBe(true);

    // - 接收者 p2：仅看见自己收到的 32，看不到 p1 和 p3 收到的牌
    const p2DistEvs = projectEventsForViewer(distRes.events, 'p2', { authState: distRes.state })
      .filter((e) => e.type === 'CARD_DRAWN');
    const p2OwnEv = p2DistEvs.find((e) => e.type === 'CARD_DRAWN' && e.playerId === 'p2');
    const p2SeesP3Ev = p2DistEvs.find((e) => e.type === 'CARD_DRAWN' && e.playerId === 'p3');
    expect(p2OwnEv && p2OwnEv.type === 'CARD_DRAWN' && p2OwnEv.cardId).toBe(32);
    expect(p2SeesP3Ev && p2SeesP3Ev.type === 'CARD_DRAWN' && p2SeesP3Ev.cardId).toBeUndefined();
    expect(p2SeesP3Ev && p2SeesP3Ev.type === 'CARD_DRAWN' && p2SeesP3Ev.cardInstanceId).toBe(
      'hidden',
    );

    // - 观战者：全部 3 张均隐藏
    const specDistEvs = projectEventsForViewer(distRes.events, null, { authState: distRes.state })
      .filter((e) => e.type === 'CARD_DRAWN');
    expect(
      specDistEvs.every(
        (e) => e.type === 'CARD_DRAWN' && e.cardId === undefined && e.cardInstanceId === 'hidden',
      ),
    ).toBe(true);

    // 2. 召唤吸血王冠 (#36) -> 选择 DRAW 或 DISCARD 均向全场公开展示
    const sumCrown = dispatch(distRes.state, {
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: crown.instanceId,
    });
    expect(sumCrown.ok).toBe(true);
    if (!sumCrown.ok) return;

    // 决策中断期间：handCardIds 仅对 p1 可见，对 p2 脱敏
    const p2CrownWait = projectStateForViewer(sumCrown.state, 'p2');
    expect('handCardIds' in p2CrownWait.interruptStack.at(-1)!.payload).toBe(false);
    expect(p2CrownWait.interruptStack.at(-1)!.payload.handCardCount).toBeGreaterThan(0);

    // 分支 DRAW：公开展示给所有玩家与观战者
    const crownDrawRes = dispatch(sumCrown.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: sumCrown.state.interruptStack.at(-1)!.id,
      choice: { mode: 'DRAW' },
    });
    expect(crownDrawRes.ok).toBe(true);
    if (!crownDrawRes.ok) return;

    for (const viewer of ['p1', 'p2', 'p3', null] as const) {
      const evs = projectEventsForViewer(crownDrawRes.events, viewer, {
        authState: crownDrawRes.state,
      });
      const drawEv = evs.find((e) => e.type === 'CARD_DRAWN');
      expect(drawEv && drawEv.type === 'CARD_DRAWN' && drawEv.cardId).toBe(22);
      expect(drawEv && drawEv.type === 'CARD_DRAWN' && drawEv.cardInstanceId).toBe(
        crownDrawCard.instanceId,
      );
    }

    // 分支 DISCARD：公开展示弃置手牌给所有玩家与观战者
    const crownDiscardRes = dispatch(sumCrown.state, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: sumCrown.state.interruptStack.at(-1)!.id,
      choice: { mode: 'DISCARD', cardInstanceId: handToDiscard.instanceId },
    });
    expect(crownDiscardRes.ok).toBe(true);
    if (!crownDiscardRes.ok) return;

    for (const viewer of ['p1', 'p2', 'p3', null] as const) {
      const evs = projectEventsForViewer(crownDiscardRes.events, viewer, {
        authState: crownDiscardRes.state,
      });
      const discEv = evs.find((e) => e.type === 'CARD_DISCARDED');
      expect(discEv && discEv.type === 'CARD_DISCARDED' && discEv.faceUp).toBe(true);
      expect(discEv && discEv.type === 'CARD_DISCARDED' && discEv.cardId).toBe(28);
    }
  });
});
