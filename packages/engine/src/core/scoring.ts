import {
  DESTINY_POINTS_FIRST_BONUS,
  DESTINY_POINTS_TIED_FIRST_BONUS,
  HAND_PENALTY_PER_CARD,
  SAT_05_HAND_BONUS_PER_CARD,
  getBonusActionPenalty,
  getCardDefinition,
  getSpecialAbilityTokenDefinition,
} from '@seasons/game-data';
import type { ActionContext } from './context';
import { drainPendingTriggers, enqueueEventListeners } from './eventBus';
import { moveCardToDiscard } from './resources';
import { isDieOfDestinyEnabled, type FinalPlayerScore } from './state';

/**
 * 执行终局算分与平局决胜：
 * 1. 清理 #89 先知奥图斯残留的公共区卡牌至弃牌堆
 * 2. 先触发全部 GAME_END_SCORING 终局结算类卡牌（#19 头盔 / #45 魔灯 / #46 封印宝箱 / #62 远古宝石等）
 * 3. 按官方公式汇总每位玩家的最终声望点：
 *    totalPrestige = crystals + Σ(inPlay.prestigePoints) + endGameBonus + specialAbilityBonus + destinyBonus - handPenalty - bonusPenalty
 *    注：#68 篡位者渡鸦永远按 card.cardId（2 分）计声望；SAT_05 将残余手牌改为 +3/张（handPenalty = 0）；
 *    启用命运骰时，命运点第一（>0）+20 声望，并列第一各 +10 声望。
 * 4. 平局决胜：先比 totalPrestige，再比 inPlay.length；若仍相等则共享胜利。
 */
export function finalizeGameScoring(ctx: ActionContext): void {
  // 0. 清理先知奥图斯公共区残留牌
  if (ctx.state.board.otusZone.length > 0) {
    const entries = [...ctx.state.board.otusZone];
    ctx.state.board.otusZone = [];
    for (const entry of entries) {
      for (const card of entry.cards) {
        moveCardToDiscard(ctx, card, entry.ownerId, true, 'GAME_END_OTUS_CLEANUP');
      }
    }
  }

  // 1. 结算所有终局类卡牌钩子
  enqueueEventListeners(ctx, 'GAME_END_SCORING', {});
  drainPendingTriggers(ctx);

  // 1.5 计算命运点数终局奖励（POD_01 / POD_06，需 maxDestinyPoints > 0）
  const destinyBonusByPlayer: Record<string, number> = {};
  if (isDieOfDestinyEnabled(ctx.state.board.activeEnchantmentId)) {
    const maxDestiny = Math.max(0, ...ctx.state.players.map((p) => p.destinyPoints));
    if (maxDestiny > 0) {
      const leaders = ctx.state.players.filter((p) => p.destinyPoints === maxDestiny);
      const reward =
        leaders.length === 1 ? DESTINY_POINTS_FIRST_BONUS : DESTINY_POINTS_TIED_FIRST_BONUS;
      for (const leader of leaders) {
        destinyBonusByPlayer[leader.id] = reward;
      }
    }
  }

  // 2. 逐玩家计算分项明细
  const scores: FinalPlayerScore[] = ctx.state.players.map((player) => {
    const cardPrestige = player.inPlay.reduce(
      (sum, card) => sum + getCardDefinition(card.cardId).prestigePoints,
      0,
    );
    const endGameBonus = ctx.state.endGameBonuses[player.id] ?? 0;
    const destinyPoints = player.destinyPoints;
    const destinyBonus = destinyBonusByPlayer[player.id] ?? 0;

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
      specialAbilityBonus +
      destinyBonus -
      handPenalty -
      bonusPenalty;

    return {
      playerId: player.id,
      totalPrestige,
      crystals: player.crystals,
      cardPrestige,
      endGameBonus,
      specialAbilityBonus,
      destinyPoints,
      destinyBonus,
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
