/**
 * Promotion feed: SELECT ProMaxx MSSQL เวลา 08:05 น. (Asia/Bangkok) วันละครั้ง หรือเมื่อ Admin กด "อัปเดตข้อมูลโปรโมชั่น"
 * เปิดหน้า/สลับหน้า/focus/เริ่ม Agent นอกเวลา **ไม่** ทำให้ SELECT MSSQL (ProMaxx เป็น SQL Server Express ที่ POS ใช้ร่วมกัน)
 * ใช้ login อ่านอย่างเดียวตัวเดียวกับ Pending/Stock/Price — แต่ละ Agent ล้มได้โดยไม่ลากกัน (สถานะคนละตารางคนละ Task)
 *
 * ที่มาของ SQL: R17.103.REP (รายงานสินค้าที่นำมาจัดโปรโมชั่น — ทั้งหมด) เฉพาะก้อน SELECTITEMTYPE = 'I' (สินค้าเดี่ยว)
 * และ 'L' (รายการ) · ก้อน 'A' (ทั้งร้าน) / 'G' (กลุ่มสินค้า) ไม่มี SKU เจาะจง → ไม่ดึง แต่นับจำนวนโปรที่ข้าม
 * ราคาปกติไม่ดึงจาก MSSQL (ใช้ products.price ตัวเดียวกับป้าย Price ผ่าน view ฝั่ง Supabase) — จึงไม่แตะ ITEMPRICELEVEL*
 *
 * ⚠️ ราคา/ข้อความโปร (promo_price / promo_text) ยังเป็น NULL: R17.101/R17.103 ไม่มีคอลัมน์ราคาโปร รอผลสำรวจตารางโปรใน
 *    SSMS (docs/promotion.md) แล้วค่อยใส่นิพจน์ลง PROMOTION_SQL — คอลัมน์ buy_qty / free_qty / limit_qty เก็บไว้ให้แล้ว
 */
import { createHash } from 'node:crypto';
import { readFileSync, appendFileSync, statSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertReadOnlySql, buildMssqlConfig, readEnvValue } from './mssql-readonly.mjs';

// สองก้อนต่างกันแค่ที่มาของ (สินค้า, หน่วย): 'I' อยู่ใน PROSELECTITEM เอง · 'L' อยู่ใน PROSELECTITEMLIST
// หน่วยต้องเป็นคู่ที่มีอยู่จริงใน ITEMUNIT (เหมือน R17 และ PRICE_SQL) · FUSED/FShowOnReport/DEPOSIT กรองใน JS (buildPromotionRows)
// เพื่อให้ --dry-run บอกได้ว่าตัดไปกี่แถว · ห้ามมี ';' และคำเขียนอย่าง UPDATE/INTO แม้ในสตริง — assertReadOnlySql ปฏิเสธ
const ITEM_COLUMNS = `P.SYSPROMOTIONID AS sys_promotion_id,
       P.PROMOTIONID AS promo_code,
       P.PROMOTIONNAME AS promo_name,
       CONVERT(char(10), P.BEGDATE, 23) AS beg_date,
       CONVERT(char(10), P.ENDDATE, 23) AS end_date,
       P.PROWIZARDID AS wizard_id,
       P.PRORESULTTYPE AS result_type,
       P.PRIORITYNO AS priority_no,
       CAST(P.COUNTINGQUANTITY AS varchar(40)) AS buy_qty,
       CAST(P.LIMITSAMEITEM AS varchar(40)) AS limit_qty,
       P.FEVERYDAY AS every_day,
       P.FALLBRANCH AS all_branch,
       P.FALLMEMBERTYPE AS all_member,
       S.SELECTITEMNO AS select_item_no,
       I.SYSITEMID AS sys_item_id,
       I.ITEMID AS sku,
       I.ITEMNAME AS item_name,
       I.FUSED AS item_used,
       I.FSHOWONREPORT AS item_on_report,
       IU.SYSUNITID AS sys_unit_id,
       UN.UNITNAME AS unit,
       (SELECT CAST(SUM(F.QUANTITY) AS varchar(40)) FROM PROFREEITEM F
         WHERE F.SYSPROMOTIONID = P.SYSPROMOTIONID AND F.SYSITEMID = I.SYSITEMID) AS free_qty,
       CAST(NULL AS varchar(40)) AS promo_price,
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

// โปรที่ใช้งานอยู่แต่ทำป้ายไม่ได้ (ทั้งร้าน 'A' หรือมีส่วนที่เป็นกลุ่มสินค้า 'G') — หน้าเว็บแจ้งจำนวนนี้ ไม่แสดงในตาราง
export const PROMOTION_SKIPPED_SQL = `
SELECT COUNT(*) AS skipped
FROM PROMOTION P
WHERE P.FACTIVE = 1 AND P.ENDDATE >= CAST(@today AS date)
  AND (P.FALLITEM = 'A'
       OR EXISTS (SELECT 1 FROM PROSELECTITEM S WHERE S.SYSPROMOTIONID = P.SYSPROMOTIONID AND S.SELECTITEMTYPE = 'G'))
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

/**
 * แถวดิบจาก MSSQL → แถวของตาราง promotion_items
 * • ตัดสินค้าที่ไม่ใช้งาน (FUSED/FSHOWONREPORT ≠ 1) และ DEPOSIT เหมือน Stock/Price แล้วนับจำนวนที่ตัดให้ --dry-run
 * • หน่วย NULL → 0 (PK ห้าม NULL) · รายการเดียวกันซ้ำในหลายกลุ่มของโปรเดียวกันรวมเป็นแถวเดียว (เก็บ SELECTITEMNO ต่ำสุด)
 *   แล้วนับจำนวน — ไม่ throw แบบ Price เพราะถ้า throw โปรที่ซ้ำแบบนี้จะทำให้ล้มทุกรอบตลอดไป
 * • แถวผิดรูป (ไม่มีรหัสโปร/สินค้า/SKU/วันที่) → throw ไม่ส่งทั้งชุด เก็บข้อมูลเดิมไว้
 */
export function buildPromotionRows(rawRows) {
  const stats = { total: rawRows.length, inactive: 0, deposit: 0, merged: 0, withoutUnit: 0 };
  const candidates = [];
  for (const raw of rawRows) {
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
    candidates.push({
      order: intOrNull(raw.select_item_no) ?? Number.MAX_SAFE_INTEGER,
      row: {
        sys_promotion_id: sysPromotionId, sys_item_id: sysItemId, sys_unit_id: sysUnitId,
        promo_code: textOrNull(raw.promo_code), promo_name: textOrNull(raw.promo_name),
        beg_date: begDate, end_date: endDate,
        wizard_id: intOrNull(raw.wizard_id), result_type: textOrNull(raw.result_type), priority_no: intOrNull(raw.priority_no),
        sku, item_name: text(raw.item_name).split(/[\r\n]/)[0].trim() || null, unit: textOrNull(raw.unit),
        buy_qty: numOrNull(raw.buy_qty), free_qty: numOrNull(raw.free_qty), limit_qty: numOrNull(raw.limit_qty),
        promo_price: numOrNull(raw.promo_price), promo_text: textOrNull(raw.promo_text),
        every_day: flagOrNull(raw.every_day), all_branch: flagOrNull(raw.all_branch), all_member: flagOrNull(raw.all_member),
      },
    });
  }
  candidates.sort((a, b) => a.order - b.order);
  const byKey = new Map();
  for (const { row } of candidates) {
    const key = `${row.sys_promotion_id}|${row.sys_item_id}|${row.sys_unit_id}`;
    if (byKey.has(key)) { stats.merged++; continue; }
    byKey.set(key, row);
  }
  const rows = [...byKey.values()].sort((a, b) =>
    a.sys_promotion_id - b.sys_promotion_id || a.sys_item_id - b.sys_item_id || a.sys_unit_id - b.sys_unit_id);
  return { rows, stats };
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
        return { items, skipped: Number.isFinite(skipped) ? skipped : 0 };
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

/** สรุปสำหรับ --dry-run: บอกว่าร้านใช้โปรรูปแบบไหนจริง และตัวเลขที่ถูกตัด/รวม เพื่อให้ผู้ใช้ตัดสินใจจากข้อมูลจริง */
export function describeDryRun({ rows, stats, skipped }, hash) {
  const byWizard = new Map();
  for (const row of rows) byWizard.set(row.wizard_id, (byWizard.get(row.wizard_id) ?? 0) + 1);
  const wizards = [...byWizard].sort((a, b) => b[1] - a[1])
    .map(([id, n]) => `${id ?? '?'} ${WIZARD_NAMES[id] ?? 'รูปแบบอื่น'} × ${n}`).join(' · ') || '-';
  const promos = new Set(rows.map(row => row.sys_promotion_id)).size;
  return [
    `Dry run: ${rows.length} rows from ${promos} promotions; ${skipped} promotions skipped (ทั้งร้าน/กลุ่มสินค้า); hash ${hash}; no Supabase writes`,
    `  รูปแบบโปร (แถว): ${wizards}`,
    `  ดึงมา ${stats.total} แถว · ตัดสินค้าที่ไม่ใช้งาน (FUSED/FShowOnReport) ${stats.inactive} · ตัด DEPOSIT ${stats.deposit} · รวมแถวซ้ำ ${stats.merged} · ไม่ระบุหน่วย ${stats.withoutUnit}`,
    `  มีราคาโปร ${rows.filter(row => row.promo_price != null).length} · มีข้อความโปร ${rows.filter(row => row.promo_text).length} (ยังเป็น 0 จนกว่าจะใส่นิพจน์ราคาโปรตามผลสำรวจ)`,
  ].join('\n');
}

/** SQL ตัวเดียวกับที่ Agent ใช้ พร้อมตัวแปร @today — ก๊อปไปวางใน SSMS ได้ทันที (หัว DECLARE เป็นข้อความพิมพ์ ไม่ได้ส่งไป MSSQL) */
export function sqlForSsms(today = bangkokDate()) {
  return `DECLARE @today varchar(10) = '${today}';\n${assertReadOnlySql(PROMOTION_SQL).trim()}\n\n${assertReadOnlySql(PROMOTION_SKIPPED_SQL).trim()}\n`;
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
        const { items, skipped } = await source.fetch(bangkokDate());
        const built = buildPromotionRows(items);
        if (dryRun) {
          console.log(describeDryRun({ ...built, skipped }, promotionHash(built.rows, skipped)));
        } else {
          const { changed } = await pushPromotionSnapshot(client, built.rows, skipped, requestId);
          log(`${day ? `08:05 ${day}` : requestId !== '0' ? `Admin request ${requestId}` : '--once'} — ${changed ? 'Snapshot compared/applied' : 'Unchanged; no rows sent'}: ${built.rows.length} rows, ${skipped} promotions skipped (${((Date.now() - started) / 1000).toFixed(2)}s)`);
          if (built.stats.merged) log(`Merged ${built.stats.merged} duplicate (promotion, item, unit) rows`);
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
