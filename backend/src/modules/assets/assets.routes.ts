import { Router, type Request } from 'express';
import { z } from 'zod';
import { currentUser, requirePermission } from '../../middleware/auth.js';
import { parse } from '../../middleware/error-handler.js';
import { created, ok } from '../../lib/http.js';
import { logActivity } from '../../lib/activity.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { imageUpload, removeUpload, saveImage } from '../../lib/uploads.js';
import { getSettings } from '../settings/settings.service.js';
import * as service from './assets.service.js';
import { labelsPdf, qrPng, qrSvg, scanUrl } from './qr.js';

export const assetsRouter = Router();

const canView = requirePermission('assets.view', 'assets.view_all');
const idParam = (req: Request) => parse(z.coerce.number().int().positive(), req.params.id);
const MAX_LABELS = 500;

assetsRouter.get('/', canView, async (req, res) => {
  const { rows, meta } = await service.listAssets(currentUser(req), parse(service.ListAssetsQuery, req.query));
  ok(res, rows, meta);
});

assetsRouter.post('/', requirePermission('assets.create'), async (req, res) => {
  const user = currentUser(req);
  const asset = await service.createAsset(user, parse(service.CreateAssetSchema, req.body));
  await logActivity(req, {
    action: 'CREATED',
    entityType: 'Asset',
    entityId: asset.id,
    description: `${user.username} registered ${asset.assetCode} (${asset.name}) for ${asset.department.code}`,
  });
  created(res, service.present(asset, user));
});

// ─── Scanning (declared before /:id) ───

/** A scanned QR code resolves to the live record. The token identifies the asset; it never authenticates. */
assetsRouter.get('/scan/:token', requirePermission('assets.scan'), async (req, res) => {
  const token = String(req.params.token);
  if (!service.QR_TOKEN.test(token)) throw new AppError(404, 'NOT_FOUND', 'This is not a valid property QR code.');
  ok(res, await service.resolveScan(currentUser(req), { qrToken: token }));
});

/** Manual fallback when a label is damaged: look up by the printed asset code. */
assetsRouter.get('/lookup', requirePermission('assets.scan'), async (req, res) => {
  const { code } = parse(z.object({ code: z.string().trim().toUpperCase().min(3, 'Enter an asset code').max(40) }), req.query);
  ok(res, await service.resolveScan(currentUser(req), { assetCode: code }));
});

// ─── Bulk labels ───

const LabelsBody = z
  .object({
    assetIds: z.array(z.coerce.number().int().positive()).min(1, 'Select at least one property').max(MAX_LABELS).optional(),
    filters: service.LabelFilters.optional(),
  })
  .refine((b) => Boolean(b.assetIds) !== Boolean(b.filters), 'Send either assetIds or filters');

/** A4 PDF of labels for the selected assets, or for every asset matching the list filters (up to 500). */
assetsRouter.post('/labels', requirePermission('assets.qr'), async (req, res) => {
  const user = currentUser(req);
  const body = parse(LabelsBody, req.body);
  const scope = service.scopeOf(user);
  const where = body.assetIds
    ? { AND: [{ id: { in: body.assetIds } }, ...(scope !== null ? [{ departmentId: scope }] : [])] }
    : service.buildWhere(body.filters!, scope);
  const total = await prisma.asset.count({ where });
  if (total === 0) throw AppError.rule('No properties match the selection.');
  if (total > MAX_LABELS) throw AppError.rule(`${total} properties match. Narrow the filters to ${MAX_LABELS} or fewer per print run.`);

  const assets = await prisma.asset.findMany({ where, select: { id: true, assetCode: true, name: true, qrToken: true }, orderBy: { assetCode: 'asc' } });
  if (body.assetIds && assets.length !== new Set(body.assetIds).size) throw AppError.notFound('One or more properties');

  const pdf = await labelsPdf(await getSettings(), assets.map((a) => ({ code: a.assetCode, name: a.name, qrToken: a.qrToken })));
  await logActivity(req, {
    action: 'LABELS_PRINTED',
    entityType: 'Asset',
    entityId: assets.length === 1 ? assets[0]!.id : null,
    description: `${user.username} generated ${assets.length} QR label${assets.length === 1 ? '' : 's'}${assets.length === 1 ? ` for ${assets[0]!.assetCode}` : ''}`,
    metadata: { count: assets.length },
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="qr-labels-${new Date().toISOString().slice(0, 10)}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
});

// ─── Single asset ───

assetsRouter.get('/:id', canView, async (req, res) => {
  ok(res, await service.getAsset(currentUser(req), idParam(req)));
});

assetsRouter.patch('/:id', requirePermission('assets.update'), async (req, res) => {
  const user = currentUser(req);
  const { asset, changed } = await service.updateAsset(user, idParam(req), parse(service.UpdateAssetSchema, req.body));
  if (changed.length) {
    await logActivity(req, {
      action: 'UPDATED',
      entityType: 'Asset',
      entityId: asset.id,
      description: `${user.username} updated ${asset.assetCode}: ${changed.join(', ')}`,
      metadata: { fields: changed },
    });
  }
  ok(res, service.present(asset, user));
});

for (const [path, archived] of [['archive', true], ['restore', false]] as const) {
  assetsRouter.post(`/:id/${path}`, requirePermission('assets.archive'), async (req, res) => {
    const user = currentUser(req);
    const asset = await service.setArchived(user, idParam(req), archived);
    await logActivity(req, {
      action: archived ? 'ARCHIVED' : 'RESTORED',
      entityType: 'Asset',
      entityId: asset.id,
      description: `${user.username} ${archived ? 'archived' : 'restored'} ${asset.assetCode}`,
    });
    ok(res, service.present(asset, user));
  });
}

assetsRouter.post('/:id/photo', requirePermission('assets.update'), imageUpload.single('photo'), async (req, res) => {
  const user = currentUser(req);
  const assetId = idParam(req);
  await service.findVisible(user, assetId); // check access before writing the file
  const photoPath = await saveImage(req.file, 'assets');
  try {
    const { asset, previous } = await service.setPhoto(user, assetId, photoPath);
    await removeUpload(previous);
    await logActivity(req, { action: 'PHOTO_UPDATED', entityType: 'Asset', entityId: asset.id, description: `${user.username} updated the photo of ${asset.assetCode}` });
    ok(res, service.present(asset, user));
  } catch (err) {
    await removeUpload(photoPath);
    throw err;
  }
});

assetsRouter.delete('/:id/photo', requirePermission('assets.update'), async (req, res) => {
  const user = currentUser(req);
  const { asset, previous } = await service.setPhoto(user, idParam(req), null);
  await removeUpload(previous);
  if (previous) {
    await logActivity(req, { action: 'PHOTO_REMOVED', entityType: 'Asset', entityId: asset.id, description: `${user.username} removed the photo of ${asset.assetCode}` });
  }
  ok(res, service.present(asset, user));
});

assetsRouter.get('/:id/history', canView, async (req, res) => {
  ok(res, await service.getHistory(currentUser(req), idParam(req)));
});

/** QR image for one asset: ?format=png|svg, &download=1 for a file download. */
assetsRouter.get('/:id/qr', requirePermission('assets.qr'), async (req, res) => {
  const { format, download } = parse(
    z.object({ format: z.enum(['png', 'svg']).default('png'), download: z.enum(['0', '1']).default('0') }),
    req.query,
  );
  const asset = await service.findVisible(currentUser(req), idParam(req));
  const url = scanUrl(await getSettings(), asset.qrToken);
  const filename = `${asset.assetCode}-qr.${format}`;
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Content-Disposition', `${download === '1' ? 'attachment' : 'inline'}; filename="${filename}"`);
  if (format === 'svg') {
    res.type('image/svg+xml').send(await qrSvg(url));
  } else {
    res.type('image/png').send(await qrPng(url));
  }
});
