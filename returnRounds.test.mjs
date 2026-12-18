import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformWithEsbuild } from 'vite';

// returnRounds.ts ไม่ import อะไร → แปลงด้วย esbuild แล้วโหลดผ่าน data: URL ได้ตรง ๆ (แบบเดียวกับ promotionRows)
const tsPath = fileURLToPath(new URL('./returnRounds.ts', import.meta.url));
const { code } = await transformWithEsbuild(readFileSync(tsPath, 'utf8'), tsPath, { loader: 'ts' });
const R = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('"วันนี้" = เวลาไทย (UTC+7) ไม่ขึ้นกับ timezone ของเครื่องที่เปิดเว็บ', () => {
  const cases = [
    ['2026-12-07T16:59:59Z', '2026-12-07'], // 23:59:59 ที่ไทย ยังเป็นวันที่ 7
    ['2026-12-07T17:00:00Z', '2026-12-08'], // 00:00:00 ที่ไทย ข้ามวัน
    ['2026-12-31T17:00:00Z', '2027-01-01'], // ข้ามปี
    ['2028-02-28T17:00:00Z', '2028-02-29'], // ปีอธิกสุรทิน
  ];
  const original = process.env.TZ;
  try {
    for (const tz of ['UTC', 'America/Los_Angeles', 'Asia/Tokyo', 'Pacific/Kiritimati']) {
      process.env.TZ = tz;
      for (const [iso, expected] of cases) assert.equal(R.bangkokToday(new Date(iso)), expected, `${iso} @ TZ=${tz}`);
    }
  } finally {
    if (original === undefined) delete process.env.TZ; else process.env.TZ = original;
  }
  assert.match(R.bangkokToday(), /^\d{4}-\d{2}-\d{2}$/);
});

test('isDateKey: รับเฉพาะวันที่ที่มีอยู่จริงและเขียนครบ YYYY-MM-DD', () => {
  for (const ok of ['2026-12-08', '2028-02-29', '2000-01-01', '2100-12-31']) assert.equal(R.isDateKey(ok), true, ok);
  for (const bad of ['2026-02-29', '2026-02-30', '2026-13-01', '2026-00-10', '2026-12-00', '2026-1-1', '20261208', '2026-12-08T00:00:00', '', null, undefined, 20261208])
    assert.equal(R.isDateKey(bad), false, String(bad));
});

test('daysInMonth/weekday/addDays: ปีอธิกสุรทิน ข้ามเดือน/ข้ามปี และปีต่ำกว่า 100 ไม่ถูกตีเป็น 19xx', () => {
  assert.deepEqual([R.daysInMonth(2026, 1), R.daysInMonth(2028, 1), R.daysInMonth(2026, 11), R.daysInMonth(2026, 3)], [28, 29, 31, 30]);
  assert.equal(R.daysInMonth(0, 1), 29, 'ปี 0 (ปฏิทินเกรกอเรียนย้อนหลัง) เป็นปีอธิกสุรทิน — ถ้าใช้ Date.UTC(0, …) จะกลายเป็นปี 1900 (28 วัน)');
  assert.equal(R.daysInMonth(100, 1), 28);
  assert.equal(R.weekday('2026-12-08'), 2); // อังคาร
  assert.equal(R.weekday('2026-12-06'), 0); // อาทิตย์
  assert.equal(R.weekday('2000-01-01'), 6); // เสาร์
  assert.equal(R.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(R.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(R.addDays('2028-03-01', -1), '2028-02-29');
  assert.equal(R.addDays('2026-12-08', 0), '2026-12-08');
  assert.equal(R.dateKey(26, 11, 5), '0026-12-05');
});

test('monthShift / monthRange: ข้ามปีทั้งสองทิศ และช่วงเป็น [วันแรกของเดือน, วันแรกของเดือนถัดไป)', () => {
  assert.deepEqual(R.monthShift(2026, 11, 1), { year: 2027, month: 0 });
  assert.deepEqual(R.monthShift(2026, 0, -1), { year: 2025, month: 11 });
  assert.deepEqual(R.monthShift(2026, 5, -18), { year: 2024, month: 11 });
  assert.deepEqual(R.monthShift(2026, 5, 0), { year: 2026, month: 5 });
  assert.deepEqual(R.monthRange(2026, 11), { from: '2026-12-01', to: '2027-01-01' });
  assert.deepEqual(R.monthRange(2026, 0), { from: '2026-01-01', to: '2026-02-01' });
});

test('buildMonthCells: เริ่มวันอาทิตย์ ช่องว่างหน้า/หลังเดือนเป็น null และความยาวหารด้วย 7 ลงตัว', () => {
  const dec = R.buildMonthCells(2026, 11); // 1 ธ.ค. 2026 = วันอังคาร
  assert.equal(dec.length, 35);
  assert.deepEqual(dec.slice(0, 3), [null, null, '2026-12-01']);
  assert.equal(dec[32], '2026-12-31');
  assert.deepEqual(dec.slice(33), [null, null]);
  assert.equal(dec.filter(Boolean).length, 31);

  const feb = R.buildMonthCells(2026, 1); // 1 ก.พ. 2026 = วันอาทิตย์ 28 วัน พอดี 4 แถว ไม่มีช่องว่างเลย
  assert.equal(feb.length, 28);
  assert.ok(feb.every(Boolean));

  const aug = R.buildMonthCells(2026, 7); // 1 ส.ค. 2026 = วันเสาร์ 31 วัน → 6 แถว
  assert.equal(aug.length, 42);
  assert.deepEqual(aug.slice(0, 7), [null, null, null, null, null, null, '2026-08-01']);

  for (const [y, m] of [[2026, 0], [2026, 5], [2027, 1], [2028, 1]]) assert.equal(R.buildMonthCells(y, m).length % 7, 0);
});

test('รูปแบบวันที่ไทย: ปี ค.ศ. ชื่อเดือน/วันภาษาไทย', () => {
  assert.equal(R.formatLongDate('2026-12-08'), 'วันอังคารที่ 8 ธันวาคม 2026');
  assert.equal(R.formatShortDate('2026-12-08'), 'อ 8 ธ.ค.');
  assert.equal(R.formatShortDate('2026-12-06'), 'อา 6 ธ.ค.');
  assert.equal(R.monthTitle(2026, 11), 'ธันวาคม 2026');
  assert.equal(R.THAI_MONTHS.length, 12);
  assert.equal(R.THAI_MONTHS_SHORT.length, 12);
  assert.equal(R.THAI_WEEKDAYS_SHORT.length, 7);
  assert.equal(R.THAI_WEEKDAYS_SHORT[0], 'อา', 'สัปดาห์เริ่มวันอาทิตย์');
});

test('indexRounds: ข้ามแถวที่วันที่ไม่จริง · หมายเหตุที่ไม่ใช่ข้อความ = ว่าง · ไม่เจอกุญแจของ Object.prototype', () => {
  const rounds = R.indexRounds([
    { round_date: '2026-12-10', note: 'ของคืนจาก KKL' },
    { round_date: '2026-12-11', note: null },
    { round_date: '2026-12-12' },
    { round_date: '2026-02-30', note: 'ไม่มีวันนี้จริง' },
    { round_date: '__proto__', note: 'x' },
    { round_date: 20261213, note: 'x' },
  ]);
  assert.deepEqual({ ...rounds }, { '2026-12-10': 'ของคืนจาก KKL', '2026-12-11': '', '2026-12-12': '' });
  assert.deepEqual({ ...R.indexRounds(null) }, {});
  assert.equal(R.hasRound(rounds, '2026-12-10'), true);
  assert.equal(R.hasRound(rounds, '2026-12-11'), true, 'หมายเหตุว่างก็ยังเป็น "มีรอบ"');
  assert.equal(R.hasRound(rounds, 'constructor'), false);
  assert.equal(R.hasRound({}, 'toString'), false);
});

test('หมายเหตุ: ตัดช่องว่างหัวท้าย · 200 ตัวอักษรได้ 201 ไม่ได้ (ตรงกับ CHECK ใน SQL)', () => {
  assert.equal(R.NOTE_MAX, 200);
  assert.ok(readFileSync(new URL('./return-round-setup.sql', import.meta.url), 'utf8').includes('char_length(note) <= 200'), 'NOTE_MAX ต้องตรงกับ CHECK ใน return-round-setup.sql');
  assert.equal(R.cleanNote('  ฝากของ SSS \n'), 'ฝากของ SSS');
  assert.equal(R.validateNote('ก'.repeat(200)), null);
  assert.match(R.validateNote('ก'.repeat(201)), /เกิน 200 ตัวอักษร.*201/);
  assert.equal(R.validateNote(''), null);
});

test('checkDateInput: วันว่าง/ไม่จริง/ปีพิมพ์ไม่ครบ ไม่ผ่าน · ย้อนหลัง-ล่วงหน้าในช่วงปีปกติผ่านหมด (ไม่จำกัดวัน)', () => {
  assert.equal(R.checkDateInput(''), 'เลือกวันที่ก่อน');
  assert.equal(R.checkDateInput(undefined), 'เลือกวันที่ก่อน');
  assert.equal(R.checkDateInput('2026-02-30'), 'วันที่ไม่ถูกต้อง');
  assert.match(R.checkDateInput('0026-12-10'), /ปีต้องอยู่ระหว่าง 2000–2100/);
  assert.match(R.checkDateInput('2101-01-01'), /2000–2100/);
  assert.match(R.checkDateInput('1999-12-31'), /2000–2100/);
  for (const ok of ['2000-01-01', '2020-06-15', '2026-12-08', '2035-01-01', '2100-12-31']) assert.equal(R.checkDateInput(ok), null, ok);
});

test('validateAdd / validateMove: 1 วัน 1 รอบ — ตรวจกับเดือนที่โหลดอยู่ (ส่วนวันที่อยู่นอกเดือนนั้นให้ DB ตัดสิน)', () => {
  const loaded = { '2026-12-10': 'A', '2026-12-12': '' };
  assert.equal(R.validateAdd('2026-12-11', loaded), null);
  assert.equal(R.validateAdd('2027-03-01', loaded), null, 'นอกเดือนที่โหลด → ผ่านฝั่งเว็บ แล้วให้คีย์หลักใน DB ตัดสิน');
  assert.match(R.validateAdd('2026-12-10', loaded), /วันพฤหัสบดีที่ 10 ธันวาคม 2026 มีรอบรถกลับอยู่แล้ว — 1 วันมีได้ 1 รอบ/);
  assert.equal(R.validateAdd('', loaded), 'เลือกวันที่ก่อน');

  assert.equal(R.validateMove('2026-12-10', '2026-12-11', loaded), null);
  assert.equal(R.validateMove('2026-12-10', '2027-03-01', loaded), null);
  assert.equal(R.validateMove('2026-12-10', '2026-12-10', loaded), 'เป็นวันเดิมอยู่แล้ว');
  assert.match(R.validateMove('2026-12-10', '2026-12-12', loaded), /มีรอบรถกลับอยู่แล้ว — 1 วันมีได้ 1 รอบ จึงย้ายไปวันนั้นไม่ได้/);
  assert.equal(R.validateMove('2026-12-10', '', loaded), 'เลือกวันที่ก่อน');
  assert.match(R.validateMove('2026-12-10', '0026-12-10', loaded), /ปีต้องอยู่ระหว่าง/);
});

test('ชนิดรอบ: รอบจัดสินค้า + รอบรถกลับ — ลำดับแสดงผลและชื่อที่ผู้ใช้เห็น (ผู้ใช้ตั้งชื่อเอง ห้ามเปลี่ยนโดยไม่ถาม)', () => {
  assert.deepEqual([...R.ROUND_KINDS], ['picking', 'return'], 'ลำดับเดียวกับชื่อหน้าต่าง "ตารางจัดสินค้า + รอบรถกลับ"');
  assert.deepEqual({ ...R.ROUND_LABELS }, { picking: 'รอบจัดสินค้า', return: 'รอบรถกลับ' });
  assert.deepEqual(Object.keys(R.ROUND_LABELS).sort(), [...R.ROUND_KINDS].sort(), 'ทุกชนิดต้องมีชื่อ และไม่มีชื่อเกิน');
});

test('validateAdd / validateMove ตามชนิดรอบ: ข้อความบอกชนิดที่ซ้ำ · ไม่ระบุชนิด = รอบรถกลับ (โค้ดเดิมทำงานเหมือนเดิม) · วันเดียวกันมีได้ทั้งสองชนิด', () => {
  const returns = { '2026-12-10': 'รถ', '2026-12-12': '' };
  const picks = { '2026-12-10': 'จัด', '2026-12-14': '' };

  assert.match(R.validateAdd('2026-12-14', picks, 'picking'), /มีรอบจัดสินค้าอยู่แล้ว — 1 วันมีได้ 1 รอบ/);
  assert.match(R.validateAdd('2026-12-12', returns, 'return'), /มีรอบรถกลับอยู่แล้ว — 1 วันมีได้ 1 รอบ/);
  assert.equal(R.validateAdd('2026-12-12', returns), R.validateAdd('2026-12-12', returns, 'return'), 'ไม่ระบุชนิด = รอบรถกลับ');
  assert.equal(R.validateAdd('', picks, 'picking'), 'เลือกวันที่ก่อน');

  // ตรวจกับแผนที่ "ชนิดเดียวกัน" เท่านั้น → 12 ธ.ค. มีรอบรถกลับอยู่ แต่ยังเพิ่มรอบจัดสินค้าได้ และกลับกัน
  assert.equal(R.validateAdd('2026-12-12', picks, 'picking'), null);
  assert.equal(R.validateAdd('2026-12-14', returns, 'return'), null);

  assert.match(R.validateMove('2026-12-10', '2026-12-14', picks, 'picking'), /มีรอบจัดสินค้าอยู่แล้ว — 1 วันมีได้ 1 รอบ จึงย้ายไปวันนั้นไม่ได้/);
  assert.equal(R.validateMove('2026-12-10', '2026-12-12', picks, 'picking'), null, 'ย้ายรอบจัดสินค้าไปวันที่มีแต่รอบรถกลับได้');
  assert.equal(R.validateMove('2026-12-10', '2026-12-10', picks, 'picking'), 'เป็นวันเดิมอยู่แล้ว');
  assert.equal(R.validateMove('2026-12-10', '2026-12-12', returns), R.validateMove('2026-12-10', '2026-12-12', returns, 'return'));

  assert.equal(R.duplicateMessage('2026-12-10'), R.duplicateMessage('2026-12-10', 'return'));
  assert.notEqual(R.duplicateMessage('2026-12-10', 'picking'), R.duplicateMessage('2026-12-10', 'return'));
});

// ผลลัพธ์ของ noticeFromRows ถูกสร้างใน data: URL module — JSON round-trip ให้เป็นออบเจ็กต์ธรรมดาก่อนเทียบ (ไม่ผูกกับ prototype ของ module)
const plain = value => JSON.parse(JSON.stringify(value));
const TODAY = '2026-12-08';

test('noticeFromRows: ป๊อปอัปแจ้งตามชนิดรอบที่วันนี้มี — รอบจัดสินค้าอย่างเดียว / รอบรถกลับอย่างเดียว / ทั้งสองชนิดในวันเดียวกัน (ผู้ใช้สั่ง 2026-12-09)', () => {
  const picking = [{ round_date: TODAY, note: '  จัดของ SSS ก่อนเที่ยง ' }];
  const back = [{ round_date: TODAY, note: ' ฝากของ KKL ด้วย' }];

  // 1) มีเฉพาะรอบจัดสินค้า → แจ้งรอบจัดสินค้าอย่างเดียว (รอบรถกลับไม่ถูกแต่งเติมเอง)
  assert.deepEqual(plain(R.noticeFromRows({ picking, return: [] }, TODAY)), { date: TODAY, items: [{ kind: 'picking', note: 'จัดของ SSS ก่อนเที่ยง' }] });
  // 2) มีเฉพาะรอบรถกลับ → แจ้งรอบรถกลับอย่างเดียว (พฤติกรรมเดิมก่อนมีรอบจัดสินค้า ยกเว้นรูปทรงข้อมูลที่เป็นรายการ)
  assert.deepEqual(plain(R.noticeFromRows({ picking: [], return: back }, TODAY)), { date: TODAY, items: [{ kind: 'return', note: 'ฝากของ KKL ด้วย' }] });
  // 3) มีทั้งสองชนิดในวันเดียวกัน → แจ้งทั้งคู่ · แต่ละชนิดมีหมายเหตุของตัวเอง ไม่ปนกัน
  assert.deepEqual(plain(R.noticeFromRows({ picking, return: back }, TODAY)), {
    date: TODAY,
    items: [{ kind: 'picking', note: 'จัดของ SSS ก่อนเที่ยง' }, { kind: 'return', note: 'ฝากของ KKL ด้วย' }],
  });
  // 4) วันนี้ไม่มีรอบชนิดไหนเลย → ไม่เด้ง
  assert.equal(R.noticeFromRows({ picking: [], return: [] }, TODAY), null);
});

test('noticeFromRows: ลำดับในป๊อปอัปคือ ROUND_KINDS (รอบจัดสินค้าก่อน) เสมอ ไม่ขึ้นกับลำดับกุญแจที่ส่งเข้ามา · หมายเหตุว่าง/null = ข้อความว่าง', () => {
  const both = { return: [{ round_date: TODAY, note: null }], picking: [{ round_date: TODAY }] };
  assert.deepEqual(plain(R.noticeFromRows(both, TODAY)).items.map(item => item.kind), [...R.ROUND_KINDS]);
  assert.deepEqual(plain(R.noticeFromRows(both, TODAY)).items.map(item => item.note), ['', ''], 'หมายเหตุว่าง/ไม่ใช่ข้อความ = "" (วันนี้ "มีรอบ" แม้ไม่มีหมายเหตุ)');
  // ทุกชนิดที่ปรากฏต้องเป็นชนิดที่ระบบรู้จัก — ป้องกันลืมเพิ่มข้อความ/ตารางตอนมีชนิดที่ 3 แล้วป๊อปอัปแจ้งชนิดลึกลับ
  for (const item of plain(R.noticeFromRows(both, TODAY)).items) assert.ok(item.kind in R.ROUND_LABELS, item.kind);
});

test('noticeFromRows: นับเฉพาะรอบของ "วันนี้" ต่อชนิด — เมื่อวาน/พรุ่งนี้ของชนิดหนึ่งไม่ทำให้เด้ง และไม่บังอีกชนิดที่มีวันนี้', () => {
  const other = [{ round_date: '2026-12-07', note: 'เมื่อวาน' }, { round_date: '2026-12-09', note: 'พรุ่งนี้' }];
  assert.equal(R.noticeFromRows({ picking: other, return: other }, TODAY), null);
  assert.equal(R.noticeFromRows({ picking: other }, TODAY), null);
  assert.deepEqual(plain(R.noticeFromRows({ picking: other, return: [{ round_date: TODAY, note: 'รถ' }] }, TODAY)), { date: TODAY, items: [{ kind: 'return', note: 'รถ' }] });
  assert.deepEqual(plain(R.noticeFromRows({ picking: [{ round_date: TODAY, note: 'จัด' }, ...other], return: other }, TODAY)), { date: TODAY, items: [{ kind: 'picking', note: 'จัด' }] });
  // แถวที่วันที่ไม่ใช่วันจริง (30 ก.พ.) ถูกข้ามเหมือน indexRounds — ไม่ทำให้เด้ง
  assert.equal(R.noticeFromRows({ return: [{ round_date: '2026-02-30', note: 'x' }] }, '2026-02-28'), null);
});

test('noticeFromRows: ชนิดที่โหลดไม่สำเร็จ (ไม่มีกุญแจ) ถือว่าไม่มีรอบ — อีกชนิดที่โหลดได้ยังแจ้งตามปกติ (ตาราง picking_rounds ยังไม่ถูกสร้างต้องไม่ทำให้ป๊อปอัปรอบรถกลับที่ใช้งานอยู่เงียบไป)', () => {
  const back = [{ round_date: TODAY, note: 'รถ' }];
  assert.deepEqual(plain(R.noticeFromRows({ return: back }, TODAY)), { date: TODAY, items: [{ kind: 'return', note: 'รถ' }] }, 'ไม่มีกุญแจ picking เลย');
  assert.deepEqual(plain(R.noticeFromRows({ picking: undefined, return: back }, TODAY)).items.map(item => item.kind), ['return']);
  assert.deepEqual(plain(R.noticeFromRows({ picking: null, return: back }, TODAY)).items.map(item => item.kind), ['return']);
  assert.deepEqual(plain(R.noticeFromRows({ picking: [{ round_date: TODAY, note: 'จัด' }] }, TODAY)).items.map(item => item.kind), ['picking'], 'ฝั่งกลับกัน: รถกลับโหลดไม่ได้ จัดสินค้ายังแจ้ง');
  for (const nothing of [{}, null, undefined, { picking: null, return: null }]) assert.equal(R.noticeFromRows(nothing, TODAY), null, JSON.stringify(nothing));
});

test('needsNoticeRefresh: เช็กใหม่เมื่อวันเปลี่ยน/ยังไม่เคยเช็ก · วันเดิมไม่เช็กซ้ำ (สลับแท็บไปมาไม่เด้งซ้ำ)', () => {
  assert.equal(R.needsNoticeRefresh(null, '2026-12-08'), true);
  assert.equal(R.needsNoticeRefresh('2026-12-07', '2026-12-08'), true);
  assert.equal(R.needsNoticeRefresh('2026-12-08', '2026-12-08'), false);
});

test('isNoticeProfile: ป๊อปอัปแจ้งเตือนไม่เด้งให้รหัสจัดซื้อ (ผู้ใช้สั่ง 2026-12-10) · อีก 5 รหัสยังได้ตามเดิม · เป็นรายชื่อ "ยกเว้น"', () => {
  assert.equal(R.isNoticeProfile('PURCHASING'), false, 'จัดซื้อ = ไม่แจ้งเตือน');
  for (const id of ['SRC', 'KKL', 'SSS', 'SALE_ADMIN', 'WAREHOUSE']) assert.equal(R.isNoticeProfile(id), true, `${id} ต้องยังได้ป๊อปอัป`);
  assert.deepEqual([...R.NOTICE_EXCLUDED_PROFILES], ['PURCHASING'], 'ยกเว้นเฉพาะจัดซื้อ — จะเพิ่มรหัสที่ไม่ได้รับแจ้งต้องมีคำสั่งจากผู้ใช้');
  // รายชื่อ "ยกเว้น" ไม่ใช่รายชื่อ "ที่ได้รับ": รหัสที่ไม่อยู่ในรายชื่อ (รวมรหัสใหม่ในอนาคต) ได้ป๊อปอัปตามค่าเริ่มต้นเดิม (ทุกรหัส)
  assert.equal(R.isNoticeProfile('NEW_PROFILE'), true);
});

test('NOTICE_EXCLUDED_PROFILES: ทุกค่าต้องเป็น id ที่มีอยู่จริงใน PROFILES (auth.ts) — เปลี่ยนชื่อ id แล้วลืมแก้ที่นี่ กฎจะเงียบหายโดยไม่มี error', () => {
  const authSource = readFileSync(fileURLToPath(new URL('./auth.ts', import.meta.url)), 'utf8');
  const ids = [...authSource.matchAll(/\{\s*id:\s*'([A-Z_]+)'/g)].map(match => match[1]);
  assert.ok(ids.length >= 6, `อ่านรหัสจาก auth.ts ได้ ${ids.length} รหัส (ต้องไม่ว่าง ไม่งั้นเทสนี้ผ่านเปล่า ๆ)`);
  for (const excluded of R.NOTICE_EXCLUDED_PROFILES) assert.ok(ids.includes(excluded), `${excluded} ไม่มีใน PROFILES ของ auth.ts`);
  // ทุกรหัสจริงในระบบ: ได้ป๊อปอัปทุกรหัสยกเว้นที่อยู่ในรายชื่อ — ครอบคลุมรหัสที่เพิ่มทีหลังโดยไม่ต้องแก้เทส
  for (const id of ids) assert.equal(R.isNoticeProfile(id), !R.NOTICE_EXCLUDED_PROFILES.includes(id), id);
});

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: key => { data.delete(key); },
  };
}

test('ช่องติ๊ก "ไม่ต้องแจ้งอีกวันนี้": จำเฉพาะวันนี้ ต่อรหัส · เปลี่ยนวัน/สลับรหัสแล้วเด้งใหม่ · เอาติ๊กออกแล้วเด้งอีก', () => {
  const storage = memoryStorage();
  assert.equal(R.isNoticeOff(storage, 'WAREHOUSE', '2026-12-08'), false, 'ยังไม่เคยติ๊ก = เด้ง');
  assert.equal(R.setNoticeOff(storage, 'WAREHOUSE', '2026-12-08', true), true);
  assert.equal(R.isNoticeOff(storage, 'WAREHOUSE', '2026-12-08'), true);
  assert.equal(R.isNoticeOff(storage, 'WAREHOUSE', '2026-12-09'), false, 'วันถัดไปต้องเด้งใหม่');
  assert.equal(R.isNoticeOff(storage, 'SRC', '2026-12-08'), false, 'ติ๊กของคลังสินค้าไม่ทำให้ SRC เงียบไปด้วย');
  assert.equal(R.setNoticeOff(storage, 'WAREHOUSE', '2026-12-08', false), true);
  assert.equal(R.isNoticeOff(storage, 'WAREHOUSE', '2026-12-08'), false);
  assert.equal(storage.data.size, 0, 'เอาติ๊กออกต้องลบกุญแจ ไม่ทิ้งขยะ');
  // กุญแจเดียวต่อรหัส เขียนทับรายวัน — ไม่สะสมกุญแจเก่า
  R.setNoticeOff(storage, 'SRC', '2026-12-08', true);
  R.setNoticeOff(storage, 'SRC', '2026-12-09', true);
  assert.deepEqual([...storage.data.entries()], [[R.noticeOffKey('SRC'), '2026-12-09']]);
  assert.equal(R.noticeOffKey('SRC'), 'returnRoundNoticeOff:SRC');
});

test('storage ใช้ไม่ได้ (โหมดส่วนตัว/ปิดไว้/ไม่มี) ต้องไม่ทำให้แอปพัง: อ่าน = ยังไม่ปิด · เขียน = บอกว่าจำไม่ได้', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(R.isNoticeOff(broken, 'SRC', '2026-12-08'), false);
  assert.equal(R.setNoticeOff(broken, 'SRC', '2026-12-08', true), false);
  assert.equal(R.setNoticeOff(broken, 'SRC', '2026-12-08', false), false);
  assert.equal(R.isNoticeOff(null, 'SRC', '2026-12-08'), false);
  assert.equal(R.isNoticeOff(undefined, 'SRC', '2026-12-08'), false);
  assert.equal(R.setNoticeOff(null, 'SRC', '2026-12-08', true), false);
});
