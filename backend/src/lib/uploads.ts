import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import { env } from '../config/env.js';
import { AppError } from './errors.js';

export const UPLOAD_ROOT = path.resolve(env.UPLOAD_DIR);

/** Raster images only. SVG is excluded because it can carry scripts. */
const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** Files are held in memory (size-limited) so their real content can be checked before anything is written. */
export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 5 },
});

export const SAFE_NAME = /^[A-Za-z0-9_-]+\.(png|jpg|webp)$/;
export const UPLOAD_DIRS = ['branding', 'assets'] as const;
export type UploadDir = (typeof UPLOAD_DIRS)[number];

/**
 * Validates an uploaded image by its magic bytes (the declared MIME type and file name
 * are ignored), stores it under a random name and returns the relative path "dir/name".
 */
export async function saveImage(file: Express.Multer.File | undefined, dir: UploadDir): Promise<string> {
  if (!file) throw AppError.badRequest('Choose an image file to upload.');
  const detected = await fileTypeFromBuffer(file.buffer);
  const ext = detected ? IMAGE_TYPES[detected.mime] : undefined;
  if (!ext) throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Only PNG, JPEG or WebP images are accepted.');
  const name = `${randomBytes(12).toString('base64url')}.${ext}`;
  await mkdir(path.join(UPLOAD_ROOT, dir), { recursive: true });
  await writeFile(path.join(UPLOAD_ROOT, dir, name), file.buffer, { flag: 'wx' });
  return `${dir}/${name}`;
}

/** Resolves "dir/name" to an absolute path inside the upload root, or null if it is not a valid stored file name. */
export function resolveUpload(relative: string): string | null {
  const [dir, name, ...rest] = relative.split('/');
  if (rest.length || !dir || !name || !UPLOAD_DIRS.includes(dir as UploadDir) || !SAFE_NAME.test(name)) return null;
  return path.join(UPLOAD_ROOT, dir, name);
}

export async function removeUpload(relative: string | null | undefined) {
  if (!relative) return;
  const abs = resolveUpload(relative);
  if (abs) await unlink(abs).catch(() => undefined);
}
