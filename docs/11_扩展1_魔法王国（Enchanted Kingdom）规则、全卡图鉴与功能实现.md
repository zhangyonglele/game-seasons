##### 《四季物语》（Seasons）扩展 1：魔法王国（Enchanted Kingdom）规则、全卡图鉴与功能实现
**文档定位** ：本文件完整收录《四季物语》第一部大型官方扩展 **Enchanted Kingdom（SEAS02，2013）** 的实体物料、规则扩展、20 种新力量牌（#51–#70，每种 2 张计 40 张）、10 张全局结界牌、12 枚个人特殊能力标记以及对应的网页版引擎功能实现规格。所有卡牌费用、声望分与裁定细则均经 **Libellud 官方规则书 PDF、RulesPal 网页原件、Board Game Arena (BGA) 全卡清单与日本 BGA Wiki/黑羽卡表** 多方交叉核验。
*   **卡牌类型** ：ITEM = 魔器（紫框）；FAMILIAR = 神仆（橙框）。
*   **触发类型** ：SUMMON = 入场触发；ONGOING = 常时生效；ACTIVATE = 主动横置激活；END_GAME = 终局触发。
*   **衔接文档** ：延续 `05_网页版复刻技术规格书` 状态机/中断栈、`09_基础版50张卡牌完整TypeScript静态配置表（cards.ts）` 数据结构，代码静态表定义统一归口至 `14_全扩展TypeScript静态配置表与引擎扩展接口（expansions.ts）`。

--------------------------------------------------------------------------------

###### 一、新增实体物料与基础版修订同步
1.  **力量卡牌** ：20 种 × 2 = **40 张**（#51–#70），可与基础版学徒池（01–30）或大法师池（01–50）混洗使用。
2.  **基础版勘误替代牌（已内置于基础版配置）** ：本扩展随盒附带修订版 #05 伊什塔的天平（2 水晶召唤；3 同色换 9 水晶）与 #43 神仆雕像（新增入场 +10 水晶），用于替换 2012 初印原版。
3.  **全局结界牌（Enchantment Cards）** ：共 **10 张**，序章开始前随机抽取 1 张（或房主/玩家协商指定 1 张）明置桌面，整局对所有玩家生效。
4.  **个人特殊能力标记（Special Ability Tokens）** ：共 **12 枚（Token 1–12）**。
    *   **分配流程** ：序章开始前每人随机暗抽 3 枚；序章结束后、锦标赛开始前每人秘密选择 1 枚嵌入个人面板（其余放回），**此时公开选定的标记**。
    *   **使用时机** ：整局仅可使用 **1 次**，必须在己方回合 **选完季节骰并结算完季节骰强制动作之后** 发动（不可跳过骰子直接用）。使用后翻面，背面数字标示终局额外加/减声望分。
    *   **不使用规则** ：整局可选择不发动，保留正面朝上，终局无正负分修正。
    *   **唯一特例（Token 5）** ：永久常时生效，**不翻面、不占使用动作**，终局每张残留手牌改为 **+3 声望**（替代 -5 声望）。
5.  **额外实体配件与状态映射** ：
    *   **起始玩家标记（First Player Token）** ：本扩展规定 **在序章开始前即决定初始起始玩家**（影响序章后同优先权结算，如《命运之路》的《命运捉弄》顺序）。
    *   **额外能量标记（16 枚，每色 +4）** ：启用本扩展时公共池每色上限可由 16 提升至 20（由 `GameConfig.energyStockpilePerElement` 控制）。
    *   **储备区缩减标记（7 枚）** ：挂载在 `player.decreasedReserveTokens: number`（区分临时来源如 #56/#57 与永久来源如结界 #9 干旱）。在 `getReserveCapacity()` 中每枚贡献 -1，且当导致容量低于当前储备数时立即压入 `DISCARD_EXCESS_ENERGY`。
    *   **渡鸦标记（2 枚）** ：记录 #68 篡位者渡鸦 与对手场上被拟态魔器之间的强绑定关系。
    *   **附魔魔典扩展板（2 块）** ：纯实体体验优化，对应 #18 附魔魔典 的 7→10 容量扩展（仍严格封顶 10）。
6.  **术语与弃牌堆强化规范** ：
    *   **弃牌堆顺序不可打乱** ：因 #61 复活药剂 与扩展 2 的 #79 古墓护符 强依赖弃牌堆顶顺序，引擎的 `board.discardPile` 必须严格保持 **LIFO 栈结构**（数组末尾为栈顶），每次弃置/献祭严格按结算顺序 push。
    *   **展示（Reveal）vs 检视（Look at）** ：Reveal 需向全体玩家广播卡面（如 #55/#58）；Look at 仅对当前玩家可见（如 #57/#61/#66），在 `projector.ts` 中严格区分脱敏策略。

--------------------------------------------------------------------------------

###### 二、魔法王国 20 张力量卡牌精确数值总览表（#51–#70）
| 全局ID | 扩展号 | 中文名 | 英文原名 | 类型 | 触发 | 精确召唤费用（2/3/4 人） | 声望分 | 核心效果摘要 |
| ------ | ------ | ------ | ------ | ------ | ------ | ------ | ------ | ------ |
| **51** | 1/20 | 阿戈斯之心 | Heart of Argos | 魔器 | 常时 | 2 土 | **7** | 每回合限 1 次：激活己方力量牌时置 1 土于本牌；轮末移入储备区 |
| **52** | 2/20 | 丰饶号角 | Horn of Plenty | 魔器 | 常时 | 1 水 1 土 | **4** | 轮末必须弃 1 枚能量（若有）；若弃的是土能量则得 5 水晶 |
| **53** | 3/20 | 仙灵巨石 | Fairy Monolith | 魔器 | 常时+激活 | 2 土 | **6** | 轮末可选放 1 储备能量于本牌；激活：从本牌取回 ≥1 枚回储备 |
| **54** | 4/20 | 赛琳娜的法典 | Selenia's Codex | 魔器 | 入场 | 1 水 1 风 | **6** | 将己方场上 1 张召唤费含 ≥1 能量的其他魔器收回手牌 |
| **55** | 5/20 | 伊什塔的卷轴 | Scroll of Ishtar | 魔器 | 入场 | 2 火 | **7** | 宣告 1 种元素，翻牌库直至出现含该元素费用的魔器；留或弃并限重翻 1 次 |
| **56** | 6/20 | 梅索迪的魔灯 | Mesodae's Lantern | 魔器 | 常时 | 3 水 3 风 | **24** | 禁止通过其他牌效果免费入场；储备上限 -1；轮末得 3 水晶 |
| **57** | 7/20 | 艾奥里斯雕像 | Statue of Eolis | 魔器 | 常时 | 1 水 1 土 1 火 | **6** | 储备上限 -1；每次换季二选一：得 1 任意能量；或 +2 水晶并看牌库顶 1 张 |
| **58** | 8/20 | 神仆捕捉器 | Familiar Catcher | 魔器 | 入场 | 1 火 1 风 | **7** | 翻牌库直至出现 1 张神仆；留或弃并限重翻 1 次 |
| **59** | 9/20 | 伊奥的晶化器 | Io's Transmuter | 魔器 | 常时 | 1 水 1 土 | **6** | 若所选季节骰产出水晶则本回合可晶化；借此晶化过则轮末 +2 水晶 |
| **60** | 10/20 | 再生王座 | Throne of Renewal | 魔器 | 入场 | 1 水 2 火 | **10** | 弃 1 手牌：抽 1 牌并将奖励轨后退 1 格（无手牌则全不触发） |
| **61** | 11/20 | 复活药剂 | Potion of Resurrection | 魔器 | 激活 | 1 土 1 火 | **0** | 献祭本牌：看弃牌堆顶 5 张，选 1 入手，其余置弃牌堆底 |
| **62** | 12/20 | 远古宝石 | Jewel of the Ancients | 魔器 | 激活+终局 | 2 火 | **10** | 激活：弃 3 同色能量，将其中 1 枚置本牌；终局 ≥3 枚 +35 水晶，否则 -10 水晶 |
| **63** | 13/20 | 齐拉之盾 | Shield of Zira | 魔器 | 常时 | 1 风 | **5** | 替代效应：即将弃牌或献祭牌时，可改献祭本牌并 +10 水晶 |
| **64** | 14/20 | 坚定之骰 | Steadfast Die | 魔器 | 常时 | 1 土 1 风 | **10** | 忽略所选季节骰全部动作，三选一：召唤等级 +1 / 得 1 能量 / 本回合可晶化 |
| **65** | 15/20 | 时光护符 | Amulet of Time | 魔器 | 入场 | 2 水 | **9** | 得 2 任意能量；弃置 X 张手牌（X ≥ 0）并抽 X 张牌 |
| **66** | 16/20 | 奥术望远镜 | Arcane Telescope | 魔器 | 激活 | 0（免费） | **8** | 付 2 水晶：看牌库顶 3 张并按任意顺序放回牌库顶 |
| **67** | 17/20 | 阿戈斯之鹰 | Argos Hawk | 神仆 | 入场+激活 | 1 土 1 风 | **4** | 入场：+10 水晶、召唤等级 +1；激活（献祭自身）：每位对手召唤等级 -1 且 +6 水晶 |
| **68** | 18/20 | 篡位者渡鸦 | Raven the Usurper | 神仆 | 入场+常时 | 1 火 | **2** | 置渡鸦标记于对手 1 魔器并额外付其费用：永久获得其效果（不含声望分）；原卡离场自毁 |
| **69** | 19/20 | 阿戈斯守卫 | Warden of Argos | 神仆 | 入场 | 1 风 | **6** | 二选一：全员弃 4 储备能量；或全员弃 1 手牌 |
| **70** | 20/20 | 鼠辈夜影 | Ratty Nightshade | 神仆 | 入场 | **2 / 4 / 6 水晶** | **8** | 从每位对手储备区自选偷取最多 2 枚能量放入己方储备 |

--------------------------------------------------------------------------------

###### 三、逐卡官方裁定与引擎代码实现备注（#51–#70）
###### 51. 阿戈斯之心 (Heart of Argos)
*   **监听钩子** ：`onEvent.CARD_ACTIVATED` + `onRoundEnd`。
*   **状态字段** ：`card.storedEnergies`（上限严格为 1，仅放 `'earth'`），配合 `turnFlags.heartOfArgosTriggeredIds: string[]`。
*   **核心裁定** ：
    1. 即使本回合激活了多张己方力量牌（如配合《龙魂》），每张《阿戈斯之心》每回合也只放 **1 枚** 土能量（若场上有 2 张阿戈斯之心，则各自独立触发 1 次）。
    2. 暂存于本牌上的土能量在轮末前 **不可被使用、也免疫其他牌的弃置/偷取**；轮末移入 `player.reserve` 时若溢出则触发 `DISCARD_EXCESS_ENERGY`。
    3. **时序协作** ：与《惊奇魔箱》《乞丐号角》《丰饶号角》同处 `onRoundEnd`，玩家可自由选择先移入土能量再结算丰饶号角/惊奇魔箱（压入 `RESOLVE_SIMULTANEOUS_TRIGGERS`）。

###### 52. 丰饶号角 (Horn of Plenty)
*   **监听钩子** ：`onRoundEnd`。
*   **核心裁定** ：
    1. 属于 **强制效果** ：只要玩家可用能量源（`player.reserve` 与 #04 水之护符）合计 ≥ 1 枚，轮末 **必须** 弃置 1 枚；若均为空则无事发生。
    2. 不可弃置 #35 贪婪坩埚、#53 仙灵巨石、#62 远古宝石、#77 永恒圣杯 上的冻结能量。
    3. 仅当弃置的是 `'earth'` 时 `owner.crystals += 5`。**跨扩展联动** ：冬季若场上同时有 #78 冬神权杖，弃置 `player.reserve` 中的任意元素均视作土能量，可触发 +5 水晶（水之护符上的非土能量不受冬神权杖影响）。

###### 53. 仙灵巨石 (Fairy Monolith)
*   **独立容器机制** ：`card.storedEnergies` 无存储上限，但在取回前 **完全冻结不可支付费用**，且 **不属于 `player.reserve`**（免疫梦境药水、生命药水、阿鲁斯的诅咒圣典、鼠辈夜影、灰脸路易斯、风元素、阿戈斯守卫，也不计入惊奇魔箱、乞丐号角、西迪特魔灯）。
*   **激活前置校验** ：`card.storedEnergies.length >= 1`；激活时压入 `CHOOSE_CARD_MODE_OR_OPTION` 选择取回的子集（数量 >= 1），移回 `player.reserve` 后立即做溢出校验。
*   **离场钩子** ：`onLeavePlay`（无论献祭或回手）直接将 `card.storedEnergies` 全部退回公共能量池。

###### 54. 赛琳娜的法典 (Selenia's Codex)
*   **入场筛选条件** ：遍历 `owner.inPlay`，合法目标必须同时满足：
    1. `c.category === 'ITEM'` 且 `c.instanceId !== self.instanceId`（不可回手自身；规则书英文原文为 `"Return a magic item... that is not a Selenia's Codex"`，应在校验器中排除 `c.cardId === 54`）；
    2. 目标魔器的 **实际召唤费** 包含 ≥ 1 枚能量（纯水晶牌如 #05/#22/#47/#85 与 0 费牌如 #07/#15/#35/#66/#71 常规下不合法；**特例** ：若全局结界为 `EK_05` 自然之灵，所有魔器召唤费均增加了 1 任意能量，此时场上所有其他魔器均合法！）。
*   **空场可召** ：无合法目标时仍可召唤本牌，入场效果空过。

###### 55. 伊什塔的卷轴 (Scroll of Ishtar)
*   **入场多步中断** ：
    1. 压入 `CHOOSE_CARD_MODE_OR_OPTION`：宣告 1 种元素 `targetElement ∈ {water, earth, fire, air}`（禁选水晶）。
    2. 从抽牌堆顶逐张公开展示（`CARD_REVEALED_FROM_DECK`）并暂存至弃牌缓冲，直至命中满足 `card.category === 'ITEM' && cardCostIncludesElement(card, targetElement)` 的牌（#31 元素护符 费用动态含四色，官方/BGA 视为不匹配特定固定元素或按配置注明；若牌库翻空先洗混此前弃牌堆，若全牌库无匹配则停止）。
    3. 压入 `RESOLVE_DECK_SEARCH_KEEP_OR_RETRY(attempt: 1)`：选【保留入手】则结束并将此前翻出的其他牌依次入弃牌堆；选【弃置并重翻】则将其也入弃牌堆，并重新选择 1 种元素（**允许更换元素**）执行第 2 次翻牌，**第 2 次命中的匹配魔器必须强制保留入手**。

###### 56. 梅索迪的魔灯 (Mesodae's Lantern)
*   **入场限制守卫** ：在所有 `source === 'FREE_EFFECT'` 入口（圣杯、水晶球、梦境药水、永恒圣杯等）的候选过滤中强制拦截 `card.flags?.cannotEnterPlayViaOtherCards === true`（若在圣杯/永恒圣杯 4 选 1 中翻出，仅能作为不可选项被弃置）。
*   **允许常规减费** ：支持 #20 财富之手 减免 1 能量费用（如 2水3风 或 3水2风）。
*   **常时效果** ：`modifyReserveCapacityOffset: () => -1`（入场立即检查储备溢出）；`onRoundEnd` → `owner.crystals += 3`。

###### 57. 艾奥里斯雕像 (Statue of Eolis)
*   **常时效果** ：`modifyReserveCapacityOffset: () => -1`。
*   **监听钩子** ：`onEvent.SEASON_CHANGED`（包含轮末自然换季及回合内《时光之靴》/Token 10 立即换季）。
*   **中断抉择** ：压入 `CHOOSE_CARD_MODE_OR_OPTION`：
    *   分支 A：压入 `CHOOSE_GAIN_ENERGY(1)`（**不可看牌库顶**）；
    *   分支 B：`owner.crystals += 2` 且仅对 owner 投影牌库顶 1 张牌（`PEEK_TOP_DECK`）。

###### 58. 神仆捕捉器 (Familiar Catcher)
*   **实现复用** ：与 #55 伊什塔的卷轴 共享 `DeckSearchResolver`，匹配谓词改为 `c.category === 'FAMILIAR'`，且无需前置宣告元素；第 1 次命中的神仆可留或弃并限重来 1 次，第 2 次命中强制入手。

###### 59. 伊奥的晶化器 (Io's Transmuter)
*   **监听钩子** ：`onDieApplied` + `onEvent.ENERGY_TRANSMUTED` + `onRoundEnd`。
*   **精确逻辑** ：
    1. 若本回合玩家所选季节骰（**不含** 通过其他牌或奖励拿的水晶）骰面包含 `crystals > 0`，则标记 `turnFlags.canTransmuteViaIoTransmuter = true` 并开放本回合晶化按钮。
    2. 当玩家在 **本回合没有通过季节骰晶化光环/光明之树/强化晶化奖励获得常规晶化权**、而是借助本牌执行了至少 1 次晶化操作时，在 `card.metadata.triggeredThisRound = true` 记账（若本回合已同时拥有季节骰晶化光环，玩家晶化时不额外依赖本牌，官方明确：**通过其他途径晶化不得分**；严格遵循官方裁定：“仅借用伊奥的晶化器晶化时轮末得固定 2 水晶，每轮限 1 次，非每枚 +2”）。
    3. 轮末 `onRoundEnd` 若标记为真则 `owner.crystals += 2` 并清零标记（若持有 #88 伊奥的爪牙 则被水晶锁拦截为 0）。

###### 60. 再生王座 (Throne of Renewal)
*   **精确前置判定** ：
```ts
if (owner.hand.length === 0) {
  // 官方明文裁定：无手牌可弃时，抽牌与回退奖励轨两项效果均不触发！
  return;
}
pushInterrupt('CHOOSE_DISCARD_HAND_CARD', {
  count: 1,
  onAfterDiscard: (ctx) => {
    drawCards(ctx, owner.id, 1, 'THRONE_OF_RENEWAL');
    owner.bonusUsedCount = Math.max(0, owner.bonusUsedCount - 1);
  },
});
```
*   **与齐拉之盾联动** ：若玩家弃手牌时选择改为献祭 #63 齐拉之盾，替代成立后依然视为完成了弃牌代价，正常抽 1 牌并回退奖励轨 1 格。

###### 61. 复活药剂 (Potion of Resurrection)
*   **激活流程** ：先触发献祭自身（可被 #63 齐拉之盾 替代；注意 **本牌不进入本次检视的 5 张候选**，引擎应在把本牌压入弃牌堆 **之前** 先切出原弃牌堆顶最多 5 张，再将本牌置入弃牌堆，避免看到自身！）。
*   **不足 5 张兼容** ：若弃牌堆仅有 1..4 张牌，展示全部并选 1 入手，剩余置弃牌堆底（0 张时不可激活或空过，建议校验原弃牌堆 ≥ 1 张才允许激活）。

###### 62. 远古宝石 (Jewel of the Ancients)
*   **激活逻辑** ：需从 `player.reserve` + #04 水之护符 中凑齐 3 枚 **同色** 能量：将其中 1 枚锁定存入 `card.storedEnergies`（免疫一切弃置/偷取且不可用），其余 2 枚弃回公共池。
*   **终局算分钩子（`onEvent.GAME_END_SCORING`）** ：
```ts
if (self.storedEnergies.length >= 3) {
  owner.crystals += 35;
} else {
  owner.crystals = Math.max(0, owner.crystals - 10); // 遵守基础版水晶轨不低于 0 下限
}
```

###### 63. 齐拉之盾 (Shield of Zira)
*   **架构级核心钩子（Replacement Effect）** ：
    *   在引擎所有原子函数 `discardCardFromHand(player, card, reason)` 与 `sacrificeCardInPlay(player, card, reason)` 入口处调用 `tryTriggerShieldOfZira()`。
    *   **覆盖范围** ：对手攻击（西拉斯、阿戈斯守卫）、全局结界（阿戈斯之拥、干旱、坠入虚空）、己方代价（再生王座、死灵短剑、龙之头骨、阿鲁斯的拟态、冬神权杖、**各类药水激活献祭自身**、阿戈斯之鹰、乌尔姆心灵牢笼）。
    *   **药水黄金裁定** ：当玩家激活药水（如生命药水、力量药水、远古药剂）触发“献祭自身”时，选择用齐拉之盾替代 → **先完整结算药水效果，再献祭齐拉之盾并 +10 水晶；原药水继续留在场上（处于横置状态，下轮重置后可再次使用！）**。
    *   **防止无限套娃** ：不可用同一张齐拉之盾替代齐拉之盾自身的献祭（若场上有 2 张齐拉之盾，按 BGA/官方逻辑单次事件不可连锁替代自身触发的替代献祭）。

###### 64. 坚定之骰 (Steadfast Die)
*   **回合前置窗口** ：与 #15 恶意之骰 及扩展 2 的命运骰同处 `PRE_DIE_RESOLUTION` 抉择层。在结算所选季节骰任何动作前，玩家可声明启用《坚定之骰》，**完全忽略季节骰全部符号**，三选一：
    1. `increaseSummoningGauge(owner, 1)`；
    2. `CHOOSE_GAIN_ENERGY(1)`；
    3. `owner.turnFlags.canTransmuteThisTurn = true`。
*   **常时非横置** ：本牌为 `ONGOING` 效果，**不需要横置激活**（不会触发对手的 #41 窃贼仙灵，也不受《龙魂》重置）。

###### 65. 时光护符 (Amulet of Time)
*   **入场两步** ：
    1. 压入 `CHOOSE_GAIN_ENERGY(2)`；
    2. 压入 `CHOOSE_MULTI_DISCARD_FOR_REDRAW`：允许勾选 `0..hand.length` 张手牌（X 可为 0），统一弃入弃牌堆后立刻抽 X 张牌。

###### 66. 奥术望远镜 (Arcane Telescope)
*   **激活前置** ：`owner.crystals >= 2` 且 `board.drawPile.length + board.discardPile.length >= 1`。
*   **结算** ：扣 2 水晶，若牌库不足 3 张先洗混弃牌堆补足，仅向 owner 展示顶部 3 张，压入 `REORDER_TOP_DECK_CARDS` 排好顺序放回牌库顶。

###### 67. 阿戈斯之鹰 (Argos Hawk)
*   **入场** ：`owner.crystals += 10` + `increaseSummoningGauge(owner, 1)`。
*   **激活** ：献祭本牌（可被齐拉之盾替代）→ 遍历所有对手：`opp.summoningGauge = Math.max(0, opp.summoningGauge - 1)` 且 `opp.crystals += 6`（同阿戈斯恶魔，减级导致超上限时不迫使对手献祭场上牌）。

###### 68. 篡位者渡鸦 (Raven the Usurper)
*   **引擎最具技巧的动态委托卡** ：
    *   **召唤校验** ：基础费为 1 火，**入场时** 必须选择一个对手场上的魔器（`category === 'ITEM'`）并立即支付该魔器的完整召唤费（按当前人数/动态规则计算；若选择 #31 元素护符 则走动态元素选择；若选择 #56 梅索迪的魔灯 正常付 3水3风；无合法可付目标时允许仅付 1 火入场无效果，有目标时压入 `CHOOSE_RAVEN_TARGET`）。
    *   **动态代理（Delegation）** ：
        *   绑定 `self.metadata.mimickedInstanceId = target.instanceId` 与 `self.metadata.mimickedCardId = target.cardId`。
        *   立即执行被拟态魔器的 `onSummon`（如拟态奥拉夫雕像立刻 +20 水晶）。
        *   引擎层所有常时、激活、终局钩子均通过 `resolveEffectiveCardId(instance)` 读取 `mimickedCardId`；但 **卡牌类别仍保留 `FAMILIAR`**（吃神仆雕像、破坏乌尔姆封印宝箱、可被缠绕草锁死！），且 **声望分永远取自身 2 分**（绝不复制被拟态牌的声望分）。
    *   **联动自毁** ：全局事件总线监听 `CARD_LEFT_PLAY(instanceId)`，一旦被拟态的原魔器离开对手战场（献祭/回手/转移），立即自动献祭渡鸦（若被齐拉之盾替代，渡鸦失去拟态标记变为无效果白板 2 分神仆）。

###### 69. 阿戈斯守卫 (Warden of Argos)
*   **入场抉择** ：压入 `CHOOSE_CARD_MODE_OR_OPTION`（**包括召唤者本人在内全员生效**）：
    *   选项 A：全员从 `reserve` 弃 4 能量（不足 4 枚全弃；独立容器免疫）；
    *   选项 B：全员从手牌弃 1 张牌（空手牌豁免；弃牌过程可触发各自的齐拉之盾）。

###### 70. 鼠辈夜影 (Ratty Nightshade)
*   **动态人数费用** ：`{ 2: { crystals: 2 }, 3: { crystals: 4 }, 4: { crystals: 6 } }`。
*   **入场结算** ：按顺时针依次对每位对手弹出偷取面板，从对手 `reserve` 中由召唤者亲自挑选 `min(2, opp.reserve.length)` 枚能量移入己方 `reserve`（不含对手独立容器）。全部对手偷完后统一检查己方储备溢出并压入 `DISCARD_EXCESS_ENERGY`。

--------------------------------------------------------------------------------

###### 四、10 张全局结界牌（Enchantments 1–10）功能实现规格
| 编号 | ID 标识 | 中文名 | 英文原名 | 作用阶段 | 引擎钩子与核心实现规则 |
| ------ | ------ | ------ | ------ | ------ | ------ |
| **1** | `EK_01_ELEMENTAL_CONSTRUCTION` | 元素构筑 | Elemental Construction | 序章 | 跳过传递轮抽：直接向每人发 **18 张** 牌，同步自选 9 张，其余洗回抽牌堆；分堆仍为 3+3+3。 |
| **2** | `EK_02_EXTENDED_EXPERIENCE` | 进阶体验 | Extended Experience | 序章 | 序章改为 **12 张轮抽**（12 轮顺时针传递），分堆改为 **4 + 4 + 4**。 |
| **3** | `EK_03_NATURAL_SELECTION` | 自然选择 | Natural Selection | 序章 | 每人发 **11 张**，第 1 轮选 1 张 **直接弃置**；余 10 张正常轮抽；轮抽满 10 张后各自再弃 1 张留 9 张分 3+3+3。 |
| **4** | `EK_04_ENTANGLING_ROOTS` | 纠缠之根 | Entangling Roots | 锦标赛 | `validator.ts` 校验：`source === 'HAND_NORMAL'` 时限制 `turnFlags.handNormalSummonsCount < 1`（圣杯/水晶球/梦境药水等 `FREE_EFFECT` 不受限）。 |
| **5** | `EK_05_NATURE_SPIRIT` | 自然之灵 | Nature Spirit | 锦标赛 | `CostCalculator` 对所有 `HAND_NORMAL` 召唤额外叠加 `{ anyEnergy: 1 }`（0 费及纯水晶牌同样需多付 1 能量；**可被《财富之手》减免**；使《赛琳娜的法典》对所有魔器生效）。 |
| **6** | `EK_06_ARGOS_EMBRACE` | 阿戈斯之拥 | Argos' Embrace | 锦标赛 | 监听 `CARD_ADDED_TO_HAND`（**排除跨年解锁藏书 II/III**）：每加入手牌 1 张（火护符抽 4 留 1 仅算 1 次）立即扣 5 水晶；若水晶 <= 4 则强制压栈弃 1 手牌或献祭 1 场上牌（若别无他牌则必须弃掉刚拿的这张）。 |
| **7** | `EK_07_IOS_BOUNTY` | 伊奥的恩赐 | Io's Bounty | 锦标赛 | `modifyTransmuteYield` 全局 +1 水晶/枚，与《伊奥的钱袋》及强化晶化奖励完全叠加。 |
| **8** | `EK_08_OLAFS_KNOWLEDGE` | 奥拉夫的知识 | Olaf's Knowledge | 锦标赛 | 解锁第 5 个奖励行动 `BONUS_DRAW_CARD`（抽 1 张牌，可留入手或立即弃置；总奖励上限仍为 3 次，扣分仍为 -5/-12/-20）。 |
| **9** | `EK_09_DROUGHT` | 干旱 | Drought | 锦标赛 | 监听 `SEASON_CHANGED` 且 `fromMonth <= 6 && toMonth >= 7` 且本年未触发过：若存在 **严格独占水晶第一** 的玩家（平局不触发），压栈令其二选一：献祭场上 1 牌，或 `permanentReservePenalty += 1`（无场上牌则强制减容量）。每年限触发 1 次。 |
| **10** | `EK_10_VISION_OF_DESTINY` | 命运视野 | Vision of Destiny | 锦标赛 | 抽牌堆顶 2 张始终正面明置（`drawPile[0]` 最远顶牌、`drawPile[1]` 次顶牌），全员可见；每人每回合结算季节骰后限 1 次 `PAY_5_DISCARD_VISIBLE_TOP`（需水晶 ≥ 5，弃掉顶牌并立即补翻第 2 张）。 |

--------------------------------------------------------------------------------

###### 五、12 枚个人特殊能力标记（Tokens 1–12）功能实现规格
| 编号 | 动作效果描述 | 终局声望修正 | 关键实现与边界校验 |
| ------ | ------ | ------ | ------ |
| **Token 1** | 抽 1 张力量牌，选择加入手牌或立即弃置 | **-5** | 复用 `CHOOSE_CARDS_FROM_REVEAL(keepOptional: true)` |
| **Token 2** | 弃置 1 张手牌或献祭 1 张场上牌 | **+6** | 需 `hand.length + inPlay.length >= 1`；可触发齐拉之盾 |
| **Token 3** | 从公共池自选获得 2 枚任意能量入储备 | **-5** | 压入 `CHOOSE_GAIN_ENERGY(2)`，触发溢出校验 |
| **Token 4** | 召唤等级 -1 | **+10** | 前置校验：`summoningGauge - 1 >= inPlay.length`（不可低于场上牌数！） |
| **Token 5** | **永久常时** ：终局每张残留手牌改为 **+3 声望**（替代 -5） | **常时不翻面** | `scoring.ts` 检查 `player.specialAbilityTokenId === 'SAT_05'`，将单张手牌系数由 -5 改为 +3 |
| **Token 6** | 本回合获得晶化权限，且本回合每晶化 1 枚能量额外 +1 水晶 | **0** | 设 `turnFlags.canTransmuteThisTurn = true` 与 `turnFlags.bonusTransmuteCrystalPerEnergy += 1` |
| **Token 7** | 立即获得 12 水晶 | **-6** | 受 #88 伊奥的爪牙 阻断；虽 -6 声望但换取高额前期流动水晶 |
| **Token 8** | 从储备区（或水之护符）弃置 4 枚水能量 | **+18** | 前置校验：可用水能量总数 ≥ 4 |
| **Token 9** | 召唤等级 +2 | **-5** | `increaseSummoningGauge(owner, 2)`（上限 15） |
| **Token 10** | 季节指示物前进或后退 2 格 | **+3** | 复用 `shiftSeasonMarker()`，支持立即触发换季效果与第 3 年末延迟终局 |
| **Token 11** | 偷看所有其他玩家的当前手牌 | **+9** | 仅向 owner 推送 `PRIVATE_OPPONENT_HANDS_PEEK` 事件，不暴露给第三方 |
| **Token 12** | 检视牌库顶 3 张牌并按任意顺序放回牌库顶 | **0** | 复用 #66 奥术望远镜 的 `REORDER_TOP_DECK_CARDS` 中断 |
