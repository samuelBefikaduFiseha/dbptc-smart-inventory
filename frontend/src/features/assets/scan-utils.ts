/** What a label identifies: property, a stock item, or (bare token) either. */
export type ScanTarget = 'asset' | 'stock' | 'any';
export type ParsedScan = { kind: 'token'; token: string; target: ScanTarget } | { kind: 'code'; code: string; target: ScanTarget } | { kind: 'invalid' };

const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;
/** Institutional asset codes, e.g. DBPTC-ICT-2019-0001. */
const ASSET_CODE = /^[A-Z0-9]{2,10}-[A-Z0-9]{2,12}-\d{4}-\d{4,}$/i;
/** Consumable stock codes, e.g. STK-STA-0001. */
const STOCK_CODE = /^STK-[A-Z0-9]{2,12}-\d{4,}$/i;
const SCAN_PATH = /\/(assets|stock)\/scan\/([A-Za-z0-9_-]{16,64})\/?$/;

/**
 * Interprets text decoded from a QR code or typed by the user:
 *  - a label URL  …/assets/scan/<token> or …/stock/scan/<token>  (any host: the public URL may differ per network)
 *  - a printed asset code                DBPTC-ICT-2019-0001
 *  - a printed stock item code           STK-STA-0001
 *  - a bare token                        22 URL-safe characters
 */
export function parseScan(raw: string): ParsedScan {
  const text = raw.trim();
  if (!text) return { kind: 'invalid' };
  if (/^https?:\/\//i.test(text)) {
    try {
      const match = SCAN_PATH.exec(new URL(text).pathname);
      return match ? { kind: 'token', token: match[2]!, target: match[1] === 'stock' ? 'stock' : 'asset' } : { kind: 'invalid' };
    } catch {
      return { kind: 'invalid' };
    }
  }
  if (STOCK_CODE.test(text)) return { kind: 'code', code: text.toUpperCase(), target: 'stock' };
  if (ASSET_CODE.test(text)) return { kind: 'code', code: text.toUpperCase(), target: 'asset' };
  if (TOKEN.test(text) && text.length === 22) return { kind: 'token', token: text, target: 'any' };
  return { kind: 'invalid' };
}

/**
 * Suppresses repeated reads of the same code: cameras decode the same label many
 * times per second, which must not trigger repeated lookups.
 */
export function createDuplicateGuard(windowMs = 4000, now: () => number = Date.now) {
  let last: { text: string; at: number } | null = null;
  return {
    accept(text: string) {
      const t = now();
      if (last && last.text === text && t - last.at < windowMs) return false;
      last = { text, at: t };
      return true;
    },
    reset() {
      last = null;
    },
  };
}

/** Human-readable explanation for camera start-up failures. */
export function cameraErrorMessage(error: unknown): string {
  const name = (error as { name?: string } | null)?.name ?? '';
  const message = String((error as { message?: string } | null)?.message ?? error ?? '');
  if (name === 'InsecureContextError') {
    return 'Camera access needs a secure (HTTPS) connection. Open the system through its HTTPS address, or upload a photo of the QR code instead.';
  }
  if (name === 'NotAllowedError' || /permission|denied|not allowed/i.test(message)) {
    return 'Camera permission was denied. Allow camera access for this site in the browser settings, then try again — or upload a photo of the QR code.';
  }
  if (name === 'NotFoundError' || /not ?found|no camera|requested device/i.test(message)) {
    return 'No camera was found on this device. Upload a photo of the QR code or enter the asset code instead.';
  }
  if (name === 'NotReadableError' || /in use|could not start|not readable/i.test(message)) {
    return 'The camera is being used by another application. Close it and try again.';
  }
  return `The camera could not be started${message ? `: ${message}` : '.'}`;
}
