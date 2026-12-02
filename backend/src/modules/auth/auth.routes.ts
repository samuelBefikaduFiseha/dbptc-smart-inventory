import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { loginLimiter } from '../../middleware/rate-limit.js';
import * as c from './auth.controller.js';

export const authRouter = Router();

authRouter.get('/csrf', c.csrf);
authRouter.post('/login', loginLimiter, c.login);
authRouter.post('/logout', c.logout);
authRouter.get('/me', requireAuth, c.me);
authRouter.patch('/profile', requireAuth, c.updateProfile);
authRouter.post('/change-password', requireAuth, c.changePassword);
