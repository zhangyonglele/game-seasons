import { getCardDefinition } from '@seasons/game-data';
import type { CardScriptRegistry } from '../../core/context';
import { changeCrystals, changeSummoningGauge } from '../../core/resources';
import { getPlayerById } from '../../core/state';

/**
 * Batch 2A（7 张）：纯数值入场、终局与单一修饰器
 * #01 风之护符、#03 土之护符、#08 伊奥的钱袋、#19 拉格菲尔德的头盔、
 * #22 艾奥里斯的符文魔方、#28 伟大权杖、#29 奥拉夫的祝福雕像
 */
export function registerBatch2ACards(registry: CardScriptRegistry): void {
  // #01 风之护符：入场召唤等级 +2
  registry.register(1, {
    onSummon: (ctx, self) => {
      changeSummoningGauge(ctx, self.ownerId!, 2, `CARD_01_${self.instanceId}`);
    },
  });

  // #03 土之护符：入场 +9 水晶
  registry.register(3, {
    onSummon: (ctx, self) => {
      changeCrystals(ctx, self.ownerId!, 9, `CARD_03_${self.instanceId}`);
    },
  });

  // #08 伊奥的钱袋：常时晶化收益每枚 +1 水晶（适用于常规、强化、伊什塔天平、生命药水）
  registry.register(8, {
    modifyTransmuteYield: (_ctx, _self, reason) => {
      if (
        reason === 'REGULAR' ||
        reason === 'BALANCE_OF_ISHTAR' ||
        reason === 'POTION_OF_LIFE'
      ) {
        return 1;
      }
      return 0;
    },
  });

  // #19 拉格菲尔德的头盔：终局严格独占场上卡牌数最多时 +20 水晶（平局不触发）
  registry.register(19, {
    onEvent: {
      GAME_END_SCORING: (ctx, self) => {
        const owner = getPlayerById(ctx.state, self.ownerId!);
        const ownerCount = owner.inPlay.length;
        const isStrictlyUniqueMax = ctx.state.players.every(
          (p) => p.id === owner.id || p.inPlay.length < ownerCount,
        );
        if (isStrictlyUniqueMax) {
          ctx.addEndGameBonus(owner.id, 20, `CARD_19_${self.instanceId}`);
        }
      },
    },
  });

  // #22 艾奥里斯的符文魔方：纯高分白板牌（30 声望点）
  registry.register(22, {});

  // #28 伟大权杖：入场时己方场上每有 1 张其他魔器（ITEM）获得 3 水晶
  registry.register(28, {
    onSummon: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const otherItemCount = owner.inPlay.filter(
        (c) => c.instanceId !== self.instanceId && getCardDefinition(c.cardId).category === 'ITEM',
      ).length;
      if (otherItemCount > 0) {
        changeCrystals(ctx, owner.id, otherItemCount * 3, `CARD_28_${self.instanceId}`);
      }
    },
  });

  // #29 奥拉夫的祝福雕像：入场 +20 水晶
  registry.register(29, {
    onSummon: (ctx, self) => {
      changeCrystals(ctx, self.ownerId!, 20, `CARD_29_${self.instanceId}`);
    },
  });
}
