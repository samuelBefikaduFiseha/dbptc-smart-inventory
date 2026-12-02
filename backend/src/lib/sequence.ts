import { Prisma } from '@prisma/client';
import type { Tx } from './prisma.js';

/**
 * Atomically increments a named counter and returns the new value.
 * INSERT ... ON DUPLICATE KEY UPDATE takes a row lock, so concurrent callers always
 * receive distinct values; LAST_INSERT_ID(expr) makes the new value readable on the
 * same connection. Must run inside the caller's transaction so a rollback also
 * rolls back the counter.
 */
export async function nextSequence(tx: Tx, key: string): Promise<number> {
  await tx.$executeRaw`
    INSERT INTO code_sequences (\`key\`, value, updatedAt)
    VALUES (${key}, LAST_INSERT_ID(1), NOW(3))
    ON DUPLICATE KEY UPDATE value = LAST_INSERT_ID(value + 1), updatedAt = NOW(3)`;
  const rows = await tx.$queryRaw<{ id: bigint | number }[]>(Prisma.sql`SELECT LAST_INSERT_ID() AS id`);
  const value = rows[0]?.id;
  if (value === undefined) throw new Error(`Sequence ${key} could not be incremented`);
  return Number(value);
}

export const pad = (n: number, width = 4) => String(n).padStart(width, '0');

/** e.g. DBPTC-ICT-2019-0001 — permanent; never changes when the asset moves departments. */
export async function nextAssetCode(tx: Tx, prefix: string, deptCode: string, year: string) {
  const scope = `${prefix}-${deptCode}-${year}`.toUpperCase();
  return `${scope}-${pad(await nextSequence(tx, `asset:${scope}`))}`;
}

/** Generic document numbers, e.g. REQ-2019-00012, ISS-2019-00003. */
export async function nextDocumentNumber(tx: Tx, kind: string, year: string) {
  return `${kind}-${year}-${pad(await nextSequence(tx, `doc:${kind}:${year}`), 5)}`;
}
