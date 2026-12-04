import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  CUSTOMER_HISTORY_SQL,
  acquireCustomerAgentLock,
  buildFetchWindows,
  calculateCutoff,
  customerAgentLockPath,
  customerPublicErrorMessage,
  customerSnapshotHash,
  describeDryRun,
  loadCustomerConfig,
  makeDedupeKey,
  normalizePhone,
  normalizePurchaseDate,
  parseCliArgs,
  prepareCustomerRows,
  pushCustomerSnapshot,
  resolveSyncSince,
  sqlForSsms,
} from './customer-agent.mjs';
import {
  calculateCutoff as csvCalculateCutoff,
  makeDedupeKey as csvMakeDedupeKey,
  normalizePhone as csvNormalizePhone,
} from './upload-customer-history.mjs';
import { assertReadOnlySql } from './mssql-readonly.mjs';

const raw = (overrides = {}) => ({
  purchase_date: '2026-12-03T18:09:21',
  branch_id: 0,
  phone: '81-234-5678  ',
  first_name: ' สมชาย  ',
  last_name: ' ใจดี ',
  sku: ' 100001 ',
  product_name: ' ยาทดสอบ  500 mg\r\nหมายเหตุ ',
  ...overrides,
});

test('CUSTOMER_HISTORY_SQL ผ่านด่าน SELECT-only และครอบคลุมเงื่อนไขจาก R06.158.REP', () => {
  assert.equal(assertReadOnlySql(CUSTOMER_HISTORY_SQL), CUSTOMER_HISTORY_SQL);
  assert.match(CUSTOMER_HISTORY_SQL, /VOUCHER\.VOUCHERINOUT = 'O'/);
  assert.match(CUSTOMER_HISTORY_SQL, /TRANS\.FTaxInvoiceReplacement = 0/);
  assert.match(CUSTOMER_HISTORY_SQL, /TRANS\.FVoidTaxInvoice = 0/);
  assert.match(CUSTOMER_HISTORY_SQL, /ITEMS\.FShowOnReport = 1/);
  assert.match(CUSTOMER_HISTORY_SQL, /TRANDETAILITEM\.FPROCESS = 1/);
  assert.match(CUSTOMER_HISTORY_SQL, /TRANS\.FCANCEL = 0/);
  assert.match(CUSTOMER_HISTORY_SQL, /VOUCHER\.FSALE <> 0/);
  assert.match(CUSTOMER_HISTORY_SQL, /TRANS\.FAPPROVE = 1/);
  assert.match(CUSTOMER_HISTORY_SQL, /LEFT OUTER JOIN PERSON ON PERSON\.SYSPERSONID = TRANS\.SYSPERSONID/);
  assert.doesNotMatch(CUSTOMER_HISTORY_SQL, /ITEMPRICELEVEL|NOLOCK|TRANEXTRAINFO|PRENAME|EMPLOYEE/i);
});

test('normalizePhone, makeDedupeKey และ calculateCutoff ตรงกับ upload-customer-history.mjs ทุกกรณี', () => {
  for (const phone of ['81-234-5678', '038-123-456', '0812345678', 'เงินสด', '']) {
    assert.equal(normalizePhone(phone), csvNormalizePhone(phone));
  }
  const cases = [
    { phone: '812345678', first_name: 'สมชาย', last_name: 'ใจดี', sku: 'ABC', product_name: 'ยาเอ' },
    { phone: '', first_name: ' เงินสด ', last_name: '', sku: '100001', product_name: 'สินค้า 1' },
    { phone: '', first_name: 'สมหญิง', last_name: 'สุขใจ', sku: '', product_name: ' ยา  บี ' },
  ];
  for (const sample of cases) {
    assert.equal(makeDedupeKey(sample), csvMakeDedupeKey(sample));
  }
  assert.equal(calculateCutoff('2026-12-03T18:30:00', 7), csvCalculateCutoff('2026-12-03T18:30:00', 7));
  assert.equal(calculateCutoff(null), null);
});

test('normalizePurchaseDate ตรวจปฏิทินจริงและรองรับทั้ง ISO string, SQL space และ Date', () => {
  assert.equal(normalizePurchaseDate('2026-12-03T18:09:21'), '2026-12-03T18:09:21');
  assert.equal(normalizePurchaseDate('2024-02-29 08:05:00.123'), '2024-02-29T08:05:00');
  assert.equal(normalizePurchaseDate(new Date('2026-12-03T09:10:11Z')), '2026-12-03T09:10:11');
  assert.equal(normalizePurchaseDate('2026-02-29T10:00:00'), null);
  assert.equal(normalizePurchaseDate('2026-13-01T10:00:00'), null);
  assert.equal(normalizePurchaseDate('2026-12-03T24:00:00'), null);
  assert.equal(normalizePurchaseDate('not-a-date'), null);
});

test('prepareCustomerRows ยุบแถวซ้ำเอาวันที่ล่าสุดและข้ามแถวที่ขาดลูกค้า/สินค้า/วันที่', () => {
  const rows = [
    raw({ purchase_date: '2026-12-01T09:00:00', product_name: 'ชื่อเก่า' }),
    raw({ purchase_date: '2026-12-03T10:00:00', phone: '0812345678', product_name: 'ชื่อใหม่\r\nบรรทัดสอง', branch_id: 4 }),
    raw({ purchase_date: '2026-12-02T11:00:00', branch_id: 5 }),
    raw({ purchase_date: '2026-02-30T10:00:00', sku: 'BAD-DATE' }),
    raw({ phone: '', first_name: '', last_name: '', sku: 'NO-CUST' }),
    raw({ sku: '', product_name: '' }),
  ];
  const prepared = prepareCustomerRows(rows);
  assert.equal(prepared.items.length, 1);
  assert.equal(prepared.items[0].purchase_date, '2026-12-03T10:00:00');
  assert.equal(prepared.items[0].phone, '0812345678');
  assert.equal(prepared.items[0].first_name, 'สมชาย');
  assert.equal(prepared.items[0].last_name, 'ใจดี');
  assert.equal(prepared.items[0].sku, '100001');
  assert.equal(prepared.items[0].product_name, 'ชื่อใหม่');
  assert.equal(prepared.latestPurchaseDate, '2026-12-03T10:00:00');
  assert.deepEqual(prepared.stats, {
    rawRows: 6,
    validRows: 3,
    duplicateRows: 2,
    skippedRows: 3,
    skipReasons: { invalidDate: 1, missingCustomer: 1, missingProduct: 1 },
  });
  assert.deepEqual(prepared.branchCounts, { 0: 4, 4: 1, 5: 1 });
});

test('resolveSyncSince และ buildFetchWindows แบ่งหน้าต่าง query เมื่อช่วงห่างเกิน 14 วัน', () => {
  const now = new Date('2026-12-04T05:00:00Z'); // 12:00 Asia/Bangkok
  assert.equal(resolveSyncSince({ latestPurchaseDate: '2026-12-03T20:00:00', now }), '2026-11-26T00:00:00');
  assert.equal(resolveSyncSince({ latestPurchaseDate: null, initialDays: 30, now }), '2026-11-04T00:00:00');
  assert.equal(resolveSyncSince({ days: 5, now }), '2026-11-29T00:00:00');
  assert.equal(resolveSyncSince({ since: '2026-10-01', now }), '2026-10-01T00:00:00');
  assert.equal(resolveSyncSince({ fullScan: true, now }), '1753-01-01T00:00:00');
  assert.throws(() => resolveSyncSince({ since: '2026-02-30' }), /--since/);

  assert.deepEqual(
    buildFetchWindows('2026-11-26T00:00:00', { now }),
    [{ since: '2026-11-26T00:00:00', until: '9999-12-31T23:59:59' }],
  );
  const split = buildFetchWindows('2026-11-10T00:00:00', { now });
  assert.deepEqual(split, [
    { since: '2026-11-10T00:00:00', until: '2026-11-17T00:00:00' },
    { since: '2026-11-17T00:00:00', until: '2026-11-24T00:00:00' },
    { since: '2026-11-24T00:00:00', until: '2026-12-01T00:00:00' },
    { since: '2026-12-01T00:00:00', until: '9999-12-31T23:59:59' },
  ]);
});

test('customerSnapshotHash ไม่ขึ้นกับลำดับและเปลี่ยนเมื่อ since หรือข้อมูลเปลี่ยน', () => {
  const { items } = prepareCustomerRows([
    raw({ sku: '100001' }),
    raw({ sku: '100002', phone: '0899999999' }),
  ]);
  const hash = customerSnapshotHash('2026-11-26T00:00:00', items);
  assert.equal(customerSnapshotHash('2026-11-26T00:00:00', [...items].reverse()), hash);
  assert.notEqual(customerSnapshotHash('2026-11-27T00:00:00', items), hash);
  const edited = structuredClone(items);
  edited[0].product_name = 'เปลี่ยนชื่อ';
  assert.notEqual(customerSnapshotHash('2026-11-26T00:00:00', edited), hash);
});

function fakeClient(results) {
  const calls = [];
  return { calls, rpc: async (...args) => { calls.push(args); return results.shift(); } };
}

test('pushCustomerSnapshot: hash เดิมไม่ส่ง batch · hash ใหม่แบ่งส่งเป็น batch และแจ้งผล', async () => {
  const { items } = prepareCustomerRows([
    raw({ sku: '100001', purchase_date: '2026-12-01T09:00:00' }),
    raw({ sku: '100002', purchase_date: '2026-12-02T09:00:00' }),
    raw({ sku: '100003', purchase_date: '2026-12-03T09:00:00' }),
  ]);
  const since = '2026-11-26T00:00:00';

  const unchanged = fakeClient([{ data: true, error: null }]);
  assert.deepEqual(await pushCustomerSnapshot(unchanged, items, since), {
    changed: false, written: 0, hash: customerSnapshotHash(since, items),
  });
  assert.deepEqual(unchanged.calls.map(c => c[0]), ['mark_customer_history_unchanged']);

  const batched = fakeClient([
    { data: false, error: null },
    { data: 2, error: null },
    { data: 0, error: null },
    { data: null, error: null },
  ]);
  const res = await pushCustomerSnapshot(batched, items, since, { batchSize: 2 });
  assert.equal(res.changed, true);
  assert.equal(res.written, 2);
  assert.equal(res.latestPurchaseDate, '2026-12-03T09:00:00');
  assert.deepEqual(batched.calls.map(c => c[0]), [
    'mark_customer_history_unchanged',
    'sync_customer_history_batch',
    'sync_customer_history_batch',
    'complete_customer_history_sync',
  ]);
  assert.equal(batched.calls[1][1].p_rows.length, 2);
  assert.equal(batched.calls[2][1].p_rows.length, 1);
  assert.equal(batched.calls[3][1].p_changed, true);

  // ช่วงเวลาว่าง (0 แถว) เมื่อ hash ยังไม่เคยบันทึก → อัปเดตสถานะตรวจโดยไม่เปลี่ยน last_success_at
  const empty = fakeClient([{ data: false, error: null }, { data: null, error: null }]);
  const emptyRes = await pushCustomerSnapshot(empty, [], since, { latestPurchaseDate: '2026-11-20T00:00:00' });
  assert.equal(emptyRes.changed, false);
  assert.deepEqual(empty.calls.map(c => c[0]), ['mark_customer_history_unchanged', 'complete_customer_history_sync']);
  assert.equal(empty.calls[1][1].p_changed, false);
  assert.equal(empty.calls[1][1].p_latest_purchase_date, '2026-11-20T00:00:00');
});

test('pushCustomerSnapshot: --once ข้ามการตรวจ hash และ error สาธารณะไม่หลุดชื่อเครื่องภายใน', async () => {
  const { items } = prepareCustomerRows([raw()]);
  const forced = fakeClient([{ data: 1, error: null }, { data: null, error: null }]);
  await pushCustomerSnapshot(forced, items, '2026-11-26T00:00:00', { force: true });
  assert.deepEqual(forced.calls.map(c => c[0]), ['sync_customer_history_batch', 'complete_customer_history_sync']);

  const failed = fakeClient([{ data: false }, { error: { code: '57014', message: 'statement timeout at internal-host' } }]);
  await assert.rejects(pushCustomerSnapshot(failed, items, '2026-11-26T00:00:00'), err => {
    assert.match(customerPublicErrorMessage(err), /เกินเวลาที่กำหนด/);
    assert.doesNotMatch(customerPublicErrorMessage(err), /internal-host/);
    return true;
  });
  assert.match(customerPublicErrorMessage({ name: 'RequestError', number: 229 }), /PERSON/);
  assert.match(customerPublicErrorMessage({ name: 'ConnectionError', code: 'ELOGIN' }), /ล็อกอิน/);
});

test('loadCustomerConfig และ parseCliArgs ตรวจสอบค่า config/CLI ครบถ้วน', () => {
  const env = values => name => values[name] ?? null;
  const base = { MSSQL_SERVER: 'S', MSSQL_DATABASE: 'DB', MSSQL_USER: 'U', MSSQL_PASSWORD: 'P' };
  assert.throws(() => loadCustomerConfig(env(base)), /SUPABASE_SERVICE_KEY/);
  const cfg = loadCustomerConfig(env({ ...base, CUSTOMER_OVERLAP_DAYS: '14', CUSTOMER_DEFAULT_DAYS: '60' }), { requireSupabase: false });
  assert.equal(cfg.overlapDays, 14);
  assert.equal(cfg.initialDays, 60);
  assert.equal(loadCustomerConfig(env({ ...base, CUSTOMER_OVERLAP_DAYS: '0' }), { requireSupabase: false }).overlapDays, 7);

  assert.deepEqual(parseCliArgs(['--dry-run', '--days', '14']), {
    printSql: false, dryRun: true, once: false, help: false, fullScan: false, days: 14, since: null,
  });
  assert.throws(() => parseCliArgs(['--days', '0']), /--days/);
  assert.throws(() => parseCliArgs(['--unknown']), /Usage:/);
});

test('CLI --help และ --print-sql ทำงานได้โดยไม่ต้องมี .env และส่งคำสั่งให้ SSMS ได้ทันที', () => {
  const helpOut = execFileSync(process.execPath, ['customer-agent.mjs', '--help'], { encoding: 'utf8' });
  assert.match(helpOut, /--print-sql/);
  const sqlOut = execFileSync(process.execPath, ['customer-agent.mjs', '--print-sql', '--days', '10'], { encoding: 'utf8' });
  assert.match(sqlOut, /^SET STATISTICS TIME ON;\nDECLARE @since varchar\(19\) = '\d{4}-\d{2}-\d{2}T00:00:00';\nDECLARE @until varchar\(19\) = '\d{4}-\d{2}-\d{2}T00:00:00';\nSELECT /);
  assert.equal(sqlForSsms(7, new Date('2026-12-04T05:00:00Z')).includes("DECLARE @since varchar(19) = '2026-11-27T00:00:00'"), true);
});

test('describeDryRun สรุปรายละเอียดครบและเตือนเมื่อช้าเกิน 1 วินาที', () => {
  const prepared = prepareCustomerRows([raw(), raw({ sku: 'BAD', purchase_date: 'bad' })]);
  const text = describeDryRun({
    since: '2026-11-26T00:00:00',
    windows: [{ since: '2026-11-26T00:00:00', until: '9999-12-31T23:59:59' }],
    prepared,
    seconds: 1.45,
    hash: 'abc123',
  });
  assert.match(text, /รายการสุทธิ \(ลูกค้า\+SKU\) 1 แถว/);
  assert.match(text, /query ช้ากว่า 1 วิ/);
});

test('instance lock กันเปิดซ้ำและปล่อยอัตโนมัติเมื่อ process จบ', { timeout: 10_000 }, async () => {
  assert.equal(customerAgentLockPath('cust-test', 'win32'), String.raw`\\.\pipe\cust-test`);
  assert.equal(customerAgentLockPath('cust-test', 'linux'), '\0cust-test');

  const path = customerAgentLockPath(`cust-crash-${randomUUID()}`);
  const moduleUrl = new URL('./customer-agent.mjs', import.meta.url).href;
  const script = `
    import { acquireCustomerAgentLock } from ${JSON.stringify(moduleUrl)};
    setInterval(() => {}, 1000);
    if (!await acquireCustomerAgentLock(${JSON.stringify(path)})) throw new Error('busy');
    process.send('locked');
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  try {
    const [message] = await Promise.race([
      once(child, 'message'),
      once(child, 'exit').then(() => { throw new Error(`lock child exited: ${stderr}`); }),
    ]);
    assert.equal(message, 'locked');
    assert.equal(await acquireCustomerAgentLock(path), null);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'close');
      child.kill('SIGKILL');
      await closed;
    }
  }
  const replacement = await acquireCustomerAgentLock(path);
  assert(replacement);
  await replacement.release();
});

const { DatabaseSync } = await import('node:sqlite').catch(() => ({}));
test('รัน SQL จริงบน SQLite: ตรงกับเงื่อนไข R06.158.REP ครบทั้ง 8 ข้อ + ช่วงวันที่ + ทุกสาขา + เงินสด', { skip: !DatabaseSync }, () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.function('varchar', value => value);
    db.function('CONVERT', { varargs: true }, (_type, value) => (value == null ? null : String(value)));
    db.exec(`
      CREATE TABLE TRANS (SYSTRANNO int, SYSBRANCHID int, TRANDATE text, SYSVOUCHERID int, SYSPERSONID int,
        FTaxInvoiceReplacement int DEFAULT 0, FVoidTaxInvoice int DEFAULT 0, FCANCEL int DEFAULT 0, FAPPROVE int DEFAULT 1);
      CREATE TABLE TRANDETAILITEM (SYSTRANNO int, SYSITEMID int, FPROCESS int DEFAULT 1);
      CREATE TABLE VOUCHER (SYSVOUCHERID int, VOUCHERINOUT text, FSALE int);
      CREATE TABLE PERSON (SYSPERSONID int, PERSONID text, FNAME text, LNAME text);
      CREATE TABLE ITEMS (SYSITEMID int, ITEMID text, ITEMNAME text, FShowOnReport int DEFAULT 1);

      INSERT INTO VOUCHER VALUES (1, 'O', 1), (2, 'I', 1), (3, 'O', 0);
      INSERT INTO PERSON VALUES (1, '812345678 ', ' สมชาย ', ' ใจดี '), (2, 'เงินสด', 'เงินสด', '');
      INSERT INTO ITEMS VALUES (10, '100001 ', ' พารา 500\r\nโน้ต ', 1), (11, '100002', 'สินค้างดรายงาน', 0);
    `);

    let tranNo = 0;
    const addSale = (itemId, {
      branch = 0, date = '2026-12-03T15:00:00', voucher = 1, person = 1,
      replacement = 0, voided = 0, cancel = 0, approve = 1, process = 1,
    } = {}) => {
      db.prepare('INSERT INTO TRANS VALUES (?,?,?,?,?,?,?,?,?)').run(++tranNo, branch, date, voucher, person, replacement, voided, cancel, approve);
      db.prepare('INSERT INTO TRANDETAILITEM VALUES (?,?,?)').run(tranNo, itemId, process);
    };

    // บิลที่ต้องผ่าน (รวมสาขา 0, 4 และลูกค้าเงินสด)
    addSale(10, { branch: 0, date: '2026-12-01T09:00:00', person: 1 });
    addSale(10, { branch: 4, date: '2026-12-03T18:00:00', person: 1 });
    addSale(10, { branch: 5, date: '2026-12-03T19:00:00', person: 2 });
    // บิลที่ต้องถูกคัดออกตามเงื่อนไข R06.158
    addSale(10, { date: '2026-11-25T23:59:59' }); // ก่อน @since
    addSale(10, { date: '2026-12-05T00:00:00' }); // เท่ากับ @until (อยู่นอกช่วง)
    addSale(10, { voucher: 2 }); // VOUCHERINOUT = 'I'
    addSale(10, { voucher: 3 }); // FSALE = 0
    addSale(11); // FShowOnReport = 0
    addSale(10, { replacement: 1 });
    addSale(10, { voided: 1 });
    addSale(10, { cancel: 1 });
    addSale(10, { approve: 0 });
    addSale(10, { process: 0 });
    addSale(10, { person: 999 }); // ไม่มีข้อมูลใน PERSON → LEFT OUTER JOIN ได้ NULL แล้ว JS ข้าม

    const forSqlite = CUSTOMER_HISTORY_SQL
      .replaceAll('CONVERT(datetime, @since, 126)', '@since')
      .replaceAll('CONVERT(datetime, @until, 126)', '@until');
    assert.notEqual(forSqlite, CUSTOMER_HISTORY_SQL);

    const rows = db.prepare(forSqlite).all({ since: '2026-11-26T00:00:00', until: '2026-12-05T00:00:00' });
    assert.equal(rows.length, 4);
    const prepared = prepareCustomerRows(rows);
    assert.equal(prepared.items.length, 2);
    assert.equal(prepared.stats.duplicateRows, 1);
    assert.equal(prepared.stats.skipReasons.missingCustomer, 1);
    const somchai = prepared.items.find(r => r.phone === '0812345678');
    assert.equal(somchai.purchase_date, '2026-12-03T18:00:00');
    assert.equal(somchai.product_name, 'พารา 500');
    const cash = prepared.items.find(r => r.first_name === 'เงินสด');
    assert.equal(cash.phone, '');
    assert.equal(cash.dedupe_key, csvMakeDedupeKey(cash));
  } finally {
    db.close();
  }
});

test('ตารางที่ Customer SQL อ่าน ต้องอยู่ครบใน docs/mssql-readonly-grants.md', async () => {
  const doc = await readFile(new URL('./docs/mssql-readonly-grants.md', import.meta.url), 'utf8');
  const tables = new Set();
  for (const match of CUSTOMER_HISTORY_SQL.matchAll(/\b(?:FROM|JOIN)\s+([A-Z_]+)\b/g)) {
    tables.add(match[1]);
  }
  assert.deepEqual([...tables].sort(), ['ITEMS', 'PERSON', 'TRANDETAILITEM', 'TRANS', 'VOUCHER']);
  for (const table of tables) {
    const matrixRow = doc.split('\n').find(line => line.startsWith(`| \`${table}\` |`));
    assert.ok(matrixRow, `${table}: ไม่มีแถวในตารางสิทธิ์`);
    const cells = matrixRow.split('|').map(cell => cell.trim());
    assert.equal(cells[6], '✓', `${table}: คอลัมน์ Customer ต้องติ๊ก`);
    assert.match(doc, new RegExp(`\\('${table}','[^']*Customer`), `${table}: ไม่อยู่ใน query ตรวจสิทธิ์ (ติดป้าย Customer)`);
    assert.match(doc, new RegExp(`GRANT SELECT ON dbo\\.${table}\\s+TO web_readonly;`), `${table}: ไม่มีบรรทัด GRANT`);
  }
});

test('หน้า Customer และ useCustomerSync ผูกกับ customer_history_sync และรีเฟรชผลค้นหาอัตโนมัติเมื่อ dataVersion เปลี่ยน', async () => {
  const [pageSrc, hookSrc] = await Promise.all([
    readFile(new URL('./CustomerHistoryPage.tsx', import.meta.url), 'utf8'),
    readFile(new URL('./useCustomerSync.ts', import.meta.url), 'utf8'),
  ]);
  assert.match(pageSrc, /useCustomerSync\(\)/);
  assert.match(pageSrc, /\[search,\s*sync\.dataVersion,\s*searchVersion\]/);
  assert.match(pageSrc, /sync\.refresh\(\)/);
  assert.match(pageSrc, /search_customer_history/);
  assert.match(pageSrc, /\.abortSignal\(controller\.signal\)/);
  assert.match(pageSrc, /setShowSkeleton\(!backgroundSyncOnly\)/);
  assert.match(hookSrc, /request_customer_history_refresh/);
  assert.match(hookSrc, /table:\s*'customer_history_sync'/);
  assert.doesNotMatch(hookSrc, /table:\s*'customer_history'\b/);
});

test('ไฟล์ run-customer-agent.bat เป็น CRLF ตาม .gitattributes และเรียก customer-agent.mjs แยก Task', async () => {
  const [bat, attributes] = await Promise.all([
    readFile(new URL('./run-customer-agent.bat', import.meta.url), 'utf8'),
    readFile(new URL('./.gitattributes', import.meta.url), 'utf8'),
  ]);
  assert.ok(bat.includes('\r\n') && !/[^\r]\n/.test(bat), 'ต้องเป็น CRLF ล้วน (cmd.exe หา label ในไฟล์ LF พลาดได้)');
  assert.match(bat, /^node customer-agent\.mjs\r$/m);
  assert.match(bat, /^:loop\r$/m);
  assert.match(bat, /^goto loop\r?$/m);
  assert.match(attributes, /^run-customer-agent\.bat text eol=crlf$/m);
});
