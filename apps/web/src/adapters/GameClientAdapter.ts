import type { DispatchResult, GameState } from '@seasons/engine';
import type { DomainEvent, PlayerCommand } from '@seasons/protocol';

export interface StructuredLogEntry {
  id: number;
  year: 1 | 2 | 3;
  month: number;
  season: GameState['board']['season'];
  round: number;
  event: DomainEvent;
}

/**
 * 前端统一引擎通信适配器接口：
 * M3 使用 LocalHotseatAdapter 直接调用本地 @seasons/engine；
 * M5 联机阶段无缝替换为 WebSocketAdapter，前端业务组件零重写。
 */
export interface GameClientAdapter {
  getState(): GameState;
  getLogs(): readonly StructuredLogEntry[];
  canUndo(): boolean;
  sendCommand(cmd: PlayerCommand): DispatchResult;
  undo(): boolean;
}
