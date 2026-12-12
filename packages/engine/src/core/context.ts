import type { ElementType, Season } from '@seasons/game-data';
import type { DomainEvent, GameConfig, InterruptType } from '@seasons/protocol';
import type { CardInstance, GameState, InterruptTask, PlayerState } from './state';

export type EngineErrorCode =
  | 'INVALID_COMMAND_SCHEMA'
  | 'INVALID_PHASE'
  | 'NOT_YOUR_TURN'
  | 'INTERRUPT_PENDING'
  | 'INVALID_INTERRUPT'
  | 'INVALID_INTERRUPT_CHOICE'
  | 'DIE_NOT_AVAILABLE'
  | 'DIE_ACTION_ALREADY_USED'
  | 'DIE_ACTION_NOT_AVAILABLE'
  | 'CANNOT_TRANSMUTE'
  | 'INSUFFICIENT_RESOURCES'
  | 'SUMMONING_GAUGE_FULL'
  | 'CARD_NOT_FOUND'
  | 'CARD_ALREADY_TAPPED'
  | 'CARD_NOT_ACTIVATABLE'
  | 'CARD_CONDITION_NOT_MET'
  | 'BONUS_LIMIT_REACHED'
  | 'ENERGY_POOL_EXHAUSTED'
  | 'INVALID_PAYMENT';

export type DispatchResult =
  | {
      ok: true;
      state: GameState;
      events: DomainEvent[];
      /** 若本指令未触发随机或隐藏信息揭露（如抽牌/重掷/对手中断），则为 true，可用于安全 Undo */
      undoSafe: boolean;
    }
  | {
      ok: false;
      errorCode: EngineErrorCode;
      message: string;
    };

export type TransmuteSource = 'REGULAR' | 'BALANCE_OF_ISHTAR' | 'POTION_OF_LIFE';

export type SummonSource = 'HAND' | 'FREE_EFFECT';

export interface OpponentTaxItem {
  ownerId: string;
  cardInstanceId: string;
  crystals: number;
}

export interface ComputedCost {
  /** 基础能量需求（已应用减费，保证原始能量费>=1时最低钳制为1） */
  energies: Partial<Record<ElementType, number>>;
  /** EK_05 自然之灵附加的任意元素能量需求（通常为 0 或 1） */
  anyEnergyCost: number;
  /** 总减免次数（来自 #20 财富之手等，需由玩家或自动策略抵扣指定元素或任意能量） */
  energyReductionCount: number;
  /** 原始能量总数（含 fixed energies + anyEnergyCost） */
  originalEnergyTotal: number;
  /** 自身需支付的水晶费用（不含对手税费） */
  crystals: number;
  /** 对手前置税费列表（如 #33 奥术水蛭，入场前优先向对手支付） */
  opponentTaxes: OpponentTaxItem[];
  /** 是否为 #31 元素护符的动态自选费用 */
  isDynamicElementChoice: boolean;
}

export interface CardSummonedEventPayload {
  playerId: string;
  cardInstanceId: string;
  cardId: number;
  source: SummonSource;
}

export interface CardActivatedEventPayload {
  playerId: string;
  cardInstanceId: string;
  cardId: number;
}

export interface SeasonChangedEventPayload {
  fromSeason: Season;
  toSeason: Season;
}

export interface RuleContext {
  readonly state: GameState;
  readonly config: GameConfig;
  getCardScript(cardId: number): CardScript;
}

export interface ActionContext extends RuleContext {
  readonly state: GameState; // Immer draft
  readonly events: DomainEvent[];
  markUndoUnsafe(): void;
  pushInterrupt(task: Omit<InterruptTask, 'id'> & { id?: string }): InterruptTask;
  enqueueEvent(
    eventType: 'CARD_SUMMONED' | 'CARD_ACTIVATED' | 'ROUND_END' | 'SEASON_CHANGED' | 'GAME_END_SCORING',
    payload: Record<string, unknown>,
    startPlayerIndex?: number,
  ): void;
  addEndGameBonus(playerId: string, amount: number, source: string): void;
}

export interface CardScript {
  canSummon?: (ctx: RuleContext, player: PlayerState, card: CardInstance) => boolean;
  canActivate?: (ctx: RuleContext, player: PlayerState, card: CardInstance) => boolean;
  modifySummonCost?: (
    ctx: RuleContext,
    self: CardInstance,
    summoner: PlayerState,
    targetCard: CardInstance,
    cost: ComputedCost,
  ) => ComputedCost;
  /** 对手召唤卡牌时注入的前置税费（如 #33 奥术水蛭） */
  getOpponentSummonTax?: (
    ctx: RuleContext,
    self: CardInstance,
    summoner: PlayerState,
    targetCard: CardInstance,
    source: SummonSource,
  ) => number;
  /** 除 #18 附魔魔典封顶 10 之外的扩展储备区容量偏移量 */
  modifyReserveCapacityOffset?: (ctx: RuleContext, self: CardInstance) => number;
  /** 晶化收益每枚能量额外水晶加成（如 #08 伊奥的钱袋） */
  modifyTransmuteYield?: (
    ctx: RuleContext,
    self: CardInstance,
    reason: TransmuteSource,
  ) => number;

  onSummon?: (ctx: ActionContext, self: CardInstance, summonPayload?: Record<string, unknown>) => void;
  onActivate?: (ctx: ActionContext, self: CardInstance, payload?: Record<string, unknown>) => void;
  onLeavePlay?: (
    ctx: ActionContext,
    self: CardInstance,
    reason: 'SACRIFICE' | 'BOUNCE',
  ) => void;

  /**
   * 可选的事件监听前置匹配谓词（用于过滤事件归属、召唤来源等静态条件，避免无关常时牌进入 pendingTriggers 误弹排序）。
   * 未提供时，只要注册了对应 onEvent 处理器即视为匹配。
   */
  shouldTriggerEvent?: {
    CARD_SUMMONED?: (
      ctx: RuleContext,
      self: CardInstance,
      ev: CardSummonedEventPayload,
    ) => boolean;
    CARD_ACTIVATED?: (
      ctx: RuleContext,
      self: CardInstance,
      ev: CardActivatedEventPayload,
    ) => boolean;
    ROUND_END?: (ctx: RuleContext, self: CardInstance) => boolean;
    SEASON_CHANGED?: (
      ctx: RuleContext,
      self: CardInstance,
      ev: SeasonChangedEventPayload,
    ) => boolean;
    GAME_END_SCORING?: (ctx: RuleContext, self: CardInstance) => boolean;
  };

  onEvent?: {
    CARD_SUMMONED?: (
      ctx: ActionContext,
      self: CardInstance,
      ev: CardSummonedEventPayload,
    ) => void;
    CARD_ACTIVATED?: (
      ctx: ActionContext,
      self: CardInstance,
      ev: CardActivatedEventPayload,
    ) => void;
    ROUND_END?: (ctx: ActionContext, self: CardInstance) => void;
    SEASON_CHANGED?: (
      ctx: ActionContext,
      self: CardInstance,
      ev: SeasonChangedEventPayload,
    ) => void;
    GAME_END_SCORING?: (ctx: ActionContext, self: CardInstance) => void;
  };
}

export type InterruptResolutionHandler = (
  ctx: ActionContext,
  task: InterruptTask,
  choice: Record<string, unknown>,
) => { ok: true } | { ok: false; errorCode: EngineErrorCode; message: string };

export const EMPTY_CARD_SCRIPT: CardScript = {};

export class CardScriptRegistry {
  private readonly scripts = new Map<number, CardScript>();

  register(cardId: number, script: CardScript): void {
    this.scripts.set(cardId, script);
  }

  get(cardId: number): CardScript {
    return this.scripts.get(cardId) ?? EMPTY_CARD_SCRIPT;
  }

  has(cardId: number): boolean {
    return this.scripts.has(cardId);
  }
}

export const defaultCardRegistry = new CardScriptRegistry();

export interface InterruptHandlerRegistry {
  register(effectId: string, handler: InterruptResolutionHandler): void;
  get(effectId: string): InterruptResolutionHandler | undefined;
}

class DefaultInterruptHandlerRegistry implements InterruptHandlerRegistry {
  private readonly handlers = new Map<string, InterruptResolutionHandler>();

  register(effectId: string, handler: InterruptResolutionHandler): void {
    this.handlers.set(effectId, handler);
  }

  get(effectId: string): InterruptResolutionHandler | undefined {
    return this.handlers.get(effectId);
  }
}

export const defaultInterruptRegistry: InterruptHandlerRegistry =
  new DefaultInterruptHandlerRegistry();

export function createRuleContext(
  state: GameState,
  registry: CardScriptRegistry = defaultCardRegistry,
): RuleContext {
  return {
    state,
    config: state.config,
    getCardScript: (cardId: number) => registry.get(cardId),
  };
}

export type BuiltinInterruptEffectId =
  | 'CORE_DISCARD_EXCESS_ENERGY'
  | 'CORE_CHOOSE_GAIN_ENERGY'
  | 'CORE_CHOOSE_CARDS_FROM_REVEAL'
  | 'CORE_RESOLVE_SIMULTANEOUS_TRIGGERS'
  | 'CORE_CONFIRM_DIE_OF_MALICE'
  | 'CORE_CONFIRM_SHIELD_OF_ZIRA'
  | 'CORE_CHOOSE_STEADFAST_DIE_OPTION'
  | 'CORE_CHOOSE_DISCARD_HAND_CARD';

export type { InterruptType };
