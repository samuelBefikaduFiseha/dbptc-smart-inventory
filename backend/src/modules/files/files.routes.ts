import { Router } from 'express';
import { existsSync } from 'node:fs';
import { requirePermission } from '../../middleware/auth.js';
import { AppError } from '../../lib/errors.js';
import { resolveUpload } from '../../lib/uploads.js';

/**
 * Serves stored uploads by their random names. Only names produced by saveImage()
 * are accepted, so path traversal is impossible.
 *  - branding/*  public (the college logo appears on the sign-in page)
 *  - assets/*    signed-in users who can view properties
 */
export const filesRouter = Router();

function send(dir: string, name: string, res: import('express').Response) {
  const abs = resolveUpload(`${dir}/${name}`);
  if (!abs || !existsSync(abs)) throw AppError.notFound('File');
  res.setHeader('Cache-Control', dir === 'branding' ? 'public, max-age=86400' : 'private, max-age=3600');
  res.sendFile(abs);
}

filesRouter.get('/branding/:name', (req, res) => send('branding', String(req.params.name), res));
filesRouter.get('/assets/:name', requirePermission('assets.view', 'assets.view_all'), (req, res) =>
  send('assets', String(req.params.name), res),
);
