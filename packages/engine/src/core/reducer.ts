import {
  MONTHS_PER_YEAR,
  TOTAL_YEARS,
  getCardDefinition,
  getEffectiveCardTimings,
  getSeasonFromMonth,
} from '@seasons/game-data';
import {
  PlayerCommandSchema,
  type DomainEvent,
  type PlayerCommand,
} from '@seasons/protocol';
import { produce } from 'immer';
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
import {
  changeSummoningGauge,
  drawCardFromDeck,
  executeBonusAction,
  executeRegularTransmutation,
} from './resources';
import { finalizeGameScoring } from './scoring';
import {
  allocateDeterministicId,
  createFreshTurnFlags,
  enterRoundRollDicePhase,
  getActivePlayer,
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

  // 将 (year, month) 转为 0-based 总月数 [0..35] 方便计算边界
  const fromAbsolute = (fromYear - 1) * MONTHS_PER_YEAR + (fromMonth - 1);
  const rawToAbsolute = fromAbsolute + steps;

  // 第 1 年第 1 格不可退回第 0 年
  const clampedMin = Math.max(0, rawToAbsolute);
  const crossedForwardYearBoundary =
    steps > 0 && Math.floor(clampedMin / MONTHS_PER_YEAR) > Math.floor(fromAbsolute / MONTHS_PER_YEAR);

  // 计算新的 month (1..12) 与 year（注意第 3 年越过第 12 格时，month 落到 1..3 且 year 维持 3 直到终局判定）
  const toMonth = (clampedMin % MONTHS_PER_YEAR) + 1;
  const rawYear = Math.floor(clampedMin / MONTHS_PER_YEAR) + 1;
  const toYear = Math.min(TOTAL_YEARS, Math.max(1, rawYear)) as 1 | 2 | 3;
  const newSeason = getSeasonFromMonth(toMonth);

  ctx.state.board.month = toMonth;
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
 * 1. 若场上已有未横置的 #15 恶意之骰，先压入前置重掷询问中断；
 * 2. 否则直接强制结算骰面能量与水晶（并检查储备区溢出）。
 */
function startActivePlayerTurn(ctx: ActionContext): void {
  const player = getActivePlayer(ctx.state);
  player.turnFlags = createFreshTurnFlags();

  const untappedMalice = player.inPlay.filter((c) => c.cardId === 15 && !c.isTapped);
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
        const move = moveSeasonTrack(ctx, pips, `TIME_DIE_${unpickedDie?.id ?? 'UNKNOWN'}`);

        cont.crossedSeasonBoundary = move.crossedSeasonBoundary;
        cont.crossedYearBoundary = move.crossedForwardYearBoundary;
        cont.previousSeason = move.previousSeason;
        cont.newSeason = move.newSeason;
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

    // 1.5 序章轮抽阶段（PRELUDE_DRAFT）：支持并发提交、取消锁定、全员锁定后顺时针传包及第 9 张自动收入
    if (draft.phase === 'PRELUDE_DRAFT') {
      const prelude = draft.prelude;
      if (!prelude) {
        fail('INVALID_PHASE', 'Prelude state is missing during PRELUDE_DRAFT');
        return;
      }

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

      const pack = prelude.draftPacks[cmd.playerId] ?? [];
      const hasCard = pack.some((c) => c.instanceId === cmd.cardInstanceId);
      if (!hasCard) {
        fail('CARD_NOT_FOUND', `Card ${cmd.cardInstanceId} is not in ${cmd.playerId}'s draft pack`);
        return;
      }

      prelude.pendingDraftPicks[cmd.playerId] = cmd.cardInstanceId;

      // 屏障检查：若所有玩家均已锁定本轮选择，统一收入已选牌并顺时针传包
      const allLocked = draft.players.every((p) => prelude.pendingDraftPicks[p.id] !== null);
      if (allLocked) {
        ctx.markUndoUnsafe();
        const completedRound = prelude.draftRound;

        // 1) 每位玩家将锁定的 1 张牌移入已选区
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

        // 2) 顺时针传包：玩家 i 的剩余轮抽包传给左手边下一位玩家 (i + 1) % n
        const n = draft.players.length;
        const rotatedPacks: Record<string, typeof draft.drawPile> = {};
        for (let i = 0; i < n; i++) {
          const fromPlayer = draft.players[i]!;
          const toPlayer = draft.players[(i + 1) % n]!;
          rotatedPacks[toPlayer.id] = prelude.draftPacks[fromPlayer.id]!;
        }
        prelude.draftPacks = rotatedPacks;

        // 3) 若传包后每人轮抽包仅剩最后 1 张（第 8 轮选完 -> 第 9 张），官方规则自动归入己方已选区并进入 PRELUDE_SPLIT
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
          prelude.draftRound = 9;
          events.push({ type: 'DRAFT_ROUND_COMPLETED', draftRound: 9 });
          draft.phase = 'PRELUDE_SPLIT';
          events.push({ type: 'PHASE_CHANGED', from: 'PRELUDE_DRAFT', to: 'PRELUDE_SPLIT' });
        } else {
          prelude.draftRound += 1;
        }
      }

      draft.version += 1;
      return;
    }

    // 1.6 序章三年藏书分堆阶段（PRELUDE_SPLIT）：每位玩家将 9 张已选牌拆为 3+3+3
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

      const drafted = prelude.draftedCards[cmd.playerId] ?? [];
      const allIds = [...cmd.year1, ...cmd.year2, ...cmd.year3];
      const uniqueIds = new Set(allIds);
      if (uniqueIds.size !== 9 || drafted.length !== 9) {
        fail('INVALID_PAYMENT', 'SPLIT_LIBRARIES must partition all 9 drafted cards into 3+3+3');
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

        case 'SUMMON_CARD': {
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

          const def = getCardDefinition(card.cardId);
          const effectiveTimings = getEffectiveCardTimings(def, draft.config.useBgaBalanceErrata);
          if (!effectiveTimings.includes('ACTIVATE')) {
            fail('CARD_NOT_ACTIVATABLE', `Card #${card.cardId} does not have an ACTIVATE effect`);
            return;
          }

          const script = ctx.getCardScript(card.cardId);
          if (script.canActivate && !script.canActivate(ctx, active, card)) {
            fail('CARD_CONDITION_NOT_MET', `Card #${card.cardId} activation condition not met`);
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
