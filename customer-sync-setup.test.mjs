import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const setupSql = readFileSync(new URL('./customer-history-sync-setup.sql', import.meta.url), 'utf8');

async function createDb() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    create publication supabase_realtime;
  `);
  return db;
}

const row = async (db, query, params) => (await db.query(query, params)).rows[0];
const asRole = async (db, role, fn) => {
  await db.exec(`set role ${role}`);
  try { return await fn(); } finally { await db.exec('reset role'); }
};
const pause = () => new Promise(done => setTimeout(done, 10));

test('ติดตั้งบนตาราง customer_history เดิมได้โดยไม่ลบข้อมูล/ID เดิม และรันซ้ำได้ปลอดภัย', async () => {
  const db = await createDb();
  try {
    await db.exec(`
      create table public.customer_history (
        id bigserial primary key,
        purchase_date timestamp,
        phone text,
        first_name text,
        last_name text,
        sku text,
        product_name text,
        dedupe_key text not null,
        uploaded_at timestamptz not null default now()
      );
      create unique index customer_history_dedupe_key_uidx on public.customer_history (dedupe_key);
      insert into public.customer_history (purchase_date, phone, first_name, last_name, sku, product_name, dedupe_key)
        values ('2026-12-01T10:00:00', '0812345678', 'สมชาย', 'ใจดี', '100001', 'พารา 500', 'p10:0812345678s6:100001');
    `);
    const before = await row(db, 'select * from public.customer_history');
    await db.exec(setupSql);
    await db.exec(setupSql);
    assert.deepEqual(await row(db, 'select * from public.customer_history'), before);
    const sync = await row(db, 'select * from public.customer_history_sync where id = 1');
    assert.equal(sync.sync_version, 1);
    assert.ok(sync.latest_purchase_date);

    for (const role of ['anon', 'authenticated']) {
      await asRole(db, role, async () => {
        assert.equal((await row(db, 'select count(*)::int as n from public.customer_history')).n, 1);
        assert.equal((await row(db, 'select id from public.customer_history_sync where id = 1')).id, 1);
        await assert.rejects(db.query("insert into public.customer_history (dedupe_key) values ('x')"), /permission denied/);
        await assert.rejects(db.query("update public.customer_history set phone = '099'"), /permission denied/);
        await assert.rejects(db.query('update public.customer_history_sync set data_hash = null'), /permission denied/);
        await assert.rejects(db.query("select public.mark_customer_history_unchanged('h')"), /permission denied/);
        await assert.rejects(db.query("select public.sync_customer_history_batch('[]'::jsonb)"), /permission denied/);
        await assert.rejects(db.query("select public.complete_customer_history_sync('h', 0, null, false)"), /permission denied/);
        await assert.rejects(db.query("select public.report_customer_history_sync_error('x')"), /permission denied/);
      });
    }

    const pub = (await db.query("select tablename from pg_publication_tables where pubname = 'supabase_realtime'")).rows;
    assert.deepEqual(pub.map(r => r.tablename), ['customer_history_sync']);
  } finally {
    await db.close();
  }
});

test('หยุดติดตั้งทันทีเมื่อตารางเดิมยังไม่มี dedupe_key', async () => {
  const db = await createDb();
  try {
    await db.exec('create table public.customer_history (id bigserial primary key, purchase_date timestamp, phone text);');
    await assert.rejects(db.exec(setupSql), /customer-history-incremental-migration\.sql/);
  } finally {
    await db.close();
  }
});

test('sync_customer_history_batch เพิ่มเฉพาะของใหม่/ใหม่กว่า/แก้ในวันเดียวกัน และคงแถวเดิมเมื่อไม่มีการเปลี่ยน', async () => {
  const db = await createDb();
  try {
    await db.exec(setupSql);
    const baseItem = {
      purchase_date: '2026-12-01T10:00:00',
      phone: '0812345678',
      first_name: 'สมชาย',
      last_name: 'ใจดี',
      sku: '100001',
      product_name: 'ยาเอ',
      dedupe_key: 'p10:0812345678s6:100001',
    };

    await asRole(db, 'service_role', async () => {
      assert.equal((await row(db, 'select public.sync_customer_history_batch($1::jsonb) as n', [JSON.stringify([baseItem])])).n, 1);
      await db.query("select public.complete_customer_history_sync('h1', 1, '2026-12-01T10:00:00'::timestamp, true)");
      const firstRow = await row(db, 'select id, uploaded_at::text from public.customer_history');
      const firstSync = await row(db, 'select * from public.customer_history_sync where id = 1');
      await pause();

      // ส่งข้อมูลเดิมและข้อมูลเก่ากว่า → written ต้องเป็น 0 และ last_success_at ต้องไม่ขยับ
      const older = { ...baseItem, purchase_date: '2026-11-30T10:00:00', product_name: 'ชื่อเก่า' };
      assert.equal((await row(db, 'select public.sync_customer_history_batch($1::jsonb) as n', [JSON.stringify([baseItem])])).n, 0);
      assert.equal((await row(db, 'select public.sync_customer_history_batch($1::jsonb) as n', [JSON.stringify([older])])).n, 0);
      await db.query("select public.complete_customer_history_sync('h2', 1, '2026-12-01T10:00:00'::timestamp, false)");
      assert.deepEqual(await row(db, 'select id, uploaded_at::text from public.customer_history'), firstRow);
      const afterUnchanged = await row(db, 'select * from public.customer_history_sync where id = 1');
      assert.equal(String(afterUnchanged.last_success_at), String(firstSync.last_success_at));
      assert(afterUnchanged.last_checked_at > firstSync.last_checked_at);

      // แก้ไขชื่อสินค้าในวันเดียวกัน → ต้องอัปเดต (written = 1)
      const sameDayFix = { ...baseItem, product_name: 'ยาเอ (สูตรใหม่)' };
      assert.equal((await row(db, 'select public.sync_customer_history_batch($1::jsonb) as n', [JSON.stringify([sameDayFix])])).n, 1);
      assert.equal((await row(db, 'select product_name from public.customer_history where id = $1', [firstRow.id])).product_name, 'ยาเอ (สูตรใหม่)');

      // ซื้อใหม่วันที่ใหม่กว่า + ลูกค้าใหม่ → written = 2 และ last_success_at ต้องขยับ
      await pause();
      const newer = { ...baseItem, purchase_date: '2026-12-03T18:00:00' };
      const added = { ...baseItem, sku: '100002', product_name: 'ยาบี', dedupe_key: 'p10:0812345678s6:100002', purchase_date: '2026-12-03T19:00:00' };
      assert.equal((await row(db, 'select public.sync_customer_history_batch($1::jsonb) as n', [JSON.stringify([newer, added])])).n, 2);
      await db.query("select public.complete_customer_history_sync('h3', 2, '2026-12-03T19:00:00'::timestamp, true)");
      const afterChanged = await row(db, 'select * from public.customer_history_sync where id = 1');
      assert(afterChanged.last_success_at > firstSync.last_success_at);
      assert.equal((await row(db, 'select count(*)::int as n from public.customer_history')).n, 2);

      // mark_customer_history_unchanged ล้าง last_error เมื่อ hash ตรง
      await db.query("select public.report_customer_history_sync_error('ข้อผิดพลาดทดสอบ')");
      assert.equal((await row(db, "select public.mark_customer_history_unchanged('wrong') as ok")).ok, false);
      assert.equal((await row(db, "select public.mark_customer_history_unchanged('h3') as ok")).ok, true);
      assert.equal((await row(db, 'select last_error from public.customer_history_sync where id = 1')).last_error, null);

      // ปฏิเสธ batch ที่ข้อมูลไม่ครบหรือ dedupe_key ซ้ำในชุดเดียว
      for (const bad of [
        [{ ...baseItem, dedupe_key: '' }],
        [{ ...baseItem, purchase_date: null }],
        [{ ...baseItem, phone: '', first_name: '', last_name: '' }],
        [{ ...baseItem, sku: '', product_name: '' }],
        [baseItem, baseItem],
      ]) {
        await assert.rejects(db.query('select public.sync_customer_history_batch($1::jsonb)', [JSON.stringify(bad)]));
      }
    });
  } finally {
    await db.close();
  }
});

test('request_customer_history_refresh กันยิงถี่ (manual 10 วิ / auto 2 นาที) และทุก UPDATE ใน SQL มี WHERE', async () => {
  const code = setupSql.replace(/--[^\n]*/g, ' ');
  for (const m of code.matchAll(/\bdelete\s+from\b[^;]*;/gi)) assert.match(m[0], /\bwhere\b/i);
  for (const m of code.matchAll(/\bupdate\s+[\w.]+\s+(?:as\s+\w+\s+)?set\b[^;]*;/gi)) assert.match(m[0], /\bwhere\b/i);

  const db = await createDb();
  try {
    await db.exec(setupSql);
    await asRole(db, 'anon', async () => {
      assert.ok((await row(db, 'select public.request_customer_history_refresh(false) as t')).t);
      assert.equal((await row(db, 'select public.request_customer_history_refresh(false) as t')).t, null);
      assert.equal((await row(db, 'select public.request_customer_history_refresh(true) as t')).t, null);
    });
    await db.exec("update public.customer_history_sync set refresh_requested_at = now() - interval '15 seconds' where id = 1");
    await asRole(db, 'anon', async () => {
      assert.equal((await row(db, 'select public.request_customer_history_refresh(true) as t')).t, null);
      assert.ok((await row(db, 'select public.request_customer_history_refresh(false) as t')).t);
    });
    await db.exec("update public.customer_history_sync set refresh_requested_at = now() - interval '3 minutes' where id = 1");
    await asRole(db, 'anon', async () => {
      assert.ok((await row(db, 'select public.request_customer_history_refresh(true) as t')).t);
    });
  } finally {
    await db.close();
  }
});

test('customer-history-sync-setup.sql สร้างดัชนีค้นหา phone pattern และ pg_trgm GIN เมื่อ Postgres มี extension', async () => {
  const { pg_trgm } = await import('@electric-sql/pglite/contrib/pg_trgm');
  const db = new PGlite({ extensions: { pg_trgm } });
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      grant usage on schema public to anon, authenticated, service_role;
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
      alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
      create publication supabase_realtime;
    `);
    await db.exec(setupSql);
    await db.exec(`
      insert into public.customer_history (purchase_date, phone, first_name, last_name, sku, product_name, dedupe_key)
      select timestamp '2026-01-01' + (g || ' minutes')::interval,
             lpad(((g % 5000) + 800000000)::text, 10, '0'),
             'ลูกค้า' || g, 'นามสกุล' || g, '100001', 'ยาเอ', 'k' || g
        from generate_series(1, 3000) g;
      insert into public.customer_history (purchase_date, phone, first_name, last_name, sku, product_name, dedupe_key)
      values ('2026-12-04T13:25:01', '0642395559', 'ทิตยา', 'พุฒิประเสริฐกุล', '700479', 'Opsar', 'target_row');
      analyze public.customer_history;
    `);
    const indexes = (await db.query(
      "select indexname from pg_indexes where schemaname = 'public' and tablename = 'customer_history'",
    )).rows.map(r => r.indexname);
    for (const expected of [
      'customer_history_phone_pattern_idx',
      'customer_history_phone_trgm_idx',
      'customer_history_first_name_trgm_idx',
      'customer_history_last_name_trgm_idx',
    ]) {
      assert.ok(indexes.includes(expected), `missing index ${expected}`);
    }
    for (const role of ['anon', 'authenticated']) {
      await asRole(db, role, async () => {
        const byPhone = (await db.query("select * from public.search_customer_history('0642395559')")).rows;
        assert.equal(byPhone.length, 1);
        assert.equal(byPhone[0].sku, '700479');
        assert.equal((await db.query("select * from public.search_customer_history('5559')")).rows.length, 1);
        assert.equal((await db.query("select * from public.search_customer_history('ทิตยา')")).rows.length, 1);
        assert.equal((await db.query("select * from public.search_customer_history('ทิตยา  พุฒิประเสริฐกุล')")).rows.length, 1);
        assert.equal((await db.query("select * from public.search_customer_history('ลู')")).rows.length, 1000);
        assert.equal((await db.query("select * from public.search_customer_history('   ')")).rows.length, 0);
      });
    }
    const plan = (await asRole(db, 'anon', () => db.query(
      "explain with filtered as materialized (select ch.purchase_date, ch.phone, ch.first_name, ch.last_name, ch.sku, ch.product_name from public.customer_history ch where ch.first_name ilike '%0642395559%' or ch.last_name ilike '%0642395559%' or ch.phone ilike '%0642395559%') select * from filtered order by purchase_date desc nulls last limit 1000",
    ))).rows.map(r => r['QUERY PLAN']).join('\n');
    assert.match(plan, /customer_history_.*_trgm_idx/);
  } finally {
    await db.close();
  }
});
