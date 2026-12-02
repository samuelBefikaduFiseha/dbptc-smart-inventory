/**
 * Prints the role-permission matrix as Markdown from the code's permission catalog.
 *   npx tsx scripts/permission-matrix.ts > ../docs/ROLES_AND_PERMISSIONS.matrix.md
 */
import { DEFAULT_ROLES, PERMISSIONS, ROLE_CODES } from '../src/auth/permissions.js';

const header = ['Module', 'Permission', 'Code', ...ROLE_CODES.map((r) => DEFAULT_ROLES[r].name)];
const lines = [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`];
for (const [code, p] of Object.entries(PERMISSIONS)) {
  const cells = ROLE_CODES.map((r) => ((DEFAULT_ROLES[r].permissions as readonly string[]).includes(code) ? '✔' : '—'));
  lines.push(`| ${p.module} | ${p.name} | \`${code}\` | ${cells.join(' | ')} |`);
}
console.log(lines.join('\n'));
