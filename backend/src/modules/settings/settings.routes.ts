import { Router } from 'express';
import { requireAuth, requirePermission, currentUser } from '../../middleware/auth.js';
import { parse } from '../../middleware/error-handler.js';
import { ok } from '../../lib/http.js';
import { logActivity } from '../../lib/activity.js';
import { imageUpload, removeUpload, saveImage } from '../../lib/uploads.js';
import { getSettings, updateSettings, UpdateSettingsSchema } from './settings.service.js';

export const settingsRouter = Router();

/** Branding needed before sign-in (login page). Exposes nothing sensitive. */
settingsRouter.get('/public', async (_req, res) => {
  const s = await getSettings();
  ok(res, {
    collegeName: s.college.name,
    collegeNameAmharic: s.college.nameAmharic,
    shortName: s.college.shortName,
    logoUrl: s.college.logoPath ? `/api/v1/files/${s.college.logoPath}` : null,
    academicYear: s.academicYear,
  });
});

settingsRouter.get('/', requireAuth, async (_req, res) => {
  ok(res, await getSettings());
});

/** Upload the college logo (PNG/JPEG/WebP, content-checked). Replaces and deletes the previous file. */
settingsRouter.post('/logo', requirePermission('settings.manage'), imageUpload.single('logo'), async (req, res) => {
  const user = currentUser(req);
  const current = await getSettings();
  const logoPath = await saveImage(req.file, 'branding');
  const updated = await updateSettings({ college: { ...current.college, logoPath } }, user.id);
  await removeUpload(current.college.logoPath);
  await logActivity(req, { action: 'LOGO_UPDATED', entityType: 'Setting', description: `${user.username} uploaded a new college logo` });
  ok(res, updated);
});

settingsRouter.delete('/logo', requirePermission('settings.manage'), async (req, res) => {
  const user = currentUser(req);
  const current = await getSettings();
  const updated = await updateSettings({ college: { ...current.college, logoPath: null } }, user.id);
  await removeUpload(current.college.logoPath);
  await logActivity(req, { action: 'LOGO_REMOVED', entityType: 'Setting', description: `${user.username} removed the college logo` });
  ok(res, updated);
});

settingsRouter.patch('/', requirePermission('settings.manage'), async (req, res) => {
  const user = currentUser(req);
  const patch = parse(UpdateSettingsSchema, req.body);
  const updated = await updateSettings(patch, user.id);
  await logActivity(req, {
    action: 'SETTINGS_UPDATED',
    entityType: 'Setting',
    description: `Updated settings: ${Object.keys(patch).join(', ')}`,
    metadata: { keys: Object.keys(patch) },
  });
  ok(res, updated);
});
