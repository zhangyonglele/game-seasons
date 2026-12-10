interface Buffer extends Uint8Array {
  toString(
    encoding?: 'utf8' | 'utf-8' | 'base64' | 'hex' | 'latin1',
    start?: number,
    end?: number,
  ): string;
  readUInt16BE(offset?: number): number;
  readUInt32BE(offset?: number): number;
  readBigUInt64BE(offset?: number): bigint;
  writeUInt16BE(value: number, offset?: number): number;
  writeUInt32BE(value: number, offset?: number): number;
  writeBigUInt64BE(value: bigint, offset?: number): number;
  subarray(start?: number, end?: number): Buffer;
  copy(target: Uint8Array, targetStart?: number, sourceStart?: number, sourceEnd?: number): number;
}

interface BufferConstructor {
  from(input: string, encoding?: 'utf8' | 'utf-8' | 'base64' | 'hex'): Buffer;
  from(input: Uint8Array | ArrayBuffer | number[]): Buffer;
  alloc(size: number, fill?: number): Buffer;
  allocUnsafe(size: number): Buffer;
  concat(list: ReadonlyArray<Uint8Array>, totalLength?: number): Buffer;
  isBuffer(obj: unknown): obj is Buffer;
  byteLength(input: string | Uint8Array, encoding?: string): number;
}

declare const Buffer: BufferConstructor;

interface NodeProcess {
  env: Record<string, string | undefined>;
  cwd(): string;
  exit(code?: number): never;
  on(event: string, listener: (...args: unknown[]) => void): NodeProcess;
}

declare const process: NodeProcess;

interface Console {
  log(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  info(...args: unknown[]): void;
}
declare const console: Console;

declare function setTimeout(fn: (...args: unknown[]) => void, delay?: number): number;
declare function clearTimeout(handle: number | undefined): void;
declare function setInterval(fn: (...args: unknown[]) => void, delay?: number): number;
declare function clearInterval(handle: number | undefined): void;

declare class URL {
  constructor(input: string, base?: string);
  pathname: string;
  searchParams: {
    get(name: string): string | null;
  };
}

declare class WebSocket {
  static readonly CONNECTING: number;
  static readonly OPEN: number;
  static readonly CLOSING: number;
  static readonly CLOSED: number;
  readonly readyState: number;
  constructor(url: string);
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: string,
    listener: (event: { data?: unknown; code?: number; reason?: string }) => void,
  ): void;
}

declare module 'node:net' {
  export interface Duplex {
    destroyed: boolean;
    write(data: string | Uint8Array): boolean;
    end(data?: string | Uint8Array): void;
    destroy(): void;
    on(event: 'data', listener: (chunk: Buffer) => void): this;
    on(event: 'close', listener: () => void): this;
    on(event: 'error', listener: (err: Error) => void): this;
    setNoDelay?(noDelay?: boolean): this;
  }
}

declare module 'node:http' {
  import type { Duplex } from 'node:net';

  export interface IncomingMessage {
    method?: string;
    url?: string;
    headers: Record<string, string | string[] | undefined>;
  }

  export interface ServerResponse {
    statusCode: number;
    setHeader(name: string, value: string): void;
    writeHead(statusCode: number, headers?: Record<string, string>): this;
    end(chunk?: string | Buffer): this;
  }

  export interface AddressInfo {
    address: string;
    family: string;
    port: number;
  }

  export interface Server {
    listen(port: number, host?: string, cb?: () => void): this;
    close(cb?: (err?: Error) => void): this;
    address(): AddressInfo | string | null;
    on(
      event: 'upgrade',
      listener: (req: IncomingMessage, socket: Duplex, head: Buffer) => void,
    ): this;
    on(event: string, listener: (...args: unknown[]) => void): this;
  }

  export function createServer(
    listener?: (req: IncomingMessage, res: ServerResponse) => void,
  ): Server;
}

declare module 'node:crypto' {
  export interface Hash {
    update(data: string | Uint8Array): this;
    digest(encoding: 'hex' | 'base64'): string;
  }
  export function createHash(algorithm: string): Hash;
  export function createHmac(algorithm: string, key: string | Uint8Array): Hash;
  export function randomBytes(size: number): Buffer;
  export function randomUUID(): string;
  export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean;
}

declare module 'node:fs' {
  export interface Stats {
    isFile(): boolean;
    isDirectory(): boolean;
    size: number;
  }
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
  export function existsSync(path: string): boolean;
  export function readFileSync(path: string): Buffer;
  export function statSync(path: string): Stats;
  export function unlinkSync(path: string): void;
  export function mkdtempSync(prefix: string): string;
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
}

declare module 'node:os' {
  export function tmpdir(): string;
}

declare module 'node:path' {
  export const sep: string;
  export function dirname(p: string): string;
  export function extname(p: string): string;
  export function resolve(...paths: string[]): string;
  export function join(...paths: string[]): string;
}

declare module 'node:sqlite' {
  export interface StatementSync {
    run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
    get(...params: unknown[]): Record<string, unknown> | undefined;
    all(...params: unknown[]): Record<string, unknown>[];
  }

  export class DatabaseSync {
    constructor(location: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }
}
