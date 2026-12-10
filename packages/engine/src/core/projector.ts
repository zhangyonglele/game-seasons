import type { ElementType } from '@seasons/game-data';
import type { DomainEvent, GameConfig, GamePhase } from '@seasons/protocol';
import type {
  BoardState,
  CardInstance,
  FinalPlayerScore,
  GameState,
  InterruptTask,
  PendingRoundEndContinuation,
  PendingTriggerEntry,
  PlayerState,
  PlayerTurnFlags,
  PreludeState,
} from './state';

/**
 * 视野隔离后的玩家视图（对手/观战者严禁下发 hand / libraryYear2 / libraryYear3 实体卡牌）。
 */
export interface ProjectedPlayerState {
  id: string;
  name: string;
  color: PlayerState['color'];
  crystals: number;
  summoningGauge: number;
  bonusesUsed: number;
  reserve: ElementType[];
  handCount: number;
  /** 仅己方可见，对手与观战者为 null */
  hand: CardInstance[] | null;
  libraryYear2Count: number;
  /** 仅己方可见，对手与观战者为 null */
  libraryYear2: CardInstance[] | null;
  libraryYear3Count: number;
  /** 仅己方可见，对手与观战者为 null */
  libraryYear3: CardInstance[] | null;
  inPlay: CardInstance[];
  selectedDieId: string | null;
  turnFlags: PlayerTurnFlags;
}

/**
 * 视野隔离后的序章视图（仅下发己方当前轮抽包与已选牌，他人仅可见锁定布尔态与张数）。
 */
export interface ProjectedPreludeState {
  draftRound: number;
  myDraftPack: CardInstance[];
  myDraftedCards: CardInstance[];
  myPendingDraftPickId: string | null;
  draftLockedByPlayer: Record<string, boolean>;
  draftPackSizes: Record<string, number>;
  draftedCounts: Record<string, number>;
  splitSubmitted: Record<string, boolean>;
}

/**
 * 视野隔离后的脱敏游戏状态（严禁包含 rngState / drawPile / 暗置 discardPile / 他人隐藏牌）。
 */
export interface ProjectedGameState {
  version: number;
  viewerId: string | null;
  config: GameConfig;
  /** 仅 GAME_OVER 终局后公开以便录像复盘，对局进行中严格剥离 */
  initialSeed?: number;
  phase: GamePhase;
  prelude: ProjectedPreludeState | null;
  board: BoardState;
  energyStockpile: Record<ElementType, number>;
  drawPileCount: number;
  discardPileCount: number;
  /** 仅当 config.allowPublicDiscardView === true 时，暴露曾公开离场/展示的弃牌历史（绝不含暗置弃牌） */
  publicDiscardCards?: CardInstance[];
  players: ProjectedPlayerState[];
  firstPlayerIndex: number;
  activePlayerIndex: number;
  playersActedThisPhase: number;
  interruptStack: InterruptTask[];
  pendingTriggers: PendingTriggerEntry[];
  pendingRoundEnd: PendingRoundEndContinuation | null;
  endGameBonuses: Record<string, number>;
  finalScores?: FinalPlayerScore[];
  winnerIds?: string[];
}

export interface ProjectEventOptions {
  /** 是否允许暴露对局种子（仅终局或完整录像回放时为 true） */
  revealSeed?: boolean;
  /** 权威状态引用（用于精准解析 #12 先知娜莉亚 发起者身份等跨玩家归属） */
  authState?: GameState;
  /** 若调用方已知 #12 娜莉亚的发起者 ID，可直接透传 */
  nariaInitiatorId?: string | null;
}

function cloneCard(card: CardInstance): CardInstance {
  return {
    instanceId: card.instanceId,
    cardId: card.cardId,
    ownerId: card.ownerId,
    isTapped: card.isTapped,
    storedEnergies: [...card.storedEnergies],
    ...(card.metadata ? { metadata: { ...card.metadata } } : {}),
  };
}

function projectInterruptTaskForViewer(task: InterruptTask, viewerId: string | null): InterruptTask {
  const isTarget = viewerId !== null && task.targetPlayerId === viewerId;
  if (isTarget) {
    // 目标玩家本人需要看到其决策所需的 payload（如 revealedCards / handCardIds）
    const payloadCopy: Record<string, unknown> = { ...task.payload };
    if (Array.isArray(task.payload.revealedCards)) {
      payloadCopy.revealedCards = (task.payload.revealedCards as CardInstance[]).map(cloneCard);
    }
    if (Array.isArray(task.payload.handCardIds)) {
      payloadCopy.handCardIds = [...(task.payload.handCardIds as string[])];
    }
    return {
      ...task,
      payload: payloadCopy,
    };
  }

  // 非目标玩家 / 观战者：彻底剔除任何隐藏牌面或手牌实例 ID，仅保留公开计数与元信息
  const sanitizedPayload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(task.payload)) {
    if (key === 'revealedCards' && Array.isArray(value)) {
      sanitizedPayload.revealedCardCount = value.length;
      continue;
    }
    if (key === 'handCardIds' && Array.isArray(value)) {
      sanitizedPayload.handCardCount = value.length;
      continue;
    }
    if (key === 'peekedCard' || key === 'hiddenCards' || key === 'secretCard') {
      continue;
    }
    sanitizedPayload[key] = value;
  }

  return {
    ...task,
    payload: sanitizedPayload,
  };
}

function projectPreludeForViewer(
  prelude: PreludeState,
  viewerId: string | null,
): ProjectedPreludeState {
  const draftLockedByPlayer: Record<string, boolean> = {};
  const draftPackSizes: Record<string, number> = {};
  const draftedCounts: Record<string, number> = {};

  for (const [pid, pack] of Object.entries(prelude.draftPacks)) {
    draftPackSizes[pid] = pack.length;
  }
  for (const [pid, cards] of Object.entries(prelude.draftedCards)) {
    draftedCounts[pid] = cards.length;
  }
  for (const [pid, pick] of Object.entries(prelude.pendingDraftPicks)) {
    draftLockedByPlayer[pid] = pick !== null;
  }

  const isValidPlayer = viewerId !== null && viewerId in prelude.draftPacks;
  return {
    draftRound: prelude.draftRound,
    myDraftPack: isValidPlayer ? (prelude.draftPacks[viewerId] ?? []).map(cloneCard) : [],
    myDraftedCards: isValidPlayer ? (prelude.draftedCards[viewerId] ?? []).map(cloneCard) : [],
    myPendingDraftPickId: isValidPlayer ? (prelude.pendingDraftPicks[viewerId] ?? null) : null,
    draftLockedByPlayer,
    draftPackSizes,
    draftedCounts,
    splitSubmitted: { ...prelude.splitSubmitted },
  };
}

/**
 * 视野隔离状态投影器（Fog of War）：
 * 将权威 GameState 按接收者视角严格裁剪，确保 9 类敏感域零泄露。
 * @param authState 服务端权威状态
 * @param viewerId 观察者玩家 ID；观战者传 null
 */
export function projectStateForViewer(
  authState: GameState,
  viewerId: string | null,
): ProjectedGameState {
  const isGameOver = authState.phase === 'GAME_OVER';

  // 严格脱敏 config（对局未结束时剥离 config.seed，防止通过种子推演抽牌堆与未来掷骰）
  const projectedConfig: GameConfig = {
    ...authState.config,
    ...(isGameOver ? {} : { seed: undefined }),
  };

  const projectedPlayers: ProjectedPlayerState[] = authState.players.map((p) => {
    const isSelf = viewerId !== null && p.id === viewerId;
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      crystals: p.crystals,
      summoningGauge: p.summoningGauge,
      bonusesUsed: p.bonusesUsed,
      reserve: [...p.reserve],
      handCount: p.hand.length,
      hand: isSelf ? p.hand.map(cloneCard) : null,
      libraryYear2Count: p.libraryYear2.length,
      libraryYear2: isSelf ? p.libraryYear2.map(cloneCard) : null,
      libraryYear3Count: p.libraryYear3.length,
      libraryYear3: isSelf ? p.libraryYear3.map(cloneCard) : null,
      inPlay: p.inPlay.map(cloneCard),
      selectedDieId: p.selectedDieId,
      turnFlags: { ...p.turnFlags },
    };
  });

  // 仅当休闲开关 allowPublicDiscardView 开启时，暴露曾面朝上公开进入弃牌堆的记录
  const publicDiscardCards = authState.config.allowPublicDiscardView
    ? authState.discardPile.filter((c) => c.metadata?.discardedFaceUp === true).map(cloneCard)
    : undefined;

  const projected: ProjectedGameState = {
    version: authState.version,
    viewerId,
    config: projectedConfig,
    ...(isGameOver ? { initialSeed: authState.initialSeed } : {}),
    phase: authState.phase,
    prelude: authState.prelude ? projectPreludeForViewer(authState.prelude, viewerId) : null,
    board: {
      ...authState.board,
      seasonDicePool: {
        winter: authState.board.seasonDicePool.winter.map((d) => ({ ...d })),
        spring: authState.board.seasonDicePool.spring.map((d) => ({ ...d })),
        summer: authState.board.seasonDicePool.summer.map((d) => ({ ...d })),
        autumn: authState.board.seasonDicePool.autumn.map((d) => ({ ...d })),
      },
      currentRoundDice: authState.board.currentRoundDice.map((d) => ({ ...d })),
    },
    energyStockpile: { ...authState.energyStockpile },
    drawPileCount: authState.drawPile.length,
    discardPileCount: authState.discardPile.length,
    ...(publicDiscardCards !== undefined ? { publicDiscardCards } : {}),
    players: projectedPlayers,
    firstPlayerIndex: authState.firstPlayerIndex,
    activePlayerIndex: authState.activePlayerIndex,
    playersActedThisPhase: authState.playersActedThisPhase,
    interruptStack: authState.interruptStack.map((task) =>
      projectInterruptTaskForViewer(task, viewerId),
    ),
    pendingTriggers: authState.pendingTriggers.map((t) => ({
      ...t,
      cardInstanceIds: [...t.cardInstanceIds],
      eventPayload: { ...t.eventPayload },
    })),
    pendingRoundEnd: authState.pendingRoundEnd ? { ...authState.pendingRoundEnd } : null,
    endGameBonuses: { ...authState.endGameBonuses },
    ...(authState.finalScores
      ? { finalScores: authState.finalScores.map((s) => ({ ...s })) }
      : {}),
    ...(authState.winnerIds ? { winnerIds: [...authState.winnerIds] } : {}),
  };

  return projected;
}

function resolveNariaInitiatorId(
  source: string,
  options?: ProjectEventOptions,
): string | null {
  if (options?.nariaInitiatorId) {
    return options.nariaInitiatorId;
  }
  const authState = options?.authState;
  if (!authState || !source.startsWith('CARD_12_')) {
    return null;
  }
  const instanceId = source.slice('CARD_12_'.length);
  for (const player of authState.players) {
    if (player.inPlay.some((c) => c.instanceId === instanceId)) {
      return player.id;
    }
    if (player.hand.some((c) => c.instanceId === instanceId)) {
      return player.id;
    }
  }
  return null;
}

/**
 * 视野隔离领域事件投影器：
 * 确保下发给每个客户端的 DomainEvent 不泄露任何敏感牌面、instanceId 或对局种子。
 */
export function projectEventForViewer(
  event: DomainEvent,
  viewerId: string | null,
  options?: ProjectEventOptions,
): DomainEvent {
  switch (event.type) {
    case 'GAME_STARTED': {
      const revealSeed =
        options?.revealSeed === true || options?.authState?.phase === 'GAME_OVER';
      return {
        ...event,
        seed: revealSeed ? event.seed : 0,
      };
    }

    case 'CARD_DRAWN': {
      // #36 吸血王冠：官方规则强制向全场公开展示
      if (event.source.startsWith('CARD_36_VAMPIRIC_CROWN_PUBLIC_')) {
        return { ...event };
      }

      // #12 先知娜莉亚：发起者可见全部分配明细，接收者可见自己收到的牌，第三方及观战者脱敏
      if (event.source.startsWith('CARD_12_')) {
        const initiatorId = resolveNariaInitiatorId(event.source, options);
        const canSee =
          viewerId !== null && (viewerId === event.playerId || viewerId === initiatorId);
        if (canSee) {
          return { ...event };
        }
        return {
          ...event,
          cardInstanceId: 'hidden',
          cardId: undefined,
        };
      }

      // 常规抽牌：仅抽牌玩家本人可见具体牌面与实例 ID
      if (viewerId !== null && viewerId === event.playerId) {
        return { ...event };
      }
      return {
        ...event,
        cardInstanceId: 'hidden',
        cardId: undefined,
      };
    }

    case 'CARD_DISCARDED': {
      // 明置弃牌（如献祭离场、#36 吸血王冠公开弃牌、#31 2012 旧版风弃牌）：全场可见
      if (event.faceUp) {
        return { ...event };
      }

      // #34 水晶球分支 B 盲弃 & 召唤满额未亮牌暗弃：连发起者本人也严禁看到具体牌面与实例 ID！
      if (
        event.reason.startsWith('CARD_34_BLIND_DISCARD_') ||
        event.reason.includes('GAUGE_FULL')
      ) {
        return {
          ...event,
          cardInstanceId: 'hidden',
          cardId: undefined,
        };
      }

      // 其余暗置弃牌（如 #02 火之护符 / #09 圣杯 / 骰面抽牌未选弃牌）：
      // 发起者在决策时已看过亮出牌，但对手与观战者严禁获知 cardId 与 cardInstanceId
      if (viewerId !== null && viewerId === event.playerId) {
        return { ...event };
      }
      return {
        ...event,
        cardInstanceId: 'hidden',
        cardId: undefined,
      };
    }

    default:
      return event;
  }
}

export function projectEventsForViewer(
  events: readonly DomainEvent[],
  viewerId: string | null,
  options?: ProjectEventOptions,
): DomainEvent[] {
  return events.map((ev) => projectEventForViewer(ev, viewerId, options));
}

function makeHiddenCardPlaceholder(prefix: string, index: number): CardInstance {
  return {
    instanceId: `__hidden_${prefix}_${index}`,
    cardId: 0,
    ownerId: null,
    isTapped: false,
    storedEnergies: [],
  };
}

/**
 * 前端辅助函数：将服务端下发的严格脱敏 ProjectedGameState 物化为 UI 兼容的 GameState 结构。
 * 注意：绝不凭空还原任何隐藏信息，所有被裁剪的隐藏牌仅以无信息的占位壳填充以兼容 `.length` 展示。
 */
export function materializeProjectedStateForUI(projected: ProjectedGameState): GameState {
  const viewerId = projected.viewerId;

  const prelude: PreludeState | null = projected.prelude
    ? {
        draftRound: projected.prelude.draftRound,
        draftPacks: Object.fromEntries(
          projected.players.map((p) => [
            p.id,
            p.id === viewerId
              ? projected.prelude!.myDraftPack
              : Array.from({ length: projected.prelude!.draftPackSizes[p.id] ?? 0 }, (_, idx) =>
                  makeHiddenCardPlaceholder(`pack_${p.id}`, idx),
                ),
          ]),
        ),
        draftedCards: Object.fromEntries(
          projected.players.map((p) => [
            p.id,
            p.id === viewerId
              ? projected.prelude!.myDraftedCards
              : Array.from({ length: projected.prelude!.draftedCounts[p.id] ?? 0 }, (_, idx) =>
                  makeHiddenCardPlaceholder(`drafted_${p.id}`, idx),
                ),
          ]),
        ),
        pendingDraftPicks: Object.fromEntries(
          projected.players.map((p) => [
            p.id,
            p.id === viewerId
              ? projected.prelude!.myPendingDraftPickId
              : projected.prelude!.draftLockedByPlayer[p.id]
                ? '__locked__'
                : null,
          ]),
        ),
        splitSubmitted: { ...projected.prelude.splitSubmitted },
      }
    : null;

  return {
    version: projected.version,
    config: projected.config,
    initialSeed: projected.initialSeed ?? 0,
    rngState: 0,
    nextIdSeq: 0,
    phase: projected.phase,
    prelude,
    board: projected.board,
    energyStockpile: projected.energyStockpile,
    drawPile: Array.from({ length: projected.drawPileCount }, (_, idx) =>
      makeHiddenCardPlaceholder('draw', idx),
    ),
    discardPile: Array.from({ length: projected.discardPileCount }, (_, idx) =>
      makeHiddenCardPlaceholder('discard', idx),
    ),
    players: projected.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      crystals: p.crystals,
      summoningGauge: p.summoningGauge,
      bonusesUsed: p.bonusesUsed,
      reserve: p.reserve,
      hand:
        p.hand ??
        Array.from({ length: p.handCount }, (_, idx) =>
          makeHiddenCardPlaceholder(`hand_${p.id}`, idx),
        ),
      libraryYear2:
        p.libraryYear2 ??
        Array.from({ length: p.libraryYear2Count }, (_, idx) =>
          makeHiddenCardPlaceholder(`y2_${p.id}`, idx),
        ),
      libraryYear3:
        p.libraryYear3 ??
        Array.from({ length: p.libraryYear3Count }, (_, idx) =>
          makeHiddenCardPlaceholder(`y3_${p.id}`, idx),
        ),
      inPlay: p.inPlay,
      selectedDieId: p.selectedDieId,
      turnFlags: p.turnFlags,
    })),
    firstPlayerIndex: projected.firstPlayerIndex,
    activePlayerIndex: projected.activePlayerIndex,
    playersActedThisPhase: projected.playersActedThisPhase,
    interruptStack: projected.interruptStack,
    pendingTriggers: projected.pendingTriggers,
    pendingRoundEnd: projected.pendingRoundEnd,
    endGameBonuses: projected.endGameBonuses,
    finalScores: projected.finalScores,
    winnerIds: projected.winnerIds,
  };
}
