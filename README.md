# 《四季物语》（Seasons）网页版复刻项目

基于 Libellud 经典桌游《四季物语》（Seasons, 2012 基础版）的网页版复刻工程。采用 **确定性纯逻辑引擎 + 事件溯源 + 前后端同构 + SQLite (WAL) 零外部依赖持久化** 架构，支持本地热座、完整大法师轮抽、权威联机对战、对局录像回放与 AI 对手。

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

### 待办优化点（Backlog）
- [ ] **用户身份与登录态维度优化**：当前前端使用 `sessionStorage` 保存 `sessionToken` 与昵称，以「单个浏览器标签页」作为游客维度（方便单机双开自测，但关闭重开或新开标签页会被视为新用户）。后续按需升级为：
  - **浏览器级统一游客**：切换至 `localStorage` 持久化凭证与昵称；同时客户端需识别服务端顶号关闭码 `4000` 停止自动重连（提示「已在其他标签页打开，点击切回本页」防止双标签互踢死循环），并在进厅时优先回读已保存昵称；
  - **或正式账号体系**：补充轻量账号登录/恢复码，实现跨设备识别同一用户、持久战绩与 ELO 累计。

---

## 当前工程结构与快捷命令

```text
seasons/
├── docs/                        # 00–10 全套设计、规则、卡表与路线图文档
├── packages/
│   ├── game-data/               # 静态游戏数据（常量、01–50 卡表、预设组、20 颗季节骰）
│   ├── protocol/                # 指令、领域事件与网络协议契约（Zod）
│   └── engine/                  # 100% 纯 TS 游戏规则引擎（FSM / 中断栈 / PRNG / 卡牌脚本）
└── apps/
    ├── web/                     # React + Vite + Tailwind + Three.js 前端应用（含 3D 季节骰、新手引导、规则指南与多人联机大厅）
    └── server/                  # Node.js 原生 HTTP/WS + SQLite (WAL) 零外部依赖权威联机服务端
```

```bash
npm run dev        # 一键同时启动权威联机服务端（3001）与前端（5173），零外部中间件依赖
npm run dev:web    # 仅启动前端本地试玩（支持新手引导局、单人 vs Bot 与本地热座）
npm run dev:server # 仅启动权威联机服务端（自动初始化 ./data/seasons.db WAL 数据库）
npm test           # 运行全仓单元测试、9 域视野隔离安全测试、权威服务端/实时大厅/延迟同步/WAL 热恢复/前端交互工具测试与回归 Fuzz 压测（16 文件 / 109 用例全绿）
npm run test:fuzz  # 运行 500 局 2/3/4 人大法师全卡池 Fuzz 压测（覆盖全部 50 张基础版卡牌）
npm run typecheck  # 全 Workspace 严格 TypeScript 类型检查
npm run build      # 构建服务端与前端生产产物
```
