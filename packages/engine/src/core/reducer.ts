import {
  MONTHS_PER_YEAR,
  TOTAL_YEARS,
  getCardDefinition,
  getEffectiveCardTimings,
  getSeasonFromMonth,
  type SpecialAbilityTokenId,
} from '@seasons/game-data';
import {
  PlayerCommandSchema,
  type DomainEvent,
  type PlayerCommand,
} from '@seasons/protocol';
import { produce } from 'immer';
import {
  checkAndTriggerDroughtEnchantment,
  executeVisionDiscardTop,
} from '../expansions/enchantments';
import { executeSpecialAbilityToken } from '../expansions/specialAbilityTokens';
import type {
  ActionContext,
  CardScriptRegistry,
  DispatchResult,
  EngineErrorCode,
  InterruptHandlerRegistry,
} from './context';
import { defaultCardRegistry, defaultInterruptRegistry } from './context';
import { computeSummonCost, executeSummonPayment, resolveSummonPayment } from './cost';
import { drainPendingTriggers, enqueueEventListeners } from './eventBus';
import { resolveMandatoryDieResources, resolveTopInterruptTask } from './interrupt';
import { shuffleInPlace } from './prng';
import {
  changeSummoningGauge,
  checkAndPushReserveOverflow,
  drawCardFromDeck,
  executeBonusAction,
  executeRegularTransmutation,
  moveCardToDiscard,
} from './resources';
import { finalizeGameScoring } from './scoring';
import {
  allocateDeterministicId,
  createFreshTurnFlags,
  enterRoundRollDicePhase,
  getActivePlayer,
  getEffectiveCardId,
  getPlayerById,
  rollSeasonDiceForCurrentRound,
  type GameState,
} from './state';

export interface DispatchOptions {
  cardRegistry?: CardScriptRegistry;
  interruptRegistry?: InterruptHandlerRegistry;
}

/**
 * 推进或倒退季节指示物（供轮末时间骰与 #07 时光之靴共用）。
 * 返回是否跨季、是否跨过 12->1（向前跨年/终局）或 1->12（向后倒流年份）。
 */
export function moveSeasonTrack(
  ctx: ActionContext,
  steps: number,
  source: string,
): {
  crossedSeasonBoundary: boolean;
  crossedForwardYearBoundary: boolean;
  previousSeason: GameState['board']['season'];
  newSeason: GameState['board']['season'];
} {
  const fromYear = ctx.state.board.year;
  const fromMonth = ctx.state.board.month;
  const previousSeason = ctx.state.board.season;

  // 将 (year, month) 转为 0-based 总月数（若已越过第 3 年第 12 格处于延迟终局区，则按第 4 年偏移计算）
  const effectiveFromYear =
    ctx.state.board.pendingGameEndAfterRound && fromYear === TOTAL_YEARS
      ? TOTAL_YEARS + 1
      : fromYear;
  const fromAbsolute = (effectiveFromYear - 1) * MONTHS_PER_YEAR + (fromMonth - 1);
  const rawToAbsolute = fromAbsolute + steps;

  // 第 1 年第 1 格不可退回第 0 年
  const clampedMin = Math.max(0, rawToAbsolute);
  const crossedForwardYearBoundary =
    steps > 0 &&
    effectiveFromYear <= TOTAL_YEARS &&
    Math.floor(clampedMin / MONTHS_PER_YEAR) > Math.floor(fromAbsolute / MONTHS_PER_YEAR);

  // 计算新的 month (1..12) 与 year（注意第 3 年越过第 12 格时，month 落到 1..3 且 year 维持 3 直到终局判定）
  const toMonth = (clampedMin % MONTHS_PER_YEAR) + 1;
  const rawYear = Math.floor(clampedMin / MONTHS_PER_YEAR) + 1;
  const toYear = Math.min(TOTAL_YEARS, Math.max(1, rawYear)) as 1 | 2 | 3;
  const newSeason = getSeasonFromMonth(toMonth);

  ctx.state.board.month = toMonth;
  // 若从第 3 年延迟终局区向后倒退回第 3 年内（< 36），解除延迟终局标记
  if (
    steps < 0 &&
    ctx.state.board.pendingGameEndAfterRound &&
    clampedMin < TOTAL_YEARS * MONTHS_PER_YEAR
  ) {
    ctx.state.board.pendingGameEndAfterRound = false;
  }
  // 若是向后倒退跨年（例如第 2 年冬退回第 1 年秋），立刻同步更新年份（保留已有手牌）
  if (steps < 0 && toYear < fromYear) {
    ctx.state.board.year = toYear;
  }

  const crossedSeasonBoundary = newSeason !== previousSeason;

  ctx.events.push({
    type: 'SEASON_TRACK_MOVED',
    fromYear,
    fromMonth,
    toYear,
    toMonth,
    steps,
    source,
  });

  return {
    crossedSeasonBoundary,
    crossedForwardYearBoundary,
    previousSeason,
    newSeason,
  };
}

/**
 * 进入当前 activePlayer 的个人回合：
 * 1. 若场上存在 #64 坚定之骰（含渡鸦拟态），压入坚定之骰联合前置窗口（支持先用未横置 #15 恶意之骰重掷）；
 * 2. 否则若场上已有未横置的 #15 恶意之骰（含渡鸦拟态），压入前置重掷询问中断；
 * 3. 否则直接强制结算骰面能量与水晶（并检查储备区溢出）。
 */
function startActivePlayerTurn(ctx: ActionContext): void {
  const player = getActivePlayer(ctx.state);
  player.turnFlags = createFreshTurnFlags();
  // 注意：不在此处清空 privatePeek，保留轮末/对手回合由 #57 埃奥利斯雕像获得的私人偷看供本回合查看（回合结束时清空）

  const untappedMalice = player.inPlay.filter(
    (c) => getEffectiveCardId(c) === 15 && !c.isTapped,
  );
  const hasSteadfastDie = player.inPlay.some((c) => getEffectiveCardId(c) === 64);

  if (hasSteadfastDie) {
    ctx.pushInterrupt({
      type: 'CHOOSE_STEADFAST_DIE_OPTION',
      targetPlayerId: player.id,
      payload: {
        availableMaliceIds: untappedMalice.map((c) => c.instanceId),
        hasSteadfastDie: true,
      },
      onResolveEffectId: 'CORE_CHOOSE_STEADFAST_DIE_OPTION',
    });
    return;
  }

  if (untappedMalice.length > 0) {
    ctx.pushInterrupt({
      type: 'CONFIRM_DIE_OF_MALICE_BEFORE_DIE',
      targetPlayerId: player.id,
      payload: {
        availableCardInstanceIds: untappedMalice.map((c) => c.instanceId),
      },
      onResolveEffectId: 'CORE_CONFIRM_DIE_OF_MALICE',
    });
    return;
  }

  player.turnFlags.dieOfMaliceChecked = true;
  resolveMandatoryDieResources(ctx, player.id);
}

/**
 * 推进轮次结束多阶段管线（ROUND_END）：
 * 严格遵循：轮末牌 -> 检查时光之靴延迟终局 -> 推进时间骰 -> 跨季(先于终局!) -> 跨年/终局 -> 重置并换起始玩家。
 * 任意一步若压入中断栈即优雅暂停，待中断栈清空后自动续跑。
 */
function advanceRoundEndPipeline(ctx: ActionContext): void {
  while (
    ctx.state.phase === 'ROUND_END' &&
    ctx.state.interruptStack.length === 0 &&
    ctx.state.pendingRoundEnd !== null
  ) {
    // 优先排空尚未结算完的常时触发队列
    if (ctx.state.pendingTriggers.length > 0) {
      drainPendingTriggers(ctx);
      if (ctx.state.interruptStack.length > 0) return;
    }

    const cont = ctx.state.pendingRoundEnd;

    switch (cont.step) {
      case 'ROUND_END_CARDS': {
        cont.step = 'CHECK_BOOT_DELAYED_END';
        ctx.enqueueEvent('ROUND_END', {}, ctx.state.firstPlayerIndex);
        drainPendingTriggers(ctx);
        if (ctx.state.interruptStack.length > 0) return;
        break;
      }

      case 'CHECK_BOOT_DELAYED_END': {
        // 第 3 年经由 #07 时光之靴直接越过第 12 格：跳过时间骰推进与二次换季，直接终局计分
        if (ctx.state.board.pendingGameEndAfterRound) {
          finalizeGameScoring(ctx);
          return;
        }
        cont.step = 'ADVANCE_TIME_DIE';
        break;
      }

      case 'ADVANCE_TIME_DIE': {
        const unpickedDie = ctx.state.board.currentRoundDice.find(
          (d) => d.id === ctx.state.board.unpickedDieId,
        );
        const pips = unpickedDie ? unpickedDie.faces[unpickedDie.currentFaceIndex]!.pips : 1;
        const fromMonth = ctx.state.board.month;
        const move = moveSeasonTrack(ctx, pips, `TIME_DIE_${unpickedDie?.id ?? 'UNKNOWN'}`);
        const toMonth = ctx.state.board.month;

        cont.crossedSeasonBoundary = move.crossedSeasonBoundary;
        cont.crossedYearBoundary = move.crossedForwardYearBoundary;
        cont.previousSeason = move.previousSeason;
        cont.newSeason = move.newSeason;
        cont.fromMonth = fromMonth;
        cont.toMonth = toMonth;
        cont.step = 'SEASON_CHANGE';
        break;
      }

      case 'SEASON_CHANGE': {
        cont.step = 'YEAR_OR_GAME_END';
        if (cont.crossedSeasonBoundary && cont.previousSeason && cont.newSeason) {
          ctx.state.board.season = cont.newSeason;
          ctx.events.push({
            type: 'SEASON_CHANGED',
            fromSeason: cont.previousSeason,
            toSeason: cont.newSeason,
          });
          // 关键时序：即使在第 3 年末跨过 12->1，也必须严格先结算本次跨季效果，再进入终局！
          ctx.enqueueEvent(
            'SEASON_CHANGED',
            { fromSeason: cont.previousSeason, toSeason: cont.newSeason },
            ctx.state.firstPlayerIndex,
          );
          if (cont.fromMonth !== undefined && cont.toMonth !== undefined) {
            checkAndTriggerDroughtEnchantment(ctx, cont.fromMonth, cont.toMonth, 1);
          }
          drainPendingTriggers(ctx);
          if (ctx.state.interruptStack.length > 0) return;
        }
        break;
      }

      case 'YEAR_OR_GAME_END': {
        if (cont.crossedYearBoundary) {
          if (ctx.state.board.year >= TOTAL_YEARS) {
            finalizeGameScoring(ctx);
            return;
          }

          const fromYear = ctx.state.board.year;
          const toYear = (fromYear + 1) as 2 | 3;
          ctx.state.board.year = toYear;

          for (const player of ctx.state.players) {
            const unlocking = toYear === 2 ? player.libraryYear2 : player.libraryYear3;
            if (unlocking.length > 0) {
              player.hand.push(...unlocking);
              if (toYear === 2) {
                player.libraryYear2 = [];
              } else {
                player.libraryYear3 = [];
              }
            }
          }

          ctx.events.push({
            type: 'YEAR_CHANGED',
            fromYear,
            toYear,
          });
        }
        cont.step = 'NEXT_ROUND_PREP';
        break;
      }

      case 'NEXT_ROUND_PREP': {
        for (const player of ctx.state.players) {
          for (const card of player.inPlay) {
            card.isTapped = false;
          }
          player.selectedDieId = null;
          player.turnFlags = createFreshTurnFlags();
        }
        ctx.events.push({ type: 'CARDS_UNTAPPED', round: ctx.state.board.round });

        ctx.state.firstPlayerIndex = (ctx.state.firstPlayerIndex + 1) % ctx.state.players.length;
        ctx.events.push({
          type: 'FIRST_PLAYER_ROTATED',
          newFirstPlayerId: ctx.state.players[ctx.state.firstPlayerIndex]!.id,
        });

        ctx.state.board.round += 1;
        ctx.state.pendingRoundEnd = null;

        if (ctx.state.config.manualDiceRoll) {
          enterRoundRollDicePhase(ctx.state, ctx.events);
        } else {
          rollSeasonDiceForCurrentRound(ctx.state, ctx.events);
        }
        return;
      }
    }
  }
}

/**
 * 顶层纯函数引擎入口：dispatch(state, command)。
 * 严格遵循 Gatekeeper -> Immer Draft Execution -> EventBus/Continuation Drain -> Output Bundle。
 */
export function dispatch(
  state: GameState,
  rawCommand: PlayerCommand,
  options?: DispatchOptions,
): DispatchResult {
  const parsed = PlayerCommandSchema.safeParse(rawCommand);
  if (!parsed.success) {
    return {
      ok: false,
      errorCode: 'INVALID_COMMAND_SCHEMA',
      message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    };
  }
  const cmd = parsed.data;
  const cardRegistry = options?.cardRegistry ?? defaultCardRegistry;
  const interruptRegistry = options?.interruptRegistry ?? defaultInterruptRegistry;

  if (state.phase === 'GAME_OVER') {
    return {
      ok: false,
      errorCode: 'INVALID_PHASE',
      message: 'Game is already over',
    };
  }

  // 校验玩家存在
  if (!state.players.some((p) => p.id === cmd.playerId)) {
    return {
      ok: false,
      errorCode: 'NOT_YOUR_TURN',
      message: `Unknown playerId: ${cmd.playerId}`,
    };
  }

  // 执行铁律：只要 interruptStack 非空，拒绝一切常规指令，只接受栈顶目标玩家的 RESOLVE_INTERRUPT
  if (state.interruptStack.length > 0 && cmd.type !== 'RESOLVE_INTERRUPT') {
    const top = state.interruptStack[state.interruptStack.length - 1]!;
    return {
      ok: false,
      errorCode: 'INTERRUPT_PENDING',
      message: `Pending interrupt ${top.type} (${top.id}) for player ${top.targetPlayerId} must be resolved first`,
    };
  }

  let error: { errorCode: EngineErrorCode; message: string } | null = null;
  const events: DomainEvent[] = [];
  let undoSafe = true;

  const nextState = produce(state, (draft) => {
    const ctx: ActionContext = {
      state: draft,
      config: draft.config,
      events,
      getCardScript: (cardId: number) => cardRegistry.get(cardId),
      markUndoUnsafe: () => {
        undoSafe = false;
      },
      pushInterrupt: (taskInput) => {
        const task = {
          ...taskInput,
          id: taskInput.id ?? allocateDeterministicId(draft, 'int'),
        };
        draft.interruptStack.push(task);
        // 若中断目标为对手，标记不可直接单人撤销
        if (task.targetPlayerId !== cmd.playerId) {
          undoSafe = false;
        }
        events.push({
          type: 'INTERRUPT_PUSHED',
          interruptId: task.id,
          interruptType: task.type,
          targetPlayerId: task.targetPlayerId,
        });
        return task;
      },
      enqueueEvent: (eventType, payload, startPlayerIndex) => {
        enqueueEventListeners(ctx, eventType, payload, startPlayerIndex);
      },
      addEndGameBonus: (playerId, amount) => {
        draft.endGameBonuses[playerId] = (draft.endGameBonuses[playerId] ?? 0) + amount;
      },
    };

    const fail = (errorCode: EngineErrorCode, message: string): void => {
      error = { errorCode, message };
    };

    // 1. 中断栈响应路由
    if (cmd.type === 'RESOLVE_INTERRUPT') {
      const res = resolveTopInterruptTask(
        ctx,
        cmd.playerId,
        cmd.interruptId,
        cmd.choice,
        interruptRegistry,
      );
      if (!res.ok) {
        fail(res.errorCode, res.message);
        return;
      }

      // 栈顶解决后，持续排空待执行常时触发队列与轮末续跑管线
      drainPendingTriggers(ctx);
      if (draft.phase === 'ROUND_END' && draft.interruptStack.length === 0) {
        advanceRoundEndPipeline(ctx);
      }

      draft.version += 1;
      return;
    }

    // 1.5 序章轮抽/构筑阶段（PRELUDE_DRAFT）：兼容标准 9 选 9 及 EK_01/EK_02/EK_03 三大序章结界
    if (draft.phase === 'PRELUDE_DRAFT') {
      const prelude = draft.prelude;
      if (!prelude) {
        fail('INVALID_PHASE', 'Prelude state is missing during PRELUDE_DRAFT');
        return;
      }

      // 模式 A：EK_01 元素构筑（每人 18 张同步选 9 张，其余洗回牌库）
      if (prelude.mode === 'EK_01_SELECT_9_OF_18') {
        const multiMap = (prelude.pendingMultiSelectPicks ??= Object.fromEntries(
          draft.players.map((p) => [p.id, null]),
        ));

        if (cmd.type === 'DRAFT_CANCEL_LOCK') {
          if (!multiMap[cmd.playerId]) {
            fail('CARD_CONDITION_NOT_MET', 'No locked elemental construction selection to cancel');
            return;
          }
          multiMap[cmd.playerId] = null;
          draft.version += 1;
          return;
        }

        if (cmd.type !== 'ELEMENTAL_CONSTRUCTION_SUBMIT') {
          fail(
            'INVALID_PHASE',
            `Elemental Construction requires ELEMENTAL_CONSTRUCTION_SUBMIT or DRAFT_CANCEL_LOCK, got ${cmd.type}`,
          );
          return;
        }

        const pack = prelude.draftPacks[cmd.playerId] ?? [];
        const uniqueIds = new Set(cmd.selectedCardInstanceIds);
        if (uniqueIds.size !== 9) {
          fail('INVALID_PAYMENT', 'Must select exactly 9 distinct cards out of 18');
          return;
        }
        const packIds = new Set(pack.map((c) => c.instanceId));
        for (const id of uniqueIds) {
          if (!packIds.has(id)) {
            fail('CARD_NOT_FOUND', `Card ${id} is not in ${cmd.playerId}'s 18-card pool`);
            return;
          }
        }

        multiMap[cmd.playerId] = [...cmd.selectedCardInstanceIds];

        const allLocked = draft.players.every((p) => multiMap[p.id] !== null);
        if (allLocked) {
          ctx.markUndoUnsafe();
          for (const p of draft.players) {
            const selectedSet = new Set(multiMap[p.id]!);
            const pPack = prelude.draftPacks[p.id] ?? [];
            const kept: typeof draft.drawPile = [];
            for (const c of pPack) {
              if (selectedSet.has(c.instanceId)) {
                c.ownerId = p.id;
                kept.push(c);
              } else {
                c.ownerId = null;
                draft.drawPile.push(c);
              }
            }
            prelude.draftedCards[p.id] = kept;
            prelude.draftPacks[p.id] = [];
            multiMap[p.id] = null;
          }
          shuffleInPlace(draft, draft.drawPile);
          events.push({ type: 'DRAFT_ROUND_COMPLETED', draftRound: 9 });
          draft.phase = 'PRELUDE_SPLIT';
          events.push({ type: 'PHASE_CHANGED', from: 'PRELUDE_DRAFT', to: 'PRELUDE_SPLIT' });
        }

        draft.version += 1;
        return;
      }

      // 常规 / EK_02 / EK_03 取消锁定
      if (cmd.type === 'DRAFT_CANCEL_LOCK') {
        if (prelude.pendingDraftPicks[cmd.playerId] === null) {
          fail('CARD_CONDITION_NOT_MET', 'No locked draft pick to cancel');
          return;
        }
        prelude.pendingDraftPicks[cmd.playerId] = null;
        draft.version += 1;
        return;
      }

      if (cmd.type !== 'DRAFT_PICK_CARD') {
        fail(
          'INVALID_PHASE',
          `Only DRAFT_PICK_CARD or DRAFT_CANCEL_LOCK is allowed during PRELUDE_DRAFT, got ${cmd.type}`,
        );
        return;
      }

      const isFinalDiscardStage =
        prelude.mode === 'EK_03_NATURAL_SELECTION' &&
        prelude.naturalSelectionStage === 'FINAL_DISCARD_1';
      const sourcePool = isFinalDiscardStage
        ? (prelude.draftedCards[cmd.playerId] ?? [])
        : (prelude.draftPacks[cmd.playerId] ?? []);
      const hasCard = sourcePool.some((c) => c.instanceId === cmd.cardInstanceId);
      if (!hasCard) {
        fail(
          'CARD_NOT_FOUND',
          `Card ${cmd.cardInstanceId} is not in ${cmd.playerId}'s active prelude pool`,
        );
        return;
      }

      prelude.pendingDraftPicks[cmd.playerId] = cmd.cardInstanceId;

      // 屏障检查：所有玩家均已锁定本轮选择
      const allLocked = draft.players.every((p) => prelude.pendingDraftPicks[p.id] !== null);
      if (allLocked) {
        ctx.markUndoUnsafe();

        // EK_03 子阶段 1：每人从 11 张中弃 1 张入弃牌堆，不传包，进入 10 轮传包轮抽
        if (
          prelude.mode === 'EK_03_NATURAL_SELECTION' &&
          prelude.naturalSelectionStage === 'INITIAL_DISCARD_1'
        ) {
          for (const p of draft.players) {
            const pickedId = prelude.pendingDraftPicks[p.id]!;
            const pPack = prelude.draftPacks[p.id]!;
            const idx = pPack.findIndex((c) => c.instanceId === pickedId);
            const [discarded] = pPack.splice(idx, 1);
            if (discarded) {
              moveCardToDiscard(ctx, discarded, p.id, false, 'EK_03_INITIAL_DISCARD');
            }
            prelude.pendingDraftPicks[p.id] = null;
          }
          events.push({ type: 'DRAFT_ROUND_COMPLETED', draftRound: 0 });
          prelude.naturalSelectionStage = 'DRAFT_10';
          prelude.draftRound = 1;
          draft.version += 1;
          return;
        }

        // EK_03 子阶段 3：从 10 张已选牌中弃 1 张入弃牌堆，留 9 张进入 PRELUDE_SPLIT
        if (isFinalDiscardStage) {
          for (const p of draft.players) {
            const pickedId = prelude.pendingDraftPicks[p.id]!;
            const pDrafted = prelude.draftedCards[p.id]!;
            const idx = pDrafted.findIndex((c) => c.instanceId === pickedId);
            const [discarded] = pDrafted.splice(idx, 1);
            if (discarded) {
              moveCardToDiscard(ctx, discarded, p.id, false, 'EK_03_FINAL_DISCARD');
            }
            prelude.pendingDraftPicks[p.id] = null;
          }
          draft.phase = 'PRELUDE_SPLIT';
          events.push({ type: 'PHASE_CHANGED', from: 'PRELUDE_DRAFT', to: 'PRELUDE_SPLIT' });
          draft.version += 1;
          return;
        }

        // 标准 9 轮 / EK_02 12 轮 / EK_03 10 轮顺时针轮抽
        const completedRound = prelude.draftRound;
        for (const p of draft.players) {
          const pickedId = prelude.pendingDraftPicks[p.id]!;
          const pPack = prelude.draftPacks[p.id]!;
          const cardIdx = pPack.findIndex((c) => c.instanceId === pickedId);
          const [pickedCard] = pPack.splice(cardIdx, 1);
          pickedCard!.ownerId = p.id;
          prelude.draftedCards[p.id]!.push(pickedCard!);
          prelude.pendingDraftPicks[p.id] = null;
        }

        events.push({ type: 'DRAFT_ROUND_COMPLETED', draftRound: completedRound });

        // 顺时针传包：玩家 i 的剩余轮抽包传给左手边下一位玩家 (i + 1) % n
        const n = draft.players.length;
        const rotatedPacks: Record<string, typeof draft.drawPile> = {};
        for (let i = 0; i < n; i++) {
          const fromPlayer = draft.players[i]!;
          const toPlayer = draft.players[(i + 1) % n]!;
          rotatedPacks[toPlayer.id] = prelude.draftPacks[fromPlayer.id]!;
        }
        prelude.draftPacks = rotatedPacks;

        const remainingPackSize = prelude.draftPacks[draft.players[0]!.id]?.length ?? 0;
        if (remainingPackSize <= 1) {
          for (const p of draft.players) {
            const lastCards = prelude.draftPacks[p.id] ?? [];
            for (const lastCard of lastCards) {
              lastCard.ownerId = p.id;
              prelude.draftedCards[p.id]!.push(lastCard);
            }
            prelude.draftPacks[p.id] = [];
          }
          const finalRound = prelude.mode === 'EK_02_DRAFT_12' ? 12 : prelude.mode === 'EK_03_NATURAL_SELECTION' ? 10 : 9;
          prelude.draftRound = finalRound;
          events.push({ type: 'DRAFT_ROUND_COMPLETED', draftRound: finalRound });

          if (prelude.mode === 'EK_03_NATURAL_SELECTION') {
            prelude.naturalSelectionStage = 'FINAL_DISCARD_1';
          } else {
            draft.phase = 'PRELUDE_SPLIT';
            events.push({ type: 'PHASE_CHANGED', from: 'PRELUDE_DRAFT', to: 'PRELUDE_SPLIT' });
          }
        } else {
          prelude.draftRound += 1;
        }
      }

      draft.version += 1;
      return;
    }

    // 1.6 序章三年藏书分堆阶段（PRELUDE_SPLIT）：支持 3+3+3 与 EK_02 的 4+4+4
    if (draft.phase === 'PRELUDE_SPLIT') {
      const prelude = draft.prelude;
      if (!prelude) {
        fail('INVALID_PHASE', 'Prelude state is missing during PRELUDE_SPLIT');
        return;
      }

      if (cmd.type !== 'SPLIT_LIBRARIES') {
        fail(
          'INVALID_PHASE',
          `Only SPLIT_LIBRARIES is allowed during PRELUDE_SPLIT, got ${cmd.type}`,
        );
        return;
      }

      if (prelude.splitSubmitted[cmd.playerId]) {
        fail('CARD_CONDITION_NOT_MET', `Player ${cmd.playerId} has already submitted library split`);
        return;
      }

      const splitSize = prelude.splitSize;
      const expectedTotal = splitSize * 3;
      const drafted = prelude.draftedCards[cmd.playerId] ?? [];
      if (
        cmd.year1.length !== splitSize ||
        cmd.year2.length !== splitSize ||
        cmd.year3.length !== splitSize
      ) {
        fail(
          'INVALID_PAYMENT',
          `SPLIT_LIBRARIES requires ${splitSize}+${splitSize}+${splitSize} partition`,
        );
        return;
      }

      const allIds = [...cmd.year1, ...cmd.year2, ...cmd.year3];
      const uniqueIds = new Set(allIds);
      if (uniqueIds.size !== expectedTotal || drafted.length !== expectedTotal) {
        fail(
          'INVALID_PAYMENT',
          `SPLIT_LIBRARIES must partition all ${expectedTotal} drafted cards into ${splitSize}+${splitSize}+${splitSize}`,
        );
        return;
      }

      const draftedById = new Map(drafted.map((c) => [c.instanceId, c]));
      for (const id of allIds) {
        if (!draftedById.has(id)) {
          fail('CARD_NOT_FOUND', `Card ${id} is not in ${cmd.playerId}'s drafted pool`);
          return;
        }
      }

      const player = getPlayerById(draft, cmd.playerId);
      player.hand = cmd.year1.map((id) => {
        const c = draftedById.get(id)!;
        c.ownerId = player.id;
        return c;
      });
      player.libraryYear2 = cmd.year2.map((id) => {
        const c = draftedById.get(id)!;
        c.ownerId = player.id;
        return c;
      });
      player.libraryYear3 = cmd.year3.map((id) => {
        const c = draftedById.get(id)!;
        c.ownerId = player.id;
        return c;
      });

      prelude.draftedCards[cmd.playerId] = [];
      prelude.splitSubmitted[cmd.playerId] = true;
      ctx.markUndoUnsafe();
      events.push({ type: 'LIBRARIES_SPLIT', playerId: cmd.playerId });

      const allSplitDone = draft.players.every((p) => prelude.splitSubmitted[p.id]);
      if (allSplitDone) {
        const hasTokenPick = draft.players.some((p) => p.specialAbilityCandidates.length > 0);
        if (hasTokenPick) {
          prelude.pendingTokenPicks = Object.fromEntries(draft.players.map((p) => [p.id, null]));
          draft.phase = 'PRELUDE_TOKEN_PICK';
          events.push({
            type: 'PHASE_CHANGED',
            from: 'PRELUDE_SPLIT',
            to: 'PRELUDE_TOKEN_PICK',
          });
        } else {
          draft.prelude = null;
          if (draft.config.manualDiceRoll) {
            enterRoundRollDicePhase(draft, events);
          } else {
            rollSeasonDiceForCurrentRound(draft, events);
          }
        }
      }

      draft.version += 1;
      return;
    }

    // 1.7 扩展 1 序章收官：个人特殊能力标记秘密 3 选 1 并统一公开（PRELUDE_TOKEN_PICK）
    if (draft.phase === 'PRELUDE_TOKEN_PICK') {
      const prelude = draft.prelude;
      if (!prelude) {
        fail('INVALID_PHASE', 'Prelude state is missing during PRELUDE_TOKEN_PICK');
        return;
      }
      const tokenPicks = (prelude.pendingTokenPicks ??= Object.fromEntries(
        draft.players.map((p) => [p.id, null]),
      ));

      if (cmd.type === 'CANCEL_TOKEN_PICK_LOCK') {
        if (!tokenPicks[cmd.playerId]) {
          fail('CARD_CONDITION_NOT_MET', 'No locked special ability token pick to cancel');
          return;
        }
        tokenPicks[cmd.playerId] = null;
        draft.version += 1;
        return;
      }

      if (cmd.type !== 'PICK_SPECIAL_ABILITY_TOKEN') {
        fail(
          'INVALID_PHASE',
          `Only PICK_SPECIAL_ABILITY_TOKEN or CANCEL_TOKEN_PICK_LOCK is allowed during PRELUDE_TOKEN_PICK, got ${cmd.type}`,
        );
        return;
      }

      const player = getPlayerById(draft, cmd.playerId);
      if (!player.specialAbilityCandidates.includes(cmd.tokenId)) {
        fail(
          'CARD_NOT_FOUND',
          `Token ${cmd.tokenId} is not among ${cmd.playerId}'s 3 candidate tokens`,
        );
        return;
      }

      tokenPicks[cmd.playerId] = cmd.tokenId;

      const allPicked = draft.players.every((p) => tokenPicks[p.id] !== null);
      if (allPicked) {
        ctx.markUndoUnsafe();
        const selections: Record<string, SpecialAbilityTokenId> = {};
        for (const p of draft.players) {
          const chosen = tokenPicks[p.id]!;
          p.specialAbilityTokenId = chosen;
          p.specialAbilityTokenUsed = false;
          p.specialAbilityCandidates = [];
          selections[p.id] = chosen;
        }
        events.push({ type: 'SPECIAL_ABILITY_TOKENS_REVEALED', selections });
        draft.prelude = null;
        if (draft.config.manualDiceRoll) {
          enterRoundRollDicePhase(draft, events);
        } else {
          rollSeasonDiceForCurrentRound(draft, events);
        }
      }

      draft.version += 1;
      return;
    }

    // 2. 掷骰阶段（ROUND_ROLL_DICE，仅 manualDiceRoll=true 时停留）
    if (draft.phase === 'ROUND_ROLL_DICE') {
      if (cmd.type !== 'ROLL_SEASON_DICE') {
        fail(
          'INVALID_PHASE',
          `Only ROLL_SEASON_DICE is allowed during ROUND_ROLL_DICE, got ${cmd.type}`,
        );
        return;
      }

      const active = getActivePlayer(draft);
      if (active.id !== cmd.playerId) {
        fail('NOT_YOUR_TURN', `It is ${active.id}'s turn to roll the season dice`);
        return;
      }

      ctx.markUndoUnsafe();
      rollSeasonDiceForCurrentRound(draft, events);
      draft.version += 1;
      return;
    }

    // 3. 选骰阶段（ROUND_PICK_DICE）
    if (draft.phase === 'ROUND_PICK_DICE') {
      if (cmd.type !== 'PICK_DIE') {
        fail('INVALID_PHASE', `Only PICK_DIE is allowed during ROUND_PICK_DICE, got ${cmd.type}`);
        return;
      }

      const active = getActivePlayer(draft);
      if (active.id !== cmd.playerId) {
        fail('NOT_YOUR_TURN', `It is ${active.id}'s turn to pick a die`);
        return;
      }

      const die = draft.board.currentRoundDice.find((d) => d.id === cmd.dieId);
      if (!die) {
        fail('DIE_NOT_AVAILABLE', `Die ${cmd.dieId} is not in current round dice`);
        return;
      }
      const alreadyTaken = draft.players.some((p) => p.selectedDieId === cmd.dieId);
      if (alreadyTaken) {
        fail('DIE_NOT_AVAILABLE', `Die ${cmd.dieId} has already been picked`);
        return;
      }

      active.selectedDieId = die.id;
      events.push({ type: 'DIE_PICKED', playerId: active.id, dieId: die.id });

      draft.playersActedThisPhase += 1;
      if (draft.playersActedThisPhase < draft.players.length) {
        draft.activePlayerIndex = (draft.activePlayerIndex + 1) % draft.players.length;
      } else {
        // 所有玩家均已选骰 -> 剩下唯一未选骰为时间骰，进入 PLAYER_TURN
        const unpicked = draft.board.currentRoundDice.find(
          (d) => !draft.players.some((p) => p.selectedDieId === d.id),
        );
        draft.board.unpickedDieId = unpicked?.id ?? null;

        draft.phase = 'PLAYER_TURN';
        draft.activePlayerIndex = draft.firstPlayerIndex;
        draft.playersActedThisPhase = 0;
        events.push({ type: 'PHASE_CHANGED', from: 'ROUND_PICK_DICE', to: 'PLAYER_TURN' });

        startActivePlayerTurn(ctx);
      }

      draft.version += 1;
      return;
    }

    // 3. 个人回合自由行动阶段（PLAYER_TURN）
    if (draft.phase === 'PLAYER_TURN') {
      const active = getActivePlayer(draft);
      if (active.id !== cmd.playerId) {
        fail('NOT_YOUR_TURN', `It is ${active.id}'s turn`);
        return;
      }

      switch (cmd.type) {
        case 'USE_DIE_STAR': {
          if (active.turnFlags.steadfastDieUsed) {
            fail('DIE_ACTION_NOT_AVAILABLE', 'Season die actions are disabled because Steadfast Die was used');
            return;
          }
          const die = draft.board.currentRoundDice.find((d) => d.id === active.selectedDieId);
          const face = die?.faces[die.currentFaceIndex];
          if (!face || face.summonGauge <= 0) {
            fail('DIE_ACTION_NOT_AVAILABLE', 'Selected die face does not have a summon star');
            return;
          }
          if (active.turnFlags.dieStarUsed) {
            fail('DIE_ACTION_ALREADY_USED', 'Die summon star has already been used this turn');
            return;
          }
          active.turnFlags.dieStarUsed = true;
          changeSummoningGauge(ctx, active.id, face.summonGauge, `SEASON_DIE_STAR_${die!.id}`);
          break;
        }

        case 'USE_DIE_DRAW': {
          if (active.turnFlags.steadfastDieUsed) {
            fail('DIE_ACTION_NOT_AVAILABLE', 'Season die actions are disabled because Steadfast Die was used');
            return;
          }
          const die = draft.board.currentRoundDice.find((d) => d.id === active.selectedDieId);
          const face = die?.faces[die.currentFaceIndex];
          if (!face || !face.drawCard) {
            fail('DIE_ACTION_NOT_AVAILABLE', 'Selected die face does not have a draw icon');
            return;
          }
          if (active.turnFlags.dieDrawUsed) {
            fail('DIE_ACTION_ALREADY_USED', 'Die draw action has already been used this turn');
            return;
          }
          active.turnFlags.dieDrawUsed = true;
          const drawn = drawCardFromDeck(ctx);
          if (drawn) {
            ctx.pushInterrupt({
              type: 'CHOOSE_CARDS_FROM_REVEAL',
              targetPlayerId: active.id,
              payload: {
                reason: 'DIE_DRAW',
                revealedCards: [drawn],
                minSelect: 0,
                maxSelect: 1,
                actionOnSelect: 'ADD_TO_HAND',
                discardRestFaceDown: true,
              },
              onResolveEffectId: 'CORE_CHOOSE_CARDS_FROM_REVEAL',
            });
          }
          break;
        }

        case 'TRANSMUTE_ENERGY': {
          const res = executeRegularTransmutation(ctx, active.id, cmd.items);
          if (!res.ok) {
            fail(res.errorCode, res.message);
            return;
          }
          break;
        }

        case 'USE_BONUS_ACTION': {
          const res = executeBonusAction(ctx, active.id, cmd.bonusType, {
            exchangeOut: cmd.exchangeOut,
            exchangeIn: cmd.exchangeIn,
          });
          if (!res.ok) {
            fail(res.errorCode, res.message);
            return;
          }
          break;
        }

        case 'USE_SPECIAL_ABILITY_TOKEN': {
          const res = executeSpecialAbilityToken(ctx, active.id, cmd.payload);
          if (!res.ok) {
            fail(res.errorCode, res.message);
            return;
          }
          drainPendingTriggers(ctx);
          break;
        }

        case 'USE_ENCHANTMENT_ACTION': {
          const res = executeVisionDiscardTop(ctx, active.id);
          if (!res.ok) {
            fail(res.errorCode, res.message);
            return;
          }
          break;
        }

        case 'SUMMON_CARD': {
          if (
            draft.board.activeEnchantmentId === 'EK_04_ENTANGLING_ROOTS' &&
            active.turnFlags.handSummonsThisTurn >= 1
          ) {
            fail(
              'CARD_CONDITION_NOT_MET',
              'Entangling Roots limits normal hand summons to 1 card per turn',
            );
            return;
          }
          const handIdx = active.hand.findIndex((c) => c.instanceId === cmd.cardInstanceId);
          if (handIdx === -1) {
            fail('CARD_NOT_FOUND', `Card ${cmd.cardInstanceId} is not in player's hand`);
            return;
          }
          if (active.inPlay.length >= active.summoningGauge) {
            fail(
              'SUMMONING_GAUGE_FULL',
              `Summoning gauge full (${active.inPlay.length}/${active.summoningGauge})`,
            );
            return;
          }

          const card = active.hand[handIdx]!;
          const script = ctx.getCardScript(card.cardId);
          if (script.canSummon && !script.canSummon(ctx, active, card)) {
            fail('CARD_CONDITION_NOT_MET', `Card #${card.cardId} summon condition not met`);
            return;
          }

          const computed = computeSummonCost(
            ctx,
            active,
            card,
            'HAND',
            cmd.payment?.chosenElements,
          );

          // #31 元素护符动态自选费用校验（官方规则：至少选 1 种不同元素，最多 4 种）
          if (computed.isDynamicElementChoice) {
            const chosen = cmd.payment?.chosenElements ?? [];
            if (chosen.length < 1 || chosen.length > 4 || new Set(chosen).size !== chosen.length) {
              fail(
                'INVALID_PAYMENT',
                'Dynamic element choice card requires 1 to 4 distinct elements',
              );
              return;
            }
          }

          const paymentRes = resolveSummonPayment(active, computed, cmd.payment);
          if (!paymentRes.ok) {
            fail(paymentRes.errorCode, paymentRes.message);
            return;
          }

          // 先扣税费与自身费用，再置入战场并触发入场与监听事件
          executeSummonPayment(ctx, active.id, computed, paymentRes.energySlots, card.cardId);

          active.hand.splice(handIdx, 1);
          card.ownerId = active.id;
          card.isTapped = false;
          active.inPlay.push(card);
          active.turnFlags.handSummonsThisTurn += 1;

          events.push({
            type: 'CARD_SUMMONED',
            playerId: active.id,
            cardInstanceId: card.instanceId,
            cardId: card.cardId,
            source: 'HAND',
          });

          // 先入队常时监听（如春神权杖/杨格花瓶），再执行入场效果，确保顺时针/中断时序一致
          ctx.enqueueEvent(
            'CARD_SUMMONED',
            {
              playerId: active.id,
              cardInstanceId: card.instanceId,
              cardId: card.cardId,
              source: 'HAND',
            },
            draft.activePlayerIndex,
          );

          script.onSummon?.(ctx, card, cmd.payment as Record<string, unknown> | undefined);
          // 入场若降低储备上限（如 #56 梅索迪的魔灯、#57 艾奥里斯雕像），立即检查溢出
          checkAndPushReserveOverflow(ctx, active.id);
          drainPendingTriggers(ctx);
          break;
        }

        case 'ACTIVATE_CARD': {
          const card = active.inPlay.find((c) => c.instanceId === cmd.cardInstanceId);
          if (!card) {
            fail('CARD_NOT_FOUND', `Card ${cmd.cardInstanceId} is not in play`);
            return;
          }
          if (card.isTapped) {
            fail('CARD_ALREADY_TAPPED', `Card ${cmd.cardInstanceId} has already been activated this round`);
            return;
          }

          const effectiveCardId = getEffectiveCardId(card);
          const def = getCardDefinition(effectiveCardId);
          const effectiveTimings = getEffectiveCardTimings(def, draft.config.useBgaBalanceErrata);
          if (!effectiveTimings.includes('ACTIVATE')) {
            fail('CARD_NOT_ACTIVATABLE', `Card #${effectiveCardId} does not have an ACTIVATE effect`);
            return;
          }

          const script = ctx.getCardScript(effectiveCardId);
          if (script.canActivate && !script.canActivate(ctx, active, card)) {
            fail('CARD_CONDITION_NOT_MET', `Card #${effectiveCardId} activation condition not met`);
            return;
          }

          card.isTapped = true;
          events.push({
            type: 'CARD_ACTIVATED',
            playerId: active.id,
            cardInstanceId: card.instanceId,
            cardId: card.cardId,
          });

          ctx.enqueueEvent(
            'CARD_ACTIVATED',
            {
              playerId: active.id,
              cardInstanceId: card.instanceId,
              cardId: card.cardId,
            },
            draft.activePlayerIndex,
          );

          script.onActivate?.(ctx, card, cmd.payload);
          drainPendingTriggers(ctx);
          break;
        }

        case 'END_TURN': {
          active.privatePeek = null;
          draft.playersActedThisPhase += 1;
          if (draft.playersActedThisPhase < draft.players.length) {
            draft.activePlayerIndex = (draft.activePlayerIndex + 1) % draft.players.length;
            startActivePlayerTurn(ctx);
          } else {
            draft.phase = 'ROUND_END';
            events.push({ type: 'PHASE_CHANGED', from: 'PLAYER_TURN', to: 'ROUND_END' });
            draft.pendingRoundEnd = { step: 'ROUND_END_CARDS' };
            advanceRoundEndPipeline(ctx);
          }
          break;
        }

        default: {
          fail('INVALID_PHASE', `Command ${cmd.type} is not allowed during PLAYER_TURN`);
          return;
        }
      }

      draft.version += 1;
      return;
    }

    fail('INVALID_PHASE', `Cannot process command ${cmd.type} in phase ${draft.phase}`);
  });

  if (error !== null) {
    const err = error as { errorCode: EngineErrorCode; message: string };
    return { ok: false, errorCode: err.errorCode, message: err.message };
  }

  return {
    ok: true,
    state: nextState,
    events,
    undoSafe,
  };
}

export function replayCommands(
  initialState: GameState,
  commands: readonly PlayerCommand[],
  options?: DispatchOptions,
): { state: GameState; allEvents: DomainEvent[] } {
  let current = initialState;
  const allEvents: DomainEvent[] = [];

  for (let i = 0; i < commands.length; i++) {
    const res = dispatch(current, commands[i]!, options);
    if (!res.ok) {
      throw new Error(
        `Replay failed at command #${i} (${commands[i]!.type}): [${res.errorCode}] ${res.message}`,
      );
    }
    current = res.state;
    allEvents.push(...res.events);
  }

  return { state: current, allEvents };
}

export { getPlayerById };
