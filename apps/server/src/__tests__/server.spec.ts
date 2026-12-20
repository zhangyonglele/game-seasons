import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  dispatch,
  getLegalCommands,
  materializeProjectedStateForUI,
  type ProjectedGameState,
} from '@seasons/engine';
import {
  createDefaultGameConfig,
  type ClientMessage,
  type RoomPublicSnapshot,
  type ServerMessage,
} from '@seasons/protocol';
import { createSeasonsServer, type SeasonsServerInstance } from '../server';
import { attachWebSocketServer, type WsConnection } from '../ws/wsTransport';

/**
 * 轻量级内存虚拟 WebSocket（用于零端口绑定、毫秒级高确定性服务端单测）
 */
class MockWsConnection implements WsConnection {
  public isOpen = true;
  public readonly sentRaw: string[] = [];
  public readonly sentMessages: ServerMessage[] = [];
  private msgListeners: Array<(text: string) => void> = [];
  private closeListeners: Array<() => void> = [];

  constructor(public readonly id: string) {}

  send(text: string): void {
    if (!this.isOpen) return;
    this.sentRaw.push(text);
    this.sentMessages.push(JSON.parse(text) as ServerMessage);
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    for (const cb of this.closeListeners) cb();
  }

  onMessage(listener: (text: string) => void): void {
    this.msgListeners.push(listener);
  }

  onClose(listener: () => void): void {
    this.closeListeners.push(listener);
  }

  emitClientMessage(msg: ClientMessage): void {
    const encoded = JSON.stringify(msg);
    for (const cb of this.msgListeners) cb(encoded);
  }

  lastMessageOfType<T extends ServerMessage['type']>(
    type: T,
  ): Extract<ServerMessage, { type: T }> | undefined {
    for (let i = this.sentMessages.length - 1; i >= 0; i--) {
      const m = this.sentMessages[i]!;
      if (m.type === type) return m as Extract<ServerMessage, { type: T }>;
    }
    return undefined;
  }

  messagesOfType<T extends ServerMessage['type']>(
    type: T,
  ): Array<Extract<ServerMessage, { type: T }>> {
    return this.sentMessages.filter(
      (m): m is Extract<ServerMessage, { type: T }> => m.type === type,
    );
  }
}

function connectMockClient(server: SeasonsServerInstance, id: string, nickname: string, sessionToken?: string) {
  const ws = new MockWsConnection(id);
  server.roomManager.handleConnection(ws);
  ws.emitClientMessage({
    type: 'AUTH_HELLO',
    payload: { nickname, ...(sessionToken ? { sessionToken } : {}) },
  });
  const welcome = ws.lastMessageOfType('AUTH_WELCOME')!;
  expect(welcome).toBeDefined();
  return {
    ws,
    playerId: welcome.payload.playerId,
    sessionToken: welcome.payload.sessionToken,
    activeRoomCode: welcome.payload.activeRoomCode,
  };
}

function getLatestProjectedView(ws: MockWsConnection): {
  stateVersion: number;
  view: ProjectedGameState;
  canUndo?: boolean;
} {
  for (let i = ws.sentMessages.length - 1; i >= 0; i--) {
    const m = ws.sentMessages[i]!;
    if (m.type === 'GAME_STATE_SNAPSHOT' || m.type === 'GAME_PATCH_EVENTS') {
      return {
        stateVersion: m.payload.stateVersion,
        view: m.payload.view as unknown as ProjectedGameState,
        canUndo: m.payload.canUndo,
      };
    }
  }
  throw new Error('No game state received on connection');
}

describe('M5 Authoritative Multiplayer Server, Fog of War, Clocks, Undo & SQLite WAL Recovery', () => {
  const activeServers: SeasonsServerInstance[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (activeServers.length > 0) {
      const s = activeServers.pop()!;
      await s.stop();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces room password, host permissions, anti-spoofing, spectator isolation, and rate limiting', () => {
    const server = createSeasonsServer({
      dbPath: ':memory:',
      disableBackgroundTimers: true,
    });
    activeServers.push(server);

    const alice = connectMockClient(server, 'c1', 'Alice');
    const bob = connectMockClient(server, 'c2', 'Bob');
    const spec = connectMockClient(server, 'c3', 'Spectator');

    // Alice 创建带密码的 2 人学徒房
    alice.ws.emitClientMessage({
      type: 'ROOM_CREATE',
      payload: {
        config: createDefaultGameConfig({
          playerCount: 2,
          difficulty: 'APPRENTICE',
          manualDiceRoll: false,
          seed: 777,
        }),
        password: 'secret',
      },
    });
    const roomSnap = alice.ws.lastMessageOfType('ROOM_UPDATED')!.payload
      .room as unknown as RoomPublicSnapshot;
    expect(roomSnap.roomCode).toHaveLength(6);
    expect(roomSnap.hasPassword).toBe(true);

    // Bob 输错密码被拒
    bob.ws.emitClientMessage({
      type: 'ROOM_JOIN',
      payload: { roomCode: roomSnap.roomCode, password: 'wrong' },
    });
    expect(bob.ws.lastMessageOfType('ERROR')?.payload.errorCode).toBe('INVALID_PASSWORD');

    // Bob 正确加入，观战者以 spectator 加入
    bob.ws.emitClientMessage({
      type: 'ROOM_JOIN',
      payload: { roomCode: roomSnap.roomCode, password: 'secret' },
    });
    spec.ws.emitClientMessage({
      type: 'ROOM_JOIN',
      payload: { roomCode: roomSnap.roomCode, password: 'secret', asSpectator: true },
    });

    // 非房主 Bob 不能开局
    bob.ws.emitClientMessage({ type: 'ROOM_START_GAME', payload: {} });
    expect(bob.ws.lastMessageOfType('ERROR')?.payload.errorCode).toBe('FORBIDDEN');

    // Bob 点击准备，Alice 开局
    bob.ws.emitClientMessage({ type: 'ROOM_READY', payload: { ready: true } });
    alice.ws.emitClientMessage({ type: 'ROOM_START_GAME', payload: {} });

    const aliceView = getLatestProjectedView(alice.ws);
    const bobView = getLatestProjectedView(bob.ws);
    const specView = getLatestProjectedView(spec.ws);

    expect(aliceView.view.phase).toBe('ROUND_PICK_DICE');
    // 视野隔离校验：Alice 看不到 Bob 的手牌、Bob 看不到 Alice 的手牌、观战者看不到任何人的手牌
    const aliceOwnHand = aliceView.view.players.find((p) => p.id === alice.playerId)!.hand!;
    const bobOwnHand = bobView.view.players.find((p) => p.id === bob.playerId)!.hand!;
    expect(aliceOwnHand.length).toBe(3);
    expect(bobOwnHand.length).toBe(3);
    expect(aliceView.view.players.find((p) => p.id === bob.playerId)!.hand).toBeNull();
    expect(bobView.view.players.find((p) => p.id === alice.playerId)!.hand).toBeNull();
    expect(specView.view.players.every((p) => p.hand === null)).toBe(true);

    // 确认整条原始 WS 帧流中零对手手牌泄露
    const aliceRawStream = alice.ws.sentRaw.join('\n');
    for (const c of bobOwnHand) {
      expect(aliceRawStream).not.toContain(c.instanceId);
    }
    const specRawStream = spec.ws.sentRaw.join('\n');
    for (const c of [...aliceOwnHand, ...bobOwnHand]) {
      expect(specRawStream).not.toContain(c.instanceId);
    }

    // 反伪造校验：Bob 冒充 Alice 的 playerId 发送指令 -> 被拦截 PLAYER_ID_MISMATCH
    const firstDieId = aliceView.view.board.currentRoundDice[0]!.id;
    bob.ws.emitClientMessage({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: 1,
        expectedVersion: bobView.stateVersion,
        command: { playerId: alice.playerId, type: 'PICK_DIE', dieId: firstDieId },
      },
    });
    const spoofAck = bob.ws.lastMessageOfType('COMMAND_ACK')!;
    expect(spoofAck.payload.ok).toBe(false);
    expect(spoofAck.payload.errorCode).toBe('PLAYER_ID_MISMATCH');

    // 观战者试图发送游戏指令 -> SPECTATOR_FORBIDDEN
    spec.ws.emitClientMessage({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: 1,
        expectedVersion: specView.stateVersion,
        command: { playerId: spec.playerId, type: 'PICK_DIE', dieId: firstDieId },
      },
    });
    expect(spec.ws.lastMessageOfType('COMMAND_ACK')?.payload.errorCode).toBe('SPECTATOR_FORBIDDEN');

    // 频控限流：连续发送 20 条指令触发 RATE_LIMITED
    let hitRateLimit = false;
    for (let i = 10; i < 35; i++) {
      bob.ws.emitClientMessage({
        type: 'GAME_COMMAND',
        payload: {
          clientSeq: i,
          expectedVersion: bobView.stateVersion,
          command: { playerId: bob.playerId, type: 'END_TURN' },
        },
      });
      if (bob.ws.lastMessageOfType('COMMAND_ACK')?.payload.errorCode === 'RATE_LIMITED') {
        hitRateLimit = true;
        break;
      }
    }
    expect(hitRateLimit).toBe(true);
  });

  it('supports concurrent Prelude draft sync barrier without version conflicts and leaks zero opponent draft cards', () => {
    const server = createSeasonsServer({
      dbPath: ':memory:',
      disableBackgroundTimers: true,
      commandRateLimit: { capacity: 5000, refillPerSec: 5000 },
    });
    activeServers.push(server);

    const p1 = connectMockClient(server, 'c1', 'ArchmageA');
    const p2 = connectMockClient(server, 'c2', 'ArchmageB');

    p1.ws.emitClientMessage({
      type: 'ROOM_CREATE',
      payload: {
        config: createDefaultGameConfig({
          playerCount: 2,
          difficulty: 'ARCHMAGE',
          manualDiceRoll: false,
          seed: 2026,
        }),
      },
    });
    const roomCode = (p1.ws.lastMessageOfType('ROOM_UPDATED')!.payload.room as unknown as RoomPublicSnapshot)
      .roomCode;
    p2.ws.emitClientMessage({ type: 'ROOM_JOIN', payload: { roomCode } });
    p2.ws.emitClientMessage({ type: 'ROOM_READY', payload: { ready: true } });
    p1.ws.emitClientMessage({ type: 'ROOM_START_GAME', payload: {} });

    const v1 = getLatestProjectedView(p1.ws);
    const v2 = getLatestProjectedView(p2.ws);
    expect(v1.view.phase).toBe('PRELUDE_DRAFT');
    expect(v1.view.prelude!.myDraftPack).toHaveLength(9);
    expect(v2.view.prelude!.myDraftPack).toHaveLength(9);

    // 验证双方网络帧互不泄露轮抽包
    const p1Stream = p1.ws.sentRaw.join('\n');
    for (const card of v2.view.prelude!.myDraftPack) {
      expect(p1Stream).not.toContain(card.instanceId);
    }

    // 同步屏障验证：p1 和 p2 使用相同的旧 expectedVersion 并行提交 DRAFT_PICK_CARD，均应成功且自动推进到第 2 轮！
    const sharedInitialVersion = v1.stateVersion;
    p1.ws.emitClientMessage({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: 1,
        expectedVersion: sharedInitialVersion,
        command: {
          playerId: p1.playerId,
          type: 'DRAFT_PICK_CARD',
          cardInstanceId: v1.view.prelude!.myDraftPack[0]!.instanceId,
        },
      },
    });
    expect(p1.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);

    // 此时服务端 stateVersion 已递增，但 p2 携带相同 sharedInitialVersion 仍可顺利通过同步屏障
    p2.ws.emitClientMessage({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: 1,
        expectedVersion: sharedInitialVersion,
        command: {
          playerId: p2.playerId,
          type: 'DRAFT_PICK_CARD',
          cardInstanceId: v2.view.prelude!.myDraftPack[0]!.instanceId,
        },
      },
    });
    expect(p2.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);

    const v1After = getLatestProjectedView(p1.ws);
    expect(v1After.view.prelude!.draftRound).toBe(2);
    expect(v1After.view.prelude!.myDraftedCards).toHaveLength(1);
    expect(v1After.view.prelude!.myDraftPack).toHaveLength(8);
  });

  it('handles idempotent clientSeq, version conflicts, safe Undo rollback, and interrupt-aware chess clocks', () => {
    const server = createSeasonsServer({
      dbPath: ':memory:',
      disableBackgroundTimers: true,
      commandRateLimit: { capacity: 5000, refillPerSec: 5000 },
    });
    activeServers.push(server);

    const p1 = connectMockClient(server, 'c1', 'P1');
    const p2 = connectMockClient(server, 'c2', 'P2');

    p1.ws.emitClientMessage({
      type: 'ROOM_CREATE',
      payload: {
        config: createDefaultGameConfig({
          playerCount: 2,
          difficulty: 'APPRENTICE',
          manualDiceRoll: false,
          seed: 101,
        }),
        turnClockInitialSec: 300,
        turnClockIncrementSec: 10,
      },
    });
    const roomCode = (p1.ws.lastMessageOfType('ROOM_UPDATED')!.payload.room as unknown as RoomPublicSnapshot)
      .roomCode;
    p2.ws.emitClientMessage({ type: 'ROOM_JOIN', payload: { roomCode } });
    p2.ws.emitClientMessage({ type: 'ROOM_READY', payload: { ready: true } });
    p1.ws.emitClientMessage({ type: 'ROOM_START_GAME', payload: {} });

    const clients = new Map([
      [p1.playerId, p1],
      [p2.playerId, p2],
    ]);
    const seqByPlayer: Record<string, number> = { [p1.playerId]: 1, [p2.playerId]: 1 };

    // 两位玩家完成选骰进入 PLAYER_TURN
    for (let step = 0; step < 2; step++) {
      const snap = getLatestProjectedView(p1.ws);
      const activeId = snap.view.players[snap.view.activePlayerIndex]!.id;
      const picked = new Set(snap.view.players.map((p) => p.selectedDieId).filter(Boolean));
      const die = snap.view.board.currentRoundDice.find((d) => !picked.has(d.id))!;
      const actor = clients.get(activeId)!;
      const seq = seqByPlayer[activeId]!++;

      actor.ws.emitClientMessage({
        type: 'GAME_COMMAND',
        payload: {
          clientSeq: seq,
          expectedVersion: snap.stateVersion,
          command: { playerId: activeId, type: 'PICK_DIE', dieId: die.id },
        },
      });
      expect(actor.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);

      // 幂等重发同一 clientSeq -> 返回相同 ACK 且 stateVersion 不增加
      const verBeforeDup = getLatestProjectedView(actor.ws).stateVersion;
      actor.ws.emitClientMessage({
        type: 'GAME_COMMAND',
        payload: {
          clientSeq: seq,
          expectedVersion: snap.stateVersion,
          command: { playerId: activeId, type: 'PICK_DIE', dieId: die.id },
        },
      });
      expect(actor.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);
      expect(getLatestProjectedView(actor.ws).stateVersion).toBe(verBeforeDup);
    }

    // 进入 PLAYER_TURN
    const turnSnap = getLatestProjectedView(p1.ws);
    expect(turnSnap.view.phase).toBe('PLAYER_TURN');
    const activeId = turnSnap.view.players[turnSnap.view.activePlayerIndex]!.id;
    const otherId = activeId === p1.playerId ? p2.playerId : p1.playerId;
    const actor = clients.get(activeId)!;

    // 过期 expectedVersion 触发 VERSION_CONFLICT
    actor.ws.emitClientMessage({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: seqByPlayer[activeId]!++,
        expectedVersion: 0,
        command: { playerId: activeId, type: 'USE_BONUS_ACTION', bonusType: 'INCREASE_SUMMONING_GAUGE' },
      },
    });
    expect(actor.ws.lastMessageOfType('COMMAND_ACK')?.payload.errorCode).toBe('VERSION_CONFLICT');

    // 棋钟计时校验：常规回合扣除 activeId 棋钟，不扣 otherId
    server.roomManager.tickAllClocks(5);
    const tick1 = actor.ws.lastMessageOfType('TIMER_TICK')!;
    expect(tick1.payload.activePlayerId).toBe(activeId);
    expect(tick1.payload.playerClocks[activeId]).toBe(295);
    expect(tick1.payload.playerClocks[otherId]).toBe(300);

    // 信息熵安全 Undo：执行纯确定性奖励行动（提升召唤等级），应可安全撤销
    const gaugeBefore = turnSnap.view.players.find((p) => p.id === activeId)!.summoningGauge;
    actor.ws.emitClientMessage({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: seqByPlayer[activeId]!++,
        expectedVersion: getLatestProjectedView(actor.ws).stateVersion,
        command: { playerId: activeId, type: 'USE_BONUS_ACTION', bonusType: 'INCREASE_SUMMONING_GAUGE' },
      },
    });
    expect(actor.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);
    const afterBonus = getLatestProjectedView(actor.ws);
    expect(afterBonus.canUndo).toBe(true);
    expect(afterBonus.view.players.find((p) => p.id === activeId)!.summoningGauge).toBe(
      gaugeBefore + 1,
    );

    // 发送 GAME_UNDO_REQUEST 回滚
    actor.ws.emitClientMessage({
      type: 'GAME_UNDO_REQUEST',
      payload: {},
    });
    const afterUndo = getLatestProjectedView(actor.ws);
    expect(afterUndo.view.players.find((p) => p.id === activeId)!.summoningGauge).toBe(gaugeBefore);
    expect(afterUndo.canUndo).toBe(false);

    // 验证棋钟在跨玩家中断时自动暂停回合玩家并转扣栈顶 targetPlayerId
    const { state: baseState } = createInitialGameState({
      config: { playerCount: 2, difficulty: 'APPRENTICE', seed: 12 },
      players: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
      initialFirstPlayerIndex: 0,
    });
    const interruptedState = JSON.parse(JSON.stringify(baseState));
    interruptedState.phase = 'PLAYER_TURN';
    interruptedState.activePlayerIndex = 0;
    interruptedState.interruptStack.push({
      id: 'int_1',
      type: 'OPPONENT_SACRIFICE_CARD',
      targetPlayerId: 'b',
      payload: {},
      onResolveEffectId: 'CARD_10_SYLLAS',
    });
    expect(server.roomManager.getClockActivePlayerIds(interruptedState)).toEqual(['b']);
  });

  it('persists SQLite WAL transactions and seamlessly hot-recovers an in-progress match across server restarts + completes real WebSocket match', async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'seasons-wal-'));
    tempDirs.push(tmpDir);
    const dbFile = join(tmpDir, 'seasons.db');
    const secret = 'test-restart-secret';

    // 1. 启动实例 #1（文件型 SQLite WAL）
    const server1 = createSeasonsServer({
      port: 0,
      host: '127.0.0.1',
      dbPath: dbFile,
      sessionSecret: secret,
      disableBackgroundTimers: true,
    });
    expect(server1.db.getJournalMode().toLowerCase()).toBe('wal');

    const alice1 = connectMockClient(server1, 'a1', 'Alice');
    const bob1 = connectMockClient(server1, 'b1', 'Bob');

    alice1.ws.emitClientMessage({
      type: 'ROOM_CREATE',
      payload: {
        config: createDefaultGameConfig({
          playerCount: 2,
          difficulty: 'APPRENTICE',
          manualDiceRoll: false,
          seed: 555,
        }),
      },
    });
    const roomCode = (
      alice1.ws.lastMessageOfType('ROOM_UPDATED')!.payload.room as unknown as RoomPublicSnapshot
    ).roomCode;

    bob1.ws.emitClientMessage({ type: 'ROOM_JOIN', payload: { roomCode } });
    bob1.ws.emitClientMessage({ type: 'ROOM_READY', payload: { ready: true } });
    alice1.ws.emitClientMessage({ type: 'ROOM_START_GAME', payload: {} });

    // 执行第一手选骰
    const snap1 = getLatestProjectedView(alice1.ws);
    const firstActorId = snap1.view.players[snap1.view.activePlayerIndex]!.id;
    const firstActor = firstActorId === alice1.playerId ? alice1 : bob1;
    const firstDieId = snap1.view.board.currentRoundDice[0]!.id;

    firstActor.ws.emitClientMessage({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: 1,
        expectedVersion: snap1.stateVersion,
        command: { playerId: firstActorId, type: 'PICK_DIE', dieId: firstDieId },
      },
    });
    expect(firstActor.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);
    const versionBeforeCrash = getLatestProjectedView(firstActor.ws).stateVersion;
    expect(versionBeforeCrash).toBe(2);

    // 2. 模拟后端进程彻底关闭重启！
    await server1.stop();

    // 3. 在同一 SQLite WAL 文件上拉起全新实例 #2
    const server2 = createSeasonsServer({
      port: 0,
      host: '127.0.0.1',
      dbPath: dbFile,
      sessionSecret: secret,
      disableBackgroundTimers: true,
    });
    activeServers.push(server2);

    expect(server2.roomManager.getRoomCount()).toBe(1);
    const recoveredRoom = server2.roomManager.getRoomPublicSnapshotByCode(roomCode)!;
    expect(recoveredRoom).not.toBeNull();
    expect(recoveredRoom.status).toBe('PAUSED');
    expect(recoveredRoom.stateVersion).toBe(versionBeforeCrash);

    // 4. Alice 与 Bob 凭各自签名 sessionToken 断线重连，自动恢复座位与房间状态 IN_GAME！
    const alice2 = connectMockClient(server2, 'a2', 'Alice', alice1.sessionToken);
    expect(alice2.playerId).toBe(alice1.playerId);
    expect(alice2.activeRoomCode).toBe(roomCode);

    const bob2 = connectMockClient(server2, 'b2', 'Bob', bob1.sessionToken);
    expect(bob2.playerId).toBe(bob1.playerId);
    expect(bob2.activeRoomCode).toBe(roomCode);

    const resumedRoom = server2.roomManager.getRoomPublicSnapshotByCode(roomCode)!;
    expect(resumedRoom.status).toBe('IN_GAME');

    const aliceRecoveredSnap = getLatestProjectedView(alice2.ws);
    expect(aliceRecoveredSnap.stateVersion).toBe(versionBeforeCrash);
    expect(
      aliceRecoveredSnap.view.players.find((p) => p.id === firstActorId)!.selectedDieId,
    ).toBe(firstDieId);

    // 5. 验证 SQLite match_command_logs 持久化完整，可用于 100% 确定性重放
    const matchId = resumedRoom.matchId!;
    const matchRow = server2.db.getMatch(matchId)!;
    const logs = server2.db.getMatchCommandLogs(matchId);
    expect(matchRow.rng_seed).toBe(555);
    expect(logs).toHaveLength(1);
    expect(logs[0]!.command_type).toBe('PICK_DIE');

    // 用初始种子 + 日志本地重放验证结果一致
    const replayInit = createInitialGameState({
      config: JSON.parse(matchRow.config_json),
      players: recoveredRoom.seats.map((s, idx) => ({
        id: s.playerId,
        name: s.nickname,
        presetDeckIndex: idx,
      })),
    });
    const replayStep = dispatch(replayInit.state, JSON.parse(logs[0]!.payload_json));
    expect(replayStep.ok).toBe(true);
    if (replayStep.ok) {
      expect(replayStep.state.players.find((p) => p.id === firstActorId)!.selectedDieId).toBe(
        firstDieId,
      );
    }

    // 6. 验证 RFC 6455 WebSocket 握手与掩码帧/大包(>126B)解析（内存 Duplex 零端口依赖）
    const fakeServer = createServer();
    let acceptedConn: WsConnection | null = null;
    const receivedTexts: string[] = [];
    attachWebSocketServer(fakeServer, '/ws', (conn) => {
      acceptedConn = conn;
      conn.onMessage((text) => {
        receivedTexts.push(text);
        conn.send(`ECHO:${text}`);
      });
    });

    const writes: Buffer[] = [];
    const dataListeners: Array<(chunk: Buffer) => void> = [];
    const mockSocket = {
      destroyed: false,
      write(data: string | Uint8Array) {
        writes.push(typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data));
        return true;
      },
      end() {
        this.destroyed = true;
      },
      destroy() {
        this.destroyed = true;
      },
      on(ev: string, fn: (arg: Buffer) => void) {
        if (ev === 'data') dataListeners.push(fn);
        return this;
      },
    };

    const wsKey = 'dGhlIHNhbXBsZSBub25jZQ==';
    const expectedAccept = createHash('sha1')
      .update(`${wsKey}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');

    // 触发 upgrade 事件
    (fakeServer as unknown as { emit: (ev: string, ...args: unknown[]) => void }).emit(
      'upgrade',
      { url: '/ws', headers: { 'sec-websocket-key': wsKey } },
      mockSocket,
      Buffer.alloc(0),
    );

    expect(acceptedConn).not.toBeNull();
    const handshakeResp = writes[0]!.toString('utf8');
    expect(handshakeResp).toContain('HTTP/1.1 101 Switching Protocols');
    expect(handshakeResp).toContain(`Sec-WebSocket-Accept: ${expectedAccept}`);
    expect(handshakeResp.endsWith('\r\n\r\n')).toBe(true);
    expect(handshakeResp.endsWith('\r\n\r\n\r\n')).toBe(false);

    // 构造 200 字节客户端掩码帧（验证 126 扩展长度 + XOR 解掩码）
    const bigPayload = Buffer.from('A'.repeat(200), 'utf8');
    const mask = Buffer.from([0x12, 0x34, 0x56, 0x78]);
    const frameHeader = Buffer.alloc(4);
    frameHeader[0] = 0x81; // FIN + text
    frameHeader[1] = 0x80 | 126; // masked + 16-bit len
    frameHeader.writeUInt16BE(bigPayload.length, 2);
    const maskedPayload = Buffer.alloc(bigPayload.length);
    for (let i = 0; i < bigPayload.length; i++) {
      maskedPayload[i] = bigPayload[i]! ^ mask[i & 3]!;
    }
    const clientFrame = Buffer.concat([frameHeader, mask, maskedPayload]);
    for (const fn of dataListeners) fn(clientFrame);

    expect(receivedTexts).toEqual(['A'.repeat(200)]);
    // 校验服务端发回的帧头（16-bit 长度，无掩码）与正文
    const echoFrame = writes[1]!;
    expect(echoFrame[0]).toBe(0x81);
    expect(echoFrame[1]).toBe(126);
    expect(echoFrame.readUInt16BE(2)).toBe(205);
    expect(echoFrame.subarray(4).toString('utf8')).toBe(`ECHO:${'A'.repeat(200)}`);
  });

  it('plays a complete online match vs Bot to GAME_OVER, supports SYNC_REQUEST catch-up, and archives deterministic replay in SQLite', () => {
    const server = createSeasonsServer({
      dbPath: ':memory:',
      disableBackgroundTimers: true,
      commandRateLimit: { capacity: 5000, refillPerSec: 5000 },
    });
    activeServers.push(server);

    const human = connectMockClient(server, 'h1', 'SoloMage');
    human.ws.emitClientMessage({
      type: 'ROOM_CREATE',
      payload: {
        config: createDefaultGameConfig({
          playerCount: 2,
          difficulty: 'APPRENTICE',
          manualDiceRoll: false,
          seed: 888,
        }),
      },
    });
    const roomCode = (
      human.ws.lastMessageOfType('ROOM_UPDATED')!.payload.room as unknown as RoomPublicSnapshot
    ).roomCode;

    // 房主添加 1 名 Bot 填充空位并开局
    human.ws.emitClientMessage({ type: 'ROOM_ADD_BOT', payload: { nickname: 'AI 对手' } });
    human.ws.emitClientMessage({ type: 'ROOM_START_GAME', payload: {} });

    let seq = 1;
    let steps = 0;
    let testedSync = false;

    while (steps < 1200) {
      steps += 1;
      const latest = getLatestProjectedView(human.ws);
      if (latest.view.phase === 'GAME_OVER') break;

      // 中途测试一次 SYNC_REQUEST 追帧补发
      if (!testedSync && latest.stateVersion >= 4) {
        testedSync = true;
        const beforeCount = human.ws.sentMessages.length;
        human.ws.emitClientMessage({
          type: 'SYNC_REQUEST',
          payload: { lastKnownVersion: latest.stateVersion - 2 },
        });
        const syncMsg = human.ws.sentMessages[beforeCount]!;
        expect(syncMsg.type).toBe('GAME_PATCH_EVENTS');
        if (syncMsg.type === 'GAME_PATCH_EVENTS') {
          expect(syncMsg.payload.fromVersion).toBe(latest.stateVersion - 2);
          expect(syncMsg.payload.stateVersion).toBe(latest.stateVersion);
        }
      }

      const uiState = materializeProjectedStateForUI(latest.view);
      const legal = getLegalCommands(uiState, human.playerId);
      expect(legal.length).toBeGreaterThan(0);

      // 简单推进：优先选骰/解中断/结束回合以快速打完完整 3 年
      const chosen =
        legal.find((c) => c.type === 'RESOLVE_INTERRUPT') ??
        legal.find((c) => c.type === 'PICK_DIE') ??
        legal.find((c) => c.type === 'END_TURN') ??
        legal[0]!;

      human.ws.emitClientMessage({
        type: 'GAME_COMMAND',
        payload: {
          clientSeq: seq++,
          expectedVersion: latest.stateVersion,
          command: chosen,
        },
      });
      expect(human.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);
    }

    const finalSnap = getLatestProjectedView(human.ws);
    expect(finalSnap.view.phase).toBe('GAME_OVER');
    expect(finalSnap.view.finalScores).toHaveLength(2);
    expect(finalSnap.view.initialSeed).toBe(888);

    const finishedRoom = server.roomManager.getRoomPublicSnapshotByCode(roomCode)!;
    expect(finishedRoom.status).toBe('FINISHED');

    // 验证 SQLite matches + match_players + match_command_logs 完整落库且可 100% 重放至一致终局分数
    const match = server.db.getMatch(finishedRoom.matchId!)!;
    expect(match.status).toBe('FINISHED');
    expect(match.winner_id).toBeTruthy();

    const players = server.db.getMatchPlayers(match.id);
    expect(players).toHaveLength(2);

    const logs = server.db.getMatchCommandLogs(match.id);
    expect(logs.length).toBeGreaterThan(20);

    let replayState = createInitialGameState({
      config: JSON.parse(match.config_json),
      players: finishedRoom.seats.map((s, idx) => ({
        id: s.playerId,
        name: s.nickname,
        presetDeckIndex: idx,
      })),
    }).state;

    for (const row of logs) {
      const res = dispatch(replayState, JSON.parse(row.payload_json));
      expect(res.ok).toBe(true);
      if (res.ok) replayState = res.state;
    }

    expect(replayState.phase).toBe('GAME_OVER');
    expect(replayState.finalScores).toEqual(finalSnap.view.finalScores);
  });

  it('broadcasts live lobby rooms, online players, nickname updates, and lobby chat in real time', () => {
    const server = createSeasonsServer({
      dbPath: ':memory:',
      disableBackgroundTimers: true,
    });
    activeServers.push(server);

    const alice = connectMockClient(server, 'lobby_alice', '冬之贤者');
    const bob = connectMockClient(server, 'lobby_bob', '春之学徒');

    const initialLobby = bob.ws.lastMessageOfType('LOBBY_SNAPSHOT')!;
    expect(initialLobby).toBeDefined();
    expect(initialLobby.payload.rooms).toHaveLength(0);
    expect(initialLobby.payload.players).toHaveLength(2);
    expect(initialLobby.payload.players.map((p) => p.nickname).sort()).toEqual([
      '冬之贤者',
      '春之学徒',
    ]);
    expect(initialLobby.payload.players.every((p) => p.status === 'IN_LOBBY')).toBe(true);

    // Alice 开设具名房间 -> Bob 实时收到牌桌与在线状态变更
    alice.ws.emitClientMessage({
      type: 'ROOM_CREATE',
      payload: {
        roomName: '晚间大法师切磋桌',
        config: createDefaultGameConfig({ playerCount: 2, difficulty: 'ARCHMAGE' }),
      },
    });

    const afterCreate = bob.ws.lastMessageOfType('LOBBY_SNAPSHOT')!;
    expect(afterCreate.payload.rooms).toHaveLength(1);
    const createdRoom = afterCreate.payload.rooms[0]!;
    expect(createdRoom.roomName).toBe('晚间大法师切磋桌');
    expect(createdRoom.seats).toHaveLength(1);
    expect(createdRoom.seats[0]!.nickname).toBe('冬之贤者');

    const alicePresence = afterCreate.payload.players.find((p) => p.playerId === alice.playerId)!;
    expect(alicePresence.status).toBe('IN_ROOM');
    expect(alicePresence.roomCode).toBe(createdRoom.roomCode);

    // Bob 在大厅公屏发言 -> Alice 和 Bob 都收到 LOBBY_CHAT_MESSAGE
    bob.ws.emitClientMessage({
      type: 'LOBBY_CHAT_SEND',
      payload: { text: '来一把大法师！' },
    });
    expect(alice.ws.lastMessageOfType('LOBBY_CHAT_MESSAGE')?.payload.text).toBe('来一把大法师！');
    expect(bob.ws.lastMessageOfType('LOBBY_CHAT_MESSAGE')?.payload.senderName).toBe('春之学徒');

    // Bob 在线改名 -> 立即反映在全大厅名录
    bob.ws.emitClientMessage({
      type: 'AUTH_UPDATE_NICKNAME',
      payload: { nickname: '夏之大法师' },
    });
    const afterRename = alice.ws.lastMessageOfType('LOBBY_SNAPSHOT')!;
    expect(
      afterRename.payload.players.find((p) => p.playerId === bob.playerId)?.nickname,
    ).toBe('夏之大法师');

    // Alice 离开空房 -> 房间自动关闭，大厅实时同步清空
    alice.ws.emitClientMessage({ type: 'ROOM_LEAVE', payload: {} });
    const afterLeave = bob.ws.lastMessageOfType('LOBBY_SNAPSHOT')!;
    expect(afterLeave.payload.rooms).toHaveLength(0);
    expect(
      afterLeave.payload.players.find((p) => p.playerId === alice.playerId)?.status,
    ).toBe('IN_LOBBY');

    // Alice 断开连接 -> 在线玩家缩减为 1 人
    alice.ws.close();
    const afterDisconnect = bob.ws.lastMessageOfType('LOBBY_SNAPSHOT')!;
    expect(afterDisconnect.payload.players).toHaveLength(1);
    expect(afterDisconnect.payload.players[0]!.playerId).toBe(bob.playerId);
  });

  it('tracks reported PING rttMs, broadcasts PLAYER_LATENCIES to room & lobby, and clears on disconnect', () => {
    const server = createSeasonsServer({
      dbPath: ':memory:',
      disableBackgroundTimers: true,
    });
    activeServers.push(server);

    const alice = connectMockClient(server, 'lat_alice', 'Alice');
    const bob = connectMockClient(server, 'lat_bob', 'Bob');
    const lobbyWatcher = connectMockClient(server, 'lat_watcher', 'Watcher');

    // Alice 创建房间并加入 Bob + 一个 AI Bot
    alice.ws.emitClientMessage({
      type: 'ROOM_CREATE',
      payload: {
        config: createDefaultGameConfig({ playerCount: 3, difficulty: 'APPRENTICE' }),
      },
    });
    const roomSnap = alice.ws.lastMessageOfType('ROOM_UPDATED')!.payload
      .room as unknown as RoomPublicSnapshot;
    bob.ws.emitClientMessage({
      type: 'ROOM_JOIN',
      payload: { roomCode: roomSnap.roomCode },
    });
    alice.ws.emitClientMessage({ type: 'ROOM_ADD_BOT', payload: { nickname: 'Bot-1' } });

    // Alice 与 Bob 分别上报延迟
    alice.ws.emitClientMessage({ type: 'PING', payload: { ts: 1001, rttMs: 28 } });
    expect(alice.ws.lastMessageOfType('PONG')?.payload.ts).toBe(1001);
    expect(bob.ws.lastMessageOfType('PLAYER_LATENCIES')?.payload.latencies[alice.playerId]).toBe(28);
    expect(
      lobbyWatcher.ws.lastMessageOfType('PLAYER_LATENCIES')?.payload.latencies[alice.playerId],
    ).toBe(28);

    bob.ws.emitClientMessage({ type: 'PING', payload: { ts: 1002, rttMs: 145 } });
    const aliceLatMsg = alice.ws.lastMessageOfType('PLAYER_LATENCIES')!;
    expect(aliceLatMsg.payload.latencies[alice.playerId]).toBe(28);
    expect(aliceLatMsg.payload.latencies[bob.playerId]).toBe(145);

    // 房间公开快照与大厅快照应包含真人延迟，且不包含 Bot 延迟
    const publicRoom = server.roomManager.getRoomPublicSnapshotByCode(roomSnap.roomCode)!;
    expect(publicRoom.seats.find((s) => s.playerId === alice.playerId)?.latencyMs).toBe(28);
    expect(publicRoom.seats.find((s) => s.playerId === bob.playerId)?.latencyMs).toBe(145);
    expect(publicRoom.seats.find((s) => s.isBot)?.latencyMs).toBeUndefined();

    const lobbySnap = server.roomManager.getLobbySnapshot();
    expect(lobbySnap.players.find((p) => p.playerId === alice.playerId)?.latencyMs).toBe(28);
    expect(lobbySnap.players.find((p) => p.playerId === bob.playerId)?.latencyMs).toBe(145);

    // Bob 掉线后座位延迟被清除
    bob.ws.close();
    const afterBobDisconnect = server.roomManager.getRoomPublicSnapshotByCode(roomSnap.roomCode)!;
    const bobSeat = afterBobDisconnect.seats.find((s) => s.playerId === bob.playerId)!;
    expect(bobSeat.online).toBe(false);
    expect(bobSeat.latencyMs).toBeUndefined();
  });

  it('runs Enchanted Kingdom online match (EK_01 Elemental Construction + PRELUDE_TOKEN_PICK + Fog of War) with Bot into ROUND_PICK_DICE', () => {
    const server = createSeasonsServer({
      dbPath: ':memory:',
      disableBackgroundTimers: true,
      commandRateLimit: { capacity: 5000, refillPerSec: 5000 },
    });
    activeServers.push(server);

    const human = connectMockClient(server, 'ek_h1', '王国法师');
    human.ws.emitClientMessage({
      type: 'ROOM_CREATE',
      payload: {
        roomName: '魔法王国测试局',
        config: createDefaultGameConfig({
          playerCount: 2,
          difficulty: 'ARCHMAGE',
          expansions: ['ENCHANTED_KINGDOM'],
          enchantmentMode: 'SPECIFIED',
          specifiedEnchantmentId: 'EK_01_ELEMENTAL_CONSTRUCTION',
          enableSpecialAbilityTokens: true,
          manualDiceRoll: false,
          seed: 2026,
        }),
      },
    });
    human.ws.emitClientMessage({ type: 'ROOM_ADD_BOT', payload: { nickname: '王国 AI' } });
    human.ws.emitClientMessage({ type: 'ROOM_START_GAME', payload: {} });

    // 1. 应直接进入 EK_01 的 18 选 9 阶段，且 AI 已自动提交其 9 张，同时对人类严格保密 AI 候选标记
    const snap1 = getLatestProjectedView(human.ws);
    expect(snap1.view.phase).toBe('PRELUDE_DRAFT');
    expect(snap1.view.board.activeEnchantmentId).toBe('EK_01_ELEMENTAL_CONSTRUCTION');
    expect(snap1.view.prelude?.mode).toBe('EK_01_SELECT_9_OF_18');

    const me1 = snap1.view.players.find((p) => p.id === human.playerId)!;
    const bot1 = snap1.view.players.find((p) => p.id !== human.playerId)!;
    expect(me1.specialAbilityCandidates).toHaveLength(3);
    expect(bot1.specialAbilityCandidates).toBeNull();
    expect(bot1.specialAbilityTokenId).toBeNull();

    const myPack = snap1.view.prelude!.myDraftPack;
    expect(myPack).toHaveLength(18);

    // 2. 人类提交 9 张，立即推进至 PRELUDE_SPLIT
    human.ws.emitClientMessage({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: 1,
        expectedVersion: snap1.stateVersion,
        command: {
          playerId: human.playerId,
          type: 'ELEMENTAL_CONSTRUCTION_SUBMIT',
          selectedCardInstanceIds: myPack.slice(0, 9).map((c) => c.instanceId),
        },
      },
    });
    expect(human.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);

    const snap2 = getLatestProjectedView(human.ws);
    expect(snap2.view.phase).toBe('PRELUDE_SPLIT');
    const myDrafted = snap2.view.prelude!.myDraftedCards;
    expect(myDrafted).toHaveLength(9);

    // 3. 人类提交 3+3+3 分堆 -> 进入 PRELUDE_TOKEN_PICK（AI 自动暗选完毕，对人类保密）
    human.ws.emitClientMessage({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: 2,
        expectedVersion: snap2.stateVersion,
        command: {
          playerId: human.playerId,
          type: 'SPLIT_LIBRARIES',
          year1: myDrafted.slice(0, 3).map((c) => c.instanceId),
          year2: myDrafted.slice(3, 6).map((c) => c.instanceId),
          year3: myDrafted.slice(6, 9).map((c) => c.instanceId),
        },
      },
    });
    expect(human.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);

    const snap3 = getLatestProjectedView(human.ws);
    expect(snap3.view.phase).toBe('PRELUDE_TOKEN_PICK');
    const bot3 = snap3.view.players.find((p) => p.id !== human.playerId)!;
    // 在人类未确认前，不能偷看 AI 选了哪枚特殊能力标记
    expect(bot3.specialAbilityTokenId).toBeNull();

    // 4. 人类暗选 1 枚特殊能力标记 -> 双方同时翻开并进入 ROUND_PICK_DICE
    const chosenToken = snap3.view.players.find((p) => p.id === human.playerId)!
      .specialAbilityCandidates![0]!;
    human.ws.emitClientMessage({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: 3,
        expectedVersion: snap3.stateVersion,
        command: {
          playerId: human.playerId,
          type: 'PICK_SPECIAL_ABILITY_TOKEN',
          tokenId: chosenToken,
        },
      },
    });
    expect(human.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);

    const snap4 = getLatestProjectedView(human.ws);
    expect(snap4.view.phase).toBe('ROUND_PICK_DICE');
    expect(snap4.view.players.find((p) => p.id === human.playerId)!.specialAbilityTokenId).toBe(
      chosenToken,
    );
    expect(snap4.view.players.find((p) => p.id !== human.playerId)!.specialAbilityTokenId).toBeTruthy();
  });

  it('runs Path of Destiny online match (POD_01 Divine Destiny + Die of Destiny + Fog of War) with Bot', () => {
    const server = createSeasonsServer({
      dbPath: ':memory:',
      disableBackgroundTimers: true,
      commandRateLimit: { capacity: 5000, refillPerSec: 5000 },
    });
    activeServers.push(server);

    const human = connectMockClient(server, 'pod_h1', '命运法师');
    human.ws.emitClientMessage({
      type: 'ROOM_CREATE',
      payload: {
        roomName: '命运之路测试局',
        config: createDefaultGameConfig({
          playerCount: 2,
          difficulty: 'ARCHMAGE',
          expansions: ['ENCHANTED_KINGDOM', 'PATH_OF_DESTINY'],
          enchantmentMode: 'SPECIFIED',
          specifiedEnchantmentId: 'POD_01_DIVINE_DESTINY',
          enableSpecialAbilityTokens: false,
          manualDiceRoll: false,
          seed: 3030,
        }),
      },
    });
    human.ws.emitClientMessage({ type: 'ROOM_ADD_BOT', payload: { nickname: '命运 AI' } });
    human.ws.emitClientMessage({ type: 'ROOM_START_GAME', payload: {} });

    let seq = 1;
    let snap = getLatestProjectedView(human.ws);
    expect(snap.view.phase).toBe('PRELUDE_DRAFT');
    expect(snap.view.board.activeEnchantmentId).toBe('POD_01_DIVINE_DESTINY');

    // Complete 8 draft rounds
    while (snap.view.phase === 'PRELUDE_DRAFT') {
      const cardId = snap.view.prelude!.myDraftPack[0]!.instanceId;
      human.ws.emitClientMessage({
        type: 'GAME_COMMAND',
        payload: {
          clientSeq: seq++,
          expectedVersion: snap.stateVersion,
          command: { playerId: human.playerId, type: 'DRAFT_PICK_CARD', cardInstanceId: cardId },
        },
      });
      expect(human.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);
      snap = getLatestProjectedView(human.ws);
    }

    // Resolve Twist of Fate if human drafted #73
    while (snap.view.phase === 'PRELUDE_TWIST_OF_FATE') {
      const top = snap.view.interruptStack[snap.view.interruptStack.length - 1]!;
      const revealed = top.payload.revealedCards as Array<{ instanceId: string }>;
      human.ws.emitClientMessage({
        type: 'GAME_COMMAND',
        payload: {
          clientSeq: seq++,
          expectedVersion: snap.stateVersion,
          command: {
            playerId: human.playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { keepCardInstanceId: revealed[0]!.instanceId },
          },
        },
      });
      expect(human.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);
      snap = getLatestProjectedView(human.ws);
    }

    expect(snap.view.phase).toBe('PRELUDE_SPLIT');
    const myDrafted = snap.view.prelude!.myDraftedCards;
    human.ws.emitClientMessage({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: seq++,
        expectedVersion: snap.stateVersion,
        command: {
          playerId: human.playerId,
          type: 'SPLIT_LIBRARIES',
          year1: myDrafted.slice(0, 3).map((c) => c.instanceId),
          year2: myDrafted.slice(3, 6).map((c) => c.instanceId),
          year3: myDrafted.slice(6, 9).map((c) => c.instanceId),
        },
      },
    });
    expect(human.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);
    snap = getLatestProjectedView(human.ws);

    // Pick die -> enter PLAYER_TURN with CHOOSE_ROLL_DESTINY_DIE
    expect(snap.view.phase).toBe('ROUND_PICK_DICE');
    const takenIds = new Set(snap.view.players.map((p) => p.selectedDieId).filter(Boolean));
    const availableDie = snap.view.board.currentRoundDice.find((d) => !takenIds.has(d.id))!;
    human.ws.emitClientMessage({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: seq++,
        expectedVersion: snap.stateVersion,
        command: { playerId: human.playerId, type: 'PICK_DIE', dieId: availableDie.id },
      },
    });
    expect(human.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);
    snap = getLatestProjectedView(human.ws);

    expect(snap.view.phase).toBe('PLAYER_TURN');
    const topInt = snap.view.interruptStack[snap.view.interruptStack.length - 1];
    expect(topInt?.type).toBe('CHOOSE_ROLL_DESTINY_DIE');
    expect(topInt?.targetPlayerId).toBe(human.playerId);

    // Choose to roll the Die of Destiny!
    human.ws.emitClientMessage({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: seq++,
        expectedVersion: snap.stateVersion,
        command: {
          playerId: human.playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: topInt!.id,
          choice: { mode: 'ROLL_DESTINY_DIE' },
        },
      },
    });
    expect(human.ws.lastMessageOfType('COMMAND_ACK')?.payload.ok).toBe(true);
    snap = getLatestProjectedView(human.ws);
    const me = snap.view.players.find((p) => p.id === human.playerId)!;
    expect(me.destinyPoints).toBeGreaterThanOrEqual(1);
    expect(me.turnFlags.destinyDieUsed).toBe(true);
  });

  it('keeps guests completely stateless (0 SQLite user/session rows) while supporting guest reconnect, light account register/login, takeover guard, and private accountId isolation', () => {
    const server = createSeasonsServer({
      dbPath: ':memory:',
      disableBackgroundTimers: true,
    });
    activeServers.push(server);

    // 0. 多个游客连接、改名、聊天，绝不往 SQLite 的 users / sessions 表写入任何数据
    for (let i = 0; i < 5; i++) {
      const g = connectMockClient(server, `c_spam_guest_${i}`, `路人游客${i}`);
      expect(g.playerId.startsWith('gst_')).toBe(true);
      g.ws.emitClientMessage({
        type: 'AUTH_UPDATE_NICKNAME',
        payload: { nickname: `改名游客${i}` },
      });
      g.ws.close();
    }
    expect(server.db.getStorageStats().users).toBe(0);
    expect(server.db.getStorageStats().sessions).toBe(0);

    // 1. 游客连接并在大厅注册轻账号（此时才写入 users 与 sessions，仅 1 条轻账号记录）
    const guestWs = new MockWsConnection('c_guest_upgrade');
    server.roomManager.handleConnection(guestWs);
    guestWs.emitClientMessage({
      type: 'AUTH_HELLO',
      payload: { nickname: '星辉旅人' },
    });
    const guestWelcome = guestWs.lastMessageOfType('AUTH_WELCOME')!;
    expect(guestWelcome.payload.authMode).toBe('guest');
    expect(guestWelcome.payload.accountId).toBeNull();
    expect(guestWelcome.payload.playerId.startsWith('gst_')).toBe(true);
    expect(server.db.getStorageStats().users).toBe(0);

    // 非邮箱格式应被拒绝
    guestWs.emitClientMessage({
      type: 'AUTH_HELLO',
      payload: {
        authMode: 'register',
        accountId: 'Alice_99',
        nickname: '大法师爱丽丝',
      },
    });
    expect(guestWs.lastMessageOfType('ERROR')?.payload.errorCode).toBe('INVALID_ACCOUNT_ID');
    expect(server.db.getStorageStats().users).toBe(0);

    // 注册有效邮箱格式轻账号
    guestWs.emitClientMessage({
      type: 'AUTH_HELLO',
      payload: {
        authMode: 'register',
        accountId: 'Alice@Example.com',
        nickname: '大法师爱丽丝',
      },
    });
    const regWelcome = guestWs.lastMessageOfType('AUTH_WELCOME')!;
    expect(regWelcome.payload.playerId.startsWith('usr_')).toBe(true);
    expect(regWelcome.payload.authMode).toBe('account');
    expect(regWelcome.payload.accountId).toBe('Alice@Example.com');
    expect(regWelcome.payload.nickname).toBe('大法师爱丽丝');
    const alicePlayerId = regWelcome.payload.playerId;
    expect(server.db.getStorageStats().users).toBe(1);
    expect(server.db.getStorageStats().registeredAccounts).toBe(1);
    expect(server.db.getStorageStats().sessions).toBe(1);

    // 重复注册（忽略大小写）应拒绝
    const dupWs = new MockWsConnection('c_dup');
    server.roomManager.handleConnection(dupWs);
    dupWs.emitClientMessage({
      type: 'AUTH_HELLO',
      payload: { authMode: 'register', accountId: 'alice@example.com', nickname: '冒充者' },
    });
    expect(dupWs.lastMessageOfType('ERROR')?.payload.errorCode).toBe('ACCOUNT_ALREADY_EXISTS');

    // 隐私隔离：公开大厅快照中绝不能泄露邮箱 accountId
    const lobbyJson = JSON.stringify(server.roomManager.getLobbySnapshot());
    expect(lobbyJson).not.toContain('Alice@Example.com');
    expect(lobbyJson).not.toContain('alice@example.com');

    // 创建房间 + 添加 Bot 并开局
    guestWs.emitClientMessage({
      type: 'ROOM_CREATE',
      payload: {
        roomName: '爱丽丝的牌桌',
        config: createDefaultGameConfig({ playerCount: 2, difficulty: 'APPRENTICE', seed: 901 }),
      },
    });
    guestWs.emitClientMessage({ type: 'ROOM_ADD_BOT', payload: {} });
    guestWs.emitClientMessage({ type: 'ROOM_START_GAME', payload: {} });
    const createdRoom = guestWs.lastMessageOfType('ROOM_UPDATED')!.payload
      .room as unknown as RoomPublicSnapshot;
    expect(createdRoom.status).toBe('IN_GAME');

    // 2. 防误顶号保护：另一个设备在爱丽丝在线对局时尝试免密登录，不应直接顶掉原连接
    const secondDeviceWs = new MockWsConnection('c_second_device');
    server.roomManager.handleConnection(secondDeviceWs);
    secondDeviceWs.emitClientMessage({
      type: 'AUTH_HELLO',
      payload: { authMode: 'login', accountId: 'alice@example.com' },
    });
    const takeoverReq = secondDeviceWs.lastMessageOfType('AUTH_TAKEOVER_REQUIRED');
    expect(takeoverReq).toBeDefined();
    expect(takeoverReq!.payload.inGame).toBe(true);
    expect(takeoverReq!.payload.roomCode).toBe(createdRoom.roomCode);
    expect(guestWs.isOpen).toBe(true); // 原设备未被顶掉

    // 二次确认后强制接管：旧设备收到 SESSION_REPLACED 并关闭，新设备无缝进入对局并收到快照
    secondDeviceWs.emitClientMessage({
      type: 'AUTH_HELLO',
      payload: { authMode: 'login', accountId: 'alice@example.com', forceTakeover: true },
    });
    expect(guestWs.lastMessageOfType('ERROR')?.payload.errorCode).toBe('SESSION_REPLACED');
    expect(guestWs.isOpen).toBe(false);

    const secondWelcome = secondDeviceWs.lastMessageOfType('AUTH_WELCOME')!;
    expect(secondWelcome.payload.playerId).toBe(alicePlayerId);
    expect(secondWelcome.payload.nickname).toBe('大法师爱丽丝'); // 保留原昵称
    expect(secondWelcome.payload.activeRoomCode).toBe(createdRoom.roomCode);
    expect(secondDeviceWs.lastMessageOfType('GAME_STATE_SNAPSHOT')).toBeDefined();

    // 单轻账号 sessions 去重：换设备重新登录后 sessions 表仍严格只保留最新 1 条
    expect(server.db.getStorageStats().sessions).toBe(1);

    // 3. 保留游客模式与游客无状态断线重连（即使进行中误离房也能自动找回，且始终 0 写入 users/sessions）
    const pGuest = connectMockClient(server, 'c_pure_guest', '纯粹游客');
    expect(pGuest.playerId.startsWith('gst_')).toBe(true);
    pGuest.ws.emitClientMessage({
      type: 'ROOM_CREATE',
      payload: {
        config: createDefaultGameConfig({ playerCount: 2, difficulty: 'APPRENTICE', seed: 902 }),
      },
    });
    pGuest.ws.emitClientMessage({ type: 'ROOM_ADD_BOT', payload: {} });
    pGuest.ws.emitClientMessage({ type: 'ROOM_START_GAME', payload: {} });
    const guestRoom = pGuest.ws.lastMessageOfType('ROOM_UPDATED')!.payload
      .room as unknown as RoomPublicSnapshot;

    // 游客在对局中离开房间（变为 PAUSED），再用原无状态 guest sessionToken 重连，应能自动回到原对局
    pGuest.ws.emitClientMessage({ type: 'ROOM_LEAVE', payload: {} });
    pGuest.ws.close();

    const pGuestRe = connectMockClient(
      server,
      'c_pure_guest_re',
      '纯粹游客',
      pGuest.sessionToken,
    );
    expect(pGuestRe.playerId).toBe(pGuest.playerId);
    expect(pGuestRe.activeRoomCode).toBe(guestRoom.roomCode);
    expect(pGuestRe.ws.lastMessageOfType('GAME_STATE_SNAPSHOT')).toBeDefined();

    // 全程仍然只有爱丽丝 1 个轻账号落库，没有任何游客写入 users 表
    expect(server.db.getStorageStats().users).toBe(1);
    expect(server.db.getStorageStats().registeredAccounts).toBe(1);
  });

  it('tracks persistent leaderboard ELO/win-rate and enforces 10-day match retention without erasing leaderboard stats', () => {
    const dir = mkdtempSync(join(tmpdir(), 'seasons-retention-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'seasons.db');

    const server = createSeasonsServer({
      dbPath,
      disableBackgroundTimers: true,
    });
    activeServers.push(server);

    const now = Date.now();
    const twelveDaysAgo = now - 12 * 24 * 3600 * 1000;
    const twoDaysAgo = now - 2 * 24 * 3600 * 1000;
    const fortyDaysAgo = now - 40 * 24 * 3600 * 1000;

    // 注册两个轻账号 + 一个长期休眠的无战绩游客
    server.db.upsertUser({
      id: 'usr_a',
      username: '常胜法师',
      accountId: 'victor@example.com',
      createdAt: fortyDaysAgo,
      lastActiveAt: now,
    });
    server.db.upsertUser({
      id: 'usr_b',
      username: '挑战者',
      accountId: 'challenger@example.com',
      createdAt: fortyDaysAgo,
      lastActiveAt: now,
    });
    server.db.upsertUser({
      id: 'usr_dormant_guest',
      username: '过路游客',
      createdAt: fortyDaysAgo,
      lastActiveAt: fortyDaysAgo,
    });

    // 写入一场 12 天前已完成对局 + 指令日志
    server.db.createMatch({
      id: 'm_old_12d',
      room_code: 'OLD001',
      mode: 'ONLINE_PVP',
      difficulty: 'ARCHMAGE',
      player_count: 2,
      rng_seed: 111,
      config_json: JSON.stringify(createDefaultGameConfig({ playerCount: 2 })),
      status: 'IN_GAME',
      winner_id: null,
      started_at: twelveDaysAgo - 1000,
      finished_at: null,
    });
    server.db.appendMatchCommandLog({
      matchId: 'm_old_12d',
      seqNo: 1,
      playerId: 'usr_a',
      commandType: 'END_TURN',
      payloadJson: JSON.stringify({ type: 'END_TURN', playerId: 'usr_a' }),
      createdAt: twelveDaysAgo,
    });
    server.db.finishMatch('m_old_12d', 'usr_a', twelveDaysAgo, [
      {
        match_id: 'm_old_12d',
        user_id: 'usr_a',
        seat_index: 0,
        color: 'blue',
        final_prestige: 185,
        crystals: 45,
        cards_in_play_count: 8,
        hand_penalty: 0,
        bonus_penalty: 0,
        rank: 1,
      },
      {
        match_id: 'm_old_12d',
        user_id: 'usr_b',
        seat_index: 1,
        color: 'red',
        final_prestige: 130,
        crystals: 30,
        cards_in_play_count: 7,
        hand_penalty: 0,
        bonus_penalty: 0,
        rank: 2,
      },
    ]);

    // 写入一场 2 天前已完成对局（应在 10 天保留期内保留）
    server.db.createMatch({
      id: 'm_recent_2d',
      room_code: 'NEW002',
      mode: 'ONLINE_PVP',
      difficulty: 'ARCHMAGE',
      player_count: 2,
      rng_seed: 222,
      config_json: JSON.stringify(createDefaultGameConfig({ playerCount: 2 })),
      status: 'IN_GAME',
      winner_id: null,
      started_at: twoDaysAgo - 1000,
      finished_at: null,
    });
    server.db.appendMatchCommandLog({
      matchId: 'm_recent_2d',
      seqNo: 1,
      playerId: 'usr_a',
      commandType: 'END_TURN',
      payloadJson: JSON.stringify({ type: 'END_TURN', playerId: 'usr_a' }),
      createdAt: twoDaysAgo,
    });
    server.db.finishMatch('m_recent_2d', 'usr_a', twoDaysAgo, [
      {
        match_id: 'm_recent_2d',
        user_id: 'usr_a',
        seat_index: 0,
        color: 'blue',
        final_prestige: 195,
        crystals: 50,
        cards_in_play_count: 9,
        hand_penalty: 0,
        bonus_penalty: 0,
        rank: 1,
      },
      {
        match_id: 'm_recent_2d',
        user_id: 'usr_b',
        seat_index: 1,
        color: 'red',
        final_prestige: 150,
        crystals: 35,
        cards_in_play_count: 8,
        hand_penalty: 0,
        bonus_penalty: 0,
        rank: 2,
      },
    ]);

    // 写入一条已过期 session 与一个 8 天无活动的僵尸 PAUSED 房间
    server.db.saveSession({
      token: 'expired.tok',
      user_id: 'usr_b',
      active_room_id: null,
      expires_at: now - 1000,
    });
    server.db.upsertActiveRoom({
      room_id: 'rm_zombie',
      room_code: 'ZMB999',
      host_id: 'usr_a',
      status: 'PAUSED',
      password_hash: null,
      config_json: JSON.stringify(createDefaultGameConfig({ playerCount: 2 })),
      state_version: 5,
      state_json: JSON.stringify({ seats: [], spectators: [], authState: null }),
      updated_at: now - 8 * 24 * 3600 * 1000,
    });

    // 执行有界存储维护（10 天保留）
    const report = server.roomManager.runStorageMaintenance(now);
    expect(report.removedExpiredMatches).toBe(1);
    expect(report.removedAbandonedRoomIds).toEqual(['rm_zombie']);
    expect(report.removedExpiredSessions).toBe(1);
    expect(report.removedDormantGuests).toBe(1);

    // 12 天前对局及其指令日志已级联清除，2 天前对局完好保留
    expect(server.db.getMatch('m_old_12d')).toBeUndefined();
    expect(server.db.getMatchCommandLogs('m_old_12d')).toHaveLength(0);
    expect(server.db.getMatch('m_recent_2d')).toBeDefined();
    expect(server.db.getMatchCommandLogs('m_recent_2d')).toHaveLength(1);
    expect(server.db.getUser('usr_dormant_guest')).toBeUndefined();

    // 排行榜累计战绩与 ELO 仍完整保留（包含 12 天前那场战绩！）
    const leaderboard = server.roomManager.getLeaderboard(10);
    expect(leaderboard).toHaveLength(2);
    expect(leaderboard[0]!.playerId).toBe('usr_a');
    expect(leaderboard[0]!.rank).toBe(1);
    expect(leaderboard[0]!.gamesPlayed).toBe(2);
    expect(leaderboard[0]!.wins).toBe(2);
    expect(leaderboard[0]!.winRate).toBe(100);
    expect(leaderboard[0]!.highestPrestige).toBe(195);
    expect(leaderboard[0]!.eloRating).toBeGreaterThan(1000);
    expect(leaderboard[0]!.isAccount).toBe(true);

    expect(leaderboard[1]!.playerId).toBe('usr_b');
    expect(leaderboard[1]!.gamesPlayed).toBe(2);
    expect(leaderboard[1]!.wins).toBe(0);
    expect(leaderboard[1]!.eloRating).toBeLessThan(1000);

    // 存储统计可用
    const stats = server.db.getStorageStats();
    expect(stats.matches).toBe(1);
    expect(stats.registeredAccounts).toBe(2);
    expect(stats.dbSizeBytes).toBeGreaterThan(0);
  });

  it('supports opt-in reconnect (autoRejoin: false) without yanking player into paused room and lets user rejoin or abandon cleanly', () => {
    const server = createSeasonsServer({ dbPath: ':memory:', disableBackgroundTimers: true });
    activeServers.push(server);

    const alice = connectMockClient(server, 'optin_1', '爱丽丝');
    alice.ws.emitClientMessage({
      type: 'ROOM_CREATE',
      payload: {
        roomName: '爱丽丝的测试桌',
        config: createDefaultGameConfig({ playerCount: 2, difficulty: 'ARCHMAGE' }),
      },
    });
    const created = alice.ws.lastMessageOfType('ROOM_UPDATED')!.payload
      .room as unknown as RoomPublicSnapshot;
    alice.ws.emitClientMessage({ type: 'ROOM_ADD_BOT', payload: {} });
    alice.ws.emitClientMessage({ type: 'ROOM_START_GAME', payload: {} });
    expect(alice.ws.lastMessageOfType('GAME_STATE_SNAPSHOT')).toBeDefined();

    // 爱丽丝断线，房间进入 PAUSED
    alice.ws.close();
    expect(server.roomManager.getRoomPublicSnapshotByCode(created.roomCode)?.status).toBe('PAUSED');

    // 爱丽丝以 autoRejoin: false 重新连接大厅：不应被强制拉回房间，也不应恢复 IN_GAME
    const wsPrompt = new MockWsConnection('optin_2');
    server.roomManager.handleConnection(wsPrompt);
    wsPrompt.emitClientMessage({
      type: 'AUTH_HELLO',
      payload: {
        nickname: '爱丽丝',
        sessionToken: alice.sessionToken,
        autoRejoin: false,
      },
    });
    const welcome = wsPrompt.lastMessageOfType('AUTH_WELCOME')!;
    expect(welcome.payload.autoRejoined).toBe(false);
    expect(welcome.payload.recoverableRoom?.roomCode).toBe(created.roomCode);
    expect(welcome.payload.recoverableRoom?.role).toBe('PLAYER');
    expect(welcome.payload.recoverableRoom?.otherHumanCount).toBe(0);
    expect(wsPrompt.lastMessageOfType('ROOM_UPDATED')).toBeUndefined();
    expect(wsPrompt.lastMessageOfType('GAME_STATE_SNAPSHOT')).toBeUndefined();
    expect(server.roomManager.getRoomPublicSnapshotByCode(created.roomCode)?.status).toBe('PAUSED');

    // 用户确认返回原对局：发 ROOM_JOIN 后恢复 IN_GAME 并下发快照
    wsPrompt.emitClientMessage({
      type: 'ROOM_JOIN',
      payload: { roomCode: created.roomCode },
    });
    expect(wsPrompt.lastMessageOfType('GAME_STATE_SNAPSHOT')).toBeDefined();
    expect(server.roomManager.getRoomPublicSnapshotByCode(created.roomCode)?.status).toBe(
      'IN_GAME',
    );

    // 再次断线后以 autoRejoin: false 重连，并选择放弃该纯人机牌桌
    wsPrompt.close();
    const wsAbandon = new MockWsConnection('optin_3');
    server.roomManager.handleConnection(wsAbandon);
    wsAbandon.emitClientMessage({
      type: 'AUTH_HELLO',
      payload: {
        nickname: '爱丽丝',
        sessionToken: alice.sessionToken,
        autoRejoin: false,
      },
    });
    expect(wsAbandon.lastMessageOfType('AUTH_WELCOME')!.payload.recoverableRoom?.roomCode).toBe(
      created.roomCode,
    );
    wsAbandon.emitClientMessage({
      type: 'ROOM_LEAVE',
      payload: { roomCode: created.roomCode, abandon: true },
    });
    expect(server.roomManager.getRoomPublicSnapshotByCode(created.roomCode)).toBeNull();
  });
});
