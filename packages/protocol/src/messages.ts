import { z } from 'zod';
import { PlayerCommandSchema } from './commands';
import { GameConfigSchema } from './config';
import { DomainEventSchema } from './events';

export const RoomStatusSchema = z.enum([
  'WAITING',
  'STARTING',
  'IN_GAME',
  'PAUSED',
  'FINISHED',
  'ABORTED',
  'CLOSED',
]);
export type RoomStatus = z.infer<typeof RoomStatusSchema>;

export const RoomSeatSchema = z.object({
  seatIndex: z.number().int().min(0).max(3),
  playerId: z.string(),
  nickname: z.string(),
  ready: z.boolean(),
  online: z.boolean(),
  isHost: z.boolean(),
  isBot: z.boolean(),
  reconnectDeadlineTs: z.number().int().optional(),
  latencyMs: z.number().int().min(0).max(99999).optional(),
});
export type RoomSeat = z.infer<typeof RoomSeatSchema>;

export const RoomSpectatorSchema = z.object({
  playerId: z.string(),
  nickname: z.string(),
  online: z.boolean(),
});
export type RoomSpectator = z.infer<typeof RoomSpectatorSchema>;

export const RoomChatEntrySchema = z.object({
  id: z.string(),
  senderId: z.string(),
  senderName: z.string(),
  text: z.string(),
  ts: z.number().int(),
});
export type RoomChatEntry = z.infer<typeof RoomChatEntrySchema>;

export const RoomPublicSnapshotSchema = z.object({
  roomId: z.string(),
  roomCode: z.string(),
  roomName: z.string().optional(),
  hostId: z.string(),
  status: RoomStatusSchema,
  hasPassword: z.boolean(),
  config: GameConfigSchema,
  seats: z.array(RoomSeatSchema),
  spectators: z.array(RoomSpectatorSchema),
  turnClockInitialSec: z.number().int().positive(),
  turnClockIncrementSec: z.number().int().nonnegative(),
  stateVersion: z.number().int().nonnegative(),
  matchId: z.string().nullable(),
  recentChat: z.array(RoomChatEntrySchema),
});
export type RoomPublicSnapshot = z.infer<typeof RoomPublicSnapshotSchema>;

export const LobbyRoomSummarySchema = z.object({
  roomId: z.string(),
  roomCode: z.string(),
  roomName: z.string(),
  hostId: z.string(),
  hostNickname: z.string(),
  status: RoomStatusSchema,
  hasPassword: z.boolean(),
  config: GameConfigSchema,
  seats: z.array(RoomSeatSchema),
  spectatorCount: z.number().int().nonnegative(),
  turnClockInitialSec: z.number().int().positive(),
  turnClockIncrementSec: z.number().int().nonnegative(),
  updatedAt: z.number().int(),
});
export type LobbyRoomSummary = z.infer<typeof LobbyRoomSummarySchema>;

export const LobbyPlayerStatusSchema = z.enum([
  'IN_LOBBY',
  'IN_ROOM',
  'IN_GAME',
  'SPECTATING',
]);
export type LobbyPlayerStatus = z.infer<typeof LobbyPlayerStatusSchema>;

export const LobbyPlayerPresenceSchema = z.object({
  playerId: z.string(),
  nickname: z.string(),
  status: LobbyPlayerStatusSchema,
  roomCode: z.string().nullable(),
  roomName: z.string().nullable(),
  latencyMs: z.number().int().min(0).max(99999).optional(),
  isAccount: z.boolean().optional(),
});
export type LobbyPlayerPresence = z.infer<typeof LobbyPlayerPresenceSchema>;

export const LeaderboardEntrySchema = z.object({
  rank: z.number().int().positive(),
  playerId: z.string(),
  nickname: z.string(),
  isAccount: z.boolean(),
  eloRating: z.number().int(),
  gamesPlayed: z.number().int().nonnegative(),
  wins: z.number().int().nonnegative(),
  winRate: z.number().min(0).max(100),
  avgPrestige: z.number().int(),
  highestPrestige: z.number().int(),
  online: z.boolean(),
});
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;

export const LobbySnapshotPayloadSchema = z.object({
  rooms: z.array(LobbyRoomSummarySchema),
  players: z.array(LobbyPlayerPresenceSchema),
  lobbyChat: z.array(RoomChatEntrySchema),
  leaderboard: z.array(LeaderboardEntrySchema).optional(),
  serverTs: z.number().int(),
});
export type LobbySnapshotPayload = z.infer<typeof LobbySnapshotPayloadSchema>;

export const LIGHT_ACCOUNT_EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export function isValidLightAccountEmail(raw: string | undefined): raw is string {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (trimmed.length < 5 || trimmed.length > 120) return false;
  return LIGHT_ACCOUNT_EMAIL_REGEX.test(trimmed);
}

export const AuthModeSchema = z.enum(['guest', 'login', 'register']);
export type AuthMode = z.infer<typeof AuthModeSchema>;

export const RecoverableRoomSummarySchema = z.object({
  roomId: z.string(),
  roomCode: z.string(),
  roomName: z.string(),
  status: RoomStatusSchema,
  role: z.enum(['PLAYER', 'SPECTATOR']),
  hasPassword: z.boolean(),
  playerCount: z.number().int().positive(),
  seatedCount: z.number().int().nonnegative(),
  otherHumanCount: z.number().int().nonnegative(),
});
export type RecoverableRoomSummary = z.infer<typeof RecoverableRoomSummarySchema>;

export const UndoVoteDecisionSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']);
export type UndoVoteDecision = z.infer<typeof UndoVoteDecisionSchema>;

export const UndoOutcomeSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED']);
export type UndoOutcome = z.infer<typeof UndoOutcomeSchema>;

export const PendingUndoRequestSchema = z.object({
  requestId: z.string().min(1).max(64),
  requesterId: z.string().min(1),
  requesterName: z.string(),
  actionSummary: z.string(),
  includesBotActions: z.boolean().optional(),
  stateVersion: z.number().int().nonnegative(),
  createdAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().nonnegative(),
  serverNow: z.number().int().nonnegative().optional(),
  approverIds: z.array(z.string()),
  votes: z.record(UndoVoteDecisionSchema),
});
export type PendingUndoRequest = z.infer<typeof PendingUndoRequestSchema>;

export const UndoPreviewActionSchema = z.object({
  actionSummary: z.string(),
  includesBotActions: z.boolean(),
});
export type UndoPreviewAction = z.infer<typeof UndoPreviewActionSchema>;

export const UndoStateSummarySchema = z.object({
  enabled: z.boolean(),
  maxPerPlayer: z.number().int().nonnegative(),
  remainingByPlayer: z.record(z.number().int().nonnegative()),
  canRequest: z.boolean(),
  cannotRequestReason: z.string().optional(),
  previewAction: UndoPreviewActionSchema.nullable().optional(),
  pendingRequest: PendingUndoRequestSchema.nullable(),
});
export type UndoStateSummary = z.infer<typeof UndoStateSummarySchema>;

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('AUTH_HELLO'),
    payload: z.object({
      sessionToken: z.string().min(1).optional(),
      nickname: z.string().trim().min(1).max(24).optional(),
      authMode: AuthModeSchema.optional(),
      accountId: z.string().trim().min(1).max(120).optional(),
      forceTakeover: z.boolean().optional(),
      autoRejoin: z.boolean().optional(),
    }),
  }),
  z.object({
    type: z.literal('AUTH_UPDATE_NICKNAME'),
    payload: z.object({
      nickname: z.string().trim().min(1).max(24),
    }),
  }),
  z.object({
    type: z.literal('LOBBY_LIST_REQUEST'),
    payload: z.object({}),
  }),
  z.object({
    type: z.literal('LOBBY_CHAT_SEND'),
    payload: z.object({
      text: z.string().trim().min(1).max(300),
    }),
  }),
  z.object({
    type: z.literal('ROOM_CREATE'),
    payload: z.object({
      config: GameConfigSchema,
      roomName: z.string().trim().min(1).max(36).optional(),
      password: z.string().max(32).optional(),
      turnClockInitialSec: z.number().int().min(30).max(7200).optional(),
      turnClockIncrementSec: z.number().int().min(0).max(300).optional(),
    }),
  }),
  z.object({
    type: z.literal('ROOM_JOIN'),
    payload: z.object({
      roomCode: z.string().trim().min(4).max(12),
      password: z.string().max(32).optional(),
      asSpectator: z.boolean().optional(),
    }),
  }),
  z.object({
    type: z.literal('ROOM_LEAVE'),
    payload: z.object({
      roomCode: z.string().trim().min(4).max(12).optional(),
      abandon: z.boolean().optional(),
    }),
  }),
  z.object({
    type: z.literal('ROOM_UPDATE_CONFIG'),
    payload: z.object({
      config: GameConfigSchema,
    }),
  }),
  z.object({
    type: z.literal('ROOM_KICK'),
    payload: z.object({
      targetPlayerId: z.string().min(1),
    }),
  }),
  z.object({
    type: z.literal('ROOM_ADD_BOT'),
    payload: z.object({
      nickname: z.string().trim().min(1).max(24).optional(),
    }),
  }),
  z.object({
    type: z.literal('ROOM_REMOVE_BOT'),
    payload: z.object({
      botPlayerId: z.string().min(1),
    }),
  }),
  z.object({
    type: z.literal('ROOM_READY'),
    payload: z.object({
      ready: z.boolean(),
    }),
  }),
  z.object({
    type: z.literal('ROOM_START_GAME'),
    payload: z.object({}),
  }),
  z.object({
    type: z.literal('ROOM_REMATCH'),
    payload: z.object({}),
  }),
  z.object({
    type: z.literal('GAME_COMMAND'),
    payload: z.object({
      clientSeq: z.number().int().nonnegative(),
      expectedVersion: z.number().int().nonnegative(),
      command: PlayerCommandSchema,
    }),
  }),
  z.object({
    type: z.literal('GAME_UNDO_REQUEST'),
    payload: z.object({
      targetVersion: z.number().int().nonnegative().optional(),
    }),
  }),
  z.object({
    type: z.literal('GAME_UNDO_RESPOND'),
    payload: z.object({
      requestId: z.string().min(1).max(64),
      decision: z.enum(['APPROVE', 'REJECT', 'CANCEL']),
    }),
  }),
  z.object({
    type: z.literal('SYNC_REQUEST'),
    payload: z.object({
      lastKnownVersion: z.number().int().nonnegative(),
    }),
  }),
  z.object({
    type: z.literal('CHAT_SEND'),
    payload: z.object({
      text: z.string().trim().min(1).max(300),
    }),
  }),
  z.object({
    type: z.literal('PING'),
    payload: z.object({
      ts: z.number().int(),
      rttMs: z.number().int().min(0).max(99999).optional(),
    }),
  }),
]);

export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export const ServerMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('AUTH_WELCOME'),
    payload: z.object({
      playerId: z.string(),
      nickname: z.string().optional(),
      sessionToken: z.string(),
      activeRoomCode: z.string().optional(),
      autoRejoined: z.boolean().optional(),
      recoverableRoom: RecoverableRoomSummarySchema.optional(),
      authMode: z.enum(['guest', 'account']).optional(),
      accountId: z.string().nullable().optional(),
    }),
  }),
  z.object({
    type: z.literal('AUTH_TAKEOVER_REQUIRED'),
    payload: z.object({
      accountId: z.string(),
      nickname: z.string(),
      inRoom: z.boolean(),
      inGame: z.boolean(),
      roomCode: z.string().nullable().optional(),
      message: z.string(),
    }),
  }),
  z.object({
    type: z.literal('LOBBY_SNAPSHOT'),
    payload: LobbySnapshotPayloadSchema,
  }),
  z.object({
    type: z.literal('LOBBY_CHAT_MESSAGE'),
    payload: RoomChatEntrySchema,
  }),
  z.object({
    type: z.literal('ROOM_UPDATED'),
    payload: z.object({
      room: z.record(z.unknown()),
    }),
  }),
  z.object({
    type: z.literal('GAME_STATE_SNAPSHOT'),
    payload: z.object({
      stateVersion: z.number().int().nonnegative(),
      view: z.record(z.unknown()),
      recentEvents: z.array(DomainEventSchema),
      canUndo: z.boolean().optional(),
      undoState: UndoStateSummarySchema.optional(),
    }),
  }),
  z.object({
    type: z.literal('GAME_PATCH_EVENTS'),
    payload: z.object({
      fromVersion: z.number().int().nonnegative(),
      stateVersion: z.number().int().nonnegative(),
      events: z.array(DomainEventSchema),
      view: z.record(z.unknown()),
      canUndo: z.boolean().optional(),
      undoState: UndoStateSummarySchema.optional(),
    }),
  }),
  z.object({
    type: z.literal('GAME_UNDO_STATE'),
    payload: z.object({
      undoState: UndoStateSummarySchema,
      notice: z.string().optional(),
      outcome: UndoOutcomeSchema.optional(),
    }),
  }),
  z.object({
    type: z.literal('COMMAND_ACK'),
    payload: z.object({
      clientSeq: z.number().int().nonnegative(),
      ok: z.boolean(),
      errorCode: z.string().optional(),
      message: z.string().optional(),
    }),
  }),
  z.object({
    type: z.literal('TIMER_TICK'),
    payload: z.object({
      playerClocks: z.record(z.number()),
      activePlayerId: z.string().nullable(),
      activePlayerIds: z.array(z.string()).optional(),
    }),
  }),
  z.object({
    type: z.literal('PLAYER_PRESENCE'),
    payload: z.object({
      playerId: z.string(),
      online: z.boolean(),
      reconnectDeadlineTs: z.number().int().optional(),
    }),
  }),
  z.object({
    type: z.literal('CHAT_MESSAGE'),
    payload: RoomChatEntrySchema,
  }),
  z.object({
    type: z.literal('ERROR'),
    payload: z.object({
      errorCode: z.string(),
      message: z.string(),
    }),
  }),
  z.object({
    type: z.literal('PLAYER_LATENCIES'),
    payload: z.object({
      latencies: z.record(z.number().int().min(0).max(99999)),
    }),
  }),
  z.object({
    type: z.literal('PONG'),
    payload: z.object({
      ts: z.number().int(),
      serverTs: z.number().int(),
    }),
  }),
]);

export type ServerMessage = z.infer<typeof ServerMessageSchema>;
