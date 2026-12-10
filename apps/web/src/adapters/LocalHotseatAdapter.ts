import {
  createInitialGameState,
  dispatch,
  type CreateGameOptions,
  type DispatchResult,
  type GameState,
} from '@seasons/engine';
import type { DomainEvent, PlayerCommand } from '@seasons/protocol';
import type { GameClientAdapter, StructuredLogEntry } from './GameClientAdapter';

interface UndoSnapshot {
  state: GameState;
  logCount: number;
}

export class LocalHotseatAdapter implements GameClientAdapter {
  private state: GameState;
  private logs: StructuredLogEntry[] = [];
  private undoStack: UndoSnapshot[] = [];
  private nextLogId = 1;

  constructor(options: CreateGameOptions) {
    const { state, events } = createInitialGameState(options);
    this.state = state;
    this.appendLogs(state, events);
  }

  getState(): GameState {
    return this.state;
  }

  getLogs(): readonly StructuredLogEntry[] {
    return this.logs;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  sendCommand(cmd: PlayerCommand): DispatchResult {
    const prevState = this.state;
    const prevLogCount = this.logs.length;

    const result = dispatch(prevState, cmd);
    if (!result.ok) {
      return result;
    }

    if (result.undoSafe) {
      this.undoStack.push({ state: prevState, logCount: prevLogCount });
    } else {
      // 触发抽牌、重掷或跨玩家中断后立即清空安全撤销栈
      this.undoStack = [];
    }

    this.state = result.state;
    this.appendLogs(result.state, result.events);
    return result;
  }

  undo(): boolean {
    const snap = this.undoStack.pop();
    if (!snap) return false;
    this.state = snap.state;
    this.logs = this.logs.slice(0, snap.logCount);
    return true;
  }

  private appendLogs(state: GameState, events: readonly DomainEvent[]): void {
    for (const event of events) {
      this.logs.push({
        id: this.nextLogId++,
        year: state.board.year,
        month: state.board.month,
        season: state.board.season,
        round: state.board.round,
        event,
      });
    }
  }
}
