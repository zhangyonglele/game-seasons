import type { CardInstance, GameState, PlayerState } from '@seasons/engine';
import {
  getEnchantmentDefinition,
  getSpecialAbilityTokenDefinition,
  type Season,
} from '@seasons/game-data';

export type PreludePhase =
  | 'PRELUDE_DRAFT'
  | 'PRELUDE_TWIST_OF_FATE'
  | 'PRELUDE_SPLIT'
  | 'PRELUDE_TOKEN_PICK';

export const OPENING_CURTAIN_PHASE_MS = 980;
export const OPENING_HAND_DEAL_START_MS = 920;
export const OPENING_LIBRARY_SPARK_START_MS = 860;
export const OPENING_TOTAL_DURATION_MS = 2350;

export interface TournamentOpeningPayload {
  id: string;
  season: Season;
  year: 1 | 2 | 3;
  firstPlayerName: string;
  firstPlayerColor: PlayerState['color'];
  viewerName: string;
  handCards: CardInstance[];
  year2Count: number;
  year3Count: number;
  enchantmentNameZh: string | null;
  revealedTokenSummaryZh: string | null;
  fromTokenPick: boolean;
  hasPoolDrawRitual: boolean;
}

export interface OpeningParticleSpec {
  id: number;
  startX: number; // vw %
  startY: number; // vh %
  dx: number; // px
  dy: number; // px
  size: number; // px
  delayMs: number;
  durationMs: number;
  spinFrom: number;
  spinTo: number;
  tone: 'gold' | 'frost' | 'violet';
  opacity: number;
}

export function isPreludePhaseName(phase: GameState['phase']): phase is PreludePhase {
  return (
    phase === 'PRELUDE_DRAFT' ||
    phase === 'PRELUDE_TWIST_OF_FATE' ||
    phase === 'PRELUDE_SPLIT' ||
    phase === 'PRELUDE_TOKEN_PICK'
  );
}

/**
 * 判断是否应当触发「序章封缄 → 西迪特锦标赛启幕」转场动效：
 * 仅在上一状态处于序章阶段、新状态正式切入第 1 年第 1 轮正局（非终局）时触发，
 * 断线重连、中途刷新或直接进入正局的教学局均不会误触发。
 */
export function shouldTriggerTournamentOpening(
  prevPhase: GameState['phase'],
  nextState: Pick<GameState, 'phase' | 'board'>,
): boolean {
  if (!isPreludePhaseName(prevPhase)) return false;
  if (isPreludePhaseName(nextState.phase)) return false;
  if (nextState.phase === 'GAME_OVER') return false;
  return nextState.board.year === 1 && nextState.board.round === 1;
}

export function buildTournamentOpeningPayload(params: {
  id: string;
  prevPhase: GameState['phase'];
  state: GameState;
  viewerPlayerId: string;
  hasPoolDrawRitual: boolean;
}): TournamentOpeningPayload {
  const { id, prevPhase, state, viewerPlayerId, hasPoolDrawRitual } = params;
  const viewer = state.players.find((p) => p.id === viewerPlayerId) ?? state.players[0]!;
  const firstPlayer = state.players[state.firstPlayerIndex] ?? state.players[0]!;
  const enchantmentDef = state.board.activeEnchantmentId
    ? getEnchantmentDefinition(state.board.activeEnchantmentId)
    : null;
  const fromTokenPick = prevPhase === 'PRELUDE_TOKEN_PICK';
  const revealedTokenDef =
    fromTokenPick && viewer.specialAbilityTokenId
      ? getSpecialAbilityTokenDefinition(viewer.specialAbilityTokenId)
      : null;

  return {
    id,
    season: state.board.season,
    year: state.board.year,
    firstPlayerName: firstPlayer.name,
    firstPlayerColor: firstPlayer.color,
    viewerName: viewer.name,
    handCards: [...viewer.hand],
    year2Count: viewer.libraryYear2.length,
    year3Count: viewer.libraryYear3.length,
    enchantmentNameZh: enchantmentDef?.nameZh ?? null,
    revealedTokenSummaryZh: revealedTokenDef
      ? `能力标记 #${revealedTokenDef.tokenNumber} · ${revealedTokenDef.summaryZh}`
      : null,
    fromTokenPick,
    hasPoolDrawRitual,
  };
}

/** 生成确定性、轻量 GPU 友好的开局星辉/霜晶粒子轨 */
export function buildOpeningParticles(seedNonce: number, count = 20): OpeningParticleSpec[] {
  const list: OpeningParticleSpec[] = [];
  for (let i = 0; i < count; i++) {
    const h1 = ((i * 41 + seedNonce * 17 + 13) % 97) / 97;
    const h2 = ((i * 59 + seedNonce * 23 + 29) % 89) / 89;
    const h3 = ((i * 73 + seedNonce * 31 + 37) % 83) / 83;
    const angle = (i / count) * Math.PI * 2 + h1 * 0.45;
    const dist = 110 + h2 * 230;
    const tone: OpeningParticleSpec['tone'] =
      i % 3 === 0 ? 'gold' : i % 3 === 1 ? 'frost' : 'violet';

    list.push({
      id: i,
      startX: 50 + Math.cos(angle) * (6 + h3 * 16),
      startY: 46 + Math.sin(angle) * (5 + h1 * 14),
      dx: Math.round(Math.cos(angle) * dist),
      dy: Math.round(Math.sin(angle) * dist - 24),
      size: i % 4 === 0 ? 14 : i % 2 === 0 ? 10 : 7,
      delayMs: Math.round(140 + h3 * 520),
      durationMs: Math.round(1350 + h1 * 550),
      spinFrom: Math.round(h2 * 90),
      spinTo: Math.round(h2 * 90 + (i % 2 === 0 ? 140 : -140)),
      tone,
      opacity: 0.62 + h3 * 0.34,
    });
  }
  return list;
}
