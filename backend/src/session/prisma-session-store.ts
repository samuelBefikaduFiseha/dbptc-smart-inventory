import session from 'express-session';
import type { SessionData } from 'express-session';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';

declare module 'express-session' {
  interface SessionData {
    userId?: number;
    csrfToken?: string;
    loginAt?: number;
  }
}

type Cb = (err?: unknown, data?: SessionData | null) => void;

/**
 * Persistent MySQL-backed session store (via Prisma). The userId column allows
 * revoking every session of a user (deactivation, password reset, logout-all).
 */
export class PrismaSessionStore extends session.Store {
  private cleanupTimer?: NodeJS.Timeout;

  constructor(private readonly defaultTtlMs: number) {
    super();
    this.cleanupTimer = setInterval(() => void this.prune(), 15 * 60 * 1000);
    this.cleanupTimer.unref();
  }

  private expiry(sess: SessionData): Date {
    const exp = sess.cookie?.expires;
    return exp ? new Date(exp) : new Date(Date.now() + this.defaultTtlMs);
  }

  override get(sid: string, cb: Cb) {
    prisma.session
      .findUnique({ where: { id: sid } })
      .then((row) => {
        if (!row || row.expiresAt <= new Date()) return cb(null, null);
        cb(null, JSON.parse(row.data) as SessionData);
      })
      .catch((err) => cb(err));
  }

  override set(sid: string, sess: SessionData, cb?: (err?: unknown) => void) {
    const data = JSON.stringify(sess);
    const expiresAt = this.expiry(sess);
    const userId = sess.userId ?? null;
    prisma.session
      .upsert({
        where: { id: sid },
        create: { id: sid, data, expiresAt, userId },
        update: { data, expiresAt, userId },
      })
      .then(() => cb?.())
      .catch((err) => cb?.(err));
  }

  override touch(sid: string, sess: SessionData, cb?: (err?: unknown) => void) {
    prisma.session
      .updateMany({ where: { id: sid }, data: { expiresAt: this.expiry(sess) } })
      .then(() => cb?.())
      .catch((err) => cb?.(err));
  }

  override destroy(sid: string, cb?: (err?: unknown) => void) {
    prisma.session
      .deleteMany({ where: { id: sid } })
      .then(() => cb?.())
      .catch((err) => cb?.(err));
  }

  async prune() {
    try {
      await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    } catch (err) {
      logger.warn({ err }, 'Session prune failed');
    }
  }

  close() {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
  }
}

export async function revokeUserSessions(userId: number, exceptSid?: string) {
  await prisma.session.deleteMany({
    where: { userId, ...(exceptSid ? { NOT: { id: exceptSid } } : {}) },
  });
}
