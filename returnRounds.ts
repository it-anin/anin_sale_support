// ตรรกะบริสุทธิ์ของ "ตารางจัดสินค้า + รอบรถกลับ" (ปุ่มวงกลมที่ 3 บนราง Hero + ป๊อปอัปแจ้งเตือนรอบจัดสินค้า/รอบรถกลับ)
// ไม่ import อะไรเลย → เทสโหลดผ่าน esbuild + data: URL ได้ตรง ๆ (แบบเดียวกับ promotionRows.ts)
//
// วันที่ทุกตัวเป็นข้อความ 'YYYY-MM-DD' ปี ค.ศ. ไม่ใช้ Date ท้องถิ่นของเครื่อง:
//  - "วันนี้" = เวลาไทย (UTC+7 ไม่มีเวลาออมแสง) ไม่ใช่เวลาของเครื่องที่เปิดเว็บ — เครื่องตั้งเวลาผิดโซนก็ไม่เพี้ยน
//  - เดือน/วันธรรมดาคำนวณด้วย Date.UTC ล้วน ๆ จึงไม่ถูกเลื่อนด้วย timezone ของเบราว์เซอร์

export type DateKey = string;

/**
 * ชนิดของรอบในปฏิทิน (เพิ่ม 2026-12-08) — แต่ละชนิดเก็บคนละตาราง วันเดียวกันมีได้ทั้งสองชนิด (ชนิดละ 1 รอบ)
 *  'picking' = รอบจัดสินค้า (ตาราง picking_rounds) · 'return' = รอบรถกลับ (ตาราง return_rounds)
 * ป๊อปอัปแจ้งเตือนตอนเข้าเว็บแจ้ง "ทั้งสองชนิด" (ผู้ใช้สั่ง 2026-12-09 — เดิมแจ้งเฉพาะรอบรถกลับ): วันนี้มีชนิดไหนก็แจ้งชนิดนั้น
 * ถ้ามีทั้งสองชนิดในวันเดียวกันก็แจ้งทั้งคู่ในป๊อปอัปเดียว (ดู noticeFromRows ด้านล่าง)
 */
export type RoundKind = 'return' | 'picking';
/** ลำดับที่แสดงบนหน้าจอ = ลำดับในชื่อหน้าต่าง "ตารางจัดสินค้า + รอบรถกลับ" */
export const ROUND_KINDS: readonly RoundKind[] = ['picking', 'return'];
/** ชื่อที่ผู้ใช้เห็น — returnRoundData.ts มีสำเนาของตัวเองสำหรับข้อความ error (ไฟล์นั้น import ได้เฉพาะชนิด) เทสเทียบสองที่ให้ตรงกัน */
export const ROUND_LABELS: Readonly<Record<RoundKind, string>> = { picking: 'รอบจัดสินค้า', return: 'รอบรถกลับ' };

/** จำนวนตัวอักษรสูงสุดของหมายเหตุ — ต้องตรงกับ CHECK ใน return-round-setup.sql */
export const NOTE_MAX = 200;
/** ช่วงปีที่รับตอนพิมพ์วันที่เอง (ช่อง "ย้ายไปวันที่") — กันพิมพ์ปีไม่ครบ 4 หลักเช่น 0026 แล้วได้แถวขยะ ไม่ใช่การจำกัดวันย้อนหลัง/ล่วงหน้า */
export const MIN_YEAR = 2000;
export const MAX_YEAR = 2100;

export const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'] as const;
export const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'] as const;
/** สัปดาห์เริ่มวันอาทิตย์ (index 0) */
export const THAI_WEEKDAYS_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'] as const;
export const THAI_WEEKDAYS_FULL = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'] as const;

const pad = (n: number) => (n < 10 ? '0' : '') + n;

/** Date ที่ 00:00 UTC ของวันนั้น — ใช้ setUTCFullYear เพราะ Date.UTC(0–99, …) ถูกตีความเป็นปี 1900–1999 */
function utcDate(year: number, month: number, day: number): Date {
  const d = new Date(0);
  d.setUTCFullYear(year, month, day);
  return d;
}

/** month เป็นเลข 0–11 (เหมือน Date) */
export function dateKey(year: number, month: number, day: number): DateKey {
  return `${String(year).padStart(4, '0')}-${pad(month + 1)}-${pad(day)}`;
}

export function daysInMonth(year: number, month: number): number {
  return utcDate(year, month + 1, 0).getUTCDate();
}

/** เป็นวันที่ที่มีอยู่จริงในปฏิทินและเขียนครบรูปแบบ YYYY-MM-DD (30 ก.พ. / 13 เดือน = ไม่ผ่าน) */
export function isDateKey(value: unknown): value is DateKey {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month - 1);
}

export function parseDateKey(key: DateKey): { year: number; month: number; day: number } {
  const [year, month, day] = key.split('-').map(Number);
  return { year, month: month - 1, day };
}

/** วันนี้ตามเวลาไทย — รับเวลาปัจจุบันเป็นพารามิเตอร์เพื่อให้เทสกำหนดเองได้ */
export function bangkokToday(now: Date = new Date()): DateKey {
  const shifted = new Date(now.getTime() + 7 * 3600 * 1000);
  return dateKey(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
}

/** 0 = อาทิตย์ … 6 = เสาร์ */
export function weekday(key: DateKey): number {
  const { year, month, day } = parseDateKey(key);
  return utcDate(year, month, day).getUTCDay();
}

export function addDays(key: DateKey, days: number): DateKey {
  const { year, month, day } = parseDateKey(key);
  const d = utcDate(year, month, day);
  d.setUTCDate(d.getUTCDate() + days);
  return dateKey(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function monthShift(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + month + delta;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

/** ช่วงปิด-เปิด [from, to) สำหรับโหลดทั้งเดือน — to = วันแรกของเดือนถัดไป (ใช้ gte + lt ไม่ใช้ lte วันสิ้นเดือน) */
export function monthRange(year: number, month: number): { from: DateKey; to: DateKey } {
  const next = monthShift(year, month, 1);
  return { from: dateKey(year, month, 1), to: dateKey(next.year, next.month, 1) };
}

/** ช่องของตารางเดือน เริ่มวันอาทิตย์ · null = ช่องว่างหน้า/หลังเดือน (ความยาวหารด้วย 7 ลงตัวเสมอ) */
export function buildMonthCells(year: number, month: number): (DateKey | null)[] {
  const cells: (DateKey | null)[] = Array(weekday(dateKey(year, month, 1))).fill(null);
  for (let day = 1; day <= daysInMonth(year, month); day++) cells.push(dateKey(year, month, day));
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function monthTitle(year: number, month: number): string {
  return `${THAI_MONTHS[month]} ${year}`;
}

/** เช่น "วันอังคารที่ 8 ธันวาคม 2026" */
export function formatLongDate(key: DateKey): string {
  const { year, month, day } = parseDateKey(key);
  return `วัน${THAI_WEEKDAYS_FULL[weekday(key)]}ที่ ${day} ${THAI_MONTHS[month]} ${year}`;
}

/** เช่น "อ 8 ธ.ค." */
export function formatShortDate(key: DateKey): string {
  const { month, day } = parseDateKey(key);
  return `${THAI_WEEKDAYS_SHORT[weekday(key)]} ${day} ${THAI_MONTHS_SHORT[month]}`;
}

/** แถวจาก Supabase → แผนที่ วันที่ → หมายเหตุ (ข้ามแถวที่วันที่ไม่ใช่ YYYY-MM-DD จริง · หมายเหตุที่ไม่ใช่ข้อความ = ว่าง) */
export function indexRounds(rows: ReadonlyArray<{ round_date?: unknown; note?: unknown }> | null | undefined): Record<DateKey, string> {
  const out: Record<DateKey, string> = {};
  for (const row of rows ?? []) {
    if (isDateKey(row.round_date)) out[row.round_date] = typeof row.note === 'string' ? row.note : '';
  }
  return out;
}

export const hasRound = (rounds: Readonly<Record<DateKey, string>>, key: DateKey): boolean =>
  Object.prototype.hasOwnProperty.call(rounds, key);

/** ตัดช่องว่างหัวท้ายก่อนบันทึก — ไม่ตัดความยาวทิ้งเงียบ ๆ (เกิน 200 ให้ validateNote แจ้งเอง) */
export const cleanNote = (raw: string): string => raw.trim();

export function validateNote(note: string): string | null {
  return note.length > NOTE_MAX ? `หมายเหตุยาวเกิน ${NOTE_MAX} ตัวอักษร (ตอนนี้ ${note.length})` : null;
}

/** ตรวจวันที่ที่ผู้ใช้เลือก/พิมพ์เอง — null = ใช้ได้ */
export function checkDateInput(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') return 'เลือกวันที่ก่อน';
  if (!isDateKey(value)) return 'วันที่ไม่ถูกต้อง';
  const { year } = parseDateKey(value);
  if (year < MIN_YEAR || year > MAX_YEAR) return `ปีต้องอยู่ระหว่าง ${MIN_YEAR}–${MAX_YEAR} (ตรวจว่าพิมพ์ปีครบ 4 หลัก)`;
  return null;
}

/** วันนั้นมีรอบชนิดเดียวกันอยู่แล้ว — ตรวจเฉพาะ "ชนิดเดียวกัน" (รอบจัดสินค้ากับรอบรถกลับอยู่วันเดียวกันได้ ไม่นับเป็นซ้ำ) */
export const duplicateMessage = (key: DateKey, kind: RoundKind = 'return'): string =>
  `${formatLongDate(key)} มี${ROUND_LABELS[kind]}อยู่แล้ว — 1 วันมีได้ 1 รอบ`;

/**
 * เพิ่มรอบ: ตรวจกับ "เดือนที่โหลดอยู่" เป็นด่านแรกเพื่อบอกผู้ใช้ทันที — ตัวตัดสินจริงคือคีย์หลักใน DB (รอบที่คนอื่นเพิ่งเพิ่มก็ถูกจับด้วย 23505)
 * loaded ต้องเป็นแผนที่ของ "ชนิดเดียวกับ kind" (รอบจัดสินค้าส่งแผนที่รอบจัดสินค้า ไม่ใช่รอบรถกลับ)
 */
export function validateAdd(date: unknown, loaded: Readonly<Record<DateKey, string>>, kind: RoundKind = 'return'): string | null {
  const bad = checkDateInput(date);
  if (bad) return bad;
  return hasRound(loaded, date as DateKey) ? duplicateMessage(date as DateKey, kind) : null;
}

/** ย้ายรอบไปวันอื่น: วันปลายทางอยู่นอกเดือนที่โหลดอยู่ตรวจฝั่งเว็บไม่ได้ → ให้ DB ตัดสิน (23505) · loaded เป็นแผนที่ชนิดเดียวกับ kind */
export function validateMove(from: DateKey, to: unknown, loaded: Readonly<Record<DateKey, string>>, kind: RoundKind = 'return'): string | null {
  const bad = checkDateInput(to);
  if (bad) return bad;
  if (to === from) return 'เป็นวันเดิมอยู่แล้ว';
  return hasRound(loaded, to as DateKey) ? `${duplicateMessage(to as DateKey, kind)} จึงย้ายไปวันนั้นไม่ได้` : null;
}

// ───────── ป๊อปอัปแจ้งเตือน "วันนี้มีรอบจัดสินค้า / รอบรถกลับ" ─────────

/** รอบชนิดหนึ่งที่มีในวันนี้ + หมายเหตุของรอบนั้น (ตัดช่องว่างหัวท้ายแล้ว · ไม่มีหมายเหตุ = '') */
export interface NoticeItem { kind: RoundKind; note: string }
/**
 * สิ่งที่ป๊อปอัปต้องแสดง · items ไม่ว่างเสมอ (วันนี้ไม่มีรอบชนิดไหนเลย = ไม่มี TodayNotice) และเรียงตาม ROUND_KINDS
 * (รอบจัดสินค้าก่อน รอบรถกลับหลัง — ลำดับเดียวกับป้ายซ้อนในช่องวันของปฏิทิน)
 */
export interface TodayNotice { date: DateKey; items: NoticeItem[] }

/** แถวที่ค้นได้ของแต่ละชนิดรอบ · ไม่มีกุญแจของชนิดไหน = ชนิดนั้นโหลดไม่สำเร็จ/ไม่ได้ถาม (นับเป็น "ไม่มีรอบ" ชนิดอื่นยังแจ้งได้ตามปกติ) */
export type RoundRowsByKind = Readonly<Partial<Record<RoundKind, ReadonlyArray<{ round_date?: unknown; note?: unknown }> | null | undefined>>>;

/**
 * ผลการค้น "วันนี้" ของแต่ละชนิดรอบ → ข้อมูลที่ป๊อปอัปต้องใช้ — วันนี้มีชนิดไหนก็ใส่ชนิดนั้น (มีทั้งสองชนิด = ใส่ทั้งคู่) · ไม่มีเลย = null = ไม่เด้ง
 * เช็กวันที่ซ้ำอีกชั้นแม้ชั้นข้อมูลถามเฉพาะวันนี้อยู่แล้ว: แถวของเมื่อวาน/พรุ่งนี้ที่หลุดมาต้องไม่ทำให้เด้ง
 */
export function noticeFromRows(rowsByKind: RoundRowsByKind | null | undefined, today: DateKey): TodayNotice | null {
  const items: NoticeItem[] = [];
  for (const kind of ROUND_KINDS) {
    const rounds = indexRounds(rowsByKind?.[kind]);
    if (hasRound(rounds, today)) items.push({ kind, note: rounds[today].trim() });
  }
  return items.length ? { date: today, items } : null;
}

/** เปิดแท็บค้างข้ามคืนแล้วกลับมาในวันใหม่ → ต้องเช็กใหม่ · วันเดิม (สลับแท็บไปมา) ห้ามเช็ก/เด้งซ้ำ */
export const needsNoticeRefresh = (lastEvaluated: DateKey | null, today: DateKey): boolean => lastEvaluated !== today;

/**
 * รหัสที่ "ไม่ต้องเด้งป๊อปอัปแจ้งเตือน" — ผู้ใช้สั่ง 2026-12-10: ไม่ต้องแจ้งเตือนให้รหัสจัดซื้อ (ไม่ได้ระบุเหตุผล)
 * ค่า = id ของโปรไฟล์ใน auth.ts (`PROFILES[].id`) · เทสตรวจว่ามีอยู่จริง — เปลี่ยนชื่อ id แล้วลืมแก้ที่นี่ กฎนี้จะเงียบหายโดยไม่มี error
 * ⚠️ ตัดเฉพาะ "ป๊อปอัปแจ้งเตือน" — ปุ่มปฏิทินบนราง Hero ยังเปิดดูตารางได้ทุกรหัสรวมจัดซื้อ (ผู้ใช้ไม่ได้สั่งให้เอาปุ่มออก)
 * เป็นรายชื่อ "ยกเว้น" ไม่ใช่รายชื่อ "ที่ได้รับ": รหัสใหม่ที่เพิ่มทีหลังจะได้ป๊อปอัปตามค่าเริ่มต้นเดิม (ทุกรหัส) จนกว่าผู้ใช้จะสั่งให้ตัด
 */
export const NOTICE_EXCLUDED_PROFILES: readonly string[] = ['PURCHASING'];

/** รหัสนี้ต้องได้ป๊อปอัปแจ้งเตือนหรือไม่ — false = ไม่ถามข้อมูล (ไม่ยิงคำขอ) และไม่เด้งเลย */
export const isNoticeProfile = (profileId: string): boolean => !NOTICE_EXCLUDED_PROFILES.includes(profileId);

/**
 * กุญแจ localStorage ของช่องติ๊ก "ไม่ต้องแจ้งเตือนอีกวันนี้" — 1 กุญแจต่อรหัสที่ล็อกอิน เก็บ "วันที่ที่ปิดไว้" (เขียนทับรายวัน ไม่มีกุญแจเก่าสะสม)
 * ติ๊กเดียวปิด "ทุกชนิดรอบ" ของวันนั้นพร้อมกัน (ป๊อปอัปเดียวแจ้งได้ทั้งรอบจัดสินค้าและรอบรถกลับ) · ชื่อกุญแจ/รูปแบบค่าไม่เปลี่ยนจากรุ่นที่แจ้งเฉพาะรอบรถกลับ
 * → คนที่ติ๊กปิดของวันนี้ไว้ก่อนอัปเดตยังคงเงียบตลอดวันนี้
 */
export const NOTICE_OFF_KEY_PREFIX = 'returnRoundNoticeOff:';
export const noticeOffKey = (profileId: string): string => NOTICE_OFF_KEY_PREFIX + profileId;

type ReadableStorage = Pick<Storage, 'getItem'>;
type WritableStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** ปิดแจ้งเตือนของวันนี้ไว้แล้วหรือยัง — เก็บของวันอื่นไว้ = ไม่นับ · อ่านไม่ได้ (โหมดส่วนตัว/ปิด storage) = ยังไม่ปิด */
export function isNoticeOff(storage: ReadableStorage | null | undefined, profileId: string, today: DateKey): boolean {
  try {
    return storage?.getItem(noticeOffKey(profileId)) === today;
  } catch {
    return false;
  }
}

/** ติ๊ก = จำว่าปิดของวันนี้ · เอาติ๊กออก = ลบ · คืน false เมื่อเขียนไม่ได้ (ให้ UI บอกผู้ใช้ว่าจำไม่ได้) */
export function setNoticeOff(storage: WritableStorage | null | undefined, profileId: string, today: DateKey, off: boolean): boolean {
  try {
    if (!storage) return false;
    if (off) storage.setItem(noticeOffKey(profileId), today);
    else storage.removeItem(noticeOffKey(profileId));
    return true;
  } catch {
    return false;
  }
}
