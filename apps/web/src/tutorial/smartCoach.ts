import {
  canPlayerTransmuteNow,
  createRuleContext,
  getCardActivatability,
  getCardSummonability,
  getExpectedActorId,
  getReserveCapacity,
  type GameState,
  type InterruptTask,
  type PlayerState,
} from '@seasons/engine';
import {
  ELEMENTS_ORDER,
  getBaseResourceCost,
  getCardDefinition,
  getSeasonTransmutationChart,
  type ElementType,
} from '@seasons/game-data';
import { ELEMENT_LABELS, SEASON_LABELS } from '../data/cardTexts';
import type { TutorialTargetId } from './tutorialConfig';

export interface CoachSuggestion {
  tag: string;
  text: string;
  highlightTarget?: TutorialTargetId;
}

export interface CoachAdvice {
  phaseTag: string;
  headline: string;
  detail: string;
  suggestions: CoachSuggestion[];
  tone: 'amber' | 'emerald' | 'sky' | 'violet' | 'rose';
}

function getSpendableEnergies(player: PlayerState): ElementType[] {
  const fromWaterAmulets = player.inPlay
    .filter((c) => c.cardId === 4)
    .flatMap((c) => c.storedEnergies);
  return [...player.reserve, ...fromWaterAmulets];
}

function getNeededElementsForHand(state: GameState, player: PlayerState): Set<ElementType> {
  const needed = new Set<ElementType>();
  const haveCount: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
  for (const el of getSpendableEnergies(player)) {
    haveCount[el] += 1;
  }

  for (const card of player.hand) {
    if (card.cardId <= 0) continue;
    const def = getCardDefinition(card.cardId);
    const cost = getBaseResourceCost(def, state.config.playerCount, state.config.useBgaBalanceErrata);
    if (!cost.energies) continue;
    for (const el of ELEMENTS_ORDER) {
      const req = cost.energies[el] ?? 0;
      if (req > haveCount[el]) {
        needed.add(el);
      }
    }
  }
  return needed;
}

function describeInterruptAdvice(state: GameState, task: InterruptTask, viewer: PlayerState): CoachAdvice {
  const chart = getSeasonTransmutationChart(state.board.season);
  const needed = getNeededElementsForHand(state, viewer);

  switch (task.type) {
    case 'DISCARD_EXCESS_ENERGY': {
      const cheapUnneeded = ELEMENTS_ORDER.filter((el) => chart[el] === 1 && !needed.has(el))
        .map((el) => ELEMENT_LABELS[el].zh)
        .join('、');
      return {
        phaseTag: '中断处理 · 能量溢出',
        headline: '储备区超过上限，需要弃掉多余能量',
        detail:
          cheapUnneeded.length > 0
            ? `优先丢弃当季只值 1 水晶且手牌暂不需要的元素（如：${cheapUnneeded}），留住高价或手牌刚需元素。`
            : '优先保留能帮你召唤手牌的元素，或留着下个季节卖 3 水晶的稀有元素。',
        suggestions: [],
        tone: 'rose',
      };
    }
    case 'CHOOSE_GAIN_ENERGY': {
      const rareEl = ELEMENTS_ORDER.find((el) => chart[el] === 3)!;
      const neededList = [...needed].map((el) => ELEMENT_LABELS[el].zh).join('、');
      return {
        phaseTag: '中断处理 · 自选能量',
        headline: '自由挑选要获取的元素能量',
        detail:
          neededList.length > 0
            ? `你手牌目前缺【${neededList}】，可优先补齐来召唤卡牌；若想晶化赚钱，当季最贵的是【${ELEMENT_LABELS[rareEl].zh}（3 水晶）】。`
            : `当季最值钱的是【${ELEMENT_LABELS[rareEl].zh}（晶化 3 水晶）】，也可以提前拿下一季需要或能卖高价的元素。`,
        suggestions: [],
        tone: 'emerald',
      };
    }
    case 'CHOOSE_CARDS_FROM_REVEAL':
      return {
        phaseTag: '中断处理 · 选牌入手/召唤',
        headline: '从展示的卡牌中挑选最适合你的一张',
        detail:
          '可悬停每张牌看完整效果：优先考虑你能付得起费用的、声望高的，或能与你场上牌形成配合（如减费、加晶化收益）的卡牌。',
        suggestions: [],
        tone: 'violet',
      };
    case 'CHOOSE_TEMPORAL_SHIFT':
      return {
        phaseTag: '中断处理 · 时光之靴',
        headline: '自由前进或后退 1~3 格季节轨道',
        detail:
          '向前跨季会立刻刷新晶化汇率并触发换季牌；如果你领先想早点结束比赛可向前推进，想多玩几轮攒分则可向后倒退！',
        suggestions: [],
        tone: 'sky',
      };
    case 'CONFIRM_DIE_OF_MALICE_BEFORE_DIE':
      return {
        phaseTag: '中断处理 · 恶意之骰',
        headline: '决定是否重掷本轮所选季节骰',
        detail:
          '如果当前骰面不理想，可以横置《恶意之骰》免费重掷并额外赚 2 水晶；若当前骰面已经很好（比如刚好有你急需的 ★ 或能量），直接点跳过即可。',
        suggestions: [],
        tone: 'amber',
      };
    case 'OPPONENT_SACRIFICE_CARD':
    case 'CHOOSE_SACRIFICE_CARDS':
      return {
        phaseTag: '中断处理 · 献祭卡牌',
        headline: '必须选择献祭自己场上的卡牌',
        detail:
          '优先献祭已经触发完「⚡入场」效果且声望较低的卡牌；尽量保住「∞常时」引擎牌和负分以外的高声望牌。',
        suggestions: [],
        tone: 'rose',
      };
    case 'PLAYER_BOUNCE_ITEM':
      return {
        phaseTag: '中断处理 · 魔器回手',
        headline: '选择一张场上魔器收回手牌',
        detail:
          '收回「⚡入场」强力魔器（如护符、圣杯）能再次召唤触发第二次入场效果；注意回手后需要再次付费用并占用手牌位。',
        suggestions: [],
        tone: 'sky',
      };
    case 'DISTRIBUTE_CARDS':
      return {
        phaseTag: '中断处理 · 分配卡牌',
        headline: '自己留 1 张最强的牌，其余分给对手',
        detail:
          '把最适合自己费用/构筑的牌留给自己，把费用高、难召唤或与对手体系不搭的牌发给对手（终局留在手里还会扣 5 分！）。',
        suggestions: [],
        tone: 'violet',
      };
    case 'CHOOSE_ROLL_DESTINY_DIE':
      return {
        phaseTag: '回合前抉择 · 季节骰 / 命运之骰',
        headline: '决定执行当前季节骰，还是改掷命运之骰',
        detail:
          '选择「投掷命运之骰」会放弃本轮季节骰的全部动作（含能量、★ 升等级、抽牌与晶化），改为投掷命运之骰并累积命运点（终局最高 +20 声望）。若当前季节骰很关键，点「执行当前季节骰」即可。',
        suggestions: [],
        tone: 'amber',
      };
    case 'RESOLVE_URMIAN_TRAP':
      return {
        phaseTag: '中断处理 · 乌尔姆心灵牢笼',
        headline: '陷阱触发：放弃刚召唤的卡牌，或献祭己方另 1 张场上牌',
        detail:
          '注意已支付的召唤费用不会退还；如果场上有一张已生效完的低分入场牌，献祭它来保住高价值新卡通常更划算。',
        suggestions: [],
        tone: 'rose',
      };
    case 'ARRANGE_SEPULCHRAL_THREE':
      return {
        phaseTag: '中断处理 · 墓穴护符',
        headline: '为弃牌堆顶翻出的卡牌分别指定去向',
        detail: '最想要立刻使用的牌放入手牌，下轮想抽到的放牌库顶，最不需要的沉入牌库底。',
        suggestions: [],
        tone: 'violet',
      };
    case 'CHOOSE_ANCIENTS_POTION_TWO_MODES':
      return {
        phaseTag: '中断处理 · 远古药剂',
        headline: '按先后顺序选择 2 项效果依次结算',
        detail: '顺序非常关键！例如先选「获取 4 能量」再选「储备全部晶化」，可将刚拿的 4 能量一并变现为大量水晶。',
        suggestions: [],
        tone: 'emerald',
      };
    case 'DECLARE_IGRAMUL_CARD_NAME':
      return {
        phaseTag: '中断处理 · 放逐者伊格拉穆尔',
        headline: '宣告 1 张力量牌名称，令对手展示手牌并弃置全部同名牌',
        detail: '优先猜测对手序章轮抽过或留在手中的高费关键牌；若至少弃掉 1 张，你会获得该牌召唤费用中的全部能量。',
        suggestions: [],
        tone: 'amber',
      };
    case 'RESOLVE_TWIST_OF_FATE':
      return {
        phaseTag: '序章 · 命运捉弄',
        headline: '从额外翻开的 2 张力量牌中挑选 1 张进入藏书',
        detail: '另 1 张将暗置弃置；全部结算完成后进入三年藏书分堆。',
        suggestions: [],
        tone: 'amber',
      };
    default:
      return {
        phaseTag: '中断处理 · 卡牌结算',
        headline: '请在弹窗中完成当前卡牌效果的选择',
        detail: '选完确认后，游戏会自动回到你的正常行动流程。',
        suggestions: [],
        tone: 'amber',
      };
  }
}

/**
 * 实时新手助手分析引擎：基于当前完整 GameState 与规则引擎合法性检测，输出零幻觉、贴合实战的操作建议。
 */
export function getLiveCoachAdvice(
  state: GameState,
  viewerId: string,
  botPlayerIds: ReadonlySet<string>,
): CoachAdvice {
  const viewer = state.players.find((p) => p.id === viewerId) ?? state.players[0]!;
  const expectedActorId = getExpectedActorId(state);

  if (state.phase === 'PRELUDE_DRAFT') {
    return {
      phaseTag: `序章轮抽 · 第 ${state.prelude?.draftRound ?? 1}/8 轮`,
      headline: '挑选 1 张力量卡牌，其余牌包顺时针传给下家',
      detail: '前期优先拿取低费启动牌（如附魔魔典、风/火护符、圣杯、时光沙漏），并兼顾魔器与神仆配合。',
      suggestions: [],
      tone: 'amber',
    };
  }

  if (state.phase === 'PRELUDE_SPLIT') {
    return {
      phaseTag: '序章构筑 · 三年藏书',
      headline: '将 9 张牌按 3 + 3 + 3 分配至第 1 / 2 / 3 年',
      detail: '第 1 年放低费加速与产费核心，第 2 年放中期发力或交互牌，第 3 年放高费高分与终局计分牌。',
      suggestions: [],
      tone: 'emerald',
    };
  }

  if (state.phase === 'GAME_OVER') {
    return {
      phaseTag: '终局结算',
      headline: '三年魔法锦标赛已落幕！',
      detail: '可以查看结算大屏中的各项得分明细（水晶、卡牌声望、手牌与奖励罚分），总结下一局的策略。',
      suggestions: [],
      tone: 'amber',
    };
  }

  // 1. 栈顶有中断待处理
  if (state.interruptStack.length > 0) {
    const top = state.interruptStack[state.interruptStack.length - 1]!;
    if (top.targetPlayerId === viewer.id && !botPlayerIds.has(viewer.id)) {
      return describeInterruptAdvice(state, top, viewer);
    }
    const waitingPlayer = state.players.find((p) => p.id === top.targetPlayerId);
    return {
      phaseTag: '等待响应',
      headline: `正在等待 ${waitingPlayer?.name ?? '对手'} 处理卡牌中断效果…`,
      detail: '对手完成选择后会自动继续当前回合。',
      suggestions: [],
      tone: 'sky',
    };
  }

  // 2. 等待对手或 Bot 行动
  if (expectedActorId !== viewer.id) {
    const actor = state.players.find((p) => p.id === expectedActorId);
    const isRoll = state.phase === 'ROUND_ROLL_DICE';
    const isPick = state.phase === 'ROUND_PICK_DICE';
    return {
      phaseTag: isRoll ? '对手掷骰中' : isPick ? '对手选骰中' : '对手回合中',
      headline: `等待 ${actor?.name ?? '对手'}${isRoll ? '掷出当季季节骰' : isPick ? '挑选季节骰' : '完成操作'}…`,
      detail: '趁此时机可以查看左侧对手的水晶与场上牌，或者悬停自己的手牌规划下一回合。',
      suggestions: [
        {
          tag: '观察',
          text: '留意对手场上是否有「∞常时」得分或偷水晶的牌',
          highlightTarget: 'opponents-panel',
        },
      ],
      tone: 'sky',
    };
  }

  const chart = getSeasonTransmutationChart(state.board.season);
  const seasonZh = SEASON_LABELS[state.board.season].zh;

  // 2.5 掷骰阶段
  if (state.phase === 'ROUND_ROLL_DICE') {
    const poolCount = state.board.seasonDicePool[state.board.season].length;
    return {
      phaseTag: `掷骰仪式 · 第 ${state.board.round} 轮`,
      headline: `你是本轮起始玩家！把 ${poolCount} 颗${seasonZh}季骰掷入中央掷骰池`,
      detail: `按住摇骰蓄力或直接点击中央掷骰池，掷出后你将拥有本轮最先挑选季节骰的先手权。`,
      suggestions: [
        {
          tag: '掷骰',
          text: `点击或按住中央掷骰池，将 ${poolCount} 颗${seasonZh}季骰抛入池中`,
          highlightTarget: 'dice-stage',
        },
      ],
      tone: 'amber',
    };
  }

  // 3. 选骰阶段
  if (state.phase === 'ROUND_PICK_DICE') {
    const availableDice = state.board.currentRoundDice.filter(
      (d) => !state.players.some((p) => p.selectedDieId === d.id),
    );
    const starDiceCount = availableDice.filter((d) => d.faces[d.currentFaceIndex]!.summonGauge > 0).length;
    const transmuteDiceCount = availableDice.filter((d) => d.faces[d.currentFaceIndex]!.canTransmute).length;
    const drawDiceCount = availableDice.filter((d) => d.faces[d.currentFaceIndex]!.drawCard).length;
    const needed = getNeededElementsForHand(state, viewer);
    const spendable = getSpendableEnergies(viewer);
    const hasHighValueEnergy = spendable.some((el) => chart[el] >= 2);
    const needsGauge = viewer.hand.length > 0 && viewer.inPlay.length >= viewer.summoningGauge;

    const suggestions: CoachSuggestion[] = [];

    if (needsGauge && starDiceCount > 0) {
      suggestions.push({
        tag: '首选 ★',
        text: `你的召唤等级已满 (${viewer.inPlay.length}/${viewer.summoningGauge})，场上有 ${starDiceCount} 颗带 ★ 的骰子，优先拿它才能继续出牌！`,
        highlightTarget: 'dice-stage',
      });
    } else if (viewer.summoningGauge < 3 && starDiceCount > 0) {
      suggestions.push({
        tag: '升等级',
        text: `前期尽快把召唤等级抬到 3+ 很关键，当前有 ${starDiceCount} 颗带 ★ 的骰子可选。`,
        highlightTarget: 'dice-stage',
      });
    }

    if (needed.size > 0) {
      const matchingDice = availableDice.filter((d) =>
        d.faces[d.currentFaceIndex]!.energies.some((el) => needed.has(el)),
      );
      if (matchingDice.length > 0) {
        const neededNames = [...needed].map((el) => ELEMENT_LABELS[el].zh).join(' / ');
        suggestions.push({
          tag: '凑费用',
          text: `手牌正缺【${neededNames}】能量，有 ${matchingDice.length} 颗骰子能直接补齐。`,
          highlightTarget: 'dice-stage',
        });
      }
    }

    if (hasHighValueEnergy && transmuteDiceCount > 0) {
      const rareEl = ELEMENTS_ORDER.find((el) => chart[el] === 3)!;
      suggestions.push({
        tag: '晶化套现',
        text: `你包里有当季高价能量（${seasonZh}季【${ELEMENT_LABELS[rareEl].zh}】值 3 水晶），可选带 ◯ 晶化光环的骰子变现！`,
        highlightTarget: 'transmute-rates',
      });
    }

    if (suggestions.length < 3 && drawDiceCount > 0 && viewer.hand.length <= 2) {
      suggestions.push({
        tag: '补手牌',
        text: `当前有带 🃏 抽牌的骰子，适合补充新的高分力量卡牌。`,
        highlightTarget: 'dice-stage',
      });
    }

    if (suggestions.length === 0) {
      suggestions.push({
        tag: '小贴士',
        text: '没人选的那颗骰子会决定本轮时间推进 1~3 格，顺便留意它的底部黑点数。',
        highlightTarget: 'dice-stage',
      });
    }

    return {
      phaseTag: `选骰阶段 · 第 ${state.board.year} 年${seasonZh}季`,
      headline: needsGauge
        ? '轮到你选骰！建议优先挑带 ★ 召唤等级的季节骰'
        : '轮到你挑选本轮季节骰！点击中央任意未选骰子',
      detail: '选中的骰面资源（能量/水晶）会在你回合开始自动入账，★ 升等级与 🃏 抽牌则在回合内手动点击。',
      suggestions: suggestions.slice(0, 3),
      tone: 'amber',
    };
  }

  // 4. 个人自由行动回合 (PLAYER_TURN)
  const selectedDie = state.board.currentRoundDice.find((d) => d.id === viewer.selectedDieId);
  const selectedFace = selectedDie?.faces[selectedDie.currentFaceIndex];
  const reserveCap = getReserveCapacity(createRuleContext(state), viewer);
  const spendable = getSpendableEnergies(viewer);

  const unusedStar = Boolean(
    selectedFace?.summonGauge &&
      !viewer.turnFlags.dieStarUsed &&
      !viewer.turnFlags.steadfastDieUsed &&
      !viewer.turnFlags.destinyDieUsed,
  );
  const unusedDraw = Boolean(
    selectedFace?.drawCard &&
      !viewer.turnFlags.dieDrawUsed &&
      !viewer.turnFlags.steadfastDieUsed &&
      !viewer.turnFlags.destinyDieUsed,
  );

  const summonableCards = viewer.hand.filter(
    (c) => c.cardId > 0 && getCardSummonability(state, viewer.id, c.instanceId).canSummon,
  );
  const activatableCards = viewer.inPlay.filter(
    (c) => c.cardId > 0 && getCardActivatability(state, viewer.id, c.instanceId).canActivate,
  );

  const canTransmute = canPlayerTransmuteNow(state, viewer) && spendable.length > 0;
  const bestEnergyYield = spendable.reduce((max, el) => Math.max(max, chart[el]), 0);
  const isNearEndGame = state.board.year === 3 && state.board.month >= 10;

  const suggestions: CoachSuggestion[] = [];

  if (unusedStar) {
    suggestions.push({
      tag: '必点 ★',
      text: '先点击右下角【★ 召唤等级 +1】，白赚 1 个战场卡位！',
      highlightTarget: 'die-actions',
    });
  }

  if (unusedDraw) {
    suggestions.push({
      tag: '骰面抽牌',
      text: '别忘了点击右下角【🃏 骰面抽 1 张牌】（若想 2 选 1 可用奖励行动「强化抽牌」）。',
      highlightTarget: 'die-actions',
    });
  }

  if (summonableCards.length > 0) {
    const names = summonableCards
      .slice(0, 3)
      .map((c) => `《${getCardDefinition(c.cardId).nameZh}》`)
      .join('、');
    suggestions.push({
      tag: '可召唤',
      text: `手牌 ${names} 正亮着金框，点击即可直接召唤上场！`,
      highlightTarget: 'hand-area',
    });
  }

  if (activatableCards.length > 0) {
    const names = activatableCards
      .slice(0, 2)
      .map((c) => `《${getCardDefinition(c.cardId).nameZh}》`)
      .join('、');
    suggestions.push({
      tag: '可激活',
      text: `场上 ${names} 可点击横置激活，每轮都能用一次！`,
      highlightTarget: 'battlefield',
    });
  }

  if (canTransmute) {
    if (bestEnergyYield === 3 || isNearEndGame) {
      suggestions.push({
        tag: '高价晶化',
        text: isNearEndGame
          ? '第 3 年即将结束！快点【◯ 晶化能量】把用不掉的能量全换成水晶得分！'
          : `你持有当季值 3 水晶的稀有元素，点击【◯ 晶化能量】套现超划算！`,
        highlightTarget: 'transmute-btn',
      });
    } else if (viewer.reserve.length >= reserveCap - 1) {
      suggestions.push({
        tag: '腾空储备',
        text: `储备区快满了 (${viewer.reserve.length}/${reserveCap})，可点【◯ 晶化能量】腾出空间避免下轮溢出。`,
        highlightTarget: 'transmute-btn',
      });
    } else if (suggestions.length < 2) {
      suggestions.push({
        tag: '可晶化',
        text: '本回合拥有 ◯ 晶化权限，若不需要留能量出牌，可点【◯ 晶化能量】换成水晶。',
        highlightTarget: 'transmute-btn',
      });
    }
  }

  // 如果手牌里有牌但都招不了，解释最常见原因
  if (summonableCards.length === 0 && viewer.hand.length > 0 && !unusedStar) {
    if (viewer.inPlay.length >= viewer.summoningGauge) {
      suggestions.push({
        tag: '等级已满',
        text: `场上已放满 (${viewer.inPlay.length}/${viewer.summoningGauge})，下轮优先选 ★ 骰，或用左下角奖励行动【★ 召唤等级 +1】。`,
        highlightTarget: 'bonus-actions',
      });
    } else if (suggestions.length === 0) {
      const needed = [...getNeededElementsForHand(state, viewer)]
        .map((el) => ELEMENT_LABELS[el].zh)
        .join('、');
      if (needed) {
        suggestions.push({
          tag: '攒资源',
          text: `手牌还差【${needed}】能量，可以留着能量下轮再招，或用左下角【⇄ 元素转换】急救。`,
          highlightTarget: 'player-panel',
        });
      }
    }
  }

  if (isNearEndGame && viewer.hand.length > 0 && summonableCards.length === 0) {
    suggestions.push({
      tag: '终局提醒',
      text: `已到第 3 年尾声！手里每留 1 张牌终局扣 5 分，尽量清掉手牌。`,
      highlightTarget: 'hand-area',
    });
  }

  const hasUrgentAction = unusedStar || unusedDraw || summonableCards.length > 0 || activatableCards.length > 0;

  if (!hasUrgentAction) {
    suggestions.push({
      tag: '结束回合',
      text: '本回合主要操作已就绪，确认无需晶化或奖励行动后，点右下角【结束本回合】即可。',
      highlightTarget: 'end-turn-btn',
    });
  }

  return {
    phaseTag: `你的回合 · 第 ${state.board.year} 年${seasonZh}季`,
    headline: unusedStar
      ? '先点右下角【★ 召唤等级 +1】，再看看哪些手牌亮金框！'
      : summonableCards.length > 0
        ? `你有 ${summonableCards.length} 张手牌可以召唤！点击亮金框的卡牌上场`
        : activatableCards.length > 0
          ? `场上有 ${activatableCards.length} 张卡牌可激活（点击横置生效）`
          : canTransmute && (bestEnergyYield === 3 || isNearEndGame)
            ? '现在晶化高价能量很赚！点右下角【◯ 晶化能量】看看收益'
            : '当前没有必做操作，确认完毕后可点击【结束本回合】',
    detail:
      '回合内行动不限顺序；鼠标悬停卡牌可看详情与不可召唤的原因，未触发随机事件前也可随时点顶部【撤销】。',
    suggestions: suggestions.slice(0, 3),
    tone: hasUrgentAction ? 'emerald' : 'amber',
  };
}
