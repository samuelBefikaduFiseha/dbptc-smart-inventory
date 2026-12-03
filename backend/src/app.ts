import express, { Router } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { env, isProduction } from './config/env.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { ok } from './lib/http.js';
import { sessionMiddleware } from './session/session.js';
import { csrfProtection } from './middleware/csrf.js';
import { loadUser } from './middleware/auth.js';
import { apiLimiter } from './middleware/rate-limit.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { openApiDocument } from './docs/openapi.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { settingsRouter } from './modules/settings/settings.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { organizationRouter } from './modules/organization/organization.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { rolesRouter } from './modules/roles/roles.routes.js';
import { filesRouter } from './modules/files/files.routes.js';
import { assetsRouter } from './modules/assets/assets.routes.js';
import { stockItemsRouter, stockTransactionsRouter } from './modules/stock/stock.routes.js';
import { requestsRouter } from './modules/requests/requests.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import {
  assetOperationsRouter,
  assignmentsRouter,
  disposalsRouter,
  maintenanceRouter,
  returnsRouter,
  transfersRouter,
} from './modules/operations/operations.routes.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', 1);

  app.use(
    helmet({
      // The API only serves JSON, files and Swagger UI; Swagger needs inline styles/scripts.
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.CORS_ORIGINS.includes(origin)),
      credentials: true,
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    }),
  );
  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === '/api/v1/health' } }));
  app.use(express.json({ limit: '200kb' }));
  app.use(express.urlencoded({ extended: false, limit: '50kb' }));

  const api = Router();
  api.use(apiLimiter);
  api.use(sessionMiddleware);
  api.use(csrfProtection);
  api.use(loadUser);

  api.get('/health', async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    ok(res, { status: 'ok', time: new Date().toISOString() });
  });
  api.use('/auth', authRouter);
  api.use('/settings', settingsRouter);
  api.use('/dashboard', dashboardRouter);
  api.use('/', organizationRouter);
  api.use('/users', usersRouter);
  api.use('/roles', rolesRouter);
  api.use('/files', filesRouter);
  api.use('/assets', assetsRouter);
  api.use('/assets', assetOperationsRouter);
  api.use('/assignments', assignmentsRouter);
  api.use('/returns', returnsRouter);
  api.use('/transfers', transfersRouter);
  api.use('/maintenance', maintenanceRouter);
  api.use('/disposals', disposalsRouter);
  api.use('/stock-items', stockItemsRouter);
  api.use('/stock-transactions', stockTransactionsRouter);
  api.use('/requests', requestsRouter);
  api.use('/notifications', notificationsRouter);

  app.use('/api/v1', api);

  if (!isProduction || process.env.EXPOSE_API_DOCS === 'true') {
    app.get('/api/docs/openapi.json', (_req, res) => res.json(openApiDocument));
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument, { customSiteTitle: 'DBPTC Smart Inventory API' }));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
