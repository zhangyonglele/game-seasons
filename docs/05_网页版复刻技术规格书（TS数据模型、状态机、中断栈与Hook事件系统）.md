### 《四季物语》（Seasons）网页版复刻技术规格书（已对齐修订版）
**架构目标**：构建一套 **确定性（Deterministic）、前后端同构、支持视野隔离（Fog of War）与可回放** 的 TypeScript 游戏引擎，既可在纯前端运行热座/AI 模式，也可无缝迁移至 Node.js / Cloudflare Workers WebSocket 权威服务端支持在线联机。  **修订记录**：已修正 `prestigePoints` 注释笔误（-3 → -5），将 `CardCost`/`CardDefinition` 接口与 `09_cards.ts` 100% 统一，补全 `InterruptType` 全量枚举消除跨文档漂移，修正储备区上限计算以遵守《附魔魔典》封顶 10 规则，并补充可选手动掷骰阶段配置 `config.manualDiceRoll` 与 `ROLL_SEASON_DICE` 指令契约。

--------------------------------------------------------------------------------

#### 一、推荐技术栈选型
*   **核心游戏引擎（纯逻辑包 `packages/engine`）**：TypeScript（零 DOM/浏览器依赖），纯函数 Reducer 或 Command Pattern，内置种子随机数生成器（PRNG，如 Mulberry32），支持完整对局日志回放与单元测试。
*   **前端界面（`apps/web`）**：React 19 + TypeScript + Tailwind CSS + Framer Motion（卡牌飞入/横置 90°/骰子滚动动画）+ Zustand（状态同步）。
*   **联机服务端（Phase 3，`apps/server`）**：Node.js + Socket.IO / PartyKit / Colyseus。服务端持有完整 `GameState`，向每个客户端推送经过 `projectStateForViewer(state, viewerId)` 脱敏后的视角快照（隐藏对手手牌、未解锁藏书、暗置弃牌堆与牌库顺序）。

--------------------------------------------------------------------------------

#### 二、核心 TypeScript 数据模型定义（与 `09_cards.ts` 严格对齐）
```ts
export type Season = 'winter' | 'spring' | 'summer' | 'autumn';
export type ElementType = 'water' | 'earth' | 'fire' | 'air';
export type CardCategory = 'ITEM' | 'FAMILIAR';
export type CardEffectTiming = 'SUMMON' | 'ONGOING' | 'ACTIVATE' | 'END_GAME' | 'NONE';
export type CardTier = 'BASIC' | 'ADVANCED';

export interface DieFace {
  pips: 1 | 2 | 3;                      // 底部时间黑点
  energies: ElementType[];              // 产出的元素列表
  crystals: number;                     // 直接产出的水晶数
  summonGauge: number;                  // 星号数量 (0 或 1)
  drawCard: boolean;                    // 是否有抽牌图标
  canTransmute: boolean;                // 是否有外圈晶化光环
}

export interface SeasonDie {
  id: string;                           // 如 'winter_1' .. 'winter_5'
  season: Season;
  faces: [DieFace, DieFace, DieFace, DieFace, DieFace, DieFace];
  currentFaceIndex: number;             // 0..5
}

export interface ResourceCost {
  energies?: Partial<Record<ElementType, number>>;
  crystals?: number;
}

export interface CardCost {
  /** 固定费用（2/3/4 人相同） */
  fixed?: ResourceCost;
  /** 随玩家人数变化的动态费用（#11, #33, #39, #41, #49） */
  byPlayerCount?: Record<2 | 3 | 4, ResourceCost>;
  /** 动态自选元素费用（专用于 #31 元素护符：1–4 种不同元素各最多 1 枚） */
  isDynamicElementChoice?: boolean;
  /** 2012 初印原版费用（config.useBgaBalanceErrata === false 时生效，如 #05） */
  legacy2012Cost?: ResourceCost;
}

export interface CardDefinition {
  id: number;                           // 1..50
  nameZh: string;
  nameEn: string;
  category: CardCategory;               // ITEM (紫) | FAMILIAR (橙)
  timings: CardEffectTiming[];
  /** 2012 初印原版触发时机（如 #43 神仆雕像初印版无 SUMMON） */
  legacy2012Timings?: CardEffectTiming[];
  prestigePoints: number;               // 可为负数（如 #42 阿鲁斯诅咒圣典 -10、#50 奥尼斯诅咒之魂 -5）
  cost: CardCost;
  tier: CardTier;                       // 1-30 BASIC, 31-50 ADVANCED
  copies: 2;
  flags?: {
    hasIndependentEnergyContainer?: boolean;      // #04 水之护符, #35 贪婪坩埚
    sacrificesSelfOnActivate?: boolean;           // #23-#26 四大药水
    hasBalanceErrata?: boolean;                   // #05, #31, #43
    setsReserveCapacityTo10NonStacking?: boolean; // #18 附魔魔典（封顶 10，不可叠加）
  };
}

export interface CardInstance {
  instanceId: string;                   // 唯一实例 ID（同名 2 张区分）
  cardId: number;                       // 对应 1..50
  ownerId: string;
  isTapped: boolean;                    // 是否已横置激活（本轮已用）
  storedEnergies: ElementType[];        // 专用于水之护符、贪婪坩埚等卡牌独立容器（不计入 reserve）
  metadata?: Record<string, unknown>;   // 扩展状态标记
}

export interface PlayerState {
  id: string;
  name: string;
  color: 'blue' | 'green' | 'yellow' | 'red';
  crystals: number;
  summoningGauge: number;               // 0..15
  bonusesUsed: number;                  // 0..3
  reserve: ElementType[];               // 个人储备区能量（默认上限 7，有附魔魔典封顶 10）
  hand: CardInstance[];
  libraryYear2: CardInstance[];         // 藏书 II
  libraryYear3: CardInstance[];         // 藏书 III
  inPlay: CardInstance[];
  selectedDieId: string | null;
  turnFlags: {
    dieOfMaliceChecked: boolean;        // 进入回合前是否已完成恶意之骰重掷确认
    mandatoryDieResolved: boolean;      // 骰面“得能量+得水晶”是否已先结算
    dieStarUsed: boolean;
    dieDrawUsed: boolean;
    canTransmuteThisTurn: boolean;      // 注意：生命药水 #26 不得将此标记置为 true
    transmuteBonusFromAction: number;   // 强化晶化奖励提供的额外 +1
  };
}
```

--------------------------------------------------------------------------------

#### 三、主有限状态机（FSM）与中断响应栈（Interrupt Stack）
##### 1. 主阶段流转
```text
SETUP
  └─> PRELUDE_DRAFT        (9 轮同步选牌，每轮全体提交后顺时针传递)
        └─> PRELUDE_SPLIT  (全体同步将 9 张牌分为 3+3+3，全部锁定后进入锦标赛)
              └─> ROUND_ROLL_DICE       (默认自动掷当季可用骰；当 config.manualDiceRoll=true 时停留等待起始玩家提交 ROLL_SEASON_DICE，掷后 markUndoUnsafe 并转入选骰)
                    └─> ROUND_PICK_DICE (顺时针每人选 1 颗，剩 1 颗为时间骰)
                          └─> PLAYER_TURN      (恶意之骰前置检查 → 骰面资源 → 自由行动)
                                └─> ROUND_END  (轮末牌 → 若非时光之靴延迟终局则推时间 → 跨季 → 跨年/终局)
                                      ├─> ROUND_ROLL_DICE (继续下一轮)
                                      └─> GAME_OVER       (终局牌结算 + 最终算分)
```

##### 2. 统一中断响应栈定义（已与 03/04 全部卡牌脚本对齐）
在 `GameState` 中维护 LIFO `interruptStack: InterruptTask[]`：
```ts
export type InterruptType =
  | 'CONFIRM_DIE_OF_MALICE_BEFORE_DIE' // 回合开始自动结算骰面资源前，询问是否激活场上恶意之骰重掷
  | 'DISCARD_EXCESS_ENERGY'            // 储备区超过上限，必须立即丢弃多余能量
  | 'CHOOSE_GAIN_ENERGY'               // 玩家从公共池自选 N 枚任意能量（可指定进入储备区或水之护符）
  | 'CHOOSE_CARDS_FROM_REVEAL'         // 火之护符 / 圣杯 / 强化抽牌 / 水晶球分支A 选牌决策
  | 'DISTRIBUTE_CARDS'                 // 先知娜莉亚：定向分配牌给自己与每位对手
  | 'OPPONENT_SACRIFICE_CARD'          // 虔诚的西拉斯：对手选 1 张场上牌献祭
  | 'PLAYER_BOUNCE_ITEM'               // 长颈阿姆苏格：玩家选 1 张魔器回手
  | 'CHOOSE_SACRIFICE_CARDS'           // 龙之头骨（自选 3 张献祭）/ 死灵短剑（弃手牌或献祭场上 1 神仆）
  | 'CHOOSE_CARD_MODE_OR_OPTION'       // 光明之树 / 水晶球分支选型 / 吸血王冠抽或弃 / 四季之镜选 X 与元素
  | 'CHOOSE_DYNAMIC_COST'              // 元素护符（自选 1-4 种元素）/ 财富之手（选减免哪枚元素）
  | 'CHOOSE_TEMPORAL_SHIFT'            // 时光之靴：选择推进/后退 1-3 格
  | 'CHOOSE_OPPONENT_TARGET'           // 灰脸路易斯选择复制目标
  | 'RESOLVE_SIMULTANEOUS_TRIGGERS';   // 同一玩家多张常时牌或元素护符多效果同时触发时自选顺序

export interface InterruptTask {
  id: string;
  type: InterruptType;
  targetPlayerId: string;              // 当前必须提交响应的玩家 ID
  sourceCardInstanceId?: string;
  payload: Record<string, unknown>;
  onResolveEffectId: string;           // 恢复执行器标识
}
```
**执行铁律**：
*   只要 `gameState.interruptStack.length > 0`，游戏引擎 **拒绝一切常规回合指令**，只接受栈顶 `task.targetPlayerId` 提交的 `RESOLVE_INTERRUPT` 指令。
*   当栈顶任务解决并弹栈后，若新栈顶仍有任务（如《西拉斯》《阿姆苏格》按顺时针逆序压入的多位玩家任务），继续等待下一目标玩家响应；直到栈空才恢复当前玩家的常规回合控制权。

--------------------------------------------------------------------------------

#### 四、事件驱动的卡牌 Hook 系统与容量/费用管道
```ts
export interface CardScript {
  // 1. 合法性检查与动态修饰器
  canSummon?: (ctx: RuleContext, card: CardInstance) => boolean;
  canActivate?: (ctx: RuleContext, card: CardInstance) => boolean;
  modifySummonCost?: (ctx: RuleContext, self: CardInstance, targetCard: CardInstance, cost: ComputedCost) => ComputedCost;
  /** 储备上限修正器：基础上限由 getBaseReserveCap（含附魔魔典封顶 10，非叠加）确定，再叠加未来扩展偏移量 */
  modifyReserveCapacityOffset?: (ctx: RuleContext, self: CardInstance) => number;
  modifyTransmuteYield?: (ctx: RuleContext, self: CardInstance, reason: TransmuteSource) => number;

  // 2. 主动触发
  onSummon?: (ctx: ActionContext, self: CardInstance) => void;
  onActivate?: (ctx: ActionContext, self: CardInstance) => void;
  onLeavePlay?: (ctx: ActionContext, self: CardInstance, reason: 'SACRIFICE' | 'BOUNCE') => void;

  // 3. 全局事件总线监听（常时生效牌）
  onEvent?: {
    CARD_SUMMONED?: (ctx: ActionContext, self: CardInstance, ev: CardSummonedEvent) => void;
    CARD_ACTIVATED?: (ctx: ActionContext, self: CardInstance, ev: CardActivatedEvent) => void;
    ROUND_END?: (ctx: ActionContext, self: CardInstance) => void;
    SEASON_CHANGED?: (ctx: ActionContext, self: CardInstance, ev: SeasonChangedEvent) => void;
    GAME_END_SCORING?: (ctx: ActionContext, self: CardInstance) => void;
  };
}
```

##### 1. 储备区容量计算器（遵守《附魔魔典》封顶 10 规则）
```ts
export function getReserveCapacity(player: PlayerState, ctx: RuleContext): number {
  const hasGrimoire = player.inPlay.some((c) => c.cardId === 18);
  const baseCap = hasGrimoire ? 10 : 7; // 2 张附魔魔典仍严格封顶 10！
  const extensionOffsets = player.inPlay.reduce(
    (sum, card) => sum + (getCardScript(card.cardId).modifyReserveCapacityOffset?.(ctx, card) ?? 0),
    0,
  );
  return Math.max(0, baseCap + extensionOffsets);
}
```

##### 2. 费用计算管道（CostCalculator）
解决《财富之手》《奥术水蛭》《元素护符》与《夜影西德》叠加冲突的唯一方案：
1. 读取基础费用（按 `config.useBgaBalanceErrata` 分流 #05 初印/修订费；按 `players.length` 读取人数动态费；#31 元素护符要求从 1–4 种不同元素中自选）。
2. 若召唤来源为 `FREE_EFFECT`（圣杯/水晶球/梦境药水），跳过能量与水晶基础费及对手《奥术水蛭》税费。
3. 收集己方所有 `modifySummonCost` 修饰器（如多张《财富之手》），应用能量减免并强制钳制 `totalEnergyCost >= 1`（若原始能量费 ≥ 1）。
4. 收集对手场上的前置税费（如多张《奥术水蛭》每张 1 水晶），在扣费阶段 **先向对手支付全部税费**，再扣除己方能量/水晶并触发卡牌 `onSummon`（确保《夜影西德》是在交完水蛭税后再判定是否独占第一）。

--------------------------------------------------------------------------------

#### 五、UI 界面区域布局与分阶段开发路线图
##### 1. 桌面端主游戏界面布局建议（16:9 宽屏）
*   **顶部栏（Header）**：年份/季节双环可视化时间轴 + 当前季节晶化汇率徽章 + 牌库/暗置弃牌堆计数 + 操作日志抽屉。
*   **左侧栏（Left Panel）**：对手信息摘要卡（水晶、召唤等级、手牌数、储备能量图标、已召唤卡牌缩略网格，悬停放大看完整卡面）。
*   **中央桌面区（Center Stage）**：
    *   选骰阶段：居中展示本季掷出的 N+1 颗 3D/扁平可视化季节骰，点击选取，未选骰高亮显示底部时间点数。
    *   己方战场区：横向排列已召唤的魔器与神仆；激活牌支持直接点击横置 90°；含独立能量容器的卡牌（水之护符/贪婪坩埚）在卡面下方直接挂接能量微章。
*   **底部控制台（Player Dashboard）**：
    *   左下：个人 7 格（可扩展 10 格）能量储备槽 + 召唤等级条 + 4 个奖励行动快捷按钮（带终局扣分提示）。
    *   中下：扇形手牌区（支持拖出或点击“召唤”，合法可召唤卡牌自带发光描边）+ 藏书 II / III 折叠按钮（随时私密预览）。
    *   右下：己方当前季节骰行动清单（勾选状态实时更新）+ “晶化弹窗”按钮 + “结束回合”主按钮。

##### 2. 三阶段 MVP 渐进式里程碑
*   **Phase 1 — 核心引擎与学徒版热座（2–3 周）**：实现纯 TS 引擎（四季轮、20 颗季节骰、晶化系统、4 项奖励、终局计分）+ 4 套预设牌组 + 01–30 学徒牌 + 本地 2 人热座 UI。
*   **Phase 2 — 完整基础版与轮抽（2–3 周）**：实现 9 选 9 轮抽与 3+3+3 分堆 UI + 补齐 31–50 大法师牌 + 全 50 卡单测与 Fuzz 压测。
*   **Phase 3 — 在线联机与进阶体验（2–4 周）**：接入 WebSocket 权威服务端 + 视野隔离 + 断线重连 + 录像回放 + AI / 双扩展包。
