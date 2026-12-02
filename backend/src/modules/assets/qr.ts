import QRCode from 'qrcode';
import PDFDocument from 'pdfkit';
import { AppError } from '../../lib/errors.js';
import type { Settings } from '../settings/settings.service.js';

/**
 * The QR code holds only a link containing the permanent random token. Details are
 * always fetched live from the server after sign-in, so a label never goes stale when
 * the asset moves, changes custodian or changes condition.
 */
export function scanUrl(settings: Settings, token: string, kind: 'assets' | 'stock' = 'assets') {
  return `${settings.application.publicUrl.replace(/\/+$/, '')}/${kind}/scan/${token}`;
}

const QR_OPTIONS = { errorCorrectionLevel: 'M', margin: 2 } as const;

export function qrPng(text: string, width = 512) {
  return QRCode.toBuffer(text, { ...QR_OPTIONS, type: 'png', width, color: { dark: '#0F172A', light: '#FFFFFF' } });
}

export function qrSvg(text: string) {
  return QRCode.toString(text, { ...QR_OPTIONS, type: 'svg', color: { dark: '#0F172A', light: '#FFFFFF' } });
}

// ─────────────────────────── A4 label sheets ───────────────────────────

const MM = 72 / 25.4;
const A4 = { width: 210, height: 297 };
const MIN_MARGIN = 5;

export interface LabelItem {
  /** Printed identifier (asset code or stock item code). */
  code: string;
  name: string;
  qrToken: string;
}

/** Grid geometry for the configured label size; throws a readable error when it cannot fit on A4. */
export function labelGrid(settings: Settings) {
  const { widthMm: w, heightMm: h, columns, gapMm: gap } = settings.qrLabels;
  const gridWidth = columns * w + (columns - 1) * gap;
  if (gridWidth > A4.width - 2 * MIN_MARGIN) {
    throw AppError.rule(
      `${columns} labels of ${w} mm with ${gap} mm gaps (${gridWidth.toFixed(1)} mm) do not fit across an A4 page. Adjust the label size in System settings.`,
    );
  }
  const rows = Math.floor((A4.height - 2 * MIN_MARGIN + gap) / (h + gap));
  if (rows < 1) throw AppError.rule('The configured label height does not fit on an A4 page.');
  const gridHeight = rows * h + (rows - 1) * gap;
  return {
    w, h, gap, columns, rows,
    perPage: rows * columns,
    left: (A4.width - gridWidth) / 2,
    top: (A4.height - gridHeight) / 2,
  };
}

/** Renders printable labels (college name, asset name, asset code, QR image) on A4 sheets. */
export async function labelsPdf(settings: Settings, assets: LabelItem[], kind: 'assets' | 'stock' = 'assets'): Promise<Buffer> {
  const grid = labelGrid(settings);
  const qrImages = await Promise.all(assets.map((a) => qrPng(scanUrl(settings, a.qrToken, kind), 360)));

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    autoFirstPage: false,
    info: { Title: `${settings.college.shortName} property labels`, Author: settings.college.name, Creator: 'DBPTC Smart Inventory' },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const pad = Math.min(3, grid.h * 0.08);
  const qrSize = Math.min(grid.h - 2 * pad, grid.w * 0.45);
  const textX = pad * 2 + qrSize;
  const textW = grid.w - textX - pad;

  assets.forEach((asset, i) => {
    const slot = i % grid.perPage;
    if (slot === 0) doc.addPage();
    const col = slot % grid.columns;
    const row = Math.floor(slot / grid.columns);
    const x = grid.left + col * (grid.w + grid.gap);
    const y = grid.top + row * (grid.h + grid.gap);

    // Light cut guide.
    doc.save().lineWidth(0.4).strokeColor('#CBD5E1').roundedRect(x * MM, y * MM, grid.w * MM, grid.h * MM, 1.5 * MM).stroke().restore();
    doc.image(qrImages[i]!, (x + pad) * MM, (y + (grid.h - qrSize) / 2) * MM, { width: qrSize * MM, height: qrSize * MM });

    const tx = (x + textX) * MM;
    const tw = textW * MM;
    let ty = (y + pad + 0.5) * MM;
    const bottom = (y + grid.h - pad) * MM;

    doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#193354');
    const collegeH = Math.min(doc.heightOfString(settings.college.name, { width: tw }), 2 * doc.currentLineHeight(true));
    doc.text(settings.college.name, tx, ty, { width: tw, height: collegeH, ellipsis: true });
    ty += collegeH + 1.2 * MM;

    // Asset code: monospace, shrunk to fit the line.
    let codeSize = 8;
    doc.font('Courier-Bold');
    while (codeSize > 5 && doc.fontSize(codeSize).widthOfString(asset.code) > tw) codeSize -= 0.25;
    const codeH = doc.currentLineHeight(true);
    const codeY = bottom - codeH;

    doc.font('Helvetica').fontSize(8).fillColor('#0F172A');
    const nameH = Math.max(0, Math.min(codeY - ty - 0.8 * MM, 3 * doc.currentLineHeight(true)));
    if (nameH >= doc.currentLineHeight(true)) doc.text(asset.name, tx, ty, { width: tw, height: nameH, ellipsis: true });

    doc.font('Courier-Bold').fontSize(codeSize).fillColor('#0F172A').text(asset.code, tx, codeY, { width: tw, lineBreak: false });
  });

  if (assets.length === 0) doc.addPage();
  doc.end();
  return done;
}
