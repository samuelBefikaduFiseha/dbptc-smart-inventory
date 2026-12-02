import { randomBytes } from 'node:crypto';

/** 128-bit cryptographically secure, URL-safe identifier used in QR codes (22 chars). */
export function generateQrToken(): string {
  return randomBytes(16).toString('base64url');
}

export function generateCsrfToken(): string {
  return randomBytes(32).toString('base64url');
}
