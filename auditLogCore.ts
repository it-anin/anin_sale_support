// ตรรกะบริสุทธิ์สำหรับระบบ Audit Log และ System Admin (ไม่มี React / Supabase import — ทดสอบด้วย node --test ได้โดยตรง)

export type AuditProfileId =
  | 'SRC'
  | 'KKL'
  | 'SSS'
  | 'SALE_ADMIN'
  | 'WAREHOUSE'
  | 'PURCHASING'
  | 'SYSTEM_ADMIN'
  | 'GUEST';

export type AuditEventType =
  | 'login'
  | 'logout'
  | 'session_start'
  | 'login_failed'
  | 'admin_unlock'
  | 'admin_unlock_failed'
  | 'create'
  | 'update'
  | 'delete'
  | 'upload'
  | 'print'
  | 'export'
  | 'admin_action';

export type AuditPageId =
  | 'login'
  | 'pricetag'
  | 'druglabel'
  | 'editprice'
  | 'stockcheck'
  | 'customerhistory'
  | 'outbound'
  | 'salesupport'
  | 'pendingdocs'
  | 'promotion'
  | 'systemadmin';

export interface SystemAdminSession {
  token: string;
  expiresAt: string;
}

export interface AuditLogRow {
  id: number;
  created_at: string;
  profile_id: string;
  event_type: string;
  page: string;
  summary: string;
  ip_address: string | null;
  device_id: string | null;
  device_info: string | null;
  device_label: string | null;
}

export interface AuditProfileSummary {
  profile_id: string;
  last_seen_at: string | null;
  last_event_type: string | null;
  last_page: string | null;
  last_ip: string | null;
  last_device_id: string | null;
  last_device_label: string | null;
  last_device_info: string | null;
  today_count: number;
}

export interface AuditDeviceLabel {
  device_id: string;
  label: string;
  updated_at: string;
}

export interface AuditFilter {
  profileId: string;
  eventType: string;
  page: string;
  dateFrom: string;
  dateTo: string;
  search: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const DEVICE_ID_STORAGE_KEY = 'anin_audit_device_id';
export const SESSION_MARKER_STORAGE_KEY = 'anin_audit_session_v1';
export const SYSADMIN_SESSION_STORAGE_KEY = 'anin_sysadmin_session_v1';

// ตัดอักขระที่สับสนง่าย (0/O/1/I) ออก เพื่อให้อ่าน Device ID ในตารางและตั้งชื่อเครื่องได้ชัดเจน
const DEVICE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEVICE_ID_PATTERN = /^DEV-[A-Z0-9]{6,12}$/;

export const STORE_DASHBOARD_PROFILES = [
  'SRC',
  'KKL',
  'SSS',
  'SALE_ADMIN',
  'WAREHOUSE',
  'PURCHASING',
] as const;

export const AUDIT_PROFILE_LABELS: Record<string, string> = {
  SRC: 'SRC',
  KKL: 'KKL',
  SSS: 'SSS',
  SALE_ADMIN: 'Sale Admin',
  WAREHOUSE: 'คลังสินค้า',
  PURCHASING: 'จัดซื้อ',
  SYSTEM_ADMIN: 'System Admin',
  GUEST: 'ผู้เยี่ยมชม',
};

export type AuditBadgeTone = 'auth' | 'create' | 'update' | 'delete' | 'print' | 'admin' | 'warn';

export const AUDIT_EVENT_META: Record<AuditEventType, { label: string; tone: AuditBadgeTone }> = {
  login: { label: 'เข้าสู่ระบบ', tone: 'auth' },
  logout: { label: 'ออกจากระบบ', tone: 'auth' },
  session_start: { label: 'เปิดใช้งานรอบใหม่', tone: 'auth' },
  login_failed: { label: 'รหัสผ่านไม่ถูกต้อง', tone: 'warn' },
  admin_unlock: { label: 'ปลดล็อก Admin', tone: 'admin' },
  admin_unlock_failed: { label: 'ปลดล็อก Admin ไม่สำเร็จ', tone: 'warn' },
  create: { label: 'เพิ่มข้อมูล', tone: 'create' },
  update: { label: 'แก้ไขข้อมูล', tone: 'update' },
  delete: { label: 'ลบข้อมูล', tone: 'delete' },
  upload: { label: 'อัปโหลดไฟล์', tone: 'create' },
  print: { label: 'สั่งพิมพ์', tone: 'print' },
  export: { label: 'ส่งออกไฟล์', tone: 'print' },
  admin_action: { label: 'คำสั่งผู้ดูแลระบบ', tone: 'admin' },
};

export const AUDIT_PAGE_LABELS: Record<AuditPageId, string> = {
  login: 'เข้าสู่ระบบ',
  pricetag: 'Price',
  druglabel: 'Label',
  editprice: 'Edit Price',
  stockcheck: 'Stock',
  customerhistory: 'Customer',
  outbound: 'Outbound',
  salesupport: 'Support',
  pendingdocs: 'Pending',
  promotion: 'Promotion',
  systemadmin: 'System Admin',
};

export function auditProfileLabel(profileId: string): string {
  return AUDIT_PROFILE_LABELS[profileId] ?? profileId;
}

export function auditEventMeta(eventType: string): { label: string; tone: AuditBadgeTone } {
  return AUDIT_EVENT_META[eventType as AuditEventType] ?? { label: eventType, tone: 'auth' };
}

export function auditPageLabel(page: string): string {
  return AUDIT_PAGE_LABELS[page as AuditPageId] ?? page;
}

function defaultLocalStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function defaultSessionStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function generateDeviceId(randomBytes?: Uint8Array): string {
  const bytes = randomBytes ?? (() => {
    const out = new Uint8Array(8);
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(out);
    } else {
      for (let i = 0; i < out.length; i++) out[i] = Math.floor(Math.random() * 256);
    }
    return out;
  })();
  let suffix = '';
  for (let i = 0; i < 8; i++) {
    suffix += DEVICE_ALPHABET[bytes[i % bytes.length] % DEVICE_ALPHABET.length];
  }
  return `DEV-${suffix}`;
}

export function getOrCreateDeviceId(storage: StorageLike | null = defaultLocalStorage()): string {
  if (!storage) return generateDeviceId();
  try {
    const existing = storage.getItem(DEVICE_ID_STORAGE_KEY)?.trim() ?? '';
    if (DEVICE_ID_PATTERN.test(existing)) return existing;
    const created = generateDeviceId();
    storage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateDeviceId();
  }
}

export function detectDeviceInfo(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
): string {
  const ua = userAgent || '';
  if (!ua) return 'Unknown';

  let os = 'Unknown OS';
  if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile/i.test(ua))) os = 'iPadOS';
  else if (/iPhone|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/EdgA?|EdgiOS|Edge/i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Line\//i.test(ua)) browser = 'LINE';
  else if (/Firefox\/|FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/Chrome\/|CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return `${os} · ${browser}`;
}

export function bangkokDateKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const year = parts.find(p => p.type === 'year')?.value ?? '1970';
  const month = parts.find(p => p.type === 'month')?.value ?? '01';
  const day = parts.find(p => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function bangkokDateOffset(daysOffset: number, now: Date = new Date()): string {
  return bangkokDateKey(new Date(now.getTime() + daysOffset * 86_400_000));
}

// ใช้ sessionStorage กันการยิง session_start ซ้ำตอนกด F5 แต่ยังจับได้เมื่อเปิดแท็บ/เบราว์เซอร์ใหม่หรือขึ้นวันใหม่เวลาไทย
export function shouldLogSessionStart(
  profileId: string,
  storage: StorageLike | null = defaultSessionStorage(),
  now: Date = new Date(),
): boolean {
  const expected = `${profileId}|${bangkokDateKey(now)}`;
  if (!storage) return true;
  try {
    return storage.getItem(SESSION_MARKER_STORAGE_KEY) !== expected;
  } catch {
    return true;
  }
}

export function markSessionStarted(
  profileId: string,
  storage: StorageLike | null = defaultSessionStorage(),
  now: Date = new Date(),
): void {
  if (!storage) return;
  try {
    storage.setItem(SESSION_MARKER_STORAGE_KEY, `${profileId}|${bangkokDateKey(now)}`);
  } catch {
    /* ignore */
  }
}

export function clearSessionMarker(storage: StorageLike | null = defaultSessionStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(SESSION_MARKER_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function loadSystemAdminSession(
  storage: StorageLike | null = defaultSessionStorage(),
  nowMs: number = Date.now(),
): SystemAdminSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SYSADMIN_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SystemAdminSession>;
    const token = typeof parsed?.token === 'string' ? parsed.token.trim() : '';
    const expiresAt = typeof parsed?.expiresAt === 'string' ? parsed.expiresAt : '';
    const expMs = Date.parse(expiresAt);
    if (!token || !Number.isFinite(expMs) || expMs <= nowMs) {
      storage.removeItem(SYSADMIN_SESSION_STORAGE_KEY);
      return null;
    }
    return { token, expiresAt };
  } catch {
    try {
      storage.removeItem(SYSADMIN_SESSION_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    return null;
  }
}

export function saveSystemAdminSession(
  session: SystemAdminSession,
  storage: StorageLike | null = defaultSessionStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(SYSADMIN_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    /* ignore */
  }
}

export function clearSystemAdminSession(storage: StorageLike | null = defaultSessionStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(SYSADMIN_SESSION_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function formatBangkokDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatRelativeThai(iso: string | null | undefined, nowMs: number = Date.now()): string {
  if (!iso) return 'ยังไม่มีประวัติ';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '—';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'เมื่อสักครู่';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} นาทีที่แล้ว`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} ชม. ที่แล้ว`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} วันที่แล้ว`;
}

// ป้องกัน Excel formula injection (=, +, -, @, tab, cr) และ escape double-quotes
export function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildAuditCsv(rows: readonly AuditLogRow[]): string {
  const headers = [
    'วัน-เวลา (ไทย)',
    'รหัสโปรไฟล์',
    'ประเภทเหตุการณ์',
    'หน้า',
    'รายละเอียดสรุป',
    'Public IP',
    'Device ID',
    'ชื่อเครื่อง',
    'OS / Browser',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(
      [
        formatBangkokDateTime(row.created_at),
        auditProfileLabel(row.profile_id),
        auditEventMeta(row.event_type).label,
        auditPageLabel(row.page),
        row.summary,
        row.ip_address ?? '',
        row.device_id ?? '',
        row.device_label ?? '',
        row.device_info ?? '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  // ใส่ UTF-8 BOM ให้ Microsoft Excel เปิดภาษาไทยได้ถูกต้องโดยไม่เพี้ยน
  return '\uFEFF' + lines.join('\r\n');
}

export function compactSummary(parts: readonly (string | number | null | undefined)[], maxLen = 280): string {
  const text = parts
    .map(p => String(p ?? '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' · ');
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 1) + '…';
}
