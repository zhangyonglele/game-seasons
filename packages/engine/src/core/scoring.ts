import {
  HAND_PENALTY_PER_CARD,
  SAT_05_HAND_BONUS_PER_CARD,
  getBonusActionPenalty,
  getCardDefinition,
  getSpecialAbilityTokenDefinition,
} from '@seasons/game-data';
import type { ActionContext } from './context';
import { drainPendingTriggers, enqueueEventListeners } from './eventBus';
import type { FinalPlayerScore } from './state';

/**
 * 执行终局算分与平局决胜：
 * 1. 先触发全部 GAME_END_SCORING 终局结算类卡牌（#19 头盔 / #45 魔灯 / #46 封印宝箱 / #62 远古宝石等）
 * 2. 按官方公式汇总每位玩家的最终声望点：
 *    totalPrestige = crystals + Σ(inPlay.prestigePoints) + endGameBonus + specialAbilityBonus - handPenalty - bonusPenalty
 *    注：#68 篡位者渡鸦永远按 card.cardId（2 分）计声望；SAT_05 将残余手牌改为 +3/张（handPenalty = 0）。
 * 3. 平局决胜：先比 totalPrestige，再比 inPlay.length；若仍相等则共享胜利。
 */
export function finalizeGameScoring(ctx: ActionContext): void {
  // 1. 结算所有终局类卡牌钩子
  enqueueEventListeners(ctx, 'GAME_END_SCORING', {});
  drainPendingTriggers(ctx);

  // 2. 逐玩家计算分项明细
  const scores: FinalPlayerScore[] = ctx.state.players.map((player) => {
    const cardPrestige = player.inPlay.reduce(
      (sum, card) => sum + getCardDefinition(card.cardId).prestigePoints,
      0,
    );
    const endGameBonus = ctx.state.endGameBonuses[player.id] ?? 0;

    let handPenalty = player.hand.length * HAND_PENALTY_PER_CARD;
    let specialAbilityBonus = 0;

    if (player.specialAbilityTokenId === 'SAT_05') {
      // SAT_05 永久常时：终局每张残留手牌改为 +3 声望（替代 -5 扣分）
      handPenalty = 0;
      specialAbilityBonus = player.hand.length * SAT_05_HAND_BONUS_PER_CARD;
    } else if (player.specialAbilityTokenId && player.specialAbilityTokenUsed) {
      const tokenDef = getSpecialAbilityTokenDefinition(player.specialAbilityTokenId);
      if (typeof tokenDef.prestigeModifier === 'number') {
        specialAbilityBonus = tokenDef.prestigeModifier;
      }
    }

    const bonusPenalty = getBonusActionPenalty(player.bonusesUsed);
    const totalPrestige =
      player.crystals +
      cardPrestige +
      endGameBonus +
      specialAbilityBonus -
      handPenalty -
      bonusPenalty;

    return {
      playerId: player.id,
      totalPrestige,
      crystals: player.crystals,
      cardPrestige,
      endGameBonus,
      specialAbilityBonus,
      handPenalty,
      bonusPenalty,
      cardsInPlayCount: player.inPlay.length,
    };
  });

  // 3. 排序判定胜者（总声望降序 -> 场上牌数降序）
  const sorted = [...scores].sort((a, b) => {
    if (b.totalPrestige !== a.totalPrestige) {
      return b.totalPrestige - a.totalPrestige;
    }
    return b.cardsInPlayCount - a.cardsInPlayCount;
  });

  const top = sorted[0]!;
  const winnerIds = sorted
    .filter(
      (s) =>
        s.totalPrestige === top.totalPrestige &&
        s.cardsInPlayCount === top.cardsInPlayCount,
    )
    .map((s) => s.playerId);

  ctx.state.finalScores = scores;
  ctx.state.winnerIds = winnerIds;

  const prevPhase = ctx.state.phase;
  ctx.state.phase = 'GAME_OVER';
  ctx.state.pendingRoundEnd = null;

  ctx.events.push({ type: 'PHASE_CHANGED', from: prevPhase, to: 'GAME_OVER' });
  ctx.events.push({
    type: 'GAME_ENDED',
    winnerIds,
    scores,
  });
}
