import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

// ทดสอบ return-round-setup.sql บน PostgreSQL จำลอง (PGlite) — ไม่ต่อ Supabase จริง
const setupSql = readFileSync(new URL('./return-round-setup.sql', import.meta.url), 'utf8');

/** จำลอง Supabase: role 3 ตัว + publication realtime
 *  defaultGrants=true  → เหมือนโปรเจ็กต์เดิมที่แจกสิทธิ์ให้ตารางใหม่อัตโนมัติ
 *  defaultGrants=false → โปรเจ็กต์ที่ไม่แจก: ไฟล์ SQL ต้องให้สิทธิ์เองจนใช้งานได้ */
async function createDb({ defaultGrants = true } = {}) {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    create publication supabase_realtime;
  `);
  if (defaultGrants) {
    await db.exec(`
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    `);
  }
  await db.exec(setupSql);
  return db;
}
const as = async (db, role, fn) => { await db.exec(`set role ${role}`); try { return await fn(); } finally { await db.exec('reset role'); } };
const scalar = async (db, sql, params) => Object.values((await db.query(sql, params)).rows[0])[0];
const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];
const dates = async db => (await db.query("select to_char(round_date, 'YYYY-MM-DD') as d from public.return_rounds order by round_date")).rows.map(r => r.d);

test('รันไฟล์ซ้ำได้ ข้อมูลเดิมไม่หาย · เปิด RLS · มี policy อ่าน/เขียน', async () => {
  const db = await createDb();
  try {
    await db.query("insert into public.return_rounds (round_date, note) values ('2026-12-10', 'ของคืนจาก KKL')");
    await db.exec(setupSql); // รอบที่ 2
    await db.exec(setupSql); // รอบที่ 3 — trigger/policy ต้องถูกสร้างใหม่ได้ไม่ซ้ำซ้อน
    assert.deepEqual(await dates(db), ['2026-12-10']);
    assert.equal(await scalar(db, "select note from public.return_rounds where round_date = '2026-12-10'"), 'ของคืนจาก KKL');
    assert.equal(await scalar(db, "select relrowsecurity from pg_class where oid = 'public.return_rounds'::regclass"), true);
    const policies = (await db.query("select policyname from pg_policies where tablename = 'return_rounds' order by 1")).rows.map(r => r.policyname);
    assert.deepEqual(policies, ['public read return rounds', 'public write return rounds']);
    assert.equal(await scalar(db, "select count(*)::int from pg_trigger where tgrelid = 'public.return_rounds'::regclass and not tgisinternal"), 1);
  } finally { await db.close(); }
});

test('เก็บเฉพาะที่ตกลงไว้: วันที่ + หมายเหตุ + เวลาสร้าง/แก้ (ห้ามเพิ่มเวลา/เส้นทาง/ทะเบียน/สถานะ โดยไม่ถามผู้ใช้)', async () => {
  const db = await createDb();
  try {
    const cols = (await db.query("select column_name from information_schema.columns where table_schema = 'public' and table_name = 'return_rounds' order by ordinal_position")).rows.map(r => r.column_name);
    assert.deepEqual(cols, ['round_date', 'note', 'created_at', 'updated_at'],
      'ผู้ใช้ตกลงให้เก็บแค่วันที่+หมายเหตุ — จะเพิ่มคอลัมน์ต้องถามผู้ใช้ก่อน (ดู docs/return-round.md)');
    assert.equal(await scalar(db, "select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.return_rounds'::regclass and contype = 'p'"), 'PRIMARY KEY (round_date)');
  } finally { await db.close(); }
});

test('anon/authenticated อ่านและเขียนได้ (ทั้งแบบมี default privileges และแบบไม่มี — ไฟล์ SQL ให้สิทธิ์เอง)', async () => {
  for (const defaultGrants of [true, false]) {
    const db = await createDb({ defaultGrants });
    try {
      for (const role of ['anon', 'authenticated']) {
        await as(db, role, async () => {
          await db.query("insert into public.return_rounds (round_date, note) values ('2026-12-20', 'จาก " + role + "')");
          assert.equal(await scalar(db, "select note from public.return_rounds where round_date = '2026-12-20'"), 'จาก ' + role);
          await db.query("update public.return_rounds set note = 'แก้แล้ว' where round_date = '2026-12-20'");
          assert.equal((await db.query("delete from public.return_rounds where round_date = '2026-12-20'")).affectedRows, 1);
        });
      }
      assert.equal(await scalar(db, "select has_table_privilege('service_role', 'public.return_rounds', 'INSERT')"), true);
    } finally { await db.close(); }
  }
});

test('หมายเหตุ: ค่าเริ่มต้นเป็นข้อความว่าง ไม่เป็น null · 200 ตัวอักษรได้ 201 ไม่ได้', async () => {
  const db = await createDb();
  try {
    await db.query("insert into public.return_rounds (round_date) values ('2026-12-01')");
    assert.deepEqual(await one(db, "select note, note is null as is_null from public.return_rounds where round_date = '2026-12-01'"), { note: '', is_null: false });
    await assert.rejects(db.query("insert into public.return_rounds (round_date, note) values ('2026-12-02', null)"), /null value/);
    await db.query("insert into public.return_rounds (round_date, note) values ('2026-12-03', repeat('ก', 200))");
    await assert.rejects(db.query("insert into public.return_rounds (round_date, note) values ('2026-12-04', repeat('ก', 201))"), /violates check constraint/);
    // แก้หมายเหตุเดิมให้เกิน 200 ก็ต้องไม่ผ่านเช่นกัน
    await assert.rejects(db.query("update public.return_rounds set note = repeat('ก', 201) where round_date = '2026-12-03'"), /violates check constraint/);
    assert.deepEqual(await dates(db), ['2026-12-01', '2026-12-03']);
  } finally { await db.close(); }
});

test('1 วัน 1 รอบ: เพิ่มซ้ำไม่ได้ · ย้ายไปวันที่มีรอบอยู่แล้วไม่ได้ (ข้อมูลทั้งสองวันไม่เปลี่ยน) · ย้ายไปวันว่างได้', async () => {
  const db = await createDb();
  try {
    await db.query("insert into public.return_rounds (round_date, note) values ('2026-12-10', 'A'), ('2026-12-12', 'B')");
    await assert.rejects(db.query("insert into public.return_rounds (round_date, note) values ('2026-12-10', 'ซ้ำ')"), /duplicate key value/);
    await assert.rejects(db.query("update public.return_rounds set round_date = '2026-12-12' where round_date = '2026-12-10'"), /duplicate key value/);
    assert.deepEqual((await db.query("select to_char(round_date, 'YYYY-MM-DD') as d, note from public.return_rounds order by 1")).rows, [{ d: '2026-12-10', note: 'A' }, { d: '2026-12-12', note: 'B' }]);

    const before = await one(db, "select created_at from public.return_rounds where round_date = '2026-12-10'");
    await db.query('select pg_sleep(0.05)');
    await db.query("update public.return_rounds set round_date = '2026-12-15' where round_date = '2026-12-10'");
    assert.deepEqual(await dates(db), ['2026-12-12', '2026-12-15']);
    const moved = await one(db, "select note, created_at, updated_at from public.return_rounds where round_date = '2026-12-15'");
    assert.equal(moved.note, 'A', 'ย้ายวันแล้วหมายเหตุต้องตามไปด้วย');
    assert.equal(+moved.created_at, +before.created_at, 'created_at ไม่ขยับเมื่อย้ายวัน');
    assert.ok(moved.updated_at > moved.created_at, 'updated_at ต้องขยับด้วย trigger');
  } finally { await db.close(); }
});

test('แก้หมายเหตุ/ลบแถวที่ไม่มีอยู่แล้ว = กระทบ 0 แถวโดยไม่ error (ฝั่งเว็บจึงต้องตรวจจำนวนแถวที่กระทบ ไม่ใช่ดูแค่ error)', async () => {
  const db = await createDb();
  try {
    await as(db, 'anon', async () => {
      assert.equal((await db.query("update public.return_rounds set note = 'x' where round_date = '2030-01-01'")).affectedRows, 0);
      assert.equal((await db.query("delete from public.return_rounds where round_date = '2030-01-01'")).affectedRows, 0);
    });
  } finally { await db.close(); }
});

test('โหลดรายเดือนด้วยช่วงปิด-เปิด [วันแรกของเดือน, วันแรกของเดือนถัดไป) — ครบทั้งเดือน ไม่รั่วเดือนข้างเคียง ข้ามปีได้', async () => {
  const db = await createDb();
  try {
    await db.query(`insert into public.return_rounds (round_date) values
      ('2026-11-30'), ('2026-12-01'), ('2026-12-31'), ('2027-01-01'), ('2027-01-31'), ('2027-02-01')`);
    const month = async (from, to) => (await db.query("select to_char(round_date, 'YYYY-MM-DD') as d from public.return_rounds where round_date >= $1 and round_date < $2 order by 1", [from, to])).rows.map(r => r.d);
    assert.deepEqual(await month('2026-12-01', '2027-01-01'), ['2026-12-01', '2026-12-31']);
    assert.deepEqual(await month('2027-01-01', '2027-02-01'), ['2027-01-01', '2027-01-31']);
  } finally { await db.close(); }
});

test('ไม่เปิด Realtime: ตารางนี้ไม่อยู่ใน publication (ประหยัดโควต้า Realtime ของ Supabase Free)', async () => {
  const db = await createDb();
  try {
    const published = (await db.query("select tablename from pg_publication_tables where pubname = 'supabase_realtime'")).rows.map(r => r.tablename);
    assert.ok(!published.includes('return_rounds'));
    assert.ok(!/alter publication/i.test(setupSql), 'ไฟล์ SQL ต้องไม่เพิ่มตารางเข้า publication');
  } finally { await db.close(); }
});
