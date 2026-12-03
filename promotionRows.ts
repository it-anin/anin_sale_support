/**
 * ตรรกะบริสุทธิ์ของหน้า Promotion (เพิ่ม 2026-12-01) — ช่วงวัน, จัดกลุ่ม, ค้นหา, รูปแบบราคา/วันที่, ตะกร้าป้าย
 *
 * ไฟล์นี้ต้องไม่ import อะไร: เทสต์โหลดผ่าน esbuild เป็น data: URL (แบบเดียวกับ priceSyncHealth.ts)
 *
 * ⚠️ "วันนี้" ทุกที่ = วันที่เวลาไทย (UTC+7) ไม่ใช่วันของเครื่องผู้ใช้ — โปรหมดตอนเที่ยงคืนเวลาไทย
 *    (beg_date/end_date เป็นวันที่ล้วนไม่มีเวลา เทียบเป็นข้อความ YYYY-MM-DD ได้ตรง ๆ)
 */

/** 1 แถวของ view v_promotion_items = โปร × สินค้า × หน่วย (ราคาปกติ/บาร์โค้ดมาจาก products ผ่าน view) */
export interface PromotionItem {
  sys_promotion_id: number;
  sys_item_id: number;
  sys_unit_id: number;
  promo_code: string | null;
  promo_name: string | null;
  beg_date: string;
  end_date: string;
  wizard_id: number | null;
  result_type: string | null;
  priority_no: number | null;
  /** ตัวเลือกของโปรใน ProMaxx (PROMOTION.OPTCONDITIONVALUE / OPTPRODISCITEM) — เลขดิบ แปลงเป็นบรรทัด "เงื่อนไข" ด้วย describeCondition() · NULL = ยังไม่ได้ซิงค์ค่านี้ */
  opt_condition_value: number | null;
  opt_discount_item: number | null;
  /** จำนวนที่เงื่อนไขของโปรกำหนด (PROCONDITIONVALUE.VALUEA) — x ของ "ทุกๆ x บาท" · หน่วยตามรูปแบบโปร (11–13 = บาท) · NULL = ยังไม่มี/ไม่มีสิทธิ์อ่าน/โปรหลายช่วง */
  condition_amount: number | null;
  sku: string;
  item_name: string | null;
  unit: string | null;
  buy_qty: number | null;
  free_qty: number | null;
  limit_qty: number | null;
  promo_price: number | null;
  promo_text: string | null;
  every_day: boolean | null;
  all_branch: boolean | null;
  all_member: boolean | null;
  notify_at: string;
  barcode: string | null;
  price: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

/** วันที่ (YYYY-MM-DD) ตามเวลาไทย */
export function bangkokToday(now: number | Date = Date.now()): string {
  const ms = typeof now === 'number' ? now : now.getTime();
  return new Date(ms + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
}

/** อยู่ในช่วงโปรหรือไม่ — นับทั้งวันเริ่มและวันสิ้นสุด (สิ้นสุด 31 ธ.ค. = ยังแสดงตลอดวันที่ 31 หายตอน 00:00 ของ 1 ม.ค.) */
export function isInRange(item: { beg_date: string; end_date: string }, today: string): boolean {
  return item.beg_date <= today && today <= item.end_date;
}

/** ใหม่ = เวลา notify_at ของแถวมาหลังจากที่โปรไฟล์นี้กดรับทราบครั้งล่าสุด (seenMs = 0 ถ้าไม่เคยกด) */
export function isNewItem(item: { notify_at: string }, seenMs: number): boolean {
  const notified = Date.parse(item.notify_at);
  return Number.isFinite(notified) && notified > seenMs;
}

export const promotionKey = (item: Pick<PromotionItem, 'sys_promotion_id' | 'sys_item_id' | 'sys_unit_id'>): string =>
  `${item.sys_promotion_id}:${item.sys_item_id}:${item.sys_unit_id}`;

function parseDay(value: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const y = Number(match[1]), m = Number(match[2]), d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { y, m, d };
}

/** จำนวนวันที่เหลือหลังวันนี้ (0 = วันนี้เป็นวันสุดท้าย) · วันที่ผิดรูป → null */
export function daysLeft(endDate: string, today: string): number | null {
  const end = parseDay(endDate), now = parseDay(today);
  if (!end || !now) return null;
  return Math.round((Date.UTC(end.y, end.m - 1, end.d) - Date.UTC(now.y, now.m - 1, now.d)) / DAY_MS);
}

export function describeDaysLeft(days: number | null): string {
  if (days === null) return '';
  if (days <= 0) return 'สิ้นสุดวันนี้';
  return `เหลือ ${days} วัน`;
}

const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const beYear2 = (y: number) => String((y + 543) % 100).padStart(2, '0');

/**
 * ช่วงวันของโปรบนป้าย/หัวกลุ่ม (พ.ศ. 2 หลัก) — ย่อให้สั้นที่สุดเท่าที่ไม่กำกวม
 * 1–15 ธ.ค. 69 · 20 ธ.ค. – 10 ม.ค. 70 → "20 ธ.ค. 69 – 10 ม.ค. 70" · วันเดียว "1 ธ.ค. 69"
 */
export function formatPromoRange(beg: string, end: string): string {
  const b = parseDay(beg), e = parseDay(end);
  if (!b || !e) return `${beg} – ${end}`;
  const bm = THAI_MONTHS[b.m - 1], em = THAI_MONTHS[e.m - 1];
  if (b.y === e.y && b.m === e.m) {
    return b.d === e.d ? `${b.d} ${bm} ${beYear2(b.y)}` : `${b.d}–${e.d} ${bm} ${beYear2(b.y)}`;
  }
  if (b.y === e.y) return `${b.d} ${bm} – ${e.d} ${em} ${beYear2(b.y)}`;
  return `${b.d} ${bm} ${beYear2(b.y)} – ${e.d} ${em} ${beYear2(e.y)}`;
}

/**
 * รูปแบบราคาเป็นบาท: ทศนิยมแสดงเฉพาะเมื่อไม่ใช่ .00 (15 → "15", 1099.75 → "1,099.75")
 * ⚠️ ไม่ใช้ Math.floor แบบป้ายราคาหน้า Price — ราคาโปรมีสตางค์ได้ (49.50 ตัดเป็น 49 = ป้ายผิด)
 */
export function formatMoney(value: number): { int: string; dec: string; text: string } {
  const [rawInt, rawDec] = Number(value).toFixed(2).split('.');
  const int = Number(rawInt).toLocaleString('en-US');
  const dec = rawDec === '00' ? '' : `.${rawDec}`;
  return { int, dec, text: `${int}${dec}` };
}

// รูปแบบโปรที่รายงาน R17.101/R17.103 ถอดรหัสได้ (PROWIZARDID) — ที่เหลือแสดงเป็น "รูปแบบ N"
const WIZARD_NAMES: Record<number, string> = {
  11: 'ซื้อสินค้า ครบมูลค่า',
  12: 'ซื้อสินค้า ครบมูลค่า ตามช่วง',
  13: 'ซื้อสินค้า ครบมูลค่า ตาม Item',
  21: 'ซื้อสินค้า หลายชิ้น ครบจำนวนรวม',
  22: 'ซื้อสินค้า หลายชิ้น ครบจำนวนรวม ตามช่วง',
  23: 'ซื้อสินค้า ครบจำนวน ตาม Item',
};
export function wizardName(id: number | null | undefined): string {
  if (id == null) return '';
  return WIZARD_NAMES[id] ?? `รูปแบบ ${id}`;
}

/**
 * ข้อความ "เงื่อนไข" ของโปร — บรรทัดใต้ชื่อรูปแบบโปรบนการ์ด (ผู้ใช้ขอ 2026-12-02 ให้ตรงกับที่ ProMaxx แสดง เช่น "ได้ส่วนลดทุกชิ้น" · ครบมูลค่าแสดงเป็น "ซื้อครบ x บาท")
 *
 * ฐานข้อมูลเก็บเป็นเลขตัวเลือก (PROMOTION.OPTCONDITIONVALUE / OPTPRODISCITEM) ไม่ใช่ข้อความ จึงต้องมีตารางแปลง
 * ⚠️ ตารางนี้มีเฉพาะ "ชุดค่า" ที่ผู้ใช้ยืนยันข้อความจากหน้าจอ ProMaxx แล้ว — จับคู่รูปแบบโปร + ตัวเลือกทั้งสองค่าพร้อมกัน
 *    ไม่เดาความหมายของเลขแต่ละตัวแยกกัน (ยังไม่รู้ว่าเลขไหนคุมข้อความไหน) · ชุดที่ยังไม่อยู่ในตาราง = ไม่แสดงบรรทัดนี้
 *    (ไม่แสดงเลขดิบ ไม่เดา — ข้อความผิดบนการ์ดแย่กว่าไม่มีข้อความ)
 * ข้อความที่มี {amount} = ต้องมีจำนวนที่เงื่อนไขกำหนด (condition_amount ← PROCONDITIONVALUE.VALUEA) · ไม่มีจำนวน = ไม่แสดงเลย ไม่แสดง "ทุกๆ  บาท"
 * เพิ่มข้อความ: เพิ่มแถวในตารางนี้ + บันทึกที่มา/วันที่ใน docs/promotion.md · ดูชุดค่าที่มีในร้านจริงด้วย node promotion-agent.mjs --dry-run
 */
interface ConditionRule { wizard: number; condition: number; discount: number; text: string }
const CONDITION_AMOUNT_SLOT = '{amount}';
const CONDITION_RULES: readonly ConditionRule[] = [
  // โปร "1-31 DEC 2026" (รูปแบบ 21 ซื้อสินค้า หลายชิ้น ครบจำนวนรวม) — ผู้ใช้ยืนยัน 2026-12-02 · ชุดค่าของโปรนี้ = 21/3/4 (ผล SSMS ใน docs/promotion.md) · โปรรายเดือนทั้ง 7 โปรใช้ชุดนี้ร่วมกัน
  { wizard: 21, condition: 3, discount: 4, text: 'ได้ส่วนลดทุกชิ้น' },
  // โปรรูปแบบ 11 "ซื้อสินค้า ครบมูลค่า" ตัวเลือก 2/1 — ProMaxx เรียกเงื่อนไขนี้ว่า "ทุกๆ x บาท" (ผู้ใช้ยืนยัน 2026-12-02 จากโปร `BMSs 490 free S00159`)
  // ข้อความบนการ์ดใช้ "ซื้อครบ x บาท" ตามตัวอย่างที่ผู้ใช้สั่ง (2026-12-02 เย็น: "แสดงมูลค่าเช่น ซื้อครบ 490 บาท") — อยากได้ตรงกับ ProMaxx เป๊ะให้เปลี่ยนเป็น `ทุกๆ ${CONDITION_AMOUNT_SLOT} บาท` (แก้ที่นี่ที่เดียว + เทส)
  // x = PROCONDITIONVALUE.VALUEA ของโปรนั้น: 306 = 490 · 294 = 890 · 285 = 1490 · 296 = 999 (ตรงกับตัวเลขในชื่อโปรทุกตัว — ผล SSMS 6.6)
  // โปรแถมชุดนี้ Agent ไม่ตัดแล้ว (ข้อยกเว้นของ "โปรแถมไม่ทำป้าย" — promotion-agent.mjs isShownGiftPromotion) จึงมีการ์ดขึ้นหน้านี้ด้วย
  { wizard: 11, condition: 2, discount: 1, text: `ซื้อครบ ${CONDITION_AMOUNT_SLOT} บาท` },
  // โปรรูปแบบ 11 "ซื้อสินค้า ครบมูลค่า" ตัวเลือก 1/1 — ข้อความจริงใน ProMaxx = "ลดเฉพาะ X บาทแรก" (ผู้ใช้ส่งภาพหน้าจอโปร `200776 MYBACIN` 2026-12-02 ค่ำ:
  // ช่อง "เงื่อนไข" = ลดเฉพาะ X บาทแรก · ช่อง "มูลค่า" = 65.00 บาท = PROCONDITIONVALUE.VALUEA) — ใช้คำของ ProMaxx ตรง ๆ
  // (เคยเดาว่าชุดนี้ = "ครบ x บาท" แต่เดาผิด — ห้ามเดาข้อความของชุดที่ผู้ใช้ยังไม่ยืนยัน) · โปรแถมชุดนี้ Agent ไม่ตัดแล้วเช่นกัน (SHOWN_GIFT_COMBOS)
  { wizard: 11, condition: 1, discount: 1, text: `ลดเฉพาะ ${CONDITION_AMOUNT_SLOT} บาทแรก` },
];

export function describeCondition(
  wizardId: number | null | undefined,
  optCondition: number | null | undefined,
  optDiscount: number | null | undefined,
  amount?: number | null,
): string {
  if (wizardId == null || optCondition == null || optDiscount == null) return '';
  const rule = CONDITION_RULES.find(candidate => candidate.wizard === wizardId && candidate.condition === optCondition && candidate.discount === optDiscount);
  if (!rule) return '';
  if (!rule.text.includes(CONDITION_AMOUNT_SLOT)) return rule.text;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return '';
  return rule.text.replace(CONDITION_AMOUNT_SLOT, formatMoney(amount).text);
}

// ── ข้อความแบนเนอร์ "ตรวจโปรโมชั่นล้มเหลว" (ตัดสินด้วย evaluatePriceSync ใน priceSyncHealth.ts — ใช้ชนิดโครงเดียวกัน) ──
export interface PromotionSyncProblemLike { kind: 'error' | 'stale'; since: string | null }

function formatThaiTime(iso: string): string {
  return new Date(iso).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' });
}
function elapsedText(ms: number): string {
  const days = Math.floor(ms / DAY_MS);
  if (days >= 1) return `${days} วัน`;
  return `${Math.max(1, Math.floor(ms / (60 * 60 * 1000)))} ชั่วโมง`;
}

/** รายละเอียดสำหรับ tooltip ของแถบเตือน — ตัวแถบเองแสดงแค่ข้อความสั้น */
export function describePromotionProblem(problem: PromotionSyncProblemLike, now: number = Date.now()): string {
  const advice = 'ข้อมูลโปรโมชั่นที่เห็นอาจไม่ใช่ล่าสุด · แจ้งผู้ดูแลระบบ';
  if (problem.kind === 'error') {
    const when = problem.since && Number.isFinite(Date.parse(problem.since)) ? ` (${formatThaiTime(problem.since)})` : '';
    return `รอบตรวจโปรโมชั่นล่าสุดล้มเหลว${when} — ${advice}`;
  }
  const checked = Date.parse(problem.since ?? '');
  if (!Number.isFinite(checked)) return `ยังไม่เคยตรวจโปรโมชั่นสำเร็จ — ${advice}`;
  return `ไม่ได้ตรวจโปรโมชั่นมาแล้ว ${elapsedText(now - checked)} (ตรวจสำเร็จล่าสุด ${formatThaiTime(problem.since as string)}) — ${advice}`;
}

export type PromoValue =
  | { kind: 'price'; price: number }
  | { kind: 'text'; text: string }
  | { kind: 'none' };

/** สิ่งที่ลงช่อง Promotion และป้าย — ราคามาก่อนข้อความ · ไม่มีทั้งคู่ = ปริ้นไม่ได้ (ห้ามปล่อยป้ายว่าง) */
export function promoValue(item: Pick<PromotionItem, 'promo_price' | 'promo_text'>): PromoValue {
  if (typeof item.promo_price === 'number' && Number.isFinite(item.promo_price)) return { kind: 'price', price: item.promo_price };
  const text = (item.promo_text ?? '').trim();
  return text ? { kind: 'text', text } : { kind: 'none' };
}

export const canPrint = (item: Pick<PromotionItem, 'promo_price' | 'promo_text'>): boolean => promoValue(item).kind !== 'none';

export interface PromotionWarning {
  code: 'price-not-lower' | 'no-barcode' | 'no-price' | 'no-unit' | 'not-all-branch' | 'not-every-day' | 'not-all-member';
  /** warn = ควรตรวจก่อนพิมพ์ · info = ข้อมูลประกอบ */
  level: 'warn' | 'info';
  text: string;
}

export function itemWarnings(item: PromotionItem): PromotionWarning[] {
  const out: PromotionWarning[] = [];
  const promo = promoValue(item);
  if (promo.kind === 'price' && item.price != null && promo.price >= item.price) {
    out.push({ code: 'price-not-lower', level: 'warn', text: 'ราคาโปรไม่ต่ำกว่าราคาปกติ — ตรวจสอบก่อนพิมพ์' });
  }
  if (!item.barcode) out.push({ code: 'no-barcode', level: 'warn', text: 'ไม่พบบาร์โค้ดของสินค้า/หน่วยนี้ในตารางสินค้า — ป้ายจะไม่มีบาร์โค้ด' });
  if (item.price == null) out.push({ code: 'no-price', level: 'warn', text: 'ไม่พบราคาปกติในตารางสินค้า — ป้ายจะไม่มีราคาขีดฆ่า' });
  if (item.sys_unit_id === 0) out.push({ code: 'no-unit', level: 'info', text: 'โปรนี้ไม่ระบุหน่วยสินค้า' });
  if (item.all_branch === false) out.push({ code: 'not-all-branch', level: 'info', text: 'โปรนี้ใช้เฉพาะบางสาขา' });
  if (item.every_day === false) out.push({ code: 'not-every-day', level: 'info', text: 'โปรนี้ใช้เฉพาะบางวันของสัปดาห์' });
  if (item.all_member === false) out.push({ code: 'not-all-member', level: 'info', text: 'โปรนี้เฉพาะสมาชิกบางกลุ่ม' });
  return out;
}

/** ข้อเท็จจริงจาก ProMaxx ที่ใช้อธิบายแถวที่ยังไม่มีราคา/ข้อความโปร (ไม่ใช่ข้อความที่พิมพ์ได้) */
export function describeFacts(item: Pick<PromotionItem, 'buy_qty' | 'free_qty' | 'limit_qty'>): string {
  const parts: string[] = [];
  if (item.buy_qty != null) parts.push(`จำนวนที่ต้องซื้อ ${item.buy_qty}`);
  if (item.free_qty != null) parts.push(`จำนวนแถม ${item.free_qty}`);
  if (item.limit_qty != null) parts.push(`จำกัด ${item.limit_qty}`);
  return parts.join(' · ');
}

/** ค้นหาแบบทุกคำต้องเจอ (ไม่สนตัวพิมพ์) ใน SKU / ชื่อ / หน่วย / ชื่อ-รหัสโปร / บาร์โค้ด */
export function matchesQuery(item: PromotionItem, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = [item.sku, item.item_name, item.unit, item.promo_name, item.promo_code, item.barcode]
    .map(value => (value ?? '').toLowerCase()).join(' ');
  return tokens.every(token => haystack.includes(token));
}

export interface PromotionGroup {
  id: number;
  code: string | null;
  name: string | null;
  wizardId: number | null;
  /** บรรทัดเงื่อนไขใต้ชื่อรูปแบบโปร (describeCondition) · ว่าง = ยังไม่มีข้อความที่ยืนยันสำหรับชุดตัวเลือกของโปรนี้ */
  condition: string;
  begDate: string;
  endDate: string;
  priority: number | null;
  rows: PromotionItem[];
  newCount: number;
  /** แถวของโปรนี้ที่อยู่ในช่วงวัน+ตรงคำค้น แต่ถูกซ่อนเพราะไม่มีราคาโปร/ข้อความโปร (เมื่อ includeUnpriced = false) */
  hiddenCount: number;
}

export interface GroupOptions {
  /** false = ซ่อนแถวที่ปริ้นไม่ได้ (ไม่มีราคาโปรและข้อความโปร) แล้วนับไว้ใน hiddenCount · ค่าเริ่มต้น true (แสดงทุกแถว) */
  includeUnpriced?: boolean;
}

const compareNullsLast = (a: number | null, b: number | null) =>
  a === b ? 0 : a == null ? 1 : b == null ? -1 : a - b;
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * เฉพาะแถวที่อยู่ในช่วงโปรวันนี้ + ตรงคำค้น แล้วจัดกลุ่มตามโปร
 * เรียงกลุ่มตามความสำคัญ (PRIORITYNO ต่ำ = มาก่อน · ไม่มีค่า = ท้ายสุด) แล้วรหัสโปร · แถวในกลุ่มเรียงตาม SKU
 * โปรที่หมดวันแล้ว (end_date < วันนี้) และโปรที่ยังไม่ถึงวันเริ่มไม่ปรากฏ — เรียกซ้ำเมื่อวันเปลี่ยนก็พอ ไม่ต้องดึงข้อมูลใหม่
 * includeUnpriced = false: ซ่อนแถวที่ไม่มีราคาโปร/ข้อความโปร (ผู้ใช้เลือก 2026-12-02 — ฝ่ายขายยืนยันว่าโปรแถมลดจริงแค่บาง SKU
 *   แต่ ProMaxx ลิสต์สินค้าที่ "นับตามเงื่อนไข" ทั้งหมด) · กลุ่มที่ไม่เหลือแถวให้เห็นเลยไม่ถูกสร้าง แต่ hiddenCount ของกลุ่มที่เหลือบอกจำนวนที่ซ่อน
 */
export function groupItems(items: PromotionItem[], today: string, query: string, seenMs: number, options: GroupOptions = {}): PromotionGroup[] {
  const includeUnpriced = options.includeUnpriced ?? true;
  const byPromotion = new Map<number, PromotionGroup>();
  const hidden = new Map<number, number>();
  for (const item of items) {
    if (!isInRange(item, today) || !matchesQuery(item, query)) continue;
    if (!includeUnpriced && !canPrint(item)) {
      hidden.set(item.sys_promotion_id, (hidden.get(item.sys_promotion_id) ?? 0) + 1);
      continue;
    }
    let group = byPromotion.get(item.sys_promotion_id);
    if (!group) {
      group = {
        id: item.sys_promotion_id, code: item.promo_code, name: item.promo_name, wizardId: item.wizard_id,
        condition: describeCondition(item.wizard_id, item.opt_condition_value, item.opt_discount_item, item.condition_amount),
        begDate: item.beg_date, endDate: item.end_date, priority: item.priority_no, rows: [], newCount: 0, hiddenCount: 0,
      };
      byPromotion.set(item.sys_promotion_id, group);
    }
    group.rows.push(item);
    // "ใหม่" นับเฉพาะแถวที่ปริ้นได้ — ตรงกับ promotion_unread_count ฝั่ง SQL (จุดแดง / "(N ใหม่)" / ป้าย NEW ต้องเล่าเรื่องเดียวกัน)
    if (canPrint(item) && isNewItem(item, seenMs)) group.newCount++;
  }
  const groups = [...byPromotion.values()];
  for (const group of groups) {
    group.rows.sort((a, b) => compareText(a.sku, b.sku) || a.sys_item_id - b.sys_item_id || a.sys_unit_id - b.sys_unit_id);
    group.hiddenCount = hidden.get(group.id) ?? 0;
  }
  return groups.sort((a, b) => compareNullsLast(a.priority, b.priority) || a.id - b.id);
}

export interface UnpricedCount { rows: number; promotions: number }

/**
 * แถวที่อยู่ในช่วงวันนี้ + ตรงคำค้น แต่ปริ้นไม่ได้ (ไม่มีราคาโปรและข้อความโปร) — ใช้บอกจำนวนที่ซ่อน/แสดงที่แถบเครื่องมือ
 * นับรวมโปรที่ไม่เหลือแถวให้เห็นเลยด้วย (groupItems ไม่สร้างกลุ่มให้โปรเหล่านั้น)
 */
export function countUnpriced(items: PromotionItem[], today: string, query: string): UnpricedCount {
  const promotions = new Set<number>();
  let rows = 0;
  for (const item of items) {
    if (!isInRange(item, today) || !matchesQuery(item, query) || canPrint(item)) continue;
    rows++;
    promotions.add(item.sys_promotion_id);
  }
  return { rows, promotions: promotions.size };
}

export interface PromotionSummary { promotions: number; rows: number; printable: number; fresh: number }

export function summarize(groups: PromotionGroup[]): PromotionSummary {
  let rows = 0, printable = 0, fresh = 0;
  for (const group of groups) {
    rows += group.rows.length;
    fresh += group.newCount;
    for (const row of group.rows) if (canPrint(row)) printable++;
  }
  return { promotions: groups.length, rows, printable, fresh };
}

// ── ตะกร้าป้าย (เลือกหลายรายการ + จำนวนป้ายต่อแถว) ──
export interface PromotionCart {
  /** คีย์แถว (promotionKey) ที่ติ๊กไว้ */
  selected: string[];
  /** จำนวนป้ายต่อแถว (ไม่มีคีย์ = 1) */
  qty: Record<string, number>;
}

export const MAX_LABELS_PER_ROW = 99;
export const EMPTY_CART: PromotionCart = { selected: [], qty: {} };

export function normalizeQty(value: unknown): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, MAX_LABELS_PER_ROW);
}

/** อ่านค่าจาก localStorage อย่างระวัง — รูปแบบผิด/เป็นค่าอื่น = ตะกร้าว่าง ไม่ throw */
export function parseCart(raw: string | null | undefined): PromotionCart {
  if (!raw) return EMPTY_CART;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return EMPTY_CART;
    const selected = Array.isArray(data.selected) ? [...new Set<string>(data.selected.filter((key: unknown): key is string => typeof key === 'string'))] : [];
    const qty: Record<string, number> = {};
    if (data.qty && typeof data.qty === 'object') {
      for (const [key, value] of Object.entries(data.qty)) qty[key] = normalizeQty(value);
    }
    return { selected, qty };
  } catch {
    return EMPTY_CART;
  }
}

/**
 * ตัดคีย์ที่ไม่มีแถวอยู่ในช่วงโปรวันนี้แล้ว (หมดอายุ/ถูกลบ) — เรียก "หลังโหลดรายการสำเร็จเท่านั้น"
 * โหลดล้มเหลวแล้วเรียกฟังก์ชันนี้ด้วยรายการว่าง = ล้างตะกร้าของผู้ใช้ทิ้งโดยไม่มีเหตุ
 * คืนอ็อบเจ็กต์เดิมถ้าไม่มีอะไรเปลี่ยน (React จะไม่เรนเดอร์ซ้ำ)
 */
export function pruneCart(cart: PromotionCart, validKeys: ReadonlySet<string>): PromotionCart {
  const selected = cart.selected.filter(key => validKeys.has(key));
  const qtyKeys = Object.keys(cart.qty);
  const qty: Record<string, number> = {};
  for (const key of qtyKeys) if (validKeys.has(key)) qty[key] = cart.qty[key];
  if (selected.length === cart.selected.length && Object.keys(qty).length === qtyKeys.length) return cart;
  return { selected, qty };
}

/** จำนวนป้ายรวมของแถวที่ติ๊กไว้ (นับเฉพาะแถวที่ปริ้นได้) */
export function countLabels(cart: PromotionCart, rowsByKey: ReadonlyMap<string, PromotionItem>): number {
  let total = 0;
  for (const key of cart.selected) {
    const row = rowsByKey.get(key);
    if (row && canPrint(row)) total += cart.qty[key] ?? 1;
  }
  return total;
}

// ── สรุปตะกร้าข้ามโปร + พัดป้ายบนการ์ดโปร (หน้า Promotion แบบ "Card โปรโมชั่นก่อน → เลือกจากภาพป้าย" — 2026-12-02) ──

/** กระดาษ A4 แนวนอน 1 แผ่น = 30 ป้าย (6×5 — ตรงกับหน้าต่างพิมพ์ใน promotionLabel.ts/promotionPrint.ts ที่ทดสอบ PDF แล้ว) */
export const LABELS_PER_SHEET = 30;

/** จำนวนแผ่น A4 ที่ใช้พิมพ์ป้ายจำนวนนี้ (ปัดขึ้น) · 0 หรือค่าที่ไม่ใช่ตัวเลข = 0 แผ่น */
export function sheetCount(labels: number): number {
  if (!Number.isFinite(labels) || labels <= 0) return 0;
  return Math.ceil(labels / LABELS_PER_SHEET);
}

export interface CartSummary {
  /** จำนวนรายการ (แถว) ที่ติ๊กไว้และปริ้นได้ */
  items: number;
  /** จำนวนป้ายรวม (ผลรวมจำนวนป้ายของรายการเหล่านั้น) */
  labels: number;
  /** จำนวนโปรโมชั่นที่มีรายการถูกเลือก */
  promotions: number;
  /** จำนวนแผ่น A4 ที่ต้องใช้ */
  sheets: number;
}

/**
 * สรุปตะกร้าทั้งใบ (ตะกร้าจำข้ามโปร — เลือกจากหลายโปรแล้วพิมพ์รวมครั้งเดียวได้)
 * นับเฉพาะแถวที่ติ๊กและปริ้นได้ · คีย์ที่ไม่มีแถวแล้ว (หมดอายุ/หาย) ไม่นับ · labels เท่ากับ countLabels() เสมอ
 */
export function summarizeCart(cart: PromotionCart, rowsByKey: ReadonlyMap<string, PromotionItem>): CartSummary {
  let items = 0, labels = 0;
  const promotions = new Set<number>();
  for (const key of cart.selected) {
    const row = rowsByKey.get(key);
    if (!row || !canPrint(row)) continue;
    items++;
    labels += cart.qty[key] ?? 1;
    promotions.add(row.sys_promotion_id);
  }
  return { items, labels, promotions: promotions.size, sheets: sheetCount(labels) };
}

/** ที่เลือกไว้ในโปรหนึ่ง ๆ (ส่งแถวของโปรนั้นเข้ามา) — แถวที่ติ๊กและปริ้นได้เท่านั้น · ใช้บนการ์ดโปร "เลือกแล้ว N · M ป้าย" */
export function groupSelection(
  rows: readonly PromotionItem[],
  selected: ReadonlySet<string>,
  qty: Readonly<Record<string, number>>,
): { items: number; labels: number } {
  let items = 0, labels = 0;
  for (const row of rows) {
    const key = promotionKey(row);
    if (!selected.has(key) || !canPrint(row)) continue;
    items++;
    labels += qty[key] ?? 1;
  }
  return { items, labels };
}

export type FanSlot = 'left' | 'mid' | 'right';

/** ตำแหน่งป้ายในพัดบนการ์ดโปร — โชว์ได้สูงสุด 3 ใบ: 1 ใบ = กลาง · 2 ใบ = ซ้าย/ขวา · 3 ใบขึ้นไป = ซ้าย/กลาง/ขวา (ใบกลางอยู่บนสุด) */
export function fanSlots(count: number): FanSlot[] {
  const n = Math.min(Math.floor(count), 3);
  if (!(n >= 1)) return [];
  return n >= 3 ? ['left', 'mid', 'right'] : n === 2 ? ['left', 'right'] : ['mid'];
}
