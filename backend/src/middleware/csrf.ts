import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors.js';
import { generateCsrfToken } from '../lib/tokens.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const CSRF_HEADER = 'x-csrf-token';

/** Synchronizer-token pattern: the token lives in the server-side session and must be echoed in a header. */
export function issueCsrfToken(req: Request): string {
  req.session.csrfToken ??= generateCsrfToken();
  return req.session.csrfToken;
}

export function rotateCsrfToken(req: Request): string {
  req.session.csrfToken = generateCsrfToken();
  return req.session.csrfToken;
}

export function csrfProtection(req: Request, _res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) return next();
  const expected = req.session?.csrfToken;
  const provided = req.get(CSRF_HEADER);
  if (!expected || !provided) {
    throw new AppError(403, 'CSRF_INVALID', 'Security token missing. Refresh the page and try again.');
  }
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new AppError(403, 'CSRF_INVALID', 'Security token is invalid. Refresh the page and try again.');
  }
  next();
}
