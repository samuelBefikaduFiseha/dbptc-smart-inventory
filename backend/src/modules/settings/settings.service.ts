import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { env } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';

/** Every configurable institutional setting, with defaults. Stored as one row per top-level key. */
export const SettingsSchema = z.object({
  college: z.object({
    name: z.string().trim().min(2).max(160),
    nameAmharic: z.string().trim().max(160).default(''),
    shortName: z.string().trim().min(2).max(20),
    logoPath: z.string().max(255).nullable().default(null),
    address: z.string().trim().max(255).default(''),
    phone: z.string().trim().max(40).default(''),
    email: z.union([z.email(), z.literal('')]).default(''),
    website: z.string().trim().max(160).default(''),
  }),
  application: z.object({
    /** Base URL encoded into QR codes. Must be reachable from staff phones (HTTPS for camera access). */
    publicUrl: z.url(),
    assetCodePrefix: z.string().trim().regex(/^[A-Z0-9]{2,10}$/, 'Use 2–10 uppercase letters or digits'),
  }),
  academicYear: z.object({
    ethiopian: z.string().regex(/^\d{4}$/, 'Use a four-digit year'),
    gregorianLabel: z.string().trim().max(20),
  }),
  reports: z.object({
    headerSubtitle: z.string().trim().max(160).default(''),
    footerNote: z.string().trim().max(255).default(''),
  }),
  qrLabels: z.object({
    widthMm: z.number().min(25).max(120),
    heightMm: z.number().min(20).max(100),
    columns: z.number().int().min(1).max(6),
    gapMm: z.number().min(0).max(10),
  }),
  notifications: z.object({
    lowStockEnabled: z.boolean(),
    overdueReturnsEnabled: z.boolean(),
    requestUpdatesEnabled: z.boolean(),
  }),
});

export type Settings = z.infer<typeof SettingsSchema>;
export type SettingsKey = keyof Settings;

export const DEFAULT_SETTINGS: Settings = {
  college: {
    name: 'Debre Berhan Polytechnic College',
    nameAmharic: 'ደብረ ብርሃን ፖሊቴክኒክ ኮሌጅ',
    shortName: 'DBPTC',
    logoPath: null,
    address: 'Debre Berhan, Amhara Region, Ethiopia',
    phone: '',
    email: '',
    website: '',
  },
  application: { publicUrl: env.PUBLIC_APP_URL, assetCodePrefix: 'DBPTC' },
  academicYear: { ethiopian: '2019', gregorianLabel: '2026/27' },
  reports: { headerSubtitle: 'Property and Inventory Management Office', footerNote: '' },
  qrLabels: { widthMm: 63.5, heightMm: 38.1, columns: 3, gapMm: 2.5 },
  notifications: { lowStockEnabled: true, overdueReturnsEnabled: true, requestUpdatesEnabled: true },
};

let cache: Settings | null = null;

export async function getSettings(): Promise<Settings> {
  if (cache) return cache;
  const rows = await prisma.setting.findMany();
  const merged: Record<string, unknown> = structuredClone(DEFAULT_SETTINGS);
  for (const row of rows) {
    if (row.key in merged && row.value && typeof row.value === 'object') {
      merged[row.key] = { ...(merged[row.key] as object), ...(row.value as object) };
    }
  }
  const parsed = SettingsSchema.safeParse(merged);
  cache = parsed.success ? parsed.data : DEFAULT_SETTINGS;
  return cache;
}

export const UpdateSettingsSchema = SettingsSchema.partial();

export async function updateSettings(patch: Partial<Settings>, userId: number): Promise<Settings> {
  const current = await getSettings();
  const next = SettingsSchema.parse({ ...current, ...patch });
  const { widthMm, columns, gapMm, heightMm } = next.qrLabels;
  if (columns * widthMm + (columns - 1) * gapMm > 200) {
    throw AppError.rule('The labels do not fit across an A4 page.', {
      fields: { 'qrLabels.widthMm': `${columns} labels of ${widthMm} mm plus gaps exceed the 200 mm printable width` },
    });
  }
  if (heightMm > 287) throw AppError.rule('The label is taller than an A4 page.', { fields: { 'qrLabels.heightMm': 'Too tall for A4' } });
  await prisma.$transaction(
    (Object.keys(patch) as SettingsKey[]).map((key) =>
      prisma.setting.upsert({
        where: { key },
        create: { key, value: next[key] as Prisma.InputJsonValue, updatedById: userId },
        update: { value: next[key] as Prisma.InputJsonValue, updatedById: userId },
      }),
    ),
  );
  cache = null;
  return getSettings();
}

export function clearSettingsCache() {
  cache = null;
}
