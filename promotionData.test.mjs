import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformWithEsbuild } from 'vite';

// promotionData.ts import เฉพาะชนิด (import type) ซึ่ง esbuild ลบทิ้ง → โหลดผ่าน data: URL ได้
const tsPath = fileURLToPath(new URL('./promotionData.ts', import.meta.url));
const { code } = await transformWithEsbuild(readFileSync(tsPath, 'utf8'), tsPath, { loader: 'ts' });
const {
  loadPromotionItems, normalizePromotionItem, PROMOTION_COLUMNS, PROMOTION_COLUMNS_WITHOUT_FREE_ITEMS,
  PROMOTION_COLUMNS_WITHOUT_AMOUNT, PROMOTION_COLUMNS_WITHOUT_OPTIONS, PROMOTION_PAGE_SIZE,
} = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

const raw = (i, extra = {}) => ({
  sys_promotion_id: 1 + Math.floor(i / 500), sys_item_id: i, sys_unit_id: 9, promo_code: 'P', promo_name: 'โปร',
  beg_date: '2026-12-01', end_date: '2026-12-31', wizard_id: 23, result_type: 'F', priority_no: 1,
  opt_condition_value: 3, opt_discount_item: 4, condition_amount: 490,
  free_items: [{ sku: 'S00159', name: "BMs ACEROLA 15's", unit: 'กล่อง', qty: 1 }],
  sku: String(100000 + i), item_name: `สินค้า ${i}`, unit: 'แผง', buy_qty: 2, free_qty: 1, limit_qty: null,
  promo_price: 12, promo_text: null, every_day: true, all_branch: true, all_member: true,
  notify_at: '2026-12-01T00:00:00+00:00', barcode: String(8850000000000 + i), price: 15, ...extra,
});

// จำลอง PostgREST: กรอง gte, เรียงตามที่สั่ง, จำกัด 1,000 แถวต่อคำขอ (เหมือน max-rows ของ backend)
function fakeClient(rows, { failAt = null, missing = [] } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const call = { table, select: null, gte: [], orders: [], range: null };
      const query = {
        select(columns) { call.select = columns; return query; },
        gte(column, value) { call.gte.push([column, value]); return query; },
        order(column, options) { call.orders.push([column, options]); return query; },
        async range(from, to) {
          call.range = [from, to];
          calls.push(call);
          if (failAt !== null && calls.length === failAt) return { data: null, error: { message: 'timeout' } };
          const selected = call.select.split(',');
          const absent = selected.find(column => missing.includes(column));
          // PostgREST ตอบ 42703 เมื่อ select คอลัมน์ที่ view ไม่มี (view รุ่นก่อนรัน promotion-setup.sql ฉบับใหม่)
          if (absent) return { data: null, error: { code: '42703', message: `column v_promotion_items.${absent} does not exist` } };
          const filtered = rows.filter(row => call.gte.every(([column, value]) => row[column] >= value));
          // คืนเฉพาะคอลัมน์ที่ขอ (เหมือน PostgREST) — ไม่งั้นเทสถอยกลับจะผ่านเพราะข้อมูลเกินที่ไม่ได้ขอ
          const projected = filtered.map(row => Object.fromEntries(selected.map(column => [column, row[column]])));
          return { data: projected.slice(from, Math.min(to + 1, from + 1000)), error: null };
        },
      };
      return query;
    },
  };
}

test('แบ่งหน้าครบทุกแถว (2,350 แถว = 3 คำขอ) และส่งตัวกรอง/ลำดับที่ไม่ซ้ำตามที่ออกแบบ', async () => {
  const rows = Array.from({ length: 2350 }, (_, i) => raw(i));
  const client = fakeClient(rows);
  const items = await loadPromotionItems(client, '2026-12-10');
  assert.equal(items.length, 2350);
  assert.equal(client.calls.length, 3);
  assert.deepEqual(client.calls.map(call => call.range), [[0, 999], [1000, 1999], [2000, 2999]]);
  for (const call of client.calls) {
    assert.equal(call.table, 'v_promotion_items');
    assert.equal(call.select, PROMOTION_COLUMNS);
    assert.deepEqual(call.gte, [['end_date', '2026-12-10']], 'ดึงทุกแถวที่ยังไม่หมดอายุ (รวมโปรอนาคต) — กรองช่วงวันฝั่งเว็บ');
    assert.deepEqual(call.orders.map(([column]) => column),
      ['priority_no', 'sys_promotion_id', 'sku', 'sys_item_id', 'sys_unit_id'], 'ลำดับต้องไม่ซ้ำทุกแถว ไม่งั้นแบ่งหน้าแล้วแถวซ้ำ/หาย');
    assert.deepEqual(call.orders[0][1], { ascending: true, nullsFirst: false });
  }
});


test('ตัวเลือกของโปร จำนวนเงื่อนไข และสินค้าแถม: view ที่มีคอลัมน์ครบ → ขอครั้งเดียวด้วยชุดเต็ม และแถวมีค่าติดมา · ชุดเต็มต่างจากชุดเดิมเฉพาะ 4 คอลัมน์นี้', async () => {
  const client = fakeClient(Array.from({ length: 3 }, (_, i) => raw(i)));
  const items = await loadPromotionItems(client, '2026-12-10');
  assert.equal(client.calls.length, 1, 'ไม่ต้องถอยกลับเมื่อ view ใหม่แล้ว');
  assert.equal(client.calls[0].select, PROMOTION_COLUMNS);
  assert.deepEqual(items.map(item => [item.opt_condition_value, item.opt_discount_item, item.condition_amount, item.free_items]),
    Array(3).fill([3, 4, 490, [{ sku: 'S00159', name: "BMs ACEROLA 15's", unit: 'กล่อง', qty: 1 }]]));
  const base = PROMOTION_COLUMNS_WITHOUT_OPTIONS.split(',');
  assert.deepEqual(PROMOTION_COLUMNS.split(',').filter(column => !base.includes(column)), ['opt_condition_value', 'opt_discount_item', 'condition_amount', 'free_items']);
  assert.deepEqual(PROMOTION_COLUMNS_WITHOUT_FREE_ITEMS.split(',').filter(column => !base.includes(column)), ['opt_condition_value', 'opt_discount_item', 'condition_amount']);
  assert.deepEqual(PROMOTION_COLUMNS_WITHOUT_AMOUNT.split(',').filter(column => !base.includes(column)), ['opt_condition_value', 'opt_discount_item']);
  assert.equal(base.length + 4, PROMOTION_COLUMNS.split(',').length);
});

test('เว็บ deploy ก่อนรัน promotion-setup.sql: view ยังไม่มีคอลัมน์ใหม่เลย (42703) → ถอยกลับทีละชั้นจนถึงชุดเดิม โหลดรายการครบ ไม่พังทั้งหน้า', async () => {
  const rows = Array.from({ length: 1200 }, (_, i) => raw(i));
  const client = fakeClient(rows, { missing: ['opt_condition_value', 'opt_discount_item', 'condition_amount', 'free_items'] });
  const items = await loadPromotionItems(client, '2026-12-10');
  assert.equal(items.length, 1200, 'ได้รายการโปรครบทุกแถวแม้ไม่มีคอลัมน์ใหม่');
  assert.deepEqual(client.calls.map(call => call.select),
    [PROMOTION_COLUMNS, PROMOTION_COLUMNS_WITHOUT_FREE_ITEMS, PROMOTION_COLUMNS_WITHOUT_AMOUNT, PROMOTION_COLUMNS_WITHOUT_OPTIONS, PROMOTION_COLUMNS_WITHOUT_OPTIONS],
    'ชุดเต็มล้ม → ชุดไม่มีของแถมล้ม → ชุดไม่มีจำนวนล้ม → ชุดเดิมแบ่งหน้า (1,200 แถว = 2 หน้า) — ไม่วนซ้ำ');
  assert.deepEqual(client.calls.slice(3).map(call => call.range), [[0, 999], [1000, 1999]]);
  assert.ok(items.every(item => item.opt_condition_value === null && item.opt_discount_item === null && item.condition_amount === null && item.free_items === null));
  assert.equal(items[0].promo_price, 12, 'ข้อมูลอื่นครบ');
});

test('เว็บ deploy ก่อนรัน SQL รอบ free_items (มี condition_amount แล้วแต่ยังไม่มี free_items): ถอยกลับแค่ 1 ชั้น — บรรทัดเงื่อนไขและราคาไม่หาย', async () => {
  const client = fakeClient(Array.from({ length: 4 }, (_, i) => raw(i)), { missing: ['free_items'] });
  const items = await loadPromotionItems(client, '2026-12-10');
  assert.deepEqual(client.calls.map(call => call.select), [PROMOTION_COLUMNS, PROMOTION_COLUMNS_WITHOUT_FREE_ITEMS]);
  assert.deepEqual(items.map(item => [item.condition_amount, item.free_items]), Array(4).fill([490, null]));
});

test('รัน SQL รอบแรกแล้วแต่ยังไม่รันรอบสอง (มี opt_* ไม่มี condition_amount และไม่มี free_items): ถอยกลับแค่ชั้นที่ยังมี opt_* — บรรทัดเงื่อนไขยังอยู่', async () => {
  const client = fakeClient(Array.from({ length: 5 }, (_, i) => raw(i)), { missing: ['condition_amount', 'free_items'] });
  const items = await loadPromotionItems(client, '2026-12-10');
  assert.deepEqual(client.calls.map(call => call.select), [PROMOTION_COLUMNS, PROMOTION_COLUMNS_WITHOUT_FREE_ITEMS, PROMOTION_COLUMNS_WITHOUT_AMOUNT]);
  assert.equal(items.length, 5);
  assert.deepEqual(items.map(item => [item.opt_condition_value, item.opt_discount_item, item.condition_amount, item.free_items]), Array(5).fill([3, 4, null, null]));
});

test('ถอยกลับเฉพาะกรณีคอลัมน์ตัวเลือก/เงื่อนไข/ของแถมหาย: ข้อผิดพลาดอื่น (timeout) ไม่ถอยกลับ · คอลัมน์อื่นหายก็ล้มตามจริง ไม่วนซ้ำ', async () => {
  const timeout = fakeClient([raw(1)], { failAt: 1 });
  await assert.rejects(loadPromotionItems(timeout, '2026-12-10'), /โหลดรายการโปรโมชั่นไม่สำเร็จ: timeout/);
  assert.equal(timeout.calls.length, 1, 'timeout ไม่ใช่เรื่องคอลัมน์ → ไม่ยิงซ้ำด้วยชุดอื่น');
  const otherColumn = fakeClient([raw(1)], { missing: ['promo_price'] });
  await assert.rejects(loadPromotionItems(otherColumn, '2026-12-10'), /โหลดรายการโปรโมชั่นไม่สำเร็จ: column v_promotion_items\.promo_price does not exist/);
  assert.equal(otherColumn.calls.length, 4, 'ชุดเต็มล้ม → ถอยกลับทีละชั้น (3 ชั้น) → ชั้นสุดท้ายล้มอีก → รายงานข้อผิดพลาด (ไม่วน)');
});

test('พอดี 1,000 แถว: ต้องถามหน้าถัดไปอีกหนึ่งครั้งเพื่อยืนยันว่าหมดแล้ว · ไม่มีข้อมูล = อาร์เรย์ว่าง', async () => {
  const exactly = fakeClient(Array.from({ length: PROMOTION_PAGE_SIZE }, (_, i) => raw(i)));
  assert.equal((await loadPromotionItems(exactly, '2026-12-10')).length, 1000);
  assert.equal(exactly.calls.length, 2);
  const none = fakeClient([]);
  assert.deepEqual(await loadPromotionItems(none, '2026-12-10'), []);
  assert.equal(none.calls.length, 1);
});

test('โปรที่หมดอายุแล้ว (end_date < วันนี้) ไม่ถูกดึงมา', async () => {
  const client = fakeClient([raw(1, { end_date: '2026-12-09' }), raw(2, { end_date: '2026-12-10' }), raw(3, { end_date: '2026-12-11' })]);
  const items = await loadPromotionItems(client, '2026-12-10');
  assert.deepEqual(items.map(item => item.sys_item_id), [2, 3], 'วันสิ้นสุด = วันนี้ ยังต้องมา');
});

test('คำขอหน้าใดหน้าหนึ่งพัง = throw ข้อความไทย ไม่คืนข้อมูลบางส่วน (กันเว็บแสดงโปรไม่ครบแล้วหลอกว่าครบ)', async () => {
  const client = fakeClient(Array.from({ length: 2350 }, (_, i) => raw(i)), { failAt: 2 });
  await assert.rejects(loadPromotionItems(client, '2026-12-10'), /โหลดรายการโปรโมชั่นไม่สำเร็จ: timeout/);
});

test('แถวซ้ำข้ามหน้า (ข้อมูลขยับระหว่างโหลด) ถูกตัดซ้ำด้วยคีย์ — ไม่มี key ซ้ำใน React', async () => {
  const rows = Array.from({ length: 1100 }, (_, i) => raw(i));
  rows[1000] = { ...rows[5] }; // แถวหน้าที่ 2 ซ้ำกับแถวหน้าที่ 1
  const items = await loadPromotionItems(fakeClient(rows), '2026-12-10');
  const keys = items.map(item => `${item.sys_promotion_id}:${item.sys_item_id}:${item.sys_unit_id}`);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(items.length, 1099);
});

test('normalizePromotionItem: แปลงชนิดให้ตรง ตัดช่องว่าง ข้ามแถวที่ไม่มีรหัส/SKU/วันที่ · แปลง free_items อย่างปลอดภัย', () => {
  const item = normalizePromotionItem(raw(1, {
    sys_promotion_id: '7', promo_price: '49.50', price: '65.00', sku: '  100001 ', item_name: '  ชื่อ  ',
    beg_date: '2026-12-01T00:00:00', promo_text: '   ', unit: '', barcode: null, sys_unit_id: null, notify_at: '2026-12-01T00:00:00+07:00',
    free_items: [
      { sku: ' S00159 ', name: " BMs ACEROLA 15's ", unit: ' ', qty: '1' },
      { sku: null, name: ' ชุดของแถม ', unit: 'ชุด', qty: 0 },
      { sku: '  ', name: null, unit: 'ขวด', qty: 2 },
      'invalid',
    ],
  }));
  assert.equal(item.sys_promotion_id, 7);
  assert.equal(item.promo_price, 49.5);
  assert.equal(item.price, 65);
  assert.equal(item.sku, '100001');
  assert.equal(item.item_name, 'ชื่อ');
  assert.equal(item.beg_date, '2026-12-01');
  assert.equal(item.promo_text, null);
  assert.equal(item.unit, null);
  assert.equal(item.barcode, null);
  assert.equal(item.sys_unit_id, 0, 'หน่วยว่าง = 0 เหมือน Agent');
  assert.deepEqual(item.free_items, [
    { sku: 'S00159', name: "BMs ACEROLA 15's", unit: null, qty: 1 },
    { sku: null, name: 'ชุดของแถม', unit: 'ชุด', qty: null },
  ]);
  assert.equal(normalizePromotionItem(raw(1, { free_items: [] })).free_items, null);
  assert.equal(normalizePromotionItem(raw(1, { free_items: 'not-array' })).free_items, null);
  assert.equal(normalizePromotionItem(raw(1, { price: null })).price, null);
  assert.equal(normalizePromotionItem(raw(1, { promo_price: 0 })).promo_price, 0, 'ราคาโปร 0 เป็นค่าที่ใช้ได้');
  for (const bad of [{ sku: '   ' }, { sku: null }, { sys_promotion_id: null }, { sys_item_id: 'x' }, { beg_date: '1/12/2026' }, { end_date: null }]) {
    assert.equal(normalizePromotionItem(raw(1, bad)), null, JSON.stringify(bad));
  }
});

test('ธง every_day/all_branch/all_member: เฉพาะ boolean จริงเท่านั้น (ค่าอื่น = ไม่รู้)', () => {
  const item = normalizePromotionItem(raw(1, { every_day: 1, all_branch: 'true', all_member: false }));
  assert.equal(item.every_day, null);
  assert.equal(item.all_branch, null);
  assert.equal(item.all_member, false);
});

// ── สัญญาระหว่างเว็บกับ Supabase — ทดสอบกับ Supabase จริงไม่ได้ในนี้ จึงเทียบชื่อคอลัมน์/ฟังก์ชัน/พารามิเตอร์กับ promotion-setup.sql ตรง ๆ
//    (ถ้าฝั่งใดฝั่งหนึ่งเปลี่ยนชื่อ เว็บจะ 400 ตอนใช้งานจริงโดยเทสอื่นไม่เห็น) ──
const SQL = readFileSync(fileURLToPath(new URL('./promotion-setup.sql', import.meta.url)), 'utf8');

test('สัญญา: คอลัมน์ที่เว็บ select ตรงกับ view v_promotion_items ใน promotion-setup.sql เป๊ะ (ชุดเดียวกัน ไม่ขาด ไม่เกิน)', () => {
  const view = /create view public\.v_promotion_items[\s\S]*?\bselect\b([\s\S]*?)\bfrom public\.promotion_items i/.exec(SQL);
  assert.ok(view, 'ไม่พบนิยาม view');
  const viewColumns = view[1].split(',').map(part => part.trim().replace(/^[a-z]+\./, '')).filter(Boolean).sort();
  assert.deepEqual(PROMOTION_COLUMNS.split(',').sort(), viewColumns);
  const normalized = Object.keys(normalizePromotionItem({
    sys_promotion_id: 1, sys_item_id: 1, sku: 'A', beg_date: '2026-12-01', end_date: '2026-12-02',
  })).sort();
  assert.deepEqual(normalized, viewColumns, 'PromotionItem ที่แปลงแล้วต้องมีฟิลด์ครบตามคอลัมน์ของ view');
});

test('สัญญา: RPC ที่เว็บเรียก (ชื่อ + ชื่อพารามิเตอร์) มีอยู่จริงใน promotion-setup.sql และเปิดสิทธิ์ให้ anon', () => {
  const hook = readFileSync(fileURLToPath(new URL('./usePromotionSync.ts', import.meta.url)), 'utf8');
  const calls = [...hook.matchAll(/supabase\.rpc\('([a-z_]+)'(?:,\s*\{\s*([a-z_]+):)?/g)].map(match => ({ name: match[1], arg: match[2] ?? null }));
  assert.deepEqual(calls.map(call => call.name).sort(), ['mark_promotions_seen', 'promotion_unread_count', 'request_promotion_refresh']);
  for (const { name, arg } of calls) {
    const definition = new RegExp(`create or replace function public\\.${name}\\(([^)]*)\\)`).exec(SQL);
    assert.ok(definition, `${name}: ไม่มีใน SQL`);
    if (arg) assert.ok(new RegExp(`\\b${arg}\\b`).test(definition[1]), `${name}: พารามิเตอร์ ${arg} ไม่อยู่ใน (${definition[1]})`);
    else assert.equal(definition[1].trim(), '', `${name}: เว็บเรียกโดยไม่ส่งอาร์กิวเมนต์ แต่ SQL ต้องการ (${definition[1]})`);
    assert.match(SQL, new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to anon, authenticated;`), `${name}: ต้องเปิดสิทธิ์ให้ anon`);
  }
  // ตารางที่เว็บอ่านต้องเปิด select ให้ anon
  for (const table of ['promotion_sync', 'promotion_seen']) assert.match(SQL, new RegExp(`grant select on [^;]*public\\.${table}[^;]* to anon, authenticated;`), table);
  assert.match(SQL, /grant select on public\.v_promotion_items to anon, authenticated;/);
});
