import type { GameState } from '@seasons/engine';
import {
  DIE_OF_DESTINY_FACES,
  getCardDefinition,
  getEnchantmentDefinition,
  getSpecialAbilityTokenDefinition,
} from '@seasons/game-data';
import type { DomainEvent } from '@seasons/protocol';
import type { StructuredLogEntry } from '../adapters/GameClientAdapter';
import { ELEMENT_LABELS, SEASON_LABELS, formatDestinyFace } from '../data/cardTexts';
import { BONUS_ACTION_META } from '../utils/bonusActions';

interface Props {
  state: GameState;
  logs: readonly StructuredLogEntry[];
  onClose: () => void;
}

export function formatEventText(state: GameState, ev: DomainEvent): string | null {
  const nameOf = (pid: string) => state.players.find((p) => p.id === pid)?.name ?? pid;
  const cardName = (cid?: number) =>
    cid ? `《${getCardDefinition(cid).nameZh}》` : '一张暗置卡牌';

  switch (ev.type) {
    case 'GAME_STARTED':
      return `对局开始（种子 #${ev.seed}）`;
    case 'DRAFT_ROUND_COMPLETED':
      if (state.board.activeEnchantmentId === 'EK_01_ELEMENTAL_CONSTRUCTION') {
        return '序章《元素构筑》18 选 9 完成，进入三年藏书分堆';
      }
      if (state.board.activeEnchantmentId === 'EK_02_EXTENDED_EXPERIENCE') {
        return ev.draftRound === 12
          ? '序章《延展体验》第 12 张自动收入，进入三年藏书分堆'
          : `序章轮抽第 ${ev.draftRound} 轮完成，剩余牌包顺时针传递`;
      }
      return ev.draftRound === 9
        ? '序章轮抽第 9 张自动收入，进入三年藏书分堆'
        : `序章轮抽第 ${ev.draftRound} 轮完成，剩余牌包顺时针传递`;
    case 'LIBRARIES_SPLIT': {
      const splitLabel =
        state.board.activeEnchantmentId === 'EK_02_EXTENDED_EXPERIENCE' ? '4+4+4' : '3+3+3';
      return `${nameOf(ev.playerId)} 完成了三年藏书（${splitLabel}）构筑`;
    }
    case 'CARD_TRANSFERRED':
      return `${nameOf(ev.fromPlayerId)} 将 ${cardName(ev.cardId)} 移交给了 ${nameOf(ev.toPlayerId)}`;
    case 'DICE_ROLLED':
      return `掷出 ${SEASON_LABELS[ev.season].zh}季 季节骰（共 ${ev.results.length} 颗）`;
    case 'DIE_PICKED':
      return `${nameOf(ev.playerId)} 挑选了骰子 ${ev.dieId}`;
    case 'DIE_REROLLED':
      return `${nameOf(ev.playerId)} 重掷了季节骰 ${ev.dieId}`;
    case 'ENERGY_GAINED':
      return `${nameOf(ev.playerId)} 获得 ${ev.energies.map((e) => ELEMENT_LABELS[e].zh).join('、')} 能量`;
    case 'ENERGY_LOST':
      return `${nameOf(ev.playerId)} 失去 ${ev.energies.map((e) => ELEMENT_LABELS[e].zh).join('、')} 能量`;
    case 'ENERGY_TRANSMUTED':
      return `${nameOf(ev.playerId)} 晶化 ${ev.energies.length} 枚能量，获得 ${ev.crystalsGained} 水晶`;
    case 'CRYSTALS_CHANGED':
      return `${nameOf(ev.playerId)} 水晶 ${ev.delta >= 0 ? `+${ev.delta}` : ev.delta}（当前 ${ev.newTotal}）`;
    case 'SUMMONING_GAUGE_CHANGED':
      return `${nameOf(ev.playerId)} 召唤等级 ${ev.delta >= 0 ? `+${ev.delta}` : ev.delta}（当前 ${ev.newGauge}）`;
    case 'BONUS_ACTION_USED':
      return `${nameOf(ev.playerId)} 使用了第 ${ev.bonusesUsed} 次奖励行动（${BONUS_ACTION_META[ev.bonusType]?.label ?? ev.bonusType}）`;
    case 'CARD_SUMMONED':
      return `${nameOf(ev.playerId)} ${ev.source === 'FREE_EFFECT' ? '免费' : ''}召唤了 ${cardName(ev.cardId)}`;
    case 'CARD_ACTIVATED':
      return `${nameOf(ev.playerId)} 横置激活了 ${cardName(ev.cardId)}`;
    case 'CARD_SACRIFICED':
      return `${nameOf(ev.playerId)} 献祭了 ${cardName(ev.cardId)}`;
    case 'CARD_BOUNCED':
      return `${nameOf(ev.playerId)} 将 ${cardName(ev.cardId)} 收回手牌`;
    case 'CARD_DISCARDED': {
      const suffix =
        ev.reason === 'CARD_91_IGRAMUL_BANISHER' ? '（《放逐者伊格拉穆尔》）' : '';
      if (ev.faceUp && ev.cardId !== undefined) {
        return `${nameOf(ev.playerId)} 明置弃置了 ${cardName(ev.cardId)}${suffix}`;
      }
      return `${nameOf(ev.playerId)} 暗置弃置了 1 张卡牌${suffix}`;
    }
    case 'CARD_DRAWN':
      return `${nameOf(ev.playerId)} 抽取并保留了 1 张卡牌`;
    case 'SEASON_CHANGED':
      return `季节交替：${SEASON_LABELS[ev.fromSeason].zh} → ${SEASON_LABELS[ev.toSeason].zh}`;
    case 'YEAR_CHANGED':
      return `跨越新年：第 ${ev.fromYear} 年 → 第 ${ev.toYear} 年（解锁对应藏书）`;
    case 'ENCHANTMENT_REVEALED': {
      const def = getEnchantmentDefinition(ev.enchantmentId);
      return `全局结界启封：【${def.nameZh}】— ${def.summaryZh}`;
    }
    case 'SPECIAL_ABILITY_TOKENS_REVEALED':
      return `全体法师公开了各自的个人特殊能力标记`;
    case 'SPECIAL_ABILITY_TOKEN_USED': {
      const tdef = getSpecialAbilityTokenDefinition(ev.tokenId);
      return `${nameOf(ev.playerId)} 发动了能力标记 #${tdef.tokenNumber}（${tdef.summaryZh}）`;
    }
    case 'SHIELD_OF_ZIRA_REPLACED':
      return `${nameOf(ev.playerId)} 献祭《齐拉之盾》替代了弃牌/献祭并获得 +10 水晶`;
    case 'RAVEN_MIMIC_BOUND':
      return `${nameOf(ev.playerId)} 的《篡位者渡鸦》拟态了 ${nameOf(ev.targetOwnerId)} 的 ${cardName(ev.targetCardId)}`;
    case 'RAVEN_MIMIC_CLEARED':
      return `${nameOf(ev.playerId)} 的《篡位者渡鸦》失去拟态效果，变为白板神仆`;
    case 'RESERVE_PENALTY_CHANGED':
      return `${nameOf(ev.playerId)} 永久储备区上限惩罚变更为 -${ev.permanentReservePenalty}`;
    case 'DESTINY_DIE_ROLLED': {
      const face = DIE_OF_DESTINY_FACES[ev.faceIndex];
      const faceLabel = face ? formatDestinyFace(face).labelZh : `面#${ev.faceIndex}`;
      return `${nameOf(ev.playerId)} 投掷命运之骰：掷出【${faceLabel}】（+${ev.destinyPointsGained} 命运点，当前 ${ev.newDestinyPoints}）`;
    }
    case 'CARD_STRAIGHTENED':
      return `${nameOf(ev.playerId)} 的 ${cardName(ev.cardId)} 重新竖直（可再次激活）`;
    case 'CRYSTAL_GAIN_BLOCKED':
      return `${nameOf(ev.playerId)} 因《伊奥的仆从》被阻断了 +${ev.blockedAmount} 水晶获取`;
    case 'DEADBOLT_PLACED':
      return `${nameOf(ev.sourcePlayerId)} 的《阿戈斯缠绕藤》锁死了 ${nameOf(ev.targetPlayerId)} 的 ${cardName(ev.targetCardId)}`;
    case 'DEADBOLT_CLEARED':
      return `《阿戈斯缠绕藤》的锁死效果已解除`;
    case 'URMIAN_TRAP_TRIGGERED':
      return `${nameOf(ev.cageOwnerId)} 的《乌尔姆心灵牢笼》拦截了 ${nameOf(ev.victimPlayerId)} 的 ${cardName(ev.incomingCardId)}（选择：${
        ev.action === 'DISCARD_INCOMING' ? '放弃并弃置该牌' : '献祭己方另1张牌放行'
      }）`;
    case 'HAND_REVEALED': {
      const details = ev.revealedHands
        .map((h) => {
          const cardsText =
            h.cards.length > 0 ? h.cards.map((c) => cardName(c.cardId)).join('、') : '无手牌';
          return `${nameOf(h.playerId)}（${cardsText}）`;
        })
        .join('；');
      return `${nameOf(ev.sourcePlayerId)} 的《放逐者伊格拉穆尔》宣告了 ${cardName(ev.declaredCardId)}，公开手牌：${details || '无对手'}`;
    }
    case 'CARD_REMOVED_FROM_GAME':
      return `${ev.playerId ? `${nameOf(ev.playerId)} 的 ` : ''}${cardName(ev.cardId)} 已被彻底移出游戏`;
    case 'OTUS_ZONE_UPDATED':
      return `奥图斯公共召唤区已更新（当前 ${ev.cards.length} 张明置力量牌）`;
    case 'GAME_ENDED':
      return `对局结束！胜者：${ev.winnerIds.map(nameOf).join('、')}`;
    default:
      return null;
  }
}

export function isDuplicateSacrificeDiscard(
  logs: readonly StructuredLogEntry[],
  index: number,
): boolean {
  const ev = logs[index]?.event;
  if (!ev || ev.type !== 'CARD_DISCARDED') return false;
  for (let i = index - 1; i >= 0; i--) {
    const prev = logs[i]!.event;
    if (
      prev.type === 'ENERGY_LOST' &&
      prev.from === 'CARD_CONTAINER' &&
      prev.sourceCardInstanceId === ev.cardInstanceId
    ) {
      continue;
    }
    return (
      prev.type === 'CARD_SACRIFICED' &&
      prev.playerId === ev.playerId &&
      prev.cardInstanceId === ev.cardInstanceId
    );
  }
  return false;
}

export function GameLogDrawer({ state, logs, onClose }: Props) {
  const groups = new Map<string, { label: string; items: { id: number; text: string }[] }>();

  for (let i = 0; i < logs.length; i++) {
    if (isDuplicateSacrificeDiscard(logs, i)) continue;
    const entry = logs[i]!;
    const text = formatEventText(state, entry.event);
    if (!text) continue;
    const key = `Y${entry.year}_${entry.season}_R${entry.round}`;
    if (!groups.has(key)) {
      groups.set(key, {
        label: `第 ${entry.year} 年 · ${SEASON_LABELS[entry.season].zh}季 · 第 ${entry.round} 轮`,
        items: [],
      });
    }
    groups.get(key)!.items.push({ id: entry.id, text });
  }

  const orderedGroups = [...groups.values()].reverse();

  return (
    <div className="fixed inset-y-0 right-0 z-30 w-96 max-w-full bg-slate-900/97 border-l border-slate-700 shadow-2xl flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700">
        <h3 className="font-bold text-white">对局日志（按 年·季·轮 分组）</h3>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 hover:text-white px-2 py-1 cursor-pointer"
        >
          ✕
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {orderedGroups.map((group, gi) => (
          <div key={gi} className="space-y-1.5">
            <div className="text-xs font-bold text-amber-300 bg-amber-500/10 border border-amber-400/25 rounded px-2.5 py-1">
              {group.label}
            </div>
            <ul className="space-y-1 pl-2 border-l border-slate-700">
              {[...group.items].reverse().map((item) => (
                <li key={item.id} className="text-xs text-slate-300 leading-relaxed">
                  {item.text}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
