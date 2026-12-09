import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformWithEsbuild } from 'vite';

// returnRoundData.ts import เฉพาะชนิด (import type) ซึ่ง esbuild ลบทิ้ง → โหลดผ่าน data: URL ได้ ไม่ต้องมี .env ของ Supabase
const tsPath = fileURLToPath(new URL('./returnRoundData.ts', import.meta.url));
const dataSource = readFileSync(tsPath, 'utf8');
const { code } = await transformWithEsbuild(dataSource, tsPath, { loader: 'ts' });
const D = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

// returnRounds.ts (ตรรกะบริสุทธิ์ ไม่ import อะไร) — โหลดมาเทียบชื่อรอบ/ชนิดรอบกับสำเนาในชั้นข้อมูล
const logicPath = fileURLToPath(new URL('./returnRounds.ts', import.meta.url));
const { code: logicCode } = await transformWithEsbuild(readFileSync(logicPath, 'utf8'), logicPath, { loader: 'ts' });
const R = await import(`data:text/javascript;base64,${Buffer.from(logicCode).toString('base64')}`);

/**
 * client จำลองที่ทำตัวเหมือน PostgREST ในจุดที่เคยกัดโปรเจกต์นี้:
 *  - builder เป็น thenable: คำสั่ง "ไม่ถูกส่ง" จนกว่าจะมีคน await (เหมือน `void supabase.from(...)` ที่ไม่เคยวิ่งจริง)
 *  - insert/update/delete ที่ไม่ต่อ .select() คืน data = null (return=minimal) — ต้องต่อ .select() ถึงรู้ว่าแถวไหนถูกแก้
 *  - แก้/ลบที่ไม่ตรงแถวไหนเลย "ไม่ใช่ error" (สำเร็จ 0 แถว)
 *  - คีย์หลัก = round_date ชนกัน → 23505 · หมายเหตุ > 200 → 23514 (เหมือน CHECK ใน return-round-setup.sql)
 *  - มี 2 ตารางแยกกัน (return_rounds = รอบรถกลับ, picking_rounds = รอบจัดสินค้า) คีย์หลักของแต่ละตารางไม่ปนกัน
 *    ชื่อตารางที่ไม่รู้จัก = PGRST205 เหมือน PostgREST
 *
 * ตัวเลือก: rows = แถวของ return_rounds · pickingRows = แถวของ picking_rounds
 *  missingTable = true (ทุกตารางไม่มี) หรือรายชื่อตารางที่ไม่มี เช่น ['picking_rounds'] (เคยรัน SQL ฉบับเก่า)
 *  failWith / throwWith = ทำให้ล้มเหลว · only = ล้มเฉพาะตารางนี้ (ไม่ใส่ = ทุกตาราง)
 */
function createFakeClient({ rows = [], pickingRows = [], missingTable = false, failWith = null, throwWith = null, only = null } = {}) {
  // ค่าของแต่ละแถวเก็บเฉพาะ { note } — วันที่คือกุญแจของ Map (เหมือนคีย์หลักในตาราง) ไม่เก็บซ้ำในค่า
  const toMap = list => new Map(list.map(({ round_date, note = '' }) => [round_date, { note }]));
  const tables = { return_rounds: toMap(rows), picking_rounds: toMap(pickingRows) };
  const missing = missingTable === true ? new Set(Object.keys(tables)) : new Set(missingTable || []);
  const executed = [];
  const pgError = (code, message) => ({ data: null, error: { code, message, details: null, hint: null } });
  return {
    table: tables.return_rounds, // ทางลัดของเทสเดิม = รอบรถกลับ
    pickingTable: tables.picking_rounds,
    tables,
    executed,
    from(name) {
      const call = { name, op: 'select', columns: null, payload: null, filters: [], order: null, limit: null, returning: false };
      const known = Object.prototype.hasOwnProperty.call(tables, name);
      const table = known ? tables[name] : new Map();
      const targeted = only === null || only === name;
      const matches = row => call.filters.every(([kind, column, value]) => {
        if (kind === 'eq') return row[column] === value;
        if (kind === 'gte') return row[column] >= value;
        return row[column] < value; // lt
      });
      const snapshot = () => [...table.entries()].map(([round_date, value]) => ({ round_date, ...value }));
      const project = list => list.map(row => (call.columns ? Object.fromEntries(call.columns.split(',').map(column => [column, row[column]])) : row));
      const execute = async () => {
        executed.push(call);
        if (throwWith && targeted) throw throwWith;
        if (!known || missing.has(name)) return pgError('PGRST205', `Could not find the table 'public.${name}' in the schema cache`);
        if (failWith && targeted) return { data: null, error: failWith };
        if (call.op === 'select') {
          let list = snapshot().filter(matches);
          if (call.order) list = list.sort((a, b) => (a[call.order[0]] < b[call.order[0]] ? -1 : 1) * (call.order[1]?.ascending === false ? -1 : 1));
          if (call.limit != null) list = list.slice(0, call.limit);
          return { data: project(list), error: null };
        }
        if (call.op === 'insert') {
          const { round_date, note = '' } = call.payload;
          if (note.length > 200) return pgError('23514', `new row for relation "${name}" violates check constraint "${name}_note_check"`);
          if (table.has(round_date)) return pgError('23505', `duplicate key value violates unique constraint "${name}_pkey"`);
          table.set(round_date, { note });
          return { data: call.returning ? project([{ round_date, note }]) : null, error: null };
        }
        if (call.op === 'update') {
          const hit = snapshot().filter(matches);
          if (typeof call.payload.note === 'string' && call.payload.note.length > 200) return pgError('23514', `violates check constraint "${name}_note_check"`);
          const targetDate = call.payload.round_date;
          if (hit.length && targetDate !== undefined && table.has(targetDate)) return pgError('23505', `duplicate key value violates unique constraint "${name}_pkey"`);
          const changed = [];
          for (const row of hit) {
            const next = { note: call.payload.note ?? row.note };
            table.delete(row.round_date);
            table.set(targetDate ?? row.round_date, next);
            changed.push({ round_date: targetDate ?? row.round_date, ...next });
          }
          return { data: call.returning ? project(changed) : null, error: null };
        }
        const hit = snapshot().filter(matches);
        for (const row of hit) table.delete(row.round_date);
        return { data: call.returning ? project(hit) : null, error: null };
      };
      const builder = {
        select(columns) { call.columns = columns; if (call.op !== 'select') call.returning = true; return builder; },
        insert(payload) { call.op = 'insert'; call.payload = payload; return builder; },
        update(payload) { call.op = 'update'; call.payload = payload; return builder; },
        delete() { call.op = 'delete'; return builder; },
        eq(column, value) { call.filters.push(['eq', column, value]); return builder; },
        gte(column, value) { call.filters.push(['gte', column, value]); return builder; },
        lt(column, value) { call.filters.push(['lt', column, value]); return builder; },
        order(column, options) { call.order = [column, options]; return builder; },
        limit(count) { call.limit = count; return builder; },
        then(resolve, reject) { return execute().then(resolve, reject); },
      };
      return builder;
    },
  };
}

const kindOf = expected => error => {
  assert.equal(error.name, 'ReturnRoundError');
  assert.equal(error.kind, expected, `kind ต้องเป็น ${expected} แต่ได้ ${error.kind}: ${error.message}`);
  return true;
};
/** ข้อความของ error ที่คำสั่งนั้นโยนออกมา — ถ้าคำสั่งสำเร็จ (ที่ควรล้ม) เทสล้มทันที */
const messageOf = async promise => {
  try { await promise; } catch (error) { return error.message; }
  throw new Error('คำสั่งนี้ควรล้มเหลว แต่สำเร็จ');
};

test('โหลดช่วง [from, to): วันสุดท้ายของเดือนนับ วันแรกของเดือนถัดไปไม่นับ · เรียงตามวัน · ขอเฉพาะ 2 คอลัมน์', async () => {
  const client = createFakeClient({
    rows: [
      { round_date: '2026-12-31', note: 'ปลายเดือน' },
      { round_date: '2026-12-08', note: 'ฝากของ SSS' },
      { round_date: '2027-01-01', note: 'เดือนหน้า' },
      { round_date: '2026-11-30', note: 'เดือนก่อน' },
    ],
  });
  const rows = await D.loadRoundsBetween(client, '2026-12-01', '2027-01-01');
  assert.deepEqual(rows, [{ round_date: '2026-12-08', note: 'ฝากของ SSS' }, { round_date: '2026-12-31', note: 'ปลายเดือน' }]);
  assert.equal(client.executed.length, 1);
  const call = client.executed[0];
  assert.equal(call.name, 'return_rounds');
  assert.equal(call.columns, 'round_date,note', 'ไม่ใช้ select(*) — payload เล็กและชัดเจน');
  assert.deepEqual(call.filters, [['gte', 'round_date', '2026-12-01'], ['lt', 'round_date', '2027-01-01']]);
  assert.deepEqual(call.order, ['round_date', { ascending: true }]);
});

test('โหลดช่วง: เดือนว่าง = [] · ข้อมูลแปลก (วันที่ผิดรูป, note ไม่ใช่ข้อความ) ไม่ทำให้ทั้งเดือนพัง', async () => {
  assert.deepEqual(await D.loadRoundsBetween(createFakeClient(), '2026-12-01', '2027-01-01'), []);
  const odd = { select() { return this; }, gte() { return this; }, lt() { return this; }, order() { return this; },
    then(resolve) { resolve({ data: [{ round_date: '2026-12-02T00:00:00', note: null }, { round_date: 'ไม่ใช่วันที่', note: 'x' }, null, { round_date: '2026-12-03', note: 'ok' }], error: null }); } };
  const rows = await D.loadRoundsBetween({ from: () => odd }, '2026-12-01', '2027-01-01');
  assert.deepEqual(rows, [{ round_date: '2026-12-02', note: '' }, { round_date: '2026-12-03', note: 'ok' }]);
  const nullData = { select() { return this; }, gte() { return this; }, lt() { return this; }, order() { return this; }, then(resolve) { resolve({ data: null, error: null }); } };
  assert.deepEqual(await D.loadRoundsBetween({ from: () => nullData }, '2026-12-01', '2027-01-01'), []);
});

test('loadRoundOn: ถามวันเดียวด้วย eq + limit(1) · ไม่มี = null', async () => {
  const client = createFakeClient({ rows: [{ round_date: '2026-12-08', note: 'วันนี้' }, { round_date: '2026-12-09', note: 'พรุ่งนี้' }] });
  assert.deepEqual(await D.loadRoundOn(client, '2026-12-08'), { round_date: '2026-12-08', note: 'วันนี้' });
  assert.equal(await D.loadRoundOn(client, '2026-12-10'), null);
  for (const call of client.executed) {
    assert.equal(call.limit, 1);
    assert.equal(call.filters[0][0], 'eq');
    assert.equal(call.columns, 'round_date,note');
  }
});

test('addRound: เพิ่มจริงใน "ตาราง" และคืนแถวที่เพิ่ม (ต้องต่อ .select() — ไม่งั้นได้ null)', async () => {
  const client = createFakeClient();
  const row = await D.addRound(client, '2026-12-10', 'ขากลับรับคืนสินค้า KKL');
  assert.deepEqual(row, { round_date: '2026-12-10', note: 'ขากลับรับคืนสินค้า KKL' });
  assert.deepEqual([...client.table.entries()], [['2026-12-10', { note: 'ขากลับรับคืนสินค้า KKL' }]]);
  assert.equal(client.executed[0].op, 'insert');
  assert.deepEqual(client.executed[0].payload, { round_date: '2026-12-10', note: 'ขากลับรับคืนสินค้า KKL' });
  assert.equal(client.executed[0].returning, true);
  assert.deepEqual(await D.addRound(client, '2026-12-11', ''), { round_date: '2026-12-11', note: '' }, 'หมายเหตุว่างเพิ่มได้');
});

test('addRound: วันซ้ำถูกปฏิเสธด้วยคีย์หลัก (duplicate) และข้อมูลเดิมไม่เปลี่ยน · หมายเหตุ 201 ตัว = invalid', async () => {
  const client = createFakeClient({ rows: [{ round_date: '2026-12-10', note: 'เดิม' }] });
  await assert.rejects(D.addRound(client, '2026-12-10', 'ใหม่'), kindOf('duplicate'));
  assert.deepEqual([...client.table.entries()], [['2026-12-10', { note: 'เดิม' }]]);
  await assert.rejects(D.addRound(client, '2026-12-11', 'ก'.repeat(201)), kindOf('invalid'));
  assert.equal(client.table.size, 1);
  assert.deepEqual(await D.addRound(client, '2026-12-11', 'ก'.repeat(200)), { round_date: '2026-12-11', note: 'ก'.repeat(200) });
});

test('updateRound (แก้หมายเหตุ): ส่งเฉพาะ note ไม่แตะวันที่ · คืนแถวใหม่', async () => {
  const client = createFakeClient({ rows: [{ round_date: '2026-12-10', note: 'เดิม' }] });
  const row = await D.updateRound(client, '2026-12-10', { date: '2026-12-10', note: 'แก้แล้ว' });
  assert.deepEqual(row, { round_date: '2026-12-10', note: 'แก้แล้ว' });
  assert.deepEqual(client.executed[0].payload, { note: 'แก้แล้ว' }, 'วันเดิม → ห้ามส่ง round_date (ไม่แตะคีย์หลักโดยไม่จำเป็น)');
  assert.deepEqual(client.executed[0].filters, [['eq', 'round_date', '2026-12-10']]);
  assert.equal(client.table.get('2026-12-10').note, 'แก้แล้ว');
});

test('updateRound (ย้ายวัน): ย้ายพร้อมหมายเหตุในคำสั่งเดียว · ย้ายไปวันที่มีรอบแล้ว = duplicate และของเดิมทั้งสองวันไม่เปลี่ยน', async () => {
  const client = createFakeClient({ rows: [{ round_date: '2026-12-10', note: 'A' }, { round_date: '2026-12-12', note: 'B' }] });
  await assert.rejects(D.updateRound(client, '2026-12-10', { date: '2026-12-12', note: 'A2' }), kindOf('duplicate'));
  assert.deepEqual([...client.table.entries()], [['2026-12-10', { note: 'A' }], ['2026-12-12', { note: 'B' }]]);

  const moved = await D.updateRound(client, '2026-12-10', { date: '2026-12-11', note: 'A2' });
  assert.deepEqual(moved, { round_date: '2026-12-11', note: 'A2' });
  assert.deepEqual(client.executed.at(-1).payload, { round_date: '2026-12-11', note: 'A2' });
  assert.deepEqual([...client.table.keys()].sort(), ['2026-12-11', '2026-12-12']);
  assert.equal(client.table.get('2026-12-12').note, 'B', 'วันอื่นไม่ถูกแตะ');
});

test('updateRound: รอบเดิมหายไปแล้ว (คนอื่นลบก่อน) = not-found ไม่ใช่ "บันทึกสำเร็จ" ปลอม · note 201 ตัว = invalid', async () => {
  const client = createFakeClient({ rows: [{ round_date: '2026-12-10', note: 'A' }] });
  await assert.rejects(D.updateRound(client, '2026-12-20', { date: '2026-12-20', note: 'x' }), kindOf('not-found'));
  await assert.rejects(D.updateRound(client, '2026-12-20', { date: '2026-12-21', note: 'x' }), kindOf('not-found'));
  assert.deepEqual([...client.table.keys()], ['2026-12-10'], 'ไม่มีแถวงอกจากการแก้แถวที่ไม่มี');
  await assert.rejects(D.updateRound(client, '2026-12-10', { date: '2026-12-10', note: 'ก'.repeat(201) }), kindOf('invalid'));
  assert.equal(client.table.get('2026-12-10').note, 'A');
});

test('deleteRound: ลบเฉพาะวันนั้น · ไม่พบแถว = not-found (ไม่เงียบ)', async () => {
  const client = createFakeClient({ rows: [{ round_date: '2026-12-10', note: 'A' }, { round_date: '2026-12-11', note: 'B' }] });
  assert.equal(await D.deleteRound(client, '2026-12-10'), undefined);
  assert.deepEqual([...client.table.keys()], ['2026-12-11']);
  assert.deepEqual(client.executed[0].filters, [['eq', 'round_date', '2026-12-10']], 'ต้องมีเงื่อนไขวัน — ห้ามลบทั้งตาราง');
  await assert.rejects(D.deleteRound(client, '2026-12-10'), kindOf('not-found'));
  assert.deepEqual([...client.table.keys()], ['2026-12-11']);
});

test('ตารางยังไม่ถูกติดตั้ง (PGRST205 / 42P01) → not-installed ทุกคำสั่ง พร้อมบอกให้รัน return-round-setup.sql', async () => {
  const client = createFakeClient({ missingTable: true });
  const checks = [
    D.loadRoundsBetween(client, '2026-12-01', '2027-01-01'),
    D.loadRoundOn(client, '2026-12-08'),
    D.addRound(client, '2026-12-08', ''),
    D.updateRound(client, '2026-12-08', { date: '2026-12-09', note: '' }),
    D.deleteRound(client, '2026-12-08'),
  ];
  for (const check of checks) await assert.rejects(check, error => kindOf('not-installed')(error) && error.message.includes('return-round-setup.sql'));
  await assert.rejects(D.loadRoundOn(createFakeClient({ failWith: { code: '42P01', message: 'relation "public.return_rounds" does not exist' } }), '2026-12-08'), kindOf('not-installed'));
});

test('จำแนกรหัสข้อผิดพลาด: unique/check/ข้อมูลผิดรูป/ไม่มีตาราง/ไม่มีสิทธิ์ และอื่น ๆ = failed', () => {
  const kind = code => D.classifyPgError(code === undefined ? undefined : { code });
  assert.equal(kind('23505'), 'duplicate');
  for (const code of ['23514', '22001', '22007', '22008', '22P02']) assert.equal(kind(code), 'invalid', code);
  for (const code of ['42P01', 'PGRST205']) assert.equal(kind(code), 'not-installed', code);
  assert.equal(kind('42501'), 'forbidden');
  for (const code of ['', '57014', 'PGRST301', '08006', undefined]) assert.equal(kind(code), 'failed', String(code));
  assert.equal(D.classifyPgError(null), 'failed');
  assert.equal(D.classifyPgError({ message: 'TypeError: Failed to fetch' }), 'failed');
});

test('ไม่มีสิทธิ์ (42501): forbidden — บอกให้รัน SQL ซ้ำ ไม่ใช่ "ลองใหม่"', async () => {
  const client = createFakeClient({ failWith: { code: '42501', message: 'new row violates row-level security policy for table "return_rounds"' } });
  await assert.rejects(D.addRound(client, '2026-12-08', ''), error => kindOf('forbidden')(error) && /return-round-setup\.sql/.test(error.message));
});

for (const kind of ['return', 'picking']) {
  test(`[${kind}] เน็ตหลุด/หมดเวลา: ทั้งแบบ error ที่คืนมาและแบบ throw → failed ข้อความกลางตามประเภทงาน · ไม่รั่วข้อความดิบ แต่เก็บไว้ที่ raw`, async () => {
    const secret = 'TypeError: Failed to fetch (https://secret-host.internal:5432/rest/v1/return_rounds)';
    for (const client of [createFakeClient({ failWith: { code: '', message: secret } }), createFakeClient({ throwWith: new TypeError(secret) })]) {
      await assert.rejects(D.loadRoundsBetween(client, '2026-12-01', '2027-01-01', kind), error => kindOf('failed')(error) && error.message.includes('โหลด') && !error.message.includes('secret-host'));
      await assert.rejects(D.addRound(client, '2026-12-08', '', kind), error => kindOf('failed')(error) && error.message.includes('บันทึก') && !error.message.includes('secret-host'));
      await assert.rejects(D.updateRound(client, '2026-12-08', { date: '2026-12-08', note: '' }, kind), error => kindOf('failed')(error) && error.message.includes('บันทึก'));
      await assert.rejects(D.deleteRound(client, '2026-12-08', kind), error => kindOf('failed')(error) && error.message.includes('ลบ') && !error.message.includes('secret-host'));
    }
    const client = createFakeClient({ failWith: { code: '57014', message: secret } });
    await assert.rejects(D.deleteRound(client, '2026-12-08', kind), error => {
      assert.equal(error.raw.message, secret, 'ของดิบเก็บไว้ดีบั๊ก');
      assert.ok(!error.message.includes('secret-host'), 'แต่ข้อความที่ผู้ใช้เห็นต้องไม่มี');
      return true;
    });
  });

  test(`[${kind}] ข้อความที่ผู้ใช้เห็นทุกชนิดเป็นภาษาไทยและไม่มีชื่อ constraint/ชื่อตารางภายใน`, async () => {
    const messages = new Set();
    for (const [code, message] of [['23505', 'duplicate key value violates unique constraint "return_rounds_pkey"'], ['23514', 'violates check constraint "picking_rounds_note_check"'], ['PGRST205', "Could not find the table 'public.picking_rounds'"], ['42501', 'permission denied for table return_rounds'], ['57014', 'canceling statement due to statement timeout']]) {
      await assert.rejects(D.addRound(createFakeClient({ failWith: { code, message } }), '2026-12-08', '', kind), error => { messages.add(error.message); return true; });
    }
    await assert.rejects(D.deleteRound(createFakeClient(), '2026-12-08', kind), error => { messages.add(error.message); return true; });
    assert.equal(messages.size, 6);
    for (const text of messages) {
      assert.match(text, /[฀-๿]/, 'ต้องมีภาษาไทย');
      assert.doesNotMatch(text, /(return|picking)_rounds|constraint|violates|permission denied|statement timeout|PGRST/i, text);
    }
  });
}

test('ทุกฟังก์ชันส่งคำสั่งจริง (await builder) — เทียบกับ `void supabase.from(...)` ที่ไม่เคยวิ่ง', async () => {
  const client = createFakeClient();
  await D.addRound(client, '2026-12-01', '');
  await D.updateRound(client, '2026-12-01', { date: '2026-12-02', note: 'n' });
  await D.loadRoundOn(client, '2026-12-02');
  await D.loadRoundsBetween(client, '2026-12-01', '2027-01-01');
  await D.deleteRound(client, '2026-12-02');
  assert.deepEqual(client.executed.map(call => call.op), ['insert', 'update', 'select', 'select', 'delete']);
  // และตัว fake เองต้อง "ไม่ส่ง" ถ้าไม่ await — พิสูจน์ว่าการ await คือสิ่งที่ทำให้คำสั่งวิ่ง (กันเทสผ่านเพราะ fake ส่งเองตั้งแต่สร้าง)
  const lazy = createFakeClient();
  lazy.from('return_rounds').insert({ round_date: '2026-12-01', note: '' }).select('round_date,note');
  assert.equal(lazy.executed.length, 0);
  assert.equal(lazy.table.size, 0);
});

// ───────── ชนิดรอบ: รอบรถกลับ (return_rounds) + รอบจัดสินค้า (picking_rounds) ─────────

test('ชนิดรอบ: ROUND_TABLES / ROUND_LABELS ในชั้นข้อมูลตรงกับ returnRounds.ts และชื่อตารางมีจริงใน return-round-setup.sql (ไฟล์นี้ import ค่าไม่ได้ จึงเก็บสำเนา — กันสองที่เพี้ยนกัน)', () => {
  assert.deepEqual({ ...D.ROUND_LABELS }, { ...R.ROUND_LABELS });
  assert.deepEqual(Object.keys(D.ROUND_TABLES).sort(), [...R.ROUND_KINDS].sort(), 'ทุกชนิดรอบต้องมีตาราง และไม่มีตารางเกิน');
  assert.deepEqual({ ...D.ROUND_TABLES }, { return: 'return_rounds', picking: 'picking_rounds' });
  assert.equal(D.RETURN_ROUND_TABLE, 'return_rounds');
  const sql = readFileSync(new URL('./return-round-setup.sql', import.meta.url), 'utf8');
  for (const name of Object.values(D.ROUND_TABLES)) assert.ok(sql.includes(`create table if not exists public.${name} (`), `${name} ต้องถูกสร้างใน return-round-setup.sql`);
});

test('ซอร์สชั้นข้อมูล: ทุกคำสั่งไปที่ตารางผ่าน tableOf(round) เท่านั้น — ชื่อตารางถูกเขียนตรง ๆ ที่เดียว (ROUND_TABLES) กันลืมส่งชนิดรอบแล้วไปแตะตารางผิด', () => {
  const sourceCode = dataSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.equal((sourceCode.match(/client\.from\(/g) ?? []).length, 5, 'loadRoundsBetween/loadRoundOn/addRound/updateRound/deleteRound อย่างละ 1');
  assert.equal((sourceCode.match(/client\.from\(tableOf\(round\)\)/g) ?? []).length, 5);
  assert.equal((sourceCode.match(/'return_rounds'/g) ?? []).length, 1);
  assert.equal((sourceCode.match(/'picking_rounds'/g) ?? []).length, 1);
  assert.equal((sourceCode.match(/await settle\(/g) ?? []).length, 5, 'ทุกคำสั่งต้อง await (query builder เป็น thenable)');
  assert.doesNotMatch(sourceCode, /\bvoid\s+client\b/);
});

for (const [kind, table, other] of [['return', 'return_rounds', 'picking_rounds'], ['picking', 'picking_rounds', 'return_rounds']]) {
  test(`[${kind}] ทุกคำสั่งไปที่ตาราง ${table} ตารางเดียว — อีกตาราง (${other}) ไม่ถูกอ่านหรือแก้`, async () => {
    const client = createFakeClient({
      rows: [{ round_date: '2026-12-10', note: 'ของรอบรถกลับ' }],
      pickingRows: [{ round_date: '2026-12-10', note: 'ของรอบจัดสินค้า' }],
    });
    const myNote = kind === 'return' ? 'ของรอบรถกลับ' : 'ของรอบจัดสินค้า';
    const theirNote = kind === 'return' ? 'ของรอบจัดสินค้า' : 'ของรอบรถกลับ';

    assert.deepEqual(await D.loadRoundsBetween(client, '2026-12-01', '2027-01-01', kind), [{ round_date: '2026-12-10', note: myNote }]);
    assert.deepEqual(await D.loadRoundOn(client, '2026-12-10', kind), { round_date: '2026-12-10', note: myNote });
    assert.deepEqual(await D.addRound(client, '2026-12-11', 'เพิ่ม', kind), { round_date: '2026-12-11', note: 'เพิ่ม' });
    assert.deepEqual(await D.updateRound(client, '2026-12-11', { date: '2026-12-12', note: 'ย้าย' }, kind), { round_date: '2026-12-12', note: 'ย้าย' });
    assert.equal(await D.deleteRound(client, '2026-12-12', kind), undefined);

    assert.deepEqual(client.executed.map(call => [call.name, call.op]),
      [[table, 'select'], [table, 'select'], [table, 'insert'], [table, 'update'], [table, 'delete']]);
    assert.deepEqual([...client.tables[table].entries()], [['2026-12-10', { note: myNote }]], 'เพิ่ม→ย้าย→ลบ แล้วเหลือแถวเดิมแถวเดียว');
    assert.deepEqual([...client.tables[other].entries()], [['2026-12-10', { note: theirNote }]], 'อีกตารางต้องไม่ถูกแตะ');
  });
}

test('ไม่ส่งชนิด = รอบรถกลับ (ค่าเริ่มต้นเดิม) — ผู้เรียกที่ไม่ส่งชนิดทำงานเหมือนก่อนมีรอบจัดสินค้า ไม่เห็นรอบจัดสินค้าและไม่แตะตาราง picking_rounds (ป๊อปอัปแจ้งเตือนไม่พึ่งค่าเริ่มต้นนี้แล้ว — ใช้ loadAllRoundsOn)', async () => {
  const client = createFakeClient({ pickingRows: [{ round_date: '2026-12-08', note: 'จัดของวันนี้' }] });
  assert.equal(await D.loadRoundOn(client, '2026-12-08'), null, 'วันนี้มีแต่รอบจัดสินค้า → ไม่ส่งชนิดต้องไม่เห็น');
  assert.deepEqual(await D.loadRoundsBetween(client, '2026-12-01', '2027-01-01'), []);
  await D.addRound(client, '2026-12-08', 'รถ');
  await D.updateRound(client, '2026-12-08', { date: '2026-12-09', note: 'รถ 2' });
  await D.deleteRound(client, '2026-12-09');
  assert.ok(client.executed.length === 5 && client.executed.every(call => call.name === 'return_rounds'), 'ทั้ง 5 ฟังก์ชันไปที่ return_rounds');
  assert.deepEqual([...client.pickingTable.entries()], [['2026-12-08', { note: 'จัดของวันนี้' }]], 'รอบจัดสินค้าไม่ถูกแตะ');
});

test('วันเดียวกันมีได้ทั้งสองชนิด: เพิ่มข้ามชนิดไม่ซ้ำ · ซ้ำในชนิดเดียวกันถูกจับ · ย้ายไปวันที่อีกชนิดมีอยู่ได้ · ลบฝั่งหนึ่งไม่กระทบอีกฝั่ง', async () => {
  const client = createFakeClient({ rows: [{ round_date: '2026-12-10', note: 'รถ 10' }, { round_date: '2026-12-12', note: 'รถ 12' }] });

  assert.deepEqual(await D.addRound(client, '2026-12-10', 'จัด 10', 'picking'), { round_date: '2026-12-10', note: 'จัด 10' }, 'วันที่ 10 มีรอบรถกลับแล้ว แต่เพิ่มรอบจัดสินค้าได้');
  await assert.rejects(D.addRound(client, '2026-12-10', 'ซ้ำ', 'picking'), kindOf('duplicate'));
  await assert.rejects(D.addRound(client, '2026-12-10', 'ซ้ำ', 'return'), kindOf('duplicate'));

  await D.addRound(client, '2026-12-11', 'จัด 11', 'picking');
  const moved = await D.updateRound(client, '2026-12-11', { date: '2026-12-12', note: 'จัด 12' }, 'picking');
  assert.deepEqual(moved, { round_date: '2026-12-12', note: 'จัด 12' }, 'ย้ายรอบจัดสินค้าไปวันที่ 12 ที่มีแต่รอบรถกลับ — ไม่ถือว่าซ้ำ');
  await assert.rejects(D.updateRound(client, '2026-12-12', { date: '2026-12-10', note: 'x' }, 'picking'), kindOf('duplicate'), 'ย้ายไปวันที่รอบจัดสินค้ามีอยู่แล้วต้องซ้ำ');
  assert.deepEqual([...client.pickingTable.keys()].sort(), ['2026-12-10', '2026-12-12'], 'ย้ายไม่สำเร็จ = ของเดิมไม่เปลี่ยน');

  assert.equal(await D.deleteRound(client, '2026-12-10', 'picking'), undefined);
  assert.deepEqual([...client.table.keys()].sort(), ['2026-12-10', '2026-12-12'], 'ลบรอบจัดสินค้าแล้วรอบรถกลับของวันเดียวกันยังอยู่');
  assert.equal(client.table.get('2026-12-10').note, 'รถ 10');
  await assert.rejects(D.deleteRound(client, '2026-12-10', 'picking'), kindOf('not-found'));
});

for (const kind of ['return', 'picking']) {
  test(`[${kind}] ข้อความ error ระบุชื่อรอบให้ตรงชนิด (รอบรถกลับ = ข้อความเดิมก่อนมีรอบจัดสินค้าทุกตัวอักษร) · ข้อความโหลดล้มเหลวเป็นกลางตามชื่อหน้าต่างใหม่`, async () => {
    const label = kind === 'return' ? 'รอบรถกลับ' : 'รอบจัดสินค้า';
    assert.equal(D.ROUND_LABELS[kind], label);
    const expected = {
      notInstalled: `ยังไม่ได้ติดตั้งตาราง${label}ในระบบ — แจ้งผู้ดูแลให้รัน return-round-setup.sql ใน Supabase ก่อน`,
      forbidden: `ระบบไม่อนุญาตให้เข้าถึงตาราง${label} — แจ้งผู้ดูแลให้รัน return-round-setup.sql ซ้ำใน Supabase`,
      duplicate: `วันที่เลือกมี${label}อยู่แล้ว — 1 วันมีได้ 1 รอบ (อาจมีคนเพิ่งเพิ่มจากเครื่องอื่น)`,
      notFound: `ไม่พบ${label}วันนั้นแล้ว — อาจถูกแก้ไขหรือลบจากเครื่องอื่นไปก่อน`,
    };
    if (kind === 'return') {
      // ยึดข้อความจริงที่ใช้งานอยู่ก่อนเพิ่มรอบจัดสินค้า (2026-12-08) — เปลี่ยนต้องตั้งใจ
      assert.equal(expected.notInstalled, 'ยังไม่ได้ติดตั้งตารางรอบรถกลับในระบบ — แจ้งผู้ดูแลให้รัน return-round-setup.sql ใน Supabase ก่อน');
      assert.equal(expected.forbidden, 'ระบบไม่อนุญาตให้เข้าถึงตารางรอบรถกลับ — แจ้งผู้ดูแลให้รัน return-round-setup.sql ซ้ำใน Supabase');
      assert.equal(expected.duplicate, 'วันที่เลือกมีรอบรถกลับอยู่แล้ว — 1 วันมีได้ 1 รอบ (อาจมีคนเพิ่งเพิ่มจากเครื่องอื่น)');
      assert.equal(expected.notFound, 'ไม่พบรอบรถกลับวันนั้นแล้ว — อาจถูกแก้ไขหรือลบจากเครื่องอื่นไปก่อน');
    }

    assert.equal(await messageOf(D.loadRoundOn(createFakeClient({ missingTable: true }), '2026-12-08', kind)), expected.notInstalled);
    assert.equal(await messageOf(D.addRound(createFakeClient({ failWith: { code: '42501', message: 'denied' } }), '2026-12-08', '', kind)), expected.forbidden);
    const occupied = createFakeClient({ rows: [{ round_date: '2026-12-08' }], pickingRows: [{ round_date: '2026-12-08' }] });
    assert.equal(await messageOf(D.addRound(occupied, '2026-12-08', '', kind)), expected.duplicate);
    assert.equal(await messageOf(D.updateRound(createFakeClient(), '2026-12-08', { date: '2026-12-09', note: '' }, kind)), expected.notFound);
    assert.equal(await messageOf(D.deleteRound(createFakeClient(), '2026-12-08', kind)), expected.notFound);

    const invalid = 'ข้อมูลไม่ถูกต้อง — ตรวจวันที่ และหมายเหตุต้องไม่เกิน 200 ตัวอักษร';
    assert.equal(await messageOf(D.addRound(createFakeClient(), '2026-12-08', 'ก'.repeat(201), kind)), invalid);

    const down = createFakeClient({ failWith: { code: '57014', message: 'timeout' } });
    assert.equal(await messageOf(D.loadRoundsBetween(down, '2026-12-01', '2027-01-01', kind)), 'โหลดตารางจัดสินค้า + รอบรถกลับไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วลองใหม่');
    assert.equal(await messageOf(D.addRound(down, '2026-12-08', '', kind)), 'บันทึกไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วลองใหม่');
    assert.equal(await messageOf(D.deleteRound(down, '2026-12-08', kind)), 'ลบไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วลองใหม่');
  });
}

test('ตารางรอบจัดสินค้ายังไม่มี (เคยรัน SQL ฉบับเก่า) → ชนิดจัดสินค้า not-installed ทุกคำสั่ง แต่รอบรถกลับใช้ได้ตามปกติ', async () => {
  const client = createFakeClient({ rows: [{ round_date: '2026-12-10', note: 'รถ' }], missingTable: ['picking_rounds'] });

  const checks = [
    D.loadRoundsBetween(client, '2026-12-01', '2027-01-01', 'picking'),
    D.loadRoundOn(client, '2026-12-08', 'picking'),
    D.addRound(client, '2026-12-08', '', 'picking'),
    D.updateRound(client, '2026-12-08', { date: '2026-12-09', note: '' }, 'picking'),
    D.deleteRound(client, '2026-12-08', 'picking'),
  ];
  for (const check of checks) await assert.rejects(check, error => kindOf('not-installed')(error) && error.message.includes('รอบจัดสินค้า') && error.message.includes('return-round-setup.sql'));

  assert.deepEqual(await D.loadRoundsBetween(client, '2026-12-01', '2027-01-01'), [{ round_date: '2026-12-10', note: 'รถ' }]);
  assert.deepEqual(await D.loadRoundOn(client, '2026-12-10', 'return'), { round_date: '2026-12-10', note: 'รถ' });
  assert.deepEqual(await D.addRound(client, '2026-12-11', 'รถ 2'), { round_date: '2026-12-11', note: 'รถ 2' });
  assert.deepEqual([...client.table.keys()].sort(), ['2026-12-10', '2026-12-11']);
});

test('ตารางรอบจัดสินค้ามีแต่ไม่มีสิทธิ์ (42501) → forbidden เฉพาะชนิดนั้น · ชนิดอื่นไม่โดนลากไปด้วย', async () => {
  const client = createFakeClient({ failWith: { code: '42501', message: 'permission denied for table picking_rounds' }, only: 'picking_rounds' });
  await assert.rejects(D.loadRoundsBetween(client, '2026-12-01', '2027-01-01', 'picking'), error => kindOf('forbidden')(error) && error.message.includes('รอบจัดสินค้า'));
  assert.deepEqual(await D.loadRoundsBetween(client, '2026-12-01', '2027-01-01', 'return'), []);
  assert.equal((await D.addRound(client, '2026-12-08', 'ok', 'return')).round_date, '2026-12-08');
});

test('ชนิดรอบที่ไม่รู้จัก (หลุดจาก TypeScript มาตอนรัน) ล้มทันที ไม่ส่งคำสั่งไปที่ตารางชื่อ undefined — รวมชื่อที่ซ้อนกับ Object.prototype', async () => {
  const client = createFakeClient();
  for (const bad of ['รอบอื่น', 'constructor', '__proto__', 'toString', 'hasOwnProperty', 'RETURN', 'return_rounds', '', null, 0]) {
    const unknown = /ไม่รู้จักชนิดรอบ/;
    await assert.rejects(D.loadRoundsBetween(client, '2026-12-01', '2027-01-01', bad), unknown, String(bad));
    await assert.rejects(D.loadRoundOn(client, '2026-12-01', bad), unknown, String(bad));
    await assert.rejects(D.addRound(client, '2026-12-01', '', bad), unknown, String(bad));
    await assert.rejects(D.updateRound(client, '2026-12-01', { date: '2026-12-02', note: '' }, bad), unknown, String(bad));
    await assert.rejects(D.deleteRound(client, '2026-12-01', bad), unknown, String(bad));
  }
  assert.equal(client.executed.length, 0, 'ต้องล้มก่อนส่งคำสั่งใด ๆ');
  assert.equal(client.table.size + client.pickingTable.size, 0);
});

// ───────── loadAllRoundsOn: ป๊อปอัปแจ้งเตือนถามทั้งสองชนิดรอบ (รอบจัดสินค้า + รอบรถกลับ) ─────────
// ผู้ใช้สั่ง 2026-12-09: แจ้งแยกตามชนิดรอบ — จัดสินค้าอย่างเดียว / รถกลับอย่างเดียว / ทั้งสองถ้าอยู่ในวันเดียวกัน

test('loadAllRoundsOn: ถามทั้งสองตารางตารางละ 1 คำขอเล็ก (eq วันที่ + limit 1 + 2 คอลัมน์) ไม่มีคำสั่งเขียน · วันนี้มีทั้งสองชนิดได้แถวของทั้งคู่ไม่ปนกัน', async () => {
  const client = createFakeClient({
    rows: [{ round_date: '2026-12-08', note: 'รถวันนี้' }, { round_date: '2026-12-09', note: 'รถพรุ่งนี้' }],
    pickingRows: [{ round_date: '2026-12-08', note: 'จัดวันนี้' }, { round_date: '2026-12-07', note: 'จัดเมื่อวาน' }],
  });
  const result = await D.loadAllRoundsOn(client, '2026-12-08');
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    rows: { return: [{ round_date: '2026-12-08', note: 'รถวันนี้' }], picking: [{ round_date: '2026-12-08', note: 'จัดวันนี้' }] },
    failures: {},
  });
  assert.equal(client.executed.length, 2, 'ชนิดละ 1 คำขอ — ไม่บวมตามจำนวนแถว');
  assert.deepEqual(client.executed.map(call => [call.name, call.op]).sort(), [['picking_rounds', 'select'], ['return_rounds', 'select']]);
  for (const call of client.executed) {
    assert.deepEqual(call.filters, [['eq', 'round_date', '2026-12-08']], 'ถามเฉพาะวันนี้ — ไม่ดึงทั้งเดือน');
    assert.equal(call.limit, 1);
    assert.equal(call.columns, 'round_date,note');
  }
});

test('loadAllRoundsOn: วันนี้มีชนิดเดียวหรือไม่มีเลย — ชนิดที่ไม่มีเป็น [] (โหลดสำเร็จแต่ไม่มีรอบ) ไม่ใช่ความล้มเหลว', async () => {
  const onlyPicking = await D.loadAllRoundsOn(createFakeClient({ pickingRows: [{ round_date: '2026-12-08', note: 'จัด' }] }), '2026-12-08');
  assert.deepEqual(JSON.parse(JSON.stringify(onlyPicking)), { rows: { return: [], picking: [{ round_date: '2026-12-08', note: 'จัด' }] }, failures: {} });

  const onlyReturn = await D.loadAllRoundsOn(createFakeClient({ rows: [{ round_date: '2026-12-08', note: 'รถ' }] }), '2026-12-08');
  assert.deepEqual(JSON.parse(JSON.stringify(onlyReturn)), { rows: { return: [{ round_date: '2026-12-08', note: 'รถ' }], picking: [] }, failures: {} });

  const none = await D.loadAllRoundsOn(createFakeClient({ rows: [{ round_date: '2026-12-09' }], pickingRows: [{ round_date: '2026-12-07' }] }), '2026-12-08');
  assert.deepEqual(JSON.parse(JSON.stringify(none)), { rows: { return: [], picking: [] }, failures: {} });
});

test('loadAllRoundsOn: ตาราง picking_rounds ยังไม่ถูกสร้าง (เคยรัน SQL ฉบับเก่า) → รอบรถกลับยังได้ผลตามปกติ ไม่ throw · ชนิดที่ล้มไม่มีกุญแจใน rows และบอก not-installed (ป๊อปอัปรอบรถกลับที่ใช้งานอยู่ทุกวันนี้ต้องไม่เงียบ)', async () => {
  const client = createFakeClient({ rows: [{ round_date: '2026-12-08', note: 'รถ' }], missingTable: ['picking_rounds'] });
  const result = await D.loadAllRoundsOn(client, '2026-12-08');
  assert.deepEqual(JSON.parse(JSON.stringify(result.rows)), { return: [{ round_date: '2026-12-08', note: 'รถ' }] });
  assert.ok(!('picking' in result.rows), 'ชนิดที่โหลดไม่สำเร็จต้องไม่มีกุญแจ (ไม่ใช่ [] — แยก "ไม่มีรอบ" ออกจาก "ถามไม่ได้")');
  assert.deepEqual(Object.keys(result.failures), ['picking']);
  kindOf('not-installed')(result.failures.picking);
  assert.match(result.failures.picking.message, /รอบจัดสินค้า/);
});

test('loadAllRoundsOn: ฝั่งกลับกัน — ตาราง return_rounds ใช้ไม่ได้ รอบจัดสินค้ายังแจ้งได้ · ไม่มีสิทธิ์ (42501) ของชนิดเดียวไม่ลากอีกชนิด', async () => {
  const noReturnTable = createFakeClient({ pickingRows: [{ round_date: '2026-12-08', note: 'จัด' }], missingTable: ['return_rounds'] });
  const a = await D.loadAllRoundsOn(noReturnTable, '2026-12-08');
  assert.deepEqual(JSON.parse(JSON.stringify(a.rows)), { picking: [{ round_date: '2026-12-08', note: 'จัด' }] });
  assert.deepEqual(Object.keys(a.failures), ['return']);
  kindOf('not-installed')(a.failures.return);

  const forbidden = createFakeClient({ rows: [{ round_date: '2026-12-08', note: 'รถ' }], failWith: { code: '42501', message: 'permission denied for table picking_rounds' }, only: 'picking_rounds' });
  const b = await D.loadAllRoundsOn(forbidden, '2026-12-08');
  assert.deepEqual(JSON.parse(JSON.stringify(b.rows)), { return: [{ round_date: '2026-12-08', note: 'รถ' }] });
  kindOf('forbidden')(b.failures.picking);
});

test('loadAllRoundsOn: เน็ตหลุด/หมดเวลา (ทั้ง error ที่คืนมาและแบบ throw) → ไม่ throw · ทั้งสองชนิดอยู่ใน failures เป็น failed ข้อความกลางไม่รั่วของดิบ (ของดิบเก็บที่ raw)', async () => {
  const secret = 'TypeError: Failed to fetch (https://secret-host.internal:5432/rest/v1/return_rounds)';
  for (const client of [createFakeClient({ failWith: { code: '', message: secret } }), createFakeClient({ throwWith: new TypeError(secret) })]) {
    const result = await D.loadAllRoundsOn(client, '2026-12-08');
    assert.deepEqual(result.rows, {}, 'ไม่มีชนิดไหนโหลดได้');
    assert.deepEqual(Object.keys(result.failures).sort(), ['picking', 'return']);
    for (const failure of Object.values(result.failures)) {
      kindOf('failed')(failure);
      assert.ok(!failure.message.includes('secret-host'), failure.message);
    }
  }
});

test('loadAllRoundsOn: คำขอของชนิดหนึ่งล้มกลางทาง อีกชนิดก็ได้ผลครบ (allSettled ไม่ใช่ all) · ทุกคำสั่งถูกส่งจริงทั้งสองตาราง', async () => {
  const client = createFakeClient({ pickingRows: [{ round_date: '2026-12-08', note: 'จัด' }], failWith: { code: '57014', message: 'timeout' }, only: 'return_rounds' });
  const result = await D.loadAllRoundsOn(client, '2026-12-08');
  assert.deepEqual(JSON.parse(JSON.stringify(result.rows)), { picking: [{ round_date: '2026-12-08', note: 'จัด' }] });
  kindOf('failed')(result.failures.return);
  assert.equal(client.executed.length, 2, 'ชนิดที่ล้มไม่ทำให้อีกชนิดไม่ถูกถาม');
});

test('ซอร์ส loadAllRoundsOn: ใช้ Promise.allSettled (ห้าม Promise.all — ตารางเดียวพังแล้วป๊อปอัปทั้งก้อนหาย) และเรียกผ่าน loadRoundOn ทุกชนิดใน ROUND_TABLES ไม่ฮาร์ดโค้ดชนิด', () => {
  const sourceCode = dataSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const body = sourceCode.slice(sourceCode.indexOf('export async function loadAllRoundsOn'));
  assert.match(body, /Promise\.allSettled\(/);
  assert.doesNotMatch(body, /Promise\.all\(/);
  assert.match(body, /Object\.keys\(ROUND_TABLES\)/, 'วนตามตารางที่มี — เพิ่มชนิดที่ 3 แล้วป๊อปอัปถามให้เองโดยไม่ต้องแก้ที่นี่');
  assert.match(body, /loadRoundOn\(client, date, kind\)/, 'ส่งชนิดเองทุกครั้ง ไม่พึ่งค่าเริ่มต้น');
});
