/**
 * Seed script.
 *  - Always: permission catalog, the four system roles and their default permissions.
 *  - Production: optionally a bootstrap administrator from ADMIN_INITIAL_PASSWORD (must change on first login).
 *  - Development/test with SEED_DEMO_DATA=true: clearly-labelled SAMPLE data and demo accounts.
 * Safe to re-run: reference data is upserted; demo data is skipped if it already exists.
 */
import { AssetCondition, AssetStatus, PrismaClient, type Prisma } from '@prisma/client';
import { PERMISSIONS, DEFAULT_ROLES, type RoleCode } from '../src/auth/permissions.js';
import { hashPassword } from '../src/auth/password.js';
import { generateQrToken } from '../src/lib/tokens.js';
import { nextAssetCode, nextDocumentNumber, pad } from '../src/lib/sequence.js';

const prisma = new PrismaClient();
const isProduction = process.env.NODE_ENV === 'production';
const seedDemo = !isProduction && ['true', '1'].includes(process.env.SEED_DEMO_DATA ?? 'false');
const YEAR = '2019'; // Ethiopian calendar academic year 2019 E.C.
const SAMPLE = '[SAMPLE DATA]';

export const DEMO_ACCOUNTS = [
  { username: 'admin', password: 'Admin@2019', fullName: 'Sample Admin — Mekdes Alemu', role: 'ADMIN', dept: 'ADM' },
  { username: 'storekeeper', password: 'Store@2019', fullName: 'Sample Storekeeper — Getachew Tadesse', role: 'STOREKEEPER', dept: 'ADM' },
  { username: 'depthead.ict', password: 'Head@2019', fullName: 'Sample Dept. Head — Abebe Kebede', role: 'DEPARTMENT_HEAD', dept: 'ICT' },
  { username: 'depthead.eet', password: 'Head@2019', fullName: 'Sample Dept. Head — Selamawit Bekele', role: 'DEPARTMENT_HEAD', dept: 'EET' },
  { username: 'auditor', password: 'Audit@2019', fullName: 'Sample Auditor — Yonas Haile', role: 'AUDITOR', dept: 'ADM' },
] as const;

async function seedAccessControl() {
  for (const [code, p] of Object.entries(PERMISSIONS)) {
    await prisma.permission.upsert({
      where: { code },
      create: { code, name: p.name, module: p.module },
      update: { name: p.name, module: p.module },
    });
  }
  const perms = await prisma.permission.findMany();
  const idByCode = new Map(perms.map((p) => [p.code, p.id]));

  for (const [code, def] of Object.entries(DEFAULT_ROLES) as [RoleCode, (typeof DEFAULT_ROLES)[RoleCode]][]) {
    const existing = await prisma.role.findUnique({ where: { code } });
    const role = await prisma.role.upsert({
      where: { code },
      create: { code, name: def.name, description: def.description, isSystem: true },
      update: { name: def.name, description: def.description, isSystem: true },
    });
    // Only grant defaults to newly created roles, so administrator customisations survive re-seeding.
    // The Administrator role always holds every permission.
    if (!existing || code === 'ADMIN') {
      await prisma.rolePermission.createMany({
        data: def.permissions.map((c) => ({ roleId: role.id, permissionId: idByCode.get(c)! })),
        skipDuplicates: true,
      });
    }
  }
  console.log(`✔ ${perms.length} permissions, ${Object.keys(DEFAULT_ROLES).length} roles`);
}

async function seedBootstrapAdmin() {
  const password = process.env.ADMIN_INITIAL_PASSWORD;
  if (!password) {
    console.log('ℹ ADMIN_INITIAL_PASSWORD not set — no bootstrap administrator created.');
    return;
  }
  if (password.length < 12) throw new Error('ADMIN_INITIAL_PASSWORD must be at least 12 characters.');
  const role = await prisma.role.findUniqueOrThrow({ where: { code: 'ADMIN' } });
  const exists = await prisma.user.findFirst({ where: { roleId: role.id } });
  if (exists) {
    console.log('ℹ An administrator already exists — bootstrap skipped.');
    return;
  }
  await prisma.user.create({
    data: {
      username: (process.env.ADMIN_INITIAL_USERNAME ?? 'admin').toLowerCase(),
      fullName: 'System Administrator',
      passwordHash: await hashPassword(password),
      roleId: role.id,
      mustChangePassword: true,
    },
  });
  console.log('✔ Bootstrap administrator created (password change required at first sign-in).');
}

// ───────────────────────────── Demo data ─────────────────────────────

const departments = [
  { code: 'ICT', name: 'Information and Communication Technology' },
  { code: 'EET', name: 'Electrical and Electronics Technology' },
  { code: 'AUT', name: 'Automotive Technology' },
  { code: 'MFG', name: 'Manufacturing Technology' },
  { code: 'CON', name: 'Construction Technology' },
  { code: 'GAR', name: 'Garment and Textile Technology' },
  { code: 'ADM', name: 'Administration and Finance' },
  { code: 'LIB', name: 'Library and Learning Resources' },
];

const staffSeed: [string, string, string][] = [
  ['ICT', 'Abebe Kebede', 'Department Head'],
  ['ICT', 'Hanna Girma', 'Lab Technician'],
  ['ICT', 'Dawit Mengistu', 'Instructor'],
  ['ICT', 'Liya Tesfaye', 'Instructor'],
  ['EET', 'Selamawit Bekele', 'Department Head'],
  ['EET', 'Biruk Alemayehu', 'Workshop Assistant'],
  ['EET', 'Tigist Wolde', 'Instructor'],
  ['AUT', 'Solomon Assefa', 'Department Head'],
  ['AUT', 'Kalkidan Negash', 'Instructor'],
  ['MFG', 'Fikadu Demissie', 'Department Head'],
  ['MFG', 'Meron Ayele', 'Instructor'],
  ['CON', 'Tewodros Gebre', 'Department Head'],
  ['GAR', 'Bethlehem Shiferaw', 'Department Head'],
  ['ADM', 'Mekdes Alemu', 'ICT Officer'],
  ['ADM', 'Getachew Tadesse', 'Storekeeper'],
  ['ADM', 'Yonas Haile', 'Internal Auditor'],
  ['ADM', 'Eden Mulugeta', 'Finance Officer'],
  ['LIB', 'Rahel Desta', 'Head Librarian'],
];

const categories = [
  { code: 'COMP', name: 'Computers and Laptops', kind: 'ASSET' },
  { code: 'PRNT', name: 'Printers and Scanners', kind: 'ASSET' },
  { code: 'PROJ', name: 'Projectors and Displays', kind: 'ASSET' },
  { code: 'NET', name: 'Networking Equipment', kind: 'ASSET' },
  { code: 'FURN', name: 'Office Furniture', kind: 'ASSET' },
  { code: 'LABM', name: 'Laboratory and Workshop Machines', kind: 'ASSET' },
  { code: 'VEH', name: 'Training Vehicles and Engines', kind: 'ASSET' },
  { code: 'STAT', name: 'Stationery', kind: 'STOCK' },
  { code: 'TONR', name: 'Printer Toner and Ink', kind: 'STOCK' },
  { code: 'CLEN', name: 'Cleaning Materials', kind: 'STOCK' },
  { code: 'LABS', name: 'Laboratory and Workshop Supplies', kind: 'STOCK' },
] as const;

const locations = [
  { code: 'ICT-LAB1', name: 'ICT Computer Lab 1', building: 'Block A', floor: '1', room: 'A-101', dept: 'ICT' },
  { code: 'ICT-LAB2', name: 'ICT Computer Lab 2', building: 'Block A', floor: '1', room: 'A-104', dept: 'ICT' },
  { code: 'ICT-SRV', name: 'ICT Server Room', building: 'Block A', floor: 'G', room: 'A-002', dept: 'ICT' },
  { code: 'EET-WS1', name: 'Electrical Workshop 1', building: 'Block B', floor: 'G', room: 'B-010', dept: 'EET' },
  { code: 'AUT-GAR', name: 'Automotive Garage', building: 'Workshop Hall', floor: 'G', room: 'W-01', dept: 'AUT' },
  { code: 'MFG-WS1', name: 'Machining Workshop', building: 'Workshop Hall', floor: 'G', room: 'W-03', dept: 'MFG' },
  { code: 'CON-WS1', name: 'Construction Workshop', building: 'Workshop Hall', floor: 'G', room: 'W-05', dept: 'CON' },
  { code: 'GAR-LAB', name: 'Garment Production Lab', building: 'Block C', floor: '1', room: 'C-102', dept: 'GAR' },
  { code: 'ADM-OFF', name: 'Administration Office', building: 'Main Building', floor: '1', room: 'M-105', dept: 'ADM' },
  { code: 'MAIN-STR', name: 'Main Store', building: 'Store Building', floor: 'G', room: 'S-001', dept: 'ADM' },
  { code: 'LIB-HALL', name: 'Library Reading Hall', building: 'Library', floor: 'G', room: 'L-001', dept: 'LIB' },
];

const suppliers = [
  { code: 'SUP-001', name: 'Sample Supplier — Addis Computer Trading PLC', contactPerson: 'Samuel Abera', phone: '+251 11 000 0001' },
  { code: 'SUP-002', name: 'Sample Supplier — Habesha Office Furniture', contactPerson: 'Mulu Tsegaye', phone: '+251 11 000 0002' },
  { code: 'SUP-003', name: 'Sample Supplier — Ethio Technical Equipment', contactPerson: 'Henok Lemma', phone: '+251 11 000 0003' },
  { code: 'SUP-004', name: 'Sample Supplier — Debre Berhan Stationery', contactPerson: 'Aster Kassa', phone: '+251 11 000 0004' },
];

type AssetSeed = {
  name: string; cat: string; dept: string; loc: string; brand?: string; model?: string;
  price: number; monthsAgo: number; count: number; condition?: AssetCondition; status?: AssetStatus; supplier: string;
};

const assetSeed: AssetSeed[] = [
  { name: 'Desktop Computer', cat: 'COMP', dept: 'ICT', loc: 'ICT-LAB1', brand: 'HP', model: 'ProDesk 400 G9', price: 58500, monthsAgo: 2, count: 8, supplier: 'SUP-001' },
  { name: 'Laptop Computer', cat: 'COMP', dept: 'ICT', loc: 'ICT-LAB2', brand: 'Lenovo', model: 'ThinkPad E14', price: 72000, monthsAgo: 4, count: 4, supplier: 'SUP-001' },
  { name: 'Network Switch 24-Port', cat: 'NET', dept: 'ICT', loc: 'ICT-SRV', brand: 'Cisco', model: 'CBS250-24T', price: 41000, monthsAgo: 14, count: 2, supplier: 'SUP-001' },
  { name: 'Multimedia Projector', cat: 'PROJ', dept: 'ICT', loc: 'ICT-LAB1', brand: 'Epson', model: 'EB-X51', price: 46000, monthsAgo: 21, count: 2, supplier: 'SUP-003' },
  { name: 'Laser Printer', cat: 'PRNT', dept: 'ADM', loc: 'ADM-OFF', brand: 'HP', model: 'LaserJet Pro M404', price: 28500, monthsAgo: 18, count: 2, supplier: 'SUP-001' },
  { name: 'Digital Multimeter Trainer', cat: 'LABM', dept: 'EET', loc: 'EET-WS1', brand: 'Fluke', model: '117', price: 18500, monthsAgo: 7, count: 4, supplier: 'SUP-003' },
  { name: 'Oscilloscope', cat: 'LABM', dept: 'EET', loc: 'EET-WS1', brand: 'Rigol', model: 'DS1102Z-E', price: 39000, monthsAgo: 9, count: 2, supplier: 'SUP-003' },
  { name: 'Engine Training Stand', cat: 'VEH', dept: 'AUT', loc: 'AUT-GAR', brand: 'Toyota', model: '1KD Diesel Cutaway', price: 310000, monthsAgo: 30, count: 1, supplier: 'SUP-003' },
  { name: 'Center Lathe Machine', cat: 'LABM', dept: 'MFG', loc: 'MFG-WS1', brand: 'Jinan', model: 'CQ6232', price: 450000, monthsAgo: 44, count: 1, supplier: 'SUP-003' },
  { name: 'Industrial Sewing Machine', cat: 'LABM', dept: 'GAR', loc: 'GAR-LAB', brand: 'Juki', model: 'DDL-8700', price: 26500, monthsAgo: 11, count: 4, supplier: 'SUP-003' },
  { name: 'Concrete Mixer', cat: 'LABM', dept: 'CON', loc: 'CON-WS1', brand: 'Altrad', model: 'MC 350', price: 95000, monthsAgo: 36, count: 1, supplier: 'SUP-003' },
  { name: 'Office Desk', cat: 'FURN', dept: 'ADM', loc: 'ADM-OFF', price: 9800, monthsAgo: 26, count: 4, supplier: 'SUP-002' },
  { name: 'Reading Table', cat: 'FURN', dept: 'LIB', loc: 'LIB-HALL', price: 12500, monthsAgo: 26, count: 3, supplier: 'SUP-002' },
];

const stockSeed = [
  { code: 'STK-STAT-0001', name: 'A4 Photocopy Paper (80 gsm)', cat: 'STAT', unit: 'Ream', qty: 240, min: 50, cost: 520 },
  { code: 'STK-STAT-0002', name: 'Ballpoint Pen (Blue)', cat: 'STAT', unit: 'Box of 50', qty: 18, min: 10, cost: 450 },
  { code: 'STK-STAT-0003', name: 'Whiteboard Marker Set', cat: 'STAT', unit: 'Pack', qty: 6, min: 15, cost: 380 },
  { code: 'STK-TONR-0001', name: 'HP 59A Toner Cartridge', cat: 'TONR', unit: 'Piece', qty: 3, min: 4, cost: 6800 },
  { code: 'STK-CLEN-0001', name: 'Liquid Detergent', cat: 'CLEN', unit: 'Litre', qty: 60, min: 20, cost: 145 },
  { code: 'STK-LABS-0001', name: 'Electrical Wire 2.5 mm²', cat: 'LABS', unit: 'Roll (100 m)', qty: 12, min: 5, cost: 3900 },
  { code: 'STK-LABS-0002', name: 'Welding Electrodes E6013', cat: 'LABS', unit: 'Pack (5 kg)', qty: 9, min: 6, cost: 1450 },
];

async function seedDemoData() {
  if (await prisma.department.findUnique({ where: { code: 'ICT' } })) {
    console.log('ℹ Demo data already present — skipped.');
    return;
  }

  const dept = new Map<string, number>();
  for (const d of departments) {
    const row = await prisma.department.create({ data: { ...d, description: `${SAMPLE} ${d.name} department` } });
    dept.set(d.code, row.id);
  }

  const staff = new Map<string, number>();
  let n = 1;
  for (const [d, fullName, position] of staffSeed) {
    const row = await prisma.staff.create({
      data: { staffNumber: `DBPTC-STF-${pad(n++, 3)}`, fullName, position, departmentId: dept.get(d)! },
    });
    staff.set(fullName, row.id);
  }

  const cat = new Map<string, number>();
  for (const c of categories) {
    const row = await prisma.category.create({ data: { ...c, description: SAMPLE } });
    cat.set(c.code, row.id);
  }

  const loc = new Map<string, number>();
  for (const { dept: d, ...l } of locations) {
    const row = await prisma.location.create({ data: { ...l, departmentId: dept.get(d) } });
    loc.set(l.code, row.id);
  }

  const sup = new Map<string, number>();
  for (const s of suppliers) {
    const row = await prisma.supplier.create({ data: { ...s, address: `${SAMPLE} Addis Ababa, Ethiopia` } });
    sup.set(s.code, row.id);
  }

  const roles = new Map((await prisma.role.findMany()).map((r) => [r.code, r.id]));
  const users = new Map<string, number>();
  for (const a of DEMO_ACCOUNTS) {
    const personName = a.fullName.split('— ')[1]!;
    const row = await prisma.user.create({
      data: {
        username: a.username,
        fullName: a.fullName,
        passwordHash: await hashPassword(a.password),
        roleId: roles.get(a.role)!,
        departmentId: dept.get(a.dept),
        staffId: staff.get(personName),
      },
    });
    users.set(a.username, row.id);
  }
  const storekeeperId = users.get('storekeeper')!;
  const adminId = users.get('admin')!;

  // Assets — codes come from the same concurrency-safe sequence the API uses.
  const created: { id: number; dept: string }[] = [];
  const monthsAgo = (m: number) => { const d = new Date(); d.setUTCDate(10); d.setUTCMonth(d.getUTCMonth() - m); return d; };
  for (const a of assetSeed) {
    for (let i = 0; i < a.count; i++) {
      await prisma.$transaction(async (tx) => {
        const assetCode = await nextAssetCode(tx, 'DBPTC', a.dept, YEAR);
        const asset = await tx.asset.create({
          data: {
            assetCode,
            qrToken: generateQrToken(),
            name: a.name,
            categoryId: cat.get(a.cat)!,
            description: `${SAMPLE} ${a.name} for training use.`,
            brand: a.brand,
            model: a.model,
            serialNumber: a.brand ? `SMP-${a.cat}-${assetCode.slice(-4)}-${a.dept}` : null,
            acquisitionDate: monthsAgo(a.monthsAgo),
            acquisitionPrice: a.price,
            supplierId: sup.get(a.supplier),
            departmentId: dept.get(a.dept)!,
            locationId: loc.get(a.loc),
            condition: a.condition ?? (a.monthsAgo <= 12 ? 'NEW' : 'GOOD'),
            status: 'AVAILABLE',
            notes: SAMPLE,
            registeredById: storekeeperId,
          },
        });
        created.push({ id: asset.id, dept: a.dept });
      });
    }
  }

  // A few realistic states, applied through proper records so history stays consistent.
  const ict = created.filter((c) => c.dept === 'ICT');
  const issue = async (assetId: number, staffName: string, d: string, daysAgo: number, expectedInDays: number | null) => {
    await prisma.$transaction(async (tx) => {
      const asset = await tx.asset.findUniqueOrThrow({ where: { id: assetId } });
      const assignmentNumber = await nextDocumentNumber(tx, 'ISS', YEAR);
      const issuedAt = new Date(Date.now() - daysAgo * 86_400_000);
      await tx.assetAssignment.create({
        data: {
          assignmentNumber, assetId, activeAssetId: assetId, departmentId: dept.get(d)!, staffId: staff.get(staffName),
          issuedById: storekeeperId, issuedAt, conditionAtIssue: asset.condition, purpose: `${SAMPLE} Teaching use`,
          expectedReturnAt: expectedInDays === null ? null : new Date(issuedAt.getTime() + expectedInDays * 86_400_000),
        },
      });
      await tx.asset.update({ where: { id: assetId }, data: { status: 'ISSUED', custodianId: staff.get(staffName) } });
    });
  };
  await issue(ict[8]!.id, 'Dawit Mengistu', 'ICT', 40, 120);
  await issue(ict[9]!.id, 'Liya Tesfaye', 'ICT', 60, 30); // overdue
  await issue(ict[10]!.id, 'Hanna Girma', 'ICT', 10, null);

  await prisma.$transaction(async (tx) => {
    const a = ict[2]!.id;
    await tx.asset.update({ where: { id: a }, data: { condition: 'DAMAGED', status: 'UNDER_MAINTENANCE' } });
    await tx.maintenanceRecord.create({
      data: {
        maintenanceNumber: await nextDocumentNumber(tx, 'MNT', YEAR), assetId: a, problem: `${SAMPLE} Power supply unit failure; does not boot.`,
        reportedById: storekeeperId, technician: 'Hanna Girma (ICT Lab Technician)', status: 'IN_PROGRESS', previousStatus: 'AVAILABLE', startedAt: new Date(),
      },
    });
  });
  const eet = created.filter((c) => c.dept === 'EET');
  await prisma.asset.update({ where: { id: eet[0]!.id }, data: { condition: 'DAMAGED' } });

  // Stock items with an opening-balance ledger entry each.
  for (const s of stockSeed) {
    await prisma.$transaction(async (tx) => {
      const item = await tx.stockItem.create({
        data: {
          itemCode: s.code, qrToken: generateQrToken(), name: s.name, categoryId: cat.get(s.cat)!, unit: s.unit,
          quantity: s.qty, minimumQuantity: s.min, unitCost: s.cost, supplierId: sup.get('SUP-004'),
          locationId: loc.get('MAIN-STR'), description: SAMPLE,
        },
      });
      await tx.stockTransaction.create({
        data: {
          transactionNumber: await nextDocumentNumber(tx, 'STK', YEAR), stockItemId: item.id, type: 'STOCK_IN',
          quantity: s.qty, balanceBefore: 0, balanceAfter: s.qty, unitCost: s.cost, reference: 'Opening balance (sample)',
          remarks: SAMPLE, performedById: storekeeperId, transactionDate: new Date(Date.now() - 45 * 86_400_000),
        },
      });
    });
  }

  // One pending request from ICT.
  await prisma.$transaction(async (tx) => {
    const paper = await tx.stockItem.findUniqueOrThrow({ where: { itemCode: 'STK-STAT-0001' } });
    const req = await tx.propertyRequest.create({
      data: {
        requestNumber: await nextDocumentNumber(tx, 'REQ', YEAR), departmentId: dept.get('ICT')!, requestedById: users.get('depthead.ict')!,
        purpose: `${SAMPLE} Paper for semester examinations and two additional laptops for the new Level IV class.`,
        status: 'PENDING', submittedAt: new Date(),
        items: {
          create: [
            { itemType: 'STOCK', stockItemId: paper.id, description: paper.name, quantityRequested: 20 },
            { itemType: 'ASSET', categoryId: cat.get('COMP'), description: 'Laptop Computer', quantityRequested: 2 },
          ],
        },
      },
    });
    await tx.requestStatusHistory.createMany({
      data: [
        { requestId: req.id, fromStatus: null, toStatus: 'DRAFT', changedById: users.get('depthead.ict')! },
        { requestId: req.id, fromStatus: 'DRAFT', toStatus: 'PENDING', changedById: users.get('depthead.ict')! },
      ],
    });
  });

  await prisma.setting.upsert({
    where: { key: 'demo' },
    create: { key: 'demo', value: { sampleData: true, seededAt: new Date().toISOString() } as Prisma.InputJsonValue, updatedById: adminId },
    update: {},
  });

  console.log(`✔ Sample data: ${departments.length} departments, ${staffSeed.length} staff, ${created.length} assets, ${stockSeed.length} stock items`);
  console.log('\nDevelopment-only demo accounts:');
  for (const a of DEMO_ACCOUNTS) console.log(`  ${a.role.padEnd(16)} ${a.username.padEnd(14)} ${a.password}`);
}

async function main() {
  await seedAccessControl();
  if (isProduction) await seedBootstrapAdmin();
  else if (seedDemo) await seedDemoData();
  else console.log('ℹ SEED_DEMO_DATA is not enabled — demo data skipped.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
