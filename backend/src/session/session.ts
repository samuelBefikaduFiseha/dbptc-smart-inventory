import session from 'express-session';
import { env } from '../config/env.js';
import { PrismaSessionStore } from './prisma-session-store.js';

export const SESSION_COOKIE = 'dbptc.sid';
const ttlMs = env.SESSION_TTL_MINUTES * 60 * 1000;

export const sessionStore = new PrismaSessionStore(ttlMs);

export const sessionMiddleware = session({
  name: SESSION_COOKIE,
  secret: env.SESSION_SECRET,
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  // Sliding expiration: each authenticated request extends the session up to the TTL.
  rolling: true,
  proxy: env.TRUST_PROXY,
  cookie: {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    maxAge: ttlMs,
    path: '/',
  },
});
