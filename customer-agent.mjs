/**
 * customer-agent.mjs
 * Customer History แบบ on-demand: หน้าเว็บขอ (เปิดหน้า Customer / กลับมาที่แท็บ / กดดึงข้อมูลล่าสุด)
 * → SELECT ProMaxx (รายงาน R06.158) แบบ incremental → อัปเดต customer_history ใน Supabase เฉพาะแถวที่ใหม่กว่า/เปลี่ยน
 * ไม่มีใครเปิดหน้า = ไม่ถาม MSSQL เลย (ProMaxx เป็น SQL Server Express ที่ POS ใช้ร่วมกัน)
 *
 * รันค้าง:        node customer-agent.mjs             (หรือ run-customer-agent.bat ผ่าน Task Scheduler)
 * ทดสอบ query:   node customer-agent.mjs --dry-run   (อ่าน MSSQL อย่างเดียว ไม่เขียน Supabase)
 * ซิงค์รอบเดียว: node customer-agent.mjs --once      (รองรับ --days N / --since YYYY-MM-DD / --full-scan)
 * ก๊อป SQL ลง SSMS: node customer-agent.mjs --print-sql
 *
 * 🚨 MSSQL ของ ProMaxx: SELECT เท่านั้น — ผ่าน assertReadOnlySql() และใช้บัญชี web_readonly
 * ต้องรัน customer-history-sync-setup.sql ใน Supabase และ GRANT SELECT ON dbo.PERSON TO web_readonly; ใน SSMS ก่อน
 */
import { createHash } from 'node:crypto';
import { readFileSync, appendFileSync, statSync, renameSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertReadOnlySql, buildMssqlConfig, readEnvValue } from './mssql-readonly.mjs';

const DEFAULT_SUPABASE_URL = 'https://eogqnedbdpjuptwlqudn.supabase.co';
const QUERY_TIMEOUT_MS = 60_000;
const REQUEST_POLL_MS = 30_000;
const REALTIME_DOWN_RESTART_MS = 10 * 60_000;
const DEFAULT_OVERLAP_DAYS = 7;
const DEFAULT_INITIAL_DAYS = 30;
const WINDOW_SPLIT_THRESHOLD_DAYS = 14;
const WINDOW_CHUNK_DAYS = 7;
const WRITE_BATCH_SIZE = 500;
const INSTANCE_LOCK_NAME = 'anin-customer-agent-eogqnedbdpjuptwlqudn';
const LOG_FILE = new URL('./customer-agent.log', import.meta.url);
const LOG_MAX_BYTES = 5 * 1024 * 1024;

// ที่มาจาก R06.158.REP (d_06158_h25671122): ใช้ 8 เงื่อนไขเดียวกับรายงาน + ดึงเฉพาะ 6 ฟิลด์ที่ใช้ใน customer_history
// (และ TRANS.SYSBRANCHID ไว้สรุปใน --dry-run) · ตารางที่อ่าน: TRANS, TRANDETAILITEM, VOUCHER, PERSON, ITEMS
// วันที่ส่งเป็น varchar(19) ISO-8601 (style 126) กัน driver แปลง UTC แล้วเวลาเลื่อน 7 ชม.
// @since / @until ส่งเป็น VarChar(19) 'YYYY-MM-DDTHH:MM:SS' แล้วแปลงด้วย CONVERT(datetime, ..., 126) เพื่อไม่ขึ้นกับภาษาของ login
export const CUSTOMER_HISTORY_SQL = `
SELECT CONVERT(varchar(19), TRANS.TRANDATE, 126) AS purchase_date,
       TRANS.SYSBRANCHID AS branch_id,
       PERSON.PERSONID AS phone,
       PERSON.FNAME AS first_name,
       PERSON.LNAME AS last_name,
       ITEMS.ITEMID AS sku,
       ITEMS.ITEMNAME AS product_name
FROM TRANS
LEFT OUTER JOIN TRANDETAILITEM ON TRANDETAILITEM.SYSTRANNO = TRANS.SYSTRANNO
LEFT OUTER JOIN VOUCHER ON VOUCHER.SYSVOUCHERID = TRANS.SYSVOUCHERID
LEFT OUTER JOIN PERSON ON PERSON.SYSPERSONID = TRANS.SYSPERSONID
LEFT OUTER JOIN ITEMS ON ITEMS.SYSITEMID = TRANDETAILITEM.SYSITEMID
WHERE VOUCHER.VOUCHERINOUT = 'O'
  AND TRANS.FTaxInvoiceReplacement = 0
  AND TRANS.FVoidTaxInvoice = 0
  AND ITEMS.FShowOnReport = 1
  AND TRANDETAILITEM.FPROCESS = 1
  AND TRANS.FCANCEL = 0
  AND VOUCHER.FSALE <> 0
  AND TRANS.FAPPROVE = 1
  AND TRANS.TRANDATE >= CONVERT(datetime, @since, 126)
  AND TRANS.TRANDATE < CONVERT(datetime, @until, 126)
`;

let envFile;
function getEnv(name) {
  if (process.env[name]) return process.env[name].trim();
  if (envFile === undefined) {
    try { envFile = readFileSync(new URL('./.env', import.meta.url), 'utf8'); }
    catch { envFile = ''; }
  }
  return readEnvValue(envFile, name);
}

function parseBoundedInt(raw, fallback, min, max) {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

export function loadCustomerConfig(env = getEnv, { requireSupabase = true } = {}) {
  const names = ['MSSQL_SERVER', 'MSSQL_DATABASE', 'MSSQL_USER', 'MSSQL_PASSWORD'];
  if (requireSupabase) names.push('SUPABASE_SERVICE_KEY');
  const missing = names.filter(name => !env(name));
  if (missing.length) throw new Error(`Missing ${missing.join(', ')} in environment/.env`);
  const mssql = buildMssqlConfig(env);
  mssql.requestTimeout = QUERY_TIMEOUT_MS;
  mssql.options.appName = 'anin-customer-agent';
  return {
    mssql,
    serviceKey: env('SUPABASE_SERVICE_KEY'),
    supabaseUrl: env('SUPABASE_URL') || env('VITE_SUPABASE_URL') || DEFAULT_SUPABASE_URL,
    overlapDays: parseBoundedInt(env('CUSTOMER_OVERLAP_DAYS'), DEFAULT_OVERLAP_DAYS, 1, 365),
    initialDays: parseBoundedInt(env('CUSTOMER_DEFAULT_DAYS'), DEFAULT_INITIAL_DAYS, 1, 3650),
  };
}

export function customerAgentLockPath(name = INSTANCE_LOCK_NAME, platform = process.platform) {
  return platform === 'win32' ? `\\\\.\\pipe\\${name}` : `\0${name}`;
}

export async function acquireCustomerAgentLock(path = customerAgentLockPath()) {
  const server = createServer(socket => socket.destroy());
  const close = () => new Promise(done => server.close(() => done()));
  try {
    await new Promise((ready, reject) => {
      server.once('error', reject);
      server.listen({ path, exclusive: true }, () => {
        server.removeListener('error', reject);
        ready();
      });
    });
  } catch (error) {
    await close();
    if (error.code === 'EADDRINUSE') return null;
    throw error;
  }
  server.unref();
  let closing;
  return { release: () => (closing ??= close()) };
}

export function cleanDisplayText(raw, firstLineOnly = false) {
  let value = String(raw ?? '').trim();
  if (firstLineOnly) value = value.split(/[\r\n]/)[0];
  return value.replace(/\s+/g, ' ').trim();
}

export function normalizePhone(raw) {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if ((digits.length === 8 || digits.length === 9) && !digits.startsWith('0')) {
    digits = `0${digits}`;
  }
  return digits;
}

export function normalizeKeyText(raw) {
  return cleanDisplayText(raw).toLocaleLowerCase('th-TH');
}

function keySegment(prefix, value) {
  return `${prefix}${Buffer.byteLength(value, 'utf8')}:${value}`;
}

// โครงสร้าง dedupe_key ต้องตรงกับ upload-customer-history.mjs เพื่อต่อยอดกับข้อมูลเดิมใน Supabase โดยไม่ซ้ำ
export function makeDedupeKey({ phone, first_name, last_name, sku, product_name }) {
  const normalizedPhone = normalizePhone(phone);
  const firstNameKey = normalizeKeyText(first_name);
  const lastNameKey = normalizeKeyText(last_name);
  const skuKey = normalizeKeyText(sku);
  const productNameKey = normalizeKeyText(product_name);

  const customerKey = normalizedPhone
    ? keySegment('p', normalizedPhone)
    : `${keySegment('f', firstNameKey)}${keySegment('l', lastNameKey)}`;
  const productKey = skuKey
    ? keySegment('s', skuKey)
    : keySegment('d', productNameKey);

  if ((!normalizedPhone && !firstNameKey && !lastNameKey) || (!skuKey && !productNameKey)) {
    return null;
  }
  return `${customerKey}${productKey}`;
}

export function normalizePurchaseDate(raw) {
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    const pad = n => String(n).padStart(2, '0');
    return `${raw.getUTCFullYear()}-${pad(raw.getUTCMonth() + 1)}-${pad(raw.getUTCDate())}`
      + `T${pad(raw.getUTCHours())}:${pad(raw.getUTCMinutes())}:${pad(raw.getUTCSeconds())}`;
  }
  const match = String(raw ?? '').trim().match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/,
  );
  if (!match) return null;
  const [, yRaw, mRaw, dRaw, hhRaw = '00', mmRaw = '00', ssRaw = '00'] = match;
  const y = Number(yRaw);
  const m = Number(mRaw);
  const d = Number(dRaw);
  const hh = Number(hhRaw);
  const mm = Number(mmRaw);
  const ss = Number(ssRaw);
  if (m < 1 || m > 12 || d < 1 || d > 31 || hh > 23 || mm > 59 || ss > 59) return null;
  const check = new Date(Date.UTC(y, m - 1, d, hh, mm, ss));
  if (
    check.getUTCFullYear() !== y
    || check.getUTCMonth() !== m - 1
    || check.getUTCDate() !== d
    || check.getUTCHours() !== hh
    || check.getUTCMinutes() !== mm
    || check.getUTCSeconds() !== ss
  ) {
    return null;
  }
  const pad = n => String(n).padStart(2, '0');
  return `${yRaw}-${pad(m)}-${pad(d)}T${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

export function bangkokDate(now = new Date()) {
  return new Date(now.getTime() + 7 * 60 * 60_000).toISOString().slice(0, 10);
}

export function addDaysIso(isoDate, days) {
  const d = new Date(`${String(isoDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function calculateCutoff(latestPurchaseDate, overlapDays = DEFAULT_OVERLAP_DAYS) {
  if (!latestPurchaseDate) return null;
  const datePart = String(latestPurchaseDate).slice(0, 10);
  const shifted = addDaysIso(datePart, -overlapDays);
  return shifted ? `${shifted}T00:00:00` : null;
}

export function resolveSyncSince({ latestPurchaseDate, overlapDays = DEFAULT_OVERLAP_DAYS, initialDays = DEFAULT_INITIAL_DAYS, days = null, since = null, fullScan = false, now = new Date() } = {}) {
  if (fullScan) return '1753-01-01T00:00:00';
  if (since) {
    const datePart = String(since).trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart) || !normalizePurchaseDate(`${datePart}T00:00:00`)) {
      throw new Error(`รูปแบบวันที่ --since ไม่ถูกต้อง: ${since} (ต้องเป็น YYYY-MM-DD)`);
    }
    return `${datePart}T00:00:00`;
  }
  if (days != null) {
    return `${addDaysIso(bangkokDate(now), -days)}T00:00:00`;
  }
  const cutoff = calculateCutoff(latestPurchaseDate, overlapDays);
  if (cutoff) return cutoff;
  return `${addDaysIso(bangkokDate(now), -initialDays)}T00:00:00`;
}

/** ถ้าช่วงที่ต้องดึงห่างเกิน 14 วัน (เช่น เพิ่งหยุด CSV นานแล้วค่อยเปิด Agent) แบ่งดึงทีละ 7 วันเพื่อไม่ให้ POS SQL Server Express หนักเกินไป */
export function buildFetchWindows(sinceIso, { untilIso = '9999-12-31T23:59:59', now = new Date(), splitThresholdDays = WINDOW_SPLIT_THRESHOLD_DAYS, chunkDays = WINDOW_CHUNK_DAYS } = {}) {
  const sinceDate = String(sinceIso).slice(0, 10);
  const endLimitDate = untilIso === '9999-12-31T23:59:59'
    ? addDaysIso(bangkokDate(now), 1)
    : String(untilIso).slice(0, 10);
  const startMs = Date.parse(`${sinceDate}T00:00:00Z`);
  const endMs = Date.parse(`${endLimitDate}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs - startMs <= splitThresholdDays * 86_400_000) {
    return [{ since: sinceIso, until: untilIso }];
  }
  // fullScan 1753-01-01 จะแบ่งทีละ 365 วันก่อนเข้าช่วง 2 ปีล่าสุด หรือแบ่ง chunkDays?
  // ใช้ 365 วันเฉพาะก่อน 2020-01-01 ถ้าเป็น --full-scan เพื่อไม่วนหลายพัน query เปล่า
  const windows = [];
  let cursor = sinceIso;
  let cursorDate = sinceDate;
  while (cursorDate < endLimitDate) {
    const step = cursorDate < '2020-01-01' ? 365 : chunkDays;
    const nextDate = addDaysIso(cursorDate, step);
    if (!nextDate || nextDate >= endLimitDate) {
      windows.push({ since: cursor, until: untilIso });
      break;
    }
    windows.push({ since: cursor, until: `${nextDate}T00:00:00` });
    cursor = `${nextDate}T00:00:00`;
    cursorDate = nextDate;
  }
  return windows.length ? windows : [{ since: sinceIso, until: untilIso }];
}

export function prepareCustomerRows(rawRows) {
  const latestByKey = new Map();
  const branchCounts = new Map();
  const stats = {
    rawRows: rawRows.length,
    validRows: 0,
    duplicateRows: 0,
    skippedRows: 0,
    skipReasons: {
      invalidDate: 0,
      missingCustomer: 0,
      missingProduct: 0,
    },
  };

  for (const raw of rawRows) {
    const branchKey = raw.branch_id == null || String(raw.branch_id).trim() === '' ? '?' : String(raw.branch_id).trim();
    branchCounts.set(branchKey, (branchCounts.get(branchKey) ?? 0) + 1);

    const purchase_date = normalizePurchaseDate(raw.purchase_date);
    if (!purchase_date) {
      stats.skippedRows++;
      stats.skipReasons.invalidDate++;
      continue;
    }

    const phone = normalizePhone(raw.phone);
    const first_name = cleanDisplayText(raw.first_name);
    const last_name = cleanDisplayText(raw.last_name);
    const sku = cleanDisplayText(raw.sku);
    const product_name = cleanDisplayText(raw.product_name, true);

    if (!phone && !first_name && !last_name) {
      stats.skippedRows++;
      stats.skipReasons.missingCustomer++;
      continue;
    }
    if (!sku && !product_name) {
      stats.skippedRows++;
      stats.skipReasons.missingProduct++;
      continue;
    }

    const item = { purchase_date, phone, first_name, last_name, sku, product_name };
    const dedupe_key = makeDedupeKey(item);
    if (!dedupe_key) {
      stats.skippedRows++;
      continue;
    }

    stats.validRows++;
    const next = { ...item, dedupe_key };
    const previous = latestByKey.get(dedupe_key);
    if (previous) stats.duplicateRows++;
    if (!previous || next.purchase_date >= previous.purchase_date) {
      latestByKey.set(dedupe_key, next);
    }
  }

  const items = [...latestByKey.values()].sort((a, b) => (a.dedupe_key < b.dedupe_key ? -1 : a.dedupe_key > b.dedupe_key ? 1 : 0));
  const latestPurchaseDate = items.reduce((latest, item) => (item.purchase_date > latest ? item.purchase_date : latest), '') || null;
  return {
    items,
    latestPurchaseDate,
    branchCounts: Object.fromEntries([...branchCounts].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))),
    stats,
  };
}

export function customerSnapshotHash(since, items) {
  const sorted = [...items].sort((a, b) => (a.dedupe_key < b.dedupe_key ? -1 : a.dedupe_key > b.dedupe_key ? 1 : 0));
  return createHash('sha256').update(JSON.stringify({ since, items: sorted })).digest('hex');
}

function checkResult(result, operation = 'customer_history_sync') {
  if (!result.error) return result.data;
  const error = new Error(`[${operation}] ${result.error.message}`);
  error.name = 'SupabaseError';
  error.code = result.error.code;
  error.operation = operation;
  throw error;
}

export function customerPublicErrorMessage(err) {
  const code = err?.code;
  if (err?.name === 'SupabaseError') {
    if (code === '57014' || /statement timeout/i.test(err.message ?? '')) {
      return 'Supabase บันทึกประวัติลูกค้าเกินเวลาที่กำหนด กรุณาลองอีกครั้ง';
    }
    if (['55P03', '40P01', '40001'].includes(code)) {
      return 'มีงานบันทึกประวัติลูกค้าซ้อนกัน กรุณาลองอีกครั้ง';
    }
    return 'ส่งข้อมูลประวัติลูกค้าขึ้น Supabase ไม่สำเร็จ';
  }
  if (err?.name === 'ConnectionError') {
    if (code === 'ELOGIN') return 'MSSQL ปฏิเสธการล็อกอิน (เช็คชื่อผู้ใช้/รหัสใน .env)';
    if (code === 'EINSTLOOKUP') return 'หา instance ของ SQL Server ไม่เจอ (เช็ค MSSQL_INSTANCE / SQL Server Browser)';
    if (code === 'ETIMEOUT') return 'ต่อ MSSQL ไม่ทัน (เครื่องเซิร์ฟเวอร์ปิดอยู่ หรือเน็ตในร้านมีปัญหา)';
    return 'ต่อ MSSQL ไม่ได้';
  }
  if (err?.name === 'RequestError') {
    if (code === 'ETIMEOUT') return `query MSSQL นานเกิน ${QUERY_TIMEOUT_MS / 1000} วิ`;
    if (err.number === 229 || err.number === 230) return 'login นี้ไม่มีสิทธิ์อ่านตารางที่ต้องใช้ (ตรวจ GRANT SELECT ON dbo.PERSON)';
    return 'คำสั่ง SQL ผิดพลาด (ดู log ที่เครื่อง Agent)';
  }
  return 'Agent ประวัติลูกค้าทำงานผิดพลาด (ดู log ที่เครื่อง Agent)';
}

export async function fetchLatestPurchaseDate(client) {
  const result = await client
    .from('customer_history')
    .select('purchase_date')
    .not('purchase_date', 'is', null)
    .order('purchase_date', { ascending: false })
    .limit(1);
  const rows = checkResult(result, 'fetch_latest_purchase_date');
  return rows?.[0]?.purchase_date ?? null;
}

export async function pushCustomerSnapshot(client, items, since, { force = false, batchSize = WRITE_BATCH_SIZE, latestPurchaseDate = null } = {}) {
  const hash = customerSnapshotHash(since, items);
  if (!force) {
    const unchanged = checkResult(
      await client.rpc('mark_customer_history_unchanged', { p_hash: hash }),
      'mark_customer_history_unchanged',
    );
    if (unchanged === true) return { changed: false, written: 0, hash };
  }

  let written = 0;
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const batchWritten = checkResult(
      await client.rpc('sync_customer_history_batch', { p_rows: batch }),
      'sync_customer_history_batch',
    );
    written += Number(batchWritten ?? 0);
  }

  const maxDate = items.reduce(
    (latest, item) => (!latest || item.purchase_date > latest ? item.purchase_date : latest),
    latestPurchaseDate ?? null,
  );
  checkResult(
    await client.rpc('complete_customer_history_sync', {
      p_hash: hash,
      p_row_count: items.length,
      p_latest_purchase_date: maxDate,
      p_changed: written > 0,
    }),
    'complete_customer_history_sync',
  );
  return { changed: written > 0, written, hash, latestPurchaseDate: maxDate };
}

export function timestampMs(value) {
  if (!value) return null;
  const text = String(value).trim()
    .replace(' ', 'T')
    .replace(/([+-]\d{2})$/, '$1:00')
    .replace(/(\.\d{3})\d+/, '$1');
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : ms;
}

export function unansweredRequestMs(row) {
  const requestedMs = timestampMs(row?.refresh_requested_at);
  if (requestedMs === null) return null;
  const answeredMs = Math.max(timestampMs(row.last_success_at) ?? -Infinity, timestampMs(row.last_checked_at) ?? -Infinity);
  return requestedMs > answeredMs ? requestedMs : null;
}

export function createSyncRunner(syncOnce) {
  let running = null;
  let again = false;
  return {
    request(reason) {
      if (running) {
        again = true;
        return running;
      }
      running = (async () => {
        let why = reason;
        do {
          again = false;
          await syncOnce(why);
          why = 'มีคำขอเข้ามาระหว่างรอบก่อน';
        } while (again);
      })().finally(() => {
        running = null;
      });
      return running;
    },
  };
}

let linesSinceRotateCheck = 0;
function rotateLogIfLarge() {
  try {
    if (statSync(LOG_FILE, { throwIfNoEntry: false })?.size > LOG_MAX_BYTES) {
      renameSync(LOG_FILE, new URL('./customer-agent.log.old', import.meta.url));
    }
  } catch { /* ignore rotation failure */ }
}

function log(message) {
  const line = `[${new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}] [PID ${process.pid}] ${message}`;
  console.log(line);
  if (++linesSinceRotateCheck >= 200) {
    linesSinceRotateCheck = 0;
    rotateLogIfLarge();
  }
  try {
    appendFileSync(LOG_FILE, `${line}\n`, 'utf8');
  } catch { /* console output remains */ }
}

export function createSource(config, sql) {
  let poolPromise = null;
  const close = async () => {
    const current = poolPromise;
    poolPromise = null;
    if (current) {
      try { await (await current).close(); }
      catch { /* ignore close error */ }
    }
  };
  const getPool = () => {
    if (!poolPromise) {
      const pool = new sql.ConnectionPool(config.mssql);
      pool.on('error', err => log(`⚠️ MSSQL pool: ${err.code ?? err.name ?? err.message}`));
      poolPromise = pool.connect().catch(err => {
        poolPromise = null;
        throw err;
      });
    }
    return poolPromise;
  };

  return {
    async fetchSince(sinceIso, untilIso = '9999-12-31T23:59:59') {
      try {
        const pool = await getPool();
        const windows = buildFetchWindows(sinceIso, { untilIso });
        const statement = assertReadOnlySql(CUSTOMER_HISTORY_SQL);
        const rows = [];
        for (const window of windows) {
          const request = pool.request();
          request.input('since', sql.VarChar(19), window.since);
          request.input('until', sql.VarChar(19), window.until);
          const result = await request.query(statement);
          if (result.recordset?.length) rows.push(...result.recordset);
        }
        return { rows, windows };
      } catch (err) {
        await close();
        throw err;
      }
    },
    close,
  };
}

export function parseCliArgs(argv = process.argv.slice(2)) {
  const opts = { printSql: false, dryRun: false, once: false, help: false, fullScan: false, days: null, since: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--print-sql') opts.printSql = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--once') opts.once = true;
    else if (arg === '--help') opts.help = true;
    else if (arg === '--full-scan') opts.fullScan = true;
    else if (arg === '--days') {
      const next = argv[++i];
      const n = Number.parseInt(next ?? '', 10);
      if (!Number.isFinite(n) || n < 1 || n > 3650) {
        throw new Error(`ค่า --days ไม่ถูกต้อง: ${next ?? '(ว่าง)'} (ต้องเป็น 1–3650)`);
      }
      opts.days = n;
    } else if (arg === '--since') {
      const next = argv[++i];
      if (!next) throw new Error('ต้องระบุวันที่หลัง --since (YYYY-MM-DD)');
      opts.since = next;
    } else {
      throw new Error('Usage: node customer-agent.mjs [--print-sql | --dry-run | --once] [--days N | --since YYYY-MM-DD | --full-scan]');
    }
  }
  return opts;
}

export function sqlForSsms(days = DEFAULT_OVERLAP_DAYS, now = new Date()) {
  const since = `${addDaysIso(bangkokDate(now), -days)}T00:00:00`;
  const until = `${addDaysIso(bangkokDate(now), 1)}T00:00:00`;
  return `SET STATISTICS TIME ON;\nDECLARE @since varchar(19) = '${since}';\nDECLARE @until varchar(19) = '${until}';\n${assertReadOnlySql(CUSTOMER_HISTORY_SQL).trim()}\n`;
}

export function describeDryRun({ since, windows, prepared, seconds, hash }) {
  const { items, latestPurchaseDate, branchCounts, stats } = prepared;
  const branches = Object.entries(branchCounts).map(([b, n]) => `สาขา ${b}: ${n.toLocaleString()}`).join(' · ') || '-';
  const lines = [
    '',
    '── สรุป dry-run ประวัติลูกค้า (อ่าน MSSQL อย่างเดียว ไม่ได้เขียน Supabase) ──',
    `   ช่วงข้อมูล: ตั้งแต่ ${since.replace('T', ' ')} (${windows.length} หน้าต่าง query · ใช้เวลา ${seconds.toFixed(2)} วิ)`,
    `   ดึงได้จาก MSSQL    ${stats.rawRows.toLocaleString()} แถว (${branches})`,
    `   ผ่าน validation     ${stats.validRows.toLocaleString()} แถว · ยุบซ้ำในรอบ ${stats.duplicateRows.toLocaleString()} แถว`,
    `   รายการสุทธิ (ลูกค้า+SKU) ${items.length.toLocaleString()} แถว · ข้าม ${stats.skippedRows.toLocaleString()} แถว`,
  ];
  if (stats.skippedRows) {
    lines.push(
      `      สาเหตุที่ข้าม: วันที่ผิด=${stats.skipReasons.invalidDate}, ไม่มีลูกค้า=${stats.skipReasons.missingCustomer}, ไม่มีสินค้า=${stats.skipReasons.missingProduct}`,
    );
  }
  lines.push(`   วันที่ซื้อล่าสุดที่อ่านได้: ${latestPurchaseDate ?? '-'} · hash ${hash}`);
  if (items.length) {
    lines.push('   ตัวอย่าง 3 รายการล่าสุด:');
    const preview = [...items].sort((a, b) => (a.purchase_date > b.purchase_date ? -1 : 1)).slice(0, 3);
    for (const item of preview) {
      const customerLabel = [item.phone, `${item.first_name} ${item.last_name}`.trim()].filter(Boolean).join(' / ');
      lines.push(`     ${item.purchase_date} | ${customerLabel} | ${item.sku} | ${item.product_name}`);
    }
  }
  if (seconds > 1) lines.push('   ⚠️ query ช้ากว่า 1 วิ — SQL Server Express ใช้ร่วมกับ POS');
  return lines.join('\n');
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    console.log('node customer-agent.mjs [--print-sql | --dry-run | --once] [--days N | --since YYYY-MM-DD | --full-scan]\nDefault: on-demand only when Customer page opens/focuses/refreshes.');
    return;
  }
  if (opts.printSql) {
    console.log(sqlForSsms(opts.days ?? DEFAULT_OVERLAP_DAYS));
    return;
  }

  const config = loadCustomerConfig(getEnv, { requireSupabase: !opts.dryRun });
  const [{ default: sql }, { createClient }] = await Promise.all([import('mssql'), import('@supabase/supabase-js')]);
  const source = createSource(config, sql);

  if (opts.dryRun) {
    try {
      const since = resolveSyncSince({
        overlapDays: config.overlapDays,
        initialDays: config.initialDays,
        days: opts.days ?? config.overlapDays,
        since: opts.since,
        fullScan: opts.fullScan,
      });
      const started = Date.now();
      const { rows, windows } = await source.fetchSince(since);
      const prepared = prepareCustomerRows(rows);
      const hash = customerSnapshotHash(since, prepared.items);
      console.log(describeDryRun({ since, windows, prepared, seconds: (Date.now() - started) / 1000, hash }));
    } finally {
      await source.close();
    }
    return;
  }

  const lock = await acquireCustomerAgentLock();
  if (!lock) {
    log('Customer Agent อีกตัวกำลังทำงานอยู่บนเครื่องนี้ — ไม่เปิดตัวซ้ำ');
    return;
  }

  let daemonStarted = false;
  try {
    const client = createClient(config.supabaseUrl, config.serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(60_000) }) },
    });

    const { data: statusRow, error: syncReadError } = await client
      .from('customer_history_sync')
      .select('*')
      .eq('id', 1)
      .maybeSingle();
    if (syncReadError || !statusRow) {
      throw new Error(`อ่านตาราง customer_history_sync ไม่ได้ — รัน customer-history-sync-setup.sql ใน Supabase แล้วหรือยัง? (${syncReadError?.message ?? 'ไม่พบแถว id = 1'})`);
    }
    if (!Object.hasOwn(statusRow, 'data_hash') || Number(statusRow.sync_version ?? 0) < 1) {
      throw new Error('ตาราง customer_history_sync ยังเป็นรุ่นเก่า — รัน customer-history-sync-setup.sql ใน Supabase ก่อนเริ่ม Agent');
    }

    let knownLatestDate = statusRow.latest_purchase_date ?? null;
    const resolveEffectiveSince = async () => {
      const dbLatest = await fetchLatestPurchaseDate(client);
      if (dbLatest && (!knownLatestDate || String(dbLatest).slice(0, 19) > String(knownLatestDate).slice(0, 19))) {
        knownLatestDate = dbLatest;
      }
      return resolveSyncSince({
        latestPurchaseDate: knownLatestDate,
        overlapDays: config.overlapDays,
        initialDays: config.initialDays,
        days: opts.days,
        since: opts.since,
        fullScan: opts.fullScan,
      });
    };

    const reportError = async message => {
      const { error } = await client.rpc('report_customer_history_sync_error', { p_message: message });
      if (error) log(`⚠️ บันทึกสถานะผิดพลาดไม่ได้: ${error.message}`);
    };

    const syncOnce = async (reason, { force = false } = {}) => {
      try {
        const started = Date.now();
        const since = await resolveEffectiveSince();
        const { rows } = await source.fetchSince(since);
        const prepared = prepareCustomerRows(rows);
        const result = await pushCustomerSnapshot(client, prepared.items, since, {
          force,
          latestPurchaseDate: prepared.latestPurchaseDate ?? knownLatestDate,
        });
        if (result.latestPurchaseDate) knownLatestDate = result.latestPurchaseDate;
        const elapsed = ((Date.now() - started) / 1000).toFixed(2);
        const summary = `ตั้งแต่ ${since.slice(0, 10)} · อ่าน ${prepared.stats.rawRows} → ${prepared.items.length} รายการ (${elapsed} วิ)`;
        if (!result.changed && result.written === 0) {
          log(`✓ ${reason} — ข้อมูลเหมือนเดิม ไม่เขียนซ้ำ · ${summary}`);
        } else {
          log(`✅ ${reason} — เพิ่ม/อัปเดต ${result.written} รายการ · ${summary}`);
        }
        return true;
      } catch (err) {
        log(`❌ ${reason} — ${err.name ?? 'Error'}${err.code ? ` ${err.code}` : ''}: ${err.message}`);
        await reportError(customerPublicErrorMessage(err)).catch(e => log(`⚠️ ${e.message}`));
        return false;
      }
    };

    rotateLogIfLarge();
    log(`▶ Customer Agent (${opts.once ? 'รอบเดียว' : 'รอคำขอ'})`);

    if (opts.once) {
      try {
        process.exitCode = (await syncOnce('ซิงค์รอบเดียว (--once)', { force: true })) ? 0 : 1;
      } finally {
        await source.close();
      }
      return;
    }

    daemonStarted = true;
    const runner = createSyncRunner(syncOnce);
    const pendingAtStart = unansweredRequestMs(statusRow);
    let lastRequestMs = pendingAtStart === null ? timestampMs(statusRow.refresh_requested_at) : null;
    let realtimeOk = false;
    let realtimeDownSince = Date.now();
    let pollFailed = false;

    const onRequestSeen = (requestedAt, reason) => {
      const requestedMs = timestampMs(requestedAt);
      if (requestedMs !== null && (lastRequestMs === null || requestedMs > lastRequestMs)) {
        lastRequestMs = requestedMs;
        void runner.request(reason);
      }
    };

    if (pendingAtStart !== null) {
      onRequestSeen(statusRow.refresh_requested_at, 'มีคำขอค้างตั้งแต่ก่อน Agent เริ่มทำงาน');
    } else {
      log('💤 รอเปิดหน้า Customer / กดรีเฟรช — ไม่มีคำขอ = ไม่ถาม MSSQL');
    }

    const catchUp = async reason => {
      let result;
      try {
        result = await client
          .from('customer_history_sync')
          .select('refresh_requested_at')
          .eq('id', 1)
          .maybeSingle();
      } catch (err) {
        result = { data: null, error: err };
      }
      if (result.error || !result.data) {
        if (!pollFailed) log(`⚠️ อ่านคำขอจาก Supabase ไม่ได้: ${result.error?.message ?? 'ไม่พบแถวสถานะ'} (ลองใหม่ทุก 30 วิ)`);
        pollFailed = true;
        return;
      }
      if (pollFailed) log('✓ อ่านคำขอจาก Supabase ได้อีกครั้ง');
      pollFailed = false;
      onRequestSeen(result.data.refresh_requested_at, reason);
    };

    const channel = client
      .channel('customer-history-agent')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'customer_history_sync' }, payload => {
        onRequestSeen(payload.new?.refresh_requested_at, 'หน้า Customer ขอข้อมูลล่าสุด');
      })
      .subscribe((status, err) => {
        if (status === 'SUBSCRIBED') {
          realtimeOk = true;
          log('🔌 Realtime พร้อม — รอคำขอจากหน้า Customer');
          void catchUp('เพิ่งต่อ Realtime (เก็บตกคำขอที่หลุดไป)');
        } else {
          if (realtimeOk) realtimeDownSince = Date.now();
          realtimeOk = false;
          log(`⚠️ Realtime ${status}${err ? `: ${err.message}` : ''} — ระหว่างนี้ยังรับคำขอได้จากการเช็ค Supabase ทุก 30 วิ`);
        }
      });

    // อ่านคำขอใน Supabase เท่านั้น — ไม่ใช่รอบถาม MSSQL
    const requestPoll = setInterval(
      () => void catchUp('หน้า Customer ขอข้อมูลล่าสุด (เช็คคิว Supabase ทุก 30 วิ)'),
      REQUEST_POLL_MS,
    );

    const watchdog = setInterval(() => {
      if (!realtimeOk && Date.now() - realtimeDownSince > REALTIME_DOWN_RESTART_MS) {
        log('🔁 Realtime หลุดนานเกิน 10 นาที — ออกให้ตัวเปิดเริ่มใหม่');
        void shutdown(2);
      }
    }, 30_000);

    const shutdown = async (code = 0) => {
      clearInterval(requestPoll);
      clearInterval(watchdog);
      await client.removeChannel(channel).catch(() => {});
      await source.close();
      await lock.release();
      process.exit(code);
    };

    process.once('SIGINT', () => void shutdown(0));
    process.once('SIGTERM', () => void shutdown(0));
  } finally {
    if (!daemonStarted) await lock.release();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  process.on('unhandledRejection', err => log(`⚠️ unhandledRejection: ${err?.stack ?? err}`));
  main().catch(err => {
    const hint = err?.name === 'ConnectionError' || err?.name === 'RequestError'
      ? `${customerPublicErrorMessage(err)} — `
      : '';
    log(`❌ ${hint}${err.message}`);
    process.exitCode = 1;
  });
}
