import { createHash } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:net';

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME_BYTES = 1024 * 1024; // 1 MB 防恶意超大帧

export interface WsConnection {
  readonly id: string;
  readonly isOpen: boolean;
  send(text: string): void;
  close(code?: number, reason?: string): void;
  onMessage(listener: (text: string) => void): void;
  onClose(listener: () => void): void;
}

function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let header: Buffer;

  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  return Buffer.concat([header, payload]);
}

class RawWsConnection implements WsConnection {
  private open = true;
  private buffer: Buffer = Buffer.alloc(0);
  private fragments: Buffer[] = [];
  private fragmentOpcode: number | null = null;
  private readonly messageListeners: Array<(text: string) => void> = [];
  private readonly closeListeners: Array<() => void> = [];

  constructor(
    public readonly id: string,
    private readonly socket: Duplex,
    initialHead: Buffer,
  ) {
    this.socket.setNoDelay?.(true);

    this.socket.on('data', (chunk) => {
      this.handleData(chunk);
    });
    this.socket.on('close', () => {
      this.markClosed();
    });
    this.socket.on('error', () => {
      this.markClosed();
    });

    if (initialHead.length > 0) {
      this.handleData(initialHead);
    }
  }

  get isOpen(): boolean {
    return this.open && !this.socket.destroyed;
  }

  send(text: string): void {
    if (!this.isOpen) return;
    const payload = Buffer.from(text, 'utf8');
    const frame = encodeFrame(0x1, payload);
    try {
      this.socket.write(frame);
    } catch {
      this.markClosed();
    }
  }

  close(code = 1000, reason = ''): void {
    if (!this.open) return;
    const reasonBuf = Buffer.from(reason, 'utf8');
    const payload = Buffer.alloc(2 + reasonBuf.length);
    payload.writeUInt16BE(code, 0);
    reasonBuf.copy(payload, 2);
    try {
      this.socket.write(encodeFrame(0x8, payload));
      this.socket.end();
    } catch {
      // ignore socket errors during close
    }
    this.markClosed();
  }

  onMessage(listener: (text: string) => void): void {
    this.messageListeners.push(listener);
  }

  onClose(listener: () => void): void {
    this.closeListeners.push(listener);
  }

  private markClosed(): void {
    if (!this.open) return;
    this.open = false;
    for (const cb of this.closeListeners) {
      cb();
    }
  }

  private handleData(chunk: Buffer): void {
    if (!this.open) return;
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0]!;
      const b1 = this.buffer[1]!;
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        const bigLen = this.buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_FRAME_BYTES)) {
          this.close(1009, 'Message too big');
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_FRAME_BYTES) {
        this.close(1009, 'Message too big');
        return;
      }

      const maskBytes = masked ? 4 : 0;
      const frameLen = offset + maskBytes + payloadLen;
      if (this.buffer.length < frameLen) return;

      const payload = Buffer.allocUnsafe(payloadLen);
      if (masked) {
        const maskKey = this.buffer.subarray(offset, offset + 4);
        const raw = this.buffer.subarray(offset + 4, frameLen);
        for (let i = 0; i < payloadLen; i++) {
          payload[i] = raw[i]! ^ maskKey[i & 3]!;
        }
      } else {
        this.buffer.subarray(offset, frameLen).copy(payload);
      }

      this.buffer = this.buffer.subarray(frameLen);
      this.handleFrame(fin, opcode, payload);
    }
  }

  private handleFrame(fin: boolean, opcode: number, payload: Buffer): void {
    // Control frames (Close = 0x8, Ping = 0x9, Pong = 0xA)
    if (opcode === 0x8) {
      this.close(1000);
      return;
    }
    if (opcode === 0x9) {
      if (this.isOpen) {
        this.socket.write(encodeFrame(0xa, payload));
      }
      return;
    }
    if (opcode === 0xa) {
      return;
    }

    // Data frames (Continuation = 0x0, Text = 0x1, Binary = 0x2)
    if (opcode === 0x1 || opcode === 0x2) {
      if (fin) {
        if (opcode === 0x1) {
          this.emitMessage(payload.toString('utf8'));
        }
      } else {
        this.fragmentOpcode = opcode;
        this.fragments = [payload];
      }
      return;
    }

    if (opcode === 0x0 && this.fragmentOpcode !== null) {
      this.fragments.push(payload);
      const total = this.fragments.reduce((sum, b) => sum + b.length, 0);
      if (total > MAX_FRAME_BYTES) {
        this.close(1009, 'Fragmented message too big');
        return;
      }
      if (fin) {
        const combined = Buffer.concat(this.fragments, total);
        const origOpcode = this.fragmentOpcode;
        this.fragmentOpcode = null;
        this.fragments = [];
        if (origOpcode === 0x1) {
          this.emitMessage(combined.toString('utf8'));
        }
      }
    }
  }

  private emitMessage(text: string): void {
    for (const cb of this.messageListeners) {
      cb(text);
    }
  }
}

/**
 * 零外部依赖 RFC 6455 WebSocket 升级挂载器。
 */
export function attachWebSocketServer(
  httpServer: Server,
  pathPrefix: string,
  onConnection: (conn: WsConnection, req: IncomingMessage) => void,
): { closeAll: () => void } {
  const activeConns = new Set<WsConnection>();
  let connSeq = 0;

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = req.url ?? '/';
    const parsedPath = reqUrl.split('?')[0] ?? '/';
    if (parsedPath !== pathPrefix) {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const rawKey = req.headers['sec-websocket-key'];
    const key = Array.isArray(rawKey) ? rawKey[0] : rawKey;
    if (!key) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = createHash('sha1').update(`${key}${WS_MAGIC_GUID}`).digest('base64');
    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n');

    socket.write(headers);

    connSeq += 1;
    const conn = new RawWsConnection(`ws_${connSeq}`, socket, head);
    activeConns.add(conn);
    conn.onClose(() => {
      activeConns.delete(conn);
    });
    onConnection(conn, req);
  });

  return {
    closeAll: () => {
      for (const conn of [...activeConns]) {
        conn.close(1001, 'Server shutting down');
      }
      activeConns.clear();
    },
  };
}
