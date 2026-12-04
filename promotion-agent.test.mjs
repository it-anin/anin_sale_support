import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  PROMOTION_SQL, PROMOTION_SKIPPED_SQL, PROMOTION_CONDITION_SQL, PROMOTION_FREE_ITEMS_SQL, isPermissionDenied,
  conditionAmountsByPromotion, freeItemsByPromotion, buildPromotionRows, promotionHash, pushPromotionSnapshot, bangkokDate,
  scheduledPromotionDate, createPromotionJobs, createPromotionFailureReporter, createSource, loadPromotionConfig,
  sqlForSsms, describeDryRun, describeOptionCombos, main, computeLevelPrice, PROMO_PRICE_LEVEL, BASE_PRICE_LEVEL,
  SHOWN_GIFT_COMBOS, INFO_ONLY_PROMOTION_COMBOS, isShownGiftPromotion, isInfoOnlyPromotion, skippedAfterShownGifts,
} from './promotion-agent.mjs';
import { assertReadOnlySql } from './mssql-readonly.mjs';

const raw = (extra = {}) => ({
  sys_promotion_id: 7, promo_code: 'PR-007  ', promo_name: ' โปรปีใหม่ ', beg_date: '2026-12-01', end_date: '2026-12-31',
  wizard_id: 23, result_type: 'F   ', priority_no: 2, opt_condition_value: '3', opt_discount_item: '4', buy_qty: '2.0000', limit_qty: null, every_day: 1, all_branch: 1, all_member: 0,
  select_item_no: 1, sys_item_id: 501, sku: '100001 ', item_name: ' ยาทดสอบ 500 mg\r\nหมายเหตุ ', item_used: 1, item_on_report: 1,
  sys_unit_id: 9, unit: ' แผง ', free_qty: '1.0000', price_formula: null, level0_price: null, one_price_all_branch: 1, promo_text: null, ...extra,
});
const env = values => name => values[name] ?? null;
const credentials = { MSSQL_SERVER: 'local-test', MSSQL_DATABASE: 'test', MSSQL_USER: 'readonly', MSSQL_PASSWORD: 'test-only' };

test('SQL อ่านอย่างเดียวและตรงกับ R17.103 ก้อน I + L: ราคาโปรอ่านจาก ITEMPRICELEVEL เฉพาะระดับ 9 (+ฐานระดับ 0) ไม่แตะ ITEMBARCODE/ราคาทุน, @today เป็น date ทุกก้อน', () => {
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
  assert.doesNotMatch(PROMOTION_SQL + PROMOTION_SKIPPED_SQL, /ITEMBARCODE|NOLOCK|@days|FMLDISCOUNT|BOTTOMPRICE|TOPPRICE/i);
  // 🚨 ITEMPRICELEVEL ระดับ 4 = ราคาทุน (ห้ามขึ้นตารางที่ anon อ่านได้) — SQL อ่านได้แค่ระดับ 9 (ราคาโปร) กับ 0 (ฐานของสูตร %/+/-)
  assert.deepEqual([PROMO_PRICE_LEVEL, BASE_PRICE_LEVEL], [9, 0]);
  assert.equal(PROMOTION_SQL.match(/LEVELNO/g).length, 4, 'ทุกการอ้างถึง LEVELNO ต้องเป็นรูป "= ตัวเลข" ที่ตรวจด้านล่าง (ห้าม >, IN, BETWEEN)');
  assert.deepEqual([...PROMOTION_SQL.matchAll(/PL\.LEVELNO = (\d+)\)/g)].map(match => Number(match[1])).sort((a, b) => a - b), [0, 0, 9, 9], 'ก้อน I และ L ก้อนละ ระดับ 0 กับ 9');
  assert.equal(PROMOTION_SQL.match(/FROM ITEMPRICELEVEL PL\b/g).length, 4);
  // ต้องเป็น scalar subquery ที่ครอบด้วย MAX(): SQL Server ตอบ "Subquery returned more than 1 value" ถ้า ITEMPRICELEVEL มีแถวซ้ำ (SQLite ใน fixture ไม่เตือนข้อนี้ จึงตรวจจากข้อความ SQL)
  assert.equal(PROMOTION_SQL.match(/\(SELECT MAX\(PL\.FMLPRICE\) FROM ITEMPRICELEVEL PL/g).length, 2);
  assert.equal(PROMOTION_SQL.match(/\(SELECT CAST\(MAX\(PL\.PRICE\) AS varchar\(40\)\) FROM ITEMPRICELEVEL PL/g).length, 2);
  assert.match(PROMOTION_SQL, /AS price_formula/);
  assert.match(PROMOTION_SQL, /AS level0_price/);
  assert.doesNotMatch(PROMOTION_SKIPPED_SQL, /ITEMPRICELEVEL/);
  // คำสั่งจำนวนที่เงื่อนไขกำหนด: อ่านเฉพาะ 4 คอลัมน์ของ PROCONDITIONVALUE — ไม่ใช้ * และไม่แตะคอลัมน์ผลลัพธ์ของตารางนั้น (PROFIXPRICE / PROFML… / PROFIXPRICELEVEL ไม่ได้ใช้)
  assert.equal(assertReadOnlySql(PROMOTION_CONDITION_SQL), PROMOTION_CONDITION_SQL);
  assert.match(PROMOTION_CONDITION_SQL, /FROM PROCONDITIONVALUE CV\b/);
  assert.match(PROMOTION_CONDITION_SQL, /JOIN PROMOTION P ON P\.SYSPROMOTIONID = CV\.SYSPROMOTIONID/);
  assert.match(PROMOTION_CONDITION_SQL, /P\.FACTIVE = 1 AND P\.ENDDATE >= CAST\(@today AS date\)/);
  assert.doesNotMatch(PROMOTION_CONDITION_SQL, /SELECT\s+\*|,\s*\*|\*\s*FROM|PROFIX|PROFML|PRORESULT|TRANPROMOTION|VALUEB/i);
  assert.deepEqual([...new Set([...PROMOTION_CONDITION_SQL.matchAll(/\bCV\.([A-Z_]+)\b/g)].map(match => match[1]))].sort(), ['OPERATOR', 'SYSCONDITIONNO', 'SYSPROMOTIONID', 'VALUEA']);
  assert.doesNotMatch(PROMOTION_CONDITION_SQL, /OPTCONDITIONVALUE|OPTPRODISCITEM|FNOTJOINTOTHERPROMOTION/, 'ไม่ปนกับตัวเลือกของโปร');
  // คำสั่งสินค้าแถม: อ่านอย่างเดียว + ไม่แตะราคา/บาร์โค้ด
  assert.equal(assertReadOnlySql(PROMOTION_FREE_ITEMS_SQL), PROMOTION_FREE_ITEMS_SQL);
  assert.match(PROMOTION_FREE_ITEMS_SQL, /FROM PROFREEITEM F\b/);
  assert.match(PROMOTION_FREE_ITEMS_SQL, /P\.FACTIVE = 1 AND P\.ENDDATE >= CAST\(@today AS date\)/);
  assert.doesNotMatch(PROMOTION_FREE_ITEMS_SQL, /ITEMPRICELEVEL|ITEMBARCODE|SELECT\s+\*/i);
});

test('ด่าน read-only ปฏิเสธคำเขียนและ ";" แม้อยู่ในสตริง — ต้องระวังเมื่อใส่นิพจน์ราคาโปรลง SQL', () => {
  assert.throws(() => assertReadOnlySql("SELECT 'UPDATE' AS x FROM PROMOTION"), /UPDATE/);
  assert.throws(() => assertReadOnlySql("SELECT 'a;b' AS x FROM PROMOTION"), /;/);
  assert.throws(() => assertReadOnlySql('WITH x AS (SELECT 1 AS a) SELECT a FROM x'), /SELECT/);
});

test('SQL โปรแถม: ธง is_gift_promo ทั้งสองก้อน + ตัวนับโปรที่ข้ามใช้เงื่อนไขเดียวกัน (มีแถวใน PROFREEITEM ไม่ว่ารูปแบบโปรใด) · ไม่ใช้คอลัมน์ที่แยกอะไรไม่ได้', () => {
  const hasFreeItem = /EXISTS \(SELECT 1 FROM PROFREEITEM GF WHERE GF\.SYSPROMOTIONID = P\.SYSPROMOTIONID\)/g;
  assert.equal(PROMOTION_SQL.match(/AS is_gift_promo/g).length, 2, 'ก้อน I และ L ก้อนละธง');
  assert.equal(PROMOTION_SQL.match(hasFreeItem).length, 2);
  assert.equal(PROMOTION_SKIPPED_SQL.match(hasFreeItem).length, 1);
  // ไม่ผูกกับเลขรูปแบบโปร (PROWIZARDID): โปรแถมมีทั้งรูปแบบ 11 (ครบมูลค่า) และ 21–23 (ซื้อ N แถม M) — ผู้ใช้สั่งตัดทั้งคู่ (2026-12-02)
  // อ่าน PROWIZARDID เป็นคอลัมน์ข้อมูลประกอบได้ (wizard_id) แต่ห้ามอยู่ในเงื่อนไข
  assert.doesNotMatch(PROMOTION_SQL + PROMOTION_SKIPPED_SQL, /PROWIZARDID\s*(?:=|<|>|IN\b|BETWEEN\b)/i);
  // ผล SSMS ของร้าน (docs/promotion.md): PRORESULTTYPE = 'P' และ COUNTINGQUANTITY = 1 ทุกโปร · OPTCONDITIONVALUE ฯลฯ มีตัวอย่างโปรละ 1 ตัว
  // ถ้าเอามาเป็นเงื่อนไข โปรแถมจะหลุดหรือโปรลดราคาจะโดนตัด — ห้ามใช้เป็นตัวแยก (อ่านเป็นคอลัมน์ข้อมูลประกอบได้ แต่ห้ามอยู่ในเงื่อนไข)
  // "อยู่ในเงื่อนไข" = ตามหลังด้วยตัวเปรียบเทียบ (= < > != IN BETWEEN LIKE IS) · การอ่านเป็นคอลัมน์ (CAST(... ) AS ...) ทำได้
  const NEVER_A_FILTER = /\b(?:PRORESULTTYPE|COUNTINGQUANTITY|OPTCONDITIONVALUE|OPTPRODISCITEM|FNOTJOINTOTHERPROMOTION)\b\)?\s*(?:[=<>!]|IN\b|BETWEEN\b|LIKE\b|IS\b)/i;
  assert.doesNotMatch(PROMOTION_SQL + PROMOTION_SKIPPED_SQL, NEVER_A_FILTER);
  for (const filter of ['WHERE P.OPTPRODISCITEM = 4', 'AND P.OPTCONDITIONVALUE<>3', 'CASE WHEN P.OPTCONDITIONVALUE IN (1, 2) THEN 1 END', 'P.PRORESULTTYPE=\'P\'', 'P.COUNTINGQUANTITY > 1', 'P.FNOTJOINTOTHERPROMOTION IS NULL']) {
    assert.match(filter, NEVER_A_FILTER, `ตัวตรวจต้องจับ: ${filter}`);
  }
  assert.doesNotMatch('CAST(P.OPTCONDITIONVALUE AS varchar(40)) AS opt_condition_value', NEVER_A_FILTER);
  // ตัวเลือกของโปรอ่านเป็นคอลัมน์แสดงผลเท่านั้น (บรรทัดเงื่อนไขบนการ์ดโปร) — ก้อน I และ L ก้อนละหนึ่งคู่ · ตัวนับโปรที่ข้ามไม่เกี่ยว · ไม่อ่าน FNOTJOINTOTHERPROMOTION (ผู้ใช้ไม่ได้ขอ)
  assert.equal(PROMOTION_SQL.match(/CAST\(P\.OPTCONDITIONVALUE AS varchar\(40\)\) AS opt_condition_value/g).length, 2);
  assert.equal(PROMOTION_SQL.match(/CAST\(P\.OPTPRODISCITEM AS varchar\(40\)\) AS opt_discount_item/g).length, 2);
  assert.doesNotMatch(PROMOTION_SKIPPED_SQL, /OPTCONDITIONVALUE|OPTPRODISCITEM/);
  assert.doesNotMatch(PROMOTION_SQL + PROMOTION_SKIPPED_SQL, /FNOTJOINTOTHERPROMOTION/);
});

test('แปลงแถวดิบเป็นแถวตาราง: trim, ชื่อบรรทัดเดียว, ตัวเลข/วันที่/ธง, ราคาโปรมาจากสูตรระดับ 9 (ไม่มีสูตร = null)', () => {
  const { rows, stats } = buildPromotionRows([raw()]);
  assert.deepEqual(rows, [{
    sys_promotion_id: 7, sys_item_id: 501, sys_unit_id: 9, promo_code: 'PR-007', promo_name: 'โปรปีใหม่',
    beg_date: '2026-12-01', end_date: '2026-12-31', wizard_id: 23, result_type: 'F', priority_no: 2,
    opt_condition_value: 3, opt_discount_item: 4, condition_amount: null, free_items: null,
    sku: '100001', item_name: 'ยาทดสอบ 500 mg', unit: 'แผง', buy_qty: 2, free_qty: 1, limit_qty: null,
    promo_price: null, promo_text: null, every_day: true, all_branch: true, all_member: false,
  }]);
  assert.deepEqual(stats, { total: 1, inactive: 0, deposit: 0, merged: 0, withoutUnit: 0, priced: 0, byNumber: 0, byFormula: 0, noLevel9: 1, invalidPrice: 0, branchPriced: 0, infoOnly: 0 });
  const [row] = buildPromotionRows([raw({ price_formula: '495      ', level0_price: '578.0000', promo_text: ' ซื้อ 2 แถม 1 ', every_day: null, free_qty: null })]).rows;
  assert.equal(row.promo_price, 495);
  assert.deepEqual(Object.keys(row), Object.keys(rows[0]), 'สูตรและราคาระดับ 0 ไม่หลุดเป็นคอลัมน์ที่ส่งขึ้น Supabase');
  assert.equal(row.promo_text, 'ซื้อ 2 แถม 1');
  assert.equal(row.every_day, null);
  assert.equal(row.free_qty, null);
});

test('ตัวเลือกของโปร (OPTCONDITIONVALUE / OPTPRODISCITEM): แปลงเป็นเลขเต็ม · อ่านไม่ได้/ไม่มีคอลัมน์ = null ไม่ทำให้ทั้งชุดล้ม · เปลี่ยนค่าแล้ว hash เปลี่ยน (เว็บต้องได้ชุดใหม่)', () => {
  const options = extra => { const row = buildPromotionRows([raw(extra)]).rows[0]; return [row.opt_condition_value, row.opt_discount_item]; };
  assert.deepEqual(options({}), [3, 4]);
  assert.deepEqual(options({ opt_condition_value: ' 2 ', opt_discount_item: '1.00' }), [2, 1], 'ข้อความมีช่องว่าง/ทศนิยม .00 ต้องอ่านเป็นเลขเต็ม');
  assert.deepEqual(options({ opt_condition_value: 3, opt_discount_item: 4 }), [3, 4], 'ค่าที่ driver ส่งมาเป็นตัวเลขอยู่แล้ว');
  for (const unreadable of [null, undefined, '', '   ', 'abc', true]) {
    assert.deepEqual(options({ opt_condition_value: unreadable, opt_discount_item: unreadable }), [null, null], `อ่านไม่ได้ (${String(unreadable)}) = null`);
  }
  // แถวดิบจาก Agent รุ่นก่อนไม่มีสองคอลัมน์นี้เลย → ต้องทำงานต่อได้ (null)
  const { opt_condition_value: _a, opt_discount_item: _b, ...oldAgentRow } = raw();
  assert.deepEqual(buildPromotionRows([oldAgentRow]).rows.map(row => [row.opt_condition_value, row.opt_discount_item]), [[null, null]]);
  // เจ้าของแก้ตัวเลือกใน ProMaxx → ชุดข้อมูลต่าง → hash ต่าง → Supabase รับชุดใหม่ และเว็บโหลดข้อความเงื่อนไขใหม่
  const hash = extra => promotionHash(buildPromotionRows([raw(extra)]).rows, 0);
  assert.notEqual(hash({}), hash({ opt_discount_item: '1' }));
  assert.notEqual(hash({}), hash({ opt_condition_value: '2' }));
  assert.equal(hash({}), hash({ opt_condition_value: '3 ', opt_discount_item: ' 4' }), 'ช่องว่างไม่ทำให้ hash เปลี่ยน');
  // สองค่านี้ไม่ใช่ตัวตัดสินว่าแถวไหนเข้า/ออก: ต่างกันก็ยังเป็นแถวของสินค้าเดียวกัน (รวมซ้ำตามคีย์เดิม) และไม่กระทบสถิติ
  const merged = buildPromotionRows([raw({ select_item_no: 1 }), raw({ select_item_no: 2, opt_condition_value: '9', opt_discount_item: '9' })]);
  assert.equal(merged.rows.length, 1);
  assert.equal(merged.stats.merged, 1);
});

test('describeOptionCombos: รวมตามชุดค่า (รูปแบบ/OPTCONDITIONVALUE/OPTPRODISCITEM) นับแถว รวมชื่อโปร · ค่าที่อ่านไม่ได้ขึ้น ? · ไม่มีแถว = ว่าง', () => {
  const line = (promo, name, wizard, cond, disc, item) =>
    raw({ sys_promotion_id: promo, promo_name: name, wizard_id: wizard, opt_condition_value: cond, opt_discount_item: disc, sys_item_id: item, sku: `S${item}` });
  const { rows } = buildPromotionRows([
    line(307, '1-31 DEC 2026', 21, '3', '4', 1),
    line(307, '1-31 DEC 2026', 21, '3', '4', 2),
    line(310, 'โปรอื่น', 21, null, '1', 3),
    line(311, 'ครบมูลค่า', 11, '1', '1', 4),
    line(312, 'ครบมูลค่า อีกใบ', 11, '1', '1', 5),
  ]);
  assert.equal(describeOptionCombos(rows), '11/1/1 × 2 (ครบมูลค่า, ครบมูลค่า อีกใบ) · 21/3/4 × 2 (1-31 DEC 2026) · 21/?/1 × 1 (โปรอื่น)');
  assert.equal(describeOptionCombos([]), '');
});

const cond = (id, extra = {}) => ({ sys_promotion_id: id, condition_rows: 1, value_a: '490.0000', cond_operator: '>=', ...extra });

test('conditionAmountsByPromotion: ใช้เฉพาะโปรที่มีแถวเงื่อนไขเดียว + ">=" + ค่า > 0 · ที่เหลือไม่เดา (ไม่ส่งตัวเลข) พร้อมเหตุผล', () => {
  const { amounts, reasons } = conditionAmountsByPromotion([
    cond(306), cond(294, { value_a: '890.0000', cond_operator: '>= ' }), cond(285, { value_a: '1490' }), cond(305, { value_a: ' 65.5 ' }),
    cond(10, { condition_rows: 2 }), cond(11, { cond_operator: '>' }), cond(12, { cond_operator: null }),
    cond(13, { value_a: '0.0000' }), cond(14, { value_a: null }), cond(15, { value_a: 'abc' }), cond(16, { value_a: '-5' }), cond(null),
  ]);
  assert.deepEqual([...amounts], [[306, 490], [294, 890], [285, 1490], [305, 65.5]]);
  assert.deepEqual([...reasons.keys()], [10, 11, 12, 13, 14, 15, 16], 'โปรที่ไม่มีรหัส (null) ข้ามเงียบ ๆ');
  assert.match(reasons.get(10), /2 แถว/);
  assert.match(reasons.get(11), /">"/);
  assert.match(reasons.get(12), /"-"/);
  for (const id of [13, 14, 15, 16]) assert.match(reasons.get(id), /VALUEA/);
  assert.deepEqual(conditionAmountsByPromotion(undefined), { amounts: new Map(), reasons: new Map() });
  assert.deepEqual(conditionAmountsByPromotion([]), { amounts: new Map(), reasons: new Map() });
});

test('แถวโปรได้ condition_amount จากรหัสโปร · โปรแถมที่ถูกตัดไม่ปนใน conditionInfo · ไม่มีแถวเงื่อนไข/หลายช่วง = null พร้อมเหตุผล · เปลี่ยนจำนวน = hash เปลี่ยน', () => {
  const promo = (id, name, extra = {}) => raw({ sys_promotion_id: id, promo_name: name, sys_item_id: id * 10, sku: `S${id}`, ...extra });
  const built = buildPromotionRows([
    promo(296, 'VISTRA AUG2026', { wizard_id: 11 }),
    promo(296, 'VISTRA AUG2026', { wizard_id: 11, sys_item_id: 2961, sku: 'S2961' }),
    promo(307, '1-31 DEC 2026', { wizard_id: 21 }),
    promo(308, 'หลายช่วง', { wizard_id: 12 }),
    promo(309, 'ไม่มีแถวเงื่อนไข'),
    promo(306, 'BMSs 490 free S00159', { wizard_id: 11, is_gift_promo: 1 }),
  ], [cond(296, { value_a: '999.0000' }), cond(307, { value_a: '1.0000' }), cond(308, { condition_rows: 3 }), cond(306)]);
  assert.deepEqual(built.rows.map(row => [row.sys_promotion_id, row.sku, row.condition_amount]), [[296, 'S296', 999], [296, 'S2961', 999], [307, 'S307', 1], [308, 'S308', null], [309, 'S309', null]]);
  assert.deepEqual(built.conditionInfo.usable, [{ id: 296, name: 'VISTRA AUG2026', amount: 999 }, { id: 307, name: '1-31 DEC 2026', amount: 1 }]);
  assert.deepEqual(built.conditionInfo.unusable.map(entry => [entry.id, entry.name]), [[308, 'หลายช่วง'], [309, 'ไม่มีแถวเงื่อนไข']]);
  assert.match(built.conditionInfo.unusable[0].reason, /3 แถว/);
  assert.equal(built.conditionInfo.unusable[1].reason, 'ไม่พบแถวใน PROCONDITIONVALUE');
  assert.ok(!JSON.stringify(built.conditionInfo).includes('306'), 'โปรแถมที่ถูกตัด (306 · ค่า 490) ต้องไม่โผล่ในสรุป');
  // ไม่ส่งเงื่อนไขมา (ยังไม่ได้ GRANT / Agent รุ่นเก่าเรียกแบบเดิม) = null ทุกแถว ไม่ error
  assert.deepEqual(buildPromotionRows([raw()]).rows.map(row => row.condition_amount), [null]);
  assert.deepEqual(buildPromotionRows([raw()], undefined).rows.map(row => row.condition_amount), [null]);
  const hash = amount => promotionHash(buildPromotionRows([raw({ wizard_id: 11 })], [cond(7, { value_a: amount })]).rows, 0);
  assert.notEqual(hash('490'), hash('590'), 'จำนวนเปลี่ยน → ชุดข้อมูลต่าง → Supabase รับชุดใหม่');
  assert.equal(hash('490'), hash('490.0000'), 'รูปเลขต่างกันแต่ค่าเท่ากัน hash ต้องเท่าเดิม');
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
  assert.deepEqual(stats, { total: 6, inactive: 2, deposit: 2, merged: 0, withoutUnit: 1, priced: 0, byNumber: 0, byFormula: 0, noLevel9: 2, invalidPrice: 0, branchPriced: 0, infoOnly: 0 });
  assert.equal(rows[1].sys_unit_id, 0);
  assert.equal(rows[1].unit, null);
});

test('โปรแถม (is_gift_promo = 1) ไม่เข้าตาราง: ข้ามก่อนเช็คอย่างอื่น · รายงานชื่อและจำนวนแถวต่อโปร · ไม่กวนสถิติของแถวอื่น · ราคาของ SKU ในโปรแถมไม่หลุดขึ้น', () => {
  const gift = (extra = {}) => raw({ sys_promotion_id: 306, promo_name: ' BMSs 490 free S00159 ', wizard_id: 11, is_gift_promo: 1, ...extra });
  const built = buildPromotionRows([
    raw({ is_gift_promo: 0 }),
    gift({ sys_item_id: 601, sku: '500084', price_formula: '490', level0_price: '490' }),
    gift({ sys_item_id: 602, sku: '500085' }),
    gift({ sys_item_id: 603, sku: 'DEPOSIT' }), // ไม่นับเป็น deposit
    gift({ sys_item_id: 604, sku: '500086', item_used: 0 }), // ไม่นับเป็น inactive
    gift({ sys_item_id: 605, sku: '  ', beg_date: null }), // แถวผิดรูปของโปรที่ไม่ใช้ ต้องไม่ทำให้ทั้งชุดล้ม
    raw({ sys_promotion_id: 305, promo_name: '200776 MYBACIN', wizard_id: 11, sys_item_id: 701, sku: '200001', is_gift_promo: 1 }),
  ]);
  assert.deepEqual(built.rows.map(row => row.sku), ['100001']);
  assert.deepEqual(built.gifts, [{ id: 305, name: '200776 MYBACIN', rows: 1 }, { id: 306, name: 'BMSs 490 free S00159', rows: 5 }]);
  assert.deepEqual(built.stats, { total: 7, inactive: 0, deposit: 0, merged: 0, withoutUnit: 0, priced: 0, byNumber: 0, byFormula: 0, noLevel9: 1, invalidPrice: 0, branchPriced: 0, infoOnly: 0 });
  assert.ok(!JSON.stringify(built).includes('500084'), 'SKU/ราคาในโปรแถมต้องไม่โผล่ทั้งในแถวที่ส่งขึ้นและตัวอย่าง');
  // ไม่มีธง / ธงเป็น 0 = ไม่ใช่โปรแถม (แถวดิบจาก Agent รุ่นก่อนไม่มีคอลัมน์นี้ ต้องทำงานเหมือนเดิม)
  assert.deepEqual(buildPromotionRows([raw()]).gifts, []);
  assert.deepEqual(buildPromotionRows([raw({ is_gift_promo: 0 })]).gifts, []);
  assert.equal(buildPromotionRows([raw({ is_gift_promo: 0 })]).rows.length, 1);
  // โปรแถมล้วน = ชุดว่างผ่านได้ (เหมือนโปรหมดทุกตัว) · ไม่มีรหัสโปรก็ยังรายงานได้
  const onlyGift = buildPromotionRows([raw({ sys_promotion_id: null, promo_code: 'G-1', promo_name: null, is_gift_promo: 1 })]);
  assert.deepEqual(onlyGift.rows, []);
  assert.deepEqual(onlyGift.gifts, [{ id: null, name: 'G-1', rows: 1 }]);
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

// FMLPRICE ของ ITEMPRICELEVEL คือ "สูตรราคา" ไม่ใช่ตัวเลขล้วน — ตารางนี้ล็อกพฤติกรรมให้ตรงกับช่อง "ราคาขาย" (compute_4) ของ R05.105.REP
test('computeLevelPrice ตรงกับช่อง "ราคาขาย" ของ R05.105: ตัวเลขล้วน / ±N% / +N / -N จากราคาระดับ 0 · ว่างหรืออ่านไม่ออก = ไม่มีราคา', () => {
  const cases = [
    // [FMLPRICE, ราคาระดับ 0, ราคาโปร, ชนิด]
    ['495', null, 495, 'number'],
    ['  432.92   ', null, 432.92, 'number'], // char(400) มีช่องว่างท้ายเสมอ
    ['.5', null, 0.5, 'number'],
    ['5.', null, 5, 'number'],
    ['-10%', 578, 520.2, 'formula'],
    ['-10%', '578.0000', 520.2, 'formula'], // ฐานมาเป็นข้อความทศนิยมจาก SQL
    ['10%', 578, 635.8, 'formula'], // ไม่มีเครื่องหมาย = บวก
    ['+10%', 578, 635.8, 'formula'],
    ['10 %', 578, 635.8, 'formula'],
    ['+20', 578, 598, 'formula'],
    ['-20', 578, 558, 'formula'],
    ['  +20  ', 578, 598, 'formula'], // ช่องว่างนำหน้าต้องไม่ทำให้ "+" ถูกอ่านเป็นตัวเลขล้วน
    ['  -10%  ', 578, 520.2, 'formula'],
    ['12.345', null, 12.35, 'number'], // ปัด 2 ตำแหน่งแบบครึ่งขึ้น
    ['1.005', null, 1.01, 'number'],
    ['0.005', null, 0.01, 'number'],
    ['', 578, null, 'empty'],
    ['   ', 578, null, 'empty'],
    [null, 578, null, 'empty'],
    [undefined, null, null, 'empty'],
    ['0', null, null, 'invalid'], // ราคา 0 = ยังไม่ได้ตั้ง (รายงานแสดง 0.00) ไม่ใช่ราคาโปร
    ['0.00', null, null, 'invalid'],
    ['abc', 578, null, 'invalid'],
    ['1,200', null, null, 'invalid'],
    ['1e3', null, null, 'invalid'],
    ['+', 578, null, 'invalid'],
    ['%', 578, null, 'invalid'],
    ['-10%', null, null, 'invalid'], // สูตรต้องมีฐานระดับ 0 ที่มากกว่า 0
    ['-10%', 0, null, 'invalid'],
    ['+20', null, null, 'invalid'],
    ['+20', 0, null, 'invalid'], // ฐาน 0 = ยังไม่ได้ตั้งราคาปกติ: รายงานให้ 20.00 แต่ป้ายต้องไม่พิมพ์ตัวเลขนั้น
    ['-5', 0, null, 'invalid'],
    ['-100%', 578, null, 'invalid'], // ผลต้องมากกว่า 0
    ['-150%', 578, null, 'invalid'],
    ['-600', 578, null, 'invalid'],
  ];
  for (const [formula, base, price, kind] of cases) {
    assert.deepEqual(computeLevelPrice(formula, base), { price, kind }, `FMLPRICE ${JSON.stringify(formula)} · ฐาน ${JSON.stringify(base)}`);
  }
});

test('ราคาโปรจากระดับ 9: ตัวเลขตรง / สูตรจากราคาระดับ 0 / ไม่มีระดับ 9 / ใช้ไม่ได้ — สถิติและตัวอย่างสำหรับ --dry-run นับจากแถวที่เก็บไว้', () => {
  const { rows, stats, samples } = buildPromotionRows([
    raw({ sys_item_id: 1, sku: 'A1', price_formula: '495      ', level0_price: '578.0000' }),
    raw({ sys_item_id: 2, sku: 'A2', price_formula: '-10%', level0_price: '578.0000' }),
    raw({ sys_item_id: 3, sku: 'A3', price_formula: '+20', level0_price: '100', one_price_all_branch: 0 }),
    raw({ sys_item_id: 4, sku: 'A4', price_formula: null, level0_price: '100' }),
    raw({ sys_item_id: 5, sku: 'A5', price_formula: 'abc', level0_price: '100' }),
    raw({ sys_item_id: 6, sku: 'A6', price_formula: '-10%', level0_price: null }),
  ]);
  assert.deepEqual(rows.map(row => [row.sku, row.promo_price]), [['A1', 495], ['A2', 520.2], ['A3', 120], ['A4', null], ['A5', null], ['A6', null]]);
  assert.deepEqual(stats, { total: 6, inactive: 0, deposit: 0, merged: 0, withoutUnit: 0, priced: 3, byNumber: 1, byFormula: 2, noLevel9: 1, invalidPrice: 2, branchPriced: 1, infoOnly: 0 });
  assert.deepEqual(samples, [
    { sku: 'A2', unit: 'แผง', level0: '578', formula: '-10%', price: 520.2 },
    { sku: 'A3', unit: 'แผง', level0: '100', formula: '+20', price: 120 },
    { sku: 'A1', unit: 'แผง', level0: '578', formula: '495', price: 495 },
    { sku: 'A5', unit: 'แผง', level0: '100', formula: 'abc', price: null },
    { sku: 'A6', unit: 'แผง', level0: '', formula: '-10%', price: null },
  ]);
  // ตัวอย่างจำกัดจำนวน (สูตร 3) แต่สถิตินับครบทุกแถว
  const many = buildPromotionRows(Array.from({ length: 10 }, (_, i) => raw({ sys_item_id: 100 + i, sku: `F${i}`, price_formula: '+5', level0_price: '100' })));
  assert.equal(many.samples.length, 3);
  assert.equal(many.stats.byFormula, 10);
  // สถิตินับจากแถวที่เก็บไว้ (SELECTITEMNO ต่ำสุด) ไม่ใช่แถวดิบที่ซ้ำ
  const merged = buildPromotionRows([
    raw({ select_item_no: 2, price_formula: '495', level0_price: null }),
    raw({ select_item_no: 1, price_formula: null, level0_price: null }),
  ]);
  assert.equal(merged.stats.merged, 1);
  assert.equal(merged.stats.priced, 0);
  assert.equal(merged.stats.noLevel9, 1);
});

test('hash ครอบทั้งแถวและจำนวนโปรที่ข้าม — จำนวนที่ข้ามเปลี่ยนต้องไม่ถูกมองว่าข้อมูลเหมือนเดิม', () => {
  const { rows } = buildPromotionRows([raw()]);
  assert.match(promotionHash(rows, 0), /^[a-f0-9]{64}$/);
  assert.equal(promotionHash(rows, 2), promotionHash([...rows], 2));
  assert.notEqual(promotionHash(rows, 0), promotionHash(rows, 1));
  assert.notEqual(promotionHash(rows, 0), promotionHash([{ ...rows[0], promo_price: 1 }], 0));
  // ราคาโปรเปลี่ยน = ข้อมูลเปลี่ยน (จุดแดง/การโหลดรายการต้องขึ้นใหม่) · ฐานระดับ 0 หรือช่องว่างท้ายที่ไม่ทำให้ราคาโปรเปลี่ยนต้องไม่กวน hash
  const priced = buildPromotionRows([raw({ price_formula: '495', level0_price: '578' })]).rows;
  assert.notEqual(promotionHash(priced, 0), promotionHash(buildPromotionRows([raw({ price_formula: '-10%', level0_price: '578' })]).rows, 0));
  assert.notEqual(promotionHash(priced, 0), promotionHash(buildPromotionRows([raw({ price_formula: '495', level0_price: '578' }), raw({ sys_item_id: 502, sku: '100002' })]).rows, 0));
  assert.equal(promotionHash(priced, 0), promotionHash(buildPromotionRows([raw({ price_formula: '495      ', level0_price: '999' })]).rows, 0));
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

test('การเชื่อมต่อ: ส่ง @today เป็น VarChar(10) ข้อความ YYYY-MM-DD ทั้งสี่คำสั่ง · ปิด pool เมื่อพัง', async () => {
  const log = [];
  const config = loadPromotionConfig(env({ ...credentials, SUPABASE_SERVICE_KEY: 'k' }));
  const conditionRow = { sys_promotion_id: 7, condition_rows: 1, value_a: '490.0000', cond_operator: '>=' };
  const freeRow = { sys_promotion_id: 7, result_set_no: 1, free_item_no: 1, free_item_type: 'I', sku: 'S00159', item_name: "BMs ACEROLA 15's", unit: 'กล่อง', item_list_name: '', quantity: '1.0000' };
  const source = createSource(config, fakeSql([[raw()], [{ skipped: '4' }], [conditionRow], [freeRow]], log));
  assert.deepEqual(await source.fetch('2026-12-01'), { items: [raw()], skipped: 4, conditions: [conditionRow], conditionsDenied: false, freeItems: [freeRow] });
  const queries = log.filter(entry => entry.type === 'query');
  assert.equal(queries.length, 4);
  for (const query of queries) assert.deepEqual(query.inputs, [{ name: 'today', type: { kind: 'VarChar', length: 10 }, value: '2026-12-01' }]);
  assert.equal(queries[0].statement, PROMOTION_SQL);
  assert.equal(queries[1].statement, PROMOTION_SKIPPED_SQL);
  assert.equal(queries[2].statement, PROMOTION_CONDITION_SQL);
  assert.equal(queries[3].statement, PROMOTION_FREE_ITEMS_SQL);
  assert.equal(config.mssql.options.appName, 'anin-promotion-agent');
  assert.equal(config.mssql.requestTimeout, 60_000);

  const failLog = [];
  const broken = fakeSql([], failLog);
  const original = broken.ConnectionPool.prototype.request;
  broken.ConnectionPool.prototype.request = function () { const r = original.call(this); r.query = async () => { throw new Error('connection lost'); }; return r; };
  await assert.rejects(createSource(config, broken).fetch('2026-12-01'), /connection lost/);
  assert.ok(failLog.some(entry => entry.type === 'close'), 'ต้องปิด pool เพื่อต่อใหม่รอบหน้า');
});

// ตารางจำนวนที่เงื่อนไขกำหนด (PROCONDITIONVALUE) ต้อง GRANT ให้ web_readonly ก่อน — ถ้ายังไม่ได้ GRANT ต้องข้ามเฉพาะส่วนนี้ ไม่ให้การซิงค์โปรทั้งรอบล้ม (เหตุการณ์ 2026-11-18 สอนว่าสิทธิ์ขาดตารางเดียวทำให้ทั้ง Agent ล้ม)
function fakeSqlThirdQueryFails(error, log) {
  const base = fakeSql([[raw()], [{ skipped: '2' }], []], log);
  const original = base.ConnectionPool.prototype.request;
  base.ConnectionPool.prototype.request = function () {
    const r = original.call(this);
    const query = r.query;
    r.query = async statement => {
      if (statement === PROMOTION_CONDITION_SQL) { log.push({ type: 'query', statement }); throw error; }
      return query(statement);
    };
    return r;
  };
  return base;
}

test('ยังไม่ได้ GRANT PROCONDITIONVALUE (SQL Server 229): ข้ามเฉพาะจำนวนที่เงื่อนไขกำหนด — โปรกับจำนวนโปรที่ข้ามยังซิงค์ได้ ไม่ปิด pool · ข้อผิดพลาดอื่นของคำสั่งนี้ยังล้มตามเดิม', async () => {
  const config = loadPromotionConfig(env({ ...credentials, SUPABASE_SERVICE_KEY: 'k' }));
  const denied = Object.assign(new Error("The SELECT permission was denied on the object 'PROCONDITIONVALUE', database 'X', schema 'dbo'."), { number: 229, code: 'EREQUEST' });
  const log = [];
  const result = await createSource(config, fakeSqlThirdQueryFails(denied, log)).fetch('2026-12-01');
  assert.deepEqual(result, { items: [raw()], skipped: 2, conditions: [], conditionsDenied: true, freeItems: [] });
  assert.ok(!log.some(entry => entry.type === 'close'), 'ปฏิเสธสิทธิ์ระดับคำสั่ง ไม่ใช่การเชื่อมต่อเสีย — ไม่ต้องปิด pool');
  // ตรวจจากข้อความอย่างเดียวก็ได้ (driver บางรุ่นไม่ใส่ number)
  const byMessage = await createSource(config, fakeSqlThirdQueryFails(new Error("The SELECT permission was denied on the object 'PROCONDITIONVALUE'"), [])).fetch('2026-12-01');
  assert.equal(byMessage.conditionsDenied, true);
  // ข้อผิดพลาดอื่น (timeout/เครือข่าย/ตารางไม่มี) ห้ามกลืน — ไม่งั้นข้อมูลจะกะพริบหายแล้วกลับมาโดยไม่มีใครรู้
  const failLog = [];
  await assert.rejects(createSource(config, fakeSqlThirdQueryFails(Object.assign(new Error('Timeout: Request failed to complete'), { number: undefined }), failLog)).fetch('2026-12-01'), /Timeout/);
  assert.ok(failLog.some(entry => entry.type === 'close'), 'ข้อผิดพลาดอื่นต้องปิด pool เพื่อต่อใหม่รอบหน้า');
  await assert.rejects(createSource(config, fakeSqlThirdQueryFails(Object.assign(new Error("Invalid object name 'PROCONDITIONVALUE'."), { number: 208 }), [])).fetch('2026-12-01'), /Invalid object name/);
});

test('isPermissionDenied: เฉพาะ 229 / ข้อความ "permission was denied" · ข้อผิดพลาดอื่น/ค่าว่างไม่ใช่', () => {
  assert.equal(isPermissionDenied({ number: 229 }), true);
  assert.equal(isPermissionDenied(new Error("The SELECT permission was denied on the object 'X'")), true);
  for (const other of [{ number: 208 }, { number: 1205 }, new Error('connection lost'), null, undefined, {}, 'permission']) assert.equal(isPermissionDenied(other), false);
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
  assert.ok(output.includes(PROMOTION_CONDITION_SQL.trim()), 'ต้องพิมพ์คำสั่งที่สามด้วย — ผู้ใช้วางใน SSMS ตรวจสิทธิ์/ผลได้');
  assert.ok(output.includes(PROMOTION_FREE_ITEMS_SQL.trim()), 'ต้องพิมพ์คำสั่งสินค้าแถมด้วย');
  assert.equal(sqlForSsms('2026-12-01').split('\n')[0], "DECLARE @today varchar(10) = '2026-12-01';");
  assert.match(execFileSync(process.execPath, ['promotion-agent.mjs', '--help'], { cwd: new URL('.', import.meta.url), encoding: 'utf8', env: { PATH: process.env.PATH } }), /08:05 Asia\/Bangkok/);
});

test('อาร์กิวเมนต์ที่ไม่รู้จักถูกปฏิเสธก่อนทำอะไร', async () => {
  await assert.rejects(main(['--force']), /Usage: node promotion-agent\.mjs/);
});

test('สรุป --dry-run บอกรูปแบบโปรที่ใช้จริง จำนวนที่ถูกตัด/รวม ความครอบคลุมราคาระดับ 9 ตัวอย่างเทียบ R05.105 และเตือนสินค้าราคาแยกสาขา', () => {
  const built = buildPromotionRows([
    raw({ price_formula: '495      ', level0_price: '578.0000' }),
    raw({ sys_item_id: 502, sku: '100002', item_used: 0 }),
    raw({ sys_item_id: 503, sku: '100003', wizard_id: 99, price_formula: '-10%', level0_price: '578.0000', one_price_all_branch: 0 }),
    raw({ sys_item_id: 504, sku: '100004', wizard_id: 99, price_formula: 'abc', level0_price: '100' }),
  ]);
  const out = describeDryRun({ ...built, skipped: 2 }, promotionHash(built.rows, 2));
  assert.match(out, /3 rows from 1 promotions; 2 promotions skipped/);
  assert.match(out, /23 ซื้อสินค้า ครบจำนวน ตาม Item × 1 \(มีราคา 1\)/);
  assert.match(out, /99 รูปแบบอื่น × 2 \(มีราคา 1\)/);
  assert.match(out, /ชุดค่าตัวเลือกโปร .*: 23\/3\/4 × 1 \(โปรปีใหม่\) · 99\/3\/4 × 2 \(โปรปีใหม่\)/);
  assert.match(out, /ตัดสินค้าที่ไม่ใช้งาน \(FUSED\/FShowOnReport\) 1/);
  assert.match(out, /ราคาโปร \(ระดับ 9\): คำนวณได้ 2\/3 \(ตัวเลขตรง 1 · สูตร %\/\+\/- 1\) · ไม่มีระดับ 9\/ว่าง 0 · ใช้ไม่ได้ 1/);
  assert.match(out, /1 แถวเป็นสินค้าที่ราคาแยกสาขา \(FONEPRICEALLBRANCH = 0\)/);
  assert.match(out, /100001 · แผง · 578 · 495 → 495/);
  assert.match(out, /100003 · แผง · 578 · -10% → 520\.2/);
  assert.match(out, /100004 · แผง · 100 · abc → ไม่มีราคา/);
  // ไม่มีสูตร/ไม่มีสินค้าราคาแยกสาขา → ไม่มีบรรทัดตัวอย่างและคำเตือน
  const plain = describeDryRun({ ...buildPromotionRows([raw()]), skipped: 0 }, 'h');
  assert.doesNotMatch(plain, /ตัวอย่าง|แยกสาขา/);
  assert.match(plain, /คำนวณได้ 0\/1 .* ไม่มีระดับ 9\/ว่าง 1/);
});

test('สรุป --dry-run: บอกจำนวนที่เงื่อนไขกำหนดของแต่ละโปร + โปรที่ใช้ไม่ได้และเหตุผล · อ่านตารางไม่ได้ (ไม่มีสิทธิ์) = เตือนพร้อมคำสั่ง GRANT แทน', () => {
  const rows = [
    raw({ sys_promotion_id: 296, promo_name: 'VISTRA AUG2026', wizard_id: 11 }),
    raw({ sys_promotion_id: 308, promo_name: 'หลายช่วง', wizard_id: 12, sys_item_id: 900, sku: 'R1' }),
  ];
  const built = buildPromotionRows(rows, [cond(296, { value_a: '999.0000' }), cond(308, { condition_rows: 3 })]);
  const out = describeDryRun({ ...built, skipped: 0 }, 'h');
  assert.match(out, /จำนวนที่เงื่อนไขกำหนด \(PROCONDITIONVALUE\.VALUEA[^)]*\): 296 VISTRA AUG2026 = 999/);
  assert.match(out, /ใช้ไม่ได้ 1 โปร: 308 หลายช่วง \(มี 3 แถวเงื่อนไข/);
  assert.doesNotMatch(out, /GRANT/);
  const denied = describeDryRun({ ...buildPromotionRows(rows), skipped: 0, conditionsDenied: true }, 'h');
  assert.match(denied, /อ่านตาราง PROCONDITIONVALUE ไม่ได้ \(ยังไม่มีสิทธิ์ SELECT\)/);
  assert.match(denied, /GRANT SELECT ON dbo\.PROCONDITIONVALUE TO web_readonly;/);
  assert.doesNotMatch(denied, /\(PROCONDITIONVALUE\.VALUEA|ใช้ไม่ได้ \d+ โปร/, 'อ่านไม่ได้ ไม่ควรสรุปเหมือนอ่านแล้วไม่เจอ');
  // ผู้เรียกรุ่นเก่าที่ไม่ส่ง conditionInfo ก็ยังพิมพ์สรุปได้
  assert.doesNotThrow(() => describeDryRun({ rows: built.rows, stats: built.stats, skipped: 0 }, 'h'));
});

test('สรุป --dry-run บอกโปรแถมที่ตัด (ชื่อ · จำนวนแถว) และคำอธิบายโปรที่ข้าม · ไม่มีโปรแถมก็ไม่มีบรรทัดนี้', () => {
  const giftRow = extra => raw({ wizard_id: 11, is_gift_promo: 1, ...extra });
  const built = buildPromotionRows([
    raw(),
    giftRow({ sys_promotion_id: 306, promo_name: 'BMSs 490 free S00159', sys_item_id: 601, sku: '500084' }),
    giftRow({ sys_promotion_id: 306, promo_name: 'BMSs 490 free S00159', sys_item_id: 602, sku: '500085' }),
    giftRow({ sys_promotion_id: 305, promo_name: '200776 MYBACIN', sys_item_id: 701, sku: '200001' }),
  ]);
  const out = describeDryRun({ ...built, skipped: 2 }, promotionHash(built.rows, 2));
  assert.match(out, /1 rows from 1 promotions; 2 promotions skipped \(ทั้งร้าน\/กลุ่มสินค้า\/โปรแถม\)/);
  assert.match(out, /โปรแถม \(มีของแถมใน PROFREEITEM\) ไม่ทำป้าย: 2 โปร \(3 แถว ไม่ส่งขึ้นตาราง\) — 200776 MYBACIN · BMSs 490 free S00159/);
  assert.match(out, /ดึงมา 4 แถว/);
  assert.doesNotMatch(describeDryRun({ ...buildPromotionRows([raw()]), skipped: 0 }, 'h'), /โปรแถม \(มีของแถม/);
});

// ℹ️ ชุด 11/1/1 "ลดเฉพาะ X บาทแรก" (`200776 MYBACIN`) และ 11/2/1 "ทุกๆ X บาท" (`BMSs 490 free S00159`) = การ์ดข้อมูลอย่างเดียว กดเข้าไปพิมพ์ป้ายไม่ได้ ไม่ว่ามีของแถมหรือไม่ (ผู้ใช้สั่ง 2026-12-03 ทั้งสองชุด)
// 🏷️ SHOWN_GIFT_COMBOS ปัจจุบันว่าง — โปรแถมชุดอื่น (เช่น 21/2/1 `BMS 1free1` · 11/3/1) ยังตัดทั้งโปร
const giftRaw = (extra = {}) => raw({ sys_promotion_id: 306, promo_name: 'BMSs 490 free S00159', wizard_id: 11, opt_condition_value: '2', opt_discount_item: '1', is_gift_promo: 1, ...extra }); // 11/2/1 (การ์ดข้อมูลอย่างเดียว)
const mybacinRaw = (extra = {}) => giftRaw({ sys_promotion_id: 305, promo_name: '200776 MYBACIN', opt_condition_value: '1', opt_discount_item: '1', ...extra }); // 11/1/1 (การ์ดข้อมูลอย่างเดียว)

test('isInfoOnlyPromotion: ชุด 11/1/1 "ลดเฉพาะ x บาทแรก" และ 11/2/1 "ทุกๆ x บาท" เป็นการ์ดข้อมูลอย่างเดียว — ไม่ดูของแถม ไม่ดูจำนวนเงิน · ชุดอื่น/อ่านค่าไม่ได้ไม่ใช่ · ไม่ซ้ำกับชุดที่ปล่อยโปรแถมแบบพิมพ์ได้', () => {
  assert.deepEqual(INFO_ONLY_PROMOTION_COMBOS.map(combo => ({ ...combo })), [
    { wizard: 11, condition: 1, discount: 1 },
    { wizard: 11, condition: 2, discount: 1 },
  ]);
  assert.equal(isInfoOnlyPromotion(mybacinRaw()), true, 'โปรแถม 11/1/1 MYBACIN');
  assert.equal(isInfoOnlyPromotion(mybacinRaw({ is_gift_promo: 0 })), true, '11/1/1 ไม่มีของแถมก็เป็นการ์ดข้อมูล (ผู้ใช้สั่งตามชุดค่า)');
  assert.equal(isInfoOnlyPromotion(mybacinRaw({ wizard_id: '11', opt_condition_value: '1', opt_discount_item: '1' })), true, '11/1/1 MSSQL ส่งตัวเลือกเป็นข้อความ (CAST varchar)');
  assert.equal(isInfoOnlyPromotion(giftRaw()), true, 'โปรแถม 11/2/1 BMSs 490');
  assert.equal(isInfoOnlyPromotion(giftRaw({ is_gift_promo: 0 })), true, '11/2/1 ไม่มีของแถมก็เป็นการ์ดข้อมูล (ผู้ใช้สั่งตามชนิดโปร)');
  assert.equal(isInfoOnlyPromotion(giftRaw({ wizard_id: '11', opt_condition_value: '2', opt_discount_item: '1' })), true, '11/2/1 MSSQL ส่งตัวเลือกเป็นข้อความ (CAST varchar)');
  for (const extra of [{ opt_condition_value: '3' }, { opt_discount_item: '4' }, { opt_discount_item: '2' }, { wizard_id: 21 }, { wizard_id: 12 }, { opt_condition_value: null }, { wizard_id: null }, { opt_discount_item: null }]) {
    assert.equal(isInfoOnlyPromotion(giftRaw(extra)), false, `ไม่ใช่ 11/1/1 หรือ 11/2/1: ${JSON.stringify(extra)}`);
  }
  assert.equal(isInfoOnlyPromotion(raw()), false, 'โปรปกติ (ชุดอื่น)');
  const key = combo => [combo.wizard, combo.condition, combo.discount].join('/');
  const shown = new Set(SHOWN_GIFT_COMBOS.map(key));
  for (const combo of INFO_ONLY_PROMOTION_COMBOS) assert.ok(!shown.has(key(combo)), `${key(combo)} อยู่ทั้งรายการโปรแถมที่พิมพ์ได้และรายการการ์ดข้อมูล`);
});

test('isShownGiftPromotion: ปัจจุบัน SHOWN_GIFT_COMBOS ว่าง (11/1/1 และ 11/2/1 เป็นการ์ดข้อมูลอย่างเดียวทั้งคู่) — ทุกชุดค่าคืน false (ไม่ปล่อยโปรแถมแบบพิมพ์ได้โดยไม่ได้สั่ง)', () => {
  const amounts = new Map([[306, 490], [305, 65], [300, 1]]);
  assert.deepEqual(SHOWN_GIFT_COMBOS.map(combo => ({ ...combo })), []);
  assert.equal(isShownGiftPromotion(mybacinRaw(), amounts), false, '11/1/1 MYBACIN — ย้ายเป็นการ์ดข้อมูลแล้ว (ผู้ใช้สั่ง 2026-12-03)');
  assert.equal(isShownGiftPromotion(mybacinRaw({ wizard_id: '11', opt_condition_value: '1', opt_discount_item: '1' }), amounts), false);
  assert.equal(isShownGiftPromotion(giftRaw(), amounts), false, '11/2/1 BMSs 490 — เป็นการ์ดข้อมูล (พิมพ์ป้ายไม่ได้)');
  // ชุดที่ร้านมีจริงหรือมีได้แต่ผู้ใช้ยังไม่ได้สั่ง/ยืนยันข้อความ → ยังตัด
  assert.equal(isShownGiftPromotion(mybacinRaw({ sys_promotion_id: 300, wizard_id: 21 }), amounts), false, '21/1/1');
  assert.equal(isShownGiftPromotion(mybacinRaw({ opt_condition_value: '3' }), amounts), false, '11/3/1');
  assert.equal(isShownGiftPromotion(mybacinRaw({ opt_discount_item: '2' }), amounts), false, '11/1/2');
  assert.equal(isShownGiftPromotion(mybacinRaw({ wizard_id: 12 }), amounts), false, '12/1/1');
  assert.equal(isShownGiftPromotion(mybacinRaw({ opt_condition_value: null }), amounts), false, 'อ่านตัวเลือกไม่ได้ = ไม่เดา');
  assert.equal(isShownGiftPromotion(mybacinRaw({ wizard_id: null }), amounts), false);
  // ไม่มีจำนวนเงินของโปรนั้นหรือไม่มีรหัสโปร = false
  assert.equal(isShownGiftPromotion(mybacinRaw(), new Map()), false);
  assert.equal(isShownGiftPromotion(mybacinRaw(), new Map([[306, 490]])), false);
  assert.equal(isShownGiftPromotion(mybacinRaw({ sys_promotion_id: 999 }), amounts), false);
  assert.equal(isShownGiftPromotion(mybacinRaw({ sys_promotion_id: null }), amounts), false);
});

test('buildPromotionRows: โปร 11/1/1 (MYBACIN) และ 11/2/1 (BMSs 490) เข้าตารางเป็นการ์ดข้อมูล (promo_price/promo_text เป็น NULL แม้ SQL มีราคาระดับ 9) · มีของแถมหรือไม่ก็ตาม · โปรแถมชุดอื่นยังตัด · รายงาน infoOnly', () => {
  const other = (id, name, wizard, condition, discount, extra = {}) => giftRaw({
    sys_promotion_id: id, promo_name: name, wizard_id: wizard, opt_condition_value: condition, opt_discount_item: discount, sys_item_id: id * 10, sku: `G${id}`, ...extra,
  });
  const built = buildPromotionRows([
    raw({ is_gift_promo: 0, price_formula: '120', level0_price: '150' }), // 7: โปรปกติ พิมพ์ป้ายได้
    giftRaw({ sys_item_id: 601, sku: '500084', price_formula: '490', level0_price: '590', promo_text: 'ข้อความโปร' }), // 306 โปรแถม 11/2/1 → การ์ดข้อมูล: มีราคาระดับ 9 และข้อความ แต่ต้องไม่ถูกส่งขึ้นไป
    giftRaw({ sys_item_id: 602, sku: '500085' }),
    other(294, 'NU890FREEGIFT', 11, '2', '1', { is_gift_promo: 0, price_formula: '-10%', level0_price: '1000' }), // 11/2/1 ไม่มีของแถม → การ์ดข้อมูลเหมือนกัน
    mybacinRaw({ sys_item_id: 701, sku: '200776', price_formula: '50', level0_price: '65', promo_text: 'ข้อความโปร MYBACIN' }), // 305 โปรแถม 11/1/1 → การ์ดข้อมูล: มีราคาระดับ 9 และข้อความ แต่ต้องไม่ถูกส่งขึ้นไป
    mybacinRaw({ sys_item_id: 702, sku: '200777' }),
    mybacinRaw({ sys_item_id: 703, sku: 'DEPOSIT' }), // ผ่านด่านเดียวกับโปรอื่น → นับเป็น deposit
    mybacinRaw({ sys_item_id: 704, sku: '200778', item_used: 0 }), // ... และ inactive
    other(300, 'BMS 1free1', 21, '2', '1'), // 21/2/1 โปรแถม ยังตัด
    other(310, 'ชุดที่ยังไม่ยืนยัน', 11, '3', '1'), // 11/3/1 โปรแถม ยังตัด
  ], [cond(306), cond(294, { value_a: '890.0000' }), cond(305, { value_a: '65.0000' }), cond(300, { value_a: '1.0000' }), cond(310, { value_a: '100.0000' })]);
  assert.deepEqual(built.rows.map(row => [row.sys_promotion_id, row.sku, row.promo_price, row.promo_text, row.condition_amount, row.opt_condition_value, row.opt_discount_item]), [
    [7, '100001', 120, null, null, 3, 4],
    [294, 'G294', null, null, 890, 2, 1],
    [305, '200776', null, null, 65, 1, 1],
    [305, '200777', null, null, 65, 1, 1],
    [306, '500084', null, null, 490, 2, 1],
    [306, '500085', null, null, 490, 2, 1],
  ]);
  assert.deepEqual(built.infoOnly, [
    { id: 294, name: 'NU890FREEGIFT', combo: '11/2/1', amount: 890, rows: 1, gift: false, freeItems: [] },
    { id: 305, name: '200776 MYBACIN', combo: '11/1/1', amount: 65, rows: 2, gift: true, freeItems: [] },
    { id: 306, name: 'BMSs 490 free S00159', combo: '11/2/1', amount: 490, rows: 2, gift: true, freeItems: [] },
  ], '11/1/1 และ 11/2/1 ทั้งที่มีและไม่มีของแถม');
  assert.deepEqual(built.gifts, [{ id: 300, name: 'BMS 1free1', rows: 1 }, { id: 310, name: 'ชุดที่ยังไม่ยืนยัน', rows: 1 }], 'โปรแถมชุดอื่น (21/2/1 · 11/3/1) ยังตัดทั้งโปร และไม่ปนกับการ์ดข้อมูล');
  assert.deepEqual(built.shownGifts, []);
  // สถิติราคาไม่ปนแถวของการ์ดข้อมูล (5 แถว): มีราคา = แถวของโปร 7 เท่านั้น
  assert.deepEqual(built.stats, { total: 10, inactive: 1, deposit: 1, merged: 0, withoutUnit: 0, priced: 1, byNumber: 1, byFormula: 0, noLevel9: 0, invalidPrice: 0, branchPriced: 0, infoOnly: 5 });
  for (const hidden of ['G300', 'G310']) assert.ok(!JSON.stringify(built.rows).includes(hidden), `${hidden}: โปรแถมที่ยังตัดต้องไม่หลุดขึ้นไป`);
  const infoRows = built.rows.filter(row => [294, 305, 306].includes(row.sys_promotion_id));
  assert.equal(infoRows.length, 5);
  assert.ok(infoRows.every(row => row.promo_price === null && row.promo_text === null), 'การ์ดข้อมูล (11/1/1 และ 11/2/1): ไม่มีราคา/ข้อความโปร — จุดแดง/NEW จึงไม่ติด และไม่ส่งราคาของแถวที่ตั้งใจไม่ให้พิมพ์');
  assert.ok(!/"promo_price":(50|490|900)/.test(JSON.stringify(infoRows)), 'ราคาจาก SQL ไม่หลุดผ่านช่องอื่น');
  assert.deepEqual(built.conditionInfo.usable, [
    { id: 294, name: 'NU890FREEGIFT', amount: 890 }, { id: 305, name: '200776 MYBACIN', amount: 65 }, { id: 306, name: 'BMSs 490 free S00159', amount: 490 },
  ], 'การ์ดข้อมูลมีจำนวนเงินในสรุปด้วย (ไว้แสดงบรรทัด "ลดเฉพาะ x บาทแรก" / "ซื้อครบ x บาท")');
  assert.ok(built.rows.every(row => !('price_formula' in row) && !('level0_price' in row)), 'ค่าดิบของราคาไม่หลุดขึ้น Supabase');
  // ตัวนับโปรที่ข้าม: SQL นับโปรแถม 306 305 300 310 = 4 (294 ไม่มีของแถมไม่ถูกนับ) → หัก 305 และ 306 ที่ขึ้นเป็นการ์ดข้อมูล = 2 (300 · 310)
  assert.equal(skippedAfterShownGifts(4, built.shownGifts, built.infoOnly), 2);
});

test('การ์ดข้อมูล 11/1/1 และ 11/2/1 ขึ้นได้โดยไม่พึ่งสิทธิ์ PROCONDITIONVALUE (ไม่มีจำนวนเงิน = การ์ดยังอยู่ แค่ไม่มีบรรทัดเงื่อนไข) · แถวผิดรูปของโปรนี้ทำให้ทั้งชุดไม่ถูกส่งเหมือนโปรที่ขึ้นหน้าเว็บทั่วไป', () => {
  const bmss = [giftRaw({ sys_item_id: 601, sku: '500084', price_formula: '490', level0_price: '590' }), giftRaw({ sys_item_id: 602, sku: '500085' })];
  const mybacin = [mybacinRaw({ sys_item_id: 701, sku: '200776', price_formula: '50', level0_price: '65' }), mybacinRaw({ sys_item_id: 702, sku: '200777' })];
  for (const conditions of [undefined, [], [cond(306, { condition_rows: 2 }), cond(305, { condition_rows: 2 })], [cond(306, { cond_operator: '>' }), cond(305, { cond_operator: '>' })]]) {
    const built = buildPromotionRows([...mybacin, ...bmss], conditions);
    assert.deepEqual(built.rows.map(row => [row.sku, row.promo_price, row.promo_text, row.condition_amount]), [
      ['200776', null, null, null], ['200777', null, null, null], ['500084', null, null, null], ['500085', null, null, null],
    ]);
    assert.deepEqual(built.infoOnly, [
      { id: 305, name: '200776 MYBACIN', combo: '11/1/1', amount: null, rows: 2, gift: true, freeItems: [] },
      { id: 306, name: 'BMSs 490 free S00159', combo: '11/2/1', amount: null, rows: 2, gift: true, freeItems: [] },
    ]);
    assert.deepEqual(built.gifts, []);
    assert.deepEqual(built.shownGifts, []);
  }
  // อ่านจำนวนเงินได้ → ส่งขึ้นไปด้วย (เว็บใช้แสดง "ลดเฉพาะ 65 บาทแรก" / "ซื้อครบ 490 บาท")
  const withAmount = buildPromotionRows([...mybacin, ...bmss], [cond(305, { value_a: '65.0000' }), cond(306)]);
  assert.deepEqual(withAmount.rows.map(row => row.condition_amount), [65, 65, 490, 490]);
  assert.deepEqual(withAmount.infoOnly.map(promo => [promo.id, promo.amount]), [[305, 65], [306, 490]]);
  // แถวผิดรูป (ไม่มี SKU) ของโปรนี้ = throw ไม่ส่งทั้งชุด เหมือนโปรอื่นที่ขึ้นหน้าเว็บ (การ์ดข้อมูลไม่ใช่โปรที่ตัดทิ้งแล้วจึงไม่ข้ามด่านนี้)
  assert.throws(() => buildPromotionRows([giftRaw({ sys_item_id: 602, sku: '  ' })]), /missing promotion\/item id, SKU or date/);
  assert.throws(() => buildPromotionRows([mybacinRaw({ sys_item_id: 702, sku: '  ' })]), /missing promotion\/item id, SKU or date/);
  // สินค้าไม่ใช้งาน/DEPOSIT ของโปรนี้ถูกกรองเหมือนโปรอื่น · ถ้าไม่เหลือแถวเลย ไม่นับเป็นการ์ดข้อมูล (ไม่มีการ์ดให้เห็น)
  const filtered = buildPromotionRows([giftRaw({ sys_item_id: 603, sku: 'DEPOSIT' }), giftRaw({ sys_item_id: 604, sku: '500086', item_used: 0 })], [cond(306)]);
  assert.deepEqual(filtered.rows, []);
  assert.deepEqual(filtered.infoOnly, []);
  assert.equal(skippedAfterShownGifts(1, filtered.shownGifts, filtered.infoOnly), 1, 'โปรแถมที่ไม่ได้ขึ้นหน้าเว็บจริง ยังนับเป็นโปรที่ข้าม');
});

test('โปร 11/1/1 (MYBACIN) ที่อ่านจำนวนเงินไม่ได้ยังขึ้นเป็นการ์ดข้อมูล (ไม่ถูกตัดเหมือนเดิม) · ส่วนโปรแถมชุดอื่น (11/3/1 · 21/2/1) ยังถูกตัดแม้มีจำนวนเงิน', () => {
  const rows = [mybacinRaw({ sys_item_id: 701, sku: '200776', price_formula: '50', level0_price: '65' }), mybacinRaw({ sys_item_id: 702, sku: '200777' })];
  for (const [label, conditions] of [
    ['ไม่ได้ส่งเงื่อนไขมา (ยังไม่ GRANT / รุ่นเก่า)', undefined], ['ว่าง', []], ['หลายแถวเงื่อนไข', [cond(305, { condition_rows: 2 })]],
    ['ตัวดำเนินการ >', [cond(305, { cond_operator: '>' })]], ['ค่า 0', [cond(305, { value_a: '0' })]], ['เงื่อนไขของโปรอื่นเท่านั้น', [cond(999)]],
  ]) {
    const built = buildPromotionRows(rows, conditions);
    assert.deepEqual(built.rows.map(row => [row.sku, row.promo_price, row.condition_amount]), [['200776', null, null], ['200777', null, null]], label);
    assert.deepEqual(built.gifts, [], label);
    assert.deepEqual(built.shownGifts, [], label);
    assert.deepEqual(built.infoOnly, [{ id: 305, name: '200776 MYBACIN', combo: '11/1/1', amount: null, rows: 2, gift: true, freeItems: [] }], `${label}: 11/1/1 เป็นการ์ดข้อมูลโดยไม่พึ่งจำนวนเงิน`);
  }
  const ok = buildPromotionRows(rows, [cond(305, { value_a: '65' })]);
  assert.deepEqual(ok.infoOnly, [{ id: 305, name: '200776 MYBACIN', combo: '11/1/1', amount: 65, rows: 2, gift: true, freeItems: [] }]);
  assert.deepEqual(ok.rows.map(row => row.promo_price), [null, null], 'อ่านจำนวนเงินได้ก็ยังไม่มีราคาโปร');
  // โปรแถมชุดที่ยังไม่ยืนยันยังถูกตัดแม้มีจำนวนเงิน
  const otherGift = buildPromotionRows([
    giftRaw({ sys_promotion_id: 310, promo_name: 'ชุด 11/3/1', opt_condition_value: '3', opt_discount_item: '1', sys_item_id: 710, sku: 'G310' }),
    giftRaw({ sys_promotion_id: 300, promo_name: 'BMS 1free1', wizard_id: 21, opt_condition_value: '2', opt_discount_item: '1', sys_item_id: 711, sku: 'G300' }),
  ], [cond(310, { value_a: '100' }), cond(300, { value_a: '1' })]);
  assert.deepEqual(otherGift.rows, []);
  assert.deepEqual(otherGift.infoOnly, []);
  assert.deepEqual(otherGift.gifts.map(gift => gift.id), [300, 310]);
});

test('freeItemsByPromotion และ buildPromotionRows: แปลงสินค้าแถม (I/L/G · รวมรายการซ้ำ · ตัดบรรทัดหมายเหตุ) และเปลี่ยน hash เมื่อของแถมเปลี่ยน', () => {
  const mapped = freeItemsByPromotion([
    { sys_promotion_id: 306, result_set_no: 1, free_item_no: 2, free_item_type: 'I ', sku: ' S00159 ', item_name: " BMs ACEROLA 15's\r\nหมายเหตุ", unit: ' กล่อง ', quantity: '1.0000' },
    { sys_promotion_id: 306, result_set_no: 1, free_item_no: 1, free_item_type: 'I', sku: 'S00159', item_name: "BMs ACEROLA 15's", unit: 'กล่อง', quantity: '2.0000' },
    { sys_promotion_id: 306, result_set_no: 2, free_item_no: 1, free_item_type: 'L', sku: null, item_name: null, item_list_name: ' ชุดของแถมพิเศษ ', unit: null, quantity: '1.5000' },
    { sys_promotion_id: 305, result_set_no: 1, free_item_no: 1, free_item_type: 'G', sku: null, item_name: null, item_list_name: '', unit: 'ชุด', quantity: '0' },
    { sys_promotion_id: 305, result_set_no: 1, free_item_no: 2, free_item_type: 'I', sku: null, item_name: null, item_list_name: null, unit: null, quantity: '1' },
  ]);
  assert.deepEqual(mapped.get(306), [
    { sku: 'S00159', name: "BMs ACEROLA 15's", unit: 'กล่อง', qty: 3 },
    { sku: null, name: 'ชุดของแถมพิเศษ', unit: null, qty: 1.5 },
  ]);
  assert.deepEqual(mapped.get(305), [{ sku: null, name: 'กลุ่มสินค้าแถม', unit: 'ชุด', qty: null }]);

  const builtA = buildPromotionRows([giftRaw()], [cond(306)], [
    { sys_promotion_id: 306, result_set_no: 1, free_item_no: 1, free_item_type: 'I', sku: 'S00159', item_name: "BMs ACEROLA 15's", unit: 'กล่อง', quantity: '1.0000' },
  ]);
  const builtB = buildPromotionRows([giftRaw()], [cond(306)], [
    { sys_promotion_id: 306, result_set_no: 1, free_item_no: 1, free_item_type: 'I', sku: 'S00159', item_name: "BMs ACEROLA 15's", unit: 'กล่อง', quantity: '2.0000' },
  ]);
  assert.deepEqual(builtA.rows[0].free_items, [{ sku: 'S00159', name: "BMs ACEROLA 15's", unit: 'กล่อง', qty: 1 }]);
  assert.notEqual(promotionHash(builtA.rows, 0), promotionHash(builtB.rows, 0), 'จำนวนหรือรายการของแถมเปลี่ยนต้องเปลี่ยน hash');
  assert.match(describeDryRun({ ...builtA, skipped: 0 }, 'h'), /401|แถม S00159 BMs ACEROLA 15's ×1 กล่อง/);
});

test('infoOnly ของ 11/1/1 นับเฉพาะโปรที่เหลือแถวจริง · เปลี่ยนจากเดิมที่มีราคาโปรเป็นไม่มีราคา (การ์ดข้อมูล) ทำให้ hash เปลี่ยน (Supabase รับชุดใหม่ล้างราคา)', () => {
  const onlyFiltered = buildPromotionRows([mybacinRaw({ sys_item_id: 703, sku: 'DEPOSIT' }), mybacinRaw({ sys_item_id: 704, sku: '200778', item_used: 0 })], [cond(305, { value_a: '65' })]);
  assert.deepEqual(onlyFiltered.rows, []);
  assert.deepEqual(onlyFiltered.infoOnly, [], 'แถวถูกกรองหมดไม่ได้ขึ้นหน้าเว็บ — ต้องไม่ถูกหักออกจากโปรที่ข้าม');
  assert.equal(skippedAfterShownGifts(1, onlyFiltered.shownGifts, onlyFiltered.infoOnly), 1);
  assert.throws(() => buildPromotionRows([mybacinRaw({ sys_item_id: 705, sku: '  ' })], [cond(305, { value_a: '65' })]), /missing promotion\/item id, SKU or date/);
  // จำลองการเปลี่ยนรุ่นของ MYBACIN: เดิมแถวมี promo_price = 50 → รุ่นนี้ promo_price = null → hash ต้องต่าง เพื่อให้ซิงค์เขียนทับล้างราคาใน Supabase
  const nowInfo = buildPromotionRows([mybacinRaw({ sys_item_id: 701, sku: '200776', price_formula: '50', level0_price: '65' })], [cond(305, { value_a: '65' })]);
  const oldPricedRows = [{ ...nowInfo.rows[0], promo_price: 50 }];
  assert.notEqual(promotionHash(oldPricedRows, 0), promotionHash(nowInfo.rows, 0), 'Supabase ต้องรับชุดใหม่เพื่อล้างราคาโปรของ MYBACIN ไม่ใช่ "ข้อมูลเหมือนเดิม"');
});

test('skippedAfterShownGifts: หักโปรแถมที่ขึ้นหน้าเว็บ (shownGifts) และโปรแถมที่เป็นการ์ดข้อมูล (11/1/1 · 11/2/1) · การ์ดข้อมูลที่ไม่มีของแถมไม่ต้องหัก (SQL ไม่ได้นับ) · ไม่ติดลบ · ค่าที่ไม่ใช่ตัวเลข = 0', () => {
  assert.equal(skippedAfterShownGifts(2, [{ id: 305 }]), 1);
  assert.equal(skippedAfterShownGifts(2, []), 2);
  assert.equal(skippedAfterShownGifts(2), 2);
  assert.equal(skippedAfterShownGifts(0, [{ id: 305 }]), 0);
  assert.equal(skippedAfterShownGifts('3', [{}, {}]), 1);
  assert.equal(skippedAfterShownGifts(undefined, [{}]), 0);
  assert.equal(skippedAfterShownGifts(Number.NaN), 0);
  // โปรชุดการ์ดข้อมูล (11/1/1 · 11/2/1): ที่มีของแถม SQL นับไว้ในโปรแถมแล้ว → หักเมื่อขึ้นหน้าเว็บ · ที่ไม่มีของแถม SQL ไม่ได้นับ → ไม่ต้องหัก
  assert.equal(skippedAfterShownGifts(2, [], [{ id: 305, gift: true }, { id: 306, gift: true }]), 0);
  assert.equal(skippedAfterShownGifts(2, [], [{ id: 306, gift: true }]), 1);
  assert.equal(skippedAfterShownGifts(2, [], [{ id: 294, gift: false }]), 2);
  assert.equal(skippedAfterShownGifts(3, [{ id: 309 }], [{ id: 305, gift: true }, { id: 294, gift: false }]), 1);
  assert.equal(skippedAfterShownGifts(1, [], [{ gift: true }, { gift: true }]), 0, 'ไม่ติดลบ');
});

test('สรุป --dry-run: การ์ดข้อมูล (11/1/1 · 11/2/1) และโปรแถมที่ตัด แยกคนละบรรทัด · โปรที่ข้ามคิดถูก · ตัวหารราคาไม่รวมแถวของการ์ดข้อมูล · อ่านจำนวนเงินไม่ได้ไม่บอกผิดว่า MYBACIN ถูกตัด', () => {
  const built = buildPromotionRows([
    raw({ sys_promotion_id: 307, promo_name: '1-31 DEC 2026', wizard_id: 21, sys_item_id: 501, sku: '100001', price_formula: '99', level0_price: '120' }),
    mybacinRaw({ sys_item_id: 701, sku: '200776', price_formula: '50', level0_price: '65' }),
    mybacinRaw({ sys_item_id: 702, sku: '200777' }),
    giftRaw({ sys_item_id: 601, sku: '500084', price_formula: '490', level0_price: '590' }),
    giftRaw({ sys_item_id: 602, sku: '500085' }),
    giftRaw({ sys_promotion_id: 300, promo_name: 'BMS 1free1', wizard_id: 21, sys_item_id: 801, sku: '300001' }),
  ], [cond(305, { value_a: '65.0000' }), cond(306), cond(307, { value_a: '1.0000' })]);
  const skipped = skippedAfterShownGifts(3, built.shownGifts, built.infoOnly); // SQL นับโปรแถม 305 306 300 = 3 → หัก 305 และ 306 (การ์ดข้อมูล) = 1 (300)
  assert.equal(skipped, 1);
  const out = describeDryRun({ ...built, skipped }, promotionHash(built.rows, skipped));
  assert.match(out, /5 rows from 3 promotions; 1 promotions skipped/);
  assert.match(out, /ราคาโปร \(ระดับ 9\): คำนวณได้ 1\/1 /, 'ตัวหารไม่รวม 4 แถวของการ์ดข้อมูล (305 + 306 ไม่มีราคาโดยตั้งใจ)');
  assert.doesNotMatch(out, /โปรแถมที่ขึ้นหน้าเว็บ/, 'SHOWN_GIFT_COMBOS ว่าง = ไม่มีบรรทัดโปรแถมพิมพ์ป้าย');
  assert.match(out, /โปรแสดงเป็นการ์ดข้อมูลอย่างเดียว กดเข้าไปพิมพ์ป้ายไม่ได้ \(ชุดค่า 11\/1\/1 · 11\/2\/1 — ผู้ใช้สั่ง 2026-12-03 · ส่งขึ้นตารางโดยไม่มีราคา\/ข้อความโปร\): 2 โปร \(4 แถว\) — 305 200776 MYBACIN \[11\/1\/1\] x = 65 บาท · 2 แถว · 306 BMSs 490 free S00159 \[11\/2\/1\] x = 490 บาท · 2 แถว/);
  assert.match(out, /โปรแถม \(มีของแถมใน PROFREEITEM\) ไม่ทำป้าย: 1 โปร \(1 แถว ไม่ส่งขึ้นตาราง\) — BMS 1free1/);
  // อ่านจำนวนเงินของการ์ดข้อมูลไม่ได้ = บอกชัดว่าการ์ดจะไม่มีบรรทัดเงื่อนไข
  const noAmount = buildPromotionRows([mybacinRaw({ sys_item_id: 701, sku: '200776' }), giftRaw({ sys_item_id: 601, sku: '500084' })], []);
  const noAmountOut = describeDryRun({ ...noAmount, skipped: 0 }, 'h');
  assert.match(noAmountOut, /305 200776 MYBACIN \[11\/1\/1\] x = ไม่พบจำนวนเงิน \(การ์ดจะไม่มีบรรทัดเงื่อนไข\) · 1 แถว/);
  assert.match(noAmountOut, /306 BMSs 490 free S00159 \[11\/2\/1\] x = ไม่พบจำนวนเงิน \(การ์ดจะไม่มีบรรทัดเงื่อนไข\) · 1 แถว/);
  const none = describeDryRun({ ...buildPromotionRows([raw()]), skipped: 0 }, 'h');
  assert.doesNotMatch(none, /ที่ขึ้นหน้าเว็บ|การ์ดข้อมูล|ไม่ทำป้าย/, 'ไม่มีโปรเหล่านี้ = ไม่มีบรรทัด');
  const deniedOut = describeDryRun({ ...built, skipped: 3, conditionsDenied: true }, 'h');
  assert.match(deniedOut, /บรรทัดเงื่อนไขที่มีจำนวนเงินจะไม่ขึ้นบนการ์ด/);
  assert.doesNotMatch(deniedOut, /MYBACIN ยังถูกตัด/, 'MYBACIN เป็นการ์ดข้อมูลแล้ว ไม่ถูกตัดแม้ยังไม่ได้ GRANT PROCONDITIONVALUE');
  // ผู้เรียกรุ่นเก่าที่ไม่ส่ง shownGifts/infoOnly ก็ยังพิมพ์สรุปได้
  assert.doesNotThrow(() => describeDryRun({ rows: built.rows, stats: built.stats, skipped: 0 }, 'h'));
});

// รัน SQL ของ Agent จริงกับตารางจำลองบน SQLite (Node 22.13+) — เครื่องทดสอบไม่มี MSSQL จึงเป็นด่านเดียวที่จับ SQL ผิดรูป ราคาผูกผิดหน่วย หรือราคาทุนหลุด
// shim แค่ 2 อย่างของ T-SQL: CONVERT(char(10), x, 23) และ CAST(@today AS date) (SQLite แปลงเป็น NUMERIC เหลือแค่ปี → เทียบวันที่ผิดเงียบ ๆ)
const { DatabaseSync } = await import('node:sqlite').catch(() => ({}));
// คอลัมน์ของ PROMOTION ที่ fixture ใส่ค่าในคำสั่ง INSERT เดียวกัน — OPTCONDITIONVALUE / OPTPRODISCITEM เป็นคอลัมน์ท้ายตาราง ใส่ภายหลังด้วย UPDATE (ค่าเริ่มต้น NULL)
const PROMOTION_FIXTURE_COLUMNS = 'SYSPROMOTIONID, PROMOTIONID, PROMOTIONNAME, BEGDATE, ENDDATE, PROWIZARDID, PRORESULTTYPE, PRIORITYNO, COUNTINGQUANTITY, LIMITSAMEITEM, FEVERYDAY, FALLBRANCH, FALLMEMBERTYPE, FACTIVE, FALLITEM';
test('รัน SQL จริงบน SQLite: ราคาโปรผูกถูกสินค้า×หน่วย (ระดับ 9 + ฐานระดับ 0) · โปรหมดอายุ/ปิดใช้งานไม่มา · ราคาทุนระดับ 4 ไม่หลุดขึ้น Supabase', { skip: !DatabaseSync }, () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.function('CONVERT', { varargs: true }, (_type, value) => (value == null ? null : String(value).slice(0, 10)));
    db.exec(`
      CREATE TABLE PROMOTION (SYSPROMOTIONID INTEGER, PROMOTIONID TEXT, PROMOTIONNAME TEXT, BEGDATE TEXT, ENDDATE TEXT,
        PROWIZARDID INTEGER, PRORESULTTYPE TEXT, PRIORITYNO INTEGER, COUNTINGQUANTITY REAL, LIMITSAMEITEM REAL,
        FEVERYDAY INTEGER, FALLBRANCH INTEGER, FALLMEMBERTYPE INTEGER, FACTIVE INTEGER, FALLITEM TEXT,
        OPTCONDITIONVALUE INTEGER, OPTPRODISCITEM INTEGER);
      CREATE TABLE PROSELECTITEM (SYSPROMOTIONID INTEGER, SELECTITEMTYPE TEXT, SELECTITEMNO INTEGER, SYSITEMID INTEGER, SYSUNITID INTEGER);
      CREATE TABLE PROSELECTITEMLIST (SYSPROMOTIONID INTEGER, SELECTITEMNO INTEGER, SYSITEMID INTEGER, SYSUNITID INTEGER);
      CREATE TABLE PROFREEITEM (SYSPROMOTIONID INTEGER, SYSRESULTSETNO INTEGER, FREEITEMNO INTEGER, FREEITEMTYPE TEXT, SYSITEMID INTEGER, SYSUNITID INTEGER, ITEMLISTNAME TEXT, QUANTITY REAL);
      CREATE TABLE ITEMS (SYSITEMID INTEGER, ITEMID TEXT, ITEMNAME TEXT, FUSED INTEGER, FSHOWONREPORT INTEGER, FONEPRICEALLBRANCH INTEGER);
      CREATE TABLE ITEMUNIT (SYSITEMID INTEGER, SYSUNITID INTEGER);
      CREATE TABLE UNITNAME (SYSUNITID INTEGER, UNITNAME TEXT);
      CREATE TABLE ITEMPRICELEVEL (SYSITEMID INTEGER, SYSUNITID INTEGER, LEVELNO INTEGER, PRICE REAL, FMLPRICE TEXT);
      -- ตารางเงื่อนไขของโปร (คอลัมน์จริงจากผล SSMS 2026-12-02) — PROFIXPRICE/VALUEB เป็นคอลัมน์ที่ Agent ต้องไม่อ่าน (ใส่ค่าเฝ้าระวัง 777.77 ไว้จับการรั่ว)
      CREATE TABLE PROCONDITIONVALUE (SYSPROMOTIONID INTEGER, SYSCONDITIONNO INTEGER, VALUEA REAL, OPERATOR TEXT, VALUEB REAL, PROFIXPRICE REAL);

      INSERT INTO UNITNAME VALUES (10, 'ขวด'), (11, 'ลัง');
      INSERT INTO ITEMS VALUES
        (1, '600309', 'น้ำยา A', 1, 1, 1), (2, '600310', 'สินค้า B', 1, 1, 0), (3, '600311', 'สินค้า C', 1, 1, 1),
        (4, '600312', 'สินค้า D', 1, 1, 1), (5, '600313', 'สินค้า E', 1, 1, 1), (6, 'DEPOSIT', 'มัดจำ', 1, 1, 1), (7, '600320', 'เลิกขาย', 0, 1, 1);
      INSERT INTO ITEMUNIT VALUES (1, 10), (1, 11), (2, 10), (3, 10), (4, 10), (6, 10), (7, 10);
      -- ระดับ 0 = ราคาตั้งต้น · ระดับ 9 = ราคาโปร (FMLPRICE เป็น char(400) มีช่องว่างท้าย) · ระดับ 4 = ราคาทุน · ระดับ 1 = ราคาอื่น (ห้ามอ่านทั้งคู่)
      -- สินค้า 1 หน่วยขวดมีแถวซ้ำระดับ 0 และ 9 เพื่อพิสูจน์ว่า scalar subquery ไม่คูณจำนวนแถว
      INSERT INTO ITEMPRICELEVEL VALUES
        (1, 10, 0, 578, ''), (1, 10, 0, 578, ''), (1, 11, 0, 6000, ''),
        (1, 10, 9, 0, '495      '), (1, 10, 9, 0, '495      '), (1, 11, 9, 0, '-10%     '),
        (1, 10, 4, 432.92, ''), (1, 11, 4, 4321.09, ''), (1, 10, 1, 0, '777.77'),
        (2, 10, 0, 100, ''), (2, 10, 9, 0, '+20'),
        (3, 10, 0, 100, ''),
        (4, 10, 0, 100, ''), (4, 10, 9, 0, 'abc'),
        (6, 10, 9, 0, '50'), (7, 10, 9, 0, '60');
      -- วันนี้ = 2026-12-10: 102 หมดอายุเมื่อวาน · 103 ปิดใช้งาน · 104 ทั้งร้าน (A) · 105 กลุ่มสินค้า (G) · 106 สิ้นสุดวันนี้ (ยังอยู่) · 107 ยังไม่เริ่ม (SQL ไม่ตัด เว็บตัดตามวันที่ไทย)
      INSERT INTO PROMOTION (${PROMOTION_FIXTURE_COLUMNS}) VALUES
        (100, 'P100', 'โปรปกติ', '2026-12-01', '2026-12-31', 23, 'F', 1, 2, 0, 1, 1, 1, 1, 'S'),
        (101, 'P101', 'โปรรายการ', '2026-12-05', '2026-12-20', 23, 'F', 1, 1, 0, 1, 1, 1, 1, 'S'),
        (102, 'P102', 'หมดแล้ว', '2026-11-01', '2026-12-09', 23, 'F', 1, 1, 0, 1, 1, 1, 1, 'S'),
        (103, 'P103', 'ปิดใช้งาน', '2026-12-01', '2026-12-31', 23, 'F', 1, 1, 0, 1, 1, 1, 0, 'S'),
        (104, 'P104', 'ทั้งร้าน', '2026-12-01', '2026-12-31', 23, 'F', 1, 1, 0, 1, 1, 1, 1, 'A'),
        (105, 'P105', 'กลุ่มสินค้า', '2026-12-01', '2026-12-31', 23, 'F', 1, 1, 0, 1, 1, 1, 1, 'S'),
        (106, 'P106', 'สิ้นสุดวันนี้', '2026-12-01', '2026-12-10', 23, 'F', 1, 1, 0, 1, 1, 1, 1, 'S'),
        (107, 'P107', 'ยังไม่เริ่ม', '2026-12-20', '2027-01-10', 23, 'F', 1, 1, 0, 1, 1, 1, 1, 'S');
      -- ตัวเลือกของโปร (OPTCONDITIONVALUE, OPTPRODISCITEM): 100 และ 106 = (3, 4) · 101 = (2, ไม่มีค่า) · โปรอื่นไม่มีค่า (NULL)
      UPDATE PROMOTION SET OPTCONDITIONVALUE = 3, OPTPRODISCITEM = 4 WHERE SYSPROMOTIONID IN (100, 106);
      UPDATE PROMOTION SET OPTCONDITIONVALUE = 2 WHERE SYSPROMOTIONID = 101;
      INSERT INTO PROSELECTITEM VALUES
        (100, 'I', 1, 1, 10), (100, 'I', 2, 1, 11), (100, 'I', 3, 2, 10), (100, 'I', 4, 3, 10), (100, 'I', 5, 6, 10), (100, 'I', 6, 7, 10),
        (101, 'L', 1, 0, 0), (102, 'I', 1, 1, 10), (103, 'I', 1, 1, 10), (105, 'G', 1, 0, 0), (106, 'I', 1, 1, 10), (107, 'I', 1, 2, 10);
      INSERT INTO PROSELECTITEMLIST VALUES (101, 1, 4, 10), (101, 1, 5, 99);
      -- 100 = ครบ 490 (OPERATOR เป็น char(n) มีช่องว่างท้ายแบบ MSSQL) · 101 = สองช่วง (5 และ 10) · 102 หมดอายุแล้ว (SQL ต้องตัดออก) · 106 ตัวดำเนินการ '>' · 107 ค่า 0 · 103–105 ไม่มีแถวเงื่อนไข
      INSERT INTO PROCONDITIONVALUE VALUES
        (100, 1, 490, '>=  ', 0, 777.77), (101, 1, 5, '>=', 0, 777.77), (101, 2, 10, '>=', 0, 777.77),
        (102, 1, 1, '>=', 0, 0), (106, 1, 3, '>', 0, 0), (107, 1, 0, '>=', 0, 0);
      -- ไม่ใส่ PROFREEITEM ให้โปรในชุดนี้: โปรที่มีของแถมถูกตัดทั้งโปร (ดูเทส "โปรที่มีของแถมทุกรูปแบบ" ด้านล่าง) ชุดนี้ตรวจราคา/หน่วย/ราคาทุน
    `);
    const forSqlite = sql => {
      const converted = sql.replaceAll('CAST(@today AS date)', '@today');
      assert.notEqual(converted, sql, 'ไม่พบ CAST(@today AS date) ให้แทน — SQL เปลี่ยนรูป ต้องปรับ shim นี้ตาม');
      return converted;
    };
    const params = { today: '2026-12-10' };
    const rawRows = db.prepare(forSqlite(PROMOTION_SQL)).all(params).map(row => ({ ...row }));
    const skipped = Number(db.prepare(forSqlite(PROMOTION_SKIPPED_SQL)).get(params).skipped);
    const conditionRows = db.prepare(forSqlite(PROMOTION_CONDITION_SQL)).all(params).map(row => ({ ...row }));

    assert.equal(skipped, 2, 'ทั้งร้าน (A) + กลุ่มสินค้า (G) — โปรหมดอายุ/ปิดใช้งานไม่นับ');
    assert.equal(rawRows.length, 10);
    assert.deepEqual([...new Set(rawRows.map(row => row.sys_promotion_id))].sort((a, b) => a - b), [100, 101, 106, 107]);
    const find = (promo, sku, unit) => rawRows.filter(row => row.sys_promotion_id === promo && row.sku === sku && (row.unit ?? null) === unit);
    assert.equal(find(100, '600309', 'ขวด').length, 1, 'แถวซ้ำใน ITEMPRICELEVEL ต้องไม่คูณแถวผลลัพธ์');
    assert.equal(find(100, '600309', 'ขวด')[0].price_formula.trim(), '495');
    assert.equal(Number(find(100, '600309', 'ขวด')[0].level0_price), 578);
    assert.equal(find(100, '600309', 'ลัง')[0].price_formula.trim(), '-10%');
    assert.equal(Number(find(100, '600309', 'ลัง')[0].level0_price), 6000, 'ฐานของหน่วยลังต้องเป็นราคาระดับ 0 ของหน่วยลัง ไม่ใช่ของหน่วยขวด');
    assert.equal(find(100, '600311', 'ขวด')[0].price_formula, null, 'ไม่มีระดับ 9 → ไม่มีสูตร');
    const noUnit = find(101, '600313', null)[0];
    assert.equal(noUnit.sys_unit_id, null);
    assert.equal(noUnit.price_formula, null, 'หน่วยไม่อยู่ใน ITEMUNIT → ไม่มีราคา');
    assert.equal(find(106, '600309', 'ขวด')[0].end_date, '2026-12-10', 'โปรที่สิ้นสุดวันนี้ยังอยู่');
    assert.equal(find(100, '600309', 'ขวด')[0].is_gift_promo, 0, 'โปรที่ไม่มีของแถมไม่ใช่โปรแถม');
    assert.equal(find(100, '600309', 'ขวด')[0].free_qty, null, 'ไม่มีแถวใน PROFREEITEM → free_qty เป็น NULL');
    // ตัวเลือกของโปรผ่านมาเป็นข้อความ (CAST) ทั้งก้อน I และ L · โปรที่ไม่มีค่า = NULL
    const optionsOf = row => [row.opt_condition_value, row.opt_discount_item];
    assert.deepEqual(optionsOf(find(100, '600309', 'ขวด')[0]), ['3', '4']);
    assert.deepEqual(optionsOf(find(101, '600312', 'ขวด')[0]), ['2', null]);
    assert.deepEqual(optionsOf(find(107, '600310', 'ขวด')[0]), [null, null]);

    const built = buildPromotionRows(rawRows);
    assert.deepEqual(built.stats, { total: 10, inactive: 1, deposit: 1, merged: 0, withoutUnit: 1, priced: 5, byNumber: 2, byFormula: 3, noLevel9: 2, invalidPrice: 1, branchPriced: 2, infoOnly: 0 });
    assert.deepEqual(built.rows.map(row => [row.sys_promotion_id, row.sku, row.unit, row.promo_price]), [
      [100, '600309', 'ขวด', 495], [100, '600309', 'ลัง', 5400], [100, '600310', 'ขวด', 120], [100, '600311', 'ขวด', null],
      [101, '600312', 'ขวด', null], [101, '600313', null, null], [106, '600309', 'ขวด', 495], [107, '600310', 'ขวด', 120],
    ]);
    assert.deepEqual(built.rows.map(row => [row.sys_promotion_id, row.opt_condition_value, row.opt_discount_item]), [
      [100, 3, 4], [100, 3, 4], [100, 3, 4], [100, 3, 4], [101, 2, null], [101, 2, null], [106, 3, 4], [107, null, null],
    ]);
    // จำนวนที่เงื่อนไขกำหนด: SQL รวมเป็นแถวเดียวต่อโปรที่ยังใช้งาน (102 หมดอายุไม่มา) · OPERATOR ถูก RTRIM
    assert.deepEqual(conditionRows.map(row => [row.sys_promotion_id, row.condition_rows, Number(row.value_a), row.cond_operator]).sort((a, b) => a[0] - b[0]),
      [[100, 1, 490, '>='], [101, 2, 5, '>='], [106, 1, 3, '>'], [107, 1, 0, '>=']]);
    const withConditions = buildPromotionRows(rawRows, conditionRows);
    assert.deepEqual(withConditions.rows.map(row => [row.sys_promotion_id, row.condition_amount]), [
      [100, 490], [100, 490], [100, 490], [100, 490], [101, null], [101, null], [106, null], [107, null],
    ], '490 ใช้ได้ · สองช่วง/ตัวดำเนินการ ">"/ค่า 0 ไม่เดา');
    assert.deepEqual(withConditions.conditionInfo.usable, [{ id: 100, name: 'โปรปกติ', amount: 490 }]);
    assert.ok(!JSON.stringify([conditionRows, withConditions.rows]).includes('777.77'), 'คอลัมน์ผลลัพธ์ของ PROCONDITIONVALUE (PROFIXPRICE) ต้องไม่หลุดออกมา');
    assert.deepEqual(built.samples, [
      { sku: '600309', unit: 'ลัง', level0: '6000', formula: '-10%', price: 5400 },
      { sku: '600310', unit: 'ขวด', level0: '100', formula: '+20', price: 120 },
      { sku: '600310', unit: 'ขวด', level0: '100', formula: '+20', price: 120 },
      { sku: '600309', unit: 'ขวด', level0: '578', formula: '495', price: 495 },
      { sku: '600309', unit: 'ขวด', level0: '578', formula: '495', price: 495 },
      { sku: '600312', unit: 'ขวด', level0: '100', formula: 'abc', price: null },
    ]);
    assert.ok(built.rows.every(row => !('price_formula' in row) && !('level0_price' in row) && !('one_price_all_branch' in row)));
    assert.equal(promotionHash(built.rows, skipped), promotionHash(buildPromotionRows([...rawRows].reverse()).rows, skipped), 'ลำดับแถวจาก SQL สลับได้ hash ต้องเท่าเดิม');

    // 🚨 ราคาทุนระดับ 4 (432.92 / 4321.09) และระดับ 1 (777.77) ต้องไม่โผล่ทั้งในแถวที่อ่านจาก MSSQL และแถวที่ส่งขึ้น Supabase (ตารางที่ anon อ่านได้)
    const everything = JSON.stringify([rawRows, built.rows, built.samples]);
    for (const secret of ['432.92', '4321.09', '777.77']) {
      assert.ok(!everything.includes(secret), `${secret} (ราคาทุนระดับ 4 / ราคาระดับ 1) ต้องไม่หลุดออกมา`);
    }
    const out = describeDryRun({ ...built, skipped }, promotionHash(built.rows, skipped));
    assert.match(out, /8 rows from 4 promotions; 2 promotions skipped/);
    assert.match(out, /: 23\/2\/\? × 2 \(โปรรายการ\) · 23\/3\/4 × 5 \(โปรปกติ, สิ้นสุดวันนี้\) · 23\/\?\/\? × 1 \(ยังไม่เริ่ม\)/);
    assert.match(out, /คำนวณได้ 5\/8 \(ตัวเลขตรง 2 · สูตร %\/\+\/- 3\)/);
  } finally {
    db.close();
  }
});

// โปรแถม = โปรที่มีของแถม (มีแถวใน PROFREEITEM) ไม่ว่ารูปแบบโปรใด — ตรวจเงื่อนไขกับ SQL จริง: ขอบเขตต้องแม่น (โปรที่ไม่มีของแถมห้ามถูกตัด)
// และโปรที่เข้าหลายเงื่อนไข (ทั้งร้าน/กลุ่มสินค้า + โปรแถม) ต้องนับเป็น "โปรที่ข้าม" ครั้งเดียว
// ค่าที่ร้านใช้จริง (ผล SSMS 2026-12-02): PRORESULTTYPE = 'P', COUNTINGQUANTITY = 1 ทุกโปร — fixture ตั้งตามนั้นเพื่อไม่ให้เทสพึ่งค่าที่แยกอะไรไม่ได้
test('รัน SQL จริงบน SQLite: โปรที่มีของแถมทุกรูปแบบ (ครบมูลค่า / ซื้อ 1 แถม 1 / ซื้อ N แถม M / รูปแบบที่ไม่รู้จัก) ถูกติดธงและนับเป็นโปรที่ข้ามโปรละครั้งเดียว · โปรที่ไม่มีของแถมไม่ถูกตัด', { skip: !DatabaseSync }, () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.function('CONVERT', { varargs: true }, (_type, value) => (value == null ? null : String(value).slice(0, 10)));
    db.exec(`
      CREATE TABLE PROMOTION (SYSPROMOTIONID INTEGER, PROMOTIONID TEXT, PROMOTIONNAME TEXT, BEGDATE TEXT, ENDDATE TEXT,
        PROWIZARDID INTEGER, PRORESULTTYPE TEXT, PRIORITYNO INTEGER, COUNTINGQUANTITY REAL, LIMITSAMEITEM REAL,
        FEVERYDAY INTEGER, FALLBRANCH INTEGER, FALLMEMBERTYPE INTEGER, FACTIVE INTEGER, FALLITEM TEXT,
        OPTCONDITIONVALUE INTEGER, OPTPRODISCITEM INTEGER);
      CREATE TABLE PROSELECTITEM (SYSPROMOTIONID INTEGER, SELECTITEMTYPE TEXT, SELECTITEMNO INTEGER, SYSITEMID INTEGER, SYSUNITID INTEGER);
      CREATE TABLE PROSELECTITEMLIST (SYSPROMOTIONID INTEGER, SELECTITEMNO INTEGER, SYSITEMID INTEGER, SYSUNITID INTEGER);
      CREATE TABLE PROFREEITEM (SYSPROMOTIONID INTEGER, SYSRESULTSETNO INTEGER, FREEITEMNO INTEGER, FREEITEMTYPE TEXT, SYSITEMID INTEGER, SYSUNITID INTEGER, ITEMLISTNAME TEXT, QUANTITY REAL);
      CREATE TABLE ITEMS (SYSITEMID INTEGER, ITEMID TEXT, ITEMNAME TEXT, FUSED INTEGER, FSHOWONREPORT INTEGER, FONEPRICEALLBRANCH INTEGER);
      CREATE TABLE ITEMUNIT (SYSITEMID INTEGER, SYSUNITID INTEGER);
      CREATE TABLE UNITNAME (SYSUNITID INTEGER, UNITNAME TEXT);
      CREATE TABLE ITEMPRICELEVEL (SYSITEMID INTEGER, SYSUNITID INTEGER, LEVELNO INTEGER, PRICE REAL, FMLPRICE TEXT);

      INSERT INTO UNITNAME VALUES (10, 'ขวด');
      INSERT INTO ITEMS VALUES
        (1, '700001', 'สินค้า 1', 1, 1, 1), (2, '700002', 'สินค้า 2', 1, 1, 1), (3, '700003', 'สินค้า 3', 1, 1, 1),
        (4, '700004', 'สินค้า 4', 1, 1, 1), (5, '700005', 'สินค้า 5', 1, 1, 1), (6, '700006', 'สินค้า 6', 1, 1, 1),
        (7, '700007', 'สินค้า 7', 1, 1, 1), (8, '700008', 'สินค้า 8', 1, 1, 1), (9, '700009', 'สินค้า 9', 1, 1, 1),
        (98, 'FREE98', 'ของแถม 98', 1, 1, 1), (99, 'FREE99', 'ของแถม 99', 1, 1, 1);
      INSERT INTO ITEMUNIT VALUES (1, 10), (2, 10), (3, 10), (4, 10), (5, 10), (6, 10), (7, 10), (8, 10), (9, 10);
      -- ราคาโปรระดับ 9: สินค้า 1 (อยู่ในโปรแถม 301 → ต้องไม่หลุดขึ้นไป) · สินค้า 3 (302 ไม่มีของแถม → ได้ราคา) · สินค้า 7 (309 ไม่มีของแถม → สูตร -10% ได้ราคา)
      INSERT INTO ITEMPRICELEVEL VALUES
        (1, 10, 0, 100, ''), (1, 10, 9, 0, '80'), (3, 10, 0, 120, ''), (3, 10, 9, 0, '90'), (7, 10, 0, 200, ''), (7, 10, 9, 0, '-10%');

      -- วันนี้ = 2026-12-10
      -- มีของแถม → ต้องถูกตัด: 301 ครบมูลค่า (11) · 303 "ซื้อ 1 แถม 1" (21) · 307 ครบมูลค่าตาม Item (13) มีทั้งส่วนกลุ่มสินค้า G และสินค้าเดี่ยว I
      --   308 "ซื้อ 2 แถม 1" (23) ของแถมเป็นสินค้าตัวเดียวกัน (2 แถว รวม 3) · 313 รูปแบบที่ไม่รู้จัก (99) · 304 ครบมูลค่าตามช่วง (12) แบบทั้งร้าน (FALLITEM A) ไม่มีแถวสินค้า
      -- มีของแถมแต่ไม่นับอยู่แล้ว: 305 หมดอายุเมื่อวาน · 306 ปิดใช้งาน
      -- ไม่มีของแถม → ต้องเก็บ: 302 ครบมูลค่า (11) · 309 ลดราคารายเดือน (21) · 310 ตามช่วง (22) ไม่มีราคาระดับ 9
      -- 311 ทั้งร้านที่ไม่มีของแถม → นับเป็นโปรที่ข้ามด้วยเหตุ A เหมือนเดิม
      INSERT INTO PROMOTION (${PROMOTION_FIXTURE_COLUMNS}) VALUES
        (301, 'P301', 'โปรแถม A', '2026-12-01', '2026-12-31', 11, 'P', 1, 1, 0, 1, 1, 1, 1, 'S'),
        (302, 'P302', 'ครบมูลค่า ไม่มีของแถม', '2026-12-01', '2026-12-31', 11, 'P', 2, 1, 0, 1, 1, 1, 1, 'S'),
        (303, 'P303', 'ซื้อ 1 แถม 1', '2026-12-01', '2026-12-31', 21, 'P', 3, 1, 0, 1, 1, 1, 1, 'S'),
        (304, 'P304', 'โปรแถมทั้งร้าน', '2026-12-01', '2026-12-31', 12, 'P', 4, 1, 0, 1, 1, 1, 1, 'A'),
        (305, 'P305', 'โปรแถมหมดอายุ', '2026-11-01', '2026-12-09', 11, 'P', 5, 1, 0, 1, 1, 1, 1, 'S'),
        (306, 'P306', 'โปรแถมปิดใช้งาน', '2026-12-01', '2026-12-31', 11, 'P', 6, 1, 0, 1, 1, 1, 0, 'S'),
        (307, 'P307', 'โปรแถมมีส่วนกลุ่มสินค้า', '2026-12-01', '2026-12-31', 13, 'P', 7, 1, 0, 1, 1, 1, 1, 'S'),
        (308, 'P308', 'ซื้อ 2 แถม 1', '2026-12-01', '2026-12-31', 23, 'P', 8, 1, 0, 1, 1, 1, 1, 'S'),
        (309, 'P309', 'ลดราคารายเดือน', '2026-12-01', '2026-12-31', 21, 'P', 9, 1, 0, 1, 1, 1, 1, 'S'),
        (310, 'P310', 'ตามช่วง ไม่มีราคา', '2026-12-01', '2026-12-31', 22, 'P', 10, 1, 0, 1, 1, 1, 1, 'S'),
        (311, 'P311', 'ลดทั้งร้าน', '2026-12-01', '2026-12-31', 21, 'P', 11, 1, 0, 1, 1, 1, 1, 'A'),
        (313, 'P313', 'รูปแบบใหม่ + แถม', '2026-12-01', '2026-12-31', 99, 'P', 13, 1, 0, 1, 1, 1, 1, 'S');
      INSERT INTO PROSELECTITEM VALUES
        (301, 'I', 1, 1, 10), (301, 'I', 2, 2, 10), (302, 'I', 1, 3, 10), (303, 'I', 1, 4, 10),
        (305, 'I', 1, 1, 10), (306, 'I', 1, 1, 10), (307, 'G', 1, 0, 0), (307, 'I', 2, 5, 10), (308, 'I', 1, 6, 10),
        (309, 'I', 1, 7, 10), (310, 'I', 1, 8, 10), (313, 'I', 1, 9, 10);
      INSERT INTO PROFREEITEM VALUES
        (301, 1, 1, 'I', 99, 10, '', 1), (303, 1, 1, 'I', 98, 10, '', 1), (304, 1, 1, 'I', 99, 10, '', 1),
        (305, 1, 1, 'I', 99, 10, '', 1), (306, 1, 1, 'I', 99, 10, '', 1), (307, 1, 1, 'I', 99, 10, '', 1),
        (308, 1, 1, 'I', 6, 10, '', 2), (308, 1, 2, 'I', 6, 10, '', 1), (313, 1, 1, 'I', 99, 10, '', 1);
    `);
    const forSqlite = sql => {
      const converted = sql.replaceAll('CAST(@today AS date)', '@today');
      assert.notEqual(converted, sql, 'ไม่พบ CAST(@today AS date) ให้แทน — SQL เปลี่ยนรูป ต้องปรับ shim นี้ตาม');
      return converted;
    };
    const params = { today: '2026-12-10' };
    const rawRows = db.prepare(forSqlite(PROMOTION_SQL)).all(params).map(row => ({ ...row }));
    const skipped = Number(db.prepare(forSqlite(PROMOTION_SKIPPED_SQL)).get(params).skipped);

    const promotionsIn = rows => [...new Set(rows.map(row => row.sys_promotion_id))].sort((a, b) => a - b);
    const flagOf = id => [...new Set(rawRows.filter(row => row.sys_promotion_id === id).map(row => row.is_gift_promo))];
    assert.deepEqual(promotionsIn(rawRows), [301, 302, 303, 307, 308, 309, 310, 313], '304/311 ทั้งร้านไม่มีแถว · 305 หมดอายุ · 306 ปิดใช้งาน');
    assert.deepEqual([301, 302, 303, 307, 308, 309, 310, 313].map(flagOf), [[1], [0], [1], [1], [1], [0], [0], [1]],
      'ธงตรงกับ "มีของแถม" เท่านั้น — ครบมูลค่า(11/13) ซื้อ 1 แถม 1 (21) ซื้อ 2 แถม 1 (23) และรูปแบบที่ไม่รู้จัก (99) ถูกตัดหมด ส่วน 11/21/22 ที่ไม่มีของแถมเก็บไว้');
    // นับโปรละครั้งเดียว: 301 303 308 313 (แถม) · 304 (ทั้งร้าน + แถม) · 307 (กลุ่มสินค้า + แถม) · 311 (ทั้งร้านที่ไม่มีของแถม) = 7 · 302/309/310 ต้องไม่ถูกนับ · 305/306 ไม่ใช้งาน
    assert.equal(skipped, 7);
    // free_qty ยังเป็นผลรวมของแถวของแถมสินค้าตัวเดียวกัน (2 + 1) ในผลดิบ — แต่โปรนี้ถูกตัดทั้งโปร จึงไม่มีทางไปถึงตาราง
    assert.equal(Number(rawRows.find(row => row.sys_promotion_id === 308).free_qty), 3);

    const built = buildPromotionRows(rawRows);
    assert.deepEqual(built.rows.map(row => [row.sys_promotion_id, row.sku, row.promo_price, row.free_qty]), [
      [302, '700003', 90, null], [309, '700007', 180, null], [310, '700008', null, null],
    ]);
    assert.deepEqual(built.gifts, [
      { id: 301, name: 'โปรแถม A', rows: 2 }, { id: 303, name: 'ซื้อ 1 แถม 1', rows: 1 }, { id: 307, name: 'โปรแถมมีส่วนกลุ่มสินค้า', rows: 1 },
      { id: 308, name: 'ซื้อ 2 แถม 1', rows: 1 }, { id: 313, name: 'รูปแบบใหม่ + แถม', rows: 1 },
    ]);
    for (const giftSku of ['700001', '700002', '700004', '700005', '700006', '700009']) {
      assert.ok(!JSON.stringify(built).includes(giftSku), `${giftSku}: สินค้าในโปรที่มีของแถมต้องไม่หลุดขึ้นตารางที่ส่งไป Supabase`);
    }
    assert.equal(built.stats.total, 9);
    assert.match(describeDryRun({ ...built, skipped }, promotionHash(built.rows, skipped)), /3 rows from 3 promotions; 7 promotions skipped/);
  } finally {
    db.close();
  }
});

// ตรวจกับ SQL จริง: SQL ยังติดธง is_gift_promo + นับโปรที่ข้ามเหมือนเดิมทุกโปรแถม (ไม่มี OPT* ใน SQL) — JS เป็นฝ่ายตัดสินว่าโปรไหนไม่ถูกตัด/เป็นการ์ดข้อมูล
// 402 โปรแถม 11/1/1 (65 — `200776 MYBACIN` "ลดเฉพาะ X บาทแรก") · 401 โปรแถม 11/2/1 (490 — `BMSs 490 free`) · 405/406 11/2/1 เงื่อนไขอ่านไม่ได้ · 408 11/2/1 ไม่มีของแถม → การ์ดข้อมูลอย่างเดียวทั้งหมด (ไม่พึ่งจำนวนเงิน/ของแถม)
// 404 โปรปกติ 21/3/4 (`1-31 DEC 2026`) → พิมพ์ป้ายได้ · 403 โปรแถม 21/2/1 · 407 โปรแถม 11/3/1 (ชุดที่ยังไม่ยืนยัน) → ตัด
test('รัน SQL จริงบน SQLite: โปร 11/1/1 (MYBACIN) และ 11/2/1 (BMSs 490) ขึ้นเป็นการ์ดข้อมูล (ไม่มีราคา/ข้อความโปร แม้ SQL คำนวณราคาได้ · มีของแถมหรือไม่ก็ตาม) · โปรปกติพิมพ์ได้ · โปรแถมชุดอื่นยังตัด · ตัวนับโปรที่ข้ามคิดถูก', { skip: !DatabaseSync }, () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.function('CONVERT', { varargs: true }, (_type, value) => (value == null ? null : String(value).slice(0, 10)));
    db.exec(`
      CREATE TABLE PROMOTION (SYSPROMOTIONID INTEGER, PROMOTIONID TEXT, PROMOTIONNAME TEXT, BEGDATE TEXT, ENDDATE TEXT,
        PROWIZARDID INTEGER, PRORESULTTYPE TEXT, PRIORITYNO INTEGER, COUNTINGQUANTITY REAL, LIMITSAMEITEM REAL,
        FEVERYDAY INTEGER, FALLBRANCH INTEGER, FALLMEMBERTYPE INTEGER, FACTIVE INTEGER, FALLITEM TEXT,
        OPTCONDITIONVALUE INTEGER, OPTPRODISCITEM INTEGER);
      CREATE TABLE PROSELECTITEM (SYSPROMOTIONID INTEGER, SELECTITEMTYPE TEXT, SELECTITEMNO INTEGER, SYSITEMID INTEGER, SYSUNITID INTEGER);
      CREATE TABLE PROSELECTITEMLIST (SYSPROMOTIONID INTEGER, SELECTITEMNO INTEGER, SYSITEMID INTEGER, SYSUNITID INTEGER);
      CREATE TABLE PROFREEITEM (SYSPROMOTIONID INTEGER, SYSRESULTSETNO INTEGER, FREEITEMNO INTEGER, FREEITEMTYPE TEXT, SYSITEMID INTEGER, SYSUNITID INTEGER, ITEMLISTNAME TEXT, QUANTITY REAL);
      CREATE TABLE ITEMS (SYSITEMID INTEGER, ITEMID TEXT, ITEMNAME TEXT, FUSED INTEGER, FSHOWONREPORT INTEGER, FONEPRICEALLBRANCH INTEGER);
      CREATE TABLE ITEMUNIT (SYSITEMID INTEGER, SYSUNITID INTEGER);
      CREATE TABLE UNITNAME (SYSUNITID INTEGER, UNITNAME TEXT);
      CREATE TABLE ITEMPRICELEVEL (SYSITEMID INTEGER, SYSUNITID INTEGER, LEVELNO INTEGER, PRICE REAL, FMLPRICE TEXT);
      CREATE TABLE PROCONDITIONVALUE (SYSPROMOTIONID INTEGER, SYSCONDITIONNO INTEGER, VALUEA REAL, OPERATOR TEXT, VALUEB REAL, PROFIXPRICE REAL);

      INSERT INTO UNITNAME VALUES (10, 'ขวด'), (12, 'กล่อง');
      INSERT INTO ITEMS VALUES
        (1, '700001', 'สินค้า 1', 1, 1, 1), (2, '700002', 'สินค้า 2', 1, 1, 1), (3, '700003', 'สินค้า 3', 1, 1, 1),
        (4, '700004', 'สินค้า 4', 1, 1, 1), (5, '700005', 'สินค้า 5', 1, 1, 1), (6, '700006', 'สินค้า 6', 1, 1, 1),
        (7, '700007', 'สินค้า 7', 1, 1, 1), (8, '700008', 'สินค้า 8', 1, 1, 1), (9, '700009', 'สินค้า 9', 1, 1, 1),
        (98, 'FREE98', 'ของแถม 98', 1, 1, 1), (99, 'FREE99', 'ของแถม 99', 1, 1, 1);
      INSERT INTO ITEMUNIT VALUES (1, 10), (2, 10), (3, 10), (4, 10), (5, 10), (6, 10), (7, 10), (8, 10), (9, 10);
      -- ราคาโปรระดับ 9: สินค้า 1 (โปร 401 — การ์ดข้อมูล ต้องไม่ถูกส่งขึ้นไป) · สินค้า 3 (โปร 402 MYBACIN 11/1/1 — การ์ดข้อมูล มีราคา 50 ใน SQL แต่ต้องไม่ถูกส่งขึ้นไป) · สินค้า 5 (404 ไม่ใช่โปรแถม สูตร -10%)
      -- สินค้า 9 (โปร 408 "ทุกๆ 999" ไม่มีของแถม = การ์ดข้อมูลเหมือนกัน — มีราคา -10% จากฐาน 300 ใน SQL แต่ต้องไม่ถูกส่งขึ้นไป)
      -- ระดับ 4 (ราคาทุน) ใส่ค่าเฝ้าระวัง 432.92 ไว้จับการรั่ว
      INSERT INTO ITEMPRICELEVEL VALUES
        (1, 10, 0, 590, ''), (1, 10, 9, 0, '490'), (1, 10, 4, 432.92, ''),
        (2, 10, 0, 100, ''), (5, 10, 0, 200, ''), (5, 10, 9, 0, '-10%'), (3, 10, 0, 65, ''), (3, 10, 9, 0, '50'),
        (9, 10, 0, 300, ''), (9, 10, 9, 0, '-10%');

      -- วันนี้ = 2026-12-10
      INSERT INTO PROMOTION (${PROMOTION_FIXTURE_COLUMNS}) VALUES
        (401, 'P401', 'BMSs 490 free S00159', '2026-12-01', '2026-12-31', 11, 'P', 1, 1, 0, 1, 1, 1, 1, 'S'),
        (402, 'P402', '200776 MYBACIN', '2026-12-01', '2026-12-31', 11, 'P', 2, 1, 0, 1, 1, 1, 1, 'S'),
        (403, 'P403', 'BMS 1free1', '2026-12-01', '2026-12-31', 21, 'P', 3, 1, 0, 1, 1, 1, 1, 'S'),
        (404, 'P404', '1-31 DEC 2026', '2026-12-01', '2026-12-31', 21, 'P', 4, 1, 0, 1, 1, 1, 1, 'S'),
        (405, 'P405', 'ครบมูลค่า เงื่อนไข >', '2026-12-01', '2026-12-31', 11, 'P', 5, 1, 0, 1, 1, 1, 1, 'S'),
        (406, 'P406', 'ครบมูลค่า สองช่วง', '2026-12-01', '2026-12-31', 11, 'P', 6, 1, 0, 1, 1, 1, 1, 'S'),
        (407, 'P407', 'ครบมูลค่า ชุดที่ยังไม่ยืนยัน', '2026-12-01', '2026-12-31', 11, 'P', 7, 1, 0, 1, 1, 1, 1, 'S'),
        (408, 'P408', 'ทุกๆ 999 ไม่มีของแถม', '2026-12-01', '2026-12-31', 11, 'P', 8, 1, 0, 1, 1, 1, 1, 'S');
      UPDATE PROMOTION SET OPTCONDITIONVALUE = 2, OPTPRODISCITEM = 1 WHERE SYSPROMOTIONID IN (401, 403, 405, 406, 408);
      UPDATE PROMOTION SET OPTCONDITIONVALUE = 1, OPTPRODISCITEM = 1 WHERE SYSPROMOTIONID = 402;
      UPDATE PROMOTION SET OPTCONDITIONVALUE = 3, OPTPRODISCITEM = 4 WHERE SYSPROMOTIONID = 404;
      UPDATE PROMOTION SET OPTCONDITIONVALUE = 3, OPTPRODISCITEM = 1 WHERE SYSPROMOTIONID = 407;
      INSERT INTO PROSELECTITEM VALUES
        (401, 'I', 1, 1, 10), (401, 'I', 2, 2, 10), (402, 'I', 1, 3, 10), (403, 'I', 1, 4, 10), (404, 'I', 1, 5, 10),
        (405, 'I', 1, 6, 10), (406, 'I', 1, 7, 10), (407, 'I', 1, 8, 10), (408, 'I', 1, 9, 10);
      -- ของแถมของ 402 = สินค้า 98 และสินค้า 3 (สินค้า 3 อยู่ในลิสต์ด้วย → free_qty ของแถวนั้นไม่เป็น NULL) · 408 ไม่มีของแถม
      INSERT INTO PROFREEITEM VALUES
        (401, 1, 1, 'I', 99, 12, '', 1), (402, 1, 1, 'I', 98, 10, '', 1), (402, 1, 2, 'I', 3, 10, '', 5),
        (403, 1, 1, 'I', 98, 10, '', 1), (405, 1, 1, 'I', 99, 12, '', 1), (406, 1, 1, 'I', 99, 12, '', 1), (407, 1, 1, 'I', 99, 12, '', 1);
      INSERT INTO PROCONDITIONVALUE VALUES
        (401, 1, 490, '>=  ', 0, 777.77), (402, 1, 65, '>=', 0, 777.77), (403, 1, 1, '>=', 0, 777.77), (404, 1, 1, '>=', 0, 777.77),
        (405, 1, 300, '>', 0, 777.77), (406, 1, 100, '>=', 0, 777.77), (406, 2, 200, '>=', 0, 777.77), (407, 1, 100, '>=', 0, 777.77),
        (408, 1, 999, '>=', 0, 777.77);
    `);
    const forSqlite = sql => {
      const converted = sql.replaceAll('CAST(@today AS date)', '@today');
      assert.notEqual(converted, sql, 'ไม่พบ CAST(@today AS date) ให้แทน — SQL เปลี่ยนรูป ต้องปรับ shim นี้ตาม');
      return converted;
    };
    const params = { today: '2026-12-10' };
    const rawRows = db.prepare(forSqlite(PROMOTION_SQL)).all(params).map(row => ({ ...row }));
    const skippedInSql = Number(db.prepare(forSqlite(PROMOTION_SKIPPED_SQL)).get(params).skipped);
    const conditionRows = db.prepare(forSqlite(PROMOTION_CONDITION_SQL)).all(params).map(row => ({ ...row }));
    const freeItemRows = db.prepare(forSqlite(PROMOTION_FREE_ITEMS_SQL)).all(params).map(row => ({ ...row }));

    const flagOf = id => [...new Set(rawRows.filter(row => row.sys_promotion_id === id).map(row => row.is_gift_promo))];
    assert.deepEqual([401, 402, 403, 404, 405, 406, 407, 408].map(flagOf), [[1], [1], [1], [0], [1], [1], [1], [0]], 'SQL ติดธงโปรแถมเดิมทุกโปร — ไม่รู้จักชุดค่าตัวเลือก');
    assert.equal(skippedInSql, 6, 'SQL นับโปรแถมทุกโปร (401 402 403 405 406 407) — 408 ไม่มีของแถมจึงไม่ถูกนับ');

    // เงื่อนไขตั้งต้น: SQL คำนวณราคาให้การ์ดข้อมูลได้จริง (กันเทสผ่านเพราะ fixture ไม่มีราคาให้ส่ง) — Agent ต้องเป็นฝ่ายทิ้งเอง
    assert.equal(rawRows.find(row => row.sys_promotion_id === 401 && row.sku === '700001').price_formula, '490', 'fixture: สินค้า 1 ของโปร 401 มีสูตรราคาระดับ 9');
    assert.equal(rawRows.find(row => row.sys_promotion_id === 402 && row.sku === '700003').price_formula, '50', 'fixture: สินค้า 3 ของโปร 402 (MYBACIN 11/1/1) มีสูตรราคาระดับ 9');
    assert.equal(rawRows.find(row => row.sys_promotion_id === 408 && row.sku === '700009').price_formula, '-10%', 'fixture: สินค้า 9 ของโปร 408 มีสูตรราคาระดับ 9');

    const built = buildPromotionRows(rawRows, conditionRows, freeItemRows);
    assert.deepEqual(built.rows.map(row => [row.sys_promotion_id, row.sku, row.promo_price, row.condition_amount, row.opt_condition_value, row.opt_discount_item, row.free_qty]), [
      [401, '700001', null, 490, 2, 1, null],
      [401, '700002', null, 490, 2, 1, null],
      [402, '700003', null, 65, 1, 1, 5],
      [404, '700005', 180, 1, 3, 4, null],
      [405, '700006', null, null, 2, 1, null],
      [406, '700007', null, null, 2, 1, null],
      [408, '700009', null, 999, 2, 1, null],
    ]);
    assert.deepEqual(built.rows.find(r => r.sys_promotion_id === 401).free_items, [{ sku: 'FREE99', name: 'ของแถม 99', unit: 'กล่อง', qty: 1 }]);
    assert.deepEqual(built.rows.find(r => r.sys_promotion_id === 402).free_items, [
      { sku: 'FREE98', name: 'ของแถม 98', unit: 'ขวด', qty: 1 },
      { sku: '700003', name: 'สินค้า 3', unit: 'ขวด', qty: 5 },
    ]);
    assert.equal(built.rows.find(r => r.sys_promotion_id === 404).free_items, null);
    assert.equal(built.rows.find(r => r.sys_promotion_id === 408).free_items, null);
    assert.deepEqual(built.infoOnly.map(promo => [promo.id, promo.combo, promo.rows, promo.gift, promo.amount, promo.freeItems.length]), [
      [401, '11/2/1', 2, true, 490, 1], [402, '11/1/1', 1, true, 65, 2], [405, '11/2/1', 1, true, null, 1], [406, '11/2/1', 1, true, null, 1], [408, '11/2/1', 1, false, 999, 0],
    ], '11/1/1 และ 11/2/1 ขึ้นเป็นการ์ดข้อมูลทุกใบ — แม้เงื่อนไข ">" / สองช่วง (อ่านจำนวนเงินไม่ได้ = ไม่มีบรรทัดเงื่อนไข) หรือไม่มีของแถม');
    assert.ok(built.rows.filter(row => [401, 402, 405, 406, 408].includes(row.sys_promotion_id)).every(row => row.promo_price === null && row.promo_text === null),
      'การ์ดข้อมูลไม่มีราคา/ข้อความโปร — จุดแดง/NEW ใน SQL (นับเฉพาะแถวที่มีราคาหรือข้อความ) จึงไม่นับ และไม่ส่งราคาของแถวที่ตั้งใจไม่ให้พิมพ์ขึ้น Supabase');
    assert.deepEqual(built.gifts.map(gift => [gift.id, gift.rows]), [[403, 1], [407, 1]], '21/2/1 · 11/3/1 = โปรแถมที่ยังตัด');
    assert.deepEqual(built.shownGifts, []);
    assert.equal(skippedAfterShownGifts(skippedInSql, built.shownGifts, built.infoOnly), 2, 'โปรที่ข้ามจริง = 403 · 407 (SQL นับ 6 → หัก 401 402 405 406 ที่เป็นการ์ดข้อมูล · 408 ไม่มีของแถม SQL ไม่ได้นับจึงไม่หัก)');
    for (const hidden of ['700004', '700008']) {
      assert.ok(!JSON.stringify(built.rows).includes(hidden), `${hidden}: สินค้าของโปรแถมที่ยังตัดต้องไม่หลุดขึ้นไป`);
    }
    const everything = JSON.stringify([rawRows, conditionRows, freeItemRows, built.rows, built.samples]);
    for (const secret of ['432.92', '777.77']) assert.ok(!everything.includes(secret), `${secret} (ราคาทุนระดับ 4 / คอลัมน์ผลลัพธ์ของเงื่อนไข) ต้องไม่หลุดออกมา`);
    const skipped = skippedAfterShownGifts(skippedInSql, built.shownGifts, built.infoOnly);
    const out = describeDryRun({ ...built, skipped }, promotionHash(built.rows, skipped));
    assert.match(out, /7 rows from 6 promotions; 2 promotions skipped/);
    assert.match(out, /ราคาโปร \(ระดับ 9\): คำนวณได้ 1\/1 /, 'ตัวหารไม่รวม 6 แถวของการ์ดข้อมูล (รวม 402 MYBACIN)');
    assert.doesNotMatch(out, /โปรแถมที่ขึ้นหน้าเว็บ/);
    assert.match(out, /5 โปร \(6 แถว\) — 401 BMSs 490 free S00159 \[11\/2\/1\] x = 490 บาท · 2 แถว · แถม FREE99 ของแถม 99 ×1 กล่อง · 402 200776 MYBACIN \[11\/1\/1\] x = 65 บาท · 1 แถว · แถม FREE98 ของแถม 98 ×1 ขวด, 700003 สินค้า 3 ×5 ขวด · 405 ครบมูลค่า เงื่อนไข > \[11\/2\/1\] x = ไม่พบจำนวนเงิน/);
    assert.match(out, /408 ทุกๆ 999 ไม่มีของแถม \[11\/2\/1\] x = 999 บาท · 1 แถว/);
    assert.match(out, /โปรแถม \(มีของแถมใน PROFREEITEM\) ไม่ทำป้าย: 2 โปร \(2 แถว ไม่ส่งขึ้นตาราง\)/);
  } finally {
    db.close();
  }
});

test('ตารางที่ SQL ของ Agent อ่าน ต้องอยู่ครบใน docs/mssql-readonly-grants.md (ตารางสิทธิ์ + query ตรวจ + GRANT) — กันซ้ำรอยเหตุ 2026-11-18', async () => {
  const { readFile } = await import('node:fs/promises');
  const doc = await readFile(new URL('./docs/mssql-readonly-grants.md', import.meta.url), 'utf8');
  const tables = new Set();
  for (const statement of [PROMOTION_SQL, PROMOTION_SKIPPED_SQL, PROMOTION_CONDITION_SQL, PROMOTION_FREE_ITEMS_SQL]) {
    for (const match of statement.matchAll(/\b(?:FROM|JOIN)\s+([A-Z_]+)\b/g)) tables.add(match[1]);
  }
  assert.deepEqual([...tables].sort(), ['ITEMPRICELEVEL', 'ITEMS', 'ITEMUNIT', 'PROCONDITIONVALUE', 'PROFREEITEM', 'PROMOTION', 'PROSELECTITEM', 'PROSELECTITEMLIST', 'UNITNAME']);
  const levelRow = doc.split('\n').find(line => line.startsWith('| `ITEMPRICELEVEL` |'));
  assert.match(levelRow, /Promotion อ่านเฉพาะระดับ 0 และ 9/, 'ต้องบันทึกในเอกสารว่า Promotion อ่านระดับไหน (ระดับ 4 = ทุน)');
  for (const table of tables) {
    const matrixRow = doc.split('\n').find(line => line.startsWith(`| \`${table}\` |`));
    assert.ok(matrixRow, `${table}: ไม่มีแถวในตารางสิทธิ์`);
    const cells = matrixRow.split('|').map(cell => cell.trim());
    assert.equal(cells[5], '✓', `${table}: คอลัมน์ Promotion ต้องติ๊ก`);
    assert.match(doc, new RegExp(`\\('${table}','[^']*Promotion`), `${table}: ไม่อยู่ใน query ตรวจสิทธิ์ (ติดป้าย Promotion)`);
    assert.match(doc, new RegExp(`GRANT SELECT ON dbo\\.${table}\\s+TO web_readonly;`), `${table}: ไม่มีบรรทัด GRANT`);
  }
  assert.match(doc, /ไม่ซ้ำกัน \*\*20 ตาราง\*\*/);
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
