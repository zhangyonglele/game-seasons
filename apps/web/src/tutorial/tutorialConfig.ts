import type { GameState } from '@seasons/engine';

export type TutorialTargetId =
  | 'season-timeline'
  | 'transmute-rates'
  | 'dice-stage'
  | 'time-die'
  | 'battlefield'
  | 'player-panel'
  | 'bonus-actions'
  | 'hand-area'
  | 'library-buttons'
  | 'die-actions'
  | 'transmute-btn'
  | 'end-turn-btn'
  | 'opponents-panel';

export interface TutorialStepDef {
  id: string;
  badge: string;
  title: string;
  /** 高亮的目标区域 data-tutorial-target；null 表示居中展示 */
  target: TutorialTargetId | null;
  /** 'info' 由玩家点下一步；'action' 在玩家实际完成游戏动作后自动推进（也可手动跳过） */
  mode: 'info' | 'action';
  /** 分条简明讲解 */
  points: readonly string[];
  /** 可选策略/规则小贴士 */
  tip?: string;
  /** mode === 'action' 时显示的行动提示 */
  actionPrompt?: string;
  /** mode === 'action' 时用于检测是否自动进入下一步的纯函数 */
  isCompleted?: (state: GameState, viewerId: string) => boolean;
}

/**
 * 教学局固定种子：确保第 1 年第 1 轮冬季掷出的 3 颗季节骰中包含带 ★ 召唤等级、◯ 晶化与元素能量的理想教学组合。
 * 搭配玩家 1 预设牌组 0（起手：#01 风之护符、#02 火之护符、#07 0费时光之靴）与固定先手，保证首轮闭环体验丝滑。
 */
export const TUTORIAL_SEED = 7;

export const TUTORIAL_PLAYER_ID = 'p1';

export const TUTORIAL_STEPS: readonly TutorialStepDef[] = [
  {
    id: 'welcome',
    badge: '第 1 步 · 游戏目标',
    title: '欢迎来到《四季物语》！3 年赢下魔法锦标赛',
    target: 'season-timeline',
    mode: 'info',
    points: [
      '整局游戏跨越 3 年（每年 12 格：冬 → 春 → 夏 → 秋循环），右上时间骰会推动时间前进。',
      '胜负按终局总分决定：水晶 + 场上卡牌声望 + 终局加分 − 残留手牌罚分 − 奖励行动扣分。',
      '每一轮都固定按 4 步循环：① 掷季节骰 → ② 轮流选骰 → ③ 依次行动 → ④ 轮末时间推进。',
    ],
    tip: '不用死记所有规则！教学结束后，顶部会常驻「新手助手」与「规则指南」随时陪你打完。',
  },
  {
    id: 'read-hand',
    badge: '第 2 步 · 认识手牌与藏书',
    title: '你的起手 3 张力量卡牌与 2/3 年藏书',
    target: 'hand-area',
    mode: 'info',
    points: [
      '开局每人有 9 张牌：第 1 年先拿 3 张在手，另外 6 张分别封存在【藏书 II / III】，进入第 2、3 年时自动入手。',
      '看卡牌 4 个角落：左上角 = 召唤费用（能量或水晶，“0 费”免费！），右上角 = 终局声望点。',
      '紫色顶边是「魔器」，橙色顶边是「神仆」；鼠标悬停任意卡牌即可放大查看完整中文效果！',
    ],
    tip: '终局时还留在手里的牌每张会倒扣 5 分，所以 3 年内尽量把牌召唤上场！',
  },
  {
    id: 'pick-die',
    badge: '第 3 步 · 实战选骰',
    title: '挑选一颗季节骰（剩下那颗会成为时间骰）',
    target: 'dice-stage',
    mode: 'action',
    points: [
      '骰面图标：水/土/火/风 = 能量，菱形 = 水晶，★ = 召唤等级 +1，🃏 = 抽牌，◯ = 本回合可晶化。',
      '底部 1~3 个黑点不是给你用的——所有人都选完后，没人选的那颗骰子会成为「时间骰」，按它的黑点数推进季节！',
      '因为你现在召唤等级是 0（场上还不能放牌），首轮最推荐选一颗带 ★ 图标的骰子！',
    ],
    tip: '悬停在任意骰子上还能预览它的全部 6 个骰面。',
    actionPrompt: '请点击中央任意一颗季节骰（推荐选带 ★ 图标的那颗）',
    isCompleted: (state, viewerId) => {
      const me = state.players.find((p) => p.id === viewerId);
      if (!me) return false;
      // 玩家已选骰且进入己方行动回合后自动推进（若玩家点完等待 Bot 选骰期间暂留等待反馈）
      return (
        me.selectedDieId !== null &&
        state.phase === 'PLAYER_TURN' &&
        state.players[state.activePlayerIndex]?.id === viewerId
      );
    },
  },
  {
    id: 'die-resources-and-star',
    badge: '第 4 步 · 提升召唤等级',
    title: '能量已自动入账！现在点 ★ 提升召唤等级',
    target: 'die-actions',
    mode: 'action',
    points: [
      '进入你的回合时，所选骰面上的【能量】和【水晶】已经自动发放到左下角个人面板里了。',
      '但骰面上的【★ 召唤等级 +1】和【🃏 抽牌】需要你手动点击右侧按钮执行。',
      '「召唤等级」决定了你的战场最多能同时拥有几张卡牌：现在是 0/0，升到 1 级才能召唤第 1 张牌！',
    ],
    tip: '如果你刚才选的骰子没有 ★，也可以点左下角奖励行动【★ 召唤等级 +1】体验，或点下方「跳过此步」。',
    actionPrompt: '点击右下角【★ 召唤等级 +1】按钮（把召唤等级升到 1）',
    isCompleted: (state, viewerId) => {
      const me = state.players.find((p) => p.id === viewerId);
      return Boolean(me && me.summoningGauge >= 1);
    },
  },
  {
    id: 'summon-first-card',
    badge: '第 5 步 · 召唤卡牌',
    title: '金色发光 = 可以出牌！召唤你的第一张卡牌',
    target: 'hand-area',
    mode: 'action',
    points: [
      '只要满足「召唤等级有空位」且「能量/水晶够付费用」，手牌就会亮起金色呼吸边框。',
      '比如【#07 时光之靴】是 0 费直接上场（+8 声望，还能拨动季节 1~3 格）；若你有 2 风能量也能直接招【#01 风之护符】再 +2 召唤等级！',
      '点击任意一张金色发光的手牌即可召唤；如果该牌有入场选择，弹窗选完就生效！',
    ],
    tip: '不可召唤的卡牌把鼠标放上去，会直接提示缺少什么资源或等级，完全不用心算。',
    actionPrompt: '点击手牌中任意一张金色发光的卡牌进行召唤（若有入场弹窗请一并完成）',
    isCompleted: (state, viewerId) => {
      const me = state.players.find((p) => p.id === viewerId);
      return Boolean(me && me.inPlay.length >= 1 && state.interruptStack.length === 0);
    },
  },
  {
    id: 'transmute-and-rates',
    badge: '第 6 步 · 晶化与汇率',
    title: '核心致富秘诀：看懂当季汇率，低买高卖！',
    target: 'transmute-rates',
    mode: 'info',
    points: [
      '顶部显示当季 4 种元素的「晶化汇率」（1 / 2 / 3 水晶）：把能量卖掉换成水晶就是「晶化」。',
      '每个季节的稀有元素（骰子绝不会摇出来的那种）最值钱 = 3 水晶！例如冬季【土】值 3 水晶，夏季【风】值 3 水晶。',
      '只要你本轮骰面带 ◯ 光环（或用奖励/卡牌开启），就能随时点右下角【◯ 晶化能量】把囤积的高价元素变现！',
    ],
    tip: '个人能量储备区默认最多存 7 枚，超过 7 枚必须立刻弃掉多余的，别忘及时消费或晶化！',
  },
  {
    id: 'bonus-and-library',
    badge: '第 7 步 · 奖励行动与规划',
    title: '救急王牌：4 项奖励行动（整局限 3 次）',
    target: 'player-panel',
    mode: 'info',
    points: [
      '左下角个人面板汇总了你的水晶、7 格能量储备、召唤等级条和 4 项「奖励行动」。',
      '卡手时可以用奖励行动救急：2 换 2 元素转换、强化晶化（每枚额外 +1 水晶）、召唤等级 +1、强化抽牌（2 选 1）。',
      '注意代价：整局最多用 3 次，分别会在终局倒扣 -5 / -12 / -20 分——用来抢关键神牌或大额晶化才划算！',
    ],
    tip: '随时可以点手牌区右上方的【藏书 II / III】偷看未来 2 年的牌，提前攒对应元素。',
  },
  {
    id: 'end-turn-and-time',
    badge: '第 8 步 · 结束回合',
    title: '完成所有操作后结束回合，看时间骰推进季节',
    target: 'end-turn-btn',
    mode: 'action',
    points: [
      '你的回合里，招牌、晶化、激活场上牌、点骰面按钮没有固定顺序，想做多少次都可以。',
      '如果本轮骰面还有晶化权限（◯）且想试试卖能量，现在也可以先点上面的【◯ 晶化能量】体验一下！',
      '准备好后点击【结束本回合】，观察右侧 Bot 行动与右上角「时间骰」在轮末推进月份。',
    ],
    tip: '万一忘了点 ★ 或 🃏，点结束回合时系统会自动弹窗提醒防呆，非常贴心！',
    actionPrompt: '点击右下角【结束本回合】完成你的第一回合',
    isCompleted: (state, viewerId) => {
      // 玩家点完结束回合，进入对手回合或已经到第 2 轮即完成
      if (state.board.round >= 2) return true;
      if (state.phase === 'GAME_OVER') return true;
      if (state.phase === 'PLAYER_TURN' && state.players[state.activePlayerIndex]?.id !== viewerId) {
        return true;
      }
      return false;
    },
  },
  {
    id: 'complete',
    badge: '教学完成 🎉',
    title: '你已经掌握《四季物语》全部核心玩法！',
    target: null,
    mode: 'info',
    points: [
      '接下来可以顺着这局继续打完 3 年，体验换季、解锁第 2/3 年藏书和终局算分！',
      '顶部已为你开启「新手助手」实时提示条——每一步该选什么骰、哪张牌能出、何时晶化最赚都会贴身提醒。',
      '随时可以点击顶部【规则指南】查阅完整晶化汇率表、卡牌符号说明与进阶心法。',
    ],
    tip: '祝你在三年魔法锦标赛中夺得大法师桂冠！',
  },
];

/**
 * 纯函数：当处于交互式教学步骤且当前步骤为 action 模式、其完成条件已满足时，
 * 自动推进到下一个尚未满足的步骤（遇到 info 步骤即暂停等待玩家阅读点击）。
 */
export function resolveTutorialStepIndex(
  state: GameState,
  currentIndex: number,
  viewerId: string = TUTORIAL_PLAYER_ID,
): number {
  let idx = Math.max(0, Math.min(currentIndex, TUTORIAL_STEPS.length - 1));
  while (idx < TUTORIAL_STEPS.length - 1) {
    const step = TUTORIAL_STEPS[idx]!;
    if (step.mode === 'action' && step.isCompleted && step.isCompleted(state, viewerId)) {
      idx += 1;
    } else {
      break;
    }
  }
  return idx;
}
