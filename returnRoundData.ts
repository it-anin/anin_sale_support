import type { SupabaseClient } from '@supabase/supabase-js';
import type { DateKey, RoundKind } from './returnRounds';

// ชั้นคุยกับ Supabase ของ "ตารางจัดสินค้า + รอบรถกลับ" (ตาราง return_rounds + picking_rounds — สร้างด้วย return-round-setup.sql ไฟล์เดียว)
//
// กติกาของไฟล์นี้ (แต่ละข้อมาจากบั๊กที่โปรเจกต์เคยเจอจริง):
//  - รับ client เป็นพารามิเตอร์ตัวแรก + import เฉพาะ "ชนิด" → เทสโหลดไฟล์นี้ได้โดยไม่ต้องมี .env ของ Supabase
//    (จึง import ค่าจาก returnRounds.ts ไม่ได้ — ชื่อรอบ/ชื่อตารางที่ต้องใช้จึงประกาศซ้ำไว้ที่นี่ และมีเทสเทียบให้ตรงกัน)
//  - ทุกคำสั่งต้อง await · ห้าม `void supabase.from(...)` (query builder เป็น thenable ไม่ใช่ Promise คำสั่งจะไม่ถูกส่งเลย)
//  - แก้/ลบแล้วไม่เจอแถว PostgREST ไม่ถือเป็น error (สำเร็จ 0 แถว) → ต่อ .select() เพื่อรู้ว่าแถวถูกแก้จริง ไม่งั้นหน้าจอ
//    บอก "บันทึกแล้ว" ทั้งที่ไม่มีอะไรเปลี่ยน (เช่นรอบนั้นถูกลบจากเครื่องอื่นไปก่อน)
//  - ข้อความที่ผู้ใช้เห็นเป็นข้อความกลาง ๆ เสมอ ไม่ใส่ข้อความดิบของฐานข้อมูล (มีชื่อตาราง/ชื่อ constraint) · ของดิบเก็บไว้ที่ error.raw
//    ให้ผู้ดูแลเปิด Console ดูได้
//  - สิทธิ์ "เฉพาะคลังสินค้าแก้ได้" คุมที่หน้าจอเท่านั้น (anon key เขียนตารางนี้ได้ ตามแบบของทั้งโปรเจกต์) — ชั้นนี้ไม่ตรวจสิทธิ์
//  - ทุกฟังก์ชันรับ "ชนิดรอบ" เป็นพารามิเตอร์ท้าย ค่าเริ่มต้น 'return' (ชนิดแรกที่ทำไว้ — ผู้เรียกที่ไม่ส่งชนิดทำงานเหมือนก่อนมีรอบจัดสินค้า)
//    ป๊อปอัปแจ้งเตือนตอนเข้าเว็บ (useReturnRoundNotice) ไม่พึ่งค่าเริ่มต้นนี้: ใช้ loadAllRoundsOn ที่ส่งชนิดเองทุกชนิด · อย่าเปลี่ยนค่าเริ่มต้น

/** ตารางของแต่ละชนิดรอบ — แยกกันเพื่อให้วันเดียวกันมีได้ทั้งสองชนิด (คีย์หลักของแต่ละตารางคือวันที่) */
export const ROUND_TABLES: Readonly<Record<RoundKind, string>> = { return: 'return_rounds', picking: 'picking_rounds' };
export const RETURN_ROUND_TABLE = ROUND_TABLES.return;
/** สำเนาของ ROUND_LABELS ใน returnRounds.ts (ไฟล์นี้ import ได้เฉพาะชนิด) — เทสเทียบสองที่ให้ตรงกัน */
export const ROUND_LABELS: Readonly<Record<RoundKind, string>> = { picking: 'รอบจัดสินค้า', return: 'รอบรถกลับ' };
const COLUMNS = 'round_date,note';

export interface RoundRow {
  round_date: DateKey;
  note: string;
}

/**
 * ชนิดของความล้มเหลว — หน้าจอใช้ตัดสินใจว่าจะทำอะไรต่อ (ข้อความอ่านจาก error.message ได้เลย)
 *  not-installed : ยังไม่ได้รัน return-round-setup.sql (ไม่มีตาราง) → หน้าต่างบอกผู้ดูแลแทนการแสดงปฏิทินว่างเปล่า
 *                  (ตารางรอบจัดสินค้าเพิ่มทีหลัง: คนที่เคยรันไฟล์ฉบับเก่าแล้วจะเจอเฉพาะตารางนั้นหาย — ต้องรันไฟล์ซ้ำ)
 *  forbidden     : มีตารางแต่ไม่มีสิทธิ์ (สร้างมือโดยไม่มี grant/policy) → ให้รัน SQL ซ้ำ
 *  duplicate     : วันนั้นมีรอบชนิดเดียวกันอยู่แล้ว (คีย์หลัก = วันที่ ชนกันตอนเพิ่ม/ย้าย)
 *  not-found     : แถวที่จะแก้/ลบไม่อยู่แล้ว (คนอื่นลบ/ย้ายไปก่อน) → ให้โหลดเดือนใหม่
 *  invalid       : ข้อมูลผิดรูป (หมายเหตุเกิน 200 / วันที่ไม่จริง) — ปกติหน้าจอตรวจก่อนส่งแล้ว นี่คือด่านสุดท้าย
 *  failed        : อย่างอื่นทั้งหมด (เน็ตหลุด, หมดเวลา, …)
 */
export type RoundErrorKind = 'not-installed' | 'forbidden' | 'duplicate' | 'not-found' | 'invalid' | 'failed';
type Operation = 'load' | 'save' | 'delete';

export class ReturnRoundError extends Error {
  readonly kind: RoundErrorKind;
  /** ข้อผิดพลาดดิบจาก Supabase/เครือข่าย — ไว้ดีบั๊กใน Console เท่านั้น ห้ามเอาไปแสดงให้ผู้ใช้ */
  readonly raw: unknown;
  constructor(kind: RoundErrorKind, message: string, raw?: unknown) {
    super(message);
    this.name = 'ReturnRoundError';
    this.kind = kind;
    this.raw = raw;
  }
}

interface PgErrorLike {
  code?: string | null;
  message?: string | null;
}

/**
 * รหัสที่แยกได้ (Postgres / PostgREST):
 *  23505 unique_violation · 23514 check_violation (หมายเหตุ > 200) · 22001/22007/22008/22P02 ข้อมูลผิดรูป/วันที่ไม่จริง
 *  42P01 undefined_table / PGRST205 ไม่พบตารางใน schema cache (ยังไม่รัน SQL) · 42501 insufficient_privilege (ขาด grant/policy)
 */
export function classifyPgError(error: PgErrorLike | null | undefined): RoundErrorKind {
  const code = String(error?.code ?? '');
  if (code === '23505') return 'duplicate';
  if (code === '23514' || code === '22001' || code === '22007' || code === '22008' || code === '22P02') return 'invalid';
  if (code === '42P01' || code === 'PGRST205') return 'not-installed';
  if (code === '42501') return 'forbidden';
  return 'failed';
}

/** ข้อความของความล้มเหลวที่ระบุชนิดได้ — ใส่ชื่อรอบตามชนิด (ของรอบรถกลับตรงกับข้อความเดิมก่อนมีรอบจัดสินค้าทุกตัวอักษร) */
function fixedMessage(kind: Exclude<RoundErrorKind, 'failed'>, round: RoundKind): string {
  const label = ROUND_LABELS[round];
  switch (kind) {
    case 'not-installed': return `ยังไม่ได้ติดตั้งตาราง${label}ในระบบ — แจ้งผู้ดูแลให้รัน return-round-setup.sql ใน Supabase ก่อน`;
    case 'forbidden': return `ระบบไม่อนุญาตให้เข้าถึงตาราง${label} — แจ้งผู้ดูแลให้รัน return-round-setup.sql ซ้ำใน Supabase`;
    case 'duplicate': return `วันที่เลือกมี${label}อยู่แล้ว — 1 วันมีได้ 1 รอบ (อาจมีคนเพิ่งเพิ่มจากเครื่องอื่น)`;
    case 'not-found': return `ไม่พบ${label}วันนั้นแล้ว — อาจถูกแก้ไขหรือลบจากเครื่องอื่นไปก่อน`;
    case 'invalid': return 'ข้อมูลไม่ถูกต้อง — ตรวจวันที่ และหมายเหตุต้องไม่เกิน 200 ตัวอักษร';
  }
}
const FAILED_MESSAGES: Record<Operation, string> = {
  load: 'โหลดตารางจัดสินค้า + รอบรถกลับไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วลองใหม่',
  save: 'บันทึกไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วลองใหม่',
  delete: 'ลบไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วลองใหม่',
};

const messageFor = (kind: RoundErrorKind, operation: Operation, round: RoundKind): string =>
  kind === 'failed' ? FAILED_MESSAGES[operation] : fixedMessage(kind, round);

function toError(operation: Operation, round: RoundKind, raw: unknown): ReturnRoundError {
  if (raw instanceof ReturnRoundError) return raw;
  const kind = classifyPgError(raw as PgErrorLike | null);
  return new ReturnRoundError(kind, messageFor(kind, operation, round), raw);
}

/** รอผลของ query builder (thenable) · error ที่คืนมาและที่ throw (เน็ตหลุด) กลายเป็น ReturnRoundError เหมือนกัน */
async function settle(operation: Operation, round: RoundKind, request: PromiseLike<{ data: unknown; error: PgErrorLike | null }>): Promise<unknown> {
  let result: { data: unknown; error: PgErrorLike | null };
  try {
    result = await request;
  } catch (error) {
    throw toError(operation, round, error);
  }
  if (result.error) throw toError(operation, round, result.error);
  return result.data;
}

/** ชื่อตารางของชนิดรอบ — ชนิดที่ไม่รู้จัก (หลุดจาก TypeScript มาตอนรัน) ต้องล้มทันที ไม่ปล่อยให้ยิงคำสั่งไปที่ตารางชื่อ undefined */
function tableOf(round: RoundKind): string {
  if (!Object.prototype.hasOwnProperty.call(ROUND_TABLES, round)) throw new Error(`ไม่รู้จักชนิดรอบ: ${String(round)}`);
  return ROUND_TABLES[round];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** แถวดิบ → RoundRow · แถวที่วันที่ผิดรูปข้ามไป (ไม่ทำให้ทั้งเดือนพัง) */
function normalizeRow(raw: unknown): RoundRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const date = typeof row.round_date === 'string' ? row.round_date.slice(0, 10) : '';
  if (!DATE_RE.test(date)) return null;
  return { round_date: date, note: typeof row.note === 'string' ? row.note : '' };
}

function rowsOf(data: unknown): RoundRow[] {
  if (!Array.isArray(data)) return [];
  const rows: RoundRow[] = [];
  for (const raw of data) {
    const row = normalizeRow(raw);
    if (row) rows.push(row);
  }
  return rows;
}

/**
 * รอบของช่วง [from, to) เรียงตามวัน — ใช้โหลดทีละเดือน (≤ 31 แถว ไม่ต้องแบ่งหน้า) · round = ชนิดรอบ (ค่าเริ่มต้น รอบรถกลับ)
 * ปลายช่วงเป็น "ไม่รวม" เพื่อไม่ต้องรู้ว่าเดือนนั้นมีกี่วัน (ดู monthRange ใน returnRounds.ts)
 */
export async function loadRoundsBetween(client: SupabaseClient, from: DateKey, to: DateKey, round: RoundKind = 'return'): Promise<RoundRow[]> {
  const data = await settle(
    'load',
    round,
    client.from(tableOf(round)).select(COLUMNS).gte('round_date', from).lt('round_date', to).order('round_date', { ascending: true }),
  );
  return rowsOf(data);
}

/** รอบชนิดเดียวของวันเดียว (1 คำขอเล็ก ๆ) · ไม่มี = null · ค่าเริ่มต้น = รอบรถกลับ · ป๊อปอัปแจ้งเตือนใช้ loadAllRoundsOn ด้านล่างแทน */
export async function loadRoundOn(client: SupabaseClient, date: DateKey, round: RoundKind = 'return'): Promise<RoundRow | null> {
  const data = await settle('load', round, client.from(tableOf(round)).select(COLUMNS).eq('round_date', date).limit(1));
  return rowsOf(data)[0] ?? null;
}

/**
 * ผลค้นของวันเดียว "ทุกชนิดรอบ"
 *  rows[ชนิด]     = แถวของวันนั้นของชนิดที่โหลดสำเร็จ (ไม่มีรอบ = [] · มีได้ไม่เกิน 1 แถวเพราะวันที่เป็นคีย์หลักของแต่ละตาราง)
 *  failures[ชนิด] = สาเหตุของชนิดที่โหลดไม่สำเร็จ (ReturnRoundError ตามปกติ) — ชนิดนั้นจะไม่มีกุญแจใน rows
 */
export interface RoundsOnDay {
  rows: Partial<Record<RoundKind, RoundRow[]>>;
  failures: Partial<Record<RoundKind, unknown>>;
}

/**
 * รอบของวันเดียวทุกชนิด (รอบจัดสินค้า + รอบรถกลับ ยิงพร้อมกัน ชนิดละ 1 คำขอเล็ก ๆ) — ใช้กับป๊อปอัปแจ้งเตือนตอนเข้าเว็บ
 *
 * ⚠️ ความล้มเหลวแยกเป็นรายชนิดโดยตั้งใจ (Promise.allSettled ไม่ใช่ Promise.all): ตาราง picking_rounds อาจยังไม่ถูกสร้าง
 * (ยังไม่ได้รัน return-round-setup.sql ฉบับล่าสุด) หรือเน็ตสะดุดคำขอเดียว — ชนิดที่ล้มต้องไม่ลากให้ป๊อปอัปของอีกชนิดที่ใช้งานอยู่หายไปด้วย
 * (ถ้าใช้ Promise.all รอบรถกลับที่แจ้งเตือนได้อยู่ทุกวันนี้จะเงียบทันทีที่ picking_rounds ยังไม่มี)
 * ฟังก์ชันนี้ไม่ throw — ผู้เรียกดู failures เองว่าจะบันทึก/ข้ามอย่างไร
 */
export async function loadAllRoundsOn(client: SupabaseClient, date: DateKey): Promise<RoundsOnDay> {
  const kinds = Object.keys(ROUND_TABLES) as RoundKind[];
  const settled = await Promise.allSettled(kinds.map(kind => loadRoundOn(client, date, kind)));
  const result: RoundsOnDay = { rows: {}, failures: {} };
  settled.forEach((outcome, index) => {
    const kind = kinds[index];
    if (outcome.status === 'fulfilled') result.rows[kind] = outcome.value ? [outcome.value] : [];
    else result.failures[kind] = outcome.reason;
  });
  return result;
}

/** เพิ่มรอบ — วันซ้ำ (ชนิดเดียวกัน) → ReturnRoundError('duplicate') จากคีย์หลักใน DB (ด่านจริง ไม่ใช่การตรวจฝั่งหน้าจอ) */
export async function addRound(client: SupabaseClient, date: DateKey, note: string, round: RoundKind = 'return'): Promise<RoundRow> {
  const data = await settle('save', round, client.from(tableOf(round)).insert({ round_date: date, note }).select(COLUMNS));
  const row = rowsOf(data)[0];
  if (!row) throw new ReturnRoundError('failed', FAILED_MESSAGES.save);
  return row;
}

/**
 * แก้รอบเดิม (original) เป็น next = หมายเหตุใหม่ และ/หรือย้ายไปวันอื่น — คำสั่งเดียวจบ (ไม่แยกแก้หมายเหตุกับย้ายวัน
 * เพราะถ้าครึ่งแรกสำเร็จครึ่งหลังล้มจะค้างครึ่งทาง) · วันเดิม = ส่งเฉพาะ note ไม่แตะคีย์หลัก
 * ย้ายไปวันที่มีรอบชนิดเดียวกันแล้ว → 'duplicate' และรอบเดิมไม่เปลี่ยน · รอบเดิมหายไปแล้ว → 'not-found'
 */
export async function updateRound(client: SupabaseClient, original: DateKey, next: { date: DateKey; note: string }, round: RoundKind = 'return'): Promise<RoundRow> {
  const patch = next.date === original ? { note: next.note } : { round_date: next.date, note: next.note };
  const data = await settle('save', round, client.from(tableOf(round)).update(patch).eq('round_date', original).select(COLUMNS));
  const row = rowsOf(data)[0];
  if (!row) throw new ReturnRoundError('not-found', fixedMessage('not-found', round));
  return row;
}

/** ลบรอบของวันนั้น — ไม่พบแถวให้ลบ → 'not-found' (หน้าจอถือว่าเป้าหมายสำเร็จแล้ว แค่โหลดเดือนใหม่และบอกผู้ใช้) */
export async function deleteRound(client: SupabaseClient, date: DateKey, round: RoundKind = 'return'): Promise<void> {
  const data = await settle('delete', round, client.from(tableOf(round)).delete().eq('round_date', date).select(COLUMNS));
  if (rowsOf(data).length === 0) throw new ReturnRoundError('not-found', fixedMessage('not-found', round));
}
