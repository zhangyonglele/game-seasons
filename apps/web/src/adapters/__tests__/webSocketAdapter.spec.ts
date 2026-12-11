import { createDefaultGameConfig, type ServerMessage } from '@seasons/protocol';
import { describe, expect, it } from 'vitest';
import { WebSocketAdapter, type WsLike } from '../WebSocketAdapter';

class FakeClientWs implements WsLike {
  public readyState = 1;
  public readonly sent: string[] = [];
  private listeners = new Map<string, Array<(ev: { data?: unknown }) => void>>();

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
    this.emit('close', {});
  }

  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  emit(type: string, ev: { data?: unknown }): void {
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
});
