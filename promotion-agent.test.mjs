import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  PROMOTION_SQL, PROMOTION_SKIPPED_SQL, buildPromotionRows, promotionHash, pushPromotionSnapshot, bangkokDate,
  scheduledPromotionDate, createPromotionJobs, createPromotionFailureReporter, createSource, loadPromotionConfig,
  sqlForSsms, describeDryRun, main,
} from './promotion-agent.mjs';
import { assertReadOnlySql } from './mssql-readonly.mjs';

const raw = (extra = {}) => ({
  sys_promotion_id: 7, promo_code: 'PR-007  ', promo_name: ' โปรปีใหม่ ', beg_date: '2026-12-01', end_date: '2026-12-31',
  wizard_id: 23, result_type: 'F   ', priority_no: 2, buy_qty: '2.0000', limit_qty: null, every_day: 1, all_branch: 1, all_member: 0,
  select_item_no: 1, sys_item_id: 501, sku: '100001 ', item_name: ' ยาทดสอบ 500 mg\r\nหมายเหตุ ', item_used: 1, item_on_report: 1,
  sys_unit_id: 9, unit: ' แผง ', free_qty: '1.0000', promo_price: null, promo_text: null, ...extra,
});
const env = values => name => values[name] ?? null;
const credentials = { MSSQL_SERVER: 'local-test', MSSQL_DATABASE: 'test', MSSQL_USER: 'readonly', MSSQL_PASSWORD: 'test-only' };

test('SQL อ่านอย่างเดียวและตรงกับ R17.103 ก้อน I + L: ไม่แตะราคา ITEMPRICELEVEL/ITEMBARCODE, @today เป็น date ทุกก้อน', () => {
  assert.equal(assertReadOnlySql(PROMOTION_SQL), PROMOTION_SQL);
  assert.equal(assertReadOnlySql(PROMOTION_SKIPPED_SQL), PROMOTION_SKIPPED_SQL);
  assert.match(PROMOTION_SQL, /S\.SELECTITEMTYPE = 'I'/);
  assert.match(PROMOTION_SQL, /S\.SELECTITEMTYPE = 'L'/);
  assert.match(PROMOTION_SQL, /JOIN PROSELECTITEMLIST L ON L\.SYSPROMOTIONID = S\.SYSPROMOTIONID AND L\.SELECTITEMNO = S\.SELECTITEMNO/);
  assert.match(PROMOTION_SQL, /LEFT JOIN ITEMUNIT IU ON IU\.SYSITEMID = I\.SYSITEMID AND IU\.SYSUNITID = S\.SYSUNITID/);
  assert.match(PROMOTION_SQL, /LEFT JOIN ITEMUNIT IU ON IU\.SYSITEMID = I\.SYSITEMID AND IU\.SYSUNITID = L\.SYSUNITID/);
  assert.match(PROMOTION_SQL, /FROM PROFREEITEM F/);
  assert.equal(PROMOTION_SQL.match(/P\.FACTIVE = 1 AND P\.ENDDATE >= CAST\(@today AS date\)/g).length, 2);
  assert.match(PROMOTION_SKIPPED_SQL, /FALLITEM = 'A'/);
  assert.match(PROMOTION_SKIPPED_SQL, /SELECTITEMTYPE = 'G'/);
  assert.doesNotMatch(PROMOTION_SQL + PROMOTION_SKIPPED_SQL, /ITEMPRICELEVEL|ITEMBARCODE|NOLOCK|@days/i);
});

test('ด่าน read-only ปฏิเสธคำเขียนและ ";" แม้อยู่ในสตริง — ต้องระวังเมื่อใส่นิพจน์ราคาโปรลง SQL', () => {
  assert.throws(() => assertReadOnlySql("SELECT 'UPDATE' AS x FROM PROMOTION"), /UPDATE/);
  assert.throws(() => assertReadOnlySql("SELECT 'a;b' AS x FROM PROMOTION"), /;/);
  assert.throws(() => assertReadOnlySql('WITH x AS (SELECT 1 AS a) SELECT a FROM x'), /SELECT/);
});

test('แปลงแถวดิบเป็นแถวตาราง: trim, ชื่อบรรทัดเดียว, ตัวเลข/วันที่/ธง, ค่าราคาโปรที่ยังไม่มีเป็น null', () => {
  const { rows, stats } = buildPromotionRows([raw()]);
  assert.deepEqual(rows, [{
    sys_promotion_id: 7, sys_item_id: 501, sys_unit_id: 9, promo_code: 'PR-007', promo_name: 'โปรปีใหม่',
    beg_date: '2026-12-01', end_date: '2026-12-31', wizard_id: 23, result_type: 'F', priority_no: 2,
    sku: '100001', item_name: 'ยาทดสอบ 500 mg', unit: 'แผง', buy_qty: 2, free_qty: 1, limit_qty: null,
    promo_price: null, promo_text: null, every_day: true, all_branch: true, all_member: false,
  }]);
  assert.deepEqual(stats, { total: 1, inactive: 0, deposit: 0, merged: 0, withoutUnit: 0 });
  const [row] = buildPromotionRows([raw({ promo_price: '49.5000', promo_text: ' ซื้อ 2 แถม 1 ', every_day: null, free_qty: null })]).rows;
  assert.equal(row.promo_price, 49.5);
  assert.equal(row.promo_text, 'ซื้อ 2 แถม 1');
  assert.equal(row.every_day, null);
  assert.equal(row.free_qty, null);
});

test('ตัดสินค้าที่ไม่ใช้งานและ DEPOSIT แล้วนับจำนวนให้ --dry-run · หน่วย NULL → 0 และนับแยก', () => {
  const { rows, stats } = buildPromotionRows([
    raw(),
    raw({ sys_item_id: 502, sku: '100002', item_used: 0 }),
    raw({ sys_item_id: 503, sku: '100003', item_on_report: 0 }),
    raw({ sys_item_id: 504, sku: 'DEPOSIT' }),
    raw({ sys_item_id: 505, sku: 'DEPOSIT-NV ' }),
    raw({ sys_item_id: 506, sku: '100006', sys_unit_id: null, unit: null }),
  ]);
  assert.deepEqual(rows.map(row => row.sku), ['100001', '100006']);
  assert.deepEqual(stats, { total: 6, inactive: 2, deposit: 2, merged: 0, withoutUnit: 1 });
  assert.equal(rows[1].sys_unit_id, 0);
  assert.equal(rows[1].unit, null);
});

test('รายการเดียวกันซ้ำหลายกลุ่มของโปรเดียวกันรวมเป็นแถวเดียว (เก็บ SELECTITEMNO ต่ำสุด) และไม่ throw', () => {
  const { rows, stats } = buildPromotionRows([
    raw({ select_item_no: 3, promo_name: 'กลุ่ม 3' }),
    raw({ select_item_no: 1, promo_name: 'กลุ่ม 1' }),
    raw({ select_item_no: 2, promo_name: 'กลุ่ม 2' }),
    raw({ sys_unit_id: 10, unit: 'กล่อง', select_item_no: 1 }),
  ]);
  assert.equal(rows.length, 2, 'คนละหน่วย = คนละแถว');
  assert.equal(rows.find(row => row.sys_unit_id === 9).promo_name, 'กลุ่ม 1');
  assert.equal(stats.merged, 2);
});

test('แถวผิดรูปไม่ส่งทั้งชุด · ชุดว่างผ่าน (โปรหมดทุกตัวเป็นเรื่องปกติ) · เรียงลำดับคงที่', () => {
  for (const bad of [{ sku: '  ' }, { sys_promotion_id: null }, { sys_item_id: 'x' }, { beg_date: '1/12/2026' }, { end_date: null }]) {
    assert.throws(() => buildPromotionRows([raw(), raw({ sys_item_id: 900, sku: '100900', ...bad })]), /snapshot was not sent/);
  }
  assert.deepEqual(buildPromotionRows([]).rows, []);
  const a = raw({ sys_promotion_id: 9, sys_item_id: 2, sku: 'A' }), b = raw({ sys_promotion_id: 3, sys_item_id: 8, sku: 'B' }), c = raw({ sys_promotion_id: 3, sys_item_id: 1, sku: 'C' });
  assert.deepEqual(buildPromotionRows([a, b, c]).rows.map(row => row.sku), ['C', 'B', 'A']);
  assert.deepEqual(buildPromotionRows([c, a, b]).rows, buildPromotionRows([a, b, c]).rows);
});

test('hash ครอบทั้งแถวและจำนวนโปรที่ข้าม — จำนวนที่ข้ามเปลี่ยนต้องไม่ถูกมองว่าข้อมูลเหมือนเดิม', () => {
  const { rows } = buildPromotionRows([raw()]);
  assert.match(promotionHash(rows, 0), /^[a-f0-9]{64}$/);
  assert.equal(promotionHash(rows, 2), promotionHash([...rows], 2));
  assert.notEqual(promotionHash(rows, 0), promotionHash(rows, 1));
  assert.notEqual(promotionHash(rows, 0), promotionHash([{ ...rows[0], promo_price: 1 }], 0));
});

function fakeClient(unchanged) {
  const calls = [];
  return { calls, rpc: async (name, args) => { calls.push({ name, args }); return { data: name === 'mark_promotion_unchanged' ? unchanged : 1, error: null }; } };
}

test('ส่งข้อมูล: hash ตรง = ส่งแค่ hash (ไม่ส่งแถว) · hash ต่าง = ส่งทั้งชุดพร้อม skipped และปิดคำขอในธุรกรรมเดียวกัน', async () => {
  const { rows } = buildPromotionRows([raw()]);
  const same = fakeClient(true);
  assert.deepEqual(await pushPromotionSnapshot(same, rows, 3, '17'), { changed: false, hash: promotionHash(rows, 3) });
  assert.deepEqual(same.calls.map(call => call.name), ['mark_promotion_unchanged']);
  assert.equal(same.calls[0].args.p_request_id, '17');
  const diff = fakeClient(false);
  assert.equal((await pushPromotionSnapshot(diff, rows, 3, '17')).changed, true);
  assert.deepEqual(diff.calls.map(call => call.name), ['mark_promotion_unchanged', 'sync_promotion_items']);
  assert.deepEqual(diff.calls[1].args, { p_rows: rows, p_hash: promotionHash(rows, 3), p_skipped: 3, p_request_id: '17' });
  const failing = { rpc: async () => ({ data: null, error: { message: 'boom' } }) };
  await assert.rejects(pushPromotionSnapshot(failing, rows, 0), err => err.name === 'SupabaseError' && /boom/.test(err.message));
});

test('วันที่และเวลา: 08:05 ตามเวลาไทยเป๊ะ (ไม่ขึ้นกับ timezone เครื่อง) · bangkokDate ข้ามเที่ยงคืนไทยที่ UTC 17:00', () => {
  assert.equal(scheduledPromotionDate(new Date('2026-12-01T01:04:59Z')), null);
  assert.equal(scheduledPromotionDate(new Date('2026-12-01T01:05:00Z')), '2026-12-01');
  assert.equal(scheduledPromotionDate(new Date('2026-12-01T01:05:59Z')), '2026-12-01');
  assert.equal(scheduledPromotionDate(new Date('2026-12-01T01:06:00Z')), null);
  assert.equal(scheduledPromotionDate(new Date('2026-12-01T01:00:00Z')), null, '08:00 เป็นเวลาของ Price Agent — ไม่ชนกัน');
  assert.equal(scheduledPromotionDate(new Date('2026-12-01T08:05:00Z')), null);
  assert.equal(bangkokDate(new Date('2026-12-01T16:59:59Z')), '2026-12-01');
  assert.equal(bangkokDate(new Date('2026-12-01T17:00:00Z')), '2026-12-02');
});

test('ว่าง/เริ่มเครื่อง/คำขอที่ปิดแล้ว/เปิดหน้า ไม่ SELECT MSSQL · จองรายวันครั้งเดียวและรอดการรีสตาร์ท · คำขอ Admin ถูกทำครั้งเดียว', async () => {
  const idle = [];
  const jobs = createPromotionJobs({ claimDaily: async () => { throw new Error('unexpected claim'); }, syncOnce: async job => idle.push(job) });
  for (const time of ['01:04:59', '01:06:00', '03:00:00', '08:05:00', '17:00:00']) {
    await jobs.tick(new Date(`2026-12-01T${time}Z`));
    await jobs.observe({ request_id: 0, completed_request_id: 0 });
    await jobs.observe({ request_id: 5, completed_request_id: 5 });
  }
  assert.deepEqual(idle, []);
  await jobs.stop();

  const claimed = new Set(), calls = [];
  const create = () => createPromotionJobs({
    claimDaily: async day => { if (claimed.has(day)) return false; claimed.add(day); return true; },
    syncOnce: async job => calls.push(job),
  });
  const first = create();
  await first.tick(new Date('2026-12-01T01:05:00Z'));
  await first.tick(new Date('2026-12-01T01:05:30Z'));
  await first.stop();
  const restarted = create();
  await restarted.tick(new Date('2026-12-01T01:05:45Z'));
  assert.equal(calls.length, 1);
  await restarted.tick(new Date('2026-12-02T01:05:01Z'));
  assert.deepEqual(calls.map(job => job.day), ['2026-12-01', '2026-12-02']);

  const manual = [];
  const adminJobs = createPromotionJobs({ claimDaily: async () => false, syncOnce: async job => manual.push(job) });
  await adminJobs.observe({ request_id: 3, completed_request_id: 2 });
  await adminJobs.observe({ request_id: 3, completed_request_id: 2 }); // เห็นคำขอเดิมซ้ำจาก realtime + คิว
  assert.deepEqual(manual, [{ requestId: '3', day: null }]);
  await adminJobs.stop();
  await restarted.stop();
});

test('ผลผิดพลาดของคำขอ Admin ถูกส่งซ้ำได้หลังเน็ตหลุด โดยไม่ทำ SELECT ซ้ำ', async () => {
  let online = false;
  const sent = [];
  const client = { rpc: async (name, args) => { if (!online) throw new Error('offline'); sent.push({ name, args }); return { data: null, error: null }; } };
  const reporter = createPromotionFailureReporter(client);
  await assert.rejects(reporter.report('4', 'อ่านข้อมูลโปรโมชั่นจาก MSSQL ไม่สำเร็จ'), /offline/);
  online = true;
  await reporter.flush();
  assert.deepEqual(sent, [{ name: 'complete_promotion_refresh', args: { p_request_id: '4', p_error: 'อ่านข้อมูลโปรโมชั่นจาก MSSQL ไม่สำเร็จ' } }]);
  await reporter.flush();
  assert.equal(sent.length, 1, 'ส่งสำเร็จแล้วไม่ส่งซ้ำ');
});

function fakeSql(recordsets, log) {
  class ConnectionPool {
    constructor(config) { log.push({ type: 'pool', config }); }
    on() {}
    async connect() {}
    request() {
      const inputs = [];
      return {
        input: (name, type, value) => inputs.push({ name, type, value }),
        query: async statement => { log.push({ type: 'query', statement, inputs }); return { recordset: recordsets.shift() }; },
      };
    }
    async close() { log.push({ type: 'close' }); }
  }
  return { ConnectionPool, VarChar: length => ({ kind: 'VarChar', length }) };
}

test('การเชื่อมต่อ: ส่ง @today เป็น VarChar(10) ข้อความ YYYY-MM-DD ทั้งสองคำสั่ง · ปิด pool เมื่อพัง', async () => {
  const log = [];
  const config = loadPromotionConfig(env({ ...credentials, SUPABASE_SERVICE_KEY: 'k' }));
  const source = createSource(config, fakeSql([[raw()], [{ skipped: '4' }]], log));
  assert.deepEqual(await source.fetch('2026-12-01'), { items: [raw()], skipped: 4 });
  const queries = log.filter(entry => entry.type === 'query');
  assert.equal(queries.length, 2);
  for (const query of queries) assert.deepEqual(query.inputs, [{ name: 'today', type: { kind: 'VarChar', length: 10 }, value: '2026-12-01' }]);
  assert.equal(queries[0].statement, PROMOTION_SQL);
  assert.equal(queries[1].statement, PROMOTION_SKIPPED_SQL);
  assert.equal(config.mssql.options.appName, 'anin-promotion-agent');
  assert.equal(config.mssql.requestTimeout, 60_000);

  const failLog = [];
  const broken = fakeSql([], failLog);
  const original = broken.ConnectionPool.prototype.request;
  broken.ConnectionPool.prototype.request = function () { const r = original.call(this); r.query = async () => { throw new Error('connection lost'); }; return r; };
  await assert.rejects(createSource(config, broken).fetch('2026-12-01'), /connection lost/);
  assert.ok(failLog.some(entry => entry.type === 'close'), 'ต้องปิด pool เพื่อต่อใหม่รอบหน้า');
});

test('ตั้งค่า: ต้องมี MSSQL_* + SUPABASE_SERVICE_KEY (dry-run ไม่ต้องใช้คีย์)', () => {
  assert.throws(() => loadPromotionConfig(env(credentials)), /SUPABASE_SERVICE_KEY/);
  assert.throws(() => loadPromotionConfig(env({ SUPABASE_SERVICE_KEY: 'k' })), /MSSQL_SERVER/);
  assert.doesNotThrow(() => loadPromotionConfig(env(credentials), { requireSupabase: false }));
});

test('--print-sql ใช้ได้โดยไม่มี credentials: หัว DECLARE @today + SQL ตัวเดียวกับที่ Agent ใช้ (วางใน SSMS ได้)', () => {
  const output = execFileSync(process.execPath, ['promotion-agent.mjs', '--print-sql'], {
    cwd: new URL('.', import.meta.url), encoding: 'utf8', env: { PATH: process.env.PATH },
  });
  assert.match(output, /^DECLARE @today varchar\(10\) = '\d{4}-\d{2}-\d{2}';/);
  assert.ok(output.includes(PROMOTION_SQL.trim()));
  assert.ok(output.includes(PROMOTION_SKIPPED_SQL.trim()));
  assert.equal(sqlForSsms('2026-12-01').split('\n')[0], "DECLARE @today varchar(10) = '2026-12-01';");
  assert.match(execFileSync(process.execPath, ['promotion-agent.mjs', '--help'], { cwd: new URL('.', import.meta.url), encoding: 'utf8', env: { PATH: process.env.PATH } }), /08:05 Asia\/Bangkok/);
});

test('อาร์กิวเมนต์ที่ไม่รู้จักถูกปฏิเสธก่อนทำอะไร', async () => {
  await assert.rejects(main(['--force']), /Usage: node promotion-agent\.mjs/);
});

test('สรุป --dry-run บอกรูปแบบโปรที่ใช้จริง จำนวนที่ถูกตัด/รวม และว่ายังไม่มีราคาโปร', () => {
  const built = buildPromotionRows([raw(), raw({ sys_item_id: 502, sku: '100002', item_used: 0 }), raw({ sys_item_id: 503, sku: '100003', wizard_id: 99 })]);
  const out = describeDryRun({ ...built, skipped: 2 }, promotionHash(built.rows, 2));
  assert.match(out, /2 rows from 1 promotions; 2 promotions skipped/);
  assert.match(out, /23 ซื้อสินค้า ครบจำนวน ตาม Item × 1/);
  assert.match(out, /99 รูปแบบอื่น × 1/);
  assert.match(out, /ตัดสินค้าที่ไม่ใช้งาน \(FUSED\/FShowOnReport\) 1/);
  assert.match(out, /มีราคาโปร 0 · มีข้อความโปร 0/);
});

test('ตารางที่ SQL ของ Agent อ่าน ต้องอยู่ครบใน docs/mssql-readonly-grants.md (ตารางสิทธิ์ + query ตรวจ + GRANT) — กันซ้ำรอยเหตุ 2026-11-18', async () => {
  const { readFile } = await import('node:fs/promises');
  const doc = await readFile(new URL('./docs/mssql-readonly-grants.md', import.meta.url), 'utf8');
  const tables = new Set();
  for (const statement of [PROMOTION_SQL, PROMOTION_SKIPPED_SQL]) {
    for (const match of statement.matchAll(/\b(?:FROM|JOIN)\s+([A-Z_]+)\b/g)) tables.add(match[1]);
  }
  assert.deepEqual([...tables].sort(), ['ITEMS', 'ITEMUNIT', 'PROFREEITEM', 'PROMOTION', 'PROSELECTITEM', 'PROSELECTITEMLIST', 'UNITNAME']);
  for (const table of tables) {
    const matrixRow = doc.split('\n').find(line => line.startsWith(`| \`${table}\` |`));
    assert.ok(matrixRow, `${table}: ไม่มีแถวในตารางสิทธิ์`);
    const cells = matrixRow.split('|').map(cell => cell.trim());
    assert.equal(cells[5], '✓', `${table}: คอลัมน์ Promotion ต้องติ๊ก`);
    assert.match(doc, new RegExp(`\\('${table}','[^']*Promotion`), `${table}: ไม่อยู่ใน query ตรวจสิทธิ์ (ติดป้าย Promotion)`);
    assert.match(doc, new RegExp(`GRANT SELECT ON dbo\\.${table}\\s+TO web_readonly;`), `${table}: ไม่มีบรรทัด GRANT`);
  }
  assert.match(doc, /ไม่ซ้ำกัน \*\*18 ตาราง\*\*/);
});

test('ไฟล์ .bat เป็น CRLF ตาม .gitattributes และเรียก Agent ถูกตัว', async () => {
  const { readFile } = await import('node:fs/promises');
  const [bat, attributes] = await Promise.all([
    readFile(new URL('./run-promotion-agent.bat', import.meta.url), 'utf8'),
    readFile(new URL('./.gitattributes', import.meta.url), 'utf8'),
  ]);
  assert.ok(bat.includes('\r\n') && !/[^\r]\n/.test(bat), 'ต้องเป็น CRLF ล้วน (cmd.exe หา label ในไฟล์ LF พลาดได้)');
  assert.match(bat, /^node promotion-agent\.mjs\r$/m);
  assert.match(bat, /^:loop\r$/m);
  assert.match(bat, /^goto loop\r?$/m);
  assert.match(attributes, /^run-promotion-agent\.bat text eol=crlf$/m);
});
