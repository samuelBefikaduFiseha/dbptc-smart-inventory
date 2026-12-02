import type { Request, Response } from 'express';
import { parse } from '../../middleware/error-handler.js';
import { currentUser, loadUser } from '../../middleware/auth.js';
import { issueCsrfToken, rotateCsrfToken } from '../../middleware/csrf.js';
import { ok } from '../../lib/http.js';
import { logActivity } from '../../lib/activity.js';
import { revokeUserSessions } from '../../session/prisma-session-store.js';
import { SESSION_COOKIE } from '../../session/session.js';
import { ChangePasswordSchema, LoginSchema, UpdateProfileSchema } from './auth.schemas.js';
import * as service from './auth.service.js';

const regenerate = (req: Request) =>
  new Promise<void>((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
const save = (req: Request) =>
  new Promise<void>((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));

export async function csrf(req: Request, res: Response) {
  ok(res, { csrfToken: issueCsrfToken(req) });
}

export async function login(req: Request, res: Response) {
  const { username, password } = parse(LoginSchema, req.body);
  const userId = await service.authenticate(username, password);

  // Session fixation defence: always issue a brand-new session id on sign-in.
  await regenerate(req);
  req.session.userId = userId;
  req.session.loginAt = Date.now();
  const csrfToken = rotateCsrfToken(req);
  await save(req);

  await new Promise<void>((resolve) => void loadUser(req, res, () => resolve()));
  const user = currentUser(req);
  await logActivity(req, { action: 'LOGIN', entityType: 'User', entityId: user.id, description: `${user.username} signed in` });
  ok(res, { user: await service.getProfile(user), csrfToken });
}

export async function logout(req: Request, res: Response) {
  if (req.user) {
    await logActivity(req, { action: 'LOGOUT', entityType: 'User', entityId: req.user.id, description: `${req.user.username} signed out` });
  }
  await new Promise<void>((resolve) => req.session.destroy(() => resolve()));
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.status(204).end();
}

export async function me(req: Request, res: Response) {
  ok(res, await service.getProfile(currentUser(req)));
}

export async function changePassword(req: Request, res: Response) {
  const user = currentUser(req);
  const { currentPassword, newPassword } = parse(ChangePasswordSchema, req.body);
  await service.changePassword(user.id, currentPassword, newPassword);
  await revokeUserSessions(user.id, req.sessionID);
  await logActivity(req, { action: 'PASSWORD_CHANGED', entityType: 'User', entityId: user.id, description: `${user.username} changed their password` });
  ok(res, { message: 'Password changed. Other signed-in sessions were signed out.' });
}

export async function updateProfile(req: Request, res: Response) {
  const user = currentUser(req);
  const data = parse(UpdateProfileSchema, req.body);
  await service.updateProfile(user.id, data);
  await logActivity(req, { action: 'PROFILE_UPDATED', entityType: 'User', entityId: user.id, description: `${user.username} updated their profile` });
  ok(res, await service.getProfile(user));
}
