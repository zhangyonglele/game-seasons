import type { PlayerState } from '@seasons/engine';
import {
  BONUS_ACTION_PENALTIES,
  MAX_BONUSES_PER_GAME,
  type BonusActionType,
} from '@seasons/game-data';
import type { StructuredLogEntry } from '../adapters/GameClientAdapter';

export type ConfirmableBonusActionType = Exclude<BonusActionType, 'EXCHANGE_ENERGY'>;

export type BonusAccent = 'amber' | 'fuchsia' | 'violet' | 'emerald';

export interface BonusActionMeta {
  type: BonusActionType;
  symbol: string;
  label: string;
  shortLabel: string;
  summary: string;
  detail: string;
  accent: BonusAccent;
}

export const BONUS_ACTION_META: Record<BonusActionType, BonusActionMeta> = {
  EXCHANGE_ENERGY: {
    type: 'EXCHANGE_ENERGY',
    symbol: '⇄',
    label: '元素转换 (2换2)',
    shortLabel: '元素转换',
    summary: '弃置 2 枚能量，换取任意 2 枚能量进入个人储备区',
    detail: '可从个人储备区或水之护符弃置 2 枚能量，换入的 2 枚新能量将进入个人储备区。',
    accent: 'emerald',
  },
  ENHANCED_TRANSMUTATION: {
    type: 'ENHANCED_TRANSMUTATION',
    symbol: '◯',
    label: '强化晶化 (+1/枚)',
    shortLabel: '强化晶化',
    summary: '开启本回合晶化权限，且本回合每次常规晶化每枚能量额外 +1 水晶',
    detail:
      '本回合立即获得晶化权限（即使所选季节骰没有 ◯ 光环），且本回合内所有常规晶化每枚能量额外获得 +1 水晶；同回合内多次激活可叠加。',
    accent: 'fuchsia',
  },
  INCREASE_SUMMONING_GAUGE: {
    type: 'INCREASE_SUMMONING_GAUGE',
    symbol: '★',
    label: '召唤等级 +1',
    shortLabel: '召唤等级 +1',
    summary: '永久提升 1 点召唤等级上限（可多放置 1 张力量卡牌入场）',
    detail: '立即并永久将你的召唤等级上限 +1（上限最高 15），方便本回合直接召唤更多力量卡牌。',
    accent: 'amber',
  },
  ENHANCED_DRAW: {
    type: 'ENHANCED_DRAW',
    symbol: '🃏',
    label: '强化抽牌 (2选1)',
    shortLabel: '强化抽牌',
    summary: '替代本轮骰面普通抽牌，翻开牌库顶 2 张并选留 1 张',
    detail:
      '消耗本轮季节骰的【🃏 抽牌】机会，从奥术卡兜翻开顶上 2 张力量卡牌，自选 1 张加入手牌，另一张暗置弃置。',
    accent: 'violet',
  },
  OLAF_DRAW_CARD: {
    type: 'OLAF_DRAW_CARD',
    symbol: '📖',
    label: '奥拉夫抽牌 (留/弃)',
    shortLabel: '奥拉夫抽牌',
    summary: '结界【奥拉夫的知识】：抽 1 张力量牌，选择加入手牌或立即弃置',
    detail:
      '仅在全局结界【奥拉夫的知识】生效时可用，不消耗季节骰抽牌图标；翻开牌库顶 1 张牌，可选择加入手牌或暗置弃置。',
    accent: 'violet',
  },
};

export interface BonusPenaltyPreview {
  usedCount: number;
  nextUsed: number;
  remainingAfter: number;
  currentPenalty: number;
  nextPenalty: number;
  deltaPenalty: number;
  isLimitReached: boolean;
}

export function getBonusActionPenaltyPreview(bonusesUsed: number): BonusPenaltyPreview {
  const usedCount = Math.max(0, Math.min(MAX_BONUSES_PER_GAME, Math.floor(bonusesUsed)));
  const isLimitReached = usedCount >= MAX_BONUSES_PER_GAME;
  const nextUsed = isLimitReached ? MAX_BONUSES_PER_GAME : usedCount + 1;
  const currentPenalty = BONUS_ACTION_PENALTIES[usedCount] ?? BONUS_ACTION_PENALTIES[MAX_BONUSES_PER_GAME]!;
  const nextPenalty = BONUS_ACTION_PENALTIES[nextUsed] ?? BONUS_ACTION_PENALTIES[MAX_BONUSES_PER_GAME]!;

  return {
    usedCount,
    nextUsed,
    remainingAfter: Math.max(0, MAX_BONUSES_PER_GAME - nextUsed),
    currentPenalty,
    nextPenalty,
    deltaPenalty: Math.max(0, nextPenalty - currentPenalty),
    isLimitReached,
  };
}

export function countTurnBonusUsage(
  logs: readonly StructuredLogEntry[],
  round: number,
  playerId: string,
): Record<BonusActionType, number> {
  const counts: Record<BonusActionType, number> = {
    EXCHANGE_ENERGY: 0,
    ENHANCED_TRANSMUTATION: 0,
    INCREASE_SUMMONING_GAUGE: 0,
    ENHANCED_DRAW: 0,
    OLAF_DRAW_CARD: 0,
  };

  for (const entry of logs) {
    if (entry.round !== round) continue;
    if (entry.event.type === 'BONUS_ACTION_USED' && entry.event.playerId === playerId) {
      counts[entry.event.bonusType] += 1;
    }
  }

  return counts;
}

export function hasRegularTransmutedThisRound(
  logs: readonly StructuredLogEntry[],
  round: number,
  playerId: string,
): boolean {
  for (const entry of logs) {
    if (entry.round !== round) continue;
    if (
      entry.event.type === 'ENERGY_TRANSMUTED' &&
      entry.event.playerId === playerId &&
      entry.event.source === 'REGULAR'
    ) {
      return true;
    }
  }
  return false;
}

export interface BonusActivationFeedback {
  bonusType: BonusActionType;
  title: string;
  detail: string;
  accent: BonusAccent;
}

export function buildBonusActivationFeedback(
  bonusType: BonusActionType,
  player: Pick<PlayerState, 'bonusesUsed' | 'summoningGauge' | 'inPlay'> & {
    turnFlags: Pick<PlayerState['turnFlags'], 'transmuteBonusFromAction'>;
  },
): BonusActivationFeedback {
  const usageLabel = `奖励进度 ${player.bonusesUsed}/${MAX_BONUSES_PER_GAME}`;

  switch (bonusType) {
    case 'ENHANCED_TRANSMUTATION': {
      const stacks = Math.max(1, player.turnFlags.transmuteBonusFromAction);
      return {
        bonusType,
        title: `◯ 强化晶化已激活（每枚 +${stacks} 水晶）`,
        detail: `本回合已开启强化晶化加成，请点击右下角「◯ 晶化能量」兑现 · ${usageLabel}`,
        accent: 'fuchsia',
      };
    }
    case 'INCREASE_SUMMONING_GAUGE':
      return {
        bonusType,
        title: `★ 召唤等级上限 +1（当前上限 ${player.summoningGauge}）`,
        detail: `场上空位 ${Math.max(0, player.summoningGauge - player.inPlay.length)} 格（${player.inPlay.length}/${player.summoningGauge}）· ${usageLabel}`,
        accent: 'amber',
      };
    case 'EXCHANGE_ENERGY':
      return {
        bonusType,
        title: '⇄ 元素转换 (2换2) 已生效',
        detail: `换入的 2 枚新能量已进入你的个人储备区 · ${usageLabel}`,
        accent: 'emerald',
      };
    case 'ENHANCED_DRAW':
      return {
        bonusType,
        title: '🃏 强化抽牌 (2选1) 已激活',
        detail: `已翻开牌库顶 2 张力量卡牌，请选留 1 张加入手牌 · ${usageLabel}`,
        accent: 'violet',
      };
    case 'OLAF_DRAW_CARD':
      return {
        bonusType,
        title: '📖 奥拉夫的知识（抽 1 牌）已激活',
        detail: `已翻开牌库顶 1 张力量卡牌，请选择加入手牌或弃置 · ${usageLabel}`,
        accent: 'violet',
      };
  }
}
