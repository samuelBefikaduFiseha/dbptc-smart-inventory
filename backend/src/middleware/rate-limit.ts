import type { Response } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { isTest } from '../config/env.js';

const handler = (_req: unknown, res: Response) =>
  res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait and try again.' } });

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => isTest,
  handler,
});

/** Login attempts per IP + username. Account lockout in the auth service adds a second layer. */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const body = req.body as { username?: unknown } | undefined;
    const username = typeof body?.username === 'string' ? body.username.toLowerCase().slice(0, 60) : '';
    return `${ipKeyGenerator(req.ip ?? '')}:${username}`;
  },
  skip: () => process.env.DISABLE_LOGIN_RATE_LIMIT === 'true',
  handler,
});
