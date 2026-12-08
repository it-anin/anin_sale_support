import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

// ทดสอบ return-round-setup.sql บน PostgreSQL จำลอง (PGlite) — ไม่ต่อ Supabase จริง
// ไฟล์ SQL สร้าง 2 ตารางที่รูปแบบเหมือนกันทุกประการ:
//   return_rounds  = รอบรถกลับ   (ตารางเดิม)
//   picking_rounds = รอบจัดสินค้า (เพิ่ม 2026-12-08 — วันเดียวกันมีได้ทั้งสองรอบ)
const setupSql = readFileSync(new URL('./return-round-setup.sql', import.meta.url), 'utf8');

const TABLES = [
  { table: 'return_rounds', label: 'รอบรถกลับ', read: 'public read return rounds', write: 'public write return rounds', touch: 'return_rounds_touch' },
  { table: 'picking_rounds', label: 'รอบจัดสินค้า', read: 'public read picking rounds', write: 'public write picking rounds', touch: 'picking_rounds_touch' },
];

/** ฉบับเก่าของไฟล์ SQL (ก่อน 2026-12-08: มีแต่ return_rounds) — จำลองโปรเจ็กต์ที่ผู้ใช้รันไว้แล้วและมีข้อมูลจริงอยู่ในตาราง
 *  ใช้ทดสอบเส้นทางอัปเกรด: รันไฟล์ใหม่ทับแล้วข้อมูลเดิมต้องไม่หาย */
const LEGACY_SQL = `
  create table public.return_rounds (
    round_date date primary key,
    note       text not null default '' check (char_length(note) <= 200),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  create function public.return_rounds_touch() returns trigger language plpgsql set search_path = '' as $$
  begin new.updated_at := now(); return new; end; $$;
  create trigger return_rounds_touch before update on public.return_rounds
    for each row execute function public.return_rounds_touch();
  alter table public.return_rounds enable row level security;
  create policy "public read return rounds" on public.return_rounds for select to anon, authenticated using (true);
  create policy "public write return rounds" on public.return_rounds for all to anon, authenticated using (true) with check (true);
  grant select, insert, update, delete on public.return_rounds to anon, authenticated;
  grant all on public.return_rounds to service_role;
`;

/** จำลอง Supabase: role 3 ตัว + publication realtime
 *  defaultGrants=true  → เหมือนโปรเจ็กต์เดิมที่แจกสิทธิ์ให้ตารางใหม่อัตโนมัติ
 *  defaultGrants=false → โปรเจ็กต์ที่ไม่แจก: ไฟล์ SQL ต้องให้สิทธิ์เองจนใช้งานได้
 *  beforeSetup         → ฟังก์ชันที่รันก่อนไฟล์ SQL (ใช้ติดตั้งฉบับเก่า/ใส่ข้อมูลเดิม) */
async function createDb({ defaultGrants = true, beforeSetup } = {}) {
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
  if (beforeSetup) await beforeSetup(db);
  await db.exec(setupSql);
  return db;
}
const as = async (db, role, fn) => { await db.exec(`set role ${role}`); try { return await fn(); } finally { await db.exec('reset role'); } };
const scalar = async (db, sql, params) => Object.values((await db.query(sql, params)).rows[0])[0];
const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];
const dates = async (db, table) => (await db.query(`select to_char(round_date, 'YYYY-MM-DD') as d from public.${table} order by round_date`)).rows.map(r => r.d);

for (const { table, label, read, write, touch } of TABLES) {
  test(`[${table}] ${label}: รันไฟล์ซ้ำได้ ข้อมูลเดิมไม่หาย · เปิด RLS · มี policy อ่าน/เขียน · trigger ตัวเดียวของตารางตัวเอง`, async () => {
    const db = await createDb();
    try {
      await db.query(`insert into public.${table} (round_date, note) values ('2026-12-10', 'ของคืนจาก KKL')`);
      await db.exec(setupSql); // รอบที่ 2
      await db.exec(setupSql); // รอบที่ 3 — trigger/policy ต้องถูกสร้างใหม่ได้ไม่ซ้ำซ้อน
      assert.deepEqual(await dates(db, table), ['2026-12-10']);
      assert.equal(await scalar(db, `select note from public.${table} where round_date = '2026-12-10'`), 'ของคืนจาก KKL');
      assert.equal(await scalar(db, `select relrowsecurity from pg_class where oid = 'public.${table}'::regclass`), true);
      const policies = (await db.query("select policyname from pg_policies where tablename = $1 order by 1", [table])).rows.map(r => r.policyname);
      assert.deepEqual(policies, [read, write]);
      const triggers = (await db.query(
        `select p.proname from pg_trigger t join pg_proc p on p.oid = t.tgfoid
          where t.tgrelid = 'public.${table}'::regclass and not t.tgisinternal`)).rows.map(r => r.proname);
      assert.deepEqual(triggers, [touch], 'ต้องมี trigger เดียว และเรียกฟังก์ชันของตารางตัวเอง');
    } finally { await db.close(); }
  });

  test(`[${table}] ${label}: เก็บเฉพาะที่ตกลงไว้ — วันที่ + หมายเหตุ + เวลาสร้าง/แก้ (ห้ามเพิ่มเวลา/เส้นทาง/ทะเบียน/สถานะ โดยไม่ถามผู้ใช้)`, async () => {
    const db = await createDb();
    try {
      const cols = (await db.query("select column_name from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position", [table])).rows.map(r => r.column_name);
      assert.deepEqual(cols, ['round_date', 'note', 'created_at', 'updated_at'],
        'ผู้ใช้ตกลงให้เก็บแค่วันที่+หมายเหตุ — จะเพิ่มคอลัมน์ต้องถามผู้ใช้ก่อน (ดู docs/return-round.md)');
      assert.equal(await scalar(db, `select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.${table}'::regclass and contype = 'p'`), 'PRIMARY KEY (round_date)');
    } finally { await db.close(); }
  });

  test(`[${table}] ${label}: anon/authenticated อ่านและเขียนได้ (ทั้งแบบมี default privileges และแบบไม่มี — ไฟล์ SQL ให้สิทธิ์เอง)`, async () => {
    for (const defaultGrants of [true, false]) {
      const db = await createDb({ defaultGrants });
      try {
        for (const role of ['anon', 'authenticated']) {
          await as(db, role, async () => {
            await db.query(`insert into public.${table} (round_date, note) values ('2026-12-20', 'จาก ${role}')`);
            assert.equal(await scalar(db, `select note from public.${table} where round_date = '2026-12-20'`), 'จาก ' + role);
            await db.query(`update public.${table} set note = 'แก้แล้ว' where round_date = '2026-12-20'`);
            assert.equal((await db.query(`delete from public.${table} where round_date = '2026-12-20'`)).affectedRows, 1);
          });
        }
        assert.equal(await scalar(db, `select has_table_privilege('service_role', 'public.${table}', 'INSERT')`), true);
      } finally { await db.close(); }
    }
  });

  test(`[${table}] ${label}: หมายเหตุ — ค่าเริ่มต้นเป็นข้อความว่าง ไม่เป็น null · 200 ตัวอักษรได้ 201 ไม่ได้`, async () => {
    const db = await createDb();
    try {
      await db.query(`insert into public.${table} (round_date) values ('2026-12-01')`);
      assert.deepEqual(await one(db, `select note, note is null as is_null from public.${table} where round_date = '2026-12-01'`), { note: '', is_null: false });
      await assert.rejects(db.query(`insert into public.${table} (round_date, note) values ('2026-12-02', null)`), /null value/);
      await db.query(`insert into public.${table} (round_date, note) values ('2026-12-03', repeat('ก', 200))`);
      await assert.rejects(db.query(`insert into public.${table} (round_date, note) values ('2026-12-04', repeat('ก', 201))`), /violates check constraint/);
      // แก้หมายเหตุเดิมให้เกิน 200 ก็ต้องไม่ผ่านเช่นกัน
      await assert.rejects(db.query(`update public.${table} set note = repeat('ก', 201) where round_date = '2026-12-03'`), /violates check constraint/);
      assert.deepEqual(await dates(db, table), ['2026-12-01', '2026-12-03']);
    } finally { await db.close(); }
  });

  test(`[${table}] ${label}: 1 วัน 1 รอบ — เพิ่มซ้ำไม่ได้ · ย้ายไปวันที่มีรอบอยู่แล้วไม่ได้ (ข้อมูลทั้งสองวันไม่เปลี่ยน) · ย้ายไปวันว่างได้`, async () => {
    const db = await createDb();
    try {
      await db.query(`insert into public.${table} (round_date, note) values ('2026-12-10', 'A'), ('2026-12-12', 'B')`);
      await assert.rejects(db.query(`insert into public.${table} (round_date, note) values ('2026-12-10', 'ซ้ำ')`), /duplicate key value/);
      await assert.rejects(db.query(`update public.${table} set round_date = '2026-12-12' where round_date = '2026-12-10'`), /duplicate key value/);
      assert.deepEqual((await db.query(`select to_char(round_date, 'YYYY-MM-DD') as d, note from public.${table} order by 1`)).rows, [{ d: '2026-12-10', note: 'A' }, { d: '2026-12-12', note: 'B' }]);

      const before = await one(db, `select created_at from public.${table} where round_date = '2026-12-10'`);
      await db.query('select pg_sleep(0.05)');
      await db.query(`update public.${table} set round_date = '2026-12-15' where round_date = '2026-12-10'`);
      assert.deepEqual(await dates(db, table), ['2026-12-12', '2026-12-15']);
      const moved = await one(db, `select note, created_at, updated_at from public.${table} where round_date = '2026-12-15'`);
      assert.equal(moved.note, 'A', 'ย้ายวันแล้วหมายเหตุต้องตามไปด้วย');
      assert.equal(+moved.created_at, +before.created_at, 'created_at ไม่ขยับเมื่อย้ายวัน');
      assert.ok(moved.updated_at > moved.created_at, 'updated_at ต้องขยับด้วย trigger');
    } finally { await db.close(); }
  });

  test(`[${table}] ${label}: แก้หมายเหตุ/ลบแถวที่ไม่มีอยู่แล้ว = กระทบ 0 แถวโดยไม่ error (ฝั่งเว็บจึงต้องตรวจจำนวนแถวที่กระทบ ไม่ใช่ดูแค่ error)`, async () => {
    const db = await createDb();
    try {
      await as(db, 'anon', async () => {
        assert.equal((await db.query(`update public.${table} set note = 'x' where round_date = '2030-01-01'`)).affectedRows, 0);
        assert.equal((await db.query(`delete from public.${table} where round_date = '2030-01-01'`)).affectedRows, 0);
      });
    } finally { await db.close(); }
  });

  test(`[${table}] ${label}: โหลดรายเดือนด้วยช่วงปิด-เปิด [วันแรกของเดือน, วันแรกของเดือนถัดไป) — ครบทั้งเดือน ไม่รั่วเดือนข้างเคียง ข้ามปีได้`, async () => {
    const db = await createDb();
    try {
      await db.query(`insert into public.${table} (round_date) values
        ('2026-11-30'), ('2026-12-01'), ('2026-12-31'), ('2027-01-01'), ('2027-01-31'), ('2027-02-01')`);
      const month = async (from, to) => (await db.query(`select to_char(round_date, 'YYYY-MM-DD') as d from public.${table} where round_date >= $1 and round_date < $2 order by 1`, [from, to])).rows.map(r => r.d);
      assert.deepEqual(await month('2026-12-01', '2027-01-01'), ['2026-12-01', '2026-12-31']);
      assert.deepEqual(await month('2027-01-01', '2027-02-01'), ['2027-01-01', '2027-01-31']);
    } finally { await db.close(); }
  });
}

test('วันเดียวกันมีได้ทั้งรอบรถกลับและรอบจัดสินค้า (คนละตาราง คีย์หลักไม่ชนกัน) · แก้/ลบฝั่งหนึ่งไม่กระทบอีกฝั่ง', async () => {
  const db = await createDb();
  try {
    await as(db, 'anon', async () => {
      await db.query("insert into public.return_rounds (round_date, note) values ('2026-12-10', 'รถ KKL')");
      await db.query("insert into public.picking_rounds (round_date, note) values ('2026-12-10', 'จัดของ SSS')");
      assert.equal(await scalar(db, "select count(*)::int from public.return_rounds where round_date = '2026-12-10'"), 1);
      assert.equal(await scalar(db, "select count(*)::int from public.picking_rounds where round_date = '2026-12-10'"), 1);

      await db.query("update public.picking_rounds set note = 'จัดของ KKL' where round_date = '2026-12-10'");
      assert.equal(await scalar(db, "select note from public.return_rounds where round_date = '2026-12-10'"), 'รถ KKL', 'แก้รอบจัดสินค้าต้องไม่แตะรอบรถกลับ');
      assert.equal(await scalar(db, "select note from public.picking_rounds where round_date = '2026-12-10'"), 'จัดของ KKL');

      assert.equal((await db.query("delete from public.picking_rounds where round_date = '2026-12-10'")).affectedRows, 1);
      assert.equal(await scalar(db, "select count(*)::int from public.return_rounds where round_date = '2026-12-10'"), 1, 'ลบรอบจัดสินค้าต้องไม่ลบรอบรถกลับของวันเดียวกัน');

      // ย้ายวันของฝั่งหนึ่งไปทับวันที่อีกฝั่งมีอยู่ได้ — คนละตาราง ไม่ถือว่าซ้ำ
      await db.query("insert into public.picking_rounds (round_date) values ('2026-12-11')");
      await db.query("update public.picking_rounds set round_date = '2026-12-10' where round_date = '2026-12-11'");
      assert.deepEqual(await dates(db, 'picking_rounds'), ['2026-12-10']);
      assert.deepEqual(await dates(db, 'return_rounds'), ['2026-12-10']);
    });
  } finally { await db.close(); }
});

test('อัปเกรดจากฉบับเก่า (มีแต่ return_rounds ที่ใช้งานอยู่) — ข้อมูลเดิมครบ · เวลาสร้างไม่ขยับ · สร้าง picking_rounds เพิ่มโดยว่างเปล่าและใช้งานได้', async () => {
  let createdBefore;
  const db = await createDb({
    beforeSetup: async legacy => {
      await legacy.exec(LEGACY_SQL);
      await legacy.query("insert into public.return_rounds (round_date, note) values ('2026-12-10', 'ของเดิม'), ('2026-12-24', '')");
      createdBefore = await scalar(legacy, "select created_at from public.return_rounds where round_date = '2026-12-10'");
    },
  });
  try {
    assert.deepEqual(await dates(db, 'return_rounds'), ['2026-12-10', '2026-12-24'], 'รอบรถกลับเดิมต้องอยู่ครบ');
    assert.equal(await scalar(db, "select note from public.return_rounds where round_date = '2026-12-10'"), 'ของเดิม');
    assert.equal(+(await scalar(db, "select created_at from public.return_rounds where round_date = '2026-12-10'")), +createdBefore, 'การรันไฟล์ใหม่ทับต้องไม่แตะข้อมูลเดิม');
    assert.deepEqual(await dates(db, 'picking_rounds'), [], 'ตารางใหม่เริ่มว่าง');

    // นโยบายเดิมของ return_rounds ยังชุดเดิม (ไม่ซ้ำซ้อน/ไม่หาย) และตารางใหม่ใช้งานด้วยสิทธิ์ anon ได้เลย
    const policies = (await db.query("select policyname from pg_policies where tablename = 'return_rounds' order by 1")).rows.map(r => r.policyname);
    assert.deepEqual(policies, ['public read return rounds', 'public write return rounds']);
    await as(db, 'anon', async () => {
      await db.query("insert into public.picking_rounds (round_date, note) values ('2026-12-10', 'จัดของ')");
      assert.equal(await scalar(db, "select count(*)::int from public.picking_rounds"), 1);
      await db.query("update public.return_rounds set note = 'แก้รอบรถกลับเดิม' where round_date = '2026-12-10'");
      assert.equal(await scalar(db, "select note from public.return_rounds where round_date = '2026-12-10'"), 'แก้รอบรถกลับเดิม');
    });
  } finally { await db.close(); }
});

test('ฟังก์ชัน trigger ทั้งสองตัวตั้ง search_path ว่าง (กันฟังก์ชันถูกหลอกให้เรียกของใน schema อื่น) และแยกเป็นของใครของมัน', async () => {
  const db = await createDb();
  try {
    for (const { touch } of TABLES) {
      const cfg = await scalar(db, "select array_to_string(p.proconfig, ',') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1", [touch]);
      assert.match(String(cfg), /search_path=/, `${touch} ต้องตั้ง search_path`);
      assert.match(String(cfg), /search_path=("")?$/, `${touch} ต้องตั้ง search_path เป็นค่าว่าง`);
    }
  } finally { await db.close(); }
});

test('สั่ง PostgREST โหลด schema ใหม่ท้ายไฟล์ — ไม่งั้นรันเสร็จแล้วเว็บยังเจอ "ไม่พบตารางจัดสินค้า" ไปอีกพักหนึ่ง', () => {
  assert.match(setupSql, /notify\s+pgrst\s*,\s*'reload schema'\s*;/i);
});

test('ไม่เปิด Realtime: ทั้งสองตารางไม่อยู่ใน publication (ประหยัดโควต้า Realtime ของ Supabase Free)', async () => {
  const db = await createDb();
  try {
    const published = (await db.query("select tablename from pg_publication_tables where pubname = 'supabase_realtime'")).rows.map(r => r.tablename);
    for (const { table } of TABLES) assert.ok(!published.includes(table), `${table} ต้องไม่อยู่ใน publication`);
    assert.ok(!/alter publication/i.test(setupSql), 'ไฟล์ SQL ต้องไม่เพิ่มตารางเข้า publication');
  } finally { await db.close(); }
});
