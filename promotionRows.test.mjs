import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformWithEsbuild } from 'vite';

// promotionRows.ts ไม่ import อะไร → แปลงด้วย esbuild แล้วโหลดผ่าน data: URL ได้ตรง ๆ (แบบเดียวกับ priceSyncHealth)
const tsPath = fileURLToPath(new URL('./promotionRows.ts', import.meta.url));
const { code } = await transformWithEsbuild(readFileSync(tsPath, 'utf8'), tsPath, { loader: 'ts' });
const rows = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const {
  bangkokToday, isInRange, isNewItem, promotionKey, daysLeft, describeDaysLeft, formatPromoRange, formatMoney, wizardName, describeCondition,
  promoValue, canPrint, isInfoOnly, itemWarnings, describeFacts, formatFreeItemQty, matchesFreeItems, matchesQuery, groupItems, countUnpriced, summarize,
  normalizeQty, parseCart, pruneCart, countLabels, EMPTY_CART, MAX_LABELS_PER_ROW, describePromotionProblem,
  LABELS_PER_SHEET, sheetCount, summarizeCart, groupSelection, fanSlots,
} = rows;

const item = (extra = {}) => ({
  sys_promotion_id: 7, sys_item_id: 501, sys_unit_id: 9, promo_code: 'PR-007', promo_name: 'โปรปีใหม่',
  beg_date: '2026-12-01', end_date: '2026-12-31', wizard_id: 23, result_type: 'F', priority_no: 2,
  opt_condition_value: null, opt_discount_item: null, condition_amount: null, free_items: null,
  sku: '100001', item_name: 'Antacil 1x10', unit: 'แผง', buy_qty: null, free_qty: null, limit_qty: null,
  promo_price: 12, promo_text: null, every_day: true, all_branch: true, all_member: true,
  notify_at: '2026-12-01T00:00:00+07:00', barcode: '8851234567890', price: 15, ...extra,
});

test('bangkokToday: วันที่เวลาไทย — เปลี่ยนวันที่ UTC 17:00 ไม่ขึ้นกับ timezone เครื่อง', () => {
  assert.equal(bangkokToday(Date.parse('2026-12-01T16:59:59Z')), '2026-12-01');
  assert.equal(bangkokToday(Date.parse('2026-12-01T17:00:00Z')), '2026-12-02');
  assert.equal(bangkokToday(new Date('2026-12-31T17:00:00Z')), '2027-01-01');
  assert.equal(bangkokToday(Date.parse('2026-12-01T00:00:00+07:00')), '2026-12-01');
  assert.match(bangkokToday(), /^\d{4}-\d{2}-\d{2}$/);
});

test('isInRange: วันเริ่มและวันสิ้นสุดนับรวม · เมื่อวานหมดแล้ว · พรุ่งนี้ยังไม่เริ่ม', () => {
  const promo = { beg_date: '2026-12-01', end_date: '2026-12-15' };
  assert.equal(isInRange(promo, '2026-11-30'), false, 'ก่อนวันเริ่ม ซ่อน');
  assert.equal(isInRange(promo, '2026-12-01'), true, 'วันเริ่มแสดง');
  assert.equal(isInRange(promo, '2026-12-15'), true, 'วันสิ้นสุดยังแสดงตลอดวัน');
  assert.equal(isInRange(promo, '2026-12-16'), false, 'ผ่านเที่ยงคืนของวันสิ้นสุด = เอาออก');
  assert.equal(isInRange({ beg_date: '2026-12-09', end_date: '2026-12-09' }, '2026-12-09'), true, 'โปรวันเดียว');
});

test('isNewItem: ใหม่เมื่อ notify_at มาหลังเวลารับทราบ · ไม่เคยรับทราบ = 0 · ค่าผิดรูปไม่ใหม่', () => {
  const seen = Date.parse('2026-12-02T10:00:00Z');
  assert.equal(isNewItem({ notify_at: '2026-12-02T10:00:01Z' }, seen), true);
  assert.equal(isNewItem({ notify_at: '2026-12-02T10:00:00Z' }, seen), false, 'เท่ากัน = รับทราบแล้ว');
  assert.equal(isNewItem({ notify_at: '2026-12-01T00:00:00Z' }, seen), false);
  assert.equal(isNewItem({ notify_at: '2026-12-01T00:00:00Z' }, 0), true, 'ไม่เคยกดรับทราบ');
  assert.equal(isNewItem({ notify_at: '1970-01-01T00:00:00Z' }, 0), false, 'แถว seed รอบแรก (epoch) ไม่ใหม่');
  assert.equal(isNewItem({ notify_at: 'ไม่ใช่วันที่' }, 0), false);
});

test('promotionKey ครบสามส่วน — หน่วยต่างกัน = คนละแถว', () => {
  assert.equal(promotionKey(item()), '7:501:9');
  assert.notEqual(promotionKey(item()), promotionKey(item({ sys_unit_id: 10 })));
});

test('daysLeft / describeDaysLeft: นับตามวันที่ปฏิทิน ข้ามเดือน/ปีและปีอธิกสุรทินได้', () => {
  assert.equal(daysLeft('2026-12-15', '2026-12-15'), 0);
  assert.equal(daysLeft('2026-12-16', '2026-12-15'), 1);
  assert.equal(daysLeft('2027-01-01', '2026-12-30'), 2);
  assert.equal(daysLeft('2028-03-01', '2028-02-28'), 2, '2028 มี 29 ก.พ.');
  assert.equal(daysLeft('2026-12-14', '2026-12-15'), -1);
  assert.equal(daysLeft('ผิดรูป', '2026-12-15'), null);
  assert.equal(describeDaysLeft(0), 'สิ้นสุดวันนี้');
  assert.equal(describeDaysLeft(1), 'เหลือ 1 วัน');
  assert.equal(describeDaysLeft(14), 'เหลือ 14 วัน');
  assert.equal(describeDaysLeft(null), '');
});

test('formatPromoRange: ย่อช่วงวัน (พ.ศ. 2 หลัก) ตามเดือน/ปีที่ซ้ำกัน', () => {
  assert.equal(formatPromoRange('2026-12-01', '2026-12-15'), '1–15 ธ.ค. 69');
  assert.equal(formatPromoRange('2026-12-09', '2026-12-09'), '9 ธ.ค. 69');
  assert.equal(formatPromoRange('2026-11-20', '2026-12-10'), '20 พ.ย. – 10 ธ.ค. 69');
  assert.equal(formatPromoRange('2026-12-01', '2027-01-31'), '1 ธ.ค. 69 – 31 ม.ค. 70');
  assert.equal(formatPromoRange('2026-01-05', '2026-01-06'), '5–6 ม.ค. 69');
  assert.equal(formatPromoRange('x', 'y'), 'x – y', 'ผิดรูปไม่ throw');
});

test('formatMoney: แสดงสตางค์เมื่อมี (ไม่ใช้ Math.floor แบบป้าย Price) · คั่นหลักพัน', () => {
  assert.deepEqual(formatMoney(15), { int: '15', dec: '', text: '15' });
  assert.deepEqual(formatMoney(49.5), { int: '49', dec: '.50', text: '49.50' });
  assert.deepEqual(formatMoney(1099.75), { int: '1,099', dec: '.75', text: '1,099.75' });
  assert.deepEqual(formatMoney(4290), { int: '4,290', dec: '', text: '4,290' });
  assert.equal(formatMoney(0).text, '0');
  assert.equal(formatMoney(0.1 + 0.2).text, '0.30', 'ปัดเศษทศนิยมลอยตัวให้ 2 ตำแหน่ง');
});

test('wizardName: 6 แบบที่ R17 ถอดรหัสได้ · อื่น ๆ เป็น "รูปแบบ N" · ไม่มีค่า = ว่าง', () => {
  assert.equal(wizardName(23), 'ซื้อสินค้า ครบจำนวน ตาม Item');
  assert.equal(wizardName(11), 'ซื้อสินค้า ครบมูลค่า');
  assert.equal(wizardName(99), 'รูปแบบ 99');
  assert.equal(wizardName(null), '');
  assert.equal(wizardName(undefined), '');
});

test('describeCondition: ข้อความเงื่อนไขของโปรที่ผู้ใช้ยืนยันและขึ้นหน้าเว็บ (21/3/4 = "ได้ส่วนลดทุกชิ้น" · 11/1/1 = "ลดเฉพาะ x บาทแรก" · 11/2/1 = "ซื้อครบ x บาท") · ชุดค่าอื่น/ข้อมูลไม่ครบ = ว่าง ไม่เดา ไม่แสดงเลขดิบ', () => {
  assert.equal(describeCondition(21, 3, 4), 'ได้ส่วนลดทุกชิ้น', 'โปร 1-31 DEC 2026');
  assert.equal(describeCondition(21, 3, 4, 1), 'ได้ส่วนลดทุกชิ้น', 'จำนวนที่เงื่อนไขกำหนด (1 ชิ้น) ไม่ปนในข้อความนี้');
  // จับคู่ทั้งสามค่าพร้อมกัน — เปลี่ยนค่าใดค่าหนึ่งแล้วต้องไม่ได้ข้อความ (ยังไม่รู้ว่าเลขตัวไหนคุมข้อความไหน)
  for (const [wizard, condition, discount] of [[11, 3, 4], [22, 3, 4], [23, 3, 4], [21, 1, 4], [21, 2, 4], [21, 4, 4], [21, 3, 1], [21, 3, 3], [21, 3, 5], [99, 9, 9]]) {
    assert.equal(describeCondition(wizard, condition, discount, 490), '', `${wizard}/${condition}/${discount} ยังไม่มีข้อความที่ยืนยัน`);
  }
  // ชุดค่าที่ไม่มีข้อความ แม้จะมีจำนวนเงิน: 21/3/2 · 21/3/1 · 21/2/1 และชุดรูปแบบ 11 ที่เลขตัวเลือกต่างจากชุดที่ยืนยัน (ห้ามเดาว่าเป็นข้อความไหน)
  for (const args of [[21, 3, 2, 100], [21, 3, 1, 30], [21, 2, 1, 1], [11, 1, 2, 65], [11, 2, 2, 490], [11, 3, 1, 490], [11, 3, 4, 490], [12, 1, 1, 65], [12, 2, 1, 490]]) {
    assert.equal(describeCondition(...args), '', args.join('/'));
  }
  // ข้อมูลไม่ครบ (ยังไม่ซิงค์ค่า / view รุ่นเก่า) = ว่าง
  for (const args of [[null, 3, 4], [21, null, 4], [21, 3, null], [undefined, undefined, undefined], [21, 3, undefined]]) {
    assert.equal(describeCondition(...args), '');
  }
  assert.doesNotMatch(describeCondition(21, 3, 4), /\d/, 'ข้อความต้องไม่มีเลขดิบของตัวเลือก');
});

test('describeCondition 11/2/1 "ทุกๆ x บาท": "ซื้อครบ x บาท" ตามที่ผู้ใช้ขอ (2026-12-02) · x = มูลค่า (PROCONDITIONVALUE.VALUEA) · ไม่มีจำนวน/ไม่ใช่ตัวเลข/ไม่เกิน 0 = ไม่แสดงเลย (การ์ดข้อมูลยังขึ้นได้ แค่ไม่มีบรรทัดนี้)', () => {
  assert.equal(describeCondition(11, 2, 1, 490), 'ซื้อครบ 490 บาท', 'BMSs 490 free S00159');
  assert.equal(describeCondition(11, 2, 1, 1490), 'ซื้อครบ 1,490 บาท', 'คั่นหลักพัน');
  assert.equal(describeCondition(11, 2, 1, 65.5), 'ซื้อครบ 65.50 บาท');
  assert.equal(describeCondition(11, 2, 1, 490.0), 'ซื้อครบ 490 บาท', '490.0 ไม่ขึ้นทศนิยม');
  for (const bad of [null, undefined, 0, -5, NaN, Infinity, '490', {}]) assert.equal(describeCondition(11, 2, 1, bad), '', `amount = ${String(bad)}`);
  assert.equal(describeCondition(11, 2, 1), '', 'ไม่มีจำนวน = ไม่แสดงเลย ไม่ปล่อย "ซื้อครบ  บาท"');
});

test('describeCondition 11/1/1 "ลดเฉพาะ x บาทแรก": ข้อความจริงใน ProMaxx ของโปร 200776 MYBACIN (ผู้ใช้ส่งภาพหน้าจอ 2026-12-02) · x = มูลค่า 65.00 บาท (PROCONDITIONVALUE.VALUEA) · ไม่มีจำนวน/ไม่ใช่ตัวเลข/ไม่เกิน 0 = ไม่แสดงเลย', () => {
  assert.equal(describeCondition(11, 1, 1, 65), 'ลดเฉพาะ 65 บาทแรก', '200776 MYBACIN');
  assert.equal(describeCondition(11, 1, 1, 1490), 'ลดเฉพาะ 1,490 บาทแรก', 'คั่นหลักพัน');
  assert.equal(describeCondition(11, 1, 1, 65.5), 'ลดเฉพาะ 65.50 บาทแรก');
  assert.equal(describeCondition(11, 1, 1, 65.0), 'ลดเฉพาะ 65 บาทแรก', '65.0 ไม่ขึ้นทศนิยม');
  for (const bad of [null, undefined, 0, -5, NaN, Infinity, '65', {}]) assert.equal(describeCondition(11, 1, 1, bad), '', `amount = ${String(bad)}`);
  assert.equal(describeCondition(11, 1, 1), '', 'ไม่มีจำนวน = ไม่แสดงเลย ไม่ปล่อย "ลดเฉพาะ  บาทแรก"');
  assert.doesNotMatch(describeCondition(11, 1, 1, 65), /ซื้อครบ|ทุกๆ/, 'ไม่เอาคำของชุดอื่น (11/2/1) มาใช้ — ผู้ใช้ยืนยันแล้วว่าชุดนี้คือ "ลดเฉพาะ X บาทแรก"');
});

// สองฝั่งต้องแก้คู่กันเสมอ (promotion-agent.mjs ↔ promotionRows.ts):
//   · ชุดที่ Agent ปล่อยโปรแถมให้ขึ้นแบบพิมพ์ได้ (SHOWN_GIFT_COMBOS — ปัจจุบันว่าง) → เว็บต้องมีข้อความเงื่อนไขที่แสดงจำนวนเงิน และต้องไม่เป็นการ์ดข้อมูล
//   · ชุดที่ Agent ส่งขึ้นเป็นการ์ดข้อมูล (INFO_ONLY_PROMOTION_COMBOS: 11/1/1 · 11/2/1) → เว็บต้องตัดสิน isInfoOnly ตรงกันทุกชุดค่า (ไล่ทุกชุดที่เป็นไปได้ ไม่ใช่แค่ชุดที่รู้จัก)
//     ไม่งั้นการ์ดจะเปิดเข้าไปพิมพ์ได้ (เว็บไม่รู้ว่าเป็นการ์ดข้อมูล) หรือโปรที่ควรพิมพ์ได้กลับกดไม่ได้ (เว็บเข้าใจกว้างเกิน)
test('Agent ↔ เว็บตรงกัน: SHOWN_GIFT_COMBOS ว่าง · ชุดการ์ดข้อมูล (INFO_ONLY_PROMOTION_COMBOS: 11/1/1 · 11/2/1) ตัดสิน isInfoOnly ตรงกันทุกชุดค่า และมีข้อความเงื่อนไขครบ', async () => {
  const { SHOWN_GIFT_COMBOS, INFO_ONLY_PROMOTION_COMBOS, isInfoOnlyPromotion } = await import('./promotion-agent.mjs');
  assert.equal(SHOWN_GIFT_COMBOS.length, 0);
  assert.ok(INFO_ONLY_PROMOTION_COMBOS.length >= 2);
  const keyOf = ({ wizard, condition, discount }) => [wizard, condition, discount].join('/');
  const asRow = ({ wizard, condition, discount }) => ({ wizard_id: wizard, opt_condition_value: condition, opt_discount_item: discount });
  const shown = new Set();
  for (const combo of SHOWN_GIFT_COMBOS) {
    const key = keyOf(combo);
    assert.ok(!shown.has(key), `${key}: ซ้ำ`);
    shown.add(key);
    const text = describeCondition(combo.wizard, combo.condition, combo.discount, 123);
    assert.ok(text.includes('123'), `${key}: เว็บต้องมีข้อความเงื่อนไขที่แสดงจำนวนเงิน (ได้ "${text}")`);
    assert.equal(describeCondition(combo.wizard, combo.condition, combo.discount), '', `${key}: ไม่มีจำนวนเงิน = ไม่แสดงบรรทัด`);
    assert.equal(isInfoOnly(asRow(combo)), false, `${key}: โปรแถมที่ปล่อยให้พิมพ์ได้ต้องไม่เป็นการ์ดข้อมูล`);
  }
  const expectedCondition = { '11/1/1': 'ลดเฉพาะ 123 บาทแรก', '11/2/1': 'ซื้อครบ 123 บาท' };
  const info = new Set();
  for (const combo of INFO_ONLY_PROMOTION_COMBOS) {
    const key = keyOf(combo);
    assert.ok(!shown.has(key), `${key}: อยู่ทั้งรายการที่พิมพ์ได้และรายการการ์ดข้อมูล`);
    assert.ok(!info.has(key), `${key}: ซ้ำ`);
    info.add(key);
    assert.equal(isInfoOnly(asRow(combo)), true, `${key}: เว็บต้องรู้ว่าเป็นการ์ดข้อมูล`);
    assert.equal(describeCondition(combo.wizard, combo.condition, combo.discount, 123), expectedCondition[key], `${key}: การ์ดข้อมูลต้องแสดงบรรทัดเงื่อนไขตามที่ผู้ใช้ยืนยัน`);
    assert.equal(describeCondition(combo.wizard, combo.condition, combo.discount), '', `${key}: ไม่มีจำนวนเงิน = ไม่แสดงบรรทัดเงื่อนไข`);
  }
  assert.deepEqual([...info].sort(), ['11/1/1', '11/2/1']);
  // ไล่ทุกชุดค่าที่เป็นไปได้ (Agent รับตัวเลือกเป็นข้อความจาก CAST varchar · เว็บรับเป็นตัวเลขจาก view)
  let infoCount = 0;
  for (let wizard = 0; wizard <= 30; wizard++) {
    for (let condition = 0; condition <= 9; condition++) {
      for (let discount = 0; discount <= 9; discount++) {
        const agent = isInfoOnlyPromotion({ wizard_id: wizard, opt_condition_value: String(condition), opt_discount_item: String(discount) });
        const web = isInfoOnly({ wizard_id: wizard, opt_condition_value: condition, opt_discount_item: discount });
        assert.equal(web, agent, `${wizard}/${condition}/${discount}: เว็บ ${web} ≠ Agent ${agent}`);
        if (web) infoCount++;
      }
    }
  }
  assert.equal(infoCount, INFO_ONLY_PROMOTION_COMBOS.length, 'จำนวนชุดที่เป็นการ์ดข้อมูลต้องเท่ากับรายการของ Agent');
});

test('groupItems: กลุ่มโปรมี condition ตามชุดตัวเลือกของโปร (+ จำนวนที่เงื่อนไขกำหนด) · ชุดที่ไม่รู้ข้อความ = ว่าง · ไม่ขึ้นกับแถวที่ซ่อน/คำค้น', () => {
  const dec = extra => item({ sys_promotion_id: 307, promo_name: '1-31 DEC 2026', wizard_id: 21, opt_condition_value: 3, opt_discount_item: 4, condition_amount: 1, priority_no: 205, ...extra });
  const mybacin = extra => item({ sys_promotion_id: 305, promo_name: '200776 MYBACIN', wizard_id: 11, opt_condition_value: 1, opt_discount_item: 1, condition_amount: 65, priority_no: 204, promo_price: null, promo_text: null, ...extra });
  const items = [
    dec({ sys_item_id: 1, sku: 'A1', promo_price: null, promo_text: null }), // แถวแรกตาม SKU ไม่มีราคา (ซ่อน) — เงื่อนไขต้องยังถูก
    dec({ sys_item_id: 2, sku: 'B2', item_name: 'Tiger Balm' }),
    mybacin({ sys_item_id: 5, sku: 'E5' }),
    mybacin({ sys_item_id: 6, sku: 'E6', condition_amount: null, sys_promotion_id: 297, promo_name: 'ครบมูลค่า ไม่มีจำนวน', priority_no: 205.5 }),
    item({ sys_promotion_id: 308, promo_name: 'โปรอื่น', wizard_id: 21, opt_condition_value: 1, opt_discount_item: 4, priority_no: 206, sys_item_id: 3, sku: 'C3' }),
    item({ sys_promotion_id: 309, promo_name: 'ยังไม่ซิงค์ตัวเลือก', wizard_id: 21, priority_no: 207, sys_item_id: 4, sku: 'D4' }), // opt_* เป็น null
  ];
  const conditions = groups => groups.map(group => [group.id, group.condition]);
  const expected = [[305, 'ลดเฉพาะ 65 บาทแรก'], [307, 'ได้ส่วนลดทุกชิ้น'], [297, ''], [308, ''], [309, '']];
  assert.deepEqual(conditions(groupItems(items, '2026-12-10', '', 0, { includeUnpriced: false })), expected);
  assert.deepEqual(conditions(groupItems(items, '2026-12-10', '', 0)), expected, 'แสดงแถวไร้ราคาด้วยก็เหมือนกัน');
  assert.deepEqual(conditions(groupItems(items, '2026-12-10', 'Tiger', 0)), [[307, 'ได้ส่วนลดทุกชิ้น']], 'คำค้นไม่ทำให้ข้อความเปลี่ยน');
});

// ───── การ์ดข้อมูลอย่างเดียว (ชุด 11/1/1 `200776 MYBACIN` และชุด 11/2/1 `BMSs 490 free S00159` — ผู้ใช้สั่ง 2026-12-03: โชว์การ์ดเป็นข้อมูล แต่กดเข้าไปพิมพ์ป้ายไม่ได้) ─────
const bmss = extra => item({
  sys_promotion_id: 306, promo_name: 'BMSs 490 free S00159', wizard_id: 11, opt_condition_value: 2, opt_discount_item: 1,
  condition_amount: 490, priority_no: 204, promo_price: null, promo_text: null, ...extra,
});
const mybacin = extra => item({
  sys_promotion_id: 305, promo_name: '200776 MYBACIN', wizard_id: 11, opt_condition_value: 1, opt_discount_item: 1,
  condition_amount: 65, priority_no: 203, promo_price: null, promo_text: null, ...extra,
});

test('isInfoOnly: เฉพาะชุด 11/1/1 และ 11/2/1 · ข้อมูลไม่ครบ/ชุดอื่น = ไม่ใช่ · ไม่ดูราคา (แถวที่ Agent รุ่นเก่าส่งราคามาก็ยังเป็นการ์ดข้อมูล)', () => {
  assert.equal(isInfoOnly(mybacin()), true);
  assert.equal(isInfoOnly(mybacin({ promo_price: 50, promo_text: 'ลดเฉพาะ 65 บาทแรก' })), true, '11/1/1: ราคาที่ค้างจาก Agent รุ่นก่อนต้องไม่ทำให้พิมพ์ได้');
  assert.equal(isInfoOnly(bmss()), true);
  assert.equal(isInfoOnly(bmss({ promo_price: 490, promo_text: 'ซื้อครบ 490' })), true, '11/2/1: ราคาที่ค้างจาก Agent รุ่นก่อนต้องไม่ทำให้พิมพ์ได้');
  for (const extra of [{ opt_condition_value: 3 }, { opt_discount_item: 4 }, { opt_discount_item: 2 }, { wizard_id: 21 }, { wizard_id: 12 }, { wizard_id: null }, { opt_condition_value: null }, { opt_discount_item: null }]) {
    assert.equal(isInfoOnly(bmss(extra)), false, JSON.stringify(extra));
  }
  assert.equal(isInfoOnly({}), false, 'ไม่มีฟิลด์ตัวเลือก (อ็อบเจ็กต์ที่ไม่ใช่แถวเต็ม) ไม่ใช่การ์ดข้อมูล');
  assert.equal(isInfoOnly(item()), false);
});

test('canPrint: การ์ดข้อมูล (11/1/1 · 11/2/1) พิมพ์ป้ายไม่ได้แม้มีราคา/ข้อความโปร (ข้อมูลเก่าของ Agent รุ่นก่อน) · โปร 21/3/4 ยังพิมพ์ได้ · ตัวเลือกยังไม่ซิงค์ = ใช้เกณฑ์ราคา/ข้อความตามเดิม', () => {
  assert.equal(canPrint(mybacin({ promo_price: 50 })), false, '11/1/1 MYBACIN');
  assert.equal(canPrint(mybacin({ promo_price: 0 })), false);
  assert.equal(canPrint(mybacin({ promo_text: 'ลดเฉพาะ 65 บาทแรก' })), false);
  assert.equal(canPrint(bmss({ promo_price: 490 })), false, '11/2/1 BMSs 490');
  assert.equal(canPrint(bmss({ promo_price: 0 })), false);
  assert.equal(canPrint(bmss({ promo_text: 'ลด 10%' })), false);
  assert.equal(canPrint(bmss({ wizard_id: 21, opt_condition_value: 3, opt_discount_item: 4, promo_price: 50 })), true, '21/3/4 โปรลดราคารายเดือน');
  assert.equal(canPrint(bmss({ wizard_id: null, opt_condition_value: null, opt_discount_item: null, promo_price: 12 })), true, 'ยังไม่ซิงค์ตัวเลือก');
  assert.equal(canPrint({ promo_price: 12, promo_text: null }), true, 'อ็อบเจ็กต์ที่มีแค่ราคา/ข้อความ (ไม่มีฟิลด์ตัวเลือก)');
  assert.equal(canPrint({ promo_price: null, promo_text: null }), false);
});

test('groupItems: การ์ดข้อมูล (11/1/1 · 11/2/1) แสดงเสมอ (ไม่ถูกซ่อนด้วยสวิตช์รายการไม่มีราคา) · infoOnly = true · ไม่มีแถวซ่อน/ไม่ใหม่ · เรียงตามความสำคัญเหมือนโปรอื่น · ค้นหาได้ · ข้อความเงื่อนไขขึ้นครบ', () => {
  const items = [
    item({ sys_promotion_id: 7, sys_item_id: 1, sku: 'A1', priority_no: 2 }),
    mybacin({ sys_item_id: 20, sku: '200776', promo_price: 50, notify_at: '2026-12-09T00:00:00+07:00' }), // ราคาค้างจาก Agent รุ่นเก่า
    mybacin({ sys_item_id: 21, sku: '200777', notify_at: '2026-12-09T00:00:00+07:00' }),
    bmss({ sys_item_id: 10, sku: 'B10', notify_at: '2026-12-09T00:00:00+07:00' }),
    bmss({ sys_item_id: 11, sku: 'B11', promo_price: 490, notify_at: '2026-12-09T00:00:00+07:00' }), // ราคาค้างจาก Agent รุ่นเก่า
    item({ sys_promotion_id: 8, sys_item_id: 2, sku: 'C2', priority_no: 400, promo_price: null }),
  ];
  for (const includeUnpriced of [true, false]) {
    const groups = groupItems(items, '2026-12-10', '', 0, { includeUnpriced });
    assert.deepEqual(
      groups.map(group => [group.id, group.infoOnly, group.rows.length, group.hiddenCount, group.newCount]),
      includeUnpriced ? [[7, false, 1, 0, 1], [305, true, 2, 0, 0], [306, true, 2, 0, 0], [8, false, 1, 0, 0]] : [[7, false, 1, 0, 1], [305, true, 2, 0, 0], [306, true, 2, 0, 0]],
      `includeUnpriced = ${includeUnpriced}`,
    );
  }
  assert.deepEqual(groupItems(items, '2026-12-10', 'MYBACIN', 0, { includeUnpriced: false }).map(group => group.id), [305], 'ค้นจากชื่อโปร MYBACIN');
  assert.deepEqual(groupItems(items, '2026-12-10', '200777', 0, { includeUnpriced: false }).map(group => [group.id, group.rows.length]), [[305, 1]], 'ค้นจาก SKU ใน MYBACIN');
  assert.deepEqual(groupItems(items, '2026-12-10', 'BMSs', 0, { includeUnpriced: false }).map(group => group.id), [306], 'ค้นจากชื่อโปร BMSs');
  assert.deepEqual(groupItems(items, '2026-12-10', 'B11', 0, { includeUnpriced: false }).map(group => [group.id, group.rows.length]), [[306, 1]], 'ค้นจาก SKU ใน BMSs');
  const all = groupItems(items, '2026-12-10', '', 0);
  assert.equal(all.find(group => group.id === 305).condition, 'ลดเฉพาะ 65 บาทแรก');
  assert.equal(all.find(group => group.id === 306).condition, 'ซื้อครบ 490 บาท');
  assert.equal(groupItems([mybacin({ condition_amount: null })], '2026-12-10', '', 0)[0].condition, '', '11/1/1 ไม่มีจำนวนเงิน = การ์ดยังขึ้น แต่ไม่มีบรรทัดเงื่อนไข');
  assert.equal(groupItems([bmss({ condition_amount: null })], '2026-12-10', '', 0)[0].condition, '', '11/2/1 ไม่มีจำนวนเงิน = การ์ดยังขึ้น แต่ไม่มีบรรทัดเงื่อนไข');
  assert.deepEqual(groupItems(items, '2027-01-01', '', 0), [], 'หมดช่วงโปร (สิ้นสุด 31 ธ.ค.) = การ์ดข้อมูลก็หายไปเหมือนโปรอื่น');
});

test('groupItems: โปรเดียวกันที่ (ในทางทฤษฎี) มีทั้งแถวชุดการ์ดข้อมูลและแถวชุดอื่นปนกัน = ปฏิบัติเป็นโปรปกติ ไม่ซ่อนแถวที่พิมพ์ได้ (ไม่ว่าแถวไหนมาก่อน)', () => {
  const infoRow = bmss({ sys_item_id: 20, sku: 'M1' });
  const normalRow = bmss({ sys_item_id: 21, sku: 'M2', wizard_id: 21, opt_condition_value: 3, opt_discount_item: 4, promo_price: 50 });
  for (const order of [[infoRow, normalRow], [normalRow, infoRow]]) {
    const groups = groupItems(order, '2026-12-10', '', 0, { includeUnpriced: false });
    assert.equal(groups.length, 1);
    assert.equal(groups[0].infoOnly, false);
    assert.ok(groups[0].rows.some(row => row.sku === 'M2'), 'แถวที่พิมพ์ได้ยังอยู่');
  }
});

test('countUnpriced: ไม่นับแถวของการ์ดข้อมูล (11/1/1 · 11/2/1 — ไม่มีราคาโดยตั้งใจ ไม่ใช่ "รายการที่ยังไม่มีราคา" ที่เปิดสวิตช์ดูได้)', () => {
  const items = [item({ sku: 'A1', promo_price: null }), mybacin({ sys_item_id: 20 }), bmss({ sys_item_id: 10 }), bmss({ sys_item_id: 11, sku: 'B11' })];
  assert.deepEqual(countUnpriced(items, '2026-12-10', ''), { rows: 1, promotions: 1 });
  assert.deepEqual(countUnpriced([mybacin(), bmss()], '2026-12-10', ''), { rows: 0, promotions: 0 });
  assert.deepEqual(countUnpriced([mybacin({ promo_price: 50 }), bmss({ promo_price: 490 })], '2026-12-10', ''), { rows: 0, promotions: 0 }, 'มีราคาค้างจาก Agent รุ่นเก่าก็ไม่นับ');
});

test('summarize: การ์ดข้อมูล (11/1/1 · 11/2/1) นับเป็นโปรโมชั่นที่เห็น แต่ไม่นับเป็นรายการ/พิมพ์ได้/ใหม่ (ไม่ปนเป็น "ไม่มีราคาโปร")', () => {
  const groups = groupItems([
    item({ sku: 'A1' }), item({ sys_item_id: 2, sku: 'A2', promo_price: null }),
    mybacin({ sys_item_id: 20 }), mybacin({ sys_item_id: 21, sku: '200777', promo_price: 50 }),
    bmss({ sys_item_id: 10 }), bmss({ sys_item_id: 11, sku: 'B11', promo_price: 490 }),
  ], '2026-12-10', '', 0);
  assert.equal(groups.length, 3);
  assert.deepEqual(summarize(groups), { promotions: 3, rows: 2, printable: 1, fresh: 1 });
});

test('ตะกร้า: แถวของการ์ดข้อมูล (11/1/1 · 11/2/1) ที่ค้างอยู่ในตะกร้าเก่า (เลือกไว้ตอนที่ยังพิมพ์ได้) ไม่ถูกนับเป็นป้าย/รายการ/แผ่น', () => {
  const printable = item({ sku: 'A1' });
  const staleMybacin = mybacin({ sys_item_id: 20, promo_price: 50 }); // เลือกไว้ตอนที่ MYBACIN ยังพิมพ์ได้
  const staleBmss = bmss({ sys_item_id: 10, promo_price: 490 }); // เลือกไว้ตอนที่ BMSs ยังพิมพ์ได้
  const map = new Map([printable, staleMybacin, staleBmss].map(row => [promotionKey(row), row]));
  const cart = {
    selected: [promotionKey(printable), promotionKey(staleMybacin), promotionKey(staleBmss)],
    qty: { [promotionKey(staleMybacin)]: 25, [promotionKey(staleBmss)]: 40 },
  };
  assert.equal(countLabels(cart, map), 1);
  assert.deepEqual(summarizeCart(cart, map), { items: 1, labels: 1, promotions: 1, sheets: 1 });
  assert.deepEqual(groupSelection([staleMybacin], new Set(cart.selected), cart.qty), { items: 0, labels: 0 });
  assert.deepEqual(groupSelection([staleBmss], new Set(cart.selected), cart.qty), { items: 0, labels: 0 });
});

test('promoValue/canPrint: ราคามาก่อนข้อความ · ราคา 0 ใช้ได้ · ไม่มีทั้งคู่ปริ้นไม่ได้', () => {
  assert.deepEqual(promoValue(item({ promo_price: 12, promo_text: 'ซื้อ 2 แถม 1' })), { kind: 'price', price: 12 });
  assert.deepEqual(promoValue(item({ promo_price: null, promo_text: '  ซื้อ 2 แถม 1 ' })), { kind: 'text', text: 'ซื้อ 2 แถม 1' });
  assert.deepEqual(promoValue(item({ promo_price: 0, promo_text: null })), { kind: 'price', price: 0 });
  assert.deepEqual(promoValue(item({ promo_price: null, promo_text: '   ' })), { kind: 'none' });
  assert.deepEqual(promoValue(item({ promo_price: NaN, promo_text: null })), { kind: 'none' });
  assert.equal(canPrint(item({ promo_price: null, promo_text: null })), false);
  assert.equal(canPrint(item({ promo_price: 0 })), true);
  assert.equal(canPrint(item({ promo_price: null, promo_text: 'ลด 10%' })), true);
});

test('itemWarnings: ราคาโปรไม่ต่ำกว่าปกติ/ไม่มีบาร์โค้ด/ไม่มีราคาปกติ เป็น warn · เงื่อนไขสาขา-วัน-สมาชิกเป็น info', () => {
  const codes = value => itemWarnings(value).map(w => `${w.level}:${w.code}`);
  assert.deepEqual(codes(item()), []);
  assert.deepEqual(codes(item({ promo_price: 15 })), ['warn:price-not-lower']);
  assert.deepEqual(codes(item({ promo_price: 20 })), ['warn:price-not-lower']);
  assert.deepEqual(codes(item({ barcode: null })), ['warn:no-barcode']);
  assert.deepEqual(codes(item({ barcode: '' })), ['warn:no-barcode']);
  assert.deepEqual(codes(item({ price: null })), ['warn:no-price']);
  assert.deepEqual(codes(item({ price: null, promo_price: 20 })), ['warn:no-price'], 'ไม่มีราคาปกติ = เทียบไม่ได้');
  assert.deepEqual(codes(item({ sys_unit_id: 0, barcode: null, price: null })), ['warn:no-barcode', 'warn:no-price', 'info:no-unit']);
  assert.deepEqual(codes(item({ all_branch: false, every_day: false, all_member: false })),
    ['info:not-all-branch', 'info:not-every-day', 'info:not-all-member']);
  assert.deepEqual(codes(item({ all_branch: null, every_day: null, all_member: null })), [], 'ไม่รู้ค่า ≠ ไม่ใช่ทั้งหมด');
  assert.deepEqual(codes(item({ promo_price: null, promo_text: 'ซื้อ 2 แถม 1' })), [], 'โปรแบบข้อความไม่เทียบราคา');
});

test('describeFacts: สรุปจำนวนซื้อ/แถม/จำกัด จาก ProMaxx เป็นข้อความประกอบ', () => {
  assert.equal(describeFacts({ buy_qty: 2, free_qty: 1, limit_qty: null }), 'จำนวนที่ต้องซื้อ 2 · จำนวนแถม 1');
  assert.equal(describeFacts({ buy_qty: null, free_qty: null, limit_qty: 3 }), 'จำกัด 3');
  assert.equal(describeFacts({ buy_qty: null, free_qty: null, limit_qty: null }), '');
});

test('matchesQuery: ทุกคำต้องเจอ ไม่สนตัวพิมพ์ ค้นได้ทั้ง SKU/ชื่อ/หน่วย/ชื่อโปร/รหัสโปร/บาร์โค้ด', () => {
  const row = item();
  assert.equal(matchesQuery(row, ''), true);
  assert.equal(matchesQuery(row, '   '), true);
  assert.equal(matchesQuery(row, '100001'), true);
  assert.equal(matchesQuery(row, 'ANTACIL'), true);
  assert.equal(matchesQuery(row, 'antacil แผง'), true);
  assert.equal(matchesQuery(row, 'antacil กล่อง'), false, 'ทุกคำต้องเจอ');
  assert.equal(matchesQuery(row, 'ปีใหม่'), true);
  assert.equal(matchesQuery(row, 'pr-007'), true);
  assert.equal(matchesQuery(row, '8851234567890'), true);
  assert.equal(matchesQuery(item({ item_name: null, unit: null, promo_name: null, promo_code: null, barcode: null }), 'abc'), false);
});

test('formatFreeItemQty: จัดรูปแบบจำนวน+หน่วยของสินค้าแถม · ไม่มีหน่วย fallback เป็น "หน่วย" · ไม่มีจำนวนบวก = ว่าง', () => {
  assert.equal(formatFreeItemQty({ qty: 1, unit: 'กล่อง' }), '1 กล่อง');
  assert.equal(formatFreeItemQty({ qty: 1, unit: null }), '1 หน่วย');
  assert.equal(formatFreeItemQty({ qty: 1.5, unit: '   ' }), '1.5 หน่วย');
  assert.equal(formatFreeItemQty({ qty: 1000, unit: 'เม็ด' }), '1,000 เม็ด');
  assert.equal(formatFreeItemQty({ qty: null, unit: 'กล่อง' }), '');
  assert.equal(formatFreeItemQty({ qty: 0, unit: 'กล่อง' }), '');
  assert.equal(formatFreeItemQty({ qty: Number.NaN, unit: 'กล่อง' }), '');
});

test('matchesFreeItems และ groupItems.freeItems: ค้นหาของแถมได้จาก SKU/ชื่อ/หน่วย โดยไม่ปนกับ matchesQuery ของรายการร่วม', () => {
  const gift = [
    { sku: 'S00159', name: "BMs ACEROLA 15's", unit: 'กล่อง', qty: 1 },
    { sku: null, name: 'ชุดวิตามินรวม', unit: 'ชุด', qty: 2 },
  ];
  assert.equal(matchesFreeItems(gift, 'S00159'), true);
  assert.equal(matchesFreeItems(gift, 'acerola กล่อง'), true);
  assert.equal(matchesFreeItems(gift, 'วิตามิน 2'), false, 'ไม่ค้นจากตัวเลข qty อย่างเดียวที่ไม่ได้อยู่ในชื่อ/SKU/หน่วย');
  assert.equal(matchesFreeItems(gift, 'วิตามิน ชุด'), true);
  assert.equal(matchesFreeItems(gift, ''), false);
  assert.equal(matchesFreeItems([], 'S00159'), false);

  const rowWithGift = bmss({ free_items: gift, promo_name: 'โปรเดือนธันวาคม' });
  assert.equal(matchesQuery(rowWithGift, 'acerola'), false, 'matchesQuery ใน Popup รายการร่วมต้องไม่ matched คำของแถม');
  const groups = groupItems([bmss({ sys_item_id: 1, free_items: null }), bmss({ sys_item_id: 2, free_items: gift })], '2026-12-10', '', 0);
  assert.deepEqual(groups[0].freeItems, gift);
  assert.deepEqual(groupItems([item()], '2026-12-10', '', 0)[0].freeItems, []);
});

test('groupItems: เฉพาะโปรที่อยู่ในช่วงวันนี้ จัดกลุ่มตามโปร เรียงตามความสำคัญแล้วรหัส · แถวเรียงตาม SKU', () => {
  const items = [
    item({ sys_promotion_id: 7, sys_item_id: 502, sku: '100002', priority_no: 2 }),
    item({ sys_promotion_id: 7, sys_item_id: 501, sku: '100001', priority_no: 2 }),
    item({ sys_promotion_id: 3, sys_item_id: 600, sku: '100600', priority_no: 1, promo_name: 'โปรสำคัญ' }),
    item({ sys_promotion_id: 9, sys_item_id: 700, sku: '100700', priority_no: null, promo_name: 'ไม่มีความสำคัญ' }),
    item({ sys_promotion_id: 4, sys_item_id: 800, sku: '100800', beg_date: '2026-12-20', end_date: '2026-12-31' }), // ยังไม่เริ่ม
    item({ sys_promotion_id: 5, sys_item_id: 900, sku: '100900', beg_date: '2026-11-01', end_date: '2026-11-30' }), // หมดแล้ว
  ];
  const groups = groupItems(items, '2026-12-10', '', 0);
  assert.deepEqual(groups.map(g => g.id), [3, 7, 9]);
  assert.deepEqual(groups[1].rows.map(r => r.sku), ['100001', '100002']);
  assert.equal(groups[0].name, 'โปรสำคัญ');
  assert.equal(groups.flatMap(g => g.rows).length, 4);
});

test('groupItems ข้ามเที่ยงคืนเวลาไทย: ของวันสิ้นสุดหายไปเอง และของวันเริ่มโผล่ขึ้นมา โดยไม่ต้องดึงข้อมูลใหม่', () => {
  const items = [
    item({ sys_promotion_id: 1, sku: 'A', beg_date: '2026-12-01', end_date: '2026-12-15' }),
    item({ sys_promotion_id: 2, sku: 'B', beg_date: '2026-12-16', end_date: '2026-12-31' }),
  ];
  assert.deepEqual(groupItems(items, '2026-12-15', '', 0).map(g => g.id), [1], 'วันสิ้นสุด: ยังแสดง');
  assert.deepEqual(groupItems(items, '2026-12-16', '', 0).map(g => g.id), [2], 'ผ่านเที่ยงคืน: โปรเดิมหาย โปรใหม่ขึ้น');
  assert.deepEqual(groupItems(items, '2027-01-01', '', 0), [], 'หมดทุกโปร = ว่าง ไม่ใช่ error');
});

test('groupItems: คำค้นซ่อนกลุ่มที่ไม่มีแถวตรง · นับแถวใหม่ต่อกลุ่ม', () => {
  const items = [
    item({ sys_promotion_id: 1, sys_item_id: 1, sku: 'A1', item_name: 'Alpha', notify_at: '2026-12-05T00:00:00Z' }),
    item({ sys_promotion_id: 1, sys_item_id: 2, sku: 'A2', item_name: 'Beta', notify_at: '2026-12-01T00:00:00Z' }),
    item({ sys_promotion_id: 2, sys_item_id: 3, sku: 'B1', item_name: 'Gamma', notify_at: '2026-12-06T00:00:00Z' }),
  ];
  const seen = Date.parse('2026-12-02T00:00:00Z');
  const all = groupItems(items, '2026-12-10', '', seen);
  assert.deepEqual(all.map(g => [g.id, g.rows.length, g.newCount]), [[1, 2, 1], [2, 1, 1]]);
  const filtered = groupItems(items, '2026-12-10', 'gamma', seen);
  assert.deepEqual(filtered.map(g => g.id), [2]);
  assert.deepEqual(groupItems(items, '2026-12-10', 'ไม่มีสินค้านี้', seen), []);
});

test('summarize: จำนวนโปร/แถว/แถวที่ปริ้นได้/แถวใหม่ — แถวที่ปริ้นไม่ได้ไม่นับเป็นใหม่', () => {
  const groups = groupItems([
    item({ sys_promotion_id: 1, sys_item_id: 1, notify_at: '2026-12-05T00:00:00Z' }),
    item({ sys_promotion_id: 1, sys_item_id: 2, promo_price: null, promo_text: null, notify_at: '2026-12-05T00:00:00Z' }),
    item({ sys_promotion_id: 2, sys_item_id: 3, notify_at: '2026-11-01T00:00:00Z' }),
  ], '2026-12-10', '', Date.parse('2026-12-01T00:00:00Z'));
  // แถวที่ 2 ใหม่ตาม notify_at แต่ไม่มีราคา/ข้อความโปร → ไม่นับ (ตรงกับ promotion_unread_count ฝั่ง SQL)
  assert.deepEqual(summarize(groups), { promotions: 2, rows: 3, printable: 2, fresh: 1 });
  assert.deepEqual(summarize([]), { promotions: 0, rows: 0, printable: 0, fresh: 0 });
});

// โปร "BMSs 490 free S00159" (ฝ่ายขายยืนยัน 2026-12-02): ลดจริงแค่ SKU 500084 แต่ ProMaxx ลิสต์สินค้า "นับตามเงื่อนไข" อีกหลายรายการ
const bmsPromoItems = () => [
  item({ sys_promotion_id: 306, sys_item_id: 1, sku: '500084', item_name: "BMs Lutein-Vs 60's", promo_price: 490 }),
  item({ sys_promotion_id: 306, sys_item_id: 2, sku: '500085', item_name: 'BMs Vitamin C', promo_price: null, promo_text: null }),
  item({ sys_promotion_id: 306, sys_item_id: 3, sku: '500086', item_name: 'BMs Zinc', promo_price: null, promo_text: '  ' }),
  item({ sys_promotion_id: 305, sys_item_id: 4, sku: '200776', item_name: 'MYBACIN', promo_price: 120 }),
  item({ sys_promotion_id: 308, sys_item_id: 5, sku: '300001', item_name: 'โปรที่ไม่มีแถวมีราคาเลย', promo_price: null, promo_text: null }),
  item({ sys_promotion_id: 309, sys_item_id: 6, sku: '300002', promo_price: null, promo_text: null, beg_date: '2026-12-20', end_date: '2026-12-31' }), // ยังไม่เริ่ม
];

test('groupItems: ค่าเริ่มต้นแสดงทุกแถว · includeUnpriced=false ซ่อนแถวที่ปริ้นไม่ได้และนับไว้ใน hiddenCount', () => {
  const today = '2026-12-10';
  const shown = groupItems(bmsPromoItems(), today, '', 0);
  assert.deepEqual(shown.map(g => [g.id, g.rows.length, g.hiddenCount]), [[305, 1, 0], [306, 3, 0], [308, 1, 0]], 'ไม่ส่ง options = พฤติกรรมเดิม');
  assert.deepEqual(groupItems(bmsPromoItems(), today, '', 0, { includeUnpriced: true }).map(g => g.rows.length), [1, 3, 1]);

  const hidden = groupItems(bmsPromoItems(), today, '', 0, { includeUnpriced: false });
  assert.deepEqual(hidden.map(g => [g.id, g.rows.length, g.hiddenCount]), [[305, 1, 0], [306, 1, 2]],
    'โปร 306 เหลือแถวที่ลดจริง 1 แถว ซ่อน 2 · โปร 308 ไม่มีแถวให้เห็น = ไม่สร้างกลุ่ม · โปร 309 ยังไม่เริ่ม = ไม่นับที่ไหนเลย');
  assert.deepEqual(hidden[1].rows.map(r => r.sku), ['500084']);
  assert.ok(hidden.flatMap(g => g.rows).every(canPrint), 'ที่เหลือพิมพ์ได้ทุกแถว');
  // seenMs = 0 = ไม่เคยกดรับทราบ → 2 แถวที่พิมพ์ได้เป็น "ใหม่" ทั้งคู่ (แถวไร้ราคาที่ซ่อนอยู่ไม่เข้ามานับ)
  assert.deepEqual(summarize(hidden), { promotions: 2, rows: 2, printable: 2, fresh: 2 });
});

test('groupItems/countUnpriced: คำค้นกรองก่อนนับ — จำนวนที่ซ่อนตรงกับสิ่งที่ค้นอยู่ · นอกช่วงวันไม่นับ', () => {
  const today = '2026-12-10';
  const none = { includeUnpriced: false };
  assert.deepEqual(countUnpriced(bmsPromoItems(), today, ''), { rows: 3, promotions: 2 }, '500085 + 500086 (โปร 306) + 300001 (โปร 308)');
  // ค้นแถวที่ลดจริง: ไม่มีอะไรถูกซ่อน
  assert.deepEqual(countUnpriced(bmsPromoItems(), today, '500084'), { rows: 0, promotions: 0 });
  assert.deepEqual(groupItems(bmsPromoItems(), today, '500084', 0, none).map(g => [g.id, g.rows.length, g.hiddenCount]), [[306, 1, 0]]);
  // ค้นแถวที่ไม่มีราคา: ไม่เหลือกลุ่มให้เห็น แต่รู้ว่าซ่อนอยู่ 1 (หน้าเว็บใช้บอก "ซ่อนอยู่ กดแสดงเพื่อดู")
  assert.deepEqual(groupItems(bmsPromoItems(), today, '500085', 0, none), []);
  assert.deepEqual(countUnpriced(bmsPromoItems(), today, '500085'), { rows: 1, promotions: 1 });
  // ค้นชื่อโปร: ทั้งโปรตรงเงื่อนไข
  assert.deepEqual(countUnpriced(bmsPromoItems().map(i => ({ ...i, promo_name: i.sys_promotion_id === 306 ? 'BMSs 490 free S00159' : 'โปรอื่น' })), today, 'bmss'),
    { rows: 2, promotions: 1 });
  // ข้ามเที่ยงคืนวันสิ้นสุด: แถวหมดช่วงแล้วไม่ถูกนับว่าซ่อน
  assert.deepEqual(countUnpriced(bmsPromoItems(), '2027-01-01', ''), { rows: 0, promotions: 0 });
  assert.deepEqual(countUnpriced([], today, ''), { rows: 0, promotions: 0 });
});

test('groupItems: ป้าย NEW นับเฉพาะแถวที่ปริ้นได้ ไม่ว่าจะซ่อนหรือแสดงแถวไร้ราคา', () => {
  const seen = Date.parse('2026-12-01T00:00:00Z');
  const newItems = [
    item({ sys_promotion_id: 1, sys_item_id: 1, notify_at: '2026-12-05T00:00:00Z' }),
    item({ sys_promotion_id: 1, sys_item_id: 2, promo_price: null, promo_text: null, notify_at: '2026-12-05T00:00:00Z' }),
  ];
  assert.equal(groupItems(newItems, '2026-12-10', '', seen)[0].newCount, 1, 'แสดงทุกแถว: แถวไร้ราคาไม่นับเป็นใหม่');
  assert.equal(groupItems(newItems, '2026-12-10', '', seen, { includeUnpriced: false })[0].newCount, 1);
});

test('normalizeQty: จำนวนป้าย 1–99 เป็นจำนวนเต็มเสมอ', () => {
  assert.equal(normalizeQty(3), 3);
  assert.equal(normalizeQty('5'), 5);
  assert.equal(normalizeQty(2.9), 2);
  assert.equal(normalizeQty(0), 1);
  assert.equal(normalizeQty(-4), 1);
  assert.equal(normalizeQty('abc'), 1);
  assert.equal(normalizeQty(null), 1);
  assert.equal(normalizeQty(1000), MAX_LABELS_PER_ROW);
});

test('parseCart: ค่าใน localStorage ผิดรูปแบบ = ตะกร้าว่าง ไม่ throw · กรองคีย์ซ้ำ/ชนิดผิด', () => {
  assert.equal(parseCart(null), EMPTY_CART);
  assert.equal(parseCart(''), EMPTY_CART);
  assert.equal(parseCart('{ไม่ใช่ json'), EMPTY_CART);
  assert.equal(parseCart('123'), EMPTY_CART);
  assert.equal(parseCart('null'), EMPTY_CART);
  assert.deepEqual(parseCart(JSON.stringify({ selected: ['1:2:3', '1:2:3', 5, '4:5:6'], qty: { '1:2:3': 4, '4:5:6': 'x', '9:9:9': 500 } })),
    { selected: ['1:2:3', '4:5:6'], qty: { '1:2:3': 4, '4:5:6': 1, '9:9:9': 99 } });
  assert.deepEqual(parseCart(JSON.stringify({ selected: 'ไม่ใช่อาร์เรย์', qty: 7 })), { selected: [], qty: {} });
});

test('pruneCart: ตัดคีย์ที่ไม่อยู่ในรายการแล้ว · ไม่มีอะไรเปลี่ยน = คืนอ็อบเจ็กต์เดิม (กัน re-render)', () => {
  const cart = { selected: ['1:1:1', '2:2:2'], qty: { '1:1:1': 3, '2:2:2': 2, '3:3:3': 5 } };
  const pruned = pruneCart(cart, new Set(['1:1:1']));
  assert.deepEqual(pruned, { selected: ['1:1:1'], qty: { '1:1:1': 3 } });
  const same = { selected: ['1:1:1'], qty: { '1:1:1': 3 } };
  assert.equal(pruneCart(same, new Set(['1:1:1', '9:9:9'])), same);
  assert.deepEqual(pruneCart(cart, new Set()), { selected: [], qty: {} });
});

test('countLabels: นับเฉพาะแถวที่ติ๊กและปริ้นได้ × จำนวนป้าย (ไม่มีจำนวน = 1)', () => {
  const a = item({ sys_item_id: 1 }), b = item({ sys_item_id: 2, promo_price: null, promo_text: null }), c = item({ sys_item_id: 3 });
  const byKey = new Map([a, b, c].map(row => [promotionKey(row), row]));
  const cart = { selected: [promotionKey(a), promotionKey(b), promotionKey(c), 'หายไปแล้ว'], qty: { [promotionKey(a)]: 3 } };
  assert.equal(countLabels(cart, byKey), 4, 'a×3 + c×1 (b ปริ้นไม่ได้ และคีย์ที่หายไม่นับ)');
  assert.equal(countLabels(EMPTY_CART, byKey), 0);
});

test('sheetCount: A4 แนวนอน 30 ป้าย/แผ่น ปัดขึ้น · 30 = 1 แผ่น · 31 = 2 แผ่น (ตรงกับที่พิมพ์ PDF จริง)', () => {
  assert.equal(LABELS_PER_SHEET, 30);
  assert.equal(sheetCount(0), 0);
  assert.equal(sheetCount(1), 1);
  assert.equal(sheetCount(30), 1);
  assert.equal(sheetCount(31), 2);
  assert.equal(sheetCount(60), 2);
  assert.equal(sheetCount(61), 3);
  assert.equal(sheetCount(-5), 0, 'ค่าติดลบไม่ใช่จำนวนแผ่น');
  assert.equal(sheetCount(Number.NaN), 0);
});

test('summarizeCart: ตะกร้าข้ามโปร — นับเฉพาะแถวที่ติ๊กและปริ้นได้ · จำนวนโปรที่มีของ · แผ่น A4 · ตรงกับ countLabels', () => {
  const a = item({ sys_promotion_id: 1, sys_item_id: 1 });
  const b = item({ sys_promotion_id: 1, sys_item_id: 2 });
  const c = item({ sys_promotion_id: 2, sys_item_id: 3 });
  const noPrice = item({ sys_promotion_id: 2, sys_item_id: 4, promo_price: null, promo_text: null });
  const byKey = new Map([a, b, c, noPrice].map(row => [promotionKey(row), row]));
  const cart = {
    selected: [promotionKey(a), promotionKey(b), promotionKey(c), promotionKey(noPrice), 'หายไปแล้ว'],
    qty: { [promotionKey(a)]: 20, [promotionKey(c)]: 11 },
  };
  // a×20 + b×1 (ไม่มีจำนวน = 1) + c×11 = 32 ป้าย · noPrice ปริ้นไม่ได้ · คีย์ที่หายไปไม่นับ
  assert.deepEqual(summarizeCart(cart, byKey), { items: 3, labels: 32, promotions: 2, sheets: 2 });
  assert.equal(summarizeCart(cart, byKey).labels, countLabels(cart, byKey), 'ต้องเท่ากับ countLabels เดิมเสมอ');
  assert.deepEqual(summarizeCart(EMPTY_CART, byKey), { items: 0, labels: 0, promotions: 0, sheets: 0 });
  // เลือกจากโปรเดียว = 1 โปร
  assert.equal(summarizeCart({ selected: [promotionKey(a), promotionKey(b)], qty: {} }, byKey).promotions, 1);
  // ตะกร้าที่มีแต่แถวปริ้นไม่ได้ = ว่าง (ไม่ใช่ 1 รายการ 0 ป้าย)
  assert.deepEqual(summarizeCart({ selected: [promotionKey(noPrice)], qty: {} }, byKey), { items: 0, labels: 0, promotions: 0, sheets: 0 });
});

test('groupSelection: เลือกแล้วในโปรหนึ่ง ๆ — แถวที่ปริ้นได้และติ๊กไว้เท่านั้น · จำนวนป้ายเริ่มต้น 1', () => {
  const a = item({ sys_item_id: 1 }), b = item({ sys_item_id: 2 }), c = item({ sys_item_id: 3, promo_price: null, promo_text: null }), d = item({ sys_item_id: 4 });
  const selected = new Set([promotionKey(a), promotionKey(c), promotionKey(d)]);
  const qty = { [promotionKey(a)]: 3, [promotionKey(d)]: 2, [promotionKey(b)]: 9 };
  assert.deepEqual(groupSelection([a, b, c], selected, qty), { items: 1, labels: 3 }, 'b ไม่ได้ติ๊ก (แม้มีจำนวน) · c ปริ้นไม่ได้');
  assert.deepEqual(groupSelection([a, b, c, d], selected, qty), { items: 2, labels: 5 });
  assert.deepEqual(groupSelection([b, c], selected, qty), { items: 0, labels: 0 });
  assert.deepEqual(groupSelection([], selected, qty), { items: 0, labels: 0 });
  assert.deepEqual(groupSelection([a], new Set([promotionKey(a)]), {}), { items: 1, labels: 1 });
});

test('fanSlots: พัดป้ายบนการ์ดโปร — สูงสุด 3 ใบ · 1 ใบอยู่กลาง · 2 ใบซ้าย-ขวา · ไม่มีป้ายไม่วาดอะไร', () => {
  assert.deepEqual(fanSlots(0), []);
  assert.deepEqual(fanSlots(1), ['mid']);
  assert.deepEqual(fanSlots(2), ['left', 'right']);
  assert.deepEqual(fanSlots(3), ['left', 'mid', 'right']);
  assert.deepEqual(fanSlots(40), ['left', 'mid', 'right'], 'โปรที่มีหลายสิบรายการ ก็โชว์แค่ 3 ใบ');
  assert.deepEqual(fanSlots(-1), []);
});

test('describePromotionProblem: ข้อความ tooltip ของแถบเตือน แยกรอบล้ม/ไม่ได้ตรวจเกินกำหนด/ไม่เคยตรวจ', () => {
  const now = Date.parse('2026-12-03T10:00:00Z');
  assert.match(describePromotionProblem({ kind: 'error', since: '2026-12-03T01:05:00Z' }, now), /^รอบตรวจโปรโมชั่นล่าสุดล้มเหลว \(.*\) — ข้อมูลโปรโมชั่นที่เห็นอาจไม่ใช่ล่าสุด/);
  assert.match(describePromotionProblem({ kind: 'error', since: null }, now), /^รอบตรวจโปรโมชั่นล่าสุดล้มเหลว — /);
  assert.match(describePromotionProblem({ kind: 'stale', since: null }, now), /^ยังไม่เคยตรวจโปรโมชั่นสำเร็จ/);
  assert.match(describePromotionProblem({ kind: 'stale', since: '2026-12-01T01:05:00Z' }, now), /ไม่ได้ตรวจโปรโมชั่นมาแล้ว 2 วัน/);
  assert.match(describePromotionProblem({ kind: 'stale', since: '2026-12-03T05:00:00Z' }, now), /ไม่ได้ตรวจโปรโมชั่นมาแล้ว 5 ชั่วโมง/);
  assert.ok(!describePromotionProblem({ kind: 'stale', since: null }, now).includes('ราคา'), 'ต้องไม่หลุดข้อความของ Price');
});
