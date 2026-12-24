import type { GameState } from '@seasons/engine';
import {
  ALL_SPECIAL_ABILITY_TOKENS,
  EK_SPECIAL_ABILITY_TOKENS,
  POD_SPECIAL_ABILITY_TOKENS,
  getSpecialAbilityTokenDefinition,
  type SpecialAbilityTokenDefinition,
  type SpecialAbilityTokenId,
} from '@seasons/game-data';
import type { ExpansionId } from '@seasons/protocol';

export const TOKEN_DRAW_SETTLE_MS = 140;
export const TOKEN_DEAL_STAGGER_MS = 105;
export const TOKEN_FLIP_START_MS = 500;
export const TOKEN_FLIP_STAGGER_MS = 165;
export const TOKEN_FLIP_DURATION_MS = 440;
export const TOKEN_SEAL_MS = 250;

export interface SpecialAbilityDrawPayload {
  id: string;
  playerId: string;
  playerName: string;
  tokens: readonly SpecialAbilityTokenDefinition[];
  poolCount: number;
  expansions: readonly ExpansionId[];
  isHotseatSecret: boolean;
}

export function resolveSpecialAbilityPoolCount(expansions: readonly ExpansionId[]): number {
  const hasEk = expansions.includes('ENCHANTED_KINGDOM');
  const hasPod = expansions.includes('PATH_OF_DESTINY');
  if (hasEk && hasPod) return ALL_SPECIAL_ABILITY_TOKENS.length;
  if (hasPod) return POD_SPECIAL_ABILITY_TOKENS.length;
  if (hasEk) return EK_SPECIAL_ABILITY_TOKENS.length;
  return ALL_SPECIAL_ABILITY_TOKENS.length;
}

export function shouldShowSpecialAbilityDrawRitual(params: {
  revealedPlayerIds: readonly string[];
  viewerPlayerId: string;
  candidates: readonly SpecialAbilityTokenId[];
  phase: GameState['phase'];
  isSpectator: boolean;
  isBotViewer: boolean;
  blockedByOtherOverlay: boolean;
}): boolean {
  if (params.blockedByOtherOverlay) return false;
  if (params.isSpectator || params.isBotViewer) return false;
  if (params.phase === 'GAME_OVER') return false;
  if (params.candidates.length === 0) return false;
  if (params.revealedPlayerIds.includes(params.viewerPlayerId)) return false;
  return true;
}

export function buildSpecialAbilityDrawPayload(params: {
  id: string;
  playerId: string;
  playerName: string;
  candidates: readonly SpecialAbilityTokenId[];
  expansions: readonly ExpansionId[];
  isHotseatSecret: boolean;
}): SpecialAbilityDrawPayload | null {
  if (params.candidates.length === 0) return null;
  const tokens = params.candidates.map((tid) => getSpecialAbilityTokenDefinition(tid));
  return {
    id: params.id,
    playerId: params.playerId,
    playerName: params.playerName,
    tokens,
    poolCount: resolveSpecialAbilityPoolCount(params.expansions),
    expansions: params.expansions,
    isHotseatSecret: params.isHotseatSecret,
  };
}

export function formatTokenPrestigeModifier(def: SpecialAbilityTokenDefinition): {
  label: string;
  tone: 'emerald' | 'sky' | 'rose' | 'slate';
} {
  if (def.prestigeModifier === 'HAND_CARD_PLUS_3') {
    return { label: '常时 · 残余手牌 +3 分/张', tone: 'emerald' };
  }
  if (def.prestigeModifier > 0) {
    return { label: `使用后 +${def.prestigeModifier} 声望`, tone: 'sky' };
  }
  if (def.prestigeModifier < 0) {
    return { label: `使用后 ${def.prestigeModifier} 声望`, tone: 'rose' };
  }
  return { label: '使用后 0 声望修正', tone: 'slate' };
}
