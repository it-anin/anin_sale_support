import type { SupabaseClient } from '@supabase/supabase-js';
import type { PromotionFreeItem, PromotionItem } from './promotionRows';

/** คอลัมน์ของ view v_promotion_items ที่หน้า Promotion ใช้ (ระบุชื่อเอง ไม่ใช้ select('*') — payload เล็กและชัดเจน) */
const BASE_COLUMNS = [
  'sys_promotion_id', 'sys_item_id', 'sys_unit_id', 'promo_code', 'promo_name', 'beg_date', 'end_date',
  'wizard_id', 'result_type', 'priority_no', 'sku', 'item_name', 'unit', 'buy_qty', 'free_qty', 'limit_qty',
  'promo_price', 'promo_text', 'every_day', 'all_branch', 'all_member', 'notify_at', 'barcode', 'price',
];
/** ตัวเลือกของโปรสำหรับบรรทัด "เงื่อนไข" บนการ์ด (เพิ่ม 2026-12-02) — view ใน Supabase มีคอลัมน์นี้ต่อเมื่อรัน promotion-setup.sql ฉบับใหม่แล้ว */
const OPTION_COLUMNS = ['opt_condition_value', 'opt_discount_item'];
/** จำนวนที่เงื่อนไขกำหนด ("ทุกๆ x บาท" — เพิ่มทีหลังตัวเลือกของโปรในวันเดียวกัน จึงแยกเป็นอีกชั้นเพื่อให้ถอยกลับทีละชั้นได้) */
const AMOUNT_COLUMNS = ['condition_amount'];
/** รายการสินค้าแถม (เพิ่มหลัง condition_amount — ถอยกลับได้เมื่อเว็บ deploy ก่อนรัน promotion-setup.sql รอบที่มี free_items) */
const FREE_ITEM_COLUMNS = ['free_items'];

export const PROMOTION_COLUMNS = [...BASE_COLUMNS, ...OPTION_COLUMNS, ...AMOUNT_COLUMNS, ...FREE_ITEM_COLUMNS].join(',');
/** ชุดคอลัมน์ก่อนมี free_items — view ที่รัน SQL ถึงขั้น condition_amount แล้วแต่ยังไม่มี free_items */
export const PROMOTION_COLUMNS_WITHOUT_FREE_ITEMS = [...BASE_COLUMNS, ...OPTION_COLUMNS, ...AMOUNT_COLUMNS].join(',');
/** ชุดคอลัมน์ที่มีตัวเลือกของโปรแต่ยังไม่มีจำนวนที่เงื่อนไขกำหนด — view ที่รัน SQL รอบแรกแล้วแต่ยังไม่รันรอบที่สอง (บรรทัด "ได้ส่วนลดทุกชิ้น" ต้องไม่หายในช่วงนั้น) */
export const PROMOTION_COLUMNS_WITHOUT_AMOUNT = [...BASE_COLUMNS, ...OPTION_COLUMNS].join(',');
/** ชุดคอลัมน์ก่อนมีตัวเลือกของโปร — ใช้ถอยกลับเมื่อ view ยังเป็นรุ่นเก่า (เว็บ deploy ก่อนรัน SQL) หน้าจะทำงานต่อได้ แค่ไม่มีบรรทัดเงื่อนไข */
export const PROMOTION_COLUMNS_WITHOUT_OPTIONS = BASE_COLUMNS.join(',');
/** ลองจากชุดเต็มไปชุดเดิม ทีละชั้น — ชั้นสุดท้ายคือชุดเดิมของหน้านี้ (ล้มที่ชั้นนั้นคือล้มจริง) */
const COLUMN_TIERS = [
  PROMOTION_COLUMNS,
  PROMOTION_COLUMNS_WITHOUT_FREE_ITEMS,
  PROMOTION_COLUMNS_WITHOUT_AMOUNT,
  PROMOTION_COLUMNS_WITHOUT_OPTIONS,
];

/** Supabase คืนสูงสุด 1,000 แถวต่อคำขอ — ต้องแบ่งหน้าเอง ไม่งั้นโปรที่มีสินค้าเกิน 1,000 แถวหายเงียบ ๆ */
export const PROMOTION_PAGE_SIZE = 1000;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const numOrNull = (value: unknown): number | null => {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const textOrNull = (value: unknown): string | null => {
  const text = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  return text === '' ? null : text;
};
const flagOrNull = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);
const normalizeFreeItems = (value: unknown): PromotionFreeItem[] | null => {
  if (!Array.isArray(value) || value.length === 0) return null;
  const items: PromotionFreeItem[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const raw = entry as Record<string, unknown>;
    const sku = textOrNull(raw.sku);
    const name = textOrNull(raw.name);
    if (!sku && !name) continue;
    const rawQty = numOrNull(raw.qty);
    items.push({
      sku,
      name,
      unit: textOrNull(raw.unit),
      qty: rawQty !== null && rawQty > 0 ? rawQty : null,
    });
  }
  return items.length > 0 ? items : null;
};

/** แถวดิบจาก PostgREST → PromotionItem · แถวที่ไม่มีรหัสโปร/สินค้า/SKU/วันที่ = ข้าม (ไม่ throw ทั้งหน้า) */
export function normalizePromotionItem(raw: Record<string, unknown>): PromotionItem | null {
  const sysPromotionId = numOrNull(raw.sys_promotion_id), sysItemId = numOrNull(raw.sys_item_id);
  const sku = textOrNull(raw.sku);
  const begDate = typeof raw.beg_date === 'string' ? raw.beg_date.slice(0, 10) : '';
  const endDate = typeof raw.end_date === 'string' ? raw.end_date.slice(0, 10) : '';
  if (sysPromotionId == null || sysItemId == null || !sku || !DATE_RE.test(begDate) || !DATE_RE.test(endDate)) return null;
  return {
    sys_promotion_id: sysPromotionId,
    sys_item_id: sysItemId,
    sys_unit_id: numOrNull(raw.sys_unit_id) ?? 0,
    promo_code: textOrNull(raw.promo_code),
    promo_name: textOrNull(raw.promo_name),
    beg_date: begDate,
    end_date: endDate,
    wizard_id: numOrNull(raw.wizard_id),
    result_type: textOrNull(raw.result_type),
    priority_no: numOrNull(raw.priority_no),
    opt_condition_value: numOrNull(raw.opt_condition_value),
    opt_discount_item: numOrNull(raw.opt_discount_item),
    condition_amount: numOrNull(raw.condition_amount),
    free_items: normalizeFreeItems(raw.free_items),
    sku,
    item_name: textOrNull(raw.item_name),
    unit: textOrNull(raw.unit),
    buy_qty: numOrNull(raw.buy_qty),
    free_qty: numOrNull(raw.free_qty),
    limit_qty: numOrNull(raw.limit_qty),
    promo_price: numOrNull(raw.promo_price),
    promo_text: textOrNull(raw.promo_text),
    every_day: flagOrNull(raw.every_day),
    all_branch: flagOrNull(raw.all_branch),
    all_member: flagOrNull(raw.all_member),
    notify_at: typeof raw.notify_at === 'string' ? raw.notify_at : '',
    barcode: textOrNull(raw.barcode),
    price: numOrNull(raw.price),
  };
}

/** PostgREST ตอบ 42703 (undefined_column) เมื่อ select คอลัมน์ที่ view ยังไม่มี — เกิดเมื่อเว็บ deploy ก่อนที่ผู้ดูแลจะรัน promotion-setup.sql ฉบับใหม่ */
class MissingOptionColumnsError extends Error {}
const isMissingColumn = (error: { code?: string; message?: string }): boolean =>
  error.code === '42703' || /opt_condition_value|opt_discount_item|condition_amount|free_items/.test(error.message ?? '');

async function fetchAllItems(client: SupabaseClient, today: string, columns: string, tolerateMissingOptions: boolean): Promise<PromotionItem[]> {
  const byKey = new Map<string, PromotionItem>();
  for (let from = 0; ; from += PROMOTION_PAGE_SIZE) {
    const { data, error } = await client
      .from('v_promotion_items')
      .select(columns)
      .gte('end_date', today)
      .order('priority_no', { ascending: true, nullsFirst: false })
      .order('sys_promotion_id', { ascending: true })
      .order('sku', { ascending: true })
      .order('sys_item_id', { ascending: true })
      .order('sys_unit_id', { ascending: true })
      .range(from, from + PROMOTION_PAGE_SIZE - 1);
    if (error) {
      if (tolerateMissingOptions && isMissingColumn(error)) throw new MissingOptionColumnsError(error.message);
      throw new Error(`โหลดรายการโปรโมชั่นไม่สำเร็จ: ${error.message}`);
    }
    const page = (data ?? []) as unknown as Record<string, unknown>[];
    for (const raw of page) {
      const item = normalizePromotionItem(raw);
      if (!item) continue;
      byKey.set(`${item.sys_promotion_id}:${item.sys_item_id}:${item.sys_unit_id}`, item);
    }
    if (page.length < PROMOTION_PAGE_SIZE) break;
  }
  return [...byKey.values()];
}

/**
 * โหลดทุกแถวที่ยังไม่หมดอายุ (end_date ≥ วันนี้ รวมโปรที่ยังไม่เริ่ม) — เว็บกรองช่วงวันเอง จึงข้ามเที่ยงคืนได้โดยไม่ดึงใหม่
 *
 * ลำดับต้อง "ไม่ซ้ำ" ทุกแถว (priority_no → รหัสโปร → SKU → สินค้า → หน่วย): ถ้าเรียงด้วยคอลัมน์ที่ค่าซ้ำได้
 * แถวที่ค่าเท่ากันอาจสลับที่ระหว่างหน้า ทำให้บางแถวซ้ำและบางแถวหายเมื่อแบ่งหน้าด้วย range()
 * ถ้า Agent ซิงค์ระหว่างโหลด ข้อมูลอาจเหลื่อมระหว่างหน้า — ซิงค์นั้นเพิ่ม data_version ทำให้หน้าโหลดใหม่เองอีกรอบ
 * ซ้ำกันที่เหลือ (ถ้ามี) ตัดทิ้งด้วยคีย์ เพื่อไม่ให้ React ได้ key ซ้ำ
 *
 * view ยังไม่มีคอลัมน์ใหม่ (ยังไม่รัน promotion-setup.sql ฉบับล่าสุด) → ถอยกลับทีละชั้น: เต็ม → ไม่มีจำนวนที่เงื่อนไขกำหนด → ชุดเดิม
 * ไม่ทำให้หน้าพังทั้งหน้า (ผู้ใช้ได้รายการโปรครบ แค่ขาดบรรทัดเงื่อนไขบางแบบ) · ไม่จำผลข้ามการโหลด — รัน SQL แล้วโหลดหน้าใหม่ก็ได้คอลัมน์ครบเอง
 */
export async function loadPromotionItems(client: SupabaseClient, today: string): Promise<PromotionItem[]> {
  for (let tier = 0; tier < COLUMN_TIERS.length; tier++) {
    const last = tier === COLUMN_TIERS.length - 1;
    try {
      return await fetchAllItems(client, today, COLUMN_TIERS[tier], !last);
    } catch (error) {
      if (!(error instanceof MissingOptionColumnsError)) throw error;
    }
  }
  throw new Error('โหลดรายการโปรโมชั่นไม่สำเร็จ'); // ไม่ถึงที่นี่: ชั้นสุดท้ายไม่ throw MissingOptionColumnsError
}
