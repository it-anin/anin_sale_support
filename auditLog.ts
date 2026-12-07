// โมดูลเชื่อม Supabase RPC สำหรับระบบ Audit Log และ System Admin
// ทุกฟังก์ชันเขียน Log เป็น best-effort และ await เสมอ (query builder ของ Supabase ต้อง await จึงจะส่งจริง)
// ห้ามทำให้การทำงานหลักของหน้าเว็บพังหากยังไม่ได้รัน audit-log-setup.sql หรือเครือข่ายขัดข้อง

import { supabase } from './supabase';
import { loadAuthProfile } from './auth';
import {
  getOrCreateDeviceId,
  detectDeviceInfo,
  compactSummary,
  type AuditDeviceLabel,
  type AuditEventType,
  type AuditFilter,
  type AuditLogRow,
  type AuditPageId,
  type AuditProfileId,
  type AuditProfileSummary,
  type SystemAdminSession,
} from './auditLogCore';

export * from './auditLogCore';

// ถ้า Supabase ยังไม่มี RPC write_audit_log (ยังไม่รัน audit-log-setup.sql) ให้หยุดยิงซ้ำในแท็บนี้
let writeRpcMissing = false;

function isMissingRpcError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === '42883' || err.code === 'PGRST202') return true;
  return /could not find the function/i.test(err.message ?? '');
}

export interface LogAuditParams {
  profileId?: AuditProfileId | string | null;
  eventType: AuditEventType;
  page: AuditPageId;
  summary: string;
}

export function currentActorProfileId(explicit?: string | null): AuditProfileId {
  const candidate = (explicit ?? loadAuthProfile()?.id ?? 'GUEST').trim().toUpperCase();
  if (
    candidate === 'SRC' ||
    candidate === 'KKL' ||
    candidate === 'SSS' ||
    candidate === 'SALE_ADMIN' ||
    candidate === 'WAREHOUSE' ||
    candidate === 'PURCHASING' ||
    candidate === 'GUEST'
  ) {
    return candidate;
  }
  return 'GUEST';
}

export async function logAuditEvent(params: LogAuditParams): Promise<void> {
  if (writeRpcMissing) return;
  const summary = compactSummary([params.summary], 300);
  if (!summary) return;

  const profileId = currentActorProfileId(params.profileId);
  try {
    const { error } = await supabase.rpc('write_audit_log', {
      p_profile_id: profileId,
      p_event_type: params.eventType,
      p_page: params.page,
      p_summary: summary,
      p_device_id: getOrCreateDeviceId(),
      p_device_info: detectDeviceInfo(),
    });
    if (isMissingRpcError(error)) {
      writeRpcMissing = true;
    }
  } catch {
    // best-effort: ห้ามรบกวนการทำงานหลักของพนักงาน
  }
}

export interface SystemAdminLoginResult {
  ok: boolean;
  session?: SystemAdminSession;
  error?: string;
}

export async function systemAdminLogin(password: string): Promise<SystemAdminLoginResult> {
  try {
    const { data, error } = await supabase.rpc('system_admin_login', {
      p_password: password,
      p_device_id: getOrCreateDeviceId(),
      p_device_info: detectDeviceInfo(),
    });
    if (error) {
      if (isMissingRpcError(error)) {
        return { ok: false, error: 'ยังไม่ได้ติดตั้งระบบ Audit Log ใน Supabase (รัน audit-log-setup.sql ก่อน)' };
      }
      return { ok: false, error: error.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้' };
    }
    const payload = data as { ok?: boolean; token?: string; expires_at?: string; error?: string } | null;
    if (payload?.ok && payload.token && payload.expires_at) {
      return { ok: true, session: { token: payload.token, expiresAt: payload.expires_at } };
    }
    return { ok: false, error: payload?.error || 'รหัสผ่านไม่ถูกต้อง' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้' };
  }
}

export async function verifySystemAdminSession(token: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc('verify_system_admin_session', { p_token: token });
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

export async function systemAdminLogout(token: string): Promise<void> {
  try {
    await supabase.rpc('system_admin_logout', {
      p_token: token,
      p_device_id: getOrCreateDeviceId(),
      p_device_info: detectDeviceInfo(),
    });
  } catch {
    // ignore
  }
}

export async function logSystemAdminAction(
  token: string,
  params: { eventType: 'admin_action' | 'export' | 'update'; page: 'systemadmin' | 'pricetag' | 'promotion'; summary: string },
): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc('log_system_admin_action', {
      p_token: token,
      p_event_type: params.eventType,
      p_page: params.page,
      p_summary: compactSummary([params.summary], 300),
      p_device_id: getOrCreateDeviceId(),
      p_device_info: detectDeviceInfo(),
    });
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

export interface AuditDashboardResult {
  ok: boolean;
  unauthorized?: boolean;
  error?: string;
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  rows: AuditLogRow[];
  profileSummary: AuditProfileSummary[] | null;
  deviceLabels: AuditDeviceLabel[] | null;
}

export async function fetchAuditDashboard(
  token: string,
  filter: AuditFilter,
  options: { limit?: number; offset?: number; includeSummary?: boolean } = {},
): Promise<AuditDashboardResult> {
  const limit = options.limit ?? 50;
  const offset = options.offset ?? 0;
  const includeSummary = options.includeSummary ?? true;
  try {
    const { data, error } = await supabase.rpc('get_audit_dashboard', {
      p_token: token,
      p_profile_id: filter.profileId || null,
      p_event_type: filter.eventType || null,
      p_page: filter.page || null,
      p_date_from: filter.dateFrom || null,
      p_date_to: filter.dateTo || null,
      p_search: filter.search.trim() || null,
      p_limit: limit,
      p_offset: offset,
      p_include_summary: includeSummary,
    });
    if (error) {
      return {
        ok: false,
        error: isMissingRpcError(error)
          ? 'ยังไม่ได้รัน audit-log-setup.sql ใน Supabase'
          : error.message,
        total: 0,
        limit,
        offset,
        hasMore: false,
        rows: [],
        profileSummary: null,
        deviceLabels: null,
      };
    }
    const payload = data as {
      ok?: boolean;
      error?: string;
      total?: number;
      limit?: number;
      offset?: number;
      has_more?: boolean;
      rows?: AuditLogRow[];
      profile_summary?: AuditProfileSummary[] | null;
      device_labels?: AuditDeviceLabel[] | null;
    } | null;

    if (!payload?.ok) {
      return {
        ok: false,
        unauthorized: payload?.error === 'unauthorized',
        error: payload?.error === 'unauthorized' ? 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' : (payload?.error || 'โหลดข้อมูลไม่สำเร็จ'),
        total: 0,
        limit,
        offset,
        hasMore: false,
        rows: [],
        profileSummary: null,
        deviceLabels: null,
      };
    }

    return {
      ok: true,
      total: Number(payload.total ?? 0),
      limit: Number(payload.limit ?? limit),
      offset: Number(payload.offset ?? offset),
      hasMore: Boolean(payload.has_more),
      rows: Array.isArray(payload.rows) ? payload.rows : [],
      profileSummary: Array.isArray(payload.profile_summary) ? payload.profile_summary : null,
      deviceLabels: Array.isArray(payload.device_labels) ? payload.device_labels : null,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'โหลดข้อมูลไม่สำเร็จ',
      total: 0,
      limit,
      offset,
      hasMore: false,
      rows: [],
      profileSummary: null,
      deviceLabels: null,
    };
  }
}

export interface ExportAuditLogsResult {
  ok: boolean;
  unauthorized?: boolean;
  error?: string;
  count: number;
  truncated: boolean;
  rows: AuditLogRow[];
}

export async function exportAuditLogs(token: string, filter: AuditFilter): Promise<ExportAuditLogsResult> {
  try {
    const { data, error } = await supabase.rpc('export_audit_logs', {
      p_token: token,
      p_profile_id: filter.profileId || null,
      p_event_type: filter.eventType || null,
      p_page: filter.page || null,
      p_date_from: filter.dateFrom || null,
      p_date_to: filter.dateTo || null,
      p_search: filter.search.trim() || null,
      p_device_id: getOrCreateDeviceId(),
      p_device_info: detectDeviceInfo(),
    });
    if (error) {
      return { ok: false, error: error.message, count: 0, truncated: false, rows: [] };
    }
    const payload = data as {
      ok?: boolean;
      error?: string;
      count?: number;
      truncated?: boolean;
      rows?: AuditLogRow[];
    } | null;
    if (!payload?.ok) {
      return {
        ok: false,
        unauthorized: payload?.error === 'unauthorized',
        error: payload?.error === 'unauthorized' ? 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' : (payload?.error || 'ส่งออกไม่สำเร็จ'),
        count: 0,
        truncated: false,
        rows: [],
      };
    }
    return {
      ok: true,
      count: Number(payload.count ?? 0),
      truncated: Boolean(payload.truncated),
      rows: Array.isArray(payload.rows) ? payload.rows : [],
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'ส่งออกไม่สำเร็จ',
      count: 0,
      truncated: false,
      rows: [],
    };
  }
}

export async function saveAuditDeviceLabel(
  token: string,
  deviceId: string,
  label: string,
): Promise<{ ok: boolean; unauthorized?: boolean; error?: string; label?: string | null }> {
  try {
    const { data, error } = await supabase.rpc('set_audit_device_label', {
      p_token: token,
      p_device_id: deviceId,
      p_label: label,
      p_actor_device_id: getOrCreateDeviceId(),
      p_actor_info: detectDeviceInfo(),
    });
    if (error) return { ok: false, error: error.message };
    const payload = data as { ok?: boolean; error?: string; label?: string | null } | null;
    if (!payload?.ok) {
      return {
        ok: false,
        unauthorized: payload?.error === 'unauthorized',
        error: payload?.error === 'unauthorized' ? 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' : (payload?.error || 'บันทึกไม่สำเร็จ'),
      };
    }
    return { ok: true, label: payload.label ?? null };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ' };
  }
}
