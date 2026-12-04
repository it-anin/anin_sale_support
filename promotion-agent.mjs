/**
 * Promotion feed: SELECT ProMaxx MSSQL เวลา 08:05 น. (Asia/Bangkok) วันละครั้ง หรือเมื่อ Admin กด "อัปเดตข้อมูลโปรโมชั่น"
 * เปิดหน้า/สลับหน้า/focus/เริ่ม Agent นอกเวลา **ไม่** ทำให้ SELECT MSSQL (ProMaxx เป็น SQL Server Express ที่ POS ใช้ร่วมกัน)
 * ใช้ login อ่านอย่างเดียวตัวเดียวกับ Pending/Stock/Price — แต่ละ Agent ล้มได้โดยไม่ลากกัน (สถานะคนละตารางคนละ Task)
 *
 * ที่มาของ SQL: R17.103.REP (รายงานสินค้าที่นำมาจัดโปรโมชั่น — ทั้งหมด) เฉพาะก้อน SELECTITEMTYPE = 'I' (สินค้าเดี่ยว)
 * และ 'L' (รายการ) · ก้อน 'A' (ทั้งร้าน) / 'G' (กลุ่มสินค้า) ไม่มี SKU เจาะจง → ไม่ดึง แต่นับจำนวนโปรที่ข้าม
 * ราคาปกติไม่ดึงจาก MSSQL (ใช้ products.price ตัวเดียวกับป้าย Price ผ่าน view ฝั่ง Supabase — ผู้ใช้เลือกแล้ว 2026-12-01)
 *
 * 💰 ราคาโปร = ITEMPRICELEVEL ระดับ 9 (ผู้ใช้ยืนยัน 2026-12-01 พร้อม R05.105.REP) ค่าอยู่ที่ FMLPRICE ซึ่งเป็น "สูตรราคา" ไม่ใช่
 *    ตัวเลขล้วน: ตัวเลข / +N / -N / ±N% จากราคาระดับ 0 — computeLevelPrice คำนวณเหมือนช่อง "ราคาขาย" (compute_4) ของ R05.105
 *    🚨 อ่านเฉพาะระดับ 0 กับ 9 · ระดับ 4 = ราคาทุน ห้ามอ่านและห้ามส่งขึ้น Supabase (ตารางที่ anon อ่านได้) — มีเทสตรวจเลข LEVELNO ใน SQL
 *    ราคาแยกสาขา (ITEMPRICELEVELONBRANCH) ยังไม่อ่านตามรายงาน R05.105 — --dry-run นับสินค้า FONEPRICEALLBRANCH = 0 ให้ตรวจ
 *    promo_text ยังเป็น NULL (ไม่มีแหล่งข้อความโปร) · buy_qty / free_qty / limit_qty เก็บไว้เป็นข้อมูลประกอบ
 *    opt_condition_value / opt_discount_item (PROMOTION.OPTCONDITIONVALUE / OPTPRODISCITEM) ส่งขึ้นเป็นเลขดิบให้เว็บแปลงเป็นบรรทัด "เงื่อนไข"
 *    บนการ์ดโปร (เช่น "ได้ส่วนลดทุกชิ้น") — เป็นข้อมูลแสดงผลอย่างเดียว ไม่ใช้ตัดสินว่าโปรไหนเข้า/ออก
 *    ⚠️ ข้อยกเว้นที่ใช้ชุดค่าตัดสินว่าโปรไหนเข้า/ออก (ผู้ใช้สั่งเอง · ทำใน JS หลังดึงข้อมูล ไม่ใช่ใน SQL — SQL ห้ามมีเงื่อนไขจาก OPT* เทส NEVER_A_FILTER กันไว้):
 *      ชุด 11/1/1 ("ลดเฉพาะ X บาทแรก") และ 11/2/1 ("ทุกๆ X บาท") แสดงเป็นการ์ดข้อมูลอย่างเดียว ไม่มีราคา/ข้อความโปร (INFO_ONLY_PROMOTION_COMBOS · 2026-12-03) · SHOWN_GIFT_COMBOS ปัจจุบันว่าง
 *    condition_amount (PROCONDITIONVALUE.VALUEA — x ของ "ทุกๆ x บาท" / "ลดเฉพาะ X บาทแรก" = ช่อง "มูลค่า" ในหน้าจอ ProMaxx · ผู้ใช้หาตารางเจอ 2026-12-02: โปร 306 = 490, 305 = 65, 294 = 890, 285 = 1490)
 *    อ่านด้วยคำสั่งแยก PROMOTION_CONDITION_SQL และ **ทนต่อ "ยังไม่มีสิทธิ์ SELECT"** (ข้ามจำนวนเงิน ไม่ล้มทั้งรอบซิงค์) — ตารางนี้ต้อง GRANT ให้ web_readonly
 *
 * 🎁 โปรแถม = โปรที่มีของแถม (มีแถวใน PROFREEITEM) ไม่ว่ารูปแบบโปรใด → ไม่ทำป้าย (ผู้ใช้สั่ง 2026-12-02: "ซื้อครบมูลค่า แถมสินค้า" และ "ซื้อ 1 แถม 1")
 *    ผล SSMS ของร้านยืนยันว่า PRORESULTTYPE เป็น 'P' ทุกโปร และ COUNTINGQUANTITY เป็น 1 ทุกโปร (แยกอะไรไม่ได้) — ดู GIFT_PROMOTION_PREDICATE
 *    Agent ตัดโปรเหล่านี้ก่อนส่งขึ้น Supabase และนับรวมใน "โปรที่ข้าม" (skipped_promotions)
 *    🏷️ ข้อยกเว้นให้พิมพ์ป้าย (SHOWN_GIFT_COMBOS): ปัจจุบันว่าง (เดิมเคยมี 11/2/1 และ 11/1/1 — ผู้ใช้สั่งเปลี่ยนเป็นการ์ดข้อมูลอย่างเดียวทั้งคู่เมื่อ 2026-12-03)
 *    โปรแถมชุดค่าอื่น (เช่น 21/2/1 `BMS 1free1`) ยังตัดทั้งโปร จนกว่าผู้ใช้จะสั่งเพิ่มและยืนยันข้อความ
 * ℹ️ ชุด 11/1/1 "ลดเฉพาะ X บาทแรก" (เช่น `200776 MYBACIN`) และ 11/2/1 "ทุกๆ X บาท" (เช่น `BMSs 490 free S00159`) **ขึ้นหน้าเว็บเป็นการ์ดข้อมูลอย่างเดียว กดเข้าไปพิมพ์ป้ายไม่ได้**
 *    ไม่ว่ามีของแถมหรือไม่ (ผู้ใช้สั่ง 2026-12-03 ทั้งสองชุด: ให้การ์ดยังโชว์เป็นข้อมูลแต่กดเข้าไปพิมพ์ป้ายไม่ได้ และไม่ขึ้นจุดแดง/NEW)
 *    Agent ส่งแถวขึ้น Supabase ตามปกติ (ชื่อโปร/ช่วงวัน/สินค้าในโปร/จำนวนเงิน) แต่ promo_price และ promo_text เป็น NULL เสมอ
 *    เพื่อให้จุดแดง/ป้าย NEW (นับจากแถวที่มีราคาหรือข้อความโปร) ไม่ติดเพราะการ์ดที่ไม่มีป้ายให้พิมพ์ · ดู INFO_ONLY_PROMOTION_COMBOS
 */
import { createHash } from 'node:crypto';
import { readFileSync, appendFileSync, statSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertReadOnlySql, buildMssqlConfig, readEnvValue } from './mssql-readonly.mjs';

// ระดับราคาของ ITEMPRICELEVEL ที่อ่าน: 9 = ราคาโปร (ผู้ใช้ยืนยัน 2026-12-01) · 0 = ราคาตั้งต้นของสูตร %/+/- ของระดับ 9
// 🚨 ห้ามเพิ่มระดับอื่น — ระดับ 4 = ราคาทุน · ตัวเลขถูกเขียนลงข้อความ SQL ตรง ๆ (ไม่ใช้พารามิเตอร์) เทสจึงตรวจชุดระดับที่อ่านได้
export const PROMO_PRICE_LEVEL = 9;
export const BASE_PRICE_LEVEL = 0;

// 🎁 โปรแถม ไม่ทำป้าย (ผู้ใช้สั่ง 2026-12-02: เริ่มจาก "ซื้อครบมูลค่า แถมสินค้า" แล้วขยายเป็น "ซื้อ 1 แถม 1" ด้วย): ผลประโยชน์ของโปรแบบนี้คือของแถม ไม่ใช่ราคาต่อสินค้า
// ผล SSMS ของร้าน (โปรทั้งหมด 15 โปรย้อนหลัง): PRORESULTTYPE เป็น 'P' ทุกโปร และ COUNTINGQUANTITY เป็น 1 ทุกโปร → แยกอะไรไม่ได้
// ตัวแยกที่ใช้ = "มีแถวของแถมใน PROFREEITEM" ไม่ว่ารูปแบบโปร (PROWIZARDID) ใด — ไม่ผูกกับเลขรูปแบบ เพราะโปรแถมมีทั้งรูปแบบ 11 (ครบมูลค่า) และ 21–23 (ซื้อ N แถม M)
// และกันพลาดรูปแบบใหม่ที่ ProMaxx อาจมี · free_qty เป็น NULL เสมอ ยกเว้นแถวของโปรแถมที่ขึ้นหน้าเว็บ (ข้อยกเว้น isShownGiftPromotion) ซึ่งสินค้าเดียวกันเป็นของแถมของโปรนั้นด้วย
// ข้อยกเว้นตามชุดค่า (SHOWN_GIFT_COMBOS · INFO_ONLY_PROMOTION_COMBOS) ตัดสินใน JS (buildPromotionRows) ไม่ใช่ที่ SQL นี้ ธงยังติดตามเดิมเพื่อให้ตัวนับโปรที่ข้ามตรงกัน
// ข้อความ SQL นี้ใช้ทั้งก้อนแถวสินค้า (ติดธง is_gift_promo ให้ JS ตัดทิ้ง) และก้อนนับโปรที่ข้าม จึงต้องเป็นเงื่อนไขเดียวกันเสมอ
// ห้ามมี ';' และคำเขียน (UPDATE/INTO ฯลฯ) แม้ในสตริง — assertReadOnlySql ปฏิเสธ
const GIFT_PROMOTION_PREDICATE = 'EXISTS (SELECT 1 FROM PROFREEITEM GF WHERE GF.SYSPROMOTIONID = P.SYSPROMOTIONID)';

// สองก้อนต่างกันแค่ที่มาของ (สินค้า, หน่วย): 'I' อยู่ใน PROSELECTITEM เอง · 'L' อยู่ใน PROSELECTITEMLIST
// หน่วยต้องเป็นคู่ที่มีอยู่จริงใน ITEMUNIT (เหมือน R17 และ PRICE_SQL) · FUSED/FShowOnReport/DEPOSIT กรองใน JS (buildPromotionRows)
// เพื่อให้ --dry-run บอกได้ว่าตัดไปกี่แถว · ห้ามมี ';' และคำเขียนอย่าง UPDATE/INTO แม้ในสตริง — assertReadOnlySql ปฏิเสธ
// ราคาระดับ 9/0 ใช้ scalar subquery (แบบเดียวกับ free_qty, R17 และ Stock) — ไม่คูณจำนวนแถวแม้ ITEMPRICELEVEL มีแถวซ้ำ
// FMLPRICE เป็น char(400) (มีช่องว่างท้าย) ส่งดิบให้ JS ตัดช่องว่างและคำนวณสูตร · PRICE ส่งเป็นข้อความเก็บทศนิยมเดิม
// OPTCONDITIONVALUE / OPTPRODISCITEM = ตัวเลือกของโปรในตาราง PROMOTION — อ่านเป็น "ข้อมูลแสดงผล" อย่างเดียว (ผู้ใช้ขอให้การ์ดโปรบอกเงื่อนไข 2026-12-02):
// ส่งขึ้นเป็นเลขดิบ (opt_condition_value / opt_discount_item) แล้วให้เว็บแปลงชุดค่า (รูปแบบโปร + สองค่านี้) เป็นข้อความ (promotionRows.ts describeCondition)
// ข้อความแก้ได้ที่เว็บอย่างเดียว ไม่ต้องกลับมาแก้ Agent ที่ร้าน · 🚫 ห้ามใช้สองค่านี้เป็นเงื่อนไขกรอง/ตัดโปรเด็ดขาด (ยังไม่ทราบความหมายครบ — เทสกัน)
const ITEM_COLUMNS = `P.SYSPROMOTIONID AS sys_promotion_id,
       P.PROMOTIONID AS promo_code,
       P.PROMOTIONNAME AS promo_name,
       CONVERT(char(10), P.BEGDATE, 23) AS beg_date,
       CONVERT(char(10), P.ENDDATE, 23) AS end_date,
       P.PROWIZARDID AS wizard_id,
       P.PRORESULTTYPE AS result_type,
       P.PRIORITYNO AS priority_no,
       CAST(P.OPTCONDITIONVALUE AS varchar(40)) AS opt_condition_value,
       CAST(P.OPTPRODISCITEM AS varchar(40)) AS opt_discount_item,
       CAST(P.COUNTINGQUANTITY AS varchar(40)) AS buy_qty,
       CAST(P.LIMITSAMEITEM AS varchar(40)) AS limit_qty,
       P.FEVERYDAY AS every_day,
       P.FALLBRANCH AS all_branch,
       P.FALLMEMBERTYPE AS all_member,
       CASE WHEN ${GIFT_PROMOTION_PREDICATE} THEN 1 ELSE 0 END AS is_gift_promo,
       S.SELECTITEMNO AS select_item_no,
       I.SYSITEMID AS sys_item_id,
       I.ITEMID AS sku,
       I.ITEMNAME AS item_name,
       I.FUSED AS item_used,
       I.FSHOWONREPORT AS item_on_report,
       I.FONEPRICEALLBRANCH AS one_price_all_branch,
       IU.SYSUNITID AS sys_unit_id,
       UN.UNITNAME AS unit,
       (SELECT CAST(SUM(F.QUANTITY) AS varchar(40)) FROM PROFREEITEM F
         WHERE F.SYSPROMOTIONID = P.SYSPROMOTIONID AND F.SYSITEMID = I.SYSITEMID) AS free_qty,
       (SELECT MAX(PL.FMLPRICE) FROM ITEMPRICELEVEL PL
         WHERE PL.SYSITEMID = I.SYSITEMID AND PL.SYSUNITID = IU.SYSUNITID AND PL.LEVELNO = ${PROMO_PRICE_LEVEL}) AS price_formula,
       (SELECT CAST(MAX(PL.PRICE) AS varchar(40)) FROM ITEMPRICELEVEL PL
         WHERE PL.SYSITEMID = I.SYSITEMID AND PL.SYSUNITID = IU.SYSUNITID AND PL.LEVELNO = ${BASE_PRICE_LEVEL}) AS level0_price,
       CAST(NULL AS varchar(200)) AS promo_text`;

export const PROMOTION_SQL = `
SELECT ${ITEM_COLUMNS}
FROM PROMOTION P
JOIN PROSELECTITEM S ON S.SYSPROMOTIONID = P.SYSPROMOTIONID AND S.SELECTITEMTYPE = 'I'
JOIN ITEMS I ON I.SYSITEMID = S.SYSITEMID
LEFT JOIN ITEMUNIT IU ON IU.SYSITEMID = I.SYSITEMID AND IU.SYSUNITID = S.SYSUNITID
LEFT JOIN UNITNAME UN ON UN.SYSUNITID = IU.SYSUNITID
WHERE P.FACTIVE = 1 AND P.ENDDATE >= CAST(@today AS date)
UNION ALL
SELECT ${ITEM_COLUMNS}
FROM PROMOTION P
JOIN PROSELECTITEM S ON S.SYSPROMOTIONID = P.SYSPROMOTIONID AND S.SELECTITEMTYPE = 'L'
JOIN PROSELECTITEMLIST L ON L.SYSPROMOTIONID = S.SYSPROMOTIONID AND L.SELECTITEMNO = S.SELECTITEMNO
JOIN ITEMS I ON I.SYSITEMID = L.SYSITEMID
LEFT JOIN ITEMUNIT IU ON IU.SYSITEMID = I.SYSITEMID AND IU.SYSUNITID = L.SYSUNITID
LEFT JOIN UNITNAME UN ON UN.SYSUNITID = IU.SYSUNITID
WHERE P.FACTIVE = 1 AND P.ENDDATE >= CAST(@today AS date)
`;

// โปรที่ใช้งานอยู่แต่ไม่ทำป้าย — นับเก็บไว้ที่ promotion_sync.skipped_promotions (หน้าเว็บเลิกแสดงแล้ว) · นับโปรละ 1 ครั้งแม้เข้าหลายเงื่อนไข (OR):
//   ทั้งร้าน 'A' · มีส่วนที่เป็นกลุ่มสินค้า 'G' (ไม่มี SKU เจาะจง) · โปรแถม = มีของแถมใน PROFREEITEM (ดู GIFT_PROMOTION_PREDICATE)
// ⚠️ ตัวเลขจาก SQL นี้นับโปรแถมทุกโปร — โปรแถมที่ขึ้นหน้าเว็บ (ข้อยกเว้น isShownGiftPromotion) และโปรแถมชุดการ์ดข้อมูล 11/1/1 · 11/2/1 (isInfoOnlyPromotion) ถูกหักออกใน JS (skippedAfterShownGifts) ไม่แก้ SQL
//    เพราะ SQL ห้ามมีเงื่อนไขจาก OPT* และต้องเป็นเงื่อนไขเดียวกับธง is_gift_promo ของก้อนแถวสินค้า
export const PROMOTION_SKIPPED_SQL = `
SELECT COUNT(*) AS skipped
FROM PROMOTION P
WHERE P.FACTIVE = 1 AND P.ENDDATE >= CAST(@today AS date)
  AND (P.FALLITEM = 'A'
       OR EXISTS (SELECT 1 FROM PROSELECTITEM S WHERE S.SYSPROMOTIONID = P.SYSPROMOTIONID AND S.SELECTITEMTYPE = 'G')
       OR (${GIFT_PROMOTION_PREDICATE}))
`;

// จำนวนที่เงื่อนไขของโปรกำหนด (PROCONDITIONVALUE.VALUEA): โปรครบมูลค่า (รูปแบบ 11–13) = จำนวนเงิน (บาท) · โปรหลายชิ้น (21–23) = จำนวนชิ้น
// ผล SSMS ของร้าน (2026-12-02): ทุกโปรมีแถวเงื่อนไขเดียว (SYSCONDITIONNO = 1) และ OPERATOR เป็น '>=' · 306 = 490 · 294 = 890 · 285 = 1490 · 296 = 999 · 305 = 65
// อ่านเฉพาะ 3 คอลัมน์นี้เท่านั้น — ตารางเดียวกันมีคอลัมน์ผลลัพธ์ (PROFIXPRICE, PROFMLDISCOUNT…, PROFIXPRICELEVEL) ที่ไม่ใช้ · ห้ามเปลี่ยนเป็น SELECT *
// รวมเป็นแถวเดียวต่อโปร (COUNT บอกว่ามีแถวเงื่อนไขกี่แถว — โปรแบบหลายช่วงมีหลายแถว) · ห้ามมี ';' และคำเขียนแม้ในสตริง — assertReadOnlySql ปฏิเสธ
export const PROMOTION_CONDITION_SQL = `
SELECT CV.SYSPROMOTIONID AS sys_promotion_id,
       COUNT(*) AS condition_rows,
       MAX(CASE WHEN CV.SYSCONDITIONNO = 1 THEN CAST(CV.VALUEA AS varchar(40)) END) AS value_a,
       MAX(CASE WHEN CV.SYSCONDITIONNO = 1 THEN RTRIM(CV.OPERATOR) END) AS cond_operator
FROM PROCONDITIONVALUE CV
JOIN PROMOTION P ON P.SYSPROMOTIONID = CV.SYSPROMOTIONID
WHERE P.FACTIVE = 1 AND P.ENDDATE >= CAST(@today AS date)
GROUP BY CV.SYSPROMOTIONID
`;

// รายการสินค้าแถมของโปรที่ใช้งานอยู่ (PROFREEITEM + ITEMS + UNITNAME) — ใช้เฉพาะตารางที่มี GRANT SELECT ให้ web_readonly อยู่แล้ว
// รอบซิงค์ 1 ครั้ง query เดียวทั้งร้าน: ได้รหัสสินค้า ชื่อสินค้า หน่วย จำนวน และชื่อชุด (กรณี FREEITEMTYPE = 'L'/'G') · ห้ามมี ';' และคำเขียน — assertReadOnlySql ตรวจผ่าน
export const PROMOTION_FREE_ITEMS_SQL = `
SELECT F.SYSPROMOTIONID AS sys_promotion_id,
       F.SYSRESULTSETNO AS result_set_no,
       F.FREEITEMNO AS free_item_no,
       RTRIM(F.FREEITEMTYPE) AS free_item_type,
       F.SYSITEMID AS sys_item_id,
       I.ITEMID AS sku,
       I.ITEMNAME AS item_name,
       F.SYSUNITID AS sys_unit_id,
       UN.UNITNAME AS unit,
       RTRIM(F.ITEMLISTNAME) AS item_list_name,
       CAST(F.QUANTITY AS varchar(40)) AS quantity
FROM PROFREEITEM F
JOIN PROMOTION P ON P.SYSPROMOTIONID = F.SYSPROMOTIONID
LEFT JOIN ITEMS I ON I.SYSITEMID = F.SYSITEMID
LEFT JOIN UNITNAME UN ON UN.SYSUNITID = F.SYSUNITID
WHERE P.FACTIVE = 1 AND P.ENDDATE >= CAST(@today AS date)
`;

const LOG_FILE = new URL('./promotion-agent.log', import.meta.url);
let envFile;
function getEnv(name) {
  if (process.env[name]) return process.env[name].trim();
  if (envFile === undefined) {
    try { envFile = readFileSync(new URL('./.env', import.meta.url), 'utf8'); }
    catch { envFile = ''; }
  }
  return readEnvValue(envFile, name);
}

export function loadPromotionConfig(env = getEnv, { requireSupabase = true } = {}) {
  const names = ['MSSQL_SERVER', 'MSSQL_DATABASE', 'MSSQL_USER', 'MSSQL_PASSWORD'];
  if (requireSupabase) names.push('SUPABASE_SERVICE_KEY');
  const missing = names.filter(name => !env(name));
  if (missing.length) throw new Error(`Missing ${missing.join(', ')} in environment/.env`);
  const mssql = buildMssqlConfig(env);
  mssql.requestTimeout = 60_000;
  mssql.options.appName = 'anin-promotion-agent';
  return {
    mssql,
    serviceKey: env('SUPABASE_SERVICE_KEY'),
    supabaseUrl: env('SUPABASE_URL') || env('VITE_SUPABASE_URL') || 'https://eogqnedbdpjuptwlqudn.supabase.co',
  };
}

const text = value => String(value ?? '').trim();
const textOrNull = value => text(value) || null;
const intOrNull = value => { const n = Number.parseInt(value, 10); return Number.isFinite(n) ? n : null; };
const numOrNull = value => {
  if (value == null || text(value) === '') return null;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : null;
};
const flagOrNull = value => (value == null || text(value) === '' ? null : Number(value) === 1);
const DEPOSIT_SKUS = new Set(['DEPOSIT', 'DEPOSIT-NV']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ตัวเลขทศนิยมแบบที่ ProMaxx กรอกได้: 495 · 432.92 · .5 · 5. (ไม่รับ 1,200 / 1e3 / ข้อความอื่น) — ตัดช่องว่างรอบข้างก่อน
const DECIMAL_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const decimalOrNull = value => {
  const t = text(value);
  return DECIMAL_RE.test(t) ? Number(t) : null;
};
const displayNumber = value => {
  const n = decimalOrNull(value);
  return n === null ? text(value) : String(n);
};
// ปัด 2 ตำแหน่งแบบครึ่งขึ้น (บวก EPSILON กัน 1.005 → 1.00 จากเศษทศนิยมลอยตัว) — รายงาน R05.105 แสดง #,##0.00
const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * ราคาจาก ITEMPRICELEVEL.FMLPRICE ของระดับ > 0 — ตรรกะเดียวกับช่อง "ราคาขาย" (compute_4) ใน R05.105.REP:
 *   ตัวเลขล้วน → ค่านั้น · มี % → ฐาน × (1 + ตัวเลขหน้า % / 100) (`-10%` = ลด 10%, `10%` ไม่มีเครื่องหมายคือบวก 10%)
 *   ขึ้นต้น + → ฐาน + ตัวเลข · ขึ้นต้น - → ฐาน − ตัวเลข   (ฐาน = ราคาระดับ 0 ของสินค้า×หน่วยเดียวกัน)
 * คืน { price, kind } — kind: 'empty' ว่าง/ไม่มีราคาระดับนี้ · 'number' ตัวเลขล้วน · 'formula' มี % + - ·
 *   'invalid' อ่านไม่ออก / สูตรแต่ไม่มีฐาน / ผลไม่เกิน 0
 * สูตรต้องมีฐาน (ราคาระดับ 0 > 0) — ฐาน 0 คือยังไม่ได้ตั้งราคา คำนวณต่อได้ผลมั่ว (รายงานเองยังแสดงให้ แต่ป้ายต้องไม่พิมพ์ตัวเลขนั้น)
 * ราคาที่คืนต้องเป็นจำนวนจำกัดและมากกว่า 0 ไม่งั้น price = null (ปุ่มพิมพ์ปิด) — ดีกว่าพิมพ์ป้ายผิด
 */
export function computeLevelPrice(formula, base = null) {
  const f = text(formula); // FMLPRICE เป็น char(400) มีช่องว่างท้าย
  if (!f) return { price: null, kind: 'empty' };
  const baseValue = base == null ? null : decimalOrNull(base);
  const baseUsable = baseValue !== null && baseValue > 0;
  let value = null;
  let kind = 'formula';
  const percentAt = f.indexOf('%');
  if (percentAt >= 0) {
    const percent = decimalOrNull(f.slice(0, percentAt));
    if (percent !== null && baseUsable) value = baseValue * (1 + percent / 100);
  } else if (f[0] === '+' || f[0] === '-') {
    const amount = decimalOrNull(f.slice(1));
    if (amount !== null && baseUsable) value = f[0] === '+' ? baseValue + amount : baseValue - amount;
  } else {
    kind = 'number';
    value = decimalOrNull(f);
  }
  const price = value !== null && Number.isFinite(value) ? round2(value) : null;
  return price !== null && price > 0 ? { price, kind } : { price: null, kind: 'invalid' };
}

const SAMPLE_LIMITS = { formula: 3, number: 3, invalid: 2 };

/** SQL Server ตอบ 229 "The SELECT permission was denied on the object …" — ตารางที่ยังไม่ได้ GRANT ให้ web_readonly (ข้อผิดพลาดอื่นไม่ใช่เรื่องนี้ ห้ามกลืน) */
export function isPermissionDenied(err) {
  return err?.number === 229 || /permission was denied/i.test(String(err?.message ?? ''));
}

/**
 * แถวผลรวมจาก PROMOTION_CONDITION_SQL → จำนวนที่เงื่อนไขกำหนดต่อโปร (Map รหัสโปร → ตัวเลข)
 * ใช้เฉพาะโปรที่มี "แถวเงื่อนไขเดียว" + OPERATOR '>=' + ค่า > 0 — โปรหลายช่วง/ตัวดำเนินการอื่นไม่ส่งตัวเลข (ไม่เดา ว่าช่วงไหนคือ x)
 * คืน { amounts, reasons } — reasons: Map รหัสโปร → เหตุผลที่ใช้ไม่ได้ (ให้ --dry-run รายงาน)
 */
export function conditionAmountsByPromotion(conditionRows) {
  const amounts = new Map();
  const reasons = new Map();
  for (const raw of conditionRows ?? []) {
    const id = intOrNull(raw.sys_promotion_id);
    if (id == null) continue;
    const rows = intOrNull(raw.condition_rows);
    const value = decimalOrNull(raw.value_a);
    if (rows !== 1) reasons.set(id, `มี ${rows ?? '?'} แถวเงื่อนไข (ไม่ใช่แถวเดียว)`);
    else if (text(raw.cond_operator) !== '>=') reasons.set(id, `ตัวดำเนินการ "${text(raw.cond_operator) || '-'}" (รองรับเฉพาะ >=)`);
    else if (value === null || !(value > 0)) reasons.set(id, 'ไม่มีค่า VALUEA ที่ใช้ได้ (ว่าง/ไม่เกิน 0)');
    else amounts.set(id, value);
  }
  return { amounts, reasons };
}

const cleanQty = value => Math.round((value + Number.EPSILON) * 10000) / 10000;

/**
 * แถวของแถมจาก PROMOTION_FREE_ITEMS_SQL → รายการของแถมต่อโปร (Map รหัสโปร → [{ sku, name, unit, qty }])
 * เรียงตาม (SYSRESULTSETNO, FREEITEMNO) แล้วรวมแถวที่ซ้ำ (รหัส+หน่วย หรือ ชื่อ+หน่วย) โดยบวก qty
 */
export function freeItemsByPromotion(freeItemRows) {
  const byPromotion = new Map();
  const sorted = [...(freeItemRows ?? [])].sort((a, b) =>
    (intOrNull(a.sys_promotion_id) ?? Infinity) - (intOrNull(b.sys_promotion_id) ?? Infinity)
    || (intOrNull(a.result_set_no) ?? Infinity) - (intOrNull(b.result_set_no) ?? Infinity)
    || (intOrNull(a.free_item_no) ?? Infinity) - (intOrNull(b.free_item_no) ?? Infinity));

  for (const raw of sorted) {
    const id = intOrNull(raw.sys_promotion_id);
    if (id == null) continue;
    const freeType = text(raw.free_item_type).toUpperCase();
    const listName = text(raw.item_list_name).split(/[\r\n]/)[0].trim() || null;
    const itemName = text(raw.item_name).split(/[\r\n]/)[0].trim() || null;
    const unit = textOrNull(raw.unit);
    let sku = null;
    let name = null;
    if (freeType === 'L') {
      name = listName ?? itemName ?? 'ชุดสินค้าแถม';
    } else if (freeType === 'G') {
      name = listName ?? 'กลุ่มสินค้าแถม';
    } else {
      sku = textOrNull(raw.sku);
      name = itemName ?? listName ?? null;
    }
    if (!sku && !name) continue;
    const rawQty = decimalOrNull(raw.quantity);
    const qty = rawQty !== null && rawQty > 0 ? cleanQty(rawQty) : null;
    if (!byPromotion.has(id)) byPromotion.set(id, new Map());
    const items = byPromotion.get(id);
    const dedupKey = sku ? `I|${sku}|${unit ?? ''}` : `N|${name}|${unit ?? ''}`;
    const existing = items.get(dedupKey);
    if (existing) {
      if (!existing.name && name) existing.name = name;
      if (existing.qty != null && qty != null) existing.qty = cleanQty(existing.qty + qty);
      else if (existing.qty == null) existing.qty = qty;
    } else {
      items.set(dedupKey, { sku, name, unit, qty });
    }
  }
  const result = new Map();
  for (const [id, items] of byPromotion) result.set(id, [...items.values()]);
  return result;
}

/**
 * 🏷️ ข้อยกเว้นของ "โปรแถมไม่ทำป้าย" — ชุดค่า (รูปแบบโปร / OPTCONDITIONVALUE / OPTPRODISCITEM) ที่ผู้ใช้ยืนยันข้อความจากหน้าจอ ProMaxx แล้ว และสั่งให้โปรแถมชุดนี้ขึ้นหน้า Promotion แบบพิมพ์ป้ายได้
 * X = ช่อง "มูลค่า" ของโปร = PROCONDITIONVALUE.VALUEA (ที่อ่านเป็น condition_amount) · ข้อความที่แสดงอยู่ที่เว็บ (promotionRows.ts CONDITION_RULES) — เพิ่มชุดที่นี่ต้องเพิ่มข้อความที่นั่นด้วย (มีเทสเทียบสองฝั่ง)
 * 🚫 ห้ามเพิ่มชุดอื่นเองเพราะเดา — เคยเดาว่า 11/1/1 = "ครบ x บาท" แต่ของจริงคือ "ลดเฉพาะ X บาทแรก" (เดาผิด) · โปรแถมชุดอื่น (เช่น 21/2/1 `BMS 1free1`) ยังตัดทั้งโปร จนกว่าผู้ใช้จะสั่งเพิ่มและยืนยันข้อความ
 * ❌ เดิมเคยมี 11/2/1 "ทุกๆ X บาท" (`BMSs 490 free S00159`) และ 11/1/1 "ลดเฉพาะ X บาทแรก" (`200776 MYBACIN`) ในรายการนี้ — ผู้ใช้สั่งย้ายทั้งคู่ไป INFO_ONLY_PROMOTION_COMBOS (การ์ดข้อมูลอย่างเดียว พิมพ์ป้ายไม่ได้ · 2026-12-03)
 */
export const SHOWN_GIFT_COMBOS = Object.freeze([]);

/**
 * ℹ️ ชุดค่าที่ "แสดงเป็นการ์ดข้อมูลอย่างเดียว กดเข้าไปพิมพ์ป้ายไม่ได้" — ไม่ว่าโปรนั้นมีของแถมหรือไม่ และไม่ว่าอ่านจำนวนเงินได้หรือไม่ (ผู้ใช้สั่ง 2026-12-03)
 *   11/1/1 = "ลดเฉพาะ X บาทแรก" (เช่น `200776 MYBACIN`) — ผู้ใช้สั่ง 2026-12-03: ไม่ต้องพิมพ์ป้าย ให้โชว์เป็นการ์ดข้อมูลอย่างเดียวเหมือน 11/2/1
 *   11/2/1 = "ทุกๆ X บาท" (เช่น `BMSs 490 free S00159`) — ผู้ใช้สั่ง 2026-12-03: ปกติเป็นโปรซื้อครบมูลค่าแล้วแถม ให้โชว์เป็นการ์ดข้อมูลอย่างเดียว
 *   (ผลประโยชน์ของโปรครบมูลค่ากลุ่มนี้คือของแถม/เงื่อนไขยอดรวม ไม่ใช่ราคาต่อสินค้า — ป้ายราคาโปรต่อสินค้าจึงไม่มีความหมาย)
 * ส่งแถวขึ้น Supabase ตามปกติ (ชื่อโปร/ช่วงวัน/สินค้าในโปร/จำนวนเงิน) แต่ promo_price และ promo_text เป็น NULL เสมอ (ไม่คำนวณราคาระดับ 9 ของแถวเหล่านี้) เพราะ:
 *   1) จุดแดง/ป้าย NEW นับจากแถวใน Supabase ที่มีราคาหรือข้อความโปร (promotion_unread_count ฝั่ง SQL) — แถวที่ไม่มีทั้งสองอย่างจึงไม่ทำให้จุดแดงติดเพราะการ์ดที่ไม่มีป้ายให้พิมพ์
 *   2) ข้อมูลใน Supabase (ที่ anon อ่านได้) ไม่ควรมีราคาของแถวที่ตั้งใจไม่ให้พิมพ์ — ตัดที่ต้นทาง ไม่ใช่ซ่อนที่เว็บอย่างเดียว
 * เว็บแยกการ์ดข้อมูลด้วยชุดค่าเดียวกัน (promotionRows.ts INFO_ONLY_COMBOS / isInfoOnly — มีเทสไล่ทุกชุดค่าเทียบสองฝั่ง) ไม่ได้ดูว่าราคาว่างหรือไม่ จึงถูกต้องแม้เจอแถวรุ่นเก่าที่ยังมีราคาค้างอยู่
 * ตัดสินใน JS ไม่ใช่ใน SQL (SQL ห้ามมีเงื่อนไขจาก OPT*) · ต้องไม่ซ้ำกับ SHOWN_GIFT_COMBOS (มีเทส) · ไม่ผูกกับจำนวนเงิน — ไม่ต้อง GRANT PROCONDITIONVALUE ก็ขึ้นการ์ดได้ (แค่ไม่มีบรรทัดเงื่อนไขที่มีจำนวนเงิน)
 * 🚫 ห้ามเพิ่มชุดอื่นเองเพราะเดา — ผู้ใช้ต้องสั่งและยืนยันชุดค่าก่อน
 */
export const INFO_ONLY_PROMOTION_COMBOS = Object.freeze([
  Object.freeze({ wizard: 11, condition: 1, discount: 1 }),
  Object.freeze({ wizard: 11, condition: 2, discount: 1 }),
]);

/** ชุดค่าของแถวดิบเป็นข้อความ "รูปแบบ/ตัวเลือก 1/ตัวเลือก 2" (เช่น 11/2/1 · ค่าที่อ่านไม่ได้ขึ้น ?) — ใช้รายงานใน --dry-run/log */
const comboLabel = raw => [raw.wizard_id, raw.opt_condition_value, raw.opt_discount_item].map(value => intOrNull(value) ?? '?').join('/');

/** ชุดค่าของแถวดิบ (รูปแบบโปร / ตัวเลือก 1 / ตัวเลือก 2) ตรงกับชุดใดชุดหนึ่งในรายการหรือไม่ — ค่าที่อ่านไม่ได้ (null) ไม่ตรงกับชุดใดเลย ไม่เดา */
const matchesCombo = (raw, combos) => {
  const wizard = intOrNull(raw.wizard_id), condition = intOrNull(raw.opt_condition_value), discount = intOrNull(raw.opt_discount_item);
  return combos.some(combo => combo.wizard === wizard && combo.condition === condition && combo.discount === discount);
};

/** โปรของแถวนี้ "แสดงเป็นการ์ดข้อมูลอย่างเดียว" หรือไม่ (ชุดค่าอยู่ใน INFO_ONLY_PROMOTION_COMBOS) — ตรวจก่อนเรื่องโปรแถม และไม่ดูจำนวนเงิน */
export function isInfoOnlyPromotion(raw) {
  return matchesCombo(raw, INFO_ONLY_PROMOTION_COMBOS);
}

/**
 * โปรแถมแถวนี้ "ไม่ถูกตัด" หรือไม่: ชุดค่าอยู่ใน SHOWN_GIFT_COMBOS เป๊ะ และอ่านจำนวนเงิน x ของโปรนั้นได้ (conditionAmounts มีรหัสโปร)
 * ไม่มีจำนวนเงิน (ยังไม่ได้ GRANT PROCONDITIONVALUE / โปรหลายช่วง / ตัวดำเนินการอื่น) = ตัดเหมือนเดิม — ไม่ปล่อยการ์ดที่บอกมูลค่าไม่ได้
 * ทำที่นี่ (JS หลังดึงข้อมูล) ไม่ใช่ใน SQL: SQL ห้ามมีเงื่อนไขจาก OPT* และธง is_gift_promo / ตัวนับโปรที่ข้ามต้องยังเป็นเงื่อนไขเดียวกัน
 */
export function isShownGiftPromotion(raw, conditionAmounts) {
  const id = intOrNull(raw.sys_promotion_id);
  if (id == null || !conditionAmounts.has(id)) return false;
  return matchesCombo(raw, SHOWN_GIFT_COMBOS);
}

/**
 * จำนวน "โปรที่ข้าม" ที่แจ้งต่อ (--dry-run / skipped_promotions): ตัวนับใน SQL นับโปรแถมทุกโปร (+ ทั้งร้าน/กลุ่มสินค้า) แต่
 *   • โปรแถมที่ขึ้นหน้าเว็บแบบพิมพ์ได้ (shownGifts — ปัจจุบัน SHOWN_GIFT_COMBOS ว่าง) ไม่ใช่โปรที่ข้ามอีก → หักออก
 *   • โปรชุดการ์ดข้อมูล (infoOnly: 11/1/1 · 11/2/1) ที่ "มีของแถม" SQL นับไว้ในโปรแถมแล้ว แต่ตอนนี้ขึ้นหน้าเว็บ (เป็นการ์ดข้อมูล) → หักออกด้วย
 *     · ที่ไม่มีของแถม SQL ไม่ได้นับไว้ตั้งแต่แรก → ไม่ต้องทำอะไร
 * ตัวเลขนี้เป็นข้อมูลประกอบ (หน้าเว็บเลิกแสดงแล้ว) — กรณีหายากที่โปรนั้นมีส่วนกลุ่มสินค้า 'G' ด้วย จะนับเพี้ยนไป 1 (SQL นับโปรละครั้งแม้เข้าหลายเงื่อนไข)
 */
export function skippedAfterShownGifts(skipped, shownGifts = [], infoOnly = []) {
  const base = Number.isFinite(Number(skipped)) ? Number(skipped) : 0;
  const giftsShownAsInfo = infoOnly.filter(promo => promo.gift).length;
  return Math.max(0, base - shownGifts.length - giftsShownAsInfo);
}

/**
 * แถวดิบจาก MSSQL → แถวของตาราง promotion_items
 * • โปรที่ชุดค่าอยู่ใน INFO_ONLY_PROMOTION_COMBOS (11/1/1 "ลดเฉพาะ x บาทแรก" · 11/2/1 "ทุกๆ x บาท" — ผู้ใช้สั่ง 2026-12-03) เป็น "การ์ดข้อมูลอย่างเดียว" → ไม่ผ่านด่านตัดโปรแถม (ไม่ว่ามีของแถมหรือไม่)
 *   ไหลต่อเป็นโปรปกติทุกด่านด้านล่าง (DEPOSIT / สินค้าไม่ใช้งาน / แถวผิดรูป / รวมแถวซ้ำ) แต่ promo_price และ promo_text เป็น NULL เสมอ ไม่คำนวณราคาระดับ 9
 *   และไม่ปนสถิติราคา (stats.infoOnly นับแถวเหล่านี้แยก) แล้วคืนเป็น infoOnly [{ id, name, combo, amount, rows, gift }] (เฉพาะโปรที่เหลือแถวจริง)
 *   ให้ --dry-run/log รายงาน (gift = โปรนั้นมีของแถมด้วย — ไว้คิดตัวนับโปรที่ข้าม)
 * • โปรแถม (is_gift_promo = 1 จาก SQL) ที่ไม่ใช่ชุดการ์ดข้อมูล ไม่ทำป้าย → ข้ามตั้งแต่ต้นลูป (ก่อนเช็คอย่างอื่น: ไม่ปนสถิติ ไม่ทำให้ทั้งชุดล้มเพราะแถวผิดรูปของโปรที่ไม่ใช้)
 *   แล้วคืนเป็น gifts [{ id, name, rows }] ให้ --dry-run/log รายงานชื่อโปรที่ตัด
 *   ยกเว้นโปรที่ชุดค่าอยู่ใน SHOWN_GIFT_COMBOS (ปัจจุบันว่าง) และอ่านจำนวนเงินได้ (isShownGiftPromotion) — ไม่ตัด ไหลต่อเป็นโปรปกติทุกด่านด้านล่าง แล้วคืนเป็น shownGifts
 *   [{ id, name, combo, amount, rows, priced }] (เฉพาะโปรที่เหลือแถวจริงหลังกรอง/รวมซ้ำ) ให้ --dry-run บอกว่าขึ้นหน้าเว็บกี่แถว มีราคาโปรกี่แถว
 * • ตัดสินค้าที่ไม่ใช้งาน (FUSED/FSHOWONREPORT ≠ 1) และ DEPOSIT เหมือน Stock/Price แล้วนับจำนวนที่ตัดให้ --dry-run
 * • หน่วย NULL → 0 (PK ห้าม NULL) · รายการเดียวกันซ้ำในหลายกลุ่มของโปรเดียวกันรวมเป็นแถวเดียว (เก็บ SELECTITEMNO ต่ำสุด)
 *   แล้วนับจำนวน — ไม่ throw แบบ Price เพราะถ้า throw โปรที่ซ้ำแบบนี้จะทำให้ล้มทุกรอบตลอดไป
 * • แถวผิดรูป (ไม่มีรหัสโปร/สินค้า/SKU/วันที่) → throw ไม่ส่งทั้งชุด เก็บข้อมูลเดิมไว้
 * • promo_price = computeLevelPrice(price_formula ระดับ 9, level0_price) — ค่าดิบของสูตร/ราคาระดับ 0 ไม่ถูกส่งขึ้น Supabase
 *   สถิติราคา (priced/byNumber/byFormula/noLevel9/invalidPrice/branchPriced) นับจากแถวสุดท้ายที่เก็บไว้ ไม่ใช่แถวดิบที่ซ้ำ
 *   samples = ตัวอย่างไม่เกิน 8 แถว (สูตร 3 · ตัวเลข 3 · ใช้ไม่ได้ 2) ให้ --dry-run เทียบกับหน้าจอ R05.105
 */
export function buildPromotionRows(rawRows, conditionRows = [], freeItemRows = []) {
  const stats = {
    total: rawRows.length, inactive: 0, deposit: 0, merged: 0, withoutUnit: 0,
    priced: 0, byNumber: 0, byFormula: 0, noLevel9: 0, invalidPrice: 0, branchPriced: 0, infoOnly: 0,
  };
  const candidates = [];
  const giftByPromotion = new Map();
  const infoOnlyByPromotion = new Map(); // รหัสโปรชุดการ์ดข้อมูล → { ชุดค่า "w/c/d", มีของแถมหรือไม่ } (ไว้รายงาน/คิดตัวนับโปรที่ข้าม)
  const shownGiftCombos = new Map(); // รหัสโปรแถมที่ไม่ถูกตัด → ชุดค่า "w/c/d" (ไว้รายงาน)
  const { amounts: conditionAmounts, reasons: conditionReasons } = conditionAmountsByPromotion(conditionRows);
  const freeItems = freeItemsByPromotion(freeItemRows);
  for (const raw of rawRows) {
    // การ์ดข้อมูลอย่างเดียว (11/1/1 · 11/2/1): ไม่ผ่านด่านตัดโปรแถม — ไหลต่อเป็นโปรปกติ แต่ไม่มีราคา/ข้อความโปร (ดู INFO_ONLY_PROMOTION_COMBOS)
    const infoOnly = isInfoOnlyPromotion(raw);
    if (infoOnly) {
      infoOnlyByPromotion.set(intOrNull(raw.sys_promotion_id), { combo: comboLabel(raw), gift: Number(raw.is_gift_promo) === 1 });
    } else if (Number(raw.is_gift_promo) === 1) {
      if (isShownGiftPromotion(raw, conditionAmounts)) {
        shownGiftCombos.set(intOrNull(raw.sys_promotion_id), comboLabel(raw)); // ข้อยกเว้น: ไม่ตัด — ไหลต่อเป็นโปรปกติ (ต้องผ่านด่านเช็คแถวผิดรูป/DEPOSIT/สินค้าไม่ใช้งานด้านล่างเหมือนโปรอื่น)
      } else {
        const id = intOrNull(raw.sys_promotion_id);
        const key = id ?? text(raw.promo_code);
        const entry = giftByPromotion.get(key) ?? { id, name: text(raw.promo_name) || text(raw.promo_code) || String(key), rows: 0 };
        entry.rows++;
        giftByPromotion.set(key, entry);
        continue;
      }
    }
    const sku = text(raw.sku);
    if (DEPOSIT_SKUS.has(sku)) { stats.deposit++; continue; }
    if (Number(raw.item_used) !== 1 || Number(raw.item_on_report) !== 1) { stats.inactive++; continue; }
    const sysPromotionId = intOrNull(raw.sys_promotion_id), sysItemId = intOrNull(raw.sys_item_id);
    const begDate = text(raw.beg_date), endDate = text(raw.end_date);
    if (sysPromotionId == null || sysItemId == null || !sku || !DATE_RE.test(begDate) || !DATE_RE.test(endDate)) {
      throw new Error(`Promotion row is missing promotion/item id, SKU or date (promotion ${text(raw.promo_code) || sysPromotionId}); snapshot was not sent`);
    }
    const sysUnitId = intOrNull(raw.sys_unit_id) ?? 0;
    if (sysUnitId === 0) stats.withoutUnit++;
    // การ์ดข้อมูลอย่างเดียว: ไม่อ่าน/ไม่คำนวณราคาระดับ 9 เลย (kind 'info' = ข้ามสถิติราคา) — จุดแดง/NEW นับจากแถวที่มีราคาหรือข้อความโปร
    const price = infoOnly ? { price: null, kind: 'info' } : computeLevelPrice(raw.price_formula, raw.level0_price);
    candidates.push({
      order: intOrNull(raw.select_item_no) ?? Number.MAX_SAFE_INTEGER,
      // meta ใช้นับสถิติ/ตัวอย่างของ --dry-run เท่านั้น ไม่ถูกส่งขึ้น Supabase (ค่าดิบของสูตรและราคาระดับ 0 อยู่ที่นี่ที่เดียว)
      meta: {
        kind: price.kind, formula: text(raw.price_formula), level0: displayNumber(raw.level0_price),
        branchPriced: !infoOnly && raw.one_price_all_branch != null && text(raw.one_price_all_branch) !== '' && Number(raw.one_price_all_branch) === 0,
      },
      row: {
        sys_promotion_id: sysPromotionId, sys_item_id: sysItemId, sys_unit_id: sysUnitId,
        promo_code: textOrNull(raw.promo_code), promo_name: textOrNull(raw.promo_name),
        beg_date: begDate, end_date: endDate,
        wizard_id: intOrNull(raw.wizard_id), result_type: textOrNull(raw.result_type), priority_no: intOrNull(raw.priority_no),
        opt_condition_value: intOrNull(raw.opt_condition_value), opt_discount_item: intOrNull(raw.opt_discount_item),
        condition_amount: conditionAmounts.get(sysPromotionId) ?? null,
        free_items: freeItems.get(sysPromotionId) ?? null,
        sku, item_name: text(raw.item_name).split(/[\r\n]/)[0].trim() || null, unit: textOrNull(raw.unit),
        buy_qty: numOrNull(raw.buy_qty), free_qty: numOrNull(raw.free_qty), limit_qty: numOrNull(raw.limit_qty),
        promo_price: price.price, promo_text: infoOnly ? null : textOrNull(raw.promo_text),
        every_day: flagOrNull(raw.every_day), all_branch: flagOrNull(raw.all_branch), all_member: flagOrNull(raw.all_member),
      },
    });
  }
  candidates.sort((a, b) => a.order - b.order);
  const keyOf = row => `${row.sys_promotion_id}|${row.sys_item_id}|${row.sys_unit_id}`;
  const byKey = new Map();
  const metaByKey = new Map();
  for (const { row, meta } of candidates) {
    const key = keyOf(row);
    if (byKey.has(key)) { stats.merged++; continue; }
    byKey.set(key, row);
    metaByKey.set(key, meta);
  }
  const rows = [...byKey.values()].sort((a, b) =>
    a.sys_promotion_id - b.sys_promotion_id || a.sys_item_id - b.sys_item_id || a.sys_unit_id - b.sys_unit_id);
  const buckets = { formula: [], number: [], invalid: [] };
  for (const row of rows) {
    const meta = metaByKey.get(keyOf(row));
    if (meta.kind === 'info') { stats.infoOnly++; continue; } // การ์ดข้อมูล: ไม่มีราคาโดยตั้งใจ — ไม่ปนสถิติราคา/ตัวอย่าง
    if (row.promo_price != null) stats.priced++;
    if (meta.branchPriced) stats.branchPriced++;
    if (meta.kind === 'number') stats.byNumber++;
    else if (meta.kind === 'formula') stats.byFormula++;
    else if (meta.kind === 'empty') stats.noLevel9++;
    else stats.invalidPrice++;
    const bucket = buckets[meta.kind]; // 'empty' (ไม่มีระดับ 9) ไม่มี bucket — ไม่ต้องเป็นตัวอย่าง
    if (bucket && bucket.length < SAMPLE_LIMITS[meta.kind]) {
      bucket.push({ sku: row.sku, unit: row.unit, level0: meta.level0, formula: meta.formula, price: row.promo_price });
    }
  }
  const samples = [...buckets.formula, ...buckets.number, ...buckets.invalid];
  const gifts = [...giftByPromotion.values()].sort((a, b) => (a.id ?? Infinity) - (b.id ?? Infinity) || a.name.localeCompare(b.name));
  // สรุปจำนวนที่เงื่อนไขกำหนดของโปรที่เหลือในตาราง (ไม่รวมโปรแถมที่ถูกตัด) — ให้ --dry-run บอกว่าโปรไหนได้ตัวเลข/ไม่ได้เพราะอะไร
  const promotionNames = new Map();
  for (const row of rows) if (!promotionNames.has(row.sys_promotion_id)) promotionNames.set(row.sys_promotion_id, row.promo_name ?? row.promo_code ?? String(row.sys_promotion_id));
  const conditionInfo = { usable: [], unusable: [] };
  for (const [id, name] of promotionNames) {
    if (conditionAmounts.has(id)) conditionInfo.usable.push({ id, name, amount: conditionAmounts.get(id) });
    else conditionInfo.unusable.push({ id, name, reason: conditionReasons.get(id) ?? 'ไม่พบแถวใน PROCONDITIONVALUE' });
  }
  // โปรแถมที่ขึ้นหน้าเว็บ (ข้อยกเว้น) — นับจากแถวที่เหลือจริง: โปรที่แถวถูกกรองหมด (สินค้าไม่ใช้งาน/DEPOSIT) ไม่ได้ขึ้น จึงไม่นับ
  const shownGifts = [...shownGiftCombos].sort(([a], [b]) => a - b).flatMap(([id, combo]) => {
    const mine = rows.filter(row => row.sys_promotion_id === id);
    return mine.length === 0 ? [] : [{
      id, name: promotionNames.get(id), combo, amount: conditionAmounts.get(id), rows: mine.length, priced: mine.filter(row => row.promo_price != null).length,
    }];
  });
  // โปรชุดการ์ดข้อมูล — นับจากแถวที่เหลือจริง (เหมือน shownGifts): โปรที่แถวถูกกรองหมด (สินค้าไม่ใช้งาน/DEPOSIT) ไม่ได้ขึ้น จึงไม่นับ
  const infoOnly = [...infoOnlyByPromotion].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity)).flatMap(([id, info]) => {
    const mine = rows.filter(row => row.sys_promotion_id === id);
    return mine.length === 0 ? [] : [{
      id,
      name: promotionNames.get(id),
      combo: info.combo,
      amount: conditionAmounts.get(id) ?? null,
      rows: mine.length,
      gift: info.gift,
      freeItems: freeItems.get(id) ?? [],
    }];
  });
  return { rows, stats, samples, gifts, infoOnly, shownGifts, conditionInfo };
}

/** hash ครอบทั้งแถวและจำนวนโปรที่ข้าม — จำนวนที่ข้ามเปลี่ยนต้องไม่ถูกมองว่า "ข้อมูลเหมือนเดิม" */
export function promotionHash(rows, skipped = 0) {
  return createHash('sha256').update(JSON.stringify({ rows, skipped })).digest('hex');
}

function checkResult(result) {
  if (result.error) {
    const err = new Error(result.error.message);
    err.name = 'SupabaseError';
    throw err;
  }
  return result.data;
}

export async function pushPromotionSnapshot(client, rows, skipped = 0, requestId = '0') {
  const hash = promotionHash(rows, skipped);
  // เทียบกับ hash ฝั่งเซิร์ฟเวอร์ทุกครั้ง (รีสตาร์ท Agent ไม่ส่งชุดเดิมซ้ำ) · ข้อมูลเหมือนเดิมไม่ส่งชุดข้อมูลเลย
  const unchanged = checkResult(await client.rpc('mark_promotion_unchanged', { p_hash: hash, p_request_id: requestId }));
  if (unchanged === true) return { changed: false, hash };
  checkResult(await client.rpc('sync_promotion_items', { p_rows: rows, p_hash: hash, p_skipped: skipped, p_request_id: requestId }));
  return { changed: true, hash };
}

/** วันที่ (YYYY-MM-DD) ตามเวลาไทย — ส่งให้ SQL เป็นข้อความ ไม่ส่ง JS Date (driver ตีความเป็น UTC แล้ววันเลื่อน 7 ชม.) */
export function bangkokDate(now = new Date()) {
  return new Date(now.getTime() + 7 * 60 * 60_000).toISOString().slice(0, 10);
}

/** เวลาไทยคงที่ UTC+07:00 · มีสิทธิ์เฉพาะนาที 08:05 (เหลื่อมจาก Price 08:00 ไม่ให้สองงานชน SQL Server ตัวเดียวกัน) */
export function scheduledPromotionDate(now = new Date()) {
  const local = new Date(now.getTime() + 7 * 60 * 60_000);
  return local.getUTCHours() === 8 && local.getUTCMinutes() === 5 ? local.toISOString().slice(0, 10) : null;
}

/** จัดคิวงานรายวัน/Admin ทีละงาน ยุบคำขอซ้ำ (ลอกจาก createPriceJobs — เปลี่ยนเฉพาะเวลา) */
export function createPromotionJobs({ claimDaily, syncOnce, scheduledDate = scheduledPromotionDate }) {
  let running = null;
  let queuedRequest = 0n;
  let queuedDay = null;
  let lastStartedRequest = 0n;
  let lastCompletedRequest = 0n;
  let consideredDay = null;
  let stopped = false;
  function drain() {
    if (running || stopped) return running ?? Promise.resolve();
    running = (async () => {
      while (!stopped && (queuedRequest > 0n || queuedDay)) {
        const request = queuedRequest, day = queuedDay;
        queuedRequest = 0n;
        queuedDay = null;
        if (request > lastStartedRequest) lastStartedRequest = request;
        let daily = false;
        if (day) {
          try { daily = await claimDaily(day); }
          catch (err) {
            consideredDay = null; // ลองจองใหม่ได้เฉพาะภายในนาทีนั้น
            if (!request) throw err;
          }
        }
        if (stopped) break;
        if (daily || request > 0n) await syncOnce({ requestId: request.toString(), day: daily ? day : null });
      }
    })().finally(() => { running = null; });
    return running;
  }
  return {
    observe(row) {
      const requested = BigInt(row.request_id ?? 0), completed = BigInt(row.completed_request_id ?? 0);
      if (completed > lastCompletedRequest) lastCompletedRequest = completed;
      if (lastCompletedRequest >= queuedRequest) queuedRequest = 0n;
      if (requested > lastCompletedRequest && requested > lastStartedRequest && requested > queuedRequest) queuedRequest = requested;
      return drain();
    },
    tick(now = new Date()) {
      const day = scheduledDate(now);
      if (day && day !== consideredDay) { consideredDay = day; queuedDay = day; }
      return drain();
    },
    async stop() { stopped = true; queuedRequest = 0n; queuedDay = null; await running; },
  };
}

/** ส่งผลผิดพลาดของคำขอ Admin เข้า Supabase ซ้ำได้หลังเน็ตหลุด โดยไม่ SELECT MSSQL ซ้ำ */
export function createPromotionFailureReporter(client) {
  const pending = new Map();
  const complete = async (requestId, message) => {
    checkResult(await client.rpc('complete_promotion_refresh', { p_request_id: requestId, p_error: message }));
    pending.delete(requestId);
  };
  return {
    async report(requestId, message) {
      if (requestId !== '0') pending.set(requestId, message);
      await complete(requestId, message);
    },
    async flush() {
      for (const [requestId, message] of pending) await complete(requestId, message);
    },
  };
}

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log(line);
  try {
    if (statSync(LOG_FILE, { throwIfNoEntry: false })?.size > 5 * 1024 * 1024) {
      renameSync(LOG_FILE, new URL('./promotion-agent.previous.log', import.meta.url));
    }
    appendFileSync(LOG_FILE, line + '\n', 'utf8');
  } catch { /* ถ้าโฟลเดอร์เขียนไม่ได้ยังมี console */ }
}

/** การเชื่อมต่อ MSSQL — ส่ง @today เป็น VarChar(10) 'YYYY-MM-DD' และผ่านด่าน SELECT-only ก่อนทุกคำสั่ง */
export function createSource(config, sql) {
  let pool;
  const close = async () => {
    const current = pool;
    pool = undefined;
    if (current) await current.close().catch(() => {});
  };
  return {
    async fetch(today) {
      try {
        if (!pool) {
          pool = new sql.ConnectionPool(config.mssql);
          pool.on('error', err => log(`MSSQL connection: ${err.code ?? err.name}`));
          await pool.connect();
        }
        const run = async statement => {
          const request = pool.request();
          request.input('today', sql.VarChar(10), today);
          return (await request.query(assertReadOnlySql(statement))).recordset;
        };
        const items = await run(PROMOTION_SQL);
        const skipped = Number((await run(PROMOTION_SKIPPED_SQL))[0]?.skipped ?? 0);
        // จำนวนที่เงื่อนไขกำหนดเป็นข้อมูลเสริมของบรรทัดบนการ์ด — ยังไม่ได้ GRANT = ข้ามเฉพาะส่วนนี้ ไม่ล้มทั้งรอบซิงค์โปร (ข้อผิดพลาดอื่นยังล้มตามเดิม)
        let conditions = [];
        let conditionsDenied = false;
        try {
          conditions = await run(PROMOTION_CONDITION_SQL);
        } catch (err) {
          if (!isPermissionDenied(err)) throw err;
          conditionsDenied = true;
        }
        const freeItems = await run(PROMOTION_FREE_ITEMS_SQL);
        return { items, skipped: Number.isFinite(skipped) ? skipped : 0, conditions, conditionsDenied, freeItems };
      } catch (err) {
        await close();
        throw err;
      }
    },
    close,
  };
}

const WIZARD_NAMES = {
  11: 'ซื้อสินค้า ครบมูลค่า', 12: 'ซื้อสินค้า ครบมูลค่า ตามช่วง', 13: 'ซื้อสินค้า ครบมูลค่า ตาม Item',
  21: 'ซื้อสินค้า หลายชิ้น ครบจำนวนรวม', 22: 'ซื้อสินค้า หลายชิ้น ครบจำนวนรวม ตามช่วง', 23: 'ซื้อสินค้า ครบจำนวน ตาม Item',
};

/**
 * ชุดค่าตัวเลือกของโปร (รูปแบบโปร / OPTCONDITIONVALUE / OPTPRODISCITEM) ที่มีจริงในชุดข้อมูล พร้อมจำนวนแถวและชื่อโปร — ให้ผู้ใช้เทียบกับข้อความ "เงื่อนไข"
 * ที่ ProMaxx แสดง แล้วบอกข้อความของชุดที่เว็บยังไม่รู้ (เว็บแสดงข้อความเฉพาะชุดที่ยืนยันแล้ว — promotionRows.ts) · ค่าที่อ่านไม่ได้ขึ้น "?"
 */
export function describeOptionCombos(rows) {
  const combos = new Map();
  for (const row of rows) {
    const key = [row.wizard_id, row.opt_condition_value, row.opt_discount_item].map(value => value ?? '?').join('/');
    const entry = combos.get(key) ?? { rows: 0, names: new Set() };
    entry.rows++;
    entry.names.add(row.promo_name ?? row.promo_code ?? String(row.sys_promotion_id));
    combos.set(key, entry);
  }
  return [...combos]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, entry]) => `${key} × ${entry.rows} (${[...entry.names].join(', ')})`)
    .join(' · ');
}

/**
 * สรุปสำหรับ --dry-run: บอกว่าร้านใช้โปรรูปแบบไหนจริง (พร้อมจำนวนที่ได้ราคาโปรต่อรูปแบบ) ตัวเลขที่ถูกตัด/รวม ความครอบคลุมของราคาระดับ 9
 * และตัวอย่างแถว (ระดับ 0 · FMLPRICE ระดับ 9 → ราคาโปร) ให้ผู้ใช้เทียบกับหน้าจอ R05.105 ก่อนเปิดใช้จริง
 */
export function describeDryRun({ rows, stats, skipped, samples = [], gifts = [], infoOnly = [], shownGifts = [], conditionInfo = null, conditionsDenied = false }, hash) {
  const byWizard = new Map();
  for (const row of rows) {
    const entry = byWizard.get(row.wizard_id) ?? { rows: 0, priced: 0 };
    entry.rows++;
    if (row.promo_price != null) entry.priced++;
    byWizard.set(row.wizard_id, entry);
  }
  const wizards = [...byWizard].sort((a, b) => b[1].rows - a[1].rows)
    .map(([id, entry]) => `${id ?? '?'} ${WIZARD_NAMES[id] ?? 'รูปแบบอื่น'} × ${entry.rows} (มีราคา ${entry.priced})`).join(' · ') || '-';
  const promos = new Set(rows.map(row => row.sys_promotion_id)).size;
  // แถวของการ์ดข้อมูลไม่มีราคาโดยตั้งใจ — ไม่เอามาเป็นตัวหารของ "คำนวณได้ N/M" (ไม่งั้นดูเหมือนราคาหายไปหลายสิบแถว)
  const infoOnlyRows = infoOnly.reduce((sum, promo) => sum + promo.rows, 0);
  const lines = [
    `Dry run: ${rows.length} rows from ${promos} promotions; ${skipped} promotions skipped (ทั้งร้าน/กลุ่มสินค้า/โปรแถม); hash ${hash}; no Supabase writes`,
    `  รูปแบบโปร (แถว): ${wizards}`,
    `  ชุดค่าตัวเลือกโปร (รูปแบบ/OPTCONDITIONVALUE/OPTPRODISCITEM — เว็บแปลงเป็นบรรทัดเงื่อนไขใต้ชื่อรูปแบบบนการ์ด): ${describeOptionCombos(rows) || '-'}`,
    `  ดึงมา ${stats.total} แถว · ตัดสินค้าที่ไม่ใช้งาน (FUSED/FShowOnReport) ${stats.inactive} · ตัด DEPOSIT ${stats.deposit} · รวมแถวซ้ำ ${stats.merged} · ไม่ระบุหน่วย ${stats.withoutUnit}`,
    `  ราคาโปร (ระดับ ${PROMO_PRICE_LEVEL}): คำนวณได้ ${stats.priced}/${rows.length - infoOnlyRows} (ตัวเลขตรง ${stats.byNumber} · สูตร %/+/- ${stats.byFormula}) · `
      + `ไม่มีระดับ ${PROMO_PRICE_LEVEL}/ว่าง ${stats.noLevel9} · ใช้ไม่ได้ ${stats.invalidPrice} (อ่านสูตรไม่ออก/สูตรไม่มีราคาระดับ ${BASE_PRICE_LEVEL}/ผลไม่เกิน 0) · `
      + `มีข้อความโปร ${rows.filter(row => row.promo_text).length}`,
  ];
  if (conditionsDenied) {
    const giftHint = SHOWN_GIFT_COMBOS.length ? ' และโปรแถมที่ขึ้นเพราะอ่านจำนวนเงินได้ยังถูกตัดเหมือนเดิม' : '';
    lines.push(`  ⚠️ อ่านตาราง PROCONDITIONVALUE ไม่ได้ (ยังไม่มีสิทธิ์ SELECT) — ข้ามจำนวนที่เงื่อนไขกำหนด (บรรทัดเงื่อนไขที่มีจำนวนเงินจะไม่ขึ้นบนการ์ด${giftHint}) · รัน GRANT SELECT ON dbo.PROCONDITIONVALUE TO web_readonly; ตาม docs/mssql-readonly-grants.md`);
  } else if (conditionInfo) {
    const usable = conditionInfo.usable.map(entry => `${entry.id} ${entry.name} = ${entry.amount}`).join(' · ') || '-';
    lines.push(`  จำนวนที่เงื่อนไขกำหนด (PROCONDITIONVALUE.VALUEA — บาท/ชิ้นตามรูปแบบโปร): ${usable}`);
    if (conditionInfo.unusable.length) {
      lines.push(`  ใช้ไม่ได้ ${conditionInfo.unusable.length} โปร: ${conditionInfo.unusable.map(entry => `${entry.id} ${entry.name} (${entry.reason})`).join(' · ')}`);
    }
  }
  if (shownGifts.length) {
    const allowed = SHOWN_GIFT_COMBOS.map(combo => `${combo.wizard}/${combo.condition}/${combo.discount}`).join(' · ');
    const shown = shownGifts.map(gift => `${gift.id} ${gift.name} [${gift.combo}] x = ${gift.amount} บาท · ${gift.rows} แถว (มีราคาโปร ${gift.priced})`).join(' · ');
    lines.push(`  โปรแถมที่ขึ้นหน้าเว็บ (ข้อยกเว้นของโปรแถมไม่ทำป้าย — ชุดค่าที่ผู้ใช้ยืนยันข้อความแล้ว: ${allowed}): ${shown} — แถวที่ไม่มีราคาโปรซ่อนตั้งต้นที่เว็บ พิมพ์ป้ายไม่ได้`);
  }
  if (infoOnly.length) {
    const combos = INFO_ONLY_PROMOTION_COMBOS.map(combo => `${combo.wizard}/${combo.condition}/${combo.discount}`).join(' · ');
    const shown = infoOnly.map(promo => {
      const freeSummary = promo.freeItems?.length
        ? ` · แถม ${promo.freeItems.map(item => `${item.sku ? `${item.sku} ` : ''}${item.name ?? ''} ×${item.qty ?? '?'} ${item.unit ?? 'หน่วย'}`).join(', ')}`
        : '';
      return `${promo.id} ${promo.name} [${promo.combo}] x = ${promo.amount ?? 'ไม่พบจำนวนเงิน (การ์ดจะไม่มีบรรทัดเงื่อนไข)'}${promo.amount != null ? ' บาท' : ''} · ${promo.rows} แถว${freeSummary}`;
    }).join(' · ');
    lines.push(`  โปรแสดงเป็นการ์ดข้อมูลอย่างเดียว กดเข้าไปพิมพ์ป้ายไม่ได้ (ชุดค่า ${combos} — ผู้ใช้สั่ง 2026-12-03 · ส่งขึ้นตารางโดยไม่มีราคา/ข้อความโปร): ${infoOnly.length} โปร (${infoOnlyRows} แถว) — ${shown}`);
  }
  if (gifts.length) {
    const giftRows = gifts.reduce((sum, gift) => sum + gift.rows, 0);
    lines.push(`  โปรแถม (มีของแถมใน PROFREEITEM) ไม่ทำป้าย: ${gifts.length} โปร (${giftRows} แถว ไม่ส่งขึ้นตาราง) — ${gifts.map(gift => gift.name).join(' · ')}`);
  }
  if (stats.branchPriced) {
    lines.push(`  ⚠️ ${stats.branchPriced} แถวเป็นสินค้าที่ราคาแยกสาขา (FONEPRICEALLBRANCH = 0) — ราคาระดับ ${PROMO_PRICE_LEVEL} ที่อ่านเป็นของตารางกลางตามรายงาน R05.105 ตรวจกับ ProMaxx ก่อนเปิดใช้`);
  }
  if (samples.length) {
    lines.push(`  ตัวอย่าง (เทียบกับ R05.105 ระดับ ${PROMO_PRICE_LEVEL}): SKU · หน่วย · ราคาระดับ ${BASE_PRICE_LEVEL} · FMLPRICE ระดับ ${PROMO_PRICE_LEVEL} → ราคาโปร`);
    for (const sample of samples) {
      lines.push(`    ${sample.sku} · ${sample.unit ?? '-'} · ${sample.level0 || '-'} · ${sample.formula || '-'} → ${sample.price ?? 'ไม่มีราคา'}`);
    }
  }
  return lines.join('\n');
}

/** SQL ตัวเดียวกับที่ Agent ใช้ พร้อมตัวแปร @today — ก๊อปไปวางใน SSMS ได้ทันที (หัว DECLARE เป็นข้อความพิมพ์ ไม่ได้ส่งไป MSSQL) */
export function sqlForSsms(today = bangkokDate()) {
  return `DECLARE @today varchar(10) = '${today}';\n${assertReadOnlySql(PROMOTION_SQL).trim()}\n\n${assertReadOnlySql(PROMOTION_SKIPPED_SQL).trim()}\n\n${assertReadOnlySql(PROMOTION_CONDITION_SQL).trim()}\n\n${assertReadOnlySql(PROMOTION_FREE_ITEMS_SQL).trim()}\n`;
}

export async function main(argv = process.argv.slice(2)) {
  if (argv.some(arg => !['--print-sql', '--dry-run', '--once', '--help'].includes(arg))) {
    throw new Error('Usage: node promotion-agent.mjs [--print-sql | --dry-run | --once]');
  }
  if (argv.includes('--help')) {
    console.log('node promotion-agent.mjs [--print-sql | --dry-run | --once]\nDefault: MSSQL at 08:05 Asia/Bangkok or an Admin refresh request. Navigation never requests a query.');
    return;
  }
  if (argv.includes('--print-sql')) { console.log(sqlForSsms()); return; }
  const dryRun = argv.includes('--dry-run'), once = argv.includes('--once');
  const config = loadPromotionConfig(getEnv, { requireSupabase: !dryRun });
  // พิมพ์ SQL/help ได้ก่อน npm install โดยไม่ต้องมี credentials และไม่ต่อ DB
  const [{ default: sql }, { createClient }] = await Promise.all([import('mssql'), import('@supabase/supabase-js')]);
  const source = createSource(config, sql);
  const client = dryRun ? null : createClient(config.supabaseUrl, config.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(60_000) }) },
  });
  const failures = client && createPromotionFailureReporter(client);
  const stop = new AbortController();
  const shutdown = () => stop.abort();
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  let jobs, channel, scheduleTimer, queueTimer;
  try {
    if (client) {
      const status = checkResult(await client.from('promotion_sync').select('*').eq('id', 1).single());
      if (!status || !Object.hasOwn(status, 'request_id') || !Object.hasOwn(status, 'last_scheduled_date')) {
        throw new Error('Run the latest promotion-setup.sql in Supabase first');
      }
    }
    const syncOnce = async ({ requestId = '0', day = null } = {}) => {
      try {
        const started = Date.now();
        const { items, skipped: skippedInSql, conditions, conditionsDenied, freeItems } = await source.fetch(bangkokDate());
        const built = buildPromotionRows(items, conditions, freeItems);
        const skipped = skippedAfterShownGifts(skippedInSql, built.shownGifts, built.infoOnly); // โปรแถมที่ขึ้นหน้าเว็บ (การ์ดข้อมูล 11/1/1 · 11/2/1 หรือข้อยกเว้นใน SHOWN_GIFT_COMBOS) ไม่ใช่โปรที่ข้ามแล้ว
        if (dryRun) {
          console.log(describeDryRun({ ...built, skipped, conditionsDenied }, promotionHash(built.rows, skipped))); // built มี samples ติดมาด้วย
        } else {
          const { changed } = await pushPromotionSnapshot(client, built.rows, skipped, requestId);
          log(`${day ? `08:05 ${day}` : requestId !== '0' ? `Admin request ${requestId}` : '--once'} — ${changed ? 'Snapshot compared/applied' : 'Unchanged; no rows sent'}: ${built.rows.length} rows (${built.stats.priced} with promo price), ${skipped} promotions skipped (${((Date.now() - started) / 1000).toFixed(2)}s)`);
          if (built.shownGifts.length) log(`Gift promotions shown (value-based, user-approved exception): ${built.shownGifts.map(gift => `${gift.name} [${gift.combo}] x = ${gift.amount} (${gift.rows} rows, ${gift.priced} with promo price)`).join(' · ')}`);
          if (built.infoOnly.length) log(`Info-only promotions (cards shown, labels not printable — combo ${INFO_ONLY_PROMOTION_COMBOS.map(combo => `${combo.wizard}/${combo.condition}/${combo.discount}`).join(' · ')}; rows sent without promo price/text): ${built.infoOnly.map(promo => `${promo.name} [${promo.combo}] (${promo.rows} rows${promo.freeItems?.length ? `, ${promo.freeItems.length} free items` : ''})`).join(' · ')}`);
          if (built.gifts.length) log(`Gift promotions not shown as labels (promotions with free items):${built.gifts.map(gift => `${gift.name} (${gift.rows} rows)`).join(' · ')}`);
          if (conditionsDenied) log(`⚠️ PROCONDITIONVALUE: ยังไม่มีสิทธิ์ SELECT — ข้ามจำนวนที่เงื่อนไขกำหนด (บรรทัดเงื่อนไขที่มีจำนวนเงินไม่ขึ้น${SHOWN_GIFT_COMBOS.length ? ' และโปรแถมที่ขึ้นเพราะอ่านจำนวนเงินได้ยังถูกตัด' : ''}) · รัน GRANT SELECT ON dbo.PROCONDITIONVALUE TO web_readonly; ตาม docs/mssql-readonly-grants.md`);
          if (built.stats.merged) log(`Merged ${built.stats.merged} duplicate (promotion, item, unit) rows`);
          if (built.stats.invalidPrice) log(`Promo price unusable for ${built.stats.invalidPrice} rows (level ${PROMO_PRICE_LEVEL} formula unreadable, no level ${BASE_PRICE_LEVEL} base price, or result <= 0) — rows kept without a price`);
        }
      } catch (err) {
        log(`${err.name ?? 'Error'}${err.code ? ` ${err.code}` : ''}: ${err.message}`);
        if (dryRun) throw err;
        // ข้อความที่เว็บเห็นเป็นข้อความสั้นของเราเอง — ห้ามส่งข้อความดิบของ driver (มีชื่อเครื่อง/IP ใน LAN) ขึ้นตารางที่ anon อ่านได้
        const message = err.name === 'SupabaseError'
          ? 'บันทึกข้อมูลโปรโมชั่นไม่สำเร็จ ดู log ที่เครื่อง Agent'
          : 'อ่านข้อมูลโปรโมชั่นจาก MSSQL ไม่สำเร็จ ดู log ที่เครื่อง Agent';
        try {
          await failures.report(requestId, message);
        } catch { log('Could not save Agent error status'); }
        if (once) process.exitCode = 1;
      }
    };
    log(`Promotion Agent started (${dryRun ? 'dry-run' : once ? 'once' : '08:05 Asia/Bangkok + Admin request; no interval SELECT'})`);
    if (dryRun || once) { await syncOnce(); return; }

    jobs = createPromotionJobs({
      claimDaily: async day => checkResult(await client.rpc('claim_promotion_scheduled_run', { p_run_date: day })),
      syncOnce,
    });
    let reading = false;
    const checkQueue = async () => {
      if (reading || stop.signal.aborted) return;
      reading = true;
      try {
        await failures.flush();
        const status = checkResult(await client.from('promotion_sync').select('request_id,completed_request_id').eq('id', 1).single());
        void jobs.observe(status).catch(err => log(`Request: ${err.message}`));
      } catch (err) { log(`Could not read Supabase request queue: ${err.message}`); }
      finally { reading = false; }
    };
    channel = client.channel('promotion-agent-requests')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'promotion_sync', filter: 'id=eq.1' },
        payload => { if (!stop.signal.aborted) void jobs.observe(payload.new).catch(err => log(`Request: ${err.message}`)); })
      .subscribe(state => { if (state === 'SUBSCRIBED') void checkQueue(); });
    const tick = () => { void jobs.tick().catch(err => log(`Daily schedule: ${err.message}`)); };
    // timer เหล่านี้ดูแค่นาฬิกา/คิวใน Supabase — ไม่ SELECT MSSQL เว้นแต่ถึง 08:05 และจองรอบสำเร็จ หรือมีคำขอ Admin ค้างอยู่
    // คิว 30 วินาที (Price ใช้ 10) เป็นแค่ตัวเก็บตกเมื่อ Realtime หลุด · คำขอ Admin ปกติมาถึงทันทีทาง Realtime
    scheduleTimer = setInterval(tick, 1000);
    queueTimer = setInterval(() => { void checkQueue(); }, 30_000);
    tick();
    await checkQueue();
    if (!stop.signal.aborted) await new Promise(resolveStop => stop.signal.addEventListener('abort', resolveStop, { once: true }));
  } finally {
    clearInterval(scheduleTimer);
    clearInterval(queueTimer);
    if (channel) await client.removeChannel(channel);
    if (jobs) await jobs.stop();
    process.removeListener('SIGINT', shutdown);
    process.removeListener('SIGTERM', shutdown);
    await source.close();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(err => { log(`Promotion Agent stopped: ${err.message}`); process.exitCode = 1; });
}
