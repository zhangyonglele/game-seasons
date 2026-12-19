import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface SignedSessionPayload {
  userId: string;
  issuedAt: number;
  nonce: string;
  guest?: boolean;
}

/**
 * 生成 HMAC-SHA256 签名的无状态/可验签 sessionToken，防止伪造他人 playerId。
 * 游客模式使用 `isGuest: true` 纯无状态验签，无需写入 SQLite 的 users/sessions 表。
 */
export function signSessionToken(
  userId: string,
  secret: string,
  options?: { isGuest?: boolean },
): string {
  const payload: SignedSessionPayload = {
    userId,
    issuedAt: Date.now(),
    nonce: randomBytes(12).toString('hex'),
    ...(options?.isGuest ? { guest: true } : {}),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  const sig = createHmac('sha256', secret).update(encoded).digest('hex');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string, secret: string): SignedSessionPayload | null {
  const dotIdx = token.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expected = createHmac('sha256', secret).update(encoded).digest('hex');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const raw = Buffer.from(encoded, 'base64').toString('utf8');
    const parsed = JSON.parse(raw) as Partial<SignedSessionPayload>;
    if (
      typeof parsed.userId !== 'string' ||
      parsed.userId.length === 0 ||
      typeof parsed.issuedAt !== 'number' ||
      typeof parsed.nonce !== 'string'
    ) {
      return null;
    }
    return {
      userId: parsed.userId,
      issuedAt: parsed.issuedAt,
      nonce: parsed.nonce,
      ...(parsed.guest === true ? { guest: true } : {}),
    };
  } catch {
    return null;
  }
}

export function hashRoomPassword(password: string): string {
  const salt = randomBytes(8).toString('hex');
  const digest = createHash('sha256').update(`${salt}:${password}`).digest('hex');
  return `${salt}:${digest}`;
}

export function verifyRoomPassword(password: string, storedHash: string): boolean {
  const sep = storedHash.indexOf(':');
  if (sep <= 0) return false;
  const salt = storedHash.slice(0, sep);
  const expected = storedHash.slice(sep + 1);
  const actual = createHash('sha256').update(`${salt}:${password}`).digest('hex');
  const a = Buffer.from(actual, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * 单连接令牌桶频控限流器（默认常规指令 10 条/秒，聊天 1 条/秒）。
 */
export class TokenBucketRateLimiter {
  private tokens: number;
  private lastRefillMs: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSec: number,
    nowMs = Date.now(),
  ) {
    this.tokens = capacity;
    this.lastRefillMs = nowMs;
  }

  consume(cost = 1, nowMs = Date.now()): boolean {
    const elapsedSec = Math.max(0, (nowMs - this.lastRefillMs) / 1000);
    if (elapsedSec > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsedSec * this.refillPerSec);
      this.lastRefillMs = nowMs;
    }
    if (this.tokens < cost) {
      return false;
    }
    this.tokens -= cost;
    return true;
  }
}
