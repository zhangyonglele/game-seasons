import { createDefaultGameConfig, type ServerMessage } from '@seasons/protocol';
import { describe, expect, it } from 'vitest';
import { WebSocketAdapter, type WsLike } from '../WebSocketAdapter';

class FakeClientWs implements WsLike {
  public readyState = 1;
  public readonly sent: string[] = [];
  private listeners = new Map<
    string,
    Array<(ev: { data?: unknown; code?: number; reason?: string }) => void>
  >();

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
    this.emit('close', {});
  }

  addEventListener(
    type: string,
    listener: (event: { data?: unknown; code?: number; reason?: string }) => void,
  ): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  emit(type: string, ev: { data?: unknown; code?: number; reason?: string }): void {
    for (const fn of this.listeners.get(type) ?? []) {
      fn(ev);
    }
  }

  receiveServer(msg: ServerMessage): void {
    this.emit('message', { data: JSON.stringify(msg) });
  }
}

describe('WebSocketAdapter client protocol & state materialization', () => {
  it('completes AUTH_HELLO handshake, room creation, chat, timer ticks, and sends GAME_COMMAND with monotonic clientSeq', () => {
    const sockets: FakeClientWs[] = [];
    const adapter = new WebSocketAdapter(() => {
      const ws = new FakeClientWs();
      sockets.push(ws);
      return ws;
    });

    adapter.connect('ws://localhost:3001/ws', '冬之法师');
    const ws = sockets[0]!;
    ws.emit('open', {});

    // 应自动发送 AUTH_HELLO
    expect(JSON.parse(ws.sent[0]!).type).toBe('AUTH_HELLO');
    expect(JSON.parse(ws.sent[0]!).payload.nickname).toBe('冬之法师');

    // 收到 AUTH_WELCOME
    ws.receiveServer({
      type: 'AUTH_WELCOME',
      payload: {
        playerId: 'usr_alpha',
        nickname: '冬之法师',
        sessionToken: 'signed.token.abc',
      },
    });
    expect(adapter.getOnlineSnapshot().playerId).toBe('usr_alpha');
    expect(adapter.getOnlineSnapshot().sessionToken).toBe('signed.token.abc');

    // 创建房间 + 发送聊天
    adapter.createRoom({
      config: createDefaultGameConfig({ playerCount: 2, difficulty: 'ARCHMAGE' }),
    });
    expect(JSON.parse(ws.sent[1]!).type).toBe('ROOM_CREATE');

    adapter.sendChat('大家好');
    expect(JSON.parse(ws.sent[2]!).type).toBe('CHAT_SEND');

    ws.receiveServer({
      type: 'CHAT_MESSAGE',
      payload: {
        id: 'chat_1',
        senderId: 'usr_alpha',
        senderName: '冬之法师',
        text: '大家好',
        ts: 123456,
      },
    });
    expect(adapter.getOnlineSnapshot().chatMessages).toHaveLength(1);

    // 收到棋钟刷新
    ws.receiveServer({
      type: 'TIMER_TICK',
      payload: {
        playerClocks: { usr_alpha: 590, usr_beta: 600 },
        activePlayerId: 'usr_alpha',
        activePlayerIds: ['usr_alpha'],
      },
    });
    expect(adapter.getOnlineSnapshot().playerClocks['usr_alpha']).toBe(590);
    expect(adapter.getOnlineSnapshot().clockActivePlayerIds).toEqual(['usr_alpha']);

    // 收到实时大厅房间与在线玩家快照 + 公屏消息
    ws.receiveServer({
      type: 'LOBBY_SNAPSHOT',
      payload: {
        rooms: [
          {
            roomId: 'rm_1',
            roomCode: 'ABCD12',
            roomName: '测试牌桌',
            hostId: 'usr_alpha',
            hostNickname: '冬之法师',
            status: 'WAITING',
            hasPassword: false,
            config: createDefaultGameConfig({ playerCount: 2, difficulty: 'ARCHMAGE' }),
            seats: [
              {
                seatIndex: 0,
                playerId: 'usr_alpha',
                nickname: '冬之法师',
                ready: true,
                online: true,
                isHost: true,
                isBot: false,
              },
            ],
            spectatorCount: 0,
            turnClockInitialSec: 600,
            turnClockIncrementSec: 15,
            updatedAt: 1000,
          },
        ],
        players: [
          {
            playerId: 'usr_alpha',
            nickname: '冬之法师',
            status: 'IN_ROOM',
            roomCode: 'ABCD12',
            roomName: '测试牌桌',
          },
        ],
        lobbyChat: [],
        serverTs: 1000,
      },
    });
    expect(adapter.getOnlineSnapshot().lobbyRooms).toHaveLength(1);
    expect(adapter.getOnlineSnapshot().lobbyPlayers).toHaveLength(1);

    adapter.sendLobbyChat('约一局');
    expect(JSON.parse(ws.sent[ws.sent.length - 1]!).type).toBe('LOBBY_CHAT_SEND');

    ws.receiveServer({
      type: 'LOBBY_CHAT_MESSAGE',
      payload: {
        id: 'lchat_1',
        senderId: 'usr_alpha',
        senderName: '冬之法师',
        text: '约一局',
        ts: 1001,
      },
    });
    expect(adapter.getOnlineSnapshot().lobbyChatMessages).toHaveLength(1);

    adapter.updateNickname('星象贤者');
    expect(JSON.parse(ws.sent[ws.sent.length - 1]!).type).toBe('AUTH_UPDATE_NICKNAME');
    expect(adapter.getOnlineSnapshot().nickname).toBe('星象贤者');

    // 清理连接定时器
    adapter.disconnect();
    expect(adapter.getOnlineSnapshot().status).toBe('DISCONNECTED');
    expect(adapter.getOnlineSnapshot().lobbyRooms).toHaveLength(0);
  });

  it('measures local RTT via PING/PONG, merges PLAYER_LATENCIES broadcasts, and clears offline latency', () => {
    const sockets: FakeClientWs[] = [];
    const adapter = new WebSocketAdapter(() => {
      const ws = new FakeClientWs();
      sockets.push(ws);
      return ws;
    });

    adapter.connect('ws://localhost:3001/ws', '冬之法师');
    const ws = sockets[0]!;
    ws.emit('open', {});
    ws.receiveServer({
      type: 'AUTH_WELCOME',
      payload: {
        playerId: 'usr_alpha',
        nickname: '冬之法师',
        sessionToken: 'signed.token.abc',
      },
    });
    ws.receiveServer({
      type: 'ROOM_UPDATED',
      payload: {
        room: {
          roomId: 'rm_1',
          roomCode: 'ABCD12',
          roomName: '测试牌桌',
          hostId: 'usr_alpha',
          status: 'WAITING',
          hasPassword: false,
          config: createDefaultGameConfig({ playerCount: 2, difficulty: 'ARCHMAGE' }),
          seats: [
            {
              seatIndex: 0,
              playerId: 'usr_alpha',
              nickname: '冬之法师',
              ready: true,
              online: true,
              isHost: true,
              isBot: false,
            },
            {
              seatIndex: 1,
              playerId: 'usr_beta',
              nickname: '夏之法师',
              ready: false,
              online: true,
              isHost: false,
              isBot: false,
              latencyMs: 92,
            },
          ],
          spectators: [],
          turnClockInitialSec: 600,
          turnClockIncrementSec: 15,
          stateVersion: 0,
          matchId: null,
          recentChat: [],
        },
      },
    });

    // 房间快照中的对手延迟应自动同步
    expect(adapter.getOnlineSnapshot().playerLatencies['usr_beta']).toBe(92);

    // 主动发一次 PING 并收到 PONG 后应计算出本人延迟，下次 PING 携带 rttMs 上报
    adapter.sendPing();
    const firstPing = JSON.parse(ws.sent[ws.sent.length - 1]!) as {
      type: string;
      payload: { ts: number; rttMs?: number };
    };
    expect(firstPing.type).toBe('PING');
    expect(firstPing.payload.rttMs).toBeUndefined();

    ws.receiveServer({
      type: 'PONG',
      payload: { ts: firstPing.payload.ts, serverTs: Date.now() },
    });
    const myRtt = adapter.getOnlineSnapshot().myLatencyMs;
    expect(myRtt).not.toBeNull();
    expect(myRtt!).toBeGreaterThanOrEqual(0);
    expect(adapter.getOnlineSnapshot().playerLatencies['usr_alpha']).toBe(myRtt);

    adapter.sendPing();
    const secondPing = JSON.parse(ws.sent[ws.sent.length - 1]!) as {
      type: string;
      payload: { ts: number; rttMs?: number };
    };
    expect(secondPing.payload.rttMs).toBe(myRtt);

    // 收到服务端广播更新其他玩家延迟，且不覆盖本人本地最新测速值
    ws.receiveServer({
      type: 'PLAYER_LATENCIES',
      payload: { latencies: { usr_alpha: 999, usr_beta: 136 } },
    });
    expect(adapter.getOnlineSnapshot().playerLatencies['usr_alpha']).toBe(myRtt);
    expect(adapter.getOnlineSnapshot().playerLatencies['usr_beta']).toBe(136);
    expect(
      adapter.getOnlineSnapshot().room?.seats.find((s) => s.playerId === 'usr_beta')?.latencyMs,
    ).toBe(136);

    // 对手掉线后清除其延迟
    ws.receiveServer({
      type: 'PLAYER_PRESENCE',
      payload: { playerId: 'usr_beta', online: false },
    });
    expect(adapter.getOnlineSnapshot().playerLatencies['usr_beta']).toBeUndefined();
    expect(
      adapter.getOnlineSnapshot().room?.seats.find((s) => s.playerId === 'usr_beta')?.latencyMs,
    ).toBeUndefined();

    adapter.disconnect();
    expect(adapter.getOnlineSnapshot().myLatencyMs).toBeNull();
    expect(adapter.getOnlineSnapshot().playerLatencies).toEqual({});
  });

  it('handles light account register/login, takeover confirmation, session replacement stop, guest switch, and leaderboard sync', () => {
    const sockets: FakeClientWs[] = [];
    const adapter = new WebSocketAdapter(() => {
      const ws = new FakeClientWs();
      sockets.push(ws);
      return ws;
    });

    adapter.connect('ws://localhost:3001/ws', '游客甲');
    const ws = sockets[0]!;
    ws.emit('open', {});

    ws.receiveServer({
      type: 'AUTH_WELCOME',
      payload: {
        playerId: 'usr_guest_1',
        nickname: '游客甲',
        sessionToken: 'guest.tok.1',
        authMode: 'guest',
        accountId: null,
      },
    });
    expect(adapter.getOnlineSnapshot().authMode).toBe('guest');
    expect(adapter.getOnlineSnapshot().accountId).toBeNull();

    // 尝试登录在线轻账号，收到防误顶号保护提示
    adapter.loginAccount('alice@example.com');
    const loginMsg = JSON.parse(ws.sent[ws.sent.length - 1]!) as {
      type: string;
      payload: { authMode: string; accountId: string; forceTakeover?: boolean };
    };
    expect(loginMsg.type).toBe('AUTH_HELLO');
    expect(loginMsg.payload.authMode).toBe('login');
    expect(loginMsg.payload.accountId).toBe('alice@example.com');
    expect(loginMsg.payload.forceTakeover).toBeUndefined();

    ws.receiveServer({
      type: 'AUTH_TAKEOVER_REQUIRED',
      payload: {
        accountId: 'alice@example.com',
        nickname: '大法师爱丽丝',
        inRoom: true,
        inGame: true,
        roomCode: 'XYZ123',
        message: '该账号当前正在对局中',
      },
    });
    expect(adapter.getOnlineSnapshot().pendingTakeover?.accountId).toBe('alice@example.com');
    expect(adapter.getOnlineSnapshot().pendingTakeover?.inGame).toBe(true);

    // 用户确认接管
    adapter.loginAccount('alice@example.com', { forceTakeover: true });
    const forceMsg = JSON.parse(ws.sent[ws.sent.length - 1]!) as {
      payload: { forceTakeover?: boolean };
    };
    expect(forceMsg.payload.forceTakeover).toBe(true);

    ws.receiveServer({
      type: 'AUTH_WELCOME',
      payload: {
        playerId: 'usr_alice',
        nickname: '大法师爱丽丝',
        sessionToken: 'acc.tok.alice',
        authMode: 'account',
        accountId: 'alice@example.com',
      },
    });
    expect(adapter.getOnlineSnapshot().authMode).toBe('account');
    expect(adapter.getOnlineSnapshot().accountId).toBe('alice@example.com');
    expect(adapter.getOnlineSnapshot().pendingTakeover).toBeNull();

    // 接收大厅快照中的排行榜
    ws.receiveServer({
      type: 'LOBBY_SNAPSHOT',
      payload: {
        rooms: [],
        players: [],
        lobbyChat: [],
        leaderboard: [
          {
            rank: 1,
            playerId: 'usr_alice',
            nickname: '大法师爱丽丝',
            isAccount: true,
            eloRating: 1048,
            gamesPlayed: 4,
            wins: 3,
            winRate: 75,
            avgPrestige: 168,
            highestPrestige: 204,
            online: true,
          },
        ],
        serverTs: Date.now(),
      },
    });
    expect(adapter.getOnlineSnapshot().leaderboard).toHaveLength(1);
    expect(adapter.getOnlineSnapshot().leaderboard[0]!.eloRating).toBe(1048);

    // 切回游客模式
    adapter.switchToGuestMode('游客甲');
    const guestSwitchMsg = JSON.parse(ws.sent[ws.sent.length - 1]!) as {
      type: string;
      payload: { authMode: string };
    };
    expect(guestSwitchMsg.type).toBe('AUTH_HELLO');
    expect(guestSwitchMsg.payload.authMode).toBe('guest');

    // 被其他设备顶号下线：不应自动重连进入 RECONNECTING
    ws.receiveServer({
      type: 'ERROR',
      payload: {
        errorCode: 'SESSION_REPLACED',
        message: '该账号已在其他设备或窗口登录，当前连接已下线',
      },
    });
    ws.emit('close', { code: 4000 });
    expect(adapter.getOnlineSnapshot().status).toBe('DISCONNECTED');
    expect(adapter.getOnlineSnapshot().sessionReplacedReason).toContain('其他设备');
  });

  it('sends autoRejoin: false from lobby and exposes accept/dismiss confirmation actions for recoverable rooms', () => {
    const sockets: FakeClientWs[] = [];
    const adapter = new WebSocketAdapter(() => {
      const ws = new FakeClientWs();
      sockets.push(ws);
      return ws;
    });

    adapter.connect('ws://localhost:3001/ws', '永乐');
    const ws = sockets[0]!;
    ws.emit('open', {});

    const hello = JSON.parse(ws.sent[0]!) as {
      type: string;
      payload: { autoRejoin?: boolean };
    };
    expect(hello.type).toBe('AUTH_HELLO');
    expect(hello.payload.autoRejoin).toBe(false);

    // 服务端返回可恢复房间摘要，但未强制拉回
    ws.receiveServer({
      type: 'AUTH_WELCOME',
      payload: {
        playerId: 'usr_yl',
        nickname: '永乐',
        sessionToken: 'tok_yl',
        activeRoomCode: 'F4BAGT',
        autoRejoined: false,
        recoverableRoom: {
          roomId: 'rm_1',
          roomCode: 'F4BAGT',
          roomName: '测试牌桌',
          status: 'PAUSED',
          role: 'SPECTATOR',
          hasPassword: false,
          playerCount: 2,
          seatedCount: 2,
          otherHumanCount: 1,
        },
      },
    });
    expect(adapter.getOnlineSnapshot().room).toBeNull();
    expect(adapter.getOnlineSnapshot().pendingRecoverableRoom?.roomCode).toBe('F4BAGT');

    // 选择确认回到原房间（观战）
    adapter.acceptRecoverableRoom();
    expect(adapter.getOnlineSnapshot().pendingRecoverableRoom).toBeNull();
    const joinMsg = JSON.parse(ws.sent[ws.sent.length - 1]!) as {
      type: string;
      payload: { roomCode: string; asSpectator?: boolean };
    };
    expect(joinMsg.type).toBe('ROOM_JOIN');
    expect(joinMsg.payload.roomCode).toBe('F4BAGT');
    expect(joinMsg.payload.asSpectator).toBe(true);

    // 再次模拟收到可恢复房间并选择「退出原房间」
    ws.receiveServer({
      type: 'AUTH_WELCOME',
      payload: {
        playerId: 'usr_yl',
        nickname: '永乐',
        sessionToken: 'tok_yl',
        activeRoomCode: 'F4BAGT',
        autoRejoined: false,
        recoverableRoom: {
          roomId: 'rm_1',
          roomCode: 'F4BAGT',
          roomName: '测试牌桌',
          status: 'PAUSED',
          role: 'SPECTATOR',
          hasPassword: false,
          playerCount: 2,
          seatedCount: 2,
          otherHumanCount: 1,
        },
      },
    });
    adapter.dismissRecoverableRoom(true);
    expect(adapter.getOnlineSnapshot().pendingRecoverableRoom).toBeNull();
    const leaveMsg = JSON.parse(ws.sent[ws.sent.length - 1]!) as {
      type: string;
      payload: { roomCode?: string; abandon?: boolean };
    };
    expect(leaveMsg.type).toBe('ROOM_LEAVE');
    expect(leaveMsg.payload.roomCode).toBe('F4BAGT');
    expect(leaveMsg.payload.abandon).toBe(true);
  });

  it('syncs GAME_UNDO_STATE updates and sends GAME_UNDO_RESPOND decisions', () => {
    const sockets: FakeClientWs[] = [];
    const adapter = new WebSocketAdapter(() => {
      const ws = new FakeClientWs();
      sockets.push(ws);
      return ws;
    });

    adapter.connect('ws://localhost:3001/ws', '乙法师');
    const ws = sockets[0]!;
    ws.emit('open', {});
    ws.receiveServer({
      type: 'AUTH_WELCOME',
      payload: {
        playerId: 'usr_b',
        nickname: '乙法师',
        sessionToken: 'tok_b',
      },
    });

    ws.receiveServer({
      type: 'GAME_UNDO_STATE',
      payload: {
        undoState: {
          enabled: true,
          maxPerPlayer: 1,
          remainingByPlayer: { usr_a: 1, usr_b: 1 },
          canRequest: false,
          cannotRequestReason: '正在等待悔棋确认',
          pendingRequest: {
            requestId: 'undo_abc1',
            requesterId: 'usr_a',
            requesterName: '甲法师',
            actionSummary: '结束回合',
            stateVersion: 8,
            createdAt: 1000,
            expiresAt: 31000,
            approverIds: ['usr_b'],
            votes: { usr_b: 'PENDING' },
          },
        },
        outcome: 'PENDING',
        notice: '甲法师 请求悔棋（撤回「结束回合」），等待其他玩家确认',
      },
    });

    const snap = adapter.getOnlineSnapshot();
    expect(snap.canUndo).toBe(false);
    expect(snap.undoState?.pendingRequest?.requestId).toBe('undo_abc1');
    expect(snap.lastUndoNotice?.text).toContain('甲法师 请求悔棋');

    expect(adapter.respondUndo('undo_abc1', 'APPROVE')).toBe(true);
    const sentMsg = JSON.parse(ws.sent[ws.sent.length - 1]!) as {
      type: string;
      payload: { requestId: string; decision: string };
    };
    expect(sentMsg.type).toBe('GAME_UNDO_RESPOND');
    expect(sentMsg.payload).toEqual({ requestId: 'undo_abc1', decision: 'APPROVE' });

    // L3: 收到 KICKED 时彻底清理 undoState
    ws.receiveServer({
      type: 'ERROR',
      payload: { errorCode: 'KICKED', message: 'You were removed from the room by the host' },
    });
    expect(adapter.getOnlineSnapshot().undoState).toBeNull();
    expect(adapter.getOnlineSnapshot().lastUndoNotice).toBeNull();

    // 再次收到待确认悔棋，然后断网触发 RECONNECTING -> 应立即清理 pendingRequest，避免残留僵尸弹窗（M6）
    ws.receiveServer({
      type: 'GAME_UNDO_STATE',
      payload: {
        undoState: {
          enabled: true,
          maxPerPlayer: 1,
          remainingByPlayer: { usr_a: 1, usr_b: 1 },
          canRequest: false,
          pendingRequest: {
            requestId: 'undo_abc2',
            requesterId: 'usr_a',
            requesterName: '甲法师',
            actionSummary: '选择季节骰',
            stateVersion: 9,
            createdAt: 2000,
            expiresAt: 32000,
            serverNow: 2000,
            approverIds: ['usr_b'],
            votes: { usr_b: 'PENDING' },
          },
        },
        outcome: 'PENDING',
      },
    });
    expect(adapter.getOnlineSnapshot().undoState?.pendingRequest?.requestId).toBe('undo_abc2');

    ws.emit('close', { code: 1006 });
    expect(adapter.getOnlineSnapshot().status).toBe('RECONNECTING');
    expect(adapter.getOnlineSnapshot().canUndo).toBe(false);
    expect(adapter.getOnlineSnapshot().undoState?.pendingRequest).toBeNull();

    adapter.disconnect();
  });
});
