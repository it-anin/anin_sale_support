import type { SupabaseClient } from '@supabase/supabase-js';
import type { PromotionItem } from './promotionRows';

/** คอลัมน์ของ view v_promotion_items ที่หน้า Promotion ใช้ (ระบุชื่อเอง ไม่ใช้ select('*') — payload เล็กและชัดเจน) */
export const PROMOTION_COLUMNS = [
  'sys_promotion_id', 'sys_item_id', 'sys_unit_id', 'promo_code', 'promo_name', 'beg_date', 'end_date',
  'wizard_id', 'result_type', 'priority_no', 'sku', 'item_name', 'unit', 'buy_qty', 'free_qty', 'limit_qty',
  'promo_price', 'promo_text', 'every_day', 'all_branch', 'all_member', 'notify_at', 'barcode', 'price',
].join(',');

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

/**
 * โหลดทุกแถวที่ยังไม่หมดอายุ (end_date ≥ วันนี้ รวมโปรที่ยังไม่เริ่ม) — เว็บกรองช่วงวันเอง จึงข้ามเที่ยงคืนได้โดยไม่ดึงใหม่
 *
 * ลำดับต้อง "ไม่ซ้ำ" ทุกแถว (priority_no → รหัสโปร → SKU → สินค้า → หน่วย): ถ้าเรียงด้วยคอลัมน์ที่ค่าซ้ำได้
 * แถวที่ค่าเท่ากันอาจสลับที่ระหว่างหน้า ทำให้บางแถวซ้ำและบางแถวหายเมื่อแบ่งหน้าด้วย range()
 * ถ้า Agent ซิงค์ระหว่างโหลด ข้อมูลอาจเหลื่อมระหว่างหน้า — ซิงค์นั้นเพิ่ม data_version ทำให้หน้าโหลดใหม่เองอีกรอบ
 * ซ้ำกันที่เหลือ (ถ้ามี) ตัดทิ้งด้วยคีย์ เพื่อไม่ให้ React ได้ key ซ้ำ
 */
export async function loadPromotionItems(client: SupabaseClient, today: string): Promise<PromotionItem[]> {
  const byKey = new Map<string, PromotionItem>();
  for (let from = 0; ; from += PROMOTION_PAGE_SIZE) {
    const { data, error } = await client
      .from('v_promotion_items')
      .select(PROMOTION_COLUMNS)
      .gte('end_date', today)
      .order('priority_no', { ascending: true, nullsFirst: false })
      .order('sys_promotion_id', { ascending: true })
      .order('sku', { ascending: true })
      .order('sys_item_id', { ascending: true })
      .order('sys_unit_id', { ascending: true })
      .range(from, from + PROMOTION_PAGE_SIZE - 1);
    if (error) throw new Error(`โหลดรายการโปรโมชั่นไม่สำเร็จ: ${error.message}`);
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
