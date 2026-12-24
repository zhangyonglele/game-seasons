# 《四季物语》（Seasons）网页版复刻项目

基于 Libellud 经典桌游《四季物语》（Seasons, 2012 基础版 + 扩展 1《魔法王国》+ 扩展 2《命运之路》）的网页版复刻工程。采用 **确定性纯逻辑引擎 + 事件溯源 + 前后端同构 + SQLite (WAL) 零外部依赖持久化** 架构，支持本地热座、完整大法师轮抽、91 种全卡池（含双扩展结界/个人能力标记/命运之骰）、权威联机对战、轻账号与排行榜、断线重连与 AI 对手。

> 完整设计、规则与全卡文档请参阅 [**文档中心 (`docs/README.md`)**](./docs/README.md)。

---

## 整体分期与里程碑看板

项目按照 [《项目整体实现路线图》](./docs/10_项目整体实现路线图与逐步开发拆分规划.md) 拆分为 **三个大期 / 七个里程碑（M0–M6）**：

### 一期（Phase 1）：核心引擎底座 + 学徒版完整可玩 MVP（M0 – M3）
> **目标**：跑通从工程基建 → 确定性规则引擎 → 01–30 学徒牌全量脚本与单测 → 浏览器 16:9 本地热座完整可玩版。

- [x] **M0 — 工程基建与静态数据底座**
  - [x] Task 0.1：Monorepo 脚手架、严格 TypeScript 配置、Vitest 与代码规范
  - [x] Task 0.2：`packages/game-data`（常量/汇率表、01–50 静态卡表、4 套预设组、20 颗季节骰过渡版）
  - [x] Task 0.3：`packages/protocol`（`PlayerCommand`、`DomainEvent`、`GameConfig` 类型与 Zod Schema）
- [x] **M1 — 纯 TS 规则引擎内核（白板核心闭环）**
  - [x] Task 1.1：可序列化 Mulberry32 PRNG、`GameState` / `PlayerState` / `CardInstance` 状态定义
  - [x] Task 1.2：能量池（有限/无限）、容量计算器、晶化结算器与 4 项奖励行动
  - [x] Task 1.3：主 FSM 状态机与 `dispatch(state, cmd)` 纯函数管线
  - [x] Task 1.4：LIFO 中断响应栈调度器（`DISCARD_EXCESS_ENERGY` / `CHOOSE_GAIN_ENERGY` 等）
  - [x] Task 1.5：四段式费用管道 `CostCalculator`、顺时针事件总线与终局算分（含平局决胜）
- [x] **M2 — 学徒牌组（01–30）脚本与单测矩阵**
  - [x] Task 2.1：Batch 2A（7 张纯数值/终局/单一修饰器）+ 单测
  - [x] Task 2.2：Batch 2B（13 张常时/抽牌/减费/单人激活）+ 单测
  - [x] Task 2.3：Batch 2C（5 张独立容器/免费召唤/重掷拦截/时间操纵：#04/#07/#09/#15/#24）+ 单测
  - [x] Task 2.4：Batch 2D（5 张跨玩家中断与交互神仆：#10/#11/#12/#17/#21）+ 单测
  - [x] Task 2.5：`getLegalCommands` + `RandomBot` 100 局学徒池 Fuzz 压测
- [x] **M3 — Web 前端 MVP（本地热座可玩版）**
  - [x] Task 3.1：`apps/web`（React + Vite + Tailwind + Zustand）与 `LocalHotseatAdapter`
  - [x] Task 3.2：纯 CSS/SVG 视觉原子组件（图标、`PowerCard`、`SeasonDieView`）
  - [x] Task 3.3：16:9 四象限主桌面布局（顶部四季轮、左侧对手区、中央舞台、底部控制台）
  - [x] Task 3.4：`InterruptModalRouter` 强制中断弹窗、晶化计算器与热座传机隐私遮罩
  - [x] Task 3.5：回合结束防呆检查、结构化对局日志与终局结算大屏

### 支线特性（Side Features）：体验增强与新手上手
> **原则**：以体验升级与桌游仪式感为核心，默认不破坏核心规则引擎兼容性；如涉及可选交互阶段（如手动掷骰），通过默认关闭的 `GameConfig` 开关向后兼容全量既有单测与压测。

- [x] **SF-1 — 嵌入式新手引导与实时辅助系统**
  - [x] 交互式新手教学局（固定种子 `TUTORIAL_SEED = 7` + 9 步聚光高亮实操引导 + 中断弹窗自动退让）
  - [x] 对局内实时「新手助手」（`SmartCoachBanner`：结合规则引擎实时分析掷骰/选骰/召唤/激活/晶化/中断与目标区域高亮）
  - [x] 嵌入式图文《规则指南》弹窗（6 大分页 + 引擎直出四季晶化汇率表 + 终局算分与新手心法）
  - [x] 教学闭环与智能助手单元测试（`apps/web/src/tutorial/__tests__/tutorial.spec.ts`）
- [x] **SF-2 — 3D 实体质感季节骰与全景交互检视**
  - [x] Three.js (WebGL) 非均匀细分圆角倒角六面体与 6 面独立 PBR 树脂材质（`colorMap / bumpMap / roughnessMap` 动态雕刻贴图 + 工作室柔光反射）
  - [x] 单 WebGL 上下文共享渲染池（按需渲染零空转）与开轮/重掷 3D 翻滚弹跳落定动画
  - [x] 选骰舞台大骰直接拖拽 360° 预览 6 面（实时朝前面浮标 + 松手平滑复位防误选，轻点仍为选骰）
  - [x] `DieInspectModal` 3D 全景检视窗（点击任意小骰或大骰放大钮呼出，自由旋转 + 6 面快捷平滑切换与规则详析）
- [x] **SF-3 — 开局抽骰池仪式、胡桃木丝绒掷骰池与程序化桌面音效**
  - [x] 协议与引擎新增可选 `config.manualDiceRoll` 开关及 `ROLL_SEASON_DICE` 指令：开启时每轮正式停留在 `ROUND_ROLL_DICE` 等待本轮起始玩家（真人/Bot）亲手掷骰，同种子 PRNG 结果与自动掷骰完全一致且掷后不可撤销
  - [x] 开局「四季骰池抽取仪式」（`DiceArenaStage`）：依次揭晓冬/春/夏/秋从 5 颗实体骰中抽出的 `N+1` 颗本局专属 3D 骰子（其余标为封箱休眠），支持跳过与局内随时回看「本局骰池」
  - [x] 实体感「胡桃木边框 + 季节丝绒掷骰池」：支持按住蓄力摇骰（3D 高频翻滚 + 骰盅震动 + 蓄力条）松手抛掷、多段物理弹跳落盘与自然散落偏角、固定尺寸防抖动布局及池下选骰顺位仪轨条
  - [x] 时间骰观察阶段与全流程推进预览（`TimeDieAdvancePreview.tsx` + `timeTrackPreview.ts`）：选完骰子后保留 **5.2 秒** 观察与 12 格逐步跳格动画预览（支持悬停/检视自动暂停、手动暂停与随时一键进入），同步预告换季新晶化汇率、跨年解锁藏书 II/III 或第 3 年末终局；尾选悬停即时预告留作时间骰的推进效果，顶部时间轴与右上角浮层整轮常驻高亮途经格与落点
  - [x] 纯 Web Audio API 程序化桌面骰子音效（`diceSound.ts`）：零外部音频文件合成抽骰揭晓、摇骰轻碰、多骰抛落弹跳、选骰认领、时间骰钟摆回响与时间轨步进滴答音（支持一键静音）
- [x] **SF-4 — 实时联机大厅（四季酒馆）与具象化备战牌桌**
  - [x] 协议与权威服务端扩展（`LOBBY_SNAPSHOT` / `LOBBY_LIST_REQUEST` / `LOBBY_CHAT_SEND` / `LOBBY_CHAT_MESSAGE` / `AUTH_UPDATE_NICKNAME` 及 HTTP `GET /api/lobby`、`GET /api/rooms`）：实时广播全服活跃房间、在线玩家状态（大厅闲逛/备战中/对局中/观战中）与酒馆公屏聊天
  - [x] 零门槛「四季酒馆 · 联机大厅」（`OnlineLobbyScreen.tsx`）：进入即自动连入并实时展示在线人数与活跃牌桌，支持顶栏内联改名、按状态筛选与搜索、折叠式房号直达、自定义开桌弹窗（`CreateRoomModal.tsx`）与空厅一键开设 2 人标准桌
  - [x] 具象化宽幅牌桌卡片（`RoomTableCard.tsx`）：直观展示自定义桌名、房号、规则/棋钟徽章与四季配色席位格（房主皇冠/AI 标识/准备状态/可点击直接入座空位），支持密码房卡内展开解锁与一键入座/观战
  - [x] 右侧「在线法师名录」与「酒馆约战公屏」：实时查看全部在线玩家及所在牌桌（点击备战/对局中的玩家可直达对应房间），并可在大厅公屏喊话约战
  - [x] 具象化丝绒备战牌桌（`WaitingTableView.tsx`）：冬/春/夏/秋主题席位卡片、空位一键召唤 AI 傀儡、一键复制房号与邀请链接，以及牌桌聊天/在线法师双标签切换
- [x] **SF-5 — 二级悬浮决策弹窗侧边滑动收纳与观察战局**
  - [x] 统一可暂隐悬浮壳组件（`PeekableModal.tsx`）：支持顶栏「观察战局」按钮、按住顶栏向右滑动收起、点击空白遮罩区域与快捷键 `V` 四种方式将弹窗平滑滑入右侧边缘收纳浮标，收起期间组件保持挂载完整保留已选进度（元素/卡牌/分配状态），点击或向左拖出浮标即时恢复
  - [x] 全量二级悬浮页面覆盖：已接入全部强制中断弹窗（`InterruptModalRouter.tsx`，涵盖拿元素标记、能量溢出弃置、亮牌选卡、卡牌效果分支/目标选择、献祭/收回与多常时排序等）、晶化计算器（`TransmuteModal.tsx`）、元素转换（`ExchangeEnergyModal.tsx`）、元素护符动态费（`ElementalAmuletModal.tsx`）、藏书 II/III 检视、回合结束防呆提醒与终局结算大屏（`GameOverScreen.tsx`）
  - [x] 强制/可选分级保护与桌面联动（`GameBoard.tsx`）：强制中断弹窗不提供关闭按钮仅允许暂隐观察且保持回合动作锁与新中断自动展开；可选动作弹窗支持侧边快捷 `✕` 关闭与观察期误触拦截提示；收起期间自动解锁手牌浮出预览、全场/对手卡牌悬停详析、3D 骰子检视与藏书 II/III 查阅，并支持多浮标竖向防重叠堆叠
- [x] **SF-6 — 联机玩家实时网络延迟（Ping/RTT）检测与展示**
  - [x] 协议与权威服务端扩展（`packages/protocol` + `apps/server`）：`PING` 新增可选 `rttMs` 上报，`RoomSeat` 与 `LobbyPlayerPresence` 携带实时 `latencyMs`，服务端以轻量级 `PLAYER_LATENCIES` 广播同步给同桌与大厅订阅者（限频防刷、离线自动清除、AI 傀儡不展示）
  - [x] 前端心跳测速与同步（`WebSocketAdapter.ts` + `gameStore.ts`）：建连首包快速测速 + 每 4 秒基于单调时钟计算 RTT，首测后即时上报并维护 `myLatencyMs` 与 `playerLatencies`
  - [x] 联机玩家名称下方实时展示（`PlayerLatencyBadge.tsx`）：四格信号柱 + 毫秒数并按延迟四档着色（`<80ms` 绿 / `<160ms` 黄 / `<300ms` 橙 / `>=300ms` 红，掉线显示 `已掉线`），覆盖联机对战对手栏与己方控制台、序章轮抽/分堆状态条、备战房间席位及联机大厅在线名录与牌桌卡片（本地模式与 AI 不显示）
- [x] **SF-7 — 侧边竖装奥术卡兜、抽牌飞行音效与手牌悬浮浮出预览**
  - [x] 桌面右侧「竖装奥术卡兜与暗置弃牌槽」（`CardDeckPouch.tsx` + `CardBackView.tsx`）：随季节与牌库余量动态渲染立体叠层卡缘，骰面带 🃏 时顶张牌微探发光并支持直接点击抽牌或触发强化抽牌
  - [x] 全链路抽牌/翻面/弃牌飞行动画与纸牌音效（`CardDrawFlightLayer.tsx` + `useCardDrawAnimations.ts` + `cardSound.ts`）：覆盖普通抽牌、亮牌选卡（火之护符/强化抽牌/圣杯/水晶球/娜莉亚分牌）从卡兜抽出、3D 翻面及飞入手牌/弃牌袋的物理轨迹与 Web Audio 程序化纸牌音效
  - [x] 手牌悬停浮出预览（`HandCardTray.tsx` + `PowerCard.tsx`）：指针选中手牌平滑上浮放大检视，弹窗展开期间自动退让防遮挡，收起观察战局时自动解锁
- [x] **SF-8 — 本轮玩家行动位次展示与序章藏书分堆联机同步加固**
  - [x] 顺时针执行位次计算与可视化组件（`turnOrder.ts` + `TurnOrderBar.tsx` + `turnOrder.spec.ts`）：按引擎 `firstPlayerIndex` 顺时针顺序在主桌面顶部展示 `#1先手 → #2 → … → #n` 全员位次条与实时状态（已行动/行动中/待行动/中断响应中/下轮先手），并在对手卡片、己方控制台与序章轮抽/分堆状态条统一挂载位次徽章
  - [x] 序章三年藏书分堆联机同步防重置（`preludeSplit.ts` + `PreludeStage.tsx` + `preludeSplit.spec.ts`）：基于待分堆卡牌稳定签名触发本地分堆初始化，修复多人联机时其他玩家锁定藏书推送全量状态导致未提交玩家已选分堆被重置的问题；已提交玩家等待期间直接渲染权威状态中的已锁定藏书，避免看板清空
- [x] **SF-9 — 奖励行动二次确认与激活态全链路视觉反馈**
  - [x] 全部 4 项奖励行动确认与罚分/收益预览（`BonusActionConfirmModal.tsx` + `ExchangeEnergyModal.tsx` + `bonusActions.ts`）：点击「强化晶化」「召唤等级 +1」「强化抽牌」（含底部面板与奥术卡兜入口）弹出可暂隐观察的确认弹窗，展示 3 格奖励槽消耗、终局扣分变化（`-0 → -5 → -12 → -20`）及当季晶化单价/召唤上限/不可撤销实时预览；「元素转换」弹窗同步补齐奖励扣分预览
  - [x] 激活即时反馈与常驻视觉提示（`GameBoard.tsx` + `GameLogDrawer.tsx` + `index.css`）：基于新增 `BONUS_ACTION_USED` 事件在本地与联机统一触发顶部主题反馈横幅与受影响区域脉冲动效（撤销自动清理）；强化晶化激活后在按钮（`已激活+N`）、战场状态条、右下角晶化按钮（`+N/枚`）、顶栏汇率徽章（`强化+N`）及对手卡片同步常驻高亮，并补充「已激活强化晶化却未晶化」回合结束防呆提醒与中文日志格式化
  - [x] 奖励行动纯函数单元测试（`apps/web/src/utils/__tests__/bonusActions.spec.ts`）
- [x] **SF-10 — 能量晶化转化动效与卡牌召唤上场动效**
  - [x] 能量晶化三阶段 60fps 炼金动效（`TransmuteVfxLayer.tsx`）：被晶化元素（水/土/火/风）从储备槽或水之护符容器起飞螺旋汇聚至六芒炼金晶化阵 → 阵心坍缩爆闪并凝结为多面体紫晶（区分常规晶化、强化晶化、`#05 伊什塔尔天平` 与 `#26 生命药水`）→ 紫晶碎片扇形裂变飞入水晶计数徽章，撞击瞬间触发徽章弹跳脉冲与防裁切 `+N` 浮字，同步支持对手侧边紧凑晶化轨迹
  - [x] 卡牌召唤上场动效与能量注阵（`CardSummonFlightLayer.tsx`）：支持己方手牌（含浮出放大态与 `#31 元素护符`）及免费特效（圣杯/梦境药水/水晶球）起飞坐标预捕获、3D 弧线俯冲落位、战场隐形占位防重影与落阵余辉；按**魔器（紫罗兰奥术法阵）**与**神仆（炽金橙焰法阵）**区分视觉，并同步将支付的费用元素能量从储备槽引流注阵；对手召唤卡牌时先划出高亮展示再缩入缩略战场
  - [x] 领域事件解析、编排 Hook 与程序化音效（`gameVfxEvents.ts` + `useGameVfxAnimations.ts` + `vfxSound.ts` + `gameVfxEvents.spec.ts`）：统一基于增量领域日志（`ENERGY_TRANSMUTED` / `CARD_SUMMONED` / `SUMMON_COST_CARD_*`）驱动本地热座、Bot 与联机同步动效，撤销/换视角自动清理，并合成元素汇聚、紫晶爆闪、五声音阶入账叮咚及魔器/神仆区分音色的召唤音效
- [x] **SF-11 — 季节骰选骰与资源获取动效、时间骰封存防跳变及左侧纵置顺位轨**
  - [x] 选骰 3D 飞入动效（`DiePickFlightLayer.tsx` + `DiceArenaStage.tsx`）：点击或对手/Bot 认领季节骰（`DIE_PICKED`）时，丝绒盘原位触发季节光爆与星屑，真实 3D 季节骰伴随流光拖尾与认领浮标划弧飞入个人/对手骰槽，槽位落地前隐形占位防重影，落座瞬间触发冲击波、弹性发光（`die-pick-land`）及树脂落槽音效（`playDiePickLand`）
  - [x] 季节骰资源获取动效与音效（`DiceResourceVfxLayer.tsx` + `vfxSound.ts`）：覆盖回合初强制结算的能量与水晶（`SEASON_DIE_*` 合并同骰联合爆发）及主动点击召唤星辰（`SEASON_DIE_STAR_*`）；骰面发光弹出收益浮标，元素球带属性光尾高抛飞入对应储备槽并触发逐槽点亮与 `+N` 浮字、紫晶碎片飞入水晶徽章弹跳、炽金星辰飞入召唤等级条触发 `★ +1` 脉冲；同时在「时间骰封存预览」与「热座隐私遮罩」期间自动暂存，待切入桌面瞬间播放不漏看
  - [x] 时间骰封存零重摇修复与主区左侧纵置顺位轨（`GameBoard.tsx` + `TurnOrderBar.tsx`）：在渲染期同步推导 `effectiveTimeDieSealBeat`，彻底解决全员选完骰时 `DiceArenaStage` 闪烁卸载重挂载导致骰子重摇一遍的跳变问题；将阶段徽标与本轮顺位改为纵置侧栏（`orientation="vertical"`）置于主桌面左侧与右侧奥术卡兜对称，并将本轮时间骰与战场标题同行，显著释放主桌面垂直空间
- [x] **SF-12 — 序章开局选卡动效与三年藏书指针拖拽分堆**
  - [x] 序章 9 选 9 轮抽全流程卡牌动效与音效（`PreludeCardVfxLayer.tsx` + `preludeVfx.ts` + `cardSound.ts`）：首轮发牌与顺时针接包采用 `CardBackView` 错峰扇形飞入 + 3D 翻面揭晓与星辉流光；锁牌等待他人期间展示金色奥术封印与「✦ 已锁定 · 等待传包」印章；全员锁定后选中卡牌携魔器/神仆光晕弧线飞入已选牌库（抽屉折叠时自动飞向抽屉锚点），其余牌包同步翻背合拢顺时针滑出并弹出传包流光横幅，同步配套 `playCardSelectTick` / `playCardDealFlutter` / `playCardDraftLock` / `playCardPackPass` 程序化音效
  - [x] 三年藏书 3+3+3 分堆弧线飞行与指针拖拽交互（`PreludeStage.tsx` + `preludeSplit.ts` + `index.css`）：切入分堆时 9 张卡牌错峰弹入并对自动收入的第 9 张牌展示微光印记；完整保留按钮、点击与键盘 `1 / 2 / 3 / 0` 操作的同时，新增 6px 阈值防误触的 60fps 跟手指针拖拽（横向惯性倾角 + 年份光晕 + 落点高亮），支持待分配 ↔ 第 1/2/3 年全方向拖放、满 `3 / 3` 列拖至目标卡面直接互换位置、满配时顶部无抖动悬浮回退投放区，以及松手按距离自适应滑入目标槽与单列满 3 翠绿完成脉冲
  - [x] 序章动效规划与拖放互换单元测试（`preludeVfx.spec.ts` + `preludeSplit.spec.ts`）
- [x] **SF-13 — 四季迭代与跨年氛围转场动效及音效**
  - [x] 全局四季轮转与跨年氛围转场浮层（`SeasonTransitionVfxLayer.tsx` + `index.css`）：换季/跨年时在非阻塞顶层展示无虚化、清晰锐利的悬浮四季年轮徽章（内置 4 象限年轮罗盘按正向顺时针 / `#07 时光之靴` 回溯逆时针旋转停靠 12 点指针），同步铺展全屏季节光幕、边缘微光与 26 枚冬雪/春瓣/夏萤/秋枫专属粒子，并直出当季新晶化汇率（高亮 3 水晶元素）与第 2/3 年藏书解锁提示（普通换季 3.8s / 跨年 4.6s，支持 `prefers-reduced-motion` 降级）
  - [x] 桌面背景平滑渐变交叉淡入淡出与顶栏联动反馈（`GameBoard.tsx`）：改用 4 层季节氛围渐变叠层做 1000ms `opacity` 交叉淡入淡出，消除原本 CSS 渐变切换的生硬跳变；换季/跳格时顶栏年份徽章、季节轮次徽章、12 格时间轴新季波浪与当前格跳动、当季晶化汇率条同步脉冲提醒
  - [x] 增量事件解析、热座防漏播与四季程序化音效（`gameVfxEvents.ts` + `useGameVfxAnimations.ts` + `vfxSound.ts` + `gameVfxEvents.spec.ts`）：解析 `SEASON_TRACK_MOVED` / `SEASON_CHANGED` / `YEAR_CHANGED`（自动合并跨季跨年并兼容中断拆分、终局跳过、撤销清理与热座隐私遮罩暂存续播），新增 `playSeasonTransitionSound` 依四季调式合成风息与风铃和弦及跨年礼钟共鸣，补充 4 条专项单元测试
- [x] **SF-14 — 游戏首页布局重构与本地对战配置弹窗**
  - [x] 左右分栏首页架构（`HomeSetupScreen.tsx` + `HomeShowcasePanel.tsx`）：重构游戏首页为左侧标题与主入口选单（新手教学、本地对战、联机大厅、规则指南）、右侧可切换的规则简介与玩法模式展示面板，层次更清晰、首屏零拥挤
  - [x] 独立本地对战配置弹窗（`LocalMatchSetupModal.tsx`）：将人数、难度卡池、Bot 席位、BGA 平衡勘误、能量池与掷骰仪式等参数收敛至独立配置弹窗，缩短开局路径并保持首页简洁
- [x] **SF-15 — 能量转化/移除与卡牌水晶消耗/汲取特效，及客户端 VFX 零重排性能优化**
  - [x] 全场景资源流向动效浮层与程序化音效（`ResourceEffectVfxLayer.tsx` + `gameVfxEvents.ts` + `useGameVfxAnimations.ts` + `vfxSound.ts` + `TransmuteVfxLayer.tsx` + `GameBoard.tsx` + `GameLogDrawer.tsx`）：补齐能量转化/容器转移（奖励元素转换 2 换 2、`#47 四季之镜`、`#40 风元素`、`#35 贪婪坩埚` 装填/引爆）、能量移除/清库（溢出弃置、`#16 毁灭者凯恩`、`#24 梦境药水`、`#32 光明之树`、`#34 水晶球`、`#42 诅咒圣典`、`#50 诅咒之魂`、容器离场清空）与水晶消耗/攻击/诅咒/汲取/卡牌直得（`#33 奥术水蛭` 税费、`#11 菲格里姆`、`#16 凯恩`、`#39 提图斯`、`#41 窃贼仙灵`、`#49 夜影西德`、`#50 诅咒之魂`、召唤水晶费及卡牌直得水晶），新增绯红受击 `-N` 水晶脉冲、储备流失红闪与 5 组 Web Audio 音效；补充 `ENERGY_LOST` 对局日志与 4 条专项解析单测
  - [x] 客户端 VFX 零视觉损性能优化（`vfxRuntime.ts` + `vfxRuntime.spec.ts` + 全 8 个特效浮层 + `index.css` + 棋盘核心组件）：建立共享单 RAF 帧调度器（`subscribeVfxFrame`）与 `scroll`/`resize` 脏标记驱动的锚点矩形缓存器（`createAnchorTracker`），将全部 7 层 RAF 动效稳态期间的 `querySelector`/`getBoundingClientRect` 降至 0 次/帧；将 6 组常驻呼吸光效改为静态阴影 + GPU 合成 `opacity` 动画，移除移动胶囊 `backdrop-blur`、冗余 `blur` 与 26 路并发粒子 `drop-shadow`，共享多面体水晶 SVG 渐变 `<defs>`，并对全部特效浮层与 `PowerCard` / `HandCardTray` / `DiceArenaStage` 等高频组件补充 `React.memo` 与稳定回调引用
- [x] **SF-16 — 选骰/掷骰阶段骰池侧边收纳与己方战场实时查看**
  - [x] 骰池侧边停靠面板（`DiceArenaDock.tsx` + `DiceArenaStage.tsx`）：在丝绒掷骰池右上角新增「收起看战场」按钮（同步支持快捷键 `V` 切换与侧栏向左拖出），无论在自己选骰、观察他人选骰、等待掷骰还是时间骰封存节拍均可将骰池平滑收至战场右侧（奥术卡兜左侧），实时同步当前行动玩家、剩余未选骰数、每颗骰面图标（元素/水晶/★/🃏/◯/时间点数）、已选归属与顺位条，轮到本人选骰/掷骰时高亮提醒，时间骰封存态支持侧边预览落点与一键进入回合
  - [x] 中央舞台双层平滑切换与动效/状态协同（`GameBoard.tsx`）：收起期间保持 `DiceArenaStage` 挂载以保留 3D 骰子与倒计时零重摇，完整显露己方战场并支持悬停放大检视场上卡牌；停靠栏无缝接管 `data-tray-die-id` 锚点使对手选骰 3D 飞骰自然从侧边骰池起飞，与「藏书 II/III」、规则书、3D 检视弹窗协调快捷键优先级，并在进入个人回合或热座切换视角时自动复位展开态
- [x] **SF-17 — 序章轮抽阶段指针拖拽选卡与已选牌库暂放/放回交互**
  - [x] 轮抽拖拽暂放与双向放回逻辑（`preludeDraft.ts` + `preludeDraft.spec.ts` + `PreludeStage.tsx`）：完整保留原有点击选牌的同时，支持将当前轮抽包卡牌直接拖入下方「已选牌库」暂放（折叠态可自动展开），并实时预览魔器/神仆数量与牌面总声望增量；支持拖回轮抽包、点击暂选牌或「放回牌包」按钮退回、拖入新牌自动替换旧暂选牌，确认锁牌后原地保留封印并在进轮时原位落定亮光（`EK_03` 弃牌步自动禁用防误操作）
  - [x] 双向缩放飞行过渡动效（`PreludeCardVfxLayer.tsx`）：新增 `DRAFT_STAGE_MOVE` 飞行类型，在轮抽包大卡与已选牌库紧凑卡槽之间平滑缩放弧线落槽与无效区弹回
- [x] **SF-18 — 时间骰封存推进预览右侧并排自适应布局**
  - [x] 掷骰池与推进预览左右并排布局（`DiceArenaStage.tsx` + `TimeDieAdvancePreview.tsx`）：基于 CSS 容器查询（`@container`），当中央主桌面舞台宽度 `≥ 880px` 且进入时间骰封存期时，将「轮末时间推进预览」面板直接并排展示在胡桃木丝绒掷骰池右侧空白区并与骰池等高贴合，无需手动滚动主游戏面板即可一屏查看 3D 时间骰与 12 格推进路线；保持掷骰池 DOM 位次稳定零重挂载 3D 骰子，并同步自适应底部方位提示（右侧/下方）
  - [x] 预览面板双形态容器自适应（`TimeDieAdvancePreview.tsx`）：侧栏窄形态（`< 640px`）自动切换为 2×2 四季时间轨、精简路线摘要与下季汇率单行速览及拉伸操作按钮；窄屏容器回落至掷骰池下方（`≥ 640px`）时自动恢复 1×4 宽幅横排布局
- [x] **SF-19 — 序章通用拖拽选卡界面统一（合并扩展 1《元素构筑》18 选 9）**
  - [x] 通用多选拖拽/点击状态机（`preludeDraft.ts` + `preludeDraft.spec.ts`）：在既有单选轮抽模型上扩展通用 `DraftDropTarget` 与多选卡池纯函数（`resolveMultiSelectDrop` / `resolveMultiSelectClick` / `computeMultiSelectQuickFill`），支持未满拖入/点击收入、拖回/点击放回、满员时拖至已选卡面原地互换及保留已选的一键补齐，新增 7 条专项单元测试（`preludeDraft.spec.ts` 计 14 条全绿）
  - [x] 序章选卡 UI 与动效统一（`PreludeStage.tsx`）：移除原一扩独立的《元素构筑》平铺选卡分支，使标准 9 选 9、`EK_01` 18 选 9、`EK_02` 12 选 12 与 `EK_03` 自然选择共用同一套双区拖拽选卡、60fps 跟手悬浮卡与 `PreludeCardVfxLayer` 翻面/弧线飞行体系；为《元素构筑》补齐顶部全员锁定状态条（含顺位与联机延迟）、底部吸底「已选牌库（X/9）」抽屉与魔器/神仆/总声望实时统计、一键补齐/清空错峰飞牌及取消锁定保留已选 9 张体验，并修正仅 `STANDARD_9` 模式展示「第 9 张自动收入」徽标
- [x] **SF-20 — 多人轮抽「轮到你选牌了」大号行动提示与等待对比反馈**
  - [x] 轮抽行动状态纯函数与测试（`preludeDraft.ts` + `preludeDraft.spec.ts`）：新增 `computeDraftTurnPromptState` 统一计算是否轮到当前玩家选牌、对手锁定进度、全员已锁仅剩自己（紧急提醒）与多模式步骤键，新增 5 条专项单元测试（`preludeDraft.spec.ts` 计 19 条全绿）
  - [x] 多层醒目选牌提示体验（`PreludeStage.tsx` + `GameBoard.tsx` + `cardSound.ts` + `index.css`）：在顶部进度栏与轮抽包间新增大号常驻行动横幅，以琥珀金呼吸辉光 + 扫光 + 快捷确认按钮（其余玩家均已锁定时升级为「其余 N 位玩家已全部锁定 · 正在等你！」强脉冲提示）强对比区分「轮到你选牌了！」与锁定后的柔和翠绿等待条；新一轮接包或全员等你时弹出无遮挡大号居中浮层、屏幕边缘金辉与清脆奥术铃声（`playDraftYourTurnChime`），联机轮抽同步支持浏览器标签页标题提醒，并向 `PreludeStage` 透传 `isSpectator` 避免观战与联机混编 Bot 误触提示
- [x] **SF-21 — 掷骰与选骰阶段「轮到你了」多层醒目行动提示与等待对比反馈**
  - [x] 掷骰/选骰行动状态纯函数与测试（`diceTurnPrompt.ts` + `diceTurnPrompt.spec.ts`）：新增 `computeDiceTurnPromptState` 统一计算当前视角处于掷骰、选骰、末位选骰（仅剩 2 颗决定时间骰）、下一位即将轮到、已选等待他人、封存节拍或观战/Bot 静默状态，并产出稳定 `stepKey` 与文案，配套 8 条专项单元测试全绿
  - [x] 多层醒目掷骰/选骰提示体验（`DiceArenaStage.tsx` + `DiceArenaDock.tsx` + `GameBoard.tsx` + `diceSound.ts` + `index.css`）：在掷骰池顶部新增常驻大号状态横幅强对比区分「轮到你掷/选骰了！」（琥珀金/末位橙金呼吸辉光 + 扫光 + 铃铛信标）、即将轮到预警与已选翠绿等待态；轮到自己时同步触发无遮挡居中大号浮层、丝绒池呼吸金框（`.dice-tray-active-glow`）、强化骰面金环、可点击骰面标签快捷选骰、奥术唤醒提示音（`playDiceYourTurnChime`，末位选骰三音上扬）及联机浏览器标签页标题提醒；侧边停靠栏 `DiceArenaDock` 同步升级高对比行动状态条，并由 `GameBoard.tsx` 透传 `isSpectator` 屏蔽观战误触
- [x] **SF-22 — 元素视觉体系重塑（土元素土棕岩石化 + 风元素青白色化）**
  - [x] 2D 图标与主题色重构（`ElementIcon.tsx` + `cardTexts.ts` + `InterruptModalRouter.tsx`）：将「土」元素由绿色/叶子替换为土棕色系（`#d69f70` / `#7c4620` / `#b57644`）与棱面巨石 + 伴生小石块矢量图标，将「风」元素由琥珀黄替换为青白色系（`#e6fffb` / `#ccf7f0` / `#a7f0e6`），同步更新《丰饶号角》土能量弃置奖励高亮；与水（天蓝）、火（绯红）及四季色系（冬蓝/春绿/夏金/秋红）形成清晰高辨识度区分
  - [x] 3D 季节骰与全链路特效同步（`dieTextures.ts` + `DiceResourceVfxLayer.tsx` + `TransmuteVfxLayer.tsx` + `CardSummonFlightLayer.tsx` + `ResourceEffectVfxLayer.tsx`）：同步更新 3D 骰面树脂贴图、凹凸法线图与矢量符文，以及资源飞行、能量晶化、召唤扣费和《风元素使》旋风转化特效配色
- [x] **SF-23 — 多人个人行动回合「轮到你行动了」多层醒目提示与提示动效性能加固**
  - [x] 行动回合提示状态纯函数与测试（`actionTurnPrompt.ts` + `actionTurnPrompt.spec.ts`）：新增 `computeActionTurnPromptState` 覆盖 `MY_TURN`（含末位行动推进时间骰预警）、`MY_TURN_INTERRUPT`（复用同回合 `stepKey` 防返回重复播音）、`MY_INTERRUPT`（跨回合/轮末强制中断急醒）、`WAITING_TURN`（含「下一位轮到你」与「已完成本轮行动」）、`WAITING_INTERRUPT` / `ROUND_END` / `INACTIVE`，配套 8 条专项单元测试全绿
  - [x] 多层醒目行动提示与全链路动效优化（`ActionTurnPrompt.tsx` + `GameBoard.tsx` + `TurnOrderBar.tsx` + `vfxSound.ts` + `index.css` + `DiceArenaStage.tsx` + `PreludeStage.tsx`）：在主桌面顶部新增常驻高对比行动状态横幅（含本回合可用骰面快捷徽标与已收起中断一键展开）、无遮挡居中大号浮层（执行首步操作即收起，避让新手教学与热座遮罩）、屏幕边缘辉光、底部控制台零重绘琥珀金脉冲光带（`.action-console-active-glow`）、顺位轨「你的回合」脉冲高亮与观战隔离、`playActionYourTurnChime` 程序化唤醒音及联机浏览器标签页标题提醒；同步完成动效性能审计与 3 项 P1 修复（`.draft-turn-beacon` 由逐帧 `box-shadow` 重绘改造为伪元素纯 GPU `opacity` 合成、移除三处移动入场浮层 `.draft-turn-callout` 的 `backdrop-blur-xl`、隐藏态 `DiceArenaStage` 停帧 3D WebGL 自转与无限 CSS 光效 `PERF-03`）
- [x] **SF-24 — 全站动效与静止期渲染性能优化（`docs/16` PERF-01～PERF-11 全量修复）**
  - [x] 消除拖拽高频强制同步重排、飞行图层 `blur()`、`backdrop-blur` 实时底图重采样与静止期无限 CSS/WebGL 空转，保证高分屏流畅帧率与低发热
- [x] **SF-25 — 轻账号体系、大法师排行榜、跨设备断线重连与联机协商悔棋**
  - [x] 免密轻账号登录/注册与游客切换（`AccountAuthModal.tsx`）、他端顶号提醒接管、重连返回原牌桌确认弹窗（`RejoinRoomModal.tsx`）、大法师排行榜（`LeaderboardPanel.tsx`）与联机协商悔棋弹窗（`OnlineUndoModal.tsx`）
- [x] **SF-26 — 四季战场插画背景、3D 元素能量标记与终局飞分加冕动效**
  - [x] 四季战场氛围底图交叉淡入淡出（`SeasonBattlefieldBackdrop.tsx`）、Three.js 3D 四元素能量标记全景盘玩（`ElementTokenInspectModal.tsx`）与终局逐项飞分命中、得分明细弹出及冠军加冕动效（`SettlementVfxLayer.tsx` + `GameOverScreen.tsx`）
- [x] **SF-27 — 序章封缄 → 锦标赛启幕转场与初始手牌派发/藏书封存动效**
  - [x] `TournamentOpeningVfxLayer.tsx` + `tournamentOpeningVfx.ts`：序章切入第 1 年第 1 轮时展示星盘启幕徽章、三年藏书落印、藏书 II/III 流光封存及第 1 年手牌扇形 3D 翻面派发入槽（支持跳过与程序化音效）
- [x] **SF-28 — 顶层页面平滑过渡与扩展开局结界 / 个人能力 3D 翻牌抽取仪式**
  - [x] 顶层页面过渡容器（`ScreenTransitionShell.tsx` + `screenTransition.ts`）：为首页 ↔ 联机大厅 ↔ 对局桌面切换补齐双向淡出/入场与轻量星盘帷幕过渡，同步为首页「本地对战」「图文规则书」弹窗与大厅子视图补上柔和入场动效（全程零重排、静止零开销、兼容 `prefers-reduced-motion`）
  - [x] 扩展全局结界抽取与 3D 翻牌启封仪式（`EnchantmentDrawVfxLayer.tsx` + `enchantmentDrawVfx.ts`）：开启一扩/二扩并启用全局结界开局时，随机模式展示 5 张扇形暗牌金光扫选后 3D 翻开揭晓结界规则（指定模式直接凝结启封），配套星辉冲击波、程序化音效、一键跳过与顶部结界条落位脉冲
  - [x] 扩展个人特殊能力标记秘密暗抽 3D 翻牌仪式（`SpecialAbilityDrawVfxLayer.tsx` + `specialAbilityDrawVfx.ts`）：启用个人能力标记开局时，在全局结界后依次暗抽出 3 枚八角秘印并错峰 3D 翻开呈现能力正文与终局声望修正（热座多真人各自隐私隔离展示），并润色序章 3 选 1 阶段的错峰入场与封缄锁定反馈
- [x] **SF-29 — 静止期低功耗与降发热专项优化（零音频/WebGL/合成器空转）**
  - [x] 全站单一共享 `AudioContext` 自动休眠（`sharedAudioContext.ts` + `sharedAudioContext.spec.ts`）：将 4 套音效模块（`vfxSound` / `diceSound` / `cardSound` / `tokenSound`）收拢至唯一共享实例，静默 3 秒或切后台自动 `suspend()`，消除无声期 ~1,500 次/秒实时音频线程唤醒
  - [x] 待掷骰 3D 骰子自动停帧（`dieRenderer.ts`）：`ROUND_ROLL_DICE` 期间待掷骰轻柔漂浮 1.5 秒后平滑停驻至立体微倾姿态并彻底停止 `rAF` 渲染循环，思考/等待期 GPU 零拷贝
  - [x] 清理全站思考/等待/挂机期常驻无限 CSS 动画：将联机大厅在线圆点、行动提示箭头/徽标、卡兜抽牌气泡与袋口光晕、选骰时钟及停靠栏提醒统一收敛为静态高亮或有限次提醒（`.attention-bounce-once` / `.attention-pulse-once`），让静止期 GPU 合成器真正休眠
- [x] **扩展包调研与接口规划归档**（`docs/00`、`docs/11`–`docs/14`、`docs/16`）：完成《魔法王国（Enchanted Kingdom）》《命运之路（Path of Destiny）》及官方 5 张 Promo 扩展的规则、全卡图鉴、边界裁定、`expansions.ts` 接口设计与性能审计追踪清单

### 二期（Phase 2）：大法师完整基础版（M4）
> **目标**：补全序章 9 选 9 轮抽与 3+3+3 藏书分堆、31–50 大法师进阶卡池、精确 30 面季节骰精校及 500 局全卡池 Fuzz 压测。

- [x] **M4 — 序章轮抽分堆 + 31–50 大法师牌 + 500 局 Fuzz**（Tasks 4.1 – 4.5）
  - [x] Task 4.1：序章 9 选 9 轮抽（并发锁牌/取消锁定/顺时针传包/第 9 张自动收入）+ 3+3+3 三年藏书分堆引擎与双阶段 UI（支持首页切换学徒/魔法师/大法师三档难度）
  - [x] Task 4.2：Batch 4A（7 张大法师牌：#32 光明之树、#37 龙之头骨、#43 神仆雕像、#44 死灵短剑、#45 西迪特魔灯、#46 乌尔姆的封印宝箱、#48 拉格诺的吊坠）+ 单测
  - [x] Task 4.3：Batch 4B（6 张高复杂度大法师牌：#31 元素护符、#34 水晶球、#35 贪婪坩埚、#36 吸血王冠、#42 阿鲁斯的诅咒圣典、#47 四季之镜）+ 单测与专属前端交互面板
  - [x] Task 4.4：Batch 4C（7 张高交互神仆/税费/所有权转移牌：#33 奥术水蛭、#38 阿戈斯恶魔、#39 深邃凝视提图斯、#40 风元素、#41 窃贼仙灵、#49 夜影西德、#50 奥尼斯的诅咒之魂）+ 单测
  - [x] Task 4.5：季节骰统计校验 + 全 50 卡 `RandomBot` 升级 + 500 局 2/3/4 人大法师全卡池 Fuzz 压测 100% 通过（`npm run test:fuzz`）

### 三期（Phase 3）：多人联机、体验打磨与发布（M5 – M6）
> **目标**：单进程权威联机服务端 + 9 类敏感域视野隔离 + SQLite (WAL) 热恢复 + 动画音效、录像回放与 AI 对手。

- [x] **M5 — 权威联机服务端 + 视野隔离 + SQLite (WAL)**（Tasks 5.1 – 5.5）
  - [x] Task 5.1：视野隔离投影器（`packages/engine/src/core/projector.ts`）+ 9 类敏感域安全单测（`projector.spec.ts`）
  - [x] Task 5.2：`apps/server` 零外部依赖单进程权威服务端（原生 `node:http` + RFC 6455 WebSocket + `RoomManager` 房号/密码/观战/权限/单房间 FIFO 队列/反伪造/单连接限流）
  - [x] Task 5.3：序章同步屏障、中断感知棋钟（中断栈非空自动暂停回合玩家转扣栈顶目标）、签名 `sessionToken` 断线重连追帧（`SYNC_REQUEST` + 90s 掉线保护）与信息熵安全 Undo
  - [x] Task 5.4：Node 原生 `node:sqlite`（WAL 模式）零配置单文件持久化（`users` / `sessions` / `active_rooms` / `matches` / `match_players` / `match_command_logs`）+ 服务端重启热恢复
  - [x] Task 5.5：前端 `WebSocketAdapter`、`OnlineLobbyScreen` 实时联机大厅（自动接入/实时牌桌浏览/在线法师名录/酒馆公屏/在线改名/具象化备战桌/邀请链接/AI 补位/房间聊天）、棋钟/在线状态灯/断线暂停提示，以及 `npm run dev` 一键拉起前后端联机
- [ ] **M6 — 动效音效、录像回放、启发式 AI 与单容器部署**（Tasks 6.1 – 6.4；已完成单容器 `Dockerfile` 与前后端同源静态托管，其余排期中）

### 扩展包 1（Expansion 1）：《魔法王国（Enchanted Kingdom）》（E1-M1 – E1-M6）
> **目标**：在 100% 保持基础版向后兼容的前提下，完整落地《魔法王国》20 张力量牌（`#51`–`#70`）、10 张全局结界（`EK_01`–`EK_10`）、12 枚个人特殊能力标记（`SAT_01`–`SAT_12`）、20/色扩展公共能量池、联机战争迷雾隔离与全链路 UI 交互（详设见 [docs/15](./docs/15_扩展1_魔法王国（Enchanted%20Kingdom）技术设计与开发实施规划.md)）。

- [x] **E1-M1 — 静态数据与协议契约**
  - [x] `packages/game-data/src/expansions/enchantedKingdom.ts`：20 张扩展力量牌（`#51`–`#70` × 2 = 40 张）、10 张魔法附魔卡、12 枚特殊能力标记及 20/色扩展公共能量池常量 + 数据单测（`enchanted-kingdom-data.spec.ts`）
  - [x] `packages/protocol`：扩展配置（`expansions` / `enchantmentMode` / `specifiedEnchantmentId` / `enableSpecialAbilityTokens`）、`PRELUDE_TOKEN_PICK` 阶段、5 个新指令、8 种新中断类型、第 5 项奖励行动 `OLAF_DRAW_CARD` 及对应领域事件
- [x] **E1-M2 — 引擎六大核心底座**
  - [x] 动态能量池上限（16/20）、`getEffectiveCardId` / `isSpendableEnergyContainerCard` 渡鸦代理、`anyEnergyCost`（`EK_05`）、`addCardToHand` 统一入口（`EK_06`）、`PRE_DIE_RESOLUTION`（`#15` 与 `#64` 共存）、`shieldOfZira.ts` 替换效应续体管线（含批量献祭排重与启动预注册）及 `projector.ts` 严格视野隔离（候选标记/未揭示暗选/私密偷看/`EK_10` 暂借防泄露/齐拉之盾手牌脱敏）
- [x] **E1-M3 — 10 张全局结界 + 12 枚个人特殊能力标记**
  - [x] 序章三大结界（`EK_01` 18 选 9、`EK_02` 12 轮抽 4+4+4、`EK_03` 自然选择）与锦标赛七大结界（`EK_04`–`EK_10`）
  - [x] 开局暗抽 3 枚、`PRELUDE_TOKEN_PICK` 同步秘密 3 选 1、12 枚标记主动/常时效果与终局计分修正（含 `SAT_05` 手牌 `+3/张`）+ 专项单测（`ek-enchantments-tokens.spec.ts`，12 用例）
- [x] **E1-M4 — `#51`–`#70` 全部 20 张一扩力量牌与跨卡交互矩阵**
  - [x] 分 4 批落地 `batchEkA` / `batchEkB` / `batchEkC` / `batchEkD` + 全量单测与跨卡回归矩阵（`ek-cards.spec.ts`，15 用例）
- [x] **E1-M5 — `RandomBot` 升级与 500 局一扩 Fuzz 压测**
  - [x] `randomBot.ts` 完整支持所有一扩阶段、指令与中断；`fuzz-enchanted-kingdom.spec.ts` 跑通 `FUZZ_GAMES=500` **500/500 局**（0 崩溃、0 死锁、全不变量与确定性回放通过）
- [x] **E1-M6 — 权威服务端适配、Web 全链路 UI 与 Code Review 加固**
  - [x] 服务端 `roomManager.ts` 适配 `EK_01` / `PRELUDE_TOKEN_PICK` 同步屏障、棋钟与联机 Bot，补充联机一扩集成测试（`server.spec.ts`）
  - [x] Web 前端完整交付开局/建房/等待桌配置、序章三大模式与能力标记暗选、主棋盘结界栏/能力标记槽/`EK_10` 顶牌槽/渡鸦拟态角标/8 种新中断弹窗/终局能力分列/对局日志与规则书《魔法王国》分页，并完成真实浏览器端到端点选验证与 17 项 Code Review（Critical/High/Medium）全量修复

### 扩展包 2（Expansion 2）：《命运之路（Path of Destiny）》
> **目标**：完整支持单开或与《魔法王国》混玩的《命运之路》21 张力量牌（`#71`–`#91`，含 Promo `#91`）、10 张全局结界（`POD_01`–`POD_10`）、6 枚个人特殊能力标记（`SAT_13`–`SAT_18`）、命运之骰与命运点终局决胜、艾奥里斯复制体牌池、陷阱/锁死/序章《命运捉弄》机制及全套 3D 检视与替换动效。

- [x] **E2 静态数据、引擎内核与全卡脚本**：`packages/game-data/src/expansions/pathOfDestiny.ts` + `packages/engine` 全套 `#71`–`#91` 力量牌、10 张结界、6 枚能力标记、命运骰与复制体机制 + 专项单测（`path-of-destiny-data.spec.ts`、`pod-cards.spec.ts`、`pod-enchantments-tokens.spec.ts`）
- [x] **E2 Bot 与回归 Fuzz 压测**：`randomBot.ts` 完整支持单开与双扩展混玩；`fuzz-path-of-destiny.spec.ts` 全量覆盖 10 张二扩结界与 6 枚能力标记 0 崩溃/0 死锁
- [x] **E2 Web 全链路交互与 3D 命运骰动效**：本地/联机开桌支持单开或混玩《命运之路》、3D 命运之骰检视弹窗（`DestinyDieInspectModal.tsx`）与替换季节骰飞行特效（`DestinyDieReplaceVfxLayer.tsx`）、序章《命运捉弄》结算及规则书《命运之路》分页

### 已完成与待办优化点（Backlog）
- [x] **用户身份与登录态维度优化**：已支持基于轻账号的免密码登录/注册与本地凭证持久化、顶号下线提示与重新接管、游客模式切换及排行榜战绩累计。
- [ ] **对局录像回放与进阶启发式 AI**：基于事件溯源命令日志构建完整对局录像播放器，并迭代带牌组评估的进阶 AI 对手。

---

## 当前工程结构与快捷命令

```text
seasons/
├── docs/                        # 00–16 全套设计、规则、卡表、路线图、扩展包实施文档与性能审计追踪清单
├── packages/
│   ├── game-data/               # 静态游戏数据（常量、01–50 基础卡 + 51–70 魔法王国 + 71–91 命运之路共 91 种卡池、20 结界、18 能力标记、命运骰、预设组、20 颗季节骰）
│   ├── protocol/                # 指令、领域事件与网络协议契约（Zod）
│   └── engine/                  # 100% 纯 TS 游戏规则引擎（FSM / 中断栈 / PRNG / 全 91 种卡牌脚本 / 双扩展结界、能力标记与命运骰）
└── apps/
    ├── web/                     # React + Vite + Tailwind + Three.js 前端应用（含 3D 季节骰/命运骰/能量标记、新手引导、规则指南、双扩展与多人联机大厅）
    └── server/                  # Node.js 原生 HTTP/WS + SQLite (WAL) 零外部依赖权威联机服务端
```

```bash
npm run dev        # 一键同时启动权威联机服务端（3001）与前端（5173），零外部中间件依赖
npm run dev:web    # 仅启动前端本地试玩（支持新手引导局、单人 vs Bot、双扩展与本地热座）
npm run dev:server # 仅启动权威联机服务端（自动初始化 ./data/seasons.db WAL 数据库）
npm test           # 运行全仓单元测试、视野隔离安全测试、权威服务端/实时大厅/延迟同步/WAL 热恢复/双扩展全卡与结界标记、前端过渡/抽牌/音频休眠动效及回归 Fuzz 压测（39 文件 / 286 用例全绿）
npm run test:fuzz  # 运行 500 局 2/3/4 人大法师全卡池 Fuzz 压测（覆盖全部 50 张基础版卡牌）
npm run typecheck  # 全 Workspace 严格 TypeScript 类型检查
npm run build      # 构建服务端与前端生产产物
```
