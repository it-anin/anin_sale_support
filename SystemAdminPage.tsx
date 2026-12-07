import { useState, useEffect, useCallback, useRef } from 'react';
import { AnimatedLogoText } from './AnimatedLogo';
import { supabase } from './supabase';
import {
  AUDIT_EVENT_META,
  AUDIT_PAGE_LABELS,
  AUDIT_PROFILE_LABELS,
  STORE_DASHBOARD_PROFILES,
  auditEventMeta,
  auditPageLabel,
  auditProfileLabel,
  bangkokDateKey,
  bangkokDateOffset,
  buildAuditCsv,
  exportAuditLogs,
  fetchAuditDashboard,
  formatBangkokDateTime,
  formatRelativeThai,
  logSystemAdminAction,
  saveAuditDeviceLabel,
  type AuditDeviceLabel,
  type AuditEventType,
  type AuditFilter,
  type AuditLogRow,
  type AuditPageId,
  type AuditProfileSummary,
  type SystemAdminSession,
} from './auditLog';
import './SystemAdminPage.css';

const PAGE_SIZE = 50;

const EMPTY_FILTER: AuditFilter = {
  profileId: '',
  eventType: '',
  page: '',
  dateFrom: '',
  dateTo: '',
  search: '',
};

const PROFILE_OPTIONS = [
  'SRC',
  'KKL',
  'SSS',
  'SALE_ADMIN',
  'WAREHOUSE',
  'PURCHASING',
  'SYSTEM_ADMIN',
  'GUEST',
] as const;

const EVENT_OPTIONS = Object.keys(AUDIT_EVENT_META) as AuditEventType[];
const PAGE_OPTIONS = Object.keys(AUDIT_PAGE_LABELS) as AuditPageId[];

interface Props {
  session: SystemAdminSession;
  onLogout: (expired?: boolean) => void;
}

interface DeviceModalState {
  deviceId: string;
  deviceInfo: string | null;
  currentLabel: string;
}

export function SystemAdminPage({ session, onLogout }: Props) {
  const [draftFilter, setDraftFilter] = useState<AuditFilter>(EMPTY_FILTER);
  const [appliedFilter, setAppliedFilter] = useState<AuditFilter>(EMPTY_FILTER);
  const [pageIdx, setPageIdx] = useState(0);

  const [rows, setRows] = useState<AuditLogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [profileSummary, setProfileSummary] = useState<AuditProfileSummary[]>([]);
  const [deviceLabels, setDeviceLabels] = useState<AuditDeviceLabel[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastLoadedAt, setLastLoadedAt] = useState<string | null>(null);

  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState('');

  const [priceBusy, setPriceBusy] = useState(false);
  const [promoBusy, setPromoBusy] = useState(false);
  const [actionStatus, setActionStatus] = useState<{ text: string; isError?: boolean } | null>(null);

  const [deviceModal, setDeviceModal] = useState<DeviceModalState | null>(null);
  const [deviceLabelInput, setDeviceLabelInput] = useState('');
  const [deviceSaving, setDeviceSaving] = useState(false);
  const [deviceError, setDeviceError] = useState('');
  const [showLabelsDrawer, setShowLabelsDrawer] = useState(false);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const loadData = useCallback(
    async (filter: AuditFilter, pageIndex: number, includeSummary: boolean) => {
      setLoading(true);
      setError('');
      const res = await fetchAuditDashboard(session.token, filter, {
        limit: PAGE_SIZE,
        offset: pageIndex * PAGE_SIZE,
        includeSummary,
      });
      if (!mountedRef.current) return;
      setLoading(false);
      if (res.unauthorized) {
        onLogout(true);
        return;
      }
      if (!res.ok) {
        setError(res.error || 'โหลดประวัติการใช้งานไม่สำเร็จ');
        return;
      }
      setRows(res.rows);
      setTotal(res.total);
      setHasMore(res.hasMore);
      if (res.profileSummary) setProfileSummary(res.profileSummary);
      if (res.deviceLabels) setDeviceLabels(res.deviceLabels);
      setLastLoadedAt(new Date().toISOString());
    },
    [session.token, onLogout],
  );

  // โหลดครั้งแรกเมื่อเข้าหน้า System Admin (ไม่ตั้ง polling อัตโนมัติเพื่อประหยัดโควต้า Supabase Free)
  useEffect(() => {
    void loadData(EMPTY_FILTER, 0, true);
  }, [loadData]);

  // ปิด modal ตั้งชื่อเครื่องด้วยปุ่ม Escape
  useEffect(() => {
    if (!deviceModal && !showLabelsDrawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (deviceModal && !deviceSaving) setDeviceModal(null);
        else if (showLabelsDrawer) setShowLabelsDrawer(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deviceModal, deviceSaving, showLabelsDrawer]);

  const applyFilter = (next: AuditFilter, includeSummary = false) => {
    setDraftFilter(next);
    setAppliedFilter(next);
    setPageIdx(0);
    setExportMessage('');
    void loadData(next, 0, includeSummary);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    applyFilter(draftFilter, false);
  };

  const handleResetFilters = () => {
    applyFilter(EMPTY_FILTER, true);
  };

  const handleQuickDate = (preset: 'today' | '7d' | '30d' | 'all') => {
    const today = bangkokDateKey();
    const next: AuditFilter = {
      ...draftFilter,
      dateFrom:
        preset === 'today' ? today :
        preset === '7d' ? bangkokDateOffset(-6) :
        preset === '30d' ? bangkokDateOffset(-29) : '',
      dateTo: preset === 'all' ? '' : today,
    };
    applyFilter(next, false);
  };

  const handleCardFilter = (profileId: string) => {
    const nextProfile = appliedFilter.profileId === profileId ? '' : profileId;
    const next: AuditFilter = { ...draftFilter, profileId: nextProfile };
    applyFilter(next, false);
  };

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 0 || loading) return;
    setPageIdx(nextPage);
    void loadData(appliedFilter, nextPage, false);
  };

  const handleRefresh = () => {
    setExportMessage('');
    void loadData(appliedFilter, pageIdx, true);
  };

  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    setExportMessage('');
    const res = await exportAuditLogs(session.token, appliedFilter);
    if (!mountedRef.current) return;
    setExporting(false);
    if (res.unauthorized) {
      onLogout(true);
      return;
    }
    if (!res.ok) {
      setExportMessage(`ส่งออกไม่สำเร็จ: ${res.error || 'ไม่ทราบสาเหตุ'}`);
      return;
    }
    if (res.count === 0) {
      setExportMessage('ไม่มีรายการตามตัวกรองที่เลือก');
      return;
    }
    const csv = buildAuditCsv(res.rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `anin-audit-log-${bangkokDateKey()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setExportMessage(
      res.truncated
        ? `ส่งออกแล้ว ${res.count.toLocaleString()} รายการ (จำกัดสูงสุด 5,000 รายการต่อครั้ง — กรองช่วงวันที่เพื่อดึงเพิ่ม)`
        : `ส่งออก CSV เรียบร้อย ${res.count.toLocaleString()} รายการ`,
    );
  };

  const handleTriggerPriceRefresh = async () => {
    if (priceBusy) return;
    setPriceBusy(true);
    setActionStatus(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('request_price_refresh');
      if (rpcErr) throw rpcErr;
      const accepted = data === true;
      await logSystemAdminAction(session.token, {
        eventType: 'admin_action',
        page: 'pricetag',
        summary: accepted
          ? 'สั่งอัปเดตข้อมูลป้ายราคาเร่งด่วน (ส่งคำขอไปยัง Price Agent)'
          : 'กดอัปเดตข้อมูลป้ายราคาเร่งด่วน (มีคำขอรออยู่แล้ว)',
      });
      if (!mountedRef.current) return;
      setActionStatus({
        text: accepted
          ? 'ส่งคำขออัปเดตข้อมูลป้ายราคาไปยัง Price Agent แล้ว'
          : 'มีคำขออัปเดตป้ายราคากำลังรออยู่แล้ว (Price Agent จะซิงค์ภายในไม่กี่วินาที)',
      });
    } catch (err) {
      if (!mountedRef.current) return;
      setActionStatus({
        text: `สั่งอัปเดตป้ายราคาไม่สำเร็จ: ${err instanceof Error ? err.message : 'ไม่ทราบสาเหตุ'}`,
        isError: true,
      });
    } finally {
      if (mountedRef.current) setPriceBusy(false);
    }
  };

  const handleTriggerPromoRefresh = async () => {
    if (promoBusy) return;
    setPromoBusy(true);
    setActionStatus(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('request_promotion_refresh');
      if (rpcErr) throw rpcErr;
      const accepted = data === true;
      await logSystemAdminAction(session.token, {
        eventType: 'admin_action',
        page: 'promotion',
        summary: accepted
          ? 'สั่งอัปเดตข้อมูลโปรโมชั่นเร่งด่วน (ส่งคำขอไปยัง Promotion Agent)'
          : 'กดอัปเดตข้อมูลโปรโมชั่นเร่งด่วน (มีคำขอรออยู่แล้ว)',
      });
      if (!mountedRef.current) return;
      setActionStatus({
        text: accepted
          ? 'ส่งคำขออัปเดตข้อมูลโปรโมชั่นไปยัง Promotion Agent แล้ว'
          : 'มีคำขออัปเดตโปรโมชั่นกำลังรออยู่แล้ว (Promotion Agent จะซิงค์ภายในไม่กี่วินาที)',
      });
    } catch (err) {
      if (!mountedRef.current) return;
      setActionStatus({
        text: `สั่งอัปเดตโปรโมชั่นไม่สำเร็จ: ${err instanceof Error ? err.message : 'ไม่ทราบสาเหตุ'}`,
        isError: true,
      });
    } finally {
      if (mountedRef.current) setPromoBusy(false);
    }
  };

  const openDeviceModal = (deviceId: string, deviceInfo: string | null, currentLabel: string | null) => {
    setDeviceModal({ deviceId, deviceInfo, currentLabel: currentLabel ?? '' });
    setDeviceLabelInput(currentLabel ?? '');
    setDeviceError('');
  };

  const handleSaveDeviceLabel = async (nextLabel: string) => {
    if (!deviceModal || deviceSaving) return;
    setDeviceSaving(true);
    setDeviceError('');
    const res = await saveAuditDeviceLabel(session.token, deviceModal.deviceId, nextLabel);
    if (!mountedRef.current) return;
    setDeviceSaving(false);
    if (res.unauthorized) {
      onLogout(true);
      return;
    }
    if (!res.ok) {
      setDeviceError(res.error || 'บันทึกชื่อเครื่องไม่สำเร็จ');
      return;
    }
    const resolvedLabel = res.label ?? null;
    const targetId = deviceModal.deviceId;
    setRows(prev => prev.map(r => (r.device_id === targetId ? { ...r, device_label: resolvedLabel } : r)));
    setProfileSummary(prev =>
      prev.map(s => (s.last_device_id === targetId ? { ...s, last_device_label: resolvedLabel } : s)),
    );
    setDeviceLabels(prev => {
      const rest = prev.filter(d => d.device_id !== targetId);
      if (!resolvedLabel) return rest;
      return [{ device_id: targetId, label: resolvedLabel, updated_at: new Date().toISOString() }, ...rest];
    });
    setDeviceModal(null);
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const startItem = total === 0 ? 0 : pageIdx * PAGE_SIZE + 1;
  const endItem = Math.min(total, (pageIdx + 1) * PAGE_SIZE);

  const summaryByProfile = new Map(profileSummary.map(item => [item.profile_id, item]));
  const totalTodayCount = profileSummary.reduce((sum, s) => sum + (s.today_count || 0), 0);

  return (
    <div className="sysadmin-page">
      <div className="app-userbar">
        <span className="app-userbar-icon" aria-hidden="true">🛡️</span>
        <span className="app-userbar-name">System Admin</span>
        <span className="sysadmin-userbar-exp" title="ออกจากระบบอัตโนมัติเมื่อปิดแท็บหรือครบ 12 ชม.">
          หมดอายุ {formatBangkokDateTime(session.expiresAt)}
        </span>
        <button
          type="button"
          className="app-userbar-logout"
          onClick={() => onLogout(false)}
          title="ออกจากระบบ System Admin"
        >
          ออกจากระบบ
        </button>
      </div>

      <header className="hero-header sysadmin-hero">
        <div className="hero-content sysadmin-hero-content">
          <h1 className="logo-premium">
            <AnimatedLogoText text="SYSTEM ADMIN" />
          </h1>
          <div className="tagline-row">
            <p className="tagline">ประวัติการใช้งานระบบ (Audit Log) และคำสั่งดูแลระบบ</p>
          </div>
          <div className="sysadmin-hero-actions">
            <button
              type="button"
              className="sysadmin-hero-btn"
              onClick={() => { void handleTriggerPriceRefresh(); }}
              disabled={priceBusy}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M20 7v5h-5M4 17v-5h5" />
                <path d="M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3A7 7 0 0 0 18 17" />
              </svg>
              {priceBusy ? 'กำลังส่งคำขอ…' : 'อัปเดตป้ายราคาเร่งด่วน'}
            </button>
            <button
              type="button"
              className="sysadmin-hero-btn"
              onClick={() => { void handleTriggerPromoRefresh(); }}
              disabled={promoBusy}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M20 7v5h-5M4 17v-5h5" />
                <path d="M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3A7 7 0 0 0 18 17" />
              </svg>
              {promoBusy ? 'กำลังส่งคำขอ…' : 'อัปเดตโปรโมชั่นเร่งด่วน'}
            </button>
            <button
              type="button"
              className="sysadmin-hero-btn sysadmin-hero-btn--ghost"
              onClick={() => setShowLabelsDrawer(true)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="4" width="18" height="12" rx="2" />
                <path d="M8 20h8M12 16v4" />
              </svg>
              ชื่อเครื่องที่ตั้งไว้ ({deviceLabels.length})
            </button>
          </div>
          {actionStatus && (
            <div
              className={`sysadmin-action-toast${actionStatus.isError ? ' is-error' : ''}`}
              role="status"
              aria-live="polite"
            >
              {actionStatus.text}
            </div>
          )}
        </div>
      </header>

      <main className="sysadmin-main">
        {/* แผงสรุปสถานะล่าสุดของทั้ง 6 รหัส */}
        <section className="sysadmin-section" aria-label="สรุปการใช้งานล่าสุดของแต่ละรหัส">
          <div className="sysadmin-section-head">
            <div>
              <h2>สถานะการใช้งานล่าสุดของทั้ง 6 รหัส</h2>
              <p className="sysadmin-section-sub">
                กิจกรรมวันนี้รวม <strong>{totalTodayCount.toLocaleString()}</strong> รายการ · คลิกการ์ดเพื่อกรองดูเฉพาะรหัสนั้น · เก็บย้อนหลัง 30 วัน (ล้างทุกวันที่ 1 ของเดือน)
              </p>
            </div>
            {lastLoadedAt && (
              <span className="sysadmin-updated-pill">
                อัปเดตเมื่อ {formatBangkokDateTime(lastLoadedAt)}
              </span>
            )}
          </div>

          <div className="sysadmin-summary-grid">
            {STORE_DASHBOARD_PROFILES.map(pid => {
              const item = summaryByProfile.get(pid);
              const isSelected = appliedFilter.profileId === pid;
              const deviceDisplay = item?.last_device_label || item?.last_device_id || '—';
              return (
                <button
                  key={pid}
                  type="button"
                  className={`sysadmin-profile-card${isSelected ? ' is-active' : ''}`}
                  onClick={() => handleCardFilter(pid)}
                  aria-pressed={isSelected}
                >
                  <div className="sysadmin-profile-top">
                    <span className="sysadmin-profile-name">{auditProfileLabel(pid)}</span>
                    <span className={`sysadmin-today-badge${(item?.today_count ?? 0) > 0 ? ' has-activity' : ''}`}>
                      วันนี้ {(item?.today_count ?? 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="sysadmin-profile-time">
                    <strong>{formatRelativeThai(item?.last_seen_at)}</strong>
                    <span>{formatBangkokDateTime(item?.last_seen_at)}</span>
                  </div>
                  <div className="sysadmin-profile-meta">
                    <span className="sysadmin-meta-device" title={item?.last_device_id ?? undefined}>
                      {deviceDisplay}
                    </span>
                    <span className="sysadmin-meta-sub">
                      {item?.last_ip ? `IP ${item.last_ip}` : '—'}
                      {item?.last_device_info ? ` · ${item.last_device_info}` : ''}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* แถบตัวกรองและค้นหา */}
        <section className="sysadmin-card sysadmin-filter-card" aria-label="ตัวกรองประวัติการใช้งาน">
          <form onSubmit={handleSearchSubmit} className="sysadmin-filter-form">
            <div className="sysadmin-filter-row">
              <label className="sysadmin-field">
                <span>รหัสโปรไฟล์</span>
                <select
                  value={draftFilter.profileId}
                  onChange={e => setDraftFilter(f => ({ ...f, profileId: e.target.value }))}
                >
                  <option value="">ทั้งหมด</option>
                  {PROFILE_OPTIONS.map(pid => (
                    <option key={pid} value={pid}>{AUDIT_PROFILE_LABELS[pid] ?? pid}</option>
                  ))}
                </select>
              </label>

              <label className="sysadmin-field">
                <span>ประเภทเหตุการณ์</span>
                <select
                  value={draftFilter.eventType}
                  onChange={e => setDraftFilter(f => ({ ...f, eventType: e.target.value }))}
                >
                  <option value="">ทั้งหมด</option>
                  {EVENT_OPTIONS.map(ev => (
                    <option key={ev} value={ev}>{AUDIT_EVENT_META[ev].label}</option>
                  ))}
                </select>
              </label>

              <label className="sysadmin-field">
                <span>หน้า</span>
                <select
                  value={draftFilter.page}
                  onChange={e => setDraftFilter(f => ({ ...f, page: e.target.value }))}
                >
                  <option value="">ทั้งหมด</option>
                  {PAGE_OPTIONS.map(pg => (
                    <option key={pg} value={pg}>{AUDIT_PAGE_LABELS[pg]}</option>
                  ))}
                </select>
              </label>

              <label className="sysadmin-field">
                <span>ตั้งแต่วันที่</span>
                <input
                  type="date"
                  value={draftFilter.dateFrom}
                  onChange={e => setDraftFilter(f => ({ ...f, dateFrom: e.target.value }))}
                />
              </label>

              <label className="sysadmin-field">
                <span>ถึงวันที่</span>
                <input
                  type="date"
                  value={draftFilter.dateTo}
                  onChange={e => setDraftFilter(f => ({ ...f, dateTo: e.target.value }))}
                />
              </label>
            </div>

            <div className="sysadmin-filter-bottom">
              <div className="sysadmin-search-box">
                <input
                  type="search"
                  value={draftFilter.search}
                  onChange={e => setDraftFilter(f => ({ ...f, search: e.target.value }))}
                  placeholder="ค้นหารายละเอียด, SKU, Public IP, Device ID หรือชื่อเครื่อง…"
                  aria-label="ค้นหาประวัติการใช้งาน"
                />
              </div>

              <div className="sysadmin-quick-dates" role="group" aria-label="เลือกช่วงเวลาด่วน">
                <button type="button" className="sysadmin-chip-btn" onClick={() => handleQuickDate('today')}>วันนี้</button>
                <button type="button" className="sysadmin-chip-btn" onClick={() => handleQuickDate('7d')}>7 วัน</button>
                <button type="button" className="sysadmin-chip-btn" onClick={() => handleQuickDate('30d')}>30 วัน</button>
                <button type="button" className="sysadmin-chip-btn" onClick={() => handleQuickDate('all')}>ทั้งหมด</button>
              </div>

              <div className="sysadmin-filter-actions">
                <button type="submit" className="sysadmin-btn sysadmin-btn--primary" disabled={loading}>
                  ค้นหา
                </button>
                <button type="button" className="sysadmin-btn sysadmin-btn--secondary" onClick={handleResetFilters} disabled={loading}>
                  ล้างตัวกรอง
                </button>
                <button type="button" className="sysadmin-btn sysadmin-btn--secondary" onClick={handleRefresh} disabled={loading}>
                  รีเฟรช
                </button>
                <button
                  type="button"
                  className="sysadmin-btn sysadmin-btn--export"
                  onClick={() => { void handleExportCsv(); }}
                  disabled={exporting || loading}
                >
                  {exporting ? 'กำลังส่งออก…' : 'Export CSV'}
                </button>
              </div>
            </div>
          </form>

          {exportMessage && (
            <div className="sysadmin-inline-notice" role="status" aria-live="polite">
              {exportMessage}
            </div>
          )}
          {error && (
            <div className="sysadmin-inline-error" role="alert">
              {error}
            </div>
          )}
        </section>

        {/* ตาราง Audit Log */}
        <section className="sysadmin-card sysadmin-table-card" aria-label="รายการประวัติการใช้งาน">
          <div className="sysadmin-table-bar">
            <span className="sysadmin-table-count">
              {loading
                ? 'กำลังโหลดประวัติการใช้งาน…'
                : total === 0
                  ? 'ไม่พบรายการที่ตรงกับตัวกรอง'
                  : `แสดง ${startItem.toLocaleString()}–${endItem.toLocaleString()} จาก ${total.toLocaleString()} รายการ`}
            </span>
            <div className="sysadmin-pagination">
              <button
                type="button"
                className="sysadmin-btn sysadmin-btn--secondary sysadmin-btn--sm"
                onClick={() => handlePageChange(pageIdx - 1)}
                disabled={loading || pageIdx === 0}
              >
                ← ก่อนหน้า
              </button>
              <span className="sysadmin-page-indicator">
                หน้า {(pageIdx + 1).toLocaleString()} / {totalPages.toLocaleString()}
              </span>
              <button
                type="button"
                className="sysadmin-btn sysadmin-btn--secondary sysadmin-btn--sm"
                onClick={() => handlePageChange(pageIdx + 1)}
                disabled={loading || !hasMore}
              >
                ถัดไป →
              </button>
            </div>
          </div>

          <div className="sysadmin-table-wrap">
            <table className="sysadmin-table">
              <thead>
                <tr>
                  <th className="col-time">วัน-เวลา (ไทย)</th>
                  <th className="col-profile">รหัส</th>
                  <th className="col-event">ประเภท</th>
                  <th className="col-page">หน้า</th>
                  <th className="col-summary">รายละเอียดสรุป</th>
                  <th className="col-ip">Public IP</th>
                  <th className="col-device">เครื่อง (Device / OS)</th>
                </tr>
              </thead>
              <tbody>
                {loading && rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="sysadmin-empty-cell">กำลังดึงข้อมูลประวัติ…</td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="sysadmin-empty-cell">ยังไม่มีประวัติการใช้งานตามเงื่อนไขที่เลือก</td>
                  </tr>
                ) : (
                  rows.map(row => {
                    const meta = auditEventMeta(row.event_type);
                    return (
                      <tr key={row.id}>
                        <td className="col-time">{formatBangkokDateTime(row.created_at)}</td>
                        <td className="col-profile">
                          <span className={`sysadmin-profile-pill${row.profile_id === 'SYSTEM_ADMIN' ? ' is-admin' : ''}`}>
                            {auditProfileLabel(row.profile_id)}
                          </span>
                        </td>
                        <td className="col-event">
                          <span className={`sysadmin-event-pill tone-${meta.tone}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className="col-page">{auditPageLabel(row.page)}</td>
                        <td className="col-summary">{row.summary}</td>
                        <td className="col-ip">
                          <span className="sysadmin-mono">{row.ip_address || '—'}</span>
                        </td>
                        <td className="col-device">
                          {row.device_id ? (
                            <div className="sysadmin-device-cell">
                              <div className="sysadmin-device-main">
                                {row.device_label && (
                                  <strong className="sysadmin-device-alias">{row.device_label}</strong>
                                )}
                                <span className="sysadmin-mono sysadmin-device-id">{row.device_id}</span>
                                <button
                                  type="button"
                                  className="sysadmin-rename-btn"
                                  onClick={() => openDeviceModal(row.device_id!, row.device_info, row.device_label)}
                                  title={row.device_label ? 'แก้ไขชื่อเล่นเครื่องนี้' : 'ตั้งชื่อเล่นให้เครื่องนี้'}
                                  aria-label={`ตั้งชื่อเครื่อง ${row.device_id}`}
                                >
                                  ✏️
                                </button>
                              </div>
                              {row.device_info && (
                                <span className="sysadmin-device-info">{row.device_info}</span>
                              )}
                            </div>
                          ) : (
                            <span className="sysadmin-muted">{row.device_info || '—'}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {total > PAGE_SIZE && (
            <div className="sysadmin-table-bar sysadmin-table-bar--bottom">
              <span className="sysadmin-table-count">
                แสดง {startItem.toLocaleString()}–{endItem.toLocaleString()} จาก {total.toLocaleString()} รายการ
              </span>
              <div className="sysadmin-pagination">
                <button
                  type="button"
                  className="sysadmin-btn sysadmin-btn--secondary sysadmin-btn--sm"
                  onClick={() => handlePageChange(pageIdx - 1)}
                  disabled={loading || pageIdx === 0}
                >
                  ← ก่อนหน้า
                </button>
                <span className="sysadmin-page-indicator">
                  หน้า {(pageIdx + 1).toLocaleString()} / {totalPages.toLocaleString()}
                </span>
                <button
                  type="button"
                  className="sysadmin-btn sysadmin-btn--secondary sysadmin-btn--sm"
                  onClick={() => handlePageChange(pageIdx + 1)}
                  disabled={loading || !hasMore}
                >
                  ถัดไป →
                </button>
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Modal ตั้งชื่อเล่นเครื่อง */}
      {deviceModal && (
        <div
          className="sysadmin-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sysadmin-device-modal-title"
          onClick={e => {
            if (e.target === e.currentTarget && !deviceSaving) setDeviceModal(null);
          }}
        >
          <div className="sysadmin-modal">
            <div className="sysadmin-modal-head">
              <h3 id="sysadmin-device-modal-title">ตั้งชื่อเล่นเครื่อง</h3>
              <button
                type="button"
                className="sysadmin-modal-close"
                onClick={() => !deviceSaving && setDeviceModal(null)}
                aria-label="ปิด"
              >
                ✕
              </button>
            </div>
            <form
              onSubmit={e => {
                e.preventDefault();
                void handleSaveDeviceLabel(deviceLabelInput);
              }}
              className="sysadmin-modal-body"
            >
              <div className="sysadmin-device-badge-box">
                <span className="sysadmin-mono">{deviceModal.deviceId}</span>
                {deviceModal.deviceInfo && <small>{deviceModal.deviceInfo}</small>}
              </div>
              <label className="sysadmin-field">
                <span>ชื่อเครื่อง / จุดใช้งาน (สูงสุด 60 ตัวอักษร)</span>
                <input
                  type="text"
                  maxLength={60}
                  autoFocus
                  value={deviceLabelInput}
                  onChange={e => setDeviceLabelInput(e.target.value)}
                  placeholder="เช่น เคาน์เตอร์ SRC 1, คอมจัดซื้อ 2"
                />
              </label>
              {deviceError && <p className="sysadmin-inline-error" role="alert">{deviceError}</p>}
              <div className="sysadmin-modal-actions">
                {deviceModal.currentLabel && (
                  <button
                    type="button"
                    className="sysadmin-btn sysadmin-btn--danger"
                    disabled={deviceSaving}
                    onClick={() => { void handleSaveDeviceLabel(''); }}
                  >
                    ลบชื่อ
                  </button>
                )}
                <button
                  type="button"
                  className="sysadmin-btn sysadmin-btn--secondary"
                  disabled={deviceSaving}
                  onClick={() => setDeviceModal(null)}
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="sysadmin-btn sysadmin-btn--primary"
                  disabled={deviceSaving}
                >
                  {deviceSaving ? 'กำลังบันทึก…' : 'บันทึกชื่อเครื่อง'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal รายการชื่อเครื่องที่ตั้งไว้ทั้งหมด */}
      {showLabelsDrawer && (
        <div
          className="sysadmin-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sysadmin-labels-list-title"
          onClick={e => {
            if (e.target === e.currentTarget) setShowLabelsDrawer(false);
          }}
        >
          <div className="sysadmin-modal sysadmin-modal--wide">
            <div className="sysadmin-modal-head">
              <h3 id="sysadmin-labels-list-title">ชื่อเครื่องที่ตั้งไว้ ({deviceLabels.length})</h3>
              <button
                type="button"
                className="sysadmin-modal-close"
                onClick={() => setShowLabelsDrawer(false)}
                aria-label="ปิด"
              >
                ✕
              </button>
            </div>
            <div className="sysadmin-modal-body">
              {deviceLabels.length === 0 ? (
                <p className="sysadmin-muted">ยังไม่มีชื่อเครื่องที่ตั้งไว้ — กดปุ่ม ✏️ ท้าย Device ID ในตาราง Log เพื่อตั้งชื่อ</p>
              ) : (
                <ul className="sysadmin-labels-list">
                  {deviceLabels.map(d => (
                    <li key={d.device_id}>
                      <div>
                        <strong>{d.label}</strong>
                        <span className="sysadmin-mono">{d.device_id}</span>
                      </div>
                      <button
                        type="button"
                        className="sysadmin-btn sysadmin-btn--secondary sysadmin-btn--sm"
                        onClick={() => {
                          setShowLabelsDrawer(false);
                          openDeviceModal(d.device_id, null, d.label);
                        }}
                      >
                        แก้ไข
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
