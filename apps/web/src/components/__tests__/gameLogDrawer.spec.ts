import { describe, expect, it } from 'vitest';
import type { GameState } from '@seasons/engine';
import type { StructuredLogEntry } from '../../adapters/GameClientAdapter';
import { formatEventText, isDuplicateSacrificeDiscard } from '../GameLogDrawer';

const mockState = {
  players: [
    { id: 'p1', name: '玩家一' },
    { id: 'p2', name: '玩家二' },
    { id: 'p3', name: '玩家三' },
  ],
} as unknown as GameState;

function makeLog(id: number, event: StructuredLogEntry['event']): StructuredLogEntry {
  return {
    id,
    year: 1,
    month: 1,
    season: 'winter',
    round: 1,
    event,
  };
}

describe('GameLogDrawer log formatting', () => {
  it('formats HAND_REVEALED with each opponent revealed cards and empty hands', () => {
    const text = formatEventText(mockState, {
      type: 'HAND_REVEALED',
      sourcePlayerId: 'p1',
      declaredCardId: 72,
      revealedHands: [
        {
          playerId: 'p2',
          cards: [
            { cardInstanceId: 'c1', cardId: 72 },
            { cardInstanceId: 'c2', cardId: 1 },
          ],
        },
        {
          playerId: 'p3',
          cards: [],
        },
      ],
    });
    expect(text).toBe(
      '玩家一 的《放逐者伊格拉穆尔》宣告了 《熔岩之核》，公开手牌：玩家二（《熔岩之核》、《风之护符》）；玩家三（无手牌）',
    );
  });

  it('formats CARD_DISCARDED for face-up Igramul discard and hides card identity when face-down', () => {
    const igramulDiscard = formatEventText(mockState, {
      type: 'CARD_DISCARDED',
      playerId: 'p2',
      cardInstanceId: 'c1',
      cardId: 72,
      faceUp: true,
      reason: 'CARD_91_IGRAMUL_BANISHER',
    });
    expect(igramulDiscard).toBe('玩家二 明置弃置了 《熔岩之核》（《放逐者伊格拉穆尔》）');

    const regularFaceUp = formatEventText(mockState, {
      type: 'CARD_DISCARDED',
      playerId: 'p2',
      cardInstanceId: 'c2',
      cardId: 1,
      faceUp: true,
      reason: 'CARD_36_DISCARD',
    });
    expect(regularFaceUp).toBe('玩家二 明置弃置了 《风之护符》');

    const faceDown = formatEventText(mockState, {
      type: 'CARD_DISCARDED',
      playerId: 'p3',
      cardInstanceId: 'hidden',
      cardId: undefined,
      faceUp: false,
      reason: 'CARD_02_FIRE_AMULET',
    });
    expect(faceDown).toBe('玩家三 暗置弃置了 1 张卡牌');

    // Even if cardId were somehow present with faceUp=false, never reveal it
    const faceDownDefensive = formatEventText(mockState, {
      type: 'CARD_DISCARDED',
      playerId: 'p3',
      cardInstanceId: 'c3',
      cardId: 72,
      faceUp: false,
      reason: 'SECRET',
    });
    expect(faceDownDefensive).toBe('玩家三 暗置弃置了 1 张卡牌');
  });

  it('deduplicates CARD_DISCARDED emitted immediately after CARD_SACRIFICED', () => {
    const logs: StructuredLogEntry[] = [
      makeLog(1, {
        type: 'CARD_SACRIFICED',
        playerId: 'p1',
        cardInstanceId: 'cup_1',
        cardId: 1,
        reason: 'ACTIVATE',
      }),
      makeLog(2, {
        type: 'ENERGY_LOST',
        playerId: 'p1',
        energies: ['water'],
        from: 'CARD_CONTAINER',
        sourceCardInstanceId: 'cup_1',
        reason: 'CONTAINER_CLEARED_ACTIVATE',
      }),
      makeLog(3, {
        type: 'CARD_DISCARDED',
        playerId: 'p1',
        cardInstanceId: 'cup_1',
        cardId: 1,
        faceUp: true,
        reason: 'ACTIVATE',
      }),
      makeLog(4, {
        type: 'CARD_DISCARDED',
        playerId: 'p2',
        cardInstanceId: 'm_p2',
        cardId: 72,
        faceUp: true,
        reason: 'CARD_91_IGRAMUL_BANISHER',
      }),
    ];

    expect(isDuplicateSacrificeDiscard(logs, 2)).toBe(true);
    expect(isDuplicateSacrificeDiscard(logs, 3)).toBe(false);
  });
});
