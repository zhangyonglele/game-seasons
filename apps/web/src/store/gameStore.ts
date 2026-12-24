import {
  getExpectedActorId,
  pickRandomBotCommand,
  type CardInstance,
  type DispatchResult,
  type GameState,
} from '@seasons/engine';
import type { EnchantmentId, PlayerCount } from '@seasons/game-data';
import type {
  EnchantmentMode,
  ExpansionId,
  GameConfig,
  GameDifficulty,
  PlayerCommand,
} from '@seasons/protocol';
import { create } from 'zustand';
import type { GameClientAdapter, StructuredLogEntry } from '../adapters/GameClientAdapter';
import { LocalHotseatAdapter } from '../adapters/LocalHotseatAdapter';
import {
  WebSocketAdapter,
  readSavedOnlineSessionHint,
  resolveDefaultWebSocketUrl,
  type OnlineClientSnapshot,
} from '../adapters/WebSocketAdapter';
import {
  TUTORIAL_PLAYER_ID,
  TUTORIAL_SEED,
  TUTORIAL_STEPS,
  resolveTutorialStepIndex,
  type TutorialTargetId,
} from '../tutorial/tutorialConfig';

export interface SeatConfig {
  id: string;
  name: string;
  isBot: boolean;
}

export interface LocalMatchOptions {
  playerCount: PlayerCount;
  difficulty?: GameDifficulty;
  seats: SeatConfig[];
  useBgaBalanceErrata: boolean;
  finiteEnergyPool: boolean;
  hotseatPrivacyShield: boolean;
  /** 是否开启每轮手动掷骰与开局抽骰仪式（默认开启） */
  manualDiceRoll?: boolean;
  expansions?: ExpansionId[];
  enchantmentMode?: EnchantmentMode;
  specifiedEnchantmentId?: EnchantmentId;
  enableSpecialAbilityTokens?: boolean;
  seed?: number;
  initialFirstPlayerIndex?: number;
  presetDeckIndices?: number[];
}

interface GameStoreState {
  adapter: GameClientAdapter | null;
  gameState: GameState | null;
  logs: readonly StructuredLogEntry[];
  canUndo: boolean;
  matchOptions: LocalMatchOptions | null;
  botPlayerIds: ReadonlySet<string>;
  /** 热座传机隐私遮罩当前待确认接管的玩家 ID */
  privacyShieldForPlayerId: string | null;
  /** 最近确认查看桌面的真人玩家 ID */
  lastConfirmedHumanId: string | null;
  /** 顶部轻提示错误或反馈 */
  toastMessage: string | null;
  toastTone: 'error' | 'success' | 'info';
  /** Hover 放大检视卡牌 */
  hoveredCard: { cardId: number; instance?: CardInstance } | null;

  /** 新手交互教学局开关与当前步骤 */
  tutorialActive: boolean;
  tutorialStepIndex: number;
  /** 对局内实时「新手助手」提示条开关 */
  coachEnabled: boolean;
  /** 悬停/点击新手助手建议项时短暂高亮桌面目标区域 */
  coachHighlightTarget: TutorialTargetId | null;
  /** 规则指南弹窗开关（首页与对局内共用） */
  showRulebook: boolean;
  /** 开局「四季骰池抽取仪式」是否已完成（仅在每局第 1 轮首次进入前展示） */
  poolDrawRitualDone: boolean;
  /** 开局「全局结界抽取/启封仪式」是否已完成（仅在启用扩展且抽中结界的新开局展示一次） */
  enchantmentRevealDone: boolean;
  /** 开局「秘密暗抽 3 枚个人特殊能力标记」已展示过的玩家 ID 列表（支持热座多真人各自秘密查看） */
  tokenDrawRevealedPlayerIds: readonly string[];
  /** 骰子音效开关（Web Audio 程序化合成木盘/树脂骰子碰撞与仪式音效） */
  diceSoundEnabled: boolean;

  /** 多人联机模式状态 */
  isOnlineMatch: boolean;
  showOnlineLobby: boolean;
  onlineAdapter: WebSocketAdapter | null;
  online: OnlineClientSnapshot;
  pendingInviteRoomCode: string | null;

  startLocalMatch: (options: LocalMatchOptions) => void;
  startTutorialMatch: () => void;
  returnToHome: () => void;
  openOnlineLobby: (inviteRoomCode?: string | null) => void;
  closeOnlineLobby: () => void;
  connectOnline: (nickname: string, wsUrl?: string) => void;
  loginOnlineAccount: (
    accountId: string,
    options?: { wsUrl?: string; nickname?: string; forceTakeover?: boolean },
  ) => void;
  registerOnlineAccount: (accountId: string, nickname: string, options?: { wsUrl?: string }) => void;
  switchOnlineToGuest: (nickname?: string, options?: { wsUrl?: string }) => void;
  dismissOnlineTakeover: () => void;
  acceptOnlineRejoin: () => void;
  dismissOnlineRejoin: (leaveServerRoom?: boolean) => void;
  disconnectOnline: () => void;
  clearOnlineError: () => void;
  updateOnlineNickname: (nickname: string) => void;
  requestOnlineLobbyList: () => void;
  sendOnlineLobbyChat: (text: string) => void;
  createOnlineRoom: (options: {
    config: GameConfig;
    roomName?: string;
    password?: string;
    turnClockInitialSec?: number;
    turnClockIncrementSec?: number;
  }) => void;
  joinOnlineRoom: (roomCode: string, password?: string, asSpectator?: boolean) => void;
  leaveOnlineRoom: () => void;
  updateOnlineRoomConfig: (config: GameConfig) => void;
  setOnlineReady: (ready: boolean) => void;
  addOnlineBot: (nickname?: string) => void;
  removeOnlineBot: (botPlayerId: string) => void;
  kickOnlinePlayer: (targetPlayerId: string) => void;
  startOnlineGame: () => void;
  rematchOnlineGame: () => void;
  sendOnlineChat: (text: string) => void;
  respondOnlineUndo: (requestId: string, decision: 'APPROVE' | 'REJECT' | 'CANCEL') => void;
  sendCommand: (cmd: PlayerCommand) => DispatchResult;
  undo: () => void;
  confirmPrivacyShield: () => void;
  stepBotIfNeeded: () => void;
  setToast: (msg: string | null, tone?: 'error' | 'success' | 'info') => void;
  setHoveredCard: (info: { cardId: number; instance?: CardInstance } | null) => void;
  nextTutorialStep: () => void;
  prevTutorialStep: () => void;
  exitTutorial: () => void;
  toggleCoach: () => void;
  setCoachHighlightTarget: (target: TutorialTargetId | null) => void;
  setShowRulebook: (open: boolean) => void;
  completePoolDrawRitual: () => void;
  completeEnchantmentReveal: () => void;
  markTokenDrawRevealed: (playerId: string) => void;
  toggleDiceSound: () => void;
}

const botRng = { rngState: 20261209 };

const initialSessionHint = readSavedOnlineSessionHint();

const EMPTY_ONLINE_SNAPSHOT: OnlineClientSnapshot = {
  status: 'DISCONNECTED',
  playerId: null,
  nickname: initialSessionHint.nickname,
  sessionToken: null,
  authMode: initialSessionHint.authMode,
  accountId: initialSessionHint.accountId,
  pendingTakeover: null,
  pendingRecoverableRoom: null,
  sessionReplacedReason: null,
  room: null,
  lobbyRooms: [],
  lobbyPlayers: [],
  lobbyChatMessages: [],
  leaderboard: [],
  lobbyLastUpdatedAt: null,
  stateVersion: 0,
  gameState: null,
  logs: [],
  canUndo: false,
  undoState: null,
  lastUndoNotice: null,
  playerClocks: {},
  clockActivePlayerIds: [],
  myLatencyMs: null,
  playerLatencies: {},
  chatMessages: [],
  lastError: null,
  lastErrorCode: null,
};

function readInviteRoomCodeFromUrl(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    return code ? code.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

const initialInviteCode = readInviteRoomCodeFromUrl();
let onlineUnsubscribe: (() => void) | null = null;

function ensureOnlineAdapter(
  set: (partial: Partial<GameStoreState>) => void,
  get: () => GameStoreState,
): WebSocketAdapter {
  let adapter = get().onlineAdapter;
  if (!adapter) {
    adapter = new WebSocketAdapter();
    onlineUnsubscribe?.();
    onlineUnsubscribe = adapter.subscribe((snap) => {
      const prev = get();
      const hadOnlineGame = prev.isOnlineMatch && prev.gameState !== null;
      const hasOnlineGame = snap.gameState !== null;
      const botIds = new Set(
        (snap.room?.seats ?? []).filter((s) => s.isBot).map((s) => s.playerId),
      );

      let nextToast: { message: string; tone: 'error' | 'success' | 'info' } | undefined;
      if (snap.lastError && snap.lastError !== prev.online.lastError) {
        nextToast = { message: snap.lastError, tone: 'error' };
      } else if (
        snap.lastUndoNotice &&
        snap.lastUndoNotice.id !== prev.online.lastUndoNotice?.id
      ) {
        const tone =
          snap.lastUndoNotice.outcome === 'APPROVED'
            ? 'success'
            : snap.lastUndoNotice.outcome === 'REJECTED'
              ? 'error'
              : 'info';
        nextToast = { message: snap.lastUndoNotice.text, tone };
      }

      set({
        online: snap,
        ...(nextToast !== undefined
          ? { toastMessage: nextToast.message, toastTone: nextToast.tone }
          : {}),
        ...(hasOnlineGame
          ? {
              isOnlineMatch: true,
              showOnlineLobby: false,
              adapter,
              gameState: snap.gameState,
              logs: snap.logs,
              canUndo: snap.canUndo,
              botPlayerIds: botIds,
              privacyShieldForPlayerId: null,
              tutorialActive: false,
              poolDrawRitualDone: hadOnlineGame
                ? prev.poolDrawRitualDone
                : !snap.gameState!.config.manualDiceRoll || snap.stateVersion > 1,
              enchantmentRevealDone: hadOnlineGame
                ? prev.enchantmentRevealDone
                : !snap.gameState!.board.activeEnchantmentId || snap.stateVersion > 1,
              tokenDrawRevealedPlayerIds: hadOnlineGame
                ? prev.tokenDrawRevealedPlayerIds
                : snap.stateVersion > 1
                  ? snap.gameState!.players.map((p) => p.id)
                  : [],
            }
          : prev.isOnlineMatch
            ? {
                isOnlineMatch: false,
                showOnlineLobby: true,
                adapter: null,
                gameState: null,
                logs: [],
                canUndo: false,
                botPlayerIds: new Set(),
              }
            : {}),
      });
    });
    set({ onlineAdapter: adapter });
  }
  return adapter;
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  adapter: null,
  gameState: null,
  logs: [],
  canUndo: false,
  matchOptions: null,
  botPlayerIds: new Set(),
  privacyShieldForPlayerId: null,
  lastConfirmedHumanId: null,
  toastMessage: null,
  toastTone: 'error',
  hoveredCard: null,

  tutorialActive: false,
  tutorialStepIndex: 0,
  coachEnabled: true,
  coachHighlightTarget: null,
  showRulebook: false,
  poolDrawRitualDone: false,
  enchantmentRevealDone: true,
  tokenDrawRevealedPlayerIds: [],
  diceSoundEnabled: true,

  isOnlineMatch: false,
  showOnlineLobby: Boolean(initialInviteCode || initialSessionHint.wasInActiveGame),
  onlineAdapter: null,
  online: EMPTY_ONLINE_SNAPSHOT,
  pendingInviteRoomCode: initialInviteCode,

  startLocalMatch: (options) => {
    const activeSeats = options.seats.slice(0, options.playerCount);
    const seed = options.seed ?? Math.floor(Math.random() * 1_000_000) + 1;
    const manualDiceRoll = options.manualDiceRoll ?? true;
    const adapter = new LocalHotseatAdapter({
      config: {
        playerCount: options.playerCount,
        difficulty: options.difficulty ?? 'APPRENTICE',
        useBgaBalanceErrata: options.useBgaBalanceErrata,
        finiteEnergyPool: options.finiteEnergyPool,
        manualDiceRoll,
        expansions: options.expansions ?? [],
        enchantmentMode: options.enchantmentMode ?? 'RANDOM',
        specifiedEnchantmentId: options.specifiedEnchantmentId,
        enableSpecialAbilityTokens: options.enableSpecialAbilityTokens ?? true,
        seed,
      },
      players: activeSeats.map((s, idx) => ({
        id: s.id,
        name: s.name,
        presetDeckIndex: options.presetDeckIndices?.[idx],
      })),
      initialFirstPlayerIndex: options.initialFirstPlayerIndex,
    });

    const botIds = new Set(activeSeats.filter((s) => s.isBot).map((s) => s.id));
    const humanCount = activeSeats.length - botIds.size;
    const initialState = adapter.getState();
    const expectedActor = getExpectedActorId(initialState);
    const shouldShield =
      options.hotseatPrivacyShield &&
      humanCount >= 2 &&
      expectedActor !== null &&
      !botIds.has(expectedActor);

    set({
      adapter,
      gameState: initialState,
      logs: [...adapter.getLogs()],
      canUndo: adapter.canUndo(),
      matchOptions: { ...options, seed },
      botPlayerIds: botIds,
      privacyShieldForPlayerId: shouldShield ? expectedActor : null,
      lastConfirmedHumanId: shouldShield ? null : expectedActor,
      toastMessage: null,
      hoveredCard: null,
      tutorialActive: false,
      tutorialStepIndex: 0,
      coachHighlightTarget: null,
      poolDrawRitualDone: !manualDiceRoll,
      enchantmentRevealDone: !initialState.board.activeEnchantmentId,
      tokenDrawRevealedPlayerIds: [],
      isOnlineMatch: false,
      showOnlineLobby: false,
    });
  },

  startTutorialMatch: () => {
    get().startLocalMatch({
      playerCount: 2,
      seats: [
        { id: TUTORIAL_PLAYER_ID, name: '你（魔法学徒）', isBot: false },
        { id: 'p2', name: '教学导师 Bot', isBot: true },
      ],
      useBgaBalanceErrata: true,
      finiteEnergyPool: true,
      hotseatPrivacyShield: false,
      manualDiceRoll: true,
      seed: TUTORIAL_SEED,
      initialFirstPlayerIndex: 0,
      presetDeckIndices: [0, 1],
    });
    set({
      tutorialActive: true,
      tutorialStepIndex: 0,
      coachEnabled: true,
      showRulebook: false,
      coachHighlightTarget: null,
      poolDrawRitualDone: true,
      enchantmentRevealDone: true,
      tokenDrawRevealedPlayerIds: [TUTORIAL_PLAYER_ID, 'p2'],
    });
  },

  returnToHome: () => {
    const { isOnlineMatch, onlineAdapter } = get();
    if (isOnlineMatch && onlineAdapter) {
      onlineAdapter.leaveRoom();
    }
    set({
      adapter: null,
      gameState: null,
      logs: [],
      canUndo: false,
      matchOptions: null,
      botPlayerIds: new Set(),
      privacyShieldForPlayerId: null,
      lastConfirmedHumanId: null,
      toastMessage: null,
      hoveredCard: null,
      tutorialActive: false,
      tutorialStepIndex: 0,
      coachHighlightTarget: null,
      isOnlineMatch: false,
      showOnlineLobby: false,
    });
  },

  openOnlineLobby: (inviteRoomCode) => {
    set({
      showOnlineLobby: true,
      ...(inviteRoomCode !== undefined ? { pendingInviteRoomCode: inviteRoomCode } : {}),
    });
  },

  closeOnlineLobby: () => {
    set({ showOnlineLobby: false });
  },

  connectOnline: (nickname, wsUrl) => {
    const adapter = ensureOnlineAdapter(set, get);
    adapter.connect(wsUrl ?? resolveDefaultWebSocketUrl(), nickname);
  },

  loginOnlineAccount: (accountId, options) => {
    const adapter = ensureOnlineAdapter(set, get);
    adapter.loginAccount(accountId, {
      ...options,
      wsUrl: options?.wsUrl ?? resolveDefaultWebSocketUrl(),
    });
  },

  registerOnlineAccount: (accountId, nickname, options) => {
    const adapter = ensureOnlineAdapter(set, get);
    adapter.registerAccount(accountId, nickname, {
      ...options,
      wsUrl: options?.wsUrl ?? resolveDefaultWebSocketUrl(),
    });
  },

  switchOnlineToGuest: (nickname, options) => {
    const adapter = ensureOnlineAdapter(set, get);
    adapter.switchToGuestMode(nickname, {
      ...options,
      wsUrl: options?.wsUrl ?? resolveDefaultWebSocketUrl(),
    });
  },

  dismissOnlineTakeover: () => {
    get().onlineAdapter?.dismissTakeover();
  },

  acceptOnlineRejoin: () => {
    get().onlineAdapter?.acceptRecoverableRoom();
  },

  dismissOnlineRejoin: (leaveServerRoom = false) => {
    get().onlineAdapter?.dismissRecoverableRoom(leaveServerRoom);
  },

  disconnectOnline: () => {
    const adapter = get().onlineAdapter;
    adapter?.disconnect();
    set({
      isOnlineMatch: false,
      gameState: get().isOnlineMatch ? null : get().gameState,
      adapter: get().isOnlineMatch ? null : get().adapter,
    });
  },

  clearOnlineError: () => {
    get().onlineAdapter?.clearError();
  },

  updateOnlineNickname: (nickname) => {
    get().onlineAdapter?.updateNickname(nickname);
  },

  requestOnlineLobbyList: () => {
    get().onlineAdapter?.requestLobbyList();
  },

  sendOnlineLobbyChat: (text) => {
    get().onlineAdapter?.sendLobbyChat(text);
  },

  createOnlineRoom: (options) => {
    get().onlineAdapter?.createRoom(options);
  },

  joinOnlineRoom: (roomCode, password, asSpectator = false) => {
    get().onlineAdapter?.joinRoom(roomCode, password, asSpectator);
  },

  leaveOnlineRoom: () => {
    get().onlineAdapter?.leaveRoom();
    if (get().isOnlineMatch) {
      set({
        isOnlineMatch: false,
        showOnlineLobby: true,
        adapter: null,
        gameState: null,
        logs: [],
        canUndo: false,
      });
    }
  },

  updateOnlineRoomConfig: (config) => {
    get().onlineAdapter?.updateRoomConfig(config);
  },

  setOnlineReady: (ready) => {
    get().onlineAdapter?.setReady(ready);
  },

  addOnlineBot: (nickname) => {
    get().onlineAdapter?.addBot(nickname);
  },

  removeOnlineBot: (botPlayerId) => {
    get().onlineAdapter?.removeBot(botPlayerId);
  },

  kickOnlinePlayer: (targetPlayerId) => {
    get().onlineAdapter?.kickPlayer(targetPlayerId);
  },

  startOnlineGame: () => {
    get().onlineAdapter?.startGame();
  },

  rematchOnlineGame: () => {
    get().onlineAdapter?.rematch();
  },

  sendOnlineChat: (text) => {
    get().onlineAdapter?.sendChat(text);
  },

  respondOnlineUndo: (requestId, decision) => {
    get().onlineAdapter?.respondUndo(requestId, decision);
  },

  sendCommand: (cmd) => {
    const {
      adapter,
      matchOptions,
      botPlayerIds,
      lastConfirmedHumanId,
      tutorialActive,
      tutorialStepIndex,
    } = get();
    if (!adapter) {
      return { ok: false, errorCode: 'INVALID_PHASE', message: 'No active match' };
    }

    const res = adapter.sendCommand(cmd);
    if (!res.ok) {
      set({ toastMessage: res.message });
      return res;
    }

    // 联机模式下状态变更由服务端权威 GAME_PATCH_EVENTS 异步推送更新
    if (get().isOnlineMatch) {
      set({ toastMessage: null, coachHighlightTarget: null });
      return res;
    }

    const nextState = adapter.getState();
    const nextActor = getExpectedActorId(nextState);
    const humanCount = nextState.players.filter((p) => !botPlayerIds.has(p.id)).length;

    let nextShield: string | null = null;
    if (
      matchOptions?.hotseatPrivacyShield &&
      humanCount >= 2 &&
      nextActor !== null &&
      !botPlayerIds.has(nextActor) &&
      nextActor !== lastConfirmedHumanId
    ) {
      nextShield = nextActor;
    }

    const nextTutorialIdx = tutorialActive
      ? resolveTutorialStepIndex(nextState, tutorialStepIndex, TUTORIAL_PLAYER_ID)
      : tutorialStepIndex;

    set({
      gameState: nextState,
      logs: [...adapter.getLogs()],
      canUndo: adapter.canUndo(),
      privacyShieldForPlayerId: nextShield,
      lastConfirmedHumanId:
        nextShield === null && nextActor !== null && !botPlayerIds.has(nextActor)
          ? nextActor
          : lastConfirmedHumanId,
      toastMessage: null,
      tutorialStepIndex: nextTutorialIdx,
      coachHighlightTarget: null,
    });

    return res;
  },

  undo: () => {
    const { adapter, isOnlineMatch } = get();
    if (!adapter) return;
    if (adapter.undo()) {
      if (isOnlineMatch) {
        set({ toastMessage: '正在发起悔棋请求…', toastTone: 'info' });
        return;
      }
      set({
        gameState: adapter.getState(),
        logs: [...adapter.getLogs()],
        canUndo: adapter.canUndo(),
        toastMessage: '已撤销上一步操作',
        toastTone: 'success',
      });
    }
  },

  confirmPrivacyShield: () => {
    const { privacyShieldForPlayerId } = get();
    set({
      privacyShieldForPlayerId: null,
      lastConfirmedHumanId: privacyShieldForPlayerId,
    });
  },

  stepBotIfNeeded: () => {
    const { gameState, botPlayerIds, sendCommand, isOnlineMatch } = get();
    if (isOnlineMatch) return;
    if (!gameState || gameState.phase === 'GAME_OVER') return;
    const actor = getExpectedActorId(gameState);
    if (!actor || !botPlayerIds.has(actor)) return;

    const cmd = pickRandomBotCommand(gameState, botRng);
    sendCommand(cmd);
  },

  setToast: (msg, tone = 'error') => set({ toastMessage: msg, toastTone: tone }),
  setHoveredCard: (info) => set({ hoveredCard: info }),

  nextTutorialStep: () => {
    const { tutorialStepIndex, gameState } = get();
    if (tutorialStepIndex >= TUTORIAL_STEPS.length - 1) {
      set({ tutorialActive: false, coachEnabled: true });
      return;
    }
    const candidate = tutorialStepIndex + 1;
    const resolved = gameState
      ? resolveTutorialStepIndex(gameState, candidate, TUTORIAL_PLAYER_ID)
      : candidate;
    set({ tutorialStepIndex: resolved });
  },

  prevTutorialStep: () => {
    const { tutorialStepIndex } = get();
    set({ tutorialStepIndex: Math.max(0, tutorialStepIndex - 1) });
  },

  exitTutorial: () => {
    set({ tutorialActive: false, coachEnabled: true, coachHighlightTarget: null });
  },

  toggleCoach: () => {
    set((s) => ({ coachEnabled: !s.coachEnabled, coachHighlightTarget: null }));
  },

  setCoachHighlightTarget: (target) => set({ coachHighlightTarget: target }),
  setShowRulebook: (open) => set({ showRulebook: open }),
  completePoolDrawRitual: () => set({ poolDrawRitualDone: true }),
  completeEnchantmentReveal: () => set({ enchantmentRevealDone: true }),
  markTokenDrawRevealed: (playerId) =>
    set((s) =>
      s.tokenDrawRevealedPlayerIds.includes(playerId)
        ? s
        : { tokenDrawRevealedPlayerIds: [...s.tokenDrawRevealedPlayerIds, playerId] },
    ),
  toggleDiceSound: () => set((s) => ({ diceSoundEnabled: !s.diceSoundEnabled })),
}));
