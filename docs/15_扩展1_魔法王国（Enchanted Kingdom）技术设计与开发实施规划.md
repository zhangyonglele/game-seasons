# 《四季物语》（Seasons）扩展 1：魔法王国（Enchanted Kingdom）技术设计与开发实施规划

**文档定位**：本规划以 [11_扩展1_魔法王国（Enchanted Kingdom）规则、全卡图鉴与功能实现.md](./11_扩展1_魔法王国（Enchanted%20Kingdom）规则、全卡图鉴与功能实现.md) 与 [14_全扩展TypeScript静态配置表与引擎扩展接口（expansions.ts）.md](./14_全扩展TypeScript静态配置表与引擎扩展接口（expansions.ts）.md) 为规则与数据权威，结合当前代码库（基础版 M0–M5 + SF-1～SF-15 已完备）的真实工程结构，给出**一扩《魔法王国》从静态数据、协议、引擎内核、联机服务端到前端 UI 与测试体系的完整技术设计与分阶段实施路线图**。

---

## 一、目标范围与设计原则

### 1.1 完整交付范围
| 模块 | 数量 / 内容 | 核心机制 |
| :--- | :--- | :--- |
| **扩展力量卡牌** | 20 种 × 2 = **40 张**（`#51`–`#70`） | 独立容器、牌库检索重翻、替代护盾、动态代理拟态、跳过季节骰、弃牌堆检索、跨玩家偷能量与群体弃牌 |
| **全局结界牌** | **10 张**（`EK_01`–`EK_10`） | 3 张序章规则改写（18 选 9 / 12 轮 4+4+4 / 11 弃 1 再 10 弃 1）+ 7 张锦标赛全局规则改写 |
| **个人特殊能力标记** | **12 枚**（`SAT_01`–`SAT_12`） | 序章暗抽 3 枚 → 锦标赛前同步秘密 3 选 1 并公开 → 全场限用 1 次（翻面计终局 ± 声望；`SAT_05` 为永久常时） |
| **实体配件与池扩容** | 公共能量池 16 → **20/色**；储备缩减标记；渡鸦标记 | 动态库存上限、临时/永久储备容量扣减、渡鸦-原魔器强绑定 |
| **全链路适配** | `game-data` / `protocol` / `engine` / `server` / `web` / `RandomBot` | 视野隔离零泄露、热座与联机同源、`500` 局全量 Fuzz 压测 |

### 1.2 核心设计原则
1. **基础版零回归**：当 `config.expansions` 未包含 `'ENCHANTED_KINGDOM'` 时，状态机、卡池、公共池上限（16）、序章流程与现有全部单测保持 100% 行为等价。
2. **面向扩展 2（命运之路）的架构前瞻**：本次在内核新增的 **动态代理（Effective Card）**、**替代效应续体管线（Replacement Continuation）**、**全局结界注册表（EnchantmentRegistry）**、**回合前置骰子拦截层（Pre-Die Window）** 与 **私密检视投影（Private Peek）** 均为扩展 2 与 Promo 共用基础设施，避免二次重构。
3. **单一规则真相（Single Source of Truth）**：前端所有高亮、可用性校验、费用预览与弹窗选项均直接复用 `@seasons/engine` 的导出函数，严禁在 UI 层复制规则分支。

### 1.3 现有代码库基线审计（开工前必须解决的 7 个隐性约束）
经逐文件审计 `packages/game-data`、`packages/protocol`、`packages/engine`、`apps/server` 与 `apps/web`，当前基础版代码存在以下 7 处与一扩直接冲突的既定假设，本次设计需从根源重构：

| # | 现状位置 | 基础版假设 | 一扩引发的冲突与改造要求 |
| :-: | :--- | :--- | :--- |
| 1 | `packages/engine/src/core/resources.ts` (`drawCardFromDeck`) | `drawPile` 使用 `.pop()` 抽牌，即 **数组末尾 `drawPile[length - 1]` 为牌库顶**（`discardPile` 同理，`push()` 压入栈顶） | 文档 11 伪代码曾泛写 `drawPile[0]`；实际编码中 `#55/#57/#58/#61/#66/EK_10/SAT_12` 全部必须以 **`arr[arr.length - 1]` 为顶牌**，避免倒序错乱！ |
| 2 | `packages/game-data/src/constants.ts` / `resources.ts` / `cardActions.ts` / `state.ts` | 硬编码 `FINITE_ENERGY_STOCKPILE_PER_ELEMENT = 16` | 启用一扩时每色公共能量池上限提升至 **20**，需抽取 `getEnergyStockpileLimit(config)` 替换全部硬编码 `16`。 |
| 3 | `cost.ts` / `resources.ts` / `reducer.ts` / `interrupt.ts` / `batch2b` / `batch4a-c` / `randomBot.ts` | 多处直接硬编码判断 `card.cardId === 4`（水之护符）、`card.cardId === 15`（恶意之骰）、`card.cardId === 35`（贪婪坩埚）及 `getCardDefinition(card.cardId).flags` | `#68 篡位者渡鸦` 拟态对手魔器后，其物理 `cardId` 仍为 `68`（保留 `FAMILIAR` 与 `2` 声望），但所有功能/费用/激活/容器判定必须统一改为读取 `getEffectiveCardId(card)`。 |
| 4 | `packages/engine/src/core/cardActions.ts` & 各卡牌脚本 | `sacrificeCardInPlay()` 与弃手牌 `moveCardToDiscard()` 为同步一步执行 | `#63 齐拉之盾` 属于**可中断的替代效应（Replacement Effect）**，同步调用无法暂停等待玩家决策；需改为支持续体（Continuation）的 `requestCardRemovalWithShieldCheck()`。 |
| 5 | `packages/protocol/src/commands.ts` & `events.ts` | `SPLIT_LIBRARIES` 强约束为 3 元组 `tuple(3)`；`DRAFT_ROUND_COMPLETED.draftRound` 限制 `max(9)` | `EK_02 进阶体验` 为 12 轮轮抽 + `4+4+4` 分堆，Schema 需放宽为 `array().min(3).max(4)` 与 `max(12)`，由引擎按结界精确校验。 |
| 6 | `packages/engine/src/core/cost.ts` (`ComputedCost`) | 费用结构仅支持指定元素 `energies: Partial<Record<ElementType, number>>` 与水晶 `crystals` | `EK_05 自然之灵` 使所有手牌召唤额外增加「1 枚**任意**元素能量」，且可被 `#20 财富之手` 减免；需在 `ComputedCost` 引入一等字段 `anyEnergyCost: number`。 |
| 7 | `packages/engine/src/core/reducer.ts` (`startActivePlayerTurn`) | 回合前置拦截仅处理 `#15 恶意之骰` | 需升级为统一 `PRE_DIE_RESOLUTION` 拦截层，支持 `#15 恶意之骰` 与 `#64 坚定之骰` 共存（允许先用恶意之骰重掷，看结果后再决定是否启用坚定之骰）。 |

---

## 二、数据层与协议层设计

### 2.1 `packages/game-data` 扩展设计

#### 1. 类型扩展（`packages/game-data/src/types.ts`）
向后兼容扩展 `CardDefinition` 与新增扩展类型：
```ts
export type ExpansionSet = 'BASE_BASIC' | 'BASE_ADVANCED' | 'ENCHANTED_KINGDOM';

export type BonusActionType =
  | 'EXCHANGE_ENERGY'
  | 'ENHANCED_TRANSMUTATION'
  | 'INCREASE_SUMMONING_GAUGE'
  | 'ENHANCED_DRAW'
  | 'OLAF_DRAW_CARD'; // 仅 EK_08 奥拉夫的知识 激活时解锁

export interface CardFlags {
  hasIndependentEnergyContainer?: boolean;
  sacrificesSelfOnActivate?: boolean;
  hasBalanceErrata?: boolean;
  setsReserveCapacityTo10NonStacking?: boolean;
  // ---- Expansion 1 新增 ----
  /** 禁止通过其他卡牌效果免费入场（#56 梅索迪的魔灯） */
  cannotEnterPlayViaOtherCards?: boolean;
  /** 在场时使持有者储备区上限 -1（#56 梅索迪的魔灯、#57 艾奥里斯雕像） */
  reducesReserveCapacityBy1?: boolean;
  /** 替代弃牌/献祭护盾（#63 齐拉之盾） */
  isReplacementShield?: boolean;
}

export interface CardDefinition {
  // 保留既有字段...
  expansionSet?: ExpansionSet; // 缺省按 tier 映射为 BASE_BASIC / BASE_ADVANCED
  expansionCardNumber?: string; // 如 '1/20' .. '20/20'
}
```

#### 2. 新增静态数据文件
- `packages/game-data/src/expansions/enchantedKingdom.ts`：
  - `EK_CARD_DEFINITIONS`：`#51`–`#70` 完整静态配置（与文档 11 / 14 核验数值 100% 一致）。
  - `EK_ENCHANTMENT_DEFINITIONS`：`EK_01_ELEMENTAL_CONSTRUCTION` ～ `EK_10_VISION_OF_DESTINY`（10 张结界定义，含 `affectsPhase: 'PRELUDE' | 'TOURNAMENT'`、中英文名与结构化参数如 `draftPackSize` / `splitSize`）。
  - `EK_SPECIAL_ABILITY_TOKENS`：`SAT_01` ～ `SAT_12`（12 枚能力标记定义，含 `prestigeModifier: number | 'HAND_CARD_PLUS_3'`、`isPermanentPassive?: boolean`）。
- `packages/game-data/src/cards.ts` 统一聚合导出：
  - `BASE_CARD_DEFINITIONS`（#01–#50，保留原 `CARD_DEFINITIONS` 指向基础 50 张或提供 `ALL_CARD_DEFINITIONS` 供 `getCardDefinition(id)` 全局查表，保证既有测试断言 `CARD_DEFINITIONS.length === 50` 不断裂，同时 `getCardDefinition(51..70)` 零成本工作）。
- `packages/game-data/src/constants.ts`：
  - 新增 `EK_EXTRA_ENERGY_STOCKPILE_PER_ELEMENT = 4` 与 `EK_FINITE_ENERGY_STOCKPILE_PER_ELEMENT = 20`。
  - 新增 `SAT_05_HAND_BONUS_PER_CARD = 3`。

### 2.2 `packages/protocol` 契约扩展设计

#### 1. `GameConfigSchema`（`packages/protocol/src/config.ts`）
```ts
export const EnchantmentModeSchema = z.enum(['NONE', 'RANDOM', 'SPECIFIED']);

export const GameConfigSchema = z.object({
  // ...既有字段保持不变
  expansions: z.array(ExpansionIdSchema).default([]),
  /** 全局结界启用模式：开启一扩时默认 RANDOM，未开启一扩时忽略为 NONE */
  enchantmentMode: EnchantmentModeSchema.default('RANDOM'),
  /** 当 enchantmentMode === 'SPECIFIED' 时生效的指定结界 ID */
  specifiedEnchantmentId: EnchantmentIdSchema.optional(),
  /** 是否启用个人特殊能力标记（开启一扩时默认 true） */
  enableSpecialAbilityTokens: z.boolean().default(true),
});
```
> **卡池混洗规则约定**：
> - `MAGICIAN` + `ENCHANTED_KINGDOM`：卡池 = `#01–#30`（60 张）+ `#51–#70`（40 张）= **100 张**（支持全部 2/3/4 人结界，含 `EK_01` 4×18=72 张、`EK_02` 4×12=48 张）。
> - `ARCHMAGE` + `ENCHANTED_KINGDOM`：卡池 = `#01–#50`（100 张）+ `#51–#70`（40 张）= **140 张**。
> - `APPRENTICE`（学徒预设模式）：使用固定 01–30 预设组且跳过序章，默认禁用一扩选项（或在配置校验中限制仅 `MAGICIAN`/`ARCHMAGE` 可勾选一扩，见第七节待确认项）。

#### 2. 新增 / 扩展 `GamePhase`（`packages/protocol/src/events.ts`）
```ts
export const GamePhaseSchema = z.enum([
  'SETUP',
  'PRELUDE_DRAFT',        // 兼容标准 9 选 9、EK_01(18 选 9)、EK_02(12 选 12)、EK_03(11 弃 1 -> 10 轮抽 -> 10 弃 1)
  'PRELUDE_SPLIT',        // 兼容 3+3+3 与 EK_02 的 4+4+4
  'PRELUDE_TOKEN_PICK',   // 【新增】序章分堆完成后、锦标赛前，全员同步从 3 枚暗抽标记中秘密选 1 枚并统一揭晓
  'ROUND_ROLL_DICE',
  'ROUND_PICK_DICE',
  'PLAYER_TURN',
  'ROUND_END',
  'GAME_OVER',
]);
```

#### 3. 新增 / 扩展 `PlayerCommand`（`packages/protocol/src/commands.ts`）
| 指令类型 | 适用阶段 | 字段 | 用途 |
| :--- | :--- | :--- | :--- |
| `ELEMENTAL_CONSTRUCTION_SUBMIT` | `PRELUDE_DRAFT` (`EK_01`) | `selectedCardInstanceIds: string[]` (length 9) | `EK_01 元素构筑` 同步从 18 张中选定 9 张（支持 `DRAFT_CANCEL_LOCK` 撤销锁定） |
| `SPLIT_LIBRARIES`（改造） | `PRELUDE_SPLIT` | `year1/year2/year3: string[]` (`min(3).max(4)`) | 兼容 `3+3+3` 与 `EK_02` 的 `4+4+4` |
| `PICK_SPECIAL_ABILITY_TOKEN` | `PRELUDE_TOKEN_PICK` | `tokenId: SpecialAbilityTokenId` | 从己方 3 枚候选标记中秘密锁定 1 枚（支持 `CANCEL_TOKEN_PICK_LOCK` 或重选覆盖） |
| `USE_SPECIAL_ABILITY_TOKEN` | `PLAYER_TURN` | `payload?: Record<string, unknown>` | 在强制骰子结算后发动个人特殊能力标记（全场限 1 次） |
| `USE_ENCHANTMENT_ACTION` | `PLAYER_TURN` | `action: 'VISION_DISCARD_TOP'` | `EK_10 命运视野`：回合内（强制骰结算后、限 1 次）付 5 水晶弃掉抽牌堆顶明置牌 |
| `USE_BONUS_ACTION`（扩展） | `PLAYER_TURN` | `bonusType` 新增 `'OLAF_DRAW_CARD'` | `EK_08 奥拉夫的知识` 解锁的第 5 项奖励行动 |
| `SUMMON_CARD`（扩展） | `PLAYER_TURN` | `payment.anyEnergySlots?: EnergySourceSlot[]` | `EK_05 自然之灵` 附加的 1 枚任意元素费用（未传时支持引擎自动选槽） |

#### 4. 新增 `InterruptType`（精简为 8 种正交中断，最大程度复用既有框架）
| 中断类型 | 适用卡牌 / 机制 | 关键 Payload 与 Choice |
| :--- | :--- | :--- |
| `CONFIRM_SHIELD_OF_ZIRA` | `#63 齐拉之盾` | `pendingRemoval: { kind, cardInstanceId, reason }`, `availableShieldIds` → Choice: `{ useShieldInstanceId: string \| null }` |
| `CHOOSE_STEADFAST_DIE_OPTION` | `#64 坚定之骰`（及与 `#15` 联合前置窗） | `availableMaliceIds`, `hasSteadfastDie`, `dieFace` → Choice: `{ mode: 'KEEP_DIE' \| 'REROLL_MALICE' \| 'STEADFAST_GAUGE' \| 'STEADFAST_ENERGY' \| 'STEADFAST_TRANSMUTE', maliceCardInstanceId? }` |
| `RESOLVE_DECK_SEARCH_KEEP_OR_RETRY` | `#55 伊什塔的卷轴`、`#58 神仆捕捉器` | `attempt: 1`, `matchedCard`, `revealedTrail`, `allowElementChange` → Choice: `{ action: 'KEEP' \| 'RETRY', nextElement? }` |
| `REORDER_TOP_DECK_CARDS` | `#66 奥术望远镜`、`SAT_12` | `revealedCards` (top→bottom 最多 3 张) → Choice: `{ orderedInstanceIds: string[] }`（索引 0 为新牌库顶） |
| `CHOOSE_RAVEN_TARGET` | `#68 篡位者渡鸦` | `candidates: Array<{ ownerId, cardInstanceId, cardId, computedCost }>` → Choice: `{ targetCardInstanceId: string, payment?: SummonPaymentPlan }` |
| `CHOOSE_MULTI_DISCARD_FOR_REDRAW` | `#65 时光护符` | `handCardIds`, `minCount: 0` → Choice: `{ cardInstanceIds: string[] }` |
| `CHOOSE_DISCARD_HAND_CARD` | `#60 再生王座`、`#69 阿戈斯守卫`、`EK_06`、`SAT_02` | `reason`, `allowSacrificeInPlay?: boolean`, `count: 1` → Choice: `{ kind: 'HAND' \| 'IN_PLAY', cardInstanceId: string }` |
| `CHOOSE_STEAL_ENERGY` | `#70 鼠辈夜影` | `victimPlayerId`, `maxSteal: 2`, `victimReserve` → Choice: `{ elements: ElementType[] }` |

> 注：其余交互全部**直接复用**现有中断类型：
> - `#52 丰饶号角` 轮末弃 1 能量、`#53 仙灵巨石` 轮末存 1 能量/激活取回 ≥1 能量、`#55` 首次宣告元素、`#57 艾奥里斯雕像` 换季二选一、`#62 远古宝石` 激活选 3 同色、`#69 阿戈斯守卫` 二选一、`EK_09 干旱` 二选一、`SAT_08` 弃 4 水 → 复用 `CHOOSE_CARD_MODE_OR_OPTION`（按 `onResolveEffectId` 路由）。
> - `#54 赛琳娜的法典` 回手己方魔器 → 复用 `PLAYER_BOUNCE_ITEM`。
> - `#61 复活药剂` 弃牌顶 5 选 1、`SAT_01` 抽 1 留或弃、`EK_08` 抽 1 留或弃 → 复用 `CHOOSE_CARDS_FROM_REVEAL`（为 `#61` 增加 `restDestination: 'DISCARD_BOTTOM'` 选项）。
> - `SAT_10` 季节指示物 ±2 格 → 复用 `CHOOSE_TEMPORAL_SHIFT`（`validDeltas` 过滤 `[-2, 2]`）。

#### 5. 新增 / 扩展 `DomainEvent`（`packages/protocol/src/events.ts`）
- `ENCHANTMENT_REVEALED`: `{ enchantmentId }`
- `SPECIAL_ABILITY_TOKENS_REVEALED`: `{ selections: Record<string, SpecialAbilityTokenId> }`
- `SPECIAL_ABILITY_TOKEN_USED`: `{ playerId, tokenId }`
- `CARD_REVEALED_FROM_DECK`: `{ playerId, cards: Array<{ cardInstanceId, cardId }>, source }`（**公开事件**，供 `#55/#58` 翻牌流展示）
- `PRIVATE_PEEK_CARDS`: `{ viewerId, source, cards: Array<{ cardInstanceId, cardId, ownerId?: string }> }`（**严格私密事件**，在 `projector.ts` 中对非 `viewerId` 彻底剥离卡面或替换为计数）
- `SHIELD_OF_ZIRA_REPLACED`: `{ playerId, shieldInstanceId, savedCardInstanceId, savedKind: 'HAND' | 'IN_PLAY', reason }`
- `RAVEN_MIMIC_BOUND`: `{ playerId, ravenInstanceId, targetOwnerId, targetInstanceId, targetCardId }`
- `RAVEN_MIMIC_CLEARED`: `{ playerId, ravenInstanceId, reason }`
- `RESERVE_PENALTY_CHANGED`: `{ playerId, permanentReservePenalty, reason }`
- `GAME_ENDED.scores[]` 扩展字段：`specialAbilityBonus: number`（含 `SAT_01`–`SAT_12` 终局修正；`SAT_05` 时 `handPenalty = 0` 且在 `specialAbilityBonus` 或 `handBonus` 中清晰记账 `+3 * hand.length`）。

---

## 三、核心引擎六大架构级改造（`packages/engine`）

### 3.1 动态代理机制（#68 篡位者渡鸦）

```mermaid
flowchart LR
    Card["CardInstance<br/>cardId: 68 (物理身份)<br/>metadata.mimickedCardId: X"] --> Physical["物理属性读取 (card.cardId)<br/>• category = FAMILIAR<br/>• prestigePoints = 2<br/>• 吃神仆雕像 / 破封印宝箱<br/>• 不可被阿姆苏格/赛琳娜回手"]
    Card --> Effective["功能属性读取 (getEffectiveCardId)<br/>• getCardScript(effectiveId)<br/>• getEffectiveTimings(card)<br/>• 水之护符容器 / 附魔魔典上限<br/>• 恶意之骰 / 坚定之骰 / 齐拉之盾<br/>• onEvent / onActivate / onLeavePlay"]
```

**具体改造清单**：
1. 在 `packages/engine/src/core/state.ts` 新增纯函数：
   - `getEffectiveCardId(card: CardInstance): number` → 若 `typeof card.metadata?.mimickedCardId === 'number'` 返回该值，否则返回 `card.cardId`。
   - `isSpendableEnergyContainerCard(card: CardInstance): boolean` → `getEffectiveCardId(card) === 4`（取代全仓库 10+ 处 `card.cardId === 4` 硬编码！）。
2. 在 `packages/engine/src/core/context.ts` / `reducer.ts` / `eventBus.ts` / `cost.ts` / `resources.ts` / `randomBot.ts`：
   - 所有调用 `ctx.getCardScript(card.cardId)` 的地方统一封装为 `ctx.getCardScriptForInstance(card)`（底层调用 `getEffectiveCardId(card)`）。
   - `getReserveCapacity()` 中检查 `setsReserveCapacityTo10NonStacking` 改为读取 `getCardDefinition(getEffectiveCardId(c))`（这样渡鸦拟态 `#18 附魔魔典` 立即生效上限 10！）。
   - `ACTIVATE_CARD` 校验 `timings.includes('ACTIVATE')` 读取 `getEffectiveCardId(card)`。
   - **例外（严格保持物理身份）**：
     - `scoring.ts` 算卡牌声望分：**永远使用 `card.cardId`**（渡鸦恒为 2 分）。
     - 所有判定 `category === 'ITEM'` 或 `category === 'FAMILIAR'` 的脚本（`#17/#43/#46/#54`）：**永远使用 `card.cardId`**（渡鸦恒为 `FAMILIAR`）。
     - `#56 梅索迪的魔灯` 费用与效果：渡鸦拟态 `#56` 时需正常付 3水3风，入场后储备上限 -1、轮末 +3 水晶，但声望仍为 2 分。
     - **特殊禁止自指/嵌套**：渡鸦只能拟态对手场上的 `category === 'ITEM'`（因此绝不可能拟态另一张渡鸦，杜绝循环引用）。
3. **联动自毁监听（`notifyCardLeftPlay`）**：
   - 在 `sacrificeCardInPlay`、`bounceCardToHand` 与 `transferCardInPlay`（`#48 魔鬼`）结尾统一调用 `handleDependentRavensOnCardLeftPlay(ctx, departedCard.instanceId)`。
   - 遍历全场玩家 `inPlay`，找到 `c.cardId === 68 && c.metadata?.mimickedInstanceId === departedCard.instanceId` 的渡鸦实例，对其触发 `requestCardRemovalWithShieldCheck(ctx, { kind: 'SACRIFICE', cardInstanceId: raven.instanceId, reason: 'RAVEN_TARGET_LEFT_PLAY', continuation: 'RAVEN_SELF_DESTRUCT_AFTER' })`：
     - 若渡鸦持有者**不使用**齐拉之盾 → 渡鸦正常献祭离场。
     - 若渡鸦持有者**使用**齐拉之盾替代 → 齐拉之盾献祭并 +10 水晶；渡鸦留在场上，但执行 `delete raven.metadata.mimickedInstanceId; delete raven.metadata.mimickedCardId`（清空独立容器能量并检查储备上限），蜕变为白板 2 分神仆！

### 3.2 替代效应续体管线（#63 齐拉之盾）

由于引擎是纯同步 Immer `dispatch`，必须通过**可序列化的 Continuation 模式**支持“在任何弃手牌或献祭场上牌之前暂停询问是否由齐拉之盾替代”：

```mermaid
sequenceDiagram
    participant Caller as 调用方 (如 再生王座 / 药水 / 西拉斯)
    participant ShieldPipe as requestCardRemovalWithShieldCheck()
    participant Stack as interruptStack
    participant Cont as Continuation Registry

    Caller->>ShieldPipe: 请求移除 (playerId, kind, cardId, reason, continuationId, contPayload)
    alt 持有可用齐拉之盾 且 !bypassShield 且 目标非该盾自身
        ShieldPipe->>Stack: pushInterrupt(CONFIRM_SHIELD_OF_ZIRA)
        Note over Stack: 暂停等待玩家决策
        Stack-->>ShieldPipe: 玩家提交 RESOLVE_INTERRUPT
        alt 选择用齐拉之盾替代
            ShieldPipe->>ShieldPipe: sacrificeCardInPlay(shieldId, bypassShield=true) + 10 水晶
            ShieldPipe->>Cont: 执行 continuation(ctx, { replacedByShield: true })
        else 放弃替代
            ShieldPipe->>ShieldPipe: 执行原弃牌/献祭 (bypassShield=true)
            ShieldPipe->>Cont: 执行 continuation(ctx, { replacedByShield: false })
        end
    else 无可用齐拉之盾
        ShieldPipe->>ShieldPipe: 直接执行原弃牌/献祭
        ShieldPipe->>Cont: 直接执行 continuation(ctx, { replacedByShield: false })
    end
```

**四大边界铁律（写入单测强校验）**：
1. **防无限套娃**：献祭齐拉之盾自身来执行替代时，传 `bypassShield: true`（即使场上有第 2 张齐拉之盾，也绝不可连锁替代本次替代献祭；同时，如果被要求献祭的对象**恰好就是**某张齐拉之盾自身，不能用同一张盾替代自己，但可用场上另一张不同的齐拉之盾替代）。
2. **药水与自献祭卡黄金裁定（`#23/#24/#25/#26/#61/#67`）**：
   - 将所有自献祭激活牌拆为「**效果结算** → **尾置自献祭（经过齐拉之盾检查）**」或专用辅助 `activateSelfSacrificingCard()`：
     - **常规药水（`#23 力量`/`#25 知识`/`#26 生命`/`#61 复活`/`#67 阿戈斯之鹰`）**：先完整结算药水/神仆激活效果（注意 `#61` 此时原弃牌堆尚未入栈本牌，天然不会看到自己！），再对自身触发 `requestCardRemovalWithShieldCheck`。若用盾替代，药水保持 `isTapped = true` 留在场上，下轮重置后可再次使用！
     - **特例 `#24 梦境药水`**：官方规则要求激活梦境药水时“先献祭自身以腾出 1 个召唤格位，弃光 reserve，再免费召唤手牌 1 张”。若玩家场上持有齐拉之盾，应**最先**询问是否用齐拉之盾替代梦境药水的献祭：
       - 若替代：立刻献祭齐拉之盾（同样腾出 1 个召唤格位！）+10 水晶，梦境药水留在场上（横置），再弃光 reserve 并免费召唤手牌 1 张；
       - 若不替代：立刻献祭梦境药水（腾出 1 个召唤格位），再弃光 reserve 并免费召唤手牌 1 张。
       - 两者净腾出格位均为 1，且逻辑严丝合缝！
3. **批量弃牌/献祭处理（`#37 龙之头骨` 献祭 3 张、`#65 时光护符` 弃 X 张）**：
   - 将待处理的 `cardInstanceIds[]` 放入续体队列，逐张经过 `requestCardRemovalWithShieldCheck`；每次选择用盾替代消耗 1 张齐拉之盾并 +10 水晶，仍视为完成了该张弃牌/献祭计数（例如 `#65` 选弃 3 张，用 1 张盾保下 1 张，最终弃 2 留 1 且仍抽 3 张；`#37` 献祭 3 张用 1 张盾保下 1 张仍得 15 水晶）。
4. **全量接入审计点**：
   - 己方代价：`#23–#26`、`#35 贪婪坩埚引爆`、`#37 龙之头骨`、`#39 提图斯破产自毁`、`#42 死灵短剑`、`#60 再生王座`、`#61 复活药剂`、`#65 时光护符`、`#67 阿戈斯之鹰`、`#68 渡鸦联动自毁`、`SAT_02`。
   - 对手攻击：`#10 虔诚的西拉斯`、`#69 阿戈斯守卫`。
   - 全局结界：`EK_06 阿戈斯之拥`、`EK_09 干旱`。
   - **明确不触发齐拉之盾的场景**：亮牌选牌时的“未选中牌直接弃入弃牌堆”（如骰面抽牌弃置、`#02 火护符` 未选 3 张、`#09 圣杯` 未选 3 张、`#34 水晶球` 盲弃、`#55/#58` 翻牌未选牌）——因为这些牌从未进入手牌也未进入战场！

### 3.3 全局结界引擎（`EK_01`–`EK_10`）

在 `GameState.board` 新增：
```ts
export interface BoardState {
  // ...既有字段
  /** 本局生效的全局结界 ID（未开启结界时为 null） */
  activeEnchantmentId: EnchantmentId | null;
  /** EK_09 干旱：已触发过的年份集合（确保每年限触发 1 次） */
  droughtTriggeredYears: number[];
}
```
在 `PlayerTurnFlags` 新增：
```ts
export interface PlayerTurnFlags {
  // ...既有字段
  /** EK_04 纠缠之根：本回合通过手牌常规召唤次数 */
  handSummonsThisTurn: number;
  /** EK_10 命运视野：本回合是否已使用付 5 水晶弃顶牌 */
  visionDiscardUsedThisTurn: boolean;
  /** #64 坚定之骰：本回合是否放弃所选季节骰 */
  steadfastDieUsed: boolean;
  /** #59 伊奥的晶化器：本回合是否具备常规晶化权（来自骰子光环/光明之树/强化晶化/Token6/坚定之骰） */
  hasNonIoTransmuteSource: boolean;
  /** #59 伊奥的晶化器：是否本回合借由本牌获得晶化权 */
  canTransmuteViaIoTransmuter: boolean;
  /** #59 伊奥的晶化器：本回合是否借由本牌执行过晶化 */
  transmutedViaIoTransmuterThisTurn: boolean;
  /** #51 阿戈斯之心：本回合已触发过放土能量的阿戈斯之心 instanceId 列表 */
  heartOfArgosTriggeredIds: string[];
}
```

#### 序章三大结界状态机扩展（`PreludeState`）
```ts
export type PreludeDraftMode =
  | 'STANDARD_9'              // 默认 9 选 9 传包 -> 3+3+3
  | 'EK_01_SELECT_9_OF_18'    // 发 18 张 -> 同步选 9 张，余 9 洗回抽牌堆 -> 3+3+3
  | 'EK_02_DRAFT_12'          // 发 12 张 -> 12 轮传包 -> 4+4+4
  | 'EK_03_NATURAL_SELECTION';// 发 11 张 -> 阶段 A 同步弃 1 -> 阶段 B 10 轮传包 -> 阶段 C 同步弃 1 留 9 -> 3+3+3

export type NaturalSelectionStage = 'INITIAL_DISCARD_1' | 'DRAFT_10' | 'FINAL_DISCARD_1';

export interface PreludeState {
  mode: PreludeDraftMode;
  splitSize: 3 | 4;
  naturalSelectionStage?: NaturalSelectionStage;
  /** EK_01 同步选 9 张的待锁定集合（playerId -> instanceIds[] | null） */
  pendingMultiSelectPicks?: Record<string, string[] | null>;
  // ...既有字段 draftRound / draftPacks / draftedCards / pendingDraftPicks / splitSubmitted
}
```
- **`EK_01` 结束清理**：全员锁定 9 张后，未选中的每人 9 张全部放回 `drawPile` 并执行 `shuffleInPlace(state, state.drawPile)`，再进入 `PRELUDE_SPLIT`（3+3+3）。
- **`EK_02` 分堆**：`splitSize = 4`，`PRELUDE_SPLIT` 校验 `year1/year2/year3` 各 4 张且合计 12 张不重复。
- **`EK_03` 三段流转**：
  1. `INITIAL_DISCARD_1`：复用 `DRAFT_PICK_CARD` 选 1 张（UI 明确标注“弃置 1 张”），全员锁定后各自将所选 1 张暗置入 `discardPile`（不传包），进入 `DRAFT_10`（每人剩 10 张开始 10 轮顺时针传包）；
  2. `DRAFT_10`：10 轮后每人满 10 张，进入 `FINAL_DISCARD_1`（此时将每人 10 张已选牌展示为待弃池）；
  3. `FINAL_DISCARD_1`：每人选 1 张暗置入 `discardPile`，剩 9 张进入 `PRELUDE_SPLIT`（3+3+3）。

#### 锦标赛七大结界核心实现要点
1. **`EK_04 纠缠之根`**：`SUMMON_CARD`（`source === 'HAND'`）与 `getCardSummonability()` 校验 `if (activeEnchantmentId === 'EK_04_ENTANGLING_ROOTS' && player.turnFlags.handSummonsThisTurn >= 1) return fail(...)`。成功从手牌召唤后递增 `handSummonsThisTurn += 1`。`summonCardByFreeEffect`（`FREE_EFFECT`）完全不受限。
2. **`EK_05 自然之灵`**：
   - `ComputedCost` 新增 `anyEnergyCost: number`（初始为 `0`；若 `activeEnchantmentId === 'EK_05_NATURE_SPIRIT'` 且 `source === 'HAND'` 则置为 `1`，并计入 `originalEnergyTotal = fixedEnergyTotal + anyEnergyCost`）。
   - Stage 3（`#20 财富之手`）：因为 `originalEnergyTotal` 已包含 `anyEnergyCost`，所以：
     - 0 费或纯水晶牌：`originalEnergyTotal = 1` → 钳制 `energyReductionCount = 0`（仍须付 1 任意能量）；
     - 1 固定能量牌：`originalEnergyTotal = 2` → 可减免 1 枚（默认优先抵扣 `anyEnergyCost`，使实付回到原 1 固定能量；玩家也可显式选择减免固定元素而付 1 任意能量！）。
   - Stage 4 / `resolveSummonPayment`：校验玩家剩余可用能量池总量满足 `anyEnergyCost`（支持 `payment.anyEnergySlots` 显式指定，缺省自动从储备区/水之护符扣除非必需能量）。
   - **`#54 赛琳娜的法典` 联动**：封装 `doesItemHaveEnergySummonCost(ctx, owner, card)`，在 `EK_05` 生效时对所有其他魔器均返回 `true`。
3. **`EK_06 阿戈斯之拥`**：
   - 抽取统一原子函数 `addCardToHand(ctx, playerId, card, source, options?: { skipArgosEmbrace?: boolean })`，替换全引擎所有手牌 `player.hand.push(card)` 写入点（包括抽牌入库、`#02`、`#12`、`#17`、`#23`、`#27`、`#36`、`#40`、`#54`、`#55`、`#58`、`#60`、`#61`、`#65`、`EK_08`、`SAT_01`）。
   - 仅序章发牌与跨年解锁藏书 II/III 传 `skipArgosEmbrace: true`；其余任何方式使卡牌进入手牌时，若 `activeEnchantmentId === 'EK_06_ARGOS_EMBRACE'`：
     - 若 `player.crystals >= 5` → 直接扣 5 水晶；
     - 若 `player.crystals <= 4` → 压入 `CHOOSE_DISCARD_HAND_CARD({ allowSacrificeInPlay: true, reason: 'EK_06_ARGOS_EMBRACE' })`（玩家选 1 手牌弃置或 1 场上牌献祭，均经过齐拉之盾检查！）。
4. **`EK_07 伊奥的恩赐`**：在 `executeRegularTransmutation` 中叠加 `enchantmentBonus = activeEnchantmentId === 'EK_07_IOS_BOUNTY' ? 1 : 0`（与 `#08 伊奥的钱袋`、强化晶化奖励、`SAT_06` 线性叠加）。
5. **`EK_08 奥拉夫的知识`**：`executeBonusAction` 增加 `case 'OLAF_DRAW_CARD'`，校验 `activeEnchantmentId === 'EK_08_OLAFS_KNOWLEDGE'`，递增 `bonusesUsed`，抽 1 张牌并压入 `CORE_CHOOSE_CARDS_FROM_REVEAL(minSelect: 0, maxSelect: 1)`。
6. **`EK_09 干旱`**：
   - 在换季事件流（包括轮末推进时间骰、`#07 时光之靴`、`SAT_10`）中检查：`fromMonth <= 6 && toMonth >= 7` 且 `!board.droughtTriggeredYears.includes(board.year)`。
   - 统计所有玩家 `crystals` 最大值：仅当**严格唯一 1 名**玩家独占第一时（平局豁免！），记录 `board.droughtTriggeredYears.push(board.year)`，压入 `CHOOSE_CARD_MODE_OR_OPTION`（若 `inPlay.length === 0` 则自动执行 `permanentReservePenalty += 1` 并立即 `checkAndPushReserveOverflow`；否则二选一：献祭场上 1 牌或 `permanentReservePenalty += 1`）。
   - `getReserveCapacity()` 更新公式：`Math.max(0, baseCap + cardOffsets - player.permanentReservePenalty)`。
7. **`EK_10 命运视野`**：
   - **牌库自动补足不变量**：只要 `activeEnchantmentId === 'EK_10_VISION_OF_DESTINY'` 且 `drawPile.length < 2` 且 `discardPile.length > 0`，需按规则处理：抽牌堆顶 2 张始终正面可见（当牌库剩 1 张时公开该 1 张，剩 0 张且有弃牌堆时在下一次抽牌或立即洗混——建议统一在每次抽牌/弃顶牌后调用 `syncVisionTopCards(ctx)`，当 `drawPile.length === 0 && discardPile.length > 0` 自动重洗以维持明置顶牌体验，并在重洗时仅洗 `discardPile` 绝不打乱残余顶牌）。
   - `USE_ENCHANTMENT_ACTION('VISION_DISCARD_TOP')`：校验 `phase === 'PLAYER_TURN'`、当前玩家、`mandatoryDieResolved === true`、`!turnFlags.visionDiscardUsedThisTurn`、`player.crystals >= 5`、`drawPile.length >= 1` → 扣 5 水晶、弹出 `drawPile.pop()` 明置入 `discardPile`、标记已用、`markUndoUnsafe()`。

### 3.4 个人特殊能力标记（`SAT_01`–`SAT_12`）生命周期

在 `PlayerState` 新增：
```ts
export interface PlayerState {
  // ...既有字段
  /** 永久储备区容量扣减（来源：EK_09 干旱） */
  permanentReservePenalty: number;
  /** 开局随机暗抽的 3 枚候选能力标记（仅 PRELUDE_TOKEN_PICK 结束前非空，严格只对己方投影） */
  specialAbilityCandidates: SpecialAbilityTokenId[];
  /** 已选定的个人特殊能力标记 ID（公开阶段后全员可见） */
  specialAbilityTokenId: SpecialAbilityTokenId | null;
  /** 是否已翻面使用（SAT_05 永久为 false） */
  specialAbilityTokenUsed: boolean;
  /** 仅对己方可见的最近一次私密检视结果（如 #57 看牌库顶、SAT_11 看对手手牌），回合切换或确认后清理 */
  privatePeek: PrivatePeekRecord | null;
}
```

**全阶段流转**：
```mermaid
stateDiagram-v2
    [*] --> SETUP: 若启用一扩且开启能力标记<br/>从 SAT_01..12 随机不放回每人发 3 枚
    SETUP --> PRELUDE_DRAFT: 序章轮抽 / 构筑
    PRELUDE_DRAFT --> PRELUDE_SPLIT: 藏书分堆 (3+3+3 或 4+4+4)
    PRELUDE_SPLIT --> PRELUDE_TOKEN_PICK: 全员分堆完成
    PRELUDE_TOKEN_PICK --> ROUND_ROLL_DICE: 全员秘密锁定 1 枚<br/>同时翻面公开并移除未选标记
    ROUND_ROLL_DICE --> ROUND_PICK_DICE
    ROUND_PICK_DICE --> PLAYER_TURN: 结算强制骰面后<br/>可发 USE_SPECIAL_ABILITY_TOKEN
    PLAYER_TURN --> ROUND_END
    ROUND_END --> GAME_OVER: scoring.ts 结算翻面修正 / SAT_05(+3/手牌)
```

**12 枚标记校验与执行矩阵**：
| ID | 前置校验 | 核心执行逻辑 | 终局修正 |
| :--- | :--- | :--- | :---: |
| `SAT_01` | `drawPile + discardPile >= 1` | 抽 1 张 → `CORE_CHOOSE_CARDS_FROM_REVEAL(0..1)` | `-5` |
| `SAT_02` | `hand.length + inPlay.length >= 1` | `CHOOSE_DISCARD_HAND_CARD(allowSacrificeInPlay: true)`（触发齐拉之盾） | `+6` |
| `SAT_03` | 无（池空容错） | `CORE_CHOOSE_GAIN_ENERGY(count: 2)` | `-5` |
| `SAT_04` | `summoningGauge - 1 >= inPlay.length` | `changeSummoningGauge(-1)` | `+10` |
| `SAT_05` | **不可主动激活**（永久常时） | `scoring.ts` 判定将每张残余手牌由 `-5` 改为 `+3` | 常时 |
| `SAT_06` | 无 | `canTransmuteThisTurn = true`、`hasNonIoTransmuteSource = true`、`transmuteBonusFromAction += 1` | `0` |
| `SAT_07` | 无 | `changeCrystals(+12)` | `-6` |
| `SAT_08` | 储备区 + 水之护符水能量合计 `>= 4` | 优先/可选槽位弃置 4 枚水能量（不足需选槽时压入选槽中断，否则直接扣） | `+18` |
| `SAT_09` | 无 | `changeSummoningGauge(+2)`（上限 15） | `-5` |
| `SAT_10` | `absMonth + 2` 或 `absMonth - 2 >= 0` | 压入 `CHOOSE_TEMPORAL_SHIFT(validDeltas: [-2, 2].filter(...))`（复用 `#07` 换季/跨年/延迟终局逻辑） | `+3` |
| `SAT_11` | 无 | 将所有对手当前手牌写入 `player.privatePeek` 并发送 `PRIVATE_PEEK_CARDS`（仅本人可见） | `+9` |
| `SAT_12` | `drawPile + discardPile >= 1` | 补足并切出牌库顶最多 3 张 → `REORDER_TOP_DECK_CARDS`（复用 `#66`） | `0` |

### 3.5 回合前置骰子拦截层（#15 恶意之骰 + #64 坚定之骰）

`startActivePlayerTurn(ctx)` 改造逻辑：
1. 检查当前玩家场上是否有 **未横置的 `#15`（含渡鸦拟态）** 和/或 **任意 `#64 坚定之骰`（含渡鸦拟态，无需横置）**：
   - 若两者皆无 → 直接 `resolveMandatoryDieResources(ctx, player.id)`。
   - 若仅有 `#15` → 保持现有 `CONFIRM_DIE_OF_MALICE_BEFORE_DIE`（向后兼容全部旧单测！）。
   - 若存在 `#64`（无论是否同时有 `#15`）→ 压入 `CHOOSE_STEADFAST_DIE_OPTION`：
     - 选项包含：`KEEP_DIE`（正常结算季节骰）、`STEADFAST_GAUGE`（+1 召唤等级）、`STEADFAST_ENERGY`（获 1 任意能量）、`STEADFAST_TRANSMUTE`（本回合可晶化），以及若有未横置 `#15` 时额外提供 `REROLL_MALICE`（横置 `#15` 重掷 +2 水晶，重掷后**再次**压入 `CHOOSE_STEADFAST_DIE_OPTION` 让玩家根据新骰面继续决定！）。
2. 当玩家选择任意 `STEADFAST_*` 分支时：
   - 置 `player.turnFlags.steadfastDieUsed = true`、`player.turnFlags.mandatoryDieResolved = true`、`player.turnFlags.dieOfMaliceChecked = true`；
   - **完全跳过** `resolveMandatoryDieResources`（不拿骰面能量/水晶/晶化光环）；
   - `USE_DIE_STAR`、`USE_DIE_DRAW`、`USE_BONUS_ACTION('ENHANCED_DRAW')` 顶部统一增加校验：`if (player.turnFlags.steadfastDieUsed) return fail('DIE_ACTION_NOT_AVAILABLE', ...)`。
   - 若选择 `STEADFAST_TRANSMUTE`，同步置 `canTransmuteThisTurn = true` 且 `hasNonIoTransmuteSource = true`。

### 3.6 视野隔离投影与私密检视（`projector.ts`）

严格执行 **Reveal（全员公开）vs Peek（仅本人可见）**：
| 敏感数据域 | 本人视角 (`viewerId === ownerId`) | 对手 / 观战者视角 |
| :--- | :--- | :--- |
| `player.specialAbilityCandidates` | 完整 3 枚 ID 数组 | `null`（仅暴露 `specialAbilityCandidateCount: 3`） |
| `player.specialAbilityTokenId`（`PRELUDE_TOKEN_PICK` 期间） | 己方已锁定 ID | `null`（仅暴露 `tokenPickLockedByPlayer[pid]: boolean`） |
| `player.specialAbilityTokenId`（揭示后） | 完整 ID + `used` 状态 | 完整 ID + `used` 状态 |
| `board.visibleTopDeckCards`（仅 `EK_10`） | 牌库顶最多 2 张完整牌面 `[top, second]` | **同上，全员公开** |
| `player.privatePeek`（`#57` / `SAT_11`） | 完整 `PrivatePeekRecord` | `null` |
| `REORDER_TOP_DECK_CARDS`（`#66` / `SAT_12`） | `revealedCards` 完整牌面 | 仅保留 `revealedCardCount` |
| `CHOOSE_CARDS_FROM_REVEAL`（`#61 复活药剂`） | 弃牌顶 5 张完整牌面 | 仅保留 `revealedCardCount` |
| `RESOLVE_DECK_SEARCH_KEEP_OR_RETRY`（`#55` / `#58`） | 完整 `matchedCard` + `revealedTrail` | **完整公开**（官方规则为 Reveal！） |
| `PRIVATE_PEEK_CARDS` 领域事件 | 完整推送 | 剥离 `cards`（仅保留 `cardCount` 与 `source`） |

---

## 四、20 张力量卡牌分批实现规格（#51–#70）

遵循基础版 `batch2a..2d` / `batch4a..4c` 的成功实践，在 `packages/engine/src/cards/enchantedKingdom/` 下将 20 张一扩卡牌按依赖复杂度拆为 **4 个原子批次**：

### Batch EK-A：纯数值、储备修正与标准事件监听（6 张）
| ID | 卡牌 | 核心 Hook | 状态字段与关键裁定 |
| :-: | :--- | :--- | :--- |
| **56** | 梅索迪的魔灯 | `modifyReserveCapacityOffset(-1)` + `onEvent.ROUND_END(+3水晶)` | `flags.cannotEnterPlayViaOtherCards: true`：需在 `#09 圣杯`、`#24 梦境药水`、`#34 水晶球` 全部 `FREE_EFFECT` 入口拦截；入场立刻检查储备溢出 |
| **57** | 艾奥里斯雕像 | `modifyReserveCapacityOffset(-1)` + `onEvent.SEASON_CHANGED` | 换季压入二选一：A 获 1 任意能量；B `+2 水晶` 且将 `drawPile[last]` 写入 `player.privatePeek` + 发 `PRIVATE_PEEK_CARDS`（牌库空先洗混） |
| **51** | 阿戈斯之心 | `onEvent.CARD_ACTIVATED` + `onEvent.ROUND_END` | 仅当 `ev.playerId === self.ownerId` 且 `!turnFlags.heartOfArgosTriggeredIds.includes(self.instanceId)` 且 `self.storedEnergies.length === 0` 时从公共池置 1 土于本牌；轮末移入 `reserve` 并校验溢出（注意：轮末释放时回补不经过公共池，直接 `storedEnergies -> reserve`） |
| **52** | 丰饶号角 | `onEvent.ROUND_END` | 统计可用能量源（`reserve` + 有效水之护符）：若为空则空过；若仅 1 种来源可直接/弹窗弃 1 枚，弃 `'earth'` 时 `+5 水晶`（不触碰 `#35/#51/#53/#62` 冻结容器） |
| **59** | 伊奥的晶化器 | `onDieApplied` + `onEnergyTransmuted` + `onEvent.ROUND_END` | 在 `resolveMandatoryDieResources` 检查季节骰面 `face.crystals > 0`（且 `!steadfastDieUsed`）→ 置 `canTransmuteViaIoTransmuter = true`；在 `executeRegularTransmutation` 若 `!hasNonIoTransmuteSource && canTransmuteViaIoTransmuter` → 置 `card.metadata.ioTriggeredThisRound = true`；轮末每张标记为真的晶化器 `+2 水晶` 并清零（每张每轮限 1 次） |
| **67** | 阿戈斯之鹰 | `onSummon` + `onActivate`（尾置自献祭） | 入场 `+10 水晶`、`+1 召唤等级`；激活：遍历所有对手 `summoningGauge = max(0, g - 1)` 且 `+6 水晶`，随后经过齐拉之盾检查献祭自身 |

### Batch EK-B：独立容器、重排牌库、手牌重抽与弃牌堆操作（6 张）
| ID | 卡牌 | 核心 Hook | 状态字段与关键裁定 |
| :-: | :--- | :--- | :--- |
| **53** | 仙灵巨石 | `onEvent.ROUND_END` + `canActivate` + `onActivate` + `onLeavePlay` | 轮末可选放 `0` 或 `1` 枚 `reserve` 能量至 `self.storedEnergies`（冻结隔离）；激活要求 `storedEnergies.length >= 1`，选择 `>=1` 枚子集移回 `reserve` 并校验溢出；离场退回公共池 |
| **62** | 远古宝石 | `canActivate` + `onActivate` + `onEvent.GAME_END_SCORING` | `canActivate`：可用能量源（`reserve` + 水之护符）中存在任一元素 `>= 3`；激活选色并扣 3 枚（2 枚回公共池、1 枚锁入 `self.storedEnergies`）；终局 `storedEnergies.length >= 3` → `addEndGameBonus(+35)`，否则 `changeCrystals(-10)`（注意：官方文档规定不足 3 枚扣 10 水晶且受水晶最低 0 钳制，与 `scoring.ts` 水晶轨对齐！） |
| **66** | 奥术望远镜 | `canActivate` + `onActivate` | 前置 `owner.crystals >= 2` 且 `drawPile + discardPile >= 1`；扣 2 水晶，若 `drawPile.length < 3` 先重洗弃牌堆补足（保留原 `drawPile` 顶部顺序，将洗好的弃牌放到 `drawPile` 底部！），切出顶 3 张压入 `REORDER_TOP_DECK_CARDS` |
| **65** | 时光护符 | `onSummon` | 先压入 `CHOOSE_MULTI_DISCARD_FOR_REDRAW`，再在其上方压入 `CHOOSE_GAIN_ENERGY(2)`（LIFO 先选 2 能量，再勾选 `0..hand.length` 张手牌逐张经齐拉之盾弃置，最后抽 `X` 张入库触发 `EK_06`） |
| **60** | 再生王座 | `onSummon` | 若 `owner.hand.length === 0` 直接空过；否则压入 `CHOOSE_DISCARD_HAND_CARD(1)`，经齐拉之盾续体确认完成后：抽 1 牌入库 + `owner.bonusesUsed = Math.max(0, owner.bonusesUsed - 1)` |
| **61** | 复活药剂 | `canActivate` + `onActivate`（尾置自献祭） | `canActivate`：`discardPile.length >= 1`；激活时先从当前 `discardPile` 栈顶切出最多 5 张压入 `CHOOSE_CARDS_FROM_REVEAL(min: 1, max: 1, restDestination: 'DISCARD_BOTTOM')`，选 1 入手、余 4 置弃牌堆底（`discardPile.unshift(...)`），随后再经齐拉之盾检查献祭自身（确保自身绝不出现在 5 张候选中） |

### Batch EK-C：牌库检索、回手与群体/跨玩家交互（5 张）
| ID | 卡牌 | 核心 Hook | 状态字段与关键裁定 |
| :-: | :--- | :--- | :--- |
| **54** | 赛琳娜的法典 | `onSummon` | 筛选 `owner.inPlay`：`c.instanceId !== self.instanceId && c.cardId !== 54 && getCardDefinition(c.cardId).category === 'ITEM' && doesItemHaveEnergySummonCost(ctx, owner, c)`；无目标空过，有目标复用 `PLAYER_BOUNCE_ITEM`（弹回手牌后走 `addCardToHand` 触发 `EK_06`） |
| **55** | 伊什塔的卷轴 | `onSummon` | 共享 `DeckSearchResolver`：先选元素 `el ∈ {water,earth,fire,air}` → 逐张从 `drawPile.pop()` 公开翻牌（若翻空先重洗此前非本次翻出的弃牌堆，防止死循环）直至命中 `ITEM` 且其基础费用含该固定元素（`#31 元素护符` 费用非固定元素，按官方/BGA 不匹配）→ 第 1 次命中压入 `RESOLVE_DECK_SEARCH_KEEP_OR_RETRY`（留入手 / 弃并重选元素翻第 2 次）；第 2 次命中强制入手，所有翻出未留牌依次入弃牌堆 |
| **58** | 神仆捕捉器 | `onSummon` | 直接复用 `DeckSearchResolver`，匹配谓词 `category === 'FAMILIAR'`，无需选元素；第 1 次命中可留或重翻 1 次，第 2 次强制入手 |
| **69** | 阿戈斯守卫 | `onSummon` | 压入 `CHOOSE_CARD_MODE_OR_OPTION`：分支 A 全员（含自己）顺时针各从 `reserve` 弃 `min(4, reserve.length)` 能量（不足全弃、超过 4 枚由各玩家自选）；分支 B 全员（含自己）顺时针各弃 1 手牌（空手牌豁免，均经过各自齐拉之盾） |
| **70** | 鼠辈夜影 | `onSummon` | 费用 `{ 2: 2水晶, 3: 4水晶, 4: 6水晶 }`；按顺时针逆序压入（使栈顶按顺时针依次弹出）`CHOOSE_STEAL_ENERGY`，召唤者亲自从每位对手 `reserve` 选 `min(2, opp.reserve.length)` 枚移入己方 `reserve`；全部偷完后统一 `checkAndPushReserveOverflow` |

### Batch EK-D：三大架构核心卡收官（3 张）
| ID | 卡牌 | 核心 Hook | 状态字段与关键裁定 |
| :-: | :--- | :--- | :--- |
| **63** | 齐拉之盾 | `flags.isReplacementShield: true` | 驱动全引擎 `requestCardRemovalWithShieldCheck` 替代效应管线，完成全部 15+ 弃牌/献祭点全覆盖与药水黄金裁定 |
| **64** | 坚定之骰 | `PRE_DIE_RESOLUTION` 拦截层 | 与 `#15 恶意之骰` 协同工作，常时不横置（不触发 `#41 窃贼仙灵`），跳过全部季节骰动作并三选一 |
| **68** | 篡位者渡鸦 | `onSummon` + `getEffectiveCardId` + `CARD_LEFT_PLAY` | 过滤对手场上 `category === 'ITEM'` 且召唤者支付得起其费用（含 `#20` 减费、`EK_05` 加费、不含水蛭税或按官方规则核对：注——渡鸦支付对手魔器费用**不属于二次召唤**，因此仅付该魔器自身费用、不额外触发对手水蛭税与春神权杖！）；无合法可付目标则仅 1 火入场为白板；绑定后立刻执行目标卡 `onSummon` 并注册联动自毁 |

> **关键边界补充（`#66` / `SAT_12` 补牌洗混细节）**：
> 当 `drawPile.length` 为 `1` 或 `2`（不足 3 张）且 `discardPile.length > 0` 时，执行“检视牌库顶 3 张”绝不能把原有的 1–2 张牌库顶牌混进弃牌堆一起重洗！正确做法是：**先保留现有 `drawPile` 作为顶部，把 `discardPile` 单独洗混后拼接到 `drawPile` 底部（`drawPile = [...shuffledDiscard, ...drawPile]`）**，再取顶部 3 张重排！这对 `EK_10 命运视野` 尤为关键，保证已公开的牌库顶牌不会被意外洗走。

---

## 五、服务端与前端 UI/UX 交互设计

### 5.1 权威服务端（`apps/server`）
1. **`roomManager.ts`**：
   - `CREATE_ROOM` 直接使用扩展后的 `GameConfigSchema`，完整透传与 SQLite 持久化 `expansions`、`enchantmentMode`、`specifiedEnchantmentId`、`enableSpecialAbilityTokens`。
   - `LobbyRoomSummary` 与 `RoomPublicSnapshot` 透出扩展摘要（如 `hasEnchantedKingdom: boolean`、`enchantmentMode`、`enableSpecialAbilityTokens`），便于大厅列表与备战桌展示。
   - **安全 Undo 守卫**：所有一扩新增的随机抽牌/翻牌/偷看/跨玩家交互（`#55/#57/#58/#61/#66/#68/#69/#70`、`EK_10` 弃顶、`SAT_01/11/12`、`PRELUDE_TOKEN_PICK`）统一调用 `ctx.markUndoUnsafe()`。
2. **视野隔离零改动复用**：服务端已经全量经由 `projectStateForViewer` / `projectEventsForViewer` 下发快照与增量事件，只要 `packages/engine/src/core/projector.ts` 补齐 3.6 节规则，联机端即自动实现零泄露。

### 5.2 前端产品与 UI/UX 交互（`apps/web`）

#### 1. 开局配置与联机建房
- **`LocalMatchSetupModal.tsx` & `CreateRoomModal.tsx`**：
  - 增加「扩展包」选择区：**魔法王国（Enchanted Kingdom）** 开关（勾选后提示卡池 +40 张、公共能量池 20/色）。
  - 勾选一扩后展开两项子配置：
    - **全局结界**：`随机抽取（推荐）` / `指定结界`（下拉预览 10 张结界摘要）/ `关闭`。
    - **个人特殊能力标记**：`开启（3 选 1）` / `关闭`。
  - 在 `RoomTableCard.tsx` 与 `WaitingTableView.tsx` 展示紫色「魔法王国」扩展标签及结界/能力标记配置徽章。

#### 2. 序章界面升级（`PreludeStage.tsx`）
- **顶部结界横幅**：当本局存在全局结界时，序章全程置顶展示本局结界卡片与简明规则（尤其是 `EK_01`/`EK_02`/`EK_03` 的特殊序章提示），玩家可随时悬停阅读，并可在序章前先看到己方暗抽的 **3 枚候选特殊能力标记**（便于轮抽时围绕能力标记构筑套牌！——这完全符合官方规则「序章前每人暗抽 3 枚查看，序章后再 3 选 1」！）。
- **三种新序章模式适配**：
  - `EK_01 元素构筑`：与序章轮抽统一共用通用双区拖拽/点击选卡界面（SF-19），上方为待选构筑卡池、下方为吸底「已选牌库（X/9）」与实时魔器/神仆/声望统计，支持双向拖放、满 9 张卡面直换、一键补齐/清空错峰飞牌与全员锁定状态条，选满 9 张后确认锁定。
  - `EK_02 进阶体验`：轮抽进度条适配 `1/12 .. 12/12`，藏书分堆区动态扩展为 **4 + 4 + 4**（复用 SF-12 拖拽/点选与满列直换逻辑）。
  - `EK_03 自然选择`：首轮（11 弃 1）与终轮（10 弃 1）切换为警示红框「选择 1 张弃置」提示态，避免玩家误以为在选留牌。
- **全新阶段 `PRELUDE_TOKEN_PICK`（个人能力标记 3 选 1）**：
  - 居中呈现 3 枚精雕圆章（正面效果 + 背面终局 ± 声望预览，支持 hover 查看完整裁定），点击锁定 1 枚，左侧/顶部展示各玩家锁定进度；全员锁定后播放统一翻面揭晓提示，无缝切入第 1 轮掷骰。

#### 3. 牌桌主界面新增视觉元素（`GameBoard.tsx` / `PowerCard.tsx`）
- **桌面全局结界卡位**：置于顶栏或主桌面左侧固定徽章区，点击/悬停展开完整结界卡片；当 `EK_10 命运视野` 生效时，在右侧卡兜旁常驻展开「**牌库顶 2 张明置槽**」（标注“顶牌 / 次顶牌”），并在己方回合提供一键 `付 5 水晶弃顶牌` 按钮（含二次确认/可用态高亮）。
- **玩家面板特殊能力标记槽**：
  - 己方与对手面板均挂载 1 枚圆形能力徽章：正面显示图标与简述，己方满足使用条件时呈现金色可点击呼吸边框，点击弹出确认预览框（明确提示使用后翻面的终局 ± 声望分！）；使用后翻转呈暗金背面直接标示 `+10` / `-5` 等终局修正值；`SAT_05` 显示常时翠绿光环（`手牌 +3/张`）。
- **储备区缩减槽视觉反馈**：当玩家受 `#56/#57/EK_09` 影响容量减少时，在储备槽右侧渲染锁链/龟裂样式的 `-1` 禁用槽位并提示来源。
- **`PowerCard.tsx` 扩展角标**：
  - `#51 阿戈斯之心`：卡面角标显示暂存土能量（`0/1`）。
  - `#53 仙灵巨石`：卡面容器区展示冻结能量列表（区别于水之护符的冰蓝冻结样式）。
  - `#62 远古宝石`：卡面展示进度条 `X / 3`（达标显示金色 `+35`，未达标警示 `-10`）。
  - `#68 篡位者渡鸦`：卡面左上角叠加紫色渡鸦拟态徽章（显示「拟态：<原卡名>」），悬停时在 `CardHoverInspector` 同时展示渡鸦本体说明与被拟态魔器全文，并对场上原魔器加联动虚线/高亮提示。
- **第 5 项奖励行动**：`EK_08` 生效时在奖励行动栏动态增加「奥拉夫的知识（抽 1 牌）」，无缝复用 SF-9 二次确认弹窗。

#### 4. 新增中断弹窗与检视组件（`InterruptModalRouter.tsx`）
全部新弹窗统一包裹于 `PeekableModal`（继承 SF-5 侧边收纳看局能力）：
1. **齐拉之盾替代确认弹窗**（`CONFIRM_SHIELD_OF_ZIRA`）：清晰展示「即将失去的卡牌」vs「献祭齐拉之盾 +10 水晶」双选卡片，防止误点。
2. **坚定之骰 / 恶意之骰联合前置弹窗**（`CHOOSE_STEADFAST_DIE_OPTION`）：左侧展示当前 3D/2D 骰面详情，右侧列出保留骰子、恶意之骰重掷、坚定之骰三选一按钮。
3. **牌库检索翻牌流弹窗**（`RESOLVE_DECK_SEARCH_KEEP_OR_RETRY`）：展示本次翻出的弃牌序列 + 高亮命中牌，提供「收入手牌」与「弃置并重翻（最后 1 次，卷轴可选新元素）」。
4. **牌库顶 3 张重排弹窗**（`REORDER_TOP_DECK_CARDS`）：支持左右箭头/点击排序，清晰标注「第 1 张（下次抽到）→ 第 2 张 → 第 3 张」。
5. **篡位者渡鸦拟态选目标弹窗**（`CHOOSE_RAVEN_TARGET`）：列出所有对手魔器及实时计算出的附加召唤费用、可否支付状态与原卡效果预览。
6. **时光护符批量弃牌重抽弹窗**（`CHOOSE_MULTI_DISCARD_FOR_REDRAW`）：多选手牌勾选（允许选 0 张跳过）并实时预览「弃 X 抽 X」。
7. **鼠辈夜影偷能量弹窗**（`CHOOSE_STEAL_ENERGY`）：展示目标对手储备区能量，点击选择最多 2 枚。
8. **私密检视浮窗**（`PrivatePeekBanner` / Modal）：用于 `#57 艾奥里斯雕像` 看牌库顶 1 张与 `SAT_11` 偷看所有对手手牌（支持回合内随时再次展开查看，回合结束自动收起）。

#### 5. 文本、规则书与终局结算
- `apps/web/src/data/cardTexts.ts`：补齐 `#51`–`#70` 全部中文效果与裁定说明 + 新增 `ENCHANTMENT_TEXTS`（10 张）与 `SPECIAL_ABILITY_TOKEN_TEXTS`（12 枚）。
- `GameOverScreen.tsx`：分项明细表增加「能力标记修正」列（并兼容 `SAT_05` 手牌正分显示 `+3×N`）。
- `RulebookModal.tsx`：新增「扩展 1：魔法王国」独立标签页，介绍结界、特殊能力标记、齐拉之盾与渡鸦核心规则。

---

## 六、分阶段实施里程碑与原子任务拆分（E1-M1 ～ E1-M6）

```mermaid
flowchart LR
    E1M1["E1-M1: 数据底座与<br/>协议契约扩展<br/>(1天)"] --> E1M2["E1-M2: 引擎六大<br/>内核机制重构<br/>(3-4天)"]
    E1M2 --> E1M3["E1-M3: 10 结界 +<br/>12 能力标记闭环<br/>(2-3天)"]
    E1M3 --> E1M4["E1-M4: #51-70 四批<br/>卡牌与全量单测<br/>(4-5天)"]
    E1M4 --> E1M5["E1-M5: RandomBot 升级<br/>与 500 局 Fuzz 压测<br/>(1-2天)"]
    E1M5 --> E1M6["E1-M6: 联机服务端 +<br/>前端全链路 UI 交付<br/>(4-5天)"]
```

| 里程碑 | 核心目标 | 预估工期 | 关键验收标准（DoD） | 当前状态 |
| :--- | :--- | :---: | :--- | :---: |
| **E1-M1** | `game-data` 与 `protocol` 静态数据、配置、指令、事件全量落库 | 1 天 | `typecheck` 通过；静态数据单测覆盖 20 卡 × 2 = 40 张、10 结界、12 标记无重号；基础版既有测试 100% 全绿 | ✅ 已完成 |
| **E1-M2** | 引擎内核六大底座：`getEffectiveCardId`、齐拉之盾续体管线、`anyEnergyCost`、`addCardToHand`、`PRE_DIE_RESOLUTION`、动态池上限 20 与 `projector` 扩展 | 3–4 天 | 全部基础版测试零回归；渡鸦代理、齐拉之盾替代（含药水黄金裁定）、`anyEnergyCost`、`projector` 脱敏核心单测全绿 | ✅ 已完成 |
| **E1-M3** | 10 张全局结界（含 3 种序章模式）+ 12 枚个人能力标记（含 `PRELUDE_TOKEN_PICK`）全量实现 | 2–3 天 | 10 结界与 12 标记逐项单测全绿；`EK_01/02/03` 序章流转、`EK_05`×财富之手、`EK_09` 平局豁免、`SAT_05` 终局算分通过 | ✅ 已完成 |
| **E1-M4** | `#51`–`#70` 全部 20 张一扩力量牌分 4 批落地 + 高危跨卡交互测试矩阵 | 4–5 天 | 20 张卡牌逐卡单测 + 跨卡交互矩阵（渡鸦×水护符/魔典/恶意骰/离场、齐拉盾×全代价源、望远镜×洗牌）100% 通过 | ✅ 已完成 |
| **E1-M5** | `RandomBot` 全量适配 + 500 局一扩全特性 Fuzz 压测 + 确定性回放校验 | 1–2 天 | 2/3/4 人、随机结界 + 随机能力标记、100/140 张全卡池 500 局 Fuzz **0 崩溃、0 死锁、卡牌/能量池（20/色）守恒、投影零泄露** | ✅ 已完成 |
| **E1-M6** | 服务端建房/大厅适配 + 前端全量 UI/UX、中断弹窗、卡面角标、规则书与端到端联机验证 | 4–5 天 | 本地热座 / Bot 对战 / 联机开房全流程可玩；全部 10 结界、12 标记、20 张卡交互无阻断；全仓库测试、构建、浏览器点选与 Code Review 修复全部通过 | ✅ 已完成 |

### 详细原子任务清单

#### E1-M1：静态数据与协议契约（Task 1.1 – 1.2）
- **Task 1.1（`packages/game-data`）**：新增 `src/expansions/enchantedKingdom.ts`（`#51`–`#70`、`EK_01`–`EK_10`、`SAT_01`–`SAT_12`）；扩展 `types.ts`、`constants.ts` 与 `getCardDefinition()` 全局查找；补充 `enchanted-kingdom-data.spec.ts`。
- **Task 1.2（`packages/protocol`）**：扩展 `config.ts`、`commands.ts`、`events.ts`（`GameConfig` 扩展开关、动态 `SPLIT_LIBRARIES`、新 `GamePhase` / `Command` / `InterruptType` / `DomainEvent`）；补充 `protocol` Schema 单测。

#### E1-M2：引擎内核六大基础架构（Task 2.1 – 2.5）
- **Task 2.1**：全引擎引入 `getEnergyStockpileLimit(config)`（16 / 20）与 `getEffectiveCardId(card)` / `isSpendableEnergyContainerCard(card)`，清理全仓库硬编码 `16` 与 `card.cardId === 4/15/35`。
- **Task 2.2**：实现 `packages/engine/src/core/shieldOfZira.ts`（`requestCardRemovalWithShieldCheck` 与 Continuation 注册机制），改造现有 `#10/#23-#26/#35/#37/#39/#42` 接入替代检查（保持未启用一扩时零额外中断）。
- **Task 2.3**：升级 `cost.ts`（新增 `anyEnergyCost` 计算、减费优先级与自动选槽）与 `resources.ts`（统一 `addCardToHand()` 入口、`permanentReservePenalty` 接入 `getReserveCapacity()`、`#56 cannotEnterPlayViaOtherCards` 拦截进入 `#09/#24/#34`）。
- **Task 2.4**：重构 `reducer.ts` 回合前置骰子拦截层（支持 `#15` 与 `#64` 共存）及 `notifyCardLeftPlay()` 钩子（服务渡鸦联动自毁）。
- **Task 2.5**：升级 `projector.ts`（视野隔离支持 `specialAbilityCandidates`、`PRELUDE_TOKEN_PICK`、`visibleTopDeckCards`、`privatePeek`、`PRIVATE_PEEK_CARDS` 及公开检索流），并补充 `projector-ek.spec.ts`。

#### E1-M3：全局结界与个人特殊能力标记（Task 3.1 – 3.3）
- **Task 3.1**：实现 `packages/engine/src/expansions/enchantments.ts` —— 序章三大结界（`EK_01`/`EK_02`/`EK_03`）状态机与 `prelude.ts` 拆分，编写 `ek-prelude.spec.ts`。
- **Task 3.2**：实现锦标赛七大结界（`EK_04`–`EK_10`）逻辑与 `USE_ENCHANTMENT_ACTION`，编写 `ek-enchantments.spec.ts`。
- **Task 3.3**：实现 `packages/engine/src/expansions/specialAbilityTokens.ts` —— 开局暗抽 3 枚、`PRELUDE_TOKEN_PICK` 同步选择与揭示、`USE_SPECIAL_ABILITY_TOKEN` 12 枚能力实现、`scoring.ts` 终局修正（含 `SAT_05`），编写 `ek-tokens.spec.ts`。

#### E1-M4：20 张力量卡牌逐批落地（Task 4.1 – 4.4）
- **Task 4.1**：实现 `cards/enchantedKingdom/batchEkA.ts`（`#51, #52, #56, #57, #59, #67`）+ 逐卡单测。
- **Task 4.2**：实现 `cards/enchantedKingdom/batchEkB.ts`（`#53, #60, #61, #62, #65, #66`）+ 逐卡单测。
- **Task 4.3**：实现 `cards/enchantedKingdom/batchEkC.ts`（`#54, #55, #58, #69, #70`）+ 逐卡单测。
- **Task 4.4**：实现 `cards/enchantedKingdom/batchEkD.ts`（`#63, #64, #68`）+ 完整跨卡交互回归测试套件 `ek-interactions.spec.ts`。

#### E1-M5：Bot 与 Fuzz 稳定性验证（Task 5.1 – 5.2）
- **Task 5.1**：更新 `packages/engine/src/bot/randomBot.ts`（`getExpectedActorId` / `getCardSummonability` / `getCardActivatability` / `getLegalCommands` 完整支持一扩所有新阶段、指令、结界动作、能力标记与 8 种新中断）。
- **Task 5.2**：新增 `packages/engine/src/__tests__/fuzz-enchanted-kingdom.spec.ts`：覆盖 `MAGICIAN+EK` 与 `ARCHMAGE+EK`、2/3/4 人、全部 10 种结界与 12 种能力标记的 500 局随机压测 + 确定性重放校验 + 每步全视角视野隔离脱敏断言。

#### E1-M6：服务端与前端全链路交互（Task 6.1 – 6.5）
- **Task 6.1（`apps/server`）**：更新 `roomManager.ts` 与联机集成测试 `server.spec.ts`（一扩开房、结界/能力标记同步、`PRELUDE_TOKEN_PICK` 并发提交、视野隔离校验）。
- **Task 6.2（前端配置与数据）**：补齐 `apps/web/src/data/cardTexts.ts`（20 卡 + 10 结界 + 12 标记）；更新 `LocalMatchSetupModal.tsx`、`CreateRoomModal.tsx`、`RoomTableCard.tsx`、`WaitingTableView.tsx`、`gameStore.ts`。
- **Task 6.3（前端序章升级）**：更新 `PreludeStage.tsx`（结界展示、开局私密预览 3 枚候选标记、`EK_01` 18 选 9、`EK_02` 4+4+4 拖拽分堆、`EK_03` 弃 1 提示、`PRELUDE_TOKEN_PICK` 3 选 1 界面）。
- **Task 6.4（前端牌桌与卡面）**：更新 `GameBoard.tsx`、`PowerCard.tsx`、`CardHoverInspector.tsx`、`GameOverScreen.tsx`（常驻结界卡、`EK_10` 顶牌 2 槽与弃顶按钮、个人能力标记槽、储备缩减槽、`EK_08` 第 5 奖励行动、渡鸦拟态角标、终局算分明细）。
- **Task 6.5（前端中断弹窗与收尾）**：更新 `InterruptModalRouter.tsx`（8 种新中断弹窗 + 私密检视弹窗）与 `RulebookModal.tsx`；执行全仓库 `typecheck`、`vitest` 与 `build` 验收。

---

## 七、已确认并落地的产品与规则决策（已全部验收 ✅）

以下 4 项边界口径已全部按推荐方案定稿并完成代码实现与测试验证（分支 `feat/enchanted-kingdom`，全仓 `23 文件 / 169 用例` + `FUZZ_GAMES=500` 压测 + 浏览器端到端点选 + Code Review 17 项 Critical/High/Medium 缺陷修复均已通过）：

1. **学徒预设模式（`APPRENTICE`）与一扩的关系**：
   - **推荐方案**：`APPRENTICE` 为新手固定预设教学局，**禁止**同时勾选一扩；一扩支持与 **`MAGICIAN`（01–30 + 51–70，100 张）** 及 **`ARCHMAGE`（01–50 + 51–70，140 张）** 两种轮抽模式组合。
2. **房间配置粒度**：
   - **推荐方案**：开启一扩后，默认同时启用「随机全局结界 + 个人特殊能力标记」，同时在高级选项中允许房主/玩家单独切换结界模式（随机 / 指定某张 / 关闭）与关闭个人特殊能力标记，方便练习与调试。
3. **`#55 伊什塔的卷轴` 检索命中 `#31 元素护符` 的判定**：
   - **推荐方案**：遵循 BGA 与官方常见裁定，`#31 元素护符` 费用为动态自选而非固定单元素，**不视为**包含所宣告元素，卷轴翻到 `#31` 时跳过继续翻牌。
4. **`#59 伊奥的晶化器` 与常规晶化并存时的提示体验**：
   - **推荐方案**：严格遵守官方规则——若本回合已拥有常规晶化权（季节骰晶化光环 / 强化晶化 / `SAT_06` / 坚定之骰），则晶化不触发 `#59` 的轮末 +2 水晶；前端在晶化弹窗与卡面上给予明确状态提示（如绿色徽标「本回合晶化将触发伊奥的晶化器 +2 水晶」），避免玩家理解偏差。
