import {
  ALL_ENCHANTMENT_DEFINITIONS,
  ALL_SEASON_DICE,
  ALL_SPECIAL_ABILITY_TOKENS,
  APPRENTICE_PRESET_DECKS,
  CARD_DEFINITIONS,
  EK_CARD_DEFINITIONS,
  EK_ENCHANTMENT_DEFINITIONS,
  EK_SPECIAL_ABILITY_TOKENS,
  PLAYER_COLORS,
  POD_CARD_DEFINITIONS,
  POD_ENCHANTMENT_DEFINITIONS,
  POD_SPECIAL_ABILITY_TOKENS,
  REPLICA_STOCKPILE_INITIAL,
  SEASON_DICE_POOL,
  SEASONS_ORDER,
  getCardDefinition,
  getDefaultPresetSplit,
  getDiceCountForPlayerCount,
  getEnergyStockpilePerElement,
  type ElementType,
  type EnchantmentId,
  type PlayerColor,
  type Season,
  type SeasonDie,
  type SpecialAbilityTokenId,
} from '@seasons/game-data';
import {
  createDefaultGameConfig,
  type DomainEvent,
  type GameConfig,
  type GameConfigInput,
  type GamePhase,
  type InterruptType,
} from '@seasons/protocol';
import type { PendingContinuationEntry } from './continuations';
import { nextRandomInt, sampleWithoutReplacement, shuffleInPlace } from './prng';

export interface CardInstance {
  /** 唯一实例 ID（同名 2 张通过后缀区分，如 card_01_1 / card_01_2） */
  instanceId: string;
  /** 对应 1..50 静态卡 ID */
  cardId: number;
  /** 当前持有者 ID（在抽牌堆或弃牌堆中为 null） */
  ownerId: string | null;
  /** 是否已横置激活（本轮已用） */
  isTapped: boolean;
  /** 独立容器能量（专用于 #04 水之护符、#35 贪婪坩埚，严禁计入 reserve） */
  storedEnergies: ElementType[];
  /** 扩展状态标记 */
  metadata?: Record<string, unknown>;
}

export interface PrivatePeekCardEntry {
  cardInstanceId: string;
  cardId: number;
  ownerId?: string;
}

export interface PrivatePeekRecord {
  source: string;
  title: string;
  cards: PrivatePeekCardEntry[];
}

export interface PlayerTurnFlags {
  dieOfMaliceChecked: boolean;
  mandatoryDieResolved: boolean;
  dieStarUsed: boolean;
  dieDrawUsed: boolean;
  /** 晶化权限（持续整个回合；注意 #26 生命药水不得将其置为 true） */
  canTransmuteThisTurn: boolean;
  /** 强化晶化奖励 / SAT_06 提供的额外每枚 +1 水晶加成 */
  transmuteBonusFromAction: number;
  /** EK_04 纠缠之根：本回合从手牌常规召唤次数 */
  handSummonsThisTurn: number;
  /** EK_10 命运视野：本回合是否已使用付 5 水晶弃置顶牌 */
  visionDiscardUsedThisTurn: boolean;
  /** #64 坚定之骰：本回合是否忽略所选季节骰 */
  steadfastDieUsed: boolean;
  /** 是否由非季节骰来源授予了本回合常规晶化权（如强化晶化 / SAT_06 / #32 光之树） */
  nonDieTransmuteGranted?: boolean;
  /** #59 伊奥的晶化器：本回合是否拥有非伊奥晶化器的常规晶化权 */
  hasNonIoTransmuteSource: boolean;
  /** #59 伊奥的晶化器：本回合是否借由伊奥的晶化器获得晶化权限 */
  canTransmuteViaIoTransmuter: boolean;
  /** #59 伊奥的晶化器：本回合是否借由伊奥的晶化器执行过晶化 */
  transmutedViaIoTransmuterThisTurn: boolean;
  /** #51 阿戈斯之心：本回合已触发过暂存土能量的实例 ID 列表 */
  heartOfArgosTriggeredIds: string[];
  /** 扩展 2 命运骰：本回合是否放弃季节骰改掷命运骰（不含 SAT_16 叠加掷骰） */
  destinyDieUsed: boolean;
  /** #89 先知奥图斯：本回合是否已从奥图斯公共区常规召唤过 1 张牌 */
  summonedFromOtusThisTurn: boolean;
}

export interface OtusZoneEntry {
  sourceInstanceId: string;
  ownerId: string;
  cards: CardInstance[];
}

export interface TwistOfFateQueueEntry {
  playerId: string;
  twistCardInstanceId: string;
}

export interface LastDestinyDieRoll {
  playerId: string;
  faceIndex: 0 | 1 | 2 | 3 | 4 | 5;
}

export interface PlayerState {
  id: string;
  name: string;
  color: PlayerColor;
  crystals: number;
  summoningGauge: number;
  bonusesUsed: number;
  /** 永久储备区容量扣减（来源：EK_09 干旱） */
  permanentReservePenalty: number;
  /** 个人储备区能量（默认上限 7，有 #18 附魔魔典封顶 10） */
  reserve: ElementType[];
  hand: CardInstance[];
  libraryYear2: CardInstance[];
  libraryYear3: CardInstance[];
  inPlay: CardInstance[];
  selectedDieId: string | null;
  turnFlags: PlayerTurnFlags;
  /** 扩展 1：序章前暗抽的 3 枚个人能力候选标记（揭示后清空） */
  specialAbilityCandidates: SpecialAbilityTokenId[];
  /** 扩展 1：选定的个人特殊能力标记 ID */
  specialAbilityTokenId: SpecialAbilityTokenId | null;
  /** 扩展 1：个人特殊能力标记是否已翻面使用（SAT_05 永不翻面） */
  specialAbilityTokenUsed: boolean;
  /** 仅本人可见的私密检视记录（如 #57 看牌库顶 1 张 / SAT_11 看对手手牌） */
  privatePeek: PrivatePeekRecord | null;
  /** 扩展 2：累计命运点数（POD_01 / POD_06 终局第一 +20 / 并列 +10） */
  destinyPoints: number;
  /** 扩展 2 POD_07 肥沃坟墓：本局是否已从弃牌堆常规召唤过 1 张牌 */
  usedFertileGrave: boolean;
}

export interface BoardState {
  year: 1 | 2 | 3;
  month: number; // 1..12
  season: Season;
  round: number;
  /** 第 3 年经由 #07 时光之靴 / SAT_10 越过第 12 格时的延迟终局标记 */
  pendingGameEndAfterRound: boolean;
  /** 开局按 playerCount + 1 抽定并固定整局的各季骰池 */
  seasonDicePool: Record<Season, SeasonDie[]>;
  /** 当前轮次掷出的骰子 */
  currentRoundDice: SeasonDie[];
  /** 本轮未被任何玩家选走的时间骰 ID */
  unpickedDieId: string | null;
  /** 扩展 1/2：本局生效的全局结界 ID（未启用结界时为 null） */
  activeEnchantmentId: EnchantmentId | null;
  /** EK_09 干旱：已触发过干旱的年份（确保每年最多触发 1 次） */
  droughtTriggeredYears: number[];
  /** 扩展 2 #80 艾奥里斯复制器：全局剩余复制体牌池数量（初始 10） */
  replicaStockpileRemaining: number;
  /** 扩展 2 #89 先知奥图斯：桌面中央公共可召唤区 */
  otusZone: OtusZoneEntry[];
  /** 扩展 2：最近一次命运骰投掷记录（供 UI 展示） */
  lastDestinyDieRoll: LastDestinyDieRoll | null;
  /** 扩展 2 #82 时计指环：本轮非轮末阶段累计的净前进格数（与时间骰叠加判定 >= 3） */
  roundPendingForwardSteps: number;
  /** 扩展 2 POD_05 坠入虚空：已触发过换年门槛判定的年份集合（1 / 2 / 3） */
  voidTriggeredYears: number[];
}

export interface InterruptTask {
  id: string;
  type: InterruptType;
  targetPlayerId: string;
  sourceCardInstanceId?: string;
  payload: Record<string, unknown>;
  onResolveEffectId: string;
}

export type TriggerEventType =
  | 'CARD_SUMMONED'
  | 'CARD_ACTIVATED'
  | 'ROUND_END'
  | 'SEASON_CHANGED'
  | 'GAME_END_SCORING';

export interface PendingTriggerEntry {
  eventType: TriggerEventType;
  playerId: string;
  cardInstanceIds: string[];
  eventPayload: Record<string, unknown>;
}

export type RoundEndStep =
  | 'ROUND_END_CARDS'
  | 'ROUND_END_ENCHANTMENTS'
  | 'CHECK_BOOT_DELAYED_END'
  | 'COLOF_REROLL_TIME_DIE'
  | 'ADVANCE_TIME_DIE'
  | 'CHRONO_RING_CHECK'
  | 'SEASON_CHANGE'
  | 'YEAR_OR_GAME_END'
  | 'NEXT_ROUND_PREP';

export interface PendingRoundEndContinuation {
  step: RoundEndStep;
  crossedSeasonBoundary?: boolean;
  crossedYearBoundary?: boolean;
  previousSeason?: Season;
  newSeason?: Season;
  fromMonth?: number;
  toMonth?: number;
  timeDiePips?: number;
  /** 供 POD_02 / POD_05 在第 3 年终局前先结算换年结界，再进入 finalizeGameScoring */
  yearEndEnchantmentsProcessed?: boolean;
}

export interface FinalPlayerScore {
  playerId: string;
  totalPrestige: number;
  crystals: number;
  cardPrestige: number;
  endGameBonus: number;
  specialAbilityBonus: number;
  destinyPoints: number;
  destinyBonus: number;
  handPenalty: number;
  bonusPenalty: number;
  cardsInPlayCount: number;
}

export type PreludeDraftMode =
  | 'STANDARD_9'
  | 'EK_01_SELECT_9_OF_18'
  | 'EK_02_DRAFT_12'
  | 'EK_03_NATURAL_SELECTION'
  | 'POD_10_CROSSED_PATHS';

export type NaturalSelectionStage = 'INITIAL_DISCARD_1' | 'DRAFT_10' | 'FINAL_DISCARD_1';

export interface PreludeState {
  /** 序章轮抽模式（标准 9 选 9、EK_01/02/03 或 POD_10 交叉之路） */
  mode: PreludeDraftMode;
  /** 每年藏书分堆张数（常规 3 张，EK_02 为 4 张） */
  splitSize: 3 | 4;
  /** 仅 EK_03 自然选择使用：当前子阶段 */
  naturalSelectionStage?: NaturalSelectionStage;
  /** 当前轮抽轮次（标准 1..9，EK_02 1..12，EK_03 0..10） */
  draftRound: number;
  /** 每位玩家当前持有的待选轮抽包（playerId -> CardInstance[]） */
  draftPacks: Record<string, CardInstance[]>;
  /** 每位玩家已通过轮抽获得的卡牌（playerId -> CardInstance[]） */
  draftedCards: Record<string, CardInstance[]>;
  /** 本轮已秘密锁定选择的单张卡牌实例 ID（全员锁定后统一结算） */
  pendingDraftPicks: Record<string, string | null>;
  /** 仅 EK_01 元素构筑使用：玩家同步锁定的 9 张卡牌实例 ID */
  pendingMultiSelectPicks?: Record<string, string[] | null>;
  /** 扩展 2 #73 命运捉弄：待按顺时针结算的命运捉弄队列 */
  twistOfFateQueue?: TwistOfFateQueueEntry[];
  /** 已完成藏书分堆的玩家标记 */
  splitSubmitted: Record<string, boolean>;
  /** 扩展 1/2：PRELUDE_TOKEN_PICK 阶段每位玩家秘密锁定的能力标记 */
  pendingTokenPicks?: Record<string, SpecialAbilityTokenId | null>;
}

export interface GameState {
  version: number;
  config: GameConfig;
  initialSeed: number;
  rngState: number;
  nextIdSeq: number;
  phase: GamePhase;
  /** 序章轮抽与藏书分堆状态（学徒模式或序章结束后为 null） */
  prelude: PreludeState | null;
  board: BoardState;
  energyStockpile: Record<ElementType, number>;
  drawPile: CardInstance[];
  discardPile: CardInstance[];
  players: PlayerState[];
  firstPlayerIndex: number;
  activePlayerIndex: number;
  playersActedThisPhase: number;
  interruptStack: InterruptTask[];
  /** 尚未结算完的常时牌顺时针触发队列（在中断栈清空后自动续跑） */
  pendingTriggers: PendingTriggerEntry[];
  /** 尚未结算完的可序列化引擎续体队列（在中断栈清空后优先自动续跑） */
  pendingContinuations: PendingContinuationEntry[];
  /** 轮次结束多步骤续跑状态（当轮末牌或跨季牌压入中断时暂停并记录进度） */
  pendingRoundEnd: PendingRoundEndContinuation | null;
  /** 终局结算类卡牌（#19/#45/#46/#62）记录的加分，与 crystals 分离避免重复计分 */
  endGameBonuses: Record<string, number>;
  finalScores?: FinalPlayerScore[];
  winnerIds?: string[];
}

export interface PlayerSetupSpec {
  id: string;
  name: string;
  color?: PlayerColor;
  /** 学徒模式下可选指定官方预设索引 0..3 */
  presetDeckIndex?: number;
}

export interface CreateGameOptions {
  config: GameConfigInput;
  players: PlayerSetupSpec[];
  /** 可选指定初始起始玩家索引（用于确定性测试；未指定时按 PRNG 随机决定） */
  initialFirstPlayerIndex?: number;
}

export function isEnchantedKingdomEnabled(config: GameConfig): boolean {
  return config.difficulty !== 'APPRENTICE' && config.expansions.includes('ENCHANTED_KINGDOM');
}

export function isPathOfDestinyEnabled(config: GameConfig): boolean {
  return config.difficulty !== 'APPRENTICE' && config.expansions.includes('PATH_OF_DESTINY');
}

export function hasAnyExpansionEnabled(config: GameConfig): boolean {
  return isEnchantedKingdomEnabled(config) || isPathOfDestinyEnabled(config);
}

export function isDieOfDestinyEnabled(enchantmentId: EnchantmentId | null): boolean {
  return (
    enchantmentId === 'POD_01_DIVINE_DESTINY' || enchantmentId === 'POD_06_FORCE_OF_DESTINY'
  );
}

export function getEnergyStockpileLimit(config: GameConfig): number {
  return getEnergyStockpilePerElement(isEnchantedKingdomEnabled(config) ? config.expansions : []);
}

/**
 * 返回卡牌的功能生效 ID（#68 篡位者渡鸦拟态对手魔器时，功能/费用/容器/激活代理至被拟态魔器，
 * 而物理类别 FAMILIAR 与声望分 2 永远读取 card.cardId）。
 */
export function getEffectiveCardId(card: CardInstance): number {
  const mimicked = card.metadata?.mimickedCardId;
  return typeof mimicked === 'number' ? mimicked : card.cardId;
}

/**
 * 扩展 2 #87 阿戈斯缠绕草：检查目标场上牌是否正被未沉默的阿戈斯缠绕草锁死（Deadbolt）。
 * 被锁死的神仆（含拟态魔器的 #68 篡位者渡鸦）所有常时与激活效果失效，但保留声望分与神仆类别。
 */
export function isCardSilenced(
  state: GameState,
  card: CardInstance,
  visited?: Set<string>,
): boolean {
  const seen = visited ?? new Set<string>();
  if (seen.has(card.instanceId)) return false;
  seen.add(card.instanceId);

  for (const player of state.players) {
    for (const c of player.inPlay) {
      if (
        c.cardId === 87 &&
        c.metadata?.deadboltedTargetInstanceId === card.instanceId &&
        !isCardSilenced(state, c, seen)
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 扩展 2 #78 冬神权杖：冬季时，若玩家场上有未沉默的 #78 冬神权杖（含渡鸦拟态），
 * 个人储备区（不含独立容器）所有能量同时视作土能量。
 */
export function hasActiveStaffOfWinterInWinter(state: GameState, player: PlayerState): boolean {
  if (state.board.season !== 'winter') return false;
  return player.inPlay.some(
    (c) => getEffectiveCardId(c) === 78 && !isCardSilenced(state, c),
  );
}

/**
 * 扩展 2 #88 伊奥的爪牙：检查玩家场上是否存在未沉默的阻断水晶获得卡牌。
 */
export function hasActiveCrystalGainBlock(state: GameState, playerId: string): boolean {
  const player = getPlayerById(state, playerId);
  return player.inPlay.some(
    (c) =>
      getCardDefinition(getEffectiveCardId(c)).flags?.blocksCrystalGain === true &&
      !isCardSilenced(state, c),
  );
}

/**
 * 是否为允许直接支付/晶化/转换的独立能量容器卡牌（#04 水之护符，或拟态 #04 的渡鸦且未被锁死）。
 */
export function isSpendableEnergyContainerCard(card: CardInstance, state?: GameState): boolean {
  if (getEffectiveCardId(card) !== 4) return false;
  if (state && isCardSilenced(state, card)) return false;
  return true;
}

export function createFreshTurnFlags(): PlayerTurnFlags {
  return {
    dieOfMaliceChecked: false,
    mandatoryDieResolved: false,
    dieStarUsed: false,
    dieDrawUsed: false,
    canTransmuteThisTurn: false,
    transmuteBonusFromAction: 0,
    handSummonsThisTurn: 0,
    visionDiscardUsedThisTurn: false,
    steadfastDieUsed: false,
    nonDieTransmuteGranted: false,
    hasNonIoTransmuteSource: false,
    canTransmuteViaIoTransmuter: false,
    transmutedViaIoTransmuterThisTurn: false,
    heartOfArgosTriggeredIds: [],
    destinyDieUsed: false,
    summonedFromOtusThisTurn: false,
  };
}

export function allocateDeterministicId(state: GameState, prefix: string): string {
  state.nextIdSeq += 1;
  return `${prefix}_${state.nextIdSeq}`;
}

export function getPlayerById(state: GameState, playerId: string): PlayerState {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    throw new Error(`Player not found: ${playerId}`);
  }
  return player;
}

export function getActivePlayer(state: GameState): PlayerState {
  return state.players[state.activePlayerIndex]!;
}

export function getClockwisePlayerOrder(state: GameState, startIndex: number): PlayerState[] {
  const n = state.players.length;
  const order: PlayerState[] = [];
  for (let offset = 0; offset < n; offset++) {
    order.push(state.players[(startIndex + offset) % n]!);
  }
  return order;
}

/**
 * 按配置初始化一局完整游戏状态（确定性，可回放）。
 * 学徒模式自动分发预设牌组、掷出第 1 轮冬季骰子并直接进入 ROUND_PICK_DICE。
 */
export function createInitialGameState(
  options: CreateGameOptions,
): { state: GameState; events: DomainEvent[] } {
  const config = createDefaultGameConfig(options.config);

  if (options.players.length !== config.playerCount) {
    throw new RangeError(
      `Expected ${config.playerCount} players per config, got ${options.players.length}`,
    );
  }

  const initialSeed = config.seed ?? 1;
  const rngHolder = { rngState: initialSeed };

  // 1. 构建每季 playerCount + 1 颗可用骰池
  const diceCountPerSeason = getDiceCountForPlayerCount(config.playerCount);
  const seasonDicePool = {} as Record<Season, SeasonDie[]>;
  for (const season of SEASONS_ORDER) {
    const pickedTemplates = sampleWithoutReplacement(
      rngHolder,
      SEASON_DICE_POOL[season],
      diceCountPerSeason,
    );
    seasonDicePool[season] = pickedTemplates.map((tpl) => ({
      ...tpl,
      currentFaceIndex: 0,
    }));
  }

  // 验证静态骰池引用有效
  void ALL_SEASON_DICE;

  const ekEnabled = isEnchantedKingdomEnabled(config);
  const podEnabled = isPathOfDestinyEnabled(config);
  const anyExpansionEnabled = ekEnabled || podEnabled;

  // 2. 生成所选卡池的全部实体卡牌实例
  const baseAllowedCards = CARD_DEFINITIONS.filter((def) =>
    config.difficulty === 'ARCHMAGE' ? true : def.tier === 'BASIC',
  );
  const allowedCards = [
    ...baseAllowedCards,
    ...(ekEnabled ? EK_CARD_DEFINITIONS : []),
    ...(podEnabled ? POD_CARD_DEFINITIONS : []),
  ];

  const allInstances: CardInstance[] = [];
  for (const def of allowedCards) {
    for (let copy = 1; copy <= def.copies; copy++) {
      allInstances.push({
        instanceId: `card_${String(def.id).padStart(2, '0')}_${copy}`,
        cardId: def.id,
        ownerId: null,
        isTapped: false,
        storedEnergies: [],
      });
    }
  }

  // 2.5 扩展 1 / 2：抽取本局全局结界牌与每位玩家 3 枚暗抽个人特殊能力标记
  let activeEnchantmentId: EnchantmentId | null = null;
  if (anyExpansionEnabled && config.enchantmentMode !== 'NONE') {
    if (config.enchantmentMode === 'SPECIFIED' && config.specifiedEnchantmentId) {
      activeEnchantmentId = config.specifiedEnchantmentId;
    } else {
      const enchantmentPool =
        ekEnabled && podEnabled
          ? ALL_ENCHANTMENT_DEFINITIONS
          : podEnabled
            ? POD_ENCHANTMENT_DEFINITIONS
            : EK_ENCHANTMENT_DEFINITIONS;
      const idx = nextRandomInt(rngHolder, enchantmentPool.length);
      activeEnchantmentId = enchantmentPool[idx]!.id;
    }
  }

  const dealtTokenPools: SpecialAbilityTokenId[][] = options.players.map(() => []);
  if (anyExpansionEnabled && config.enableSpecialAbilityTokens) {
    const destinyActive = isDieOfDestinyEnabled(activeEnchantmentId);
    // 仅开启一扩时严格沿用 EK 12 枚列表保持确定性种子零回归；
    // 开启二扩时纳入全部合法标记（按命运骰前置过滤 SAT_16，确保 2/3/4 人均有 3 选 1）
    const tokenDefs = podEnabled
      ? (ekEnabled
          ? ALL_SPECIAL_ABILITY_TOKENS
          : [...POD_SPECIAL_ABILITY_TOKENS, ...EK_SPECIAL_ABILITY_TOKENS]
        ).filter((t) => !t.requiresDieOfDestiny || destinyActive)
      : EK_SPECIAL_ABILITY_TOKENS;
    const allTokens = tokenDefs.map((t) => t.id);
    const sampled = sampleWithoutReplacement(rngHolder, allTokens, options.players.length * 3);
    for (let i = 0; i < options.players.length; i++) {
      dealtTokenPools[i] = sampled.slice(i * 3, i * 3 + 3);
    }
  }

  // 3. 初始化玩家面板
  const players: PlayerState[] = options.players.map((spec, idx) => ({
    id: spec.id,
    name: spec.name,
    color: spec.color ?? PLAYER_COLORS[idx]!,
    crystals: 0,
    summoningGauge: 0,
    bonusesUsed: 0,
    permanentReservePenalty: 0,
    reserve: [],
    hand: [],
    libraryYear2: [],
    libraryYear3: [],
    inPlay: [],
    selectedDieId: null,
    turnFlags: createFreshTurnFlags(),
    specialAbilityCandidates: dealtTokenPools[idx] ?? [],
    specialAbilityTokenId: null,
    specialAbilityTokenUsed: false,
    privatePeek: null,
    destinyPoints: 0,
    usedFertileGrave: false,
  }));

  const takeCardInstanceByCardId = (cardId: number, ownerId: string): CardInstance => {
    const idx = allInstances.findIndex((c) => c.cardId === cardId);
    if (idx === -1) {
      throw new Error(`No remaining copy of cardId ${cardId} available for preset deck`);
    }
    const [inst] = allInstances.splice(idx, 1);
    inst!.ownerId = ownerId;
    return inst!;
  };

  // 4. 分发学徒预设牌组（跳过序章）
  if (config.difficulty === 'APPRENTICE') {
    const defaultIndices = [0, 1, 2, 3];
    for (let i = 0; i < players.length; i++) {
      const player = players[i]!;
      const presetIdx = options.players[i]!.presetDeckIndex ?? defaultIndices[i]!;
      if (presetIdx < 0 || presetIdx >= APPRENTICE_PRESET_DECKS.length) {
        throw new RangeError(`Invalid presetDeckIndex: ${presetIdx}`);
      }
      const split = getDefaultPresetSplit(presetIdx);
      player.hand = split.year1.map((cid) => takeCardInstanceByCardId(cid, player.id));
      player.libraryYear2 = split.year2.map((cid) => takeCardInstanceByCardId(cid, player.id));
      player.libraryYear3 = split.year3.map((cid) => takeCardInstanceByCardId(cid, player.id));
    }
  }

  // 5. 洗混剩余抽牌堆
  shuffleInPlace(rngHolder, allInstances);

  // 5.5 魔法师 / 大法师模式初始化序章（兼容标准 9 选 9 与 EK_01/EK_02/EK_03 三大序章结界）
  let prelude: PreludeState | null = null;
  if (config.difficulty !== 'APPRENTICE') {
    const mode: PreludeDraftMode =
      activeEnchantmentId === 'EK_01_ELEMENTAL_CONSTRUCTION'
        ? 'EK_01_SELECT_9_OF_18'
        : activeEnchantmentId === 'EK_02_EXTENDED_EXPERIENCE'
          ? 'EK_02_DRAFT_12'
          : activeEnchantmentId === 'EK_03_NATURAL_SELECTION'
            ? 'EK_03_NATURAL_SELECTION'
            : activeEnchantmentId === 'POD_10_CROSSED_PATHS'
              ? 'POD_10_CROSSED_PATHS'
              : 'STANDARD_9';

    const dealCount =
      mode === 'EK_01_SELECT_9_OF_18'
        ? 18
        : mode === 'EK_02_DRAFT_12'
          ? 12
          : mode === 'EK_03_NATURAL_SELECTION'
            ? 11
            : 9;
    const splitSize: 3 | 4 = mode === 'EK_02_DRAFT_12' ? 4 : 3;

    const draftPacks: Record<string, CardInstance[]> = {};
    const draftedCards: Record<string, CardInstance[]> = {};
    const pendingDraftPicks: Record<string, string | null> = {};
    const pendingMultiSelectPicks: Record<string, string[] | null> = {};
    const splitSubmitted: Record<string, boolean> = {};

    for (const player of players) {
      const pack: CardInstance[] = [];
      for (let k = 0; k < dealCount; k++) {
        const card = allInstances.pop();
        if (!card) {
          throw new Error(`Not enough cards in deck to deal ${dealCount}-card prelude packs`);
        }
        pack.push(card);
      }
      draftPacks[player.id] = pack;
      draftedCards[player.id] = [];
      pendingDraftPicks[player.id] = null;
      pendingMultiSelectPicks[player.id] = null;
      splitSubmitted[player.id] = false;
    }

    prelude = {
      mode,
      splitSize,
      ...(mode === 'EK_03_NATURAL_SELECTION'
        ? { naturalSelectionStage: 'INITIAL_DISCARD_1' as const }
        : {}),
      draftRound: mode === 'EK_03_NATURAL_SELECTION' ? 0 : 1,
      draftPacks,
      draftedCards,
      pendingDraftPicks,
      ...(mode === 'EK_01_SELECT_9_OF_18' ? { pendingMultiSelectPicks } : {}),
      splitSubmitted,
    };
  }

  // 6. 决定初始起始玩家（扩展 1 同样在序章前决定初始起始玩家）
  const firstPlayerIndex =
    options.initialFirstPlayerIndex !== undefined
      ? options.initialFirstPlayerIndex
      : nextRandomInt(rngHolder, players.length);

  if (firstPlayerIndex < 0 || firstPlayerIndex >= players.length) {
    throw new RangeError(`Invalid initialFirstPlayerIndex: ${firstPlayerIndex}`);
  }

  const endGameBonuses: Record<string, number> = {};
  for (const p of players) {
    endGameBonuses[p.id] = 0;
  }

  const stockpileLimit = getEnergyStockpileLimit(config);

  const state: GameState = {
    version: 0,
    config,
    initialSeed,
    rngState: rngHolder.rngState,
    nextIdSeq: 0,
    phase: 'SETUP',
    prelude,
    board: {
      year: 1,
      month: 1,
      season: 'winter',
      round: 1,
      pendingGameEndAfterRound: false,
      seasonDicePool,
      currentRoundDice: [],
      unpickedDieId: null,
      activeEnchantmentId,
      droughtTriggeredYears: [],
      replicaStockpileRemaining: REPLICA_STOCKPILE_INITIAL,
      otusZone: [],
      lastDestinyDieRoll: null,
      roundPendingForwardSteps: 0,
      voidTriggeredYears: [],
    },
    energyStockpile: {
      water: stockpileLimit,
      earth: stockpileLimit,
      fire: stockpileLimit,
      air: stockpileLimit,
    },
    drawPile: allInstances,
    discardPile: [],
    players,
    firstPlayerIndex,
    activePlayerIndex: firstPlayerIndex,
    playersActedThisPhase: 0,
    interruptStack: [],
    pendingTriggers: [],
    pendingContinuations: [],
    pendingRoundEnd: null,
    endGameBonuses,
  };

  const events: DomainEvent[] = [
    {
      type: 'GAME_STARTED',
      playerIds: players.map((p) => p.id),
      seed: initialSeed,
    },
  ];
  if (activeEnchantmentId) {
    events.push({
      type: 'ENCHANTMENT_REVEALED',
      enchantmentId: activeEnchantmentId,
    });
  }

  // 学徒模式进入第 1 轮：按配置决定先停在待掷骰仪式阶段，还是自动掷出并直接选骰
  if (config.difficulty === 'APPRENTICE') {
    if (config.manualDiceRoll) {
      enterRoundRollDicePhase(state, events);
    } else {
      rollSeasonDiceForCurrentRound(state, events);
    }
  } else {
    // 魔法师 / 大法师进入序章 9 选 9 轮抽阶段
    events.push({ type: 'PHASE_CHANGED', from: 'SETUP', to: 'PRELUDE_DRAFT' });
    state.phase = 'PRELUDE_DRAFT';
  }

  return { state, events };
}

/**
 * 进入本轮待掷骰阶段（ROUND_ROLL_DICE），等待本轮起始玩家执行 ROLL_SEASON_DICE。
 */
export function enterRoundRollDicePhase(state: GameState, events: DomainEvent[]): void {
  const prevPhase = state.phase;
  state.board.currentRoundDice = [];
  state.board.unpickedDieId = null;
  state.activePlayerIndex = state.firstPlayerIndex;
  state.playersActedThisPhase = 0;

  if (prevPhase !== 'ROUND_ROLL_DICE') {
    state.phase = 'ROUND_ROLL_DICE';
    events.push({ type: 'PHASE_CHANGED', from: prevPhase, to: 'ROUND_ROLL_DICE' });
  }
}

/**
 * 掷出当前季节的全部可用骰子并进入 ROUND_PICK_DICE。
 */
export function rollSeasonDiceForCurrentRound(state: GameState, events: DomainEvent[]): void {
  const prevPhase = state.phase;
  if (prevPhase !== 'ROUND_ROLL_DICE') {
    state.phase = 'ROUND_ROLL_DICE';
    events.push({ type: 'PHASE_CHANGED', from: prevPhase, to: 'ROUND_ROLL_DICE' });
  }

  const pool = state.board.seasonDicePool[state.board.season];
  const rolled: SeasonDie[] = pool.map((die) => ({
    ...die,
    currentFaceIndex: nextRandomInt(state, 6),
  }));

  state.board.currentRoundDice = rolled;
  state.board.unpickedDieId = null;

  events.push({
    type: 'DICE_ROLLED',
    season: state.board.season,
    results: rolled.map((d) => ({ dieId: d.id, faceIndex: d.currentFaceIndex })),
  });

  state.phase = 'ROUND_PICK_DICE';
  state.activePlayerIndex = state.firstPlayerIndex;
  state.playersActedThisPhase = 0;

  events.push({ type: 'PHASE_CHANGED', from: 'ROUND_ROLL_DICE', to: 'ROUND_PICK_DICE' });
}
