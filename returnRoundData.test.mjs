import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformWithEsbuild } from 'vite';

// returnRoundData.ts import เฉพาะชนิด (import type) ซึ่ง esbuild ลบทิ้ง → โหลดผ่าน data: URL ได้ ไม่ต้องมี .env ของ Supabase
const tsPath = fileURLToPath(new URL('./returnRoundData.ts', import.meta.url));
const { code } = await transformWithEsbuild(readFileSync(tsPath, 'utf8'), tsPath, { loader: 'ts' });
const D = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

/**
 * client จำลองที่ทำตัวเหมือน PostgREST ในจุดที่เคยกัดโปรเจกต์นี้:
 *  - builder เป็น thenable: คำสั่ง "ไม่ถูกส่ง" จนกว่าจะมีคน await (เหมือน `void supabase.from(...)` ที่ไม่เคยวิ่งจริง)
 *  - insert/update/delete ที่ไม่ต่อ .select() คืน data = null (return=minimal) — ต้องต่อ .select() ถึงรู้ว่าแถวไหนถูกแก้
 *  - แก้/ลบที่ไม่ตรงแถวไหนเลย "ไม่ใช่ error" (สำเร็จ 0 แถว)
 *  - คีย์หลัก = round_date ชนกัน → 23505 · หมายเหตุ > 200 → 23514 (เหมือน CHECK ใน return-round-setup.sql)
 */
function createFakeClient({ rows = [], missingTable = false, failWith = null, throwWith = null } = {}) {
  // ค่าของแต่ละแถวเก็บเฉพาะ { note } — วันที่คือกุญแจของ Map (เหมือนคีย์หลักในตาราง) ไม่เก็บซ้ำในค่า
  const table = new Map(rows.map(({ round_date, note = '' }) => [round_date, { note }]));
  const executed = [];
  const pgError = (code, message) => ({ data: null, error: { code, message, details: null, hint: null } });
  return {
    table,
    executed,
    from(name) {
      const call = { name, op: 'select', columns: null, payload: null, filters: [], order: null, limit: null, returning: false };
      const matches = row => call.filters.every(([kind, column, value]) => {
        if (kind === 'eq') return row[column] === value;
        if (kind === 'gte') return row[column] >= value;
        return row[column] < value; // lt
      });
      const snapshot = () => [...table.entries()].map(([round_date, value]) => ({ round_date, ...value }));
      const project = list => list.map(row => (call.columns ? Object.fromEntries(call.columns.split(',').map(column => [column, row[column]])) : row));
      const execute = async () => {
        executed.push(call);
        if (throwWith) throw throwWith;
        if (missingTable) return pgError('PGRST205', "Could not find the table 'public.return_rounds' in the schema cache");
        if (failWith) return { data: null, error: failWith };
        if (call.op === 'select') {
          let list = snapshot().filter(matches);
          if (call.order) list = list.sort((a, b) => (a[call.order[0]] < b[call.order[0]] ? -1 : 1) * (call.order[1]?.ascending === false ? -1 : 1));
          if (call.limit != null) list = list.slice(0, call.limit);
          return { data: project(list), error: null };
        }
        if (call.op === 'insert') {
          const { round_date, note = '' } = call.payload;
          if (note.length > 200) return pgError('23514', 'new row for relation "return_rounds" violates check constraint "return_rounds_note_check"');
          if (table.has(round_date)) return pgError('23505', 'duplicate key value violates unique constraint "return_rounds_pkey"');
          table.set(round_date, { note });
          return { data: call.returning ? project([{ round_date, note }]) : null, error: null };
        }
        if (call.op === 'update') {
          const hit = snapshot().filter(matches);
          if (typeof call.payload.note === 'string' && call.payload.note.length > 200) return pgError('23514', 'violates check constraint "return_rounds_note_check"');
          const targetDate = call.payload.round_date;
          if (hit.length && targetDate !== undefined && table.has(targetDate)) return pgError('23505', 'duplicate key value violates unique constraint "return_rounds_pkey"');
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

test('เน็ตหลุด/หมดเวลา: ทั้งแบบ error ที่คืนมาและแบบ throw → failed ข้อความกลางตามประเภทงาน · ไม่รั่วข้อความดิบ แต่เก็บไว้ที่ raw', async () => {
  const secret = 'TypeError: Failed to fetch (https://secret-host.internal:5432/rest/v1/return_rounds)';
  for (const client of [createFakeClient({ failWith: { code: '', message: secret } }), createFakeClient({ throwWith: new TypeError(secret) })]) {
    await assert.rejects(D.loadRoundsBetween(client, '2026-12-01', '2027-01-01'), error => kindOf('failed')(error) && error.message.includes('โหลด') && !error.message.includes('secret-host'));
    await assert.rejects(D.addRound(client, '2026-12-08', ''), error => kindOf('failed')(error) && error.message.includes('บันทึก') && !error.message.includes('secret-host'));
    await assert.rejects(D.updateRound(client, '2026-12-08', { date: '2026-12-08', note: '' }), error => kindOf('failed')(error) && error.message.includes('บันทึก'));
    await assert.rejects(D.deleteRound(client, '2026-12-08'), error => kindOf('failed')(error) && error.message.includes('ลบ') && !error.message.includes('secret-host'));
  }
  const client = createFakeClient({ failWith: { code: '57014', message: secret } });
  await assert.rejects(D.deleteRound(client, '2026-12-08'), error => {
    assert.equal(error.raw.message, secret, 'ของดิบเก็บไว้ดีบั๊ก');
    assert.ok(!error.message.includes('secret-host'), 'แต่ข้อความที่ผู้ใช้เห็นต้องไม่มี');
    return true;
  });
});

test('ข้อความที่ผู้ใช้เห็นทุกชนิดเป็นภาษาไทยและไม่มีชื่อ constraint/ชื่อตารางภายใน', async () => {
  const messages = new Set();
  for (const [code, message] of [['23505', 'duplicate key value violates unique constraint "return_rounds_pkey"'], ['23514', 'violates check constraint "return_rounds_note_check"'], ['PGRST205', "Could not find the table 'public.return_rounds'"], ['42501', 'permission denied for table return_rounds'], ['57014', 'canceling statement due to statement timeout']]) {
    await assert.rejects(D.addRound(createFakeClient({ failWith: { code, message } }), '2026-12-08', ''), error => { messages.add(error.message); return true; });
  }
  await assert.rejects(D.deleteRound(createFakeClient(), '2026-12-08'), error => { messages.add(error.message); return true; });
  assert.equal(messages.size, 6);
  for (const text of messages) {
    assert.match(text, /[฀-๿]/, 'ต้องมีภาษาไทย');
    assert.doesNotMatch(text, /return_rounds_|constraint|violates|permission denied|statement timeout|PGRST/i, text);
  }
});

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
