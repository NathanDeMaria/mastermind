import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const MAX_TRIES = 5;
const LOCK_MS = 60_000;
const SESSION_MS = 12 * 60 * 60 * 1000;
const hash = (s) => createHash('sha256').update(String(s)).digest();

/** PIN login. Five wrong PINs locks that device out for a minute. */
export class HostAuth {
  constructor(pin, now = Date.now) {
    this.pin = hash(pin);
    this.now = now;
    this.sessions = new Map();
    this.tries = new Map();
  }

  /** Returns { token } or { error, status }. */
  login(pin, device) {
    const now = this.now();
    let entry = this.tries.get(device);
    if (entry?.lockedUntil && entry.lockedUntil <= now) entry = undefined;
    if (entry?.lockedUntil) {
      const wait = Math.ceil((entry.lockedUntil - now) / 1000);
      return { status: 429, error: `Too many wrong PINs. Wait ${wait}s.` };
    }
    if (!timingSafeEqual(hash(pin), this.pin)) {
      const count = (entry?.count ?? 0) + 1;
      this.tries.set(device, { count, lockedUntil: count >= MAX_TRIES ? now + LOCK_MS : 0 });
      return { status: 401, error: 'Wrong PIN.' };
    }
    this.tries.delete(device);
    const token = randomBytes(32).toString('hex');
    this.sessions.set(token, now + SESSION_MS);
    return { token };
  }

  tokenFrom(cookieHeader) { return /(?:^|;\s*)mm_host=([0-9a-f]{64})/.exec(cookieHeader ?? '')?.[1]; }

  check(cookieHeader) { return (this.sessions.get(this.tokenFrom(cookieHeader)) ?? 0) > this.now(); }

  logout(cookieHeader) { this.sessions.delete(this.tokenFrom(cookieHeader)); }
}
