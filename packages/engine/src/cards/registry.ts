import { registerCardActionsShieldContinuations } from '../core/cardActions';
import { registerUrmianTrapHandlers } from '../core/urmianTrap';
import {
  defaultCardRegistry,
  defaultInterruptRegistry,
  type CardScriptRegistry,
  type InterruptHandlerRegistry,
} from '../core/context';
import { registerBatch4ACards } from './archmage/batch4a';
import { registerBatch4BCards } from './archmage/batch4b';
import { registerBatch4CCards } from './archmage/batch4c';
import { registerBatch2ACards } from './basic/batch2a';
import { registerBatch2BCards } from './basic/batch2b';
import { registerBatch2CCards } from './basic/batch2c';
import { registerBatch2DCards } from './basic/batch2d';
import { registerBatchEkACards } from './enchantedKingdom/batchEkA';
import { registerBatchEkBCards } from './enchantedKingdom/batchEkB';
import { registerBatchEkCCards } from './enchantedKingdom/batchEkC';
import { registerBatchEkDCards } from './enchantedKingdom/batchEkD';
import { registerBatchPodACards } from './pathOfDestiny/batchPodA';
import { registerBatchPodBCards } from './pathOfDestiny/batchPodB';
import { registerBatchPodCCards } from './pathOfDestiny/batchPodC';
import { registerBatchPodDCards } from './pathOfDestiny/batchPodD';

/**
 * 注册全部 01–30 学徒牌组脚本及其专属中断处理器。
 */
export function registerAllBasicCards(
  cardRegistry: CardScriptRegistry = defaultCardRegistry,
  interruptRegistry: InterruptHandlerRegistry = defaultInterruptRegistry,
): void {
  registerBatch2ACards(cardRegistry);
  registerBatch2BCards(cardRegistry, interruptRegistry);
  registerBatch2CCards(cardRegistry, interruptRegistry);
  registerBatch2DCards(cardRegistry, interruptRegistry);
}

/**
 * 注册全部 31–50 大法师进阶牌组脚本及其专属中断处理器。
 */
export function registerAllArchmageCards(
  cardRegistry: CardScriptRegistry = defaultCardRegistry,
  interruptRegistry: InterruptHandlerRegistry = defaultInterruptRegistry,
): void {
  registerBatch4ACards(cardRegistry, interruptRegistry);
  registerBatch4BCards(cardRegistry, interruptRegistry);
  registerBatch4CCards(cardRegistry, interruptRegistry);
}

/**
 * 注册扩展 1《魔法王国》#51–#70 全部 20 张力量卡牌脚本及其专属中断处理器。
 */
export function registerAllEnchantedKingdomCards(
  cardRegistry: CardScriptRegistry = defaultCardRegistry,
  interruptRegistry: InterruptHandlerRegistry = defaultInterruptRegistry,
): void {
  registerCardActionsShieldContinuations();
  registerUrmianTrapHandlers(interruptRegistry);
  registerBatchEkACards(cardRegistry, interruptRegistry);
  registerBatchEkBCards(cardRegistry, interruptRegistry);
  registerBatchEkCCards(cardRegistry, interruptRegistry);
  registerBatchEkDCards(cardRegistry, interruptRegistry);
}

/**
 * 注册扩展 2《命运之路》#71–#91（含 #999 复制体）全部力量卡牌脚本及其专属中断处理器。
 */
export function registerAllPathOfDestinyCards(
  cardRegistry: CardScriptRegistry = defaultCardRegistry,
  interruptRegistry: InterruptHandlerRegistry = defaultInterruptRegistry,
): void {
  registerCardActionsShieldContinuations();
  registerUrmianTrapHandlers(interruptRegistry);
  registerBatchPodACards(cardRegistry, interruptRegistry);
  registerBatchPodBCards(cardRegistry, interruptRegistry);
  registerBatchPodCCards(cardRegistry, interruptRegistry);
  registerBatchPodDCards(cardRegistry, interruptRegistry);
}

/**
 * 注册完整基础版 01–50 全部 50 张力量卡牌脚本。
 */
export function registerAllBaseGameCards(
  cardRegistry: CardScriptRegistry = defaultCardRegistry,
  interruptRegistry: InterruptHandlerRegistry = defaultInterruptRegistry,
): void {
  registerAllBasicCards(cardRegistry, interruptRegistry);
  registerAllArchmageCards(cardRegistry, interruptRegistry);
}

// 默认全局注册表在模块加载时自动注册基础版 01–50、扩展 1 #51–#70 与扩展 2 #71–#91 全部卡牌脚本
registerAllBaseGameCards(defaultCardRegistry, defaultInterruptRegistry);
registerAllEnchantedKingdomCards(defaultCardRegistry, defaultInterruptRegistry);
registerAllPathOfDestinyCards(defaultCardRegistry, defaultInterruptRegistry);
