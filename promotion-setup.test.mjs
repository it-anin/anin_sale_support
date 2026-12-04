import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const setupSql = readFileSync(new URL('./promotion-setup.sql', import.meta.url), 'utf8');
const authTs = readFileSync(new URL('./auth.ts', import.meta.url), 'utf8');
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** จำลอง Supabase: role 3 ตัว + สิทธิ์เริ่มต้นเต็มของ anon (ไม่งั้นการยืนยัน "anon เขียนไม่ได้" ผ่านแบบว่างเปล่าโดยไม่เคยทดสอบ revoke)
 *  + publication realtime + products ที่มี RLS แบบเว็บจริง (ให้ view แบบ security_invoker ถูกทดสอบตามจริง) */
async function createDb() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    create publication supabase_realtime;
    create table public.products (id bigserial primary key, barcode text, sku text, name text, unit text, price numeric);
    alter table public.products enable row level security;
    create policy "anon read products" on public.products for select to anon, authenticated using (true);
  `);
  await db.exec(setupSql);
  return db;
}
const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];
const scalar = async (db, sql, params) => Object.values((await db.query(sql, params)).rows[0])[0];
const as = async (db, role, fn) => { await db.exec(`set role ${role}`); try { return await fn(); } finally { await db.exec('reset role'); } };
const todayOf = db => scalar(db, "select to_char((now() at time zone 'Asia/Bangkok')::date, 'YYYY-MM-DD')");
const addDays = (iso, days) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const row = (o = {}) => ({
  sys_promotion_id: 1, sys_item_id: 10, sys_unit_id: 3, promo_code: 'P-1', promo_name: 'โปรทดสอบ',
  beg_date: '2026-01-01', end_date: '2026-12-31', wizard_id: 21, result_type: null, priority_no: 1,
  sku: '100001', item_name: 'สินค้า A', unit: 'ชิ้น', buy_qty: 2, free_qty: 1, limit_qty: null,
  promo_price: null, promo_text: 'ซื้อ 2 แถม 1', every_day: true, all_branch: true, all_member: true, ...o,
});
/** เหมือนที่ Agent ทำ: hash ครอบทั้งแถวและจำนวนโปรที่ข้าม */
const syncRows = (db, rows, { skipped = 0, request = 0 } = {}) => one(db,
  'select public.sync_promotion_items($1::jsonb, $2, $3::integer, $4::bigint) as n',
  [JSON.stringify(rows), sha({ rows, skipped }), skipped, request]);
const status = db => one(db, 'select * from public.promotion_sync where id = 1');
const items = db => db.query('select * from public.promotion_items order by sys_promotion_id, sys_item_id, sys_unit_id').then(r => r.rows);

test('รันไฟล์ซ้ำได้ · anon/authenticated อ่านได้อย่างเดียว · RPC ของ Agent เรียกไม่ได้ · RPC ของเว็บเรียกได้', async () => {
  const db = await createDb();
  try {
    await db.exec(setupSql); // รอบที่ 2 ต้องไม่ error และไม่ทำให้ข้อมูลหาย
    for (const role of ['anon', 'authenticated']) {
      await as(db, role, async () => {
        assert.equal(await scalar(db, 'select count(*)::int from public.promotion_items'), 0);
        assert.equal((await db.query('select * from public.promotion_sync')).rows.length, 1);
        assert.equal((await db.query('select * from public.promotion_seen')).rows.length, 6);
        await assert.rejects(db.query("insert into public.promotion_items (sys_promotion_id, sys_item_id, beg_date, end_date, sku) values (1, 1, '2026-01-01', '2026-01-02', 'x')"), /permission denied/);
        await assert.rejects(db.query('update public.promotion_sync set data_version = 99'), /permission denied/);
        await assert.rejects(db.query("update public.promotion_seen set last_seen_at = now() + interval '1 year'"), /permission denied/);
        await assert.rejects(db.query("select public.sync_promotion_items('[]'::jsonb, repeat('a', 64), 0, 0)"), /permission denied/);
        await assert.rejects(db.query("select public.mark_promotion_unchanged('x', 0)"), /permission denied/);
        await assert.rejects(db.query('select public.claim_promotion_scheduled_run(current_date)'), /permission denied/);
        await assert.rejects(db.query("select public.complete_promotion_refresh(0, 'x')"), /permission denied/);
        await assert.rejects(db.query("select * from public.promotion_parse_rows('[]'::jsonb)"), /permission denied/);
        await db.query("select public.mark_promotions_seen('SRC')");
        assert.equal(await scalar(db, "select public.promotion_unread_count('SRC')"), 0);
      });
    }
    // รหัสโปรไฟล์ที่ไม่รู้จักถูกเมินเงียบ ๆ ไม่ error และไม่เพิ่มแถว
    await as(db, 'anon', () => db.query("select public.mark_promotions_seen('HACKER')"));
    assert.equal(await scalar(db, 'select count(*)::int from public.promotion_seen'), 6);
  } finally { await db.close(); }
});

test('โครงสร้าง: view แบบ security_invoker ไม่ใช้ select * · RPC ชื่อละ signature เดียว · realtime เฉพาะ 2 ตารางสรุป', async () => {
  const db = await createDb();
  try {
    const opts = (await one(db, "select reloptions from pg_class where relname = 'v_promotion_items'")).reloptions;
    assert.ok(opts.includes('security_invoker=true'));
    assert.ok(!/create view[^;]*?select\s+\*/is.test(setupSql), 'view ต้องระบุรายชื่อคอลัมน์เอง');
    const dup = await db.query(`select proname, count(*)::int as n from pg_proc
      where pronamespace = 'public'::regnamespace and proname like '%promotion%' group by proname having count(*) > 1`);
    assert.deepEqual(dup.rows, [], 'ห้ามมี RPC ชื่อซ้ำ (PostgREST เลือกตัวเรียกไม่ได้)');
    const pub = (await db.query("select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1")).rows;
    assert.deepEqual(pub.map(r => r.tablename), ['promotion_seen', 'promotion_sync']);
  } finally { await db.close(); }
});

test('ซิงค์แบบ delta: ครั้งแรกไม่ใหม่เฉพาะแถวที่เริ่มแล้ว · แถวอนาคตแจ้งตอนถึงวันเริ่ม · แถวเดิมไม่ถูกแตะ · ราคาโปรเปลี่ยน = ใหม่อีกครั้ง', async () => {
  const db = await createDb();
  try {
    const t = await todayOf(db);
    const started = row({ sys_item_id: 10, beg_date: addDays(t, -3), end_date: addDays(t, 3) });
    const future = row({ sys_item_id: 11, sku: '100002', beg_date: addDays(t, 2), end_date: addDays(t, 9) });
    await as(db, 'service_role', () => syncRows(db, [started, future], { skipped: 2 }));
    let s = await status(db);
    assert.equal(Number(s.data_version), 1);
    assert.equal(Number(s.row_count), 2);
    assert.equal(Number(s.promo_count), 1);
    assert.equal(Number(s.skipped_promotions), 2);
    const epoch = '1970-01-01T00:00:00.000Z';
    let rows = await items(db);
    assert.equal(rows[0].notify_at.toISOString(), epoch, 'แถวที่เริ่มแล้วในรอบแรก = ไม่ใหม่ (กันจุดแดงขึ้นพร้อมกันทุกเครื่อง)');
    assert.equal(await scalar(db, "select notify_at = (beg_date::timestamp at time zone 'Asia/Bangkok') from public.promotion_items where sys_item_id = 11"), true,
      'แถวอนาคต = เที่ยงคืนเวลาไทยของวันเริ่ม ไม่ใช่เวลาที่ซิงค์');
    // ขอบเขตวัน (ผ่าน p_today เพราะ fake now() ใน PGlite ไม่ได้)
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['SRC', t]), 0);
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['SRC', addDays(t, 1)]), 0);
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['SRC', addDays(t, 2)]), 1, 'ถึงวันเริ่ม = แจ้ง');
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['SRC', addDays(t, 9)]), 1, 'วันสิ้นสุดยังนับ');
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['SRC', addDays(t, 10)]), 0, 'หลังวันสิ้นสุด = ไม่นับ');

    // รอบถัดไป: แถวใหม่ที่เริ่มแล้ว = ใหม่ทันที
    const fresh = row({ sys_item_id: 12, sku: '100003', beg_date: addDays(t, -1), end_date: addDays(t, 5) });
    await as(db, 'service_role', () => syncRows(db, [started, future, fresh], { skipped: 2 }));
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['SRC', t]), 1);
    await as(db, 'anon', () => db.query("select public.mark_promotions_seen('SRC')"));
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['SRC', t]), 0, 'รับทราบแล้วจุดแดงดับ');
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['KKL', t]), 1, 'ยังคงเป็นของแต่ละโปรไฟล์ — รหัสอื่นยังไม่รับทราบ');
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['NOBODY', t]), 1, 'รหัสไม่รู้จัก = นับเสมือนไม่เคยรับทราบ');

    // ชุดเดิมเป๊ะ → ไม่เขียนอะไร data_version/last_success_at คงเดิม
    const before = await items(db); s = await status(db);
    await as(db, 'service_role', () => syncRows(db, [started, future, fresh], { skipped: 2 }));
    assert.deepEqual(await items(db), before);
    const after = await status(db);
    assert.equal(Number(after.data_version), Number(s.data_version));
    assert.equal(after.last_success_at.getTime(), s.last_success_at.getTime());

    // ราคาโปร/ข้อความโปรเปลี่ยน → ใหม่อีกครั้ง · ชื่อสินค้าเปลี่ยน (ไม่เกี่ยวกับป้าย) → ไม่ใหม่ · แถวอื่นไม่ถูกแตะ
    const notifyOf = async itemId => (await one(db, 'select notify_at from public.promotion_items where sys_item_id = $1::bigint', [itemId])).notify_at.getTime();
    const n10 = await notifyOf(10), n11 = await notifyOf(11), n12 = await notifyOf(12);
    await as(db, 'service_role', () => syncRows(db, [{ ...started, promo_price: 49.5 }, future, { ...fresh, item_name: 'ชื่อใหม่' }], { skipped: 2 }));
    assert.ok(await notifyOf(10) > n10, 'ราคาโปรเปลี่ยน = ถือเป็นใหม่');
    assert.equal(await notifyOf(11), n11);
    assert.equal(await notifyOf(12), n12, 'แก้เฉพาะชื่อ = ไม่ใหม่');
    assert.equal(await scalar(db, 'select item_name from public.promotion_items where sys_item_id = 12'), 'ชื่อใหม่', 'แต่ข้อมูลยังอัปเดต');
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['SRC', t]), 1);
  } finally { await db.close(); }
});

test('ตัวเลือกของโปร (opt_condition_value / opt_discount_item): เก็บเลขดิบและเห็นผ่าน view · เปลี่ยนค่าแล้วเว็บได้ชุดใหม่ (data_version เพิ่ม) แต่ไม่รีเซ็ต notify_at (ไม่ขึ้นจุดแดง) · Agent รุ่นเก่าที่ไม่ส่งคีย์ = NULL', async () => {
  const db = await createDb();
  try {
    const t = await todayOf(db);
    const live = { beg_date: addDays(t, -3), end_date: addDays(t, 3), promo_price: 49.5, promo_text: null };
    const plain = row({ ...live }); // ไม่มีคีย์ opt_* เหมือนที่ Agent รุ่นก่อนส่ง
    const withOptions = row({ ...live, sys_item_id: 11, sku: '100002', opt_condition_value: 3, opt_discount_item: 4 });
    await as(db, 'service_role', () => syncRows(db, [plain, withOptions]));
    await as(db, 'anon', async () => {
      const seen = (await db.query('select sku, opt_condition_value, opt_discount_item from public.v_promotion_items order by sku')).rows;
      assert.deepEqual(seen, [
        { sku: '100001', opt_condition_value: null, opt_discount_item: null },
        { sku: '100002', opt_condition_value: 3, opt_discount_item: 4 },
      ]);
    });

    const notifyBefore = (await items(db)).map(r => r.notify_at.toISOString());
    const versionBefore = Number((await status(db)).data_version);
    // Agent รุ่นใหม่เริ่มส่งค่าของแถวแรก และเจ้าของโปรแก้ตัวเลือกของแถวที่สอง (4 → 1)
    const next = [{ ...plain, opt_condition_value: 3, opt_discount_item: 4 }, { ...withOptions, opt_discount_item: 1 }];
    await as(db, 'service_role', () => syncRows(db, next));
    const after = await items(db);
    assert.deepEqual(after.map(r => [r.opt_condition_value, r.opt_discount_item]), [[3, 4], [3, 1]]);
    assert.equal(Number((await status(db)).data_version), versionBefore + 1, 'ข้อมูลเปลี่ยน → เว็บต้องโหลดรายการใหม่เพื่อเห็นข้อความเงื่อนไขใหม่');
    assert.deepEqual(after.map(r => r.notify_at.toISOString()), notifyBefore, 'ข้อความเงื่อนไขไม่กระทบป้าย → ห้ามรีเซ็ต notify_at (จุดแดง/NEW ต้องไม่ขึ้น)');
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['SRC', t]), 0);

    // ส่งชุดเดิมซ้ำ = ไม่เปลี่ยนอะไร
    await as(db, 'service_role', () => syncRows(db, next));
    assert.equal(Number((await status(db)).data_version), versionBefore + 1);
    // ค่าถูกล้างใน ProMaxx (เป็น NULL) → ล้างตามจริง ไม่ค้างค่าเก่า
    await as(db, 'service_role', () => syncRows(db, [plain, { ...withOptions, opt_condition_value: null, opt_discount_item: null }]));
    assert.deepEqual((await items(db)).map(r => [r.opt_condition_value, r.opt_discount_item]), [[null, null], [null, null]]);
  } finally { await db.close(); }
});

test('อัปเกรดฐานข้อมูลเดิม (ตารางไม่มีคอลัมน์ opt_* และ promotion_parse_rows คืนชุดคอลัมน์เก่า): รันไฟล์ซ้ำเติมให้ได้โดยข้อมูลเดิมไม่หาย', async () => {
  const db = await createDb();
  try {
    const t = await todayOf(db);
    const original = row({ beg_date: addDays(t, -3), end_date: addDays(t, 3), promo_price: 49.5, promo_text: null });
    await as(db, 'service_role', () => syncRows(db, [original]));
    // ย้อนกลับเป็นสภาพก่อนเพิ่มคอลัมน์: view → คอลัมน์ → ฟังก์ชันที่คืนชุดคอลัมน์ต่างจากของใหม่
    // (ถ้าไฟล์ใช้ `create or replace function` บนฟังก์ชันที่คืนคอลัมน์ต่างกัน Postgres จะตอบ "cannot change return type of existing function")
    await db.exec(`
      drop view public.v_promotion_items;
      alter table public.promotion_items drop column opt_condition_value, drop column opt_discount_item, drop column condition_amount;
      drop function public.promotion_parse_rows(jsonb);
      create function public.promotion_parse_rows(p_rows jsonb) returns table (sys_promotion_id bigint)
        language sql immutable set search_path = '' as $$ select null::bigint where false $$;
    `);
    await db.exec(setupSql);
    const columns = (await db.query(`select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'promotion_items' and column_name in ('opt_condition_value', 'opt_discount_item', 'condition_amount') order by 1`)).rows;
    assert.deepEqual(columns.map(r => r.column_name), ['condition_amount', 'opt_condition_value', 'opt_discount_item']);
    assert.equal((await items(db)).length, 1, 'แถวเดิมต้องอยู่ครบ');
    await as(db, 'anon', async () => {
      assert.deepEqual((await db.query('select opt_condition_value, opt_discount_item, condition_amount from public.v_promotion_items')).rows, [{ opt_condition_value: null, opt_discount_item: null, condition_amount: null }]);
    });
    assert.equal((await status(db)).data_hash, null, 'เพิ่มคอลัมน์ใหม่ → ล้าง hash ให้ Agent ส่งชุดเต็มในรอบถัดไป (ไม่งั้นค่าใหม่ค้าง NULL)');
    const dup = await db.query("select count(*)::int as n from pg_proc where pronamespace = 'public'::regnamespace and proname = 'promotion_parse_rows'");
    assert.equal(dup.rows[0].n, 1);
    await as(db, 'anon', () => assert.rejects(db.query("select * from public.promotion_parse_rows('[]'::jsonb)"), /permission denied/));
    // ซิงค์รอบถัดไปของ Agent รุ่นใหม่เขียนค่าลงคอลัมน์ที่เพิ่งเติมได้
    await as(db, 'service_role', () => syncRows(db, [{ ...original, opt_condition_value: 3, opt_discount_item: 4 }]));
    assert.deepEqual((await items(db)).map(r => [r.opt_condition_value, r.opt_discount_item]), [[3, 4]]);
  } finally { await db.close(); }
});

test('จำนวนที่เงื่อนไขกำหนด (condition_amount): เก็บทศนิยมได้และเห็นผ่าน view · เปลี่ยนค่าแล้วเว็บได้ชุดใหม่ (data_version เพิ่ม) แต่ไม่รีเซ็ต notify_at (ไม่ขึ้นจุดแดง) · ไม่ส่งคีย์ = NULL · ล้างเป็น NULL ได้', async () => {
  const db = await createDb();
  try {
    const t = await todayOf(db);
    const live = { beg_date: addDays(t, -3), end_date: addDays(t, 3), promo_price: 49.5, promo_text: null, wizard_id: 11, opt_condition_value: 2, opt_discount_item: 1 };
    const without = row({ ...live }); // Agent รุ่นก่อนเพิ่ม condition_amount — ไม่มีคีย์
    const withAmount = row({ ...live, sys_item_id: 11, sku: '100002', condition_amount: 490 });
    await as(db, 'service_role', () => syncRows(db, [without, withAmount]));
    await as(db, 'anon', async () => {
      const seen = (await db.query('select sku, opt_condition_value, condition_amount from public.v_promotion_items order by sku')).rows;
      assert.deepEqual(seen.map(r => [r.sku, r.opt_condition_value, r.condition_amount === null ? null : Number(r.condition_amount)]), [['100001', 2, null], ['100002', 2, 490]]);
    });

    const notifyBefore = (await items(db)).map(r => r.notify_at.toISOString());
    const versionBefore = Number((await status(db)).data_version);
    // Agent รุ่นใหม่เริ่มส่งค่าของแถวแรก (999.5 — ทศนิยมต้องไม่ถูกปัดทิ้ง) และเจ้าของโปรแก้จำนวนของแถวที่สอง (490 → 590)
    const next = [{ ...without, condition_amount: 999.5 }, { ...withAmount, condition_amount: 590 }];
    await as(db, 'service_role', () => syncRows(db, next));
    const after = await items(db);
    assert.deepEqual(after.map(r => Number(r.condition_amount)), [999.5, 590]);
    assert.equal(Number((await status(db)).data_version), versionBefore + 1, 'ข้อมูลเปลี่ยน → เว็บโหลดรายการใหม่เพื่อเห็นข้อความใหม่');
    assert.deepEqual(after.map(r => r.notify_at.toISOString()), notifyBefore, 'จำนวนที่เงื่อนไขกำหนดไม่กระทบป้าย → ห้ามรีเซ็ต notify_at (จุดแดง/NEW ต้องไม่ขึ้น)');
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['SRC', t]), 0);

    await as(db, 'service_role', () => syncRows(db, next)); // ชุดเดิมซ้ำ = ไม่เปลี่ยน
    assert.equal(Number((await status(db)).data_version), versionBefore + 1);
    // สิทธิ์อ่านตารางถูกถอน/โปรกลายเป็นหลายช่วง → Agent ส่ง NULL → ล้างตามจริง ไม่ค้างค่าเก่า
    await as(db, 'service_role', () => syncRows(db, [{ ...without, condition_amount: null }, { ...withAmount, condition_amount: null }]));
    assert.deepEqual((await items(db)).map(r => r.condition_amount), [null, null]);
  } finally { await db.close(); }
});

test('รายการสินค้าแถม (free_items jsonb): เก็บและอ่านผ่าน view · เปลี่ยนแล้ว data_version เพิ่มโดยไม่รีเซ็ต notify_at · ไม่ส่งคีย์ = NULL · ล้างเป็น NULL ได้', async () => {
  const db = await createDb();
  try {
    const t = await todayOf(db);
    const giftList = [{ sku: 'S00159', name: "BMs ACEROLA 15's", unit: 'กล่อง', qty: 1 }];
    const bmssOld = row({
      sys_promotion_id: 306, sys_item_id: 601, beg_date: addDays(t, -2), end_date: addDays(t, 5),
      wizard_id: 11, opt_condition_value: 2, opt_discount_item: 1, condition_amount: 490, promo_price: null, promo_text: null,
    }); // ไม่ส่ง free_items (Agent รุ่นเก่า)
    await as(db, 'service_role', () => syncRows(db, [bmssOld]));
    assert.equal((await items(db))[0].free_items, null);
    const versionBefore = Number((await status(db)).data_version);
    const notifyBefore = (await items(db))[0].notify_at.toISOString();

    const withGift = { ...bmssOld, free_items: giftList };
    await as(db, 'service_role', () => syncRows(db, [withGift]));
    const [after] = await items(db);
    assert.deepEqual(after.free_items, giftList);
    assert.deepEqual((await as(db, 'anon', () => db.query('select free_items from public.v_promotion_items'))).rows[0].free_items, giftList);
    assert.equal(Number((await status(db)).data_version), versionBefore + 1, 'เพิ่มของแถม → data_version เพิ่มให้เว็บโหลดใหม่');
    assert.equal(after.notify_at.toISOString(), notifyBefore, 'free_items ไม่รีเซ็ต notify_at (ไม่ติดจุดแดงซ้ำ)');

    // ชุดเดิมซ้ำ = ไม่เขียนซ้ำ
    await as(db, 'service_role', () => syncRows(db, [withGift]));
    assert.equal(Number((await status(db)).data_version), versionBefore + 1);

    // เพิ่มของแถมอีกชิ้น → เปลี่ยน jsonb → data_version เพิ่ม
    const twoGifts = [...giftList, { sku: 'G002', name: 'ถุงผ้า', unit: null, qty: 2 }];
    await as(db, 'service_role', () => syncRows(db, [{ ...bmssOld, free_items: twoGifts }]));
    assert.deepEqual((await items(db))[0].free_items, twoGifts);
    assert.equal(Number((await status(db)).data_version), versionBefore + 2);

    // โปรเลิกแถม → ล้างเป็น NULL ได้จริง
    await as(db, 'service_role', () => syncRows(db, [{ ...bmssOld, free_items: null }]));
    assert.equal((await items(db))[0].free_items, null);
  } finally { await db.close(); }
});

test('อัปเกรดจากสภาพที่ผู้ใช้อยู่จริง (รันไฟล์รอบก่อนแล้ว มี opt_* แต่ยังไม่มี condition_amount): เติมคอลัมน์ให้ ค่า opt_* เดิมอยู่ครบ ซิงค์ถัดไปเขียนจำนวนได้', async () => {
  const db = await createDb();
  try {
    const t = await todayOf(db);
    const original = row({ beg_date: addDays(t, -3), end_date: addDays(t, 3), promo_price: 49.5, promo_text: null, wizard_id: 21, opt_condition_value: 3, opt_discount_item: 4 });
    await as(db, 'service_role', () => syncRows(db, [original]));
    // ย้อนเป็นรุ่นก่อน: view ใหม่ที่ผูกกับคอลัมน์ → ตัดเฉพาะ condition_amount → ฟังก์ชัน parse รูปแบบเก่า (คืนชุดคอลัมน์ต่าง)
    await db.exec(`
      drop view public.v_promotion_items;
      alter table public.promotion_items drop column condition_amount;
      drop function public.promotion_parse_rows(jsonb);
      create function public.promotion_parse_rows(p_rows jsonb) returns table (sys_promotion_id bigint)
        language sql immutable set search_path = '' as $$ select null::bigint where false $$;
    `);
    await db.exec(setupSql);
    assert.equal(await scalar(db, `select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'promotion_items' and column_name = 'condition_amount'`), 1);
    assert.equal((await status(db)).data_hash, null, 'เติมเฉพาะ condition_amount ก็ต้องล้าง hash');
    const [kept] = await items(db);
    assert.deepEqual([kept.opt_condition_value, kept.opt_discount_item, kept.condition_amount], [3, 4, null], 'ค่า opt_* เดิมต้องไม่หาย');
    await as(db, 'service_role', () => syncRows(db, [{ ...original, condition_amount: 1 }]));
    assert.deepEqual((await items(db)).map(r => [r.opt_condition_value, r.opt_discount_item, Number(r.condition_amount)]), [[3, 4, 1]]);
  } finally { await db.close(); }
});

test('ลำดับ "Agent ซิงค์ก่อนรัน SQL" ไม่ทำให้ค่าใหม่ค้างเป็น NULL: เพิ่มคอลัมน์ใหม่ → ล้าง hash → Agent ส่งชุดเต็มอีกครั้ง · รันไฟล์ซ้ำเมื่อคอลัมน์ครบแล้ว = ไม่ล้าง hash', async () => {
  const db = await createDb();
  try {
    const t = await todayOf(db);
    const giftList = [{ sku: 'S00159', name: "BMs ACEROLA 15's", unit: 'กล่อง', qty: 1 }];
    const rowsNow = [row({ beg_date: addDays(t, -3), end_date: addDays(t, 3), promo_price: 49.5, promo_text: null, wizard_id: 11, opt_condition_value: 2, opt_discount_item: 1, condition_amount: 490, free_items: giftList })];
    const hash = sha({ rows: rowsNow, skipped: 0 });
    const unchanged = () => as(db, 'service_role', () => scalar(db, 'select public.mark_promotion_unchanged($1, 0)', [hash]));
    await as(db, 'service_role', () => syncRows(db, rowsNow));
    assert.equal((await status(db)).data_hash, hash);

    // รันไฟล์ซ้ำเมื่อคอลัมน์ครบแล้ว: hash ต้องคงเดิม (Agent ไม่ต้องส่งชุดเดิมซ้ำทุกครั้งที่ผู้ดูแลรันไฟล์)
    await db.exec(setupSql);
    assert.equal((await status(db)).data_hash, hash);
    assert.equal(await unchanged(), true);

    // จำลองลำดับที่ผิด: DB ยังเป็นรุ่นก่อนมีคอลัมน์ใหม่ (ค่าใหม่ไม่มีที่เก็บ แต่ hash ของชุดใหม่ถูกบันทึกไปแล้ว)
    await db.exec(`
      drop view public.v_promotion_items;
      alter table public.promotion_items drop column opt_condition_value, drop column opt_discount_item, drop column condition_amount, drop column free_items;
      drop function public.promotion_parse_rows(jsonb);
      create function public.promotion_parse_rows(p_rows jsonb) returns table (sys_promotion_id bigint)
        language sql immutable set search_path = '' as $$ select null::bigint where false $$;
    `);
    assert.equal(await unchanged(), true, 'นี่คือกับดัก: ตอนนี้ Agent จะถือว่า "ข้อมูลเหมือนเดิม" ทั้งที่ค่าใหม่ไม่มีที่เก็บ — ไฟล์ SQL ต้องปิดกับดักนี้');
    await db.exec(setupSql);
    assert.equal((await status(db)).data_hash, null);
    assert.equal(await unchanged(), false, 'หลังรันไฟล์: Agent ต้องส่งชุดเต็ม ไม่ใช่ถือว่าไม่เปลี่ยน');
    await as(db, 'service_role', () => syncRows(db, rowsNow));
    assert.deepEqual((await items(db)).map(r => [r.opt_condition_value, r.opt_discount_item, Number(r.condition_amount), r.free_items]), [[2, 1, 490, giftList]], 'ค่าใหม่ถูกเติมโดยไม่ต้องรอข้อมูลโปรเปลี่ยน');
    assert.equal((await status(db)).data_hash, hash);
    assert.equal(await unchanged(), true, 'ส่งชุดเต็มแล้วกลับเป็นปกติ — รอบถัดไปไม่ส่งซ้ำ');

    // อัปเกรดเฉพาะตอนที่มี 3 คอลัมน์แล้ว (เพิ่ม free_items ครั้งแรก) ก็ต้องล้าง hash เช่นกัน
    await db.exec(`
      drop view public.v_promotion_items;
      alter table public.promotion_items drop column free_items;
      drop function public.promotion_parse_rows(jsonb);
      create function public.promotion_parse_rows(p_rows jsonb) returns table (sys_promotion_id bigint)
        language sql immutable set search_path = '' as $$ select null::bigint where false $$;
    `);
    await db.exec(setupSql);
    assert.equal((await status(db)).data_hash, null);
    await as(db, 'service_role', () => syncRows(db, rowsNow));
    assert.deepEqual((await items(db))[0].free_items, giftList);
  } finally { await db.close(); }
});

test('ลบแถวที่หายไป · ชุดว่างส่งได้ · ตารางว่างแล้วโปรใหม่ต้อง "ใหม่" (seed epoch เฉพาะ data_version = 0)', async () => {
  const db = await createDb();
  try {
    const t = await todayOf(db);
    const a = row({ sys_item_id: 1, beg_date: addDays(t, -2), end_date: addDays(t, 2) });
    const b = row({ sys_item_id: 2, sku: '100002', beg_date: addDays(t, -2), end_date: addDays(t, 2) });
    await as(db, 'service_role', () => syncRows(db, []));
    assert.equal(Number((await status(db)).data_version), 1, 'ชุดว่างครั้งแรกก็นับว่าเคยซิงค์แล้ว');
    await as(db, 'service_role', () => syncRows(db, [a, b]));
    // ซิงค์ครั้งที่ 2 ไม่ใช่ครั้งแรกแล้ว → แถวที่เริ่มแล้วต้องเป็นของใหม่ ไม่ใช่ epoch
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['SRC', t]), 2);
    await as(db, 'service_role', () => syncRows(db, [a]));
    assert.equal((await items(db)).length, 1, 'แถวที่หายจาก ProMaxx ถูกลบ');
    const v = Number((await status(db)).data_version);
    await as(db, 'service_role', () => syncRows(db, []));
    assert.equal((await items(db)).length, 0);
    assert.ok(Number((await status(db)).data_version) > v, 'โปรหมดทุกตัว (ชุดว่าง) ต้องผ่าน ไม่มี guard แบบ Price');
    await as(db, 'service_role', () => syncRows(db, [a]));
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['SRC', t]), 1);
  } finally { await db.close(); }
});

test('จุดแดง/"(N ใหม่)" นับเฉพาะแถวที่ปริ้นป้ายได้ (มีราคาโปรหรือข้อความโปร) · แถวไร้ราคาไม่นับจนกว่าจะได้ราคา · ราคาถูกถอด = ไม่ใช่ของใหม่', async () => {
  const db = await createDb();
  try {
    const t = await todayOf(db);
    const live = { beg_date: addDays(t, -1), end_date: addDays(t, 5) };
    const priced = row({ ...live, sys_item_id: 1, sku: '100001', promo_price: 490, promo_text: null });
    const textOnly = row({ ...live, sys_item_id: 2, sku: '100002', promo_price: null, promo_text: 'ซื้อ 2 แถม 1' });
    const blankText = row({ ...live, sys_item_id: 3, sku: '100003', promo_price: null, promo_text: '   ' });
    const noValue = row({ ...live, sys_item_id: 4, sku: '100004', promo_price: null, promo_text: null });
    const unread = () => scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['SRC', t]);

    // ผ่านรอบแรก (data_version = 0) ด้วยชุดว่างก่อน — ไม่งั้นแถวที่เริ่มแล้วถูก seed เป็น epoch (ไม่ใหม่) แล้วทดสอบอะไรไม่ได้
    await as(db, 'service_role', () => syncRows(db, []));
    await as(db, 'service_role', () => syncRows(db, [priced, textOnly, blankText, noValue]));
    assert.equal(await scalar(db, "select count(*)::int from public.promotion_items where notify_at > '1970-01-02T00:00:00Z'::timestamptz"), 4,
      'ทั้ง 4 แถวเป็นแถวใหม่ในตาราง (เหมือนโปรแบบ "ซื้อครบ…" ที่ลิสต์สินค้านับตามเงื่อนไขทั้งชุด)');
    assert.equal(await unread(), 2, 'แต่นับเฉพาะราคาโปร + ข้อความโปร — ข้อความว่างล้วนและไม่มีค่าเลย = ปริ้นไม่ได้ ไม่นับ');

    await as(db, 'anon', () => db.query("select public.mark_promotions_seen('SRC')"));
    assert.equal(await unread(), 0);
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['KKL', t]), 2, 'ของแต่ละโปรไฟล์ยังแยกกัน');

    // แถวไร้ราคาได้ราคาภายหลัง → notify_at ขยับ → เป็นของใหม่จริงตอนนี้
    await as(db, 'service_role', () => syncRows(db, [priced, textOnly, blankText, { ...noValue, promo_price: 99 }]));
    assert.equal(await unread(), 1, 'แถวที่เพิ่งได้ราคากลับมานับเอง');

    // ราคาถูกถอด (ProMaxx ลบระดับ 9) → notify_at ขยับตามกติกาเดิม แต่ปริ้นไม่ได้แล้ว = ไม่ใช่ของใหม่ที่ต้องแจ้ง
    await as(db, 'service_role', () => syncRows(db, [priced, textOnly, blankText, { ...noValue, promo_price: null }]));
    assert.equal(await unread(), 0);

    // นอกช่วงวัน: ไม่นับเหมือนเดิม แม้มีราคา
    assert.equal(await scalar(db, 'select public.promotion_unread_count($1, $2::date)', ['KKL', addDays(t, 6)]), 0);
  } finally { await db.close(); }
});

test('ข้อมูลผิดรูปถูกปฏิเสธทั้งชุดและข้อมูลเดิมอยู่ครบ (atomic) · hash ไม่ตรงแจ้งว่าต้องส่งชุดใหม่', async () => {
  const db = await createDb();
  try {
    const good = row();
    await as(db, 'service_role', () => syncRows(db, [good]));
    const before = await items(db), v = Number((await status(db)).data_version);
    const bad = async rows => as(db, 'service_role', () => syncRows(db, rows));
    await assert.rejects(bad([good, { ...good, sys_item_id: 11, sku: ' ' }]), /missing key, date or SKU/);
    await assert.rejects(bad([good, { ...good, sys_item_id: 12, beg_date: null }]), /missing key, date or SKU/);
    await assert.rejects(bad([good, { ...good }]), /Duplicate promotion key/);
    await assert.rejects(as(db, 'service_role', () => db.query("select public.sync_promotion_items('[]'::jsonb, 'not-a-hash', 0, 0)")), /Invalid promotion snapshot\/hash/);
    await assert.rejects(as(db, 'service_role', () => db.query("select public.sync_promotion_items('{}'::jsonb, repeat('a', 64), 0, 0)")), /Invalid promotion snapshot\/hash/);
    assert.deepEqual(await items(db), before);
    assert.equal(Number((await status(db)).data_version), v);
    // หน่วย NULL ใน JSON → 0 (Agent ส่ง null ได้โดยไม่ต้องแปลงเอง)
    await as(db, 'service_role', () => syncRows(db, [good, { ...good, sys_item_id: 20, sys_unit_id: null, sku: '100020' }]));
    assert.equal(await scalar(db, 'select sys_unit_id::int from public.promotion_items where sys_item_id = 20'), 0);
    const h = sha({ rows: [good], skipped: 0 });
    await as(db, 'service_role', async () => {
      await syncRows(db, [good]);
      assert.equal(await scalar(db, 'select public.mark_promotion_unchanged($1, 0)', [h]), true);
      assert.equal(await scalar(db, 'select public.mark_promotion_unchanged($1, 0)', [sha({ rows: [good], skipped: 5 })]), false,
        'จำนวนที่ข้ามเปลี่ยน → hash เปลี่ยน → ต้องส่งชุดใหม่');
    });
  } finally { await db.close(); }
});

test('view: ราคาปกติ/บาร์โค้ดมาจาก products (SKU+หน่วย บาร์โค้ดต่ำสุด) · หน่วย 0 ไม่ join · anon อ่านผ่าน invoker ได้', async () => {
  const db = await createDb();
  try {
    await db.exec(`insert into public.products (barcode, sku, name, unit, price) values
      ('B-200', '100001', 'สินค้า A', 'ชิ้น', 50), ('A-100', '100001', 'สินค้า A', 'ชิ้น', 55), ('C-300', '100001', 'สินค้า A', 'กล่อง', 500)`);
    const base = row({ beg_date: '2026-01-01', end_date: '2099-12-31' });
    await as(db, 'service_role', () => syncRows(db, [
      base,
      { ...base, sys_item_id: 11, sku: '100009' },
      { ...base, sys_item_id: 12, sku: '100001', sys_unit_id: null },
    ]));
    const rows = await as(db, 'anon', () => db.query('select sys_item_id::int as id, barcode, price::float as price from public.v_promotion_items order by sys_item_id'));
    assert.deepEqual(rows.rows, [
      { id: 10, barcode: 'A-100', price: 55 },
      { id: 11, barcode: null, price: null },
      { id: 12, barcode: null, price: null },
    ]);
    assert.equal((await db.query('select count(*) from public.v_promotion_items')).rows.length, 1);
  } finally { await db.close(); }
});

test('คำขอ Admin: ค้างได้ 1 คำขอ · throttle 10 วินาที · จองรอบรายวันได้ครั้งเดียวและต้องเป็นวันนี้ (เวลาไทย) เท่านั้น', async () => {
  const db = await createDb();
  try {
    await as(db, 'anon', async () => {
      assert.equal(Number(await scalar(db, 'select public.request_promotion_refresh()')), 1);
      assert.equal(Number(await scalar(db, 'select public.request_promotion_refresh()')), 1, 'มีคำขอค้างอยู่ → คืนคำขอเดิม');
    });
    await as(db, 'service_role', () => db.query("select public.complete_promotion_refresh(1, 'อ่าน MSSQL ไม่สำเร็จ')"));
    let s = await status(db);
    assert.equal(Number(s.completed_request_id), 1);
    assert.equal(s.last_request_error, 'อ่าน MSSQL ไม่สำเร็จ');
    assert.equal(s.last_error, 'อ่าน MSSQL ไม่สำเร็จ');
    await as(db, 'anon', async () => assert.equal(await scalar(db, 'select public.request_promotion_refresh()'), null, 'ห่างกันไม่ถึง 10 วินาที'));
    await db.exec("update public.promotion_sync set refresh_requested_at = now() - interval '11 seconds' where id = 1");
    await as(db, 'anon', async () => assert.equal(Number(await scalar(db, 'select public.request_promotion_refresh()')), 2));

    const t = await todayOf(db);
    await as(db, 'service_role', async () => {
      assert.equal(await scalar(db, 'select public.claim_promotion_scheduled_run($1::date)', [t]), true);
      assert.equal(await scalar(db, 'select public.claim_promotion_scheduled_run($1::date)', [t]), false, 'รอบเดียวกันจองซ้ำไม่ได้ (Agent เปิดซ้ำ/รีสตาร์ท)');
      assert.equal(await scalar(db, 'select public.claim_promotion_scheduled_run($1::date)', [addDays(t, -1)]), false, 'วันอื่นจองไม่ได้');
    });
    // ซิงค์สำเร็จปิดคำขอและล้างข้อความผิดพลาดในธุรกรรมเดียวกัน
    await as(db, 'service_role', () => syncRows(db, [row({ end_date: '2099-12-31' })], { request: 2 }));
    s = await status(db);
    assert.equal(Number(s.completed_request_id), 2);
    assert.equal(s.last_error, null);
  } finally { await db.close(); }
});

test('วินัยของ SQL: DELETE/UPDATE ทุกคำสั่งมี WHERE (PGlite ไม่มี safeupdate จึงตรวจจากข้อความ) · รหัสโปรไฟล์ใน CHECK ตรงกับ auth.ts', async () => {
  const code = setupSql.replace(/--[^\n]*/g, ' ');
  for (const m of code.matchAll(/\bdelete\s+from\b[^;]*;/gi)) assert.match(m[0], /\bwhere\b/i, `DELETE ไม่มี WHERE: ${m[0].slice(0, 80)}`);
  for (const m of code.matchAll(/\bupdate\s+[\w.]+\s+(?:as\s+\w+\s+)?set\b[^;]*;/gi)) assert.match(m[0], /\bwhere\b/i, `UPDATE ไม่มี WHERE: ${m[0].slice(0, 80)}`);
  const profiles = [...authTs.matchAll(/\{\s*id:\s*'([A-Z_]+)'/g)].map(m => m[1]).sort();
  assert.equal(profiles.length, 6);
  const db = await createDb();
  try {
    const def = (await one(db, "select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'promotion_seen_profile_id_check'")).d;
    assert.deepEqual([...def.matchAll(/'([A-Z_]+)'/g)].map(m => m[1]).sort(), profiles);
  } finally { await db.close(); }
});
