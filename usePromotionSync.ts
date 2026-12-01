import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { evaluatePriceSync, samePriceSyncProblem, type PriceSyncProblem } from './priceSyncHealth';
import { bangkokToday } from './promotionRows';

/** อ่านแถวสถานะซ้ำเป็นตัวสำรองทุก 10 นาที (Realtime เป็นทางหลัก) — ไม่ใช่ทุก 60 วินาทีแบบ usePriceSync เพื่อประหยัดโควต้า */
const STATUS_FALLBACK_MS = 10 * 60_000;
/** ระหว่างรอคำขอของ Admin อ่านสถานะถี่ขึ้น (อ่านเฉพาะแถวสถานะใน Supabase ไม่แตะ MSSQL) */
const PENDING_POLL_MS = 3_000;
/** timer ในเบราว์เซอร์ทุก 1 นาที: ประเมินแบนเนอร์ + เช็กวันเปลี่ยน (setState เฉพาะเมื่อค่าเปลี่ยนจริง — ไม่ใช่คำขอ Supabase) */
const CLOCK_TICK_MS = 60_000;
/** กลับมาที่แท็บ/โฟกัสบ่อย ๆ ไม่ยิงนับจุดแดงถี่กว่านี้ */
const UNREAD_MIN_GAP_MS = 30_000;

export interface PromotionSyncStatus {
  data_version: number | string;
  row_count?: number | null;
  promo_count?: number | null;
  skipped_promotions?: number | null;
  last_success_at: string | null;
  last_checked_at?: string | null;
  last_error_at?: string | null;
  last_error?: string | null;
  request_id?: number | string;
  completed_request_id?: number | string;
  refresh_requested_at?: string | null;
  last_request_completed_at?: string | null;
  last_request_error?: string | null;
}

const requestNumber = (value: number | string | undefined | null) => BigInt(value ?? 0);
const pendingRequest = (row: PromotionSyncStatus | null) => row != null
  && requestNumber(row.request_id) > requestNumber(row.completed_request_id);
const statusTime = (row: PromotionSyncStatus) => Math.max(0, ...[
  row.refresh_requested_at, row.last_request_completed_at, row.last_checked_at, row.last_error_at,
].map(value => Date.parse(value ?? '') || 0));
// ยังไม่ได้ติดตั้ง SQL: ตาราง/ฟังก์ชันไม่มี (Postgres 42P01 · PostgREST PGRST205/PGRST202) — ไม่ใช่ความผิดพลาดที่ต้องเตือนผู้ใช้
const isNotInstalled = (error: { code?: string } | null) => error?.code === '42P01' || error?.code === 'PGRST205' || error?.code === 'PGRST202';

interface UnreadState { profileId: string; count: number; lastSeenAt: string | null }

/**
 * ติดตาม Promotion ข้ามหน้า (mount ที่ App — ต้องอยู่เหนือด่านล็อกอิน เหมือน usePriceSync)
 * • สถานะการซิงค์ (promotion_sync): Realtime + อ่านตอน mount/โฟกัส/กลับมาที่แท็บ + ตัวสำรอง 10 นาที
 * • จุดแดง: จำนวนแถวที่อยู่ในช่วงวันนี้และยังไม่เคยกดรับทราบ (RPC promotion_unread_count) + เวลารับทราบล่าสุดของโปรไฟล์
 * • วันนี้เวลาไทย (today) — เปลี่ยนเองตอนเที่ยงคืนโดยไม่ต้องดึงข้อมูลใหม่ (เว็บกรองช่วงวันเอง)
 * • คำขอ Admin (requestRefresh) เป็นทางเดียวที่ทำให้ Agent อ่าน MSSQL นอกรอบ 08:05
 * ไม่มีการอ่านตารางรายการโปรที่นี่ — หน้า Promotion โหลดเองเมื่อ dataKey เปลี่ยน
 */
export function usePromotionSync(enabled: boolean, profileId: string | null) {
  const [status, setStatus] = useState<PromotionSyncStatus | null>(null);
  // null = ยังไม่รู้ · false = ยังไม่ได้ติดตั้ง promotion-setup.sql · true = ใช้ได้
  const [available, setAvailable] = useState<boolean | null>(null);
  const [today, setToday] = useState(() => bangkokToday());
  const [syncProblem, setSyncProblem] = useState<PriceSyncProblem | null>(null);
  const [unread, setUnread] = useState<UnreadState>({ profileId: '', count: 0, lastSeenAt: null });
  const [submitting, setSubmitting] = useState(false);
  const [requestError, setRequestError] = useState('');
  const [targetRequest, setTargetRequest] = useState<string | null>(null);
  const [waitingLong, setWaitingLong] = useState(false);
  const statusRef = useRef<PromotionSyncStatus | null>(null);
  const targetRef = useRef<string | null>(null);
  const submittingRef = useRef(false);
  const readStatusRef = useRef<() => Promise<void>>(async () => {});
  const applyStatusRef = useRef<(row: PromotionSyncStatus) => void>(() => {});
  const refreshUnreadRef = useRef<(force?: boolean) => Promise<void>>(async () => {});

  // ── สถานะการซิงค์ ──
  useEffect(() => {
    if (!enabled) {
      statusRef.current = null;
      targetRef.current = null;
      setStatus(null);
      setTargetRequest(null);
      setRequestError('');
      setAvailable(null);
      setSyncProblem(null);
      return;
    }
    let cancelled = false;
    let reading = false;
    let lastRead = 0;
    let lastVersion: bigint | null = null;
    const refreshProblem = () => {
      if (cancelled) return;
      const next = evaluatePriceSync(statusRef.current);
      setSyncProblem(previous => (samePriceSyncProblem(previous, next) ? previous : next));
    };
    const apply = (row: PromotionSyncStatus) => {
      if (cancelled || row.data_version == null) return;
      const next = BigInt(row.data_version);
      const previous = statusRef.current;
      if (lastVersion !== null && next < lastVersion) return;
      if (previous) {
        if (requestNumber(row.request_id) < requestNumber(previous.request_id)
            || requestNumber(row.completed_request_id) < requestNumber(previous.completed_request_id)) return;
        if (next === lastVersion && requestNumber(row.request_id) === requestNumber(previous.request_id)
            && requestNumber(row.completed_request_id) === requestNumber(previous.completed_request_id)
            && statusTime(row) < statusTime(previous)) return;
      }
      lastVersion = next;
      statusRef.current = row;
      setStatus(row);
      setAvailable(row.request_id != null && row.completed_request_id != null);
      refreshProblem();
    };
    const readStatus = async () => {
      if (cancelled || reading) return;
      reading = true;
      lastRead = Date.now();
      try {
        // select('*') ไม่ระบุรายชื่อคอลัมน์: เว็บ deploy ก่อน SQL เสมอ คอลัมน์ที่ยังไม่มีทำให้ PostgREST ปฏิเสธทั้งคำขอ
        const { data, error } = await supabase.from('promotion_sync').select('*').eq('id', 1).maybeSingle();
        if (!error && data) apply(data as PromotionSyncStatus);
        else if (!cancelled && (!error || isNotInstalled(error))) setAvailable(false);
      } catch {
        // รอบถัดไป (Realtime/โฟกัส/ตัวสำรอง) ลองใหม่เอง — ไม่ขอข้อมูลจาก MSSQL
      } finally { reading = false; }
    };
    readStatusRef.current = readStatus;
    applyStatusRef.current = apply;
    const whenVisible = () => {
      if (document.visibilityState === 'visible') void readStatus();
    };
    void readStatus();
    const pollTimer = window.setInterval(() => {
      const pending = pendingRequest(statusRef.current) || (targetRef.current != null
        && requestNumber(statusRef.current?.completed_request_id) < BigInt(targetRef.current));
      if (pending || Date.now() - lastRead >= STATUS_FALLBACK_MS) whenVisible();
    }, PENDING_POLL_MS);
    const clockTimer = window.setInterval(() => {
      refreshProblem();
      setToday(previous => { const next = bangkokToday(); return next === previous ? previous : next; });
    }, CLOCK_TICK_MS);
    window.addEventListener('focus', whenVisible);
    document.addEventListener('visibilitychange', whenVisible);
    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
      window.clearInterval(clockTimer);
      window.removeEventListener('focus', whenVisible);
      document.removeEventListener('visibilitychange', whenVisible);
      if (readStatusRef.current === readStatus) readStatusRef.current = async () => {};
      if (applyStatusRef.current === apply) applyStatusRef.current = () => {};
    };
  }, [enabled]);

  // ช่อง Realtime ของสถานะ: ต่อเมื่ออ่านแถวสถานะสำเร็จแล้วเท่านั้น (available = true)
  // ก่อนติดตั้ง SQL ตารางยังไม่อยู่ใน publication → ต่อไปก็ได้แต่ CHANNEL_ERROR แล้ว supabase-js พยายามต่อใหม่ซ้ำทุกไม่กี่วินาที
  // ในทุกแท็บ (เว็บ deploy ก่อน SQL เสมอ) — ไม่ต่อเลยเงียบกว่าและไม่เสียอะไร เพราะยังมีอ่านตอน mount/โฟกัส/ตัวสำรอง 10 นาที
  useEffect(() => {
    if (!enabled || available !== true) return;
    const channel = supabase.channel('promotion-data-sync')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'promotion_sync', filter: 'id=eq.1' },
        payload => applyStatusRef.current(payload.new as PromotionSyncStatus))
      .subscribe(state => { if (state === 'SUBSCRIBED') void readStatusRef.current(); }); // ปิดช่องว่างระหว่างอ่านครั้งแรกกับต่อสำเร็จ
    return () => { void supabase.removeChannel(channel); };
  }, [enabled, available]);

  // ── จุดแดง: นับแถวที่ยังไม่รับทราบของโปรไฟล์นี้ ──
  // ข้อมูลโปรเปลี่ยน (Agent ซิงค์ → dataKey) หรือข้ามเที่ยงคืน (โปรเริ่ม/หมดวัน → today) ก็นับใหม่ผ่าน effect นี้เลย
  // (deps เปลี่ยน = ยกเลิกคำขอเก่าที่ค้างอยู่ แล้วเริ่มใหม่ — ผลของคำขอเก่าถูกทิ้ง ไม่ทับค่าใหม่) · ช่อง Realtime ต่อใหม่ปีละไม่กี่ร้อยครั้ง ไม่เป็นภาระ
  const dataKey = status ? String(status.data_version) : null;
  useEffect(() => {
    if (!enabled || !profileId || available !== true) return;
    let cancelled = false;
    let inflight = false;
    let lastRun = 0;
    const run = async (force = false) => {
      if (cancelled || inflight) return;
      if (!force && Date.now() - lastRun < UNREAD_MIN_GAP_MS) return;
      inflight = true;
      lastRun = Date.now();
      try {
        const [count, seen] = await Promise.all([
          supabase.rpc('promotion_unread_count', { p_profile: profileId }),
          supabase.from('promotion_seen').select('last_seen_at').eq('profile_id', profileId).maybeSingle(),
        ]);
        if (cancelled || count.error) return; // อ่านไม่ได้ = คงค่าเดิม ไม่ throw ไม่เตือน (ฟังก์ชันอาจยังไม่ถูกติดตั้ง)
        setUnread({ profileId, count: Number(count.data) || 0, lastSeenAt: seen.error ? null : seen.data?.last_seen_at ?? null });
      } catch {
        // รอบถัดไปลองใหม่
      } finally { inflight = false; }
    };
    refreshUnreadRef.current = run;
    void run(true);
    const whenVisible = () => {
      if (document.visibilityState === 'visible') void run();
    };
    // กดรับทราบจากอีกแท็บ/เครื่องของรหัสเดียวกัน → จุดแดงในแท็บนี้ดับตาม (promotion_seen มีแค่ 6 แถว)
    const channel = supabase.channel(`promotion-seen-${profileId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'promotion_seen', filter: `profile_id=eq.${profileId}` },
        () => { void run(true); })
      .subscribe();
    const fallbackTimer = window.setInterval(whenVisible, STATUS_FALLBACK_MS);
    window.addEventListener('focus', whenVisible);
    document.addEventListener('visibilitychange', whenVisible);
    return () => {
      cancelled = true;
      window.clearInterval(fallbackTimer);
      window.removeEventListener('focus', whenVisible);
      document.removeEventListener('visibilitychange', whenVisible);
      if (refreshUnreadRef.current === run) refreshUnreadRef.current = async () => {};
      void supabase.removeChannel(channel);
    };
  }, [enabled, profileId, available, dataKey, today]);

  // ── คำขอ Admin ──
  const requestRefresh = useCallback(async () => {
    if (!enabled || submittingRef.current || pendingRequest(statusRef.current)) return;
    if (!available) { setRequestError('ระบบโปรโมชั่นยังไม่พร้อมใช้งาน'); return; }
    submittingRef.current = true;
    setSubmitting(true);
    setRequestError('');
    setTargetRequest(null);
    targetRef.current = null;
    try {
      const { data, error } = await supabase.rpc('request_promotion_refresh');
      if (error) throw error;
      if (data == null) { setRequestError('กรุณารอสักครู่แล้วลองใหม่'); return; }
      const target = String(data);
      targetRef.current = target;
      setTargetRequest(target);
      await readStatusRef.current();
    } catch { setRequestError('ขออัปเดตข้อมูลโปรโมชั่นไม่สำเร็จ กรุณาลองอีกครั้ง'); }
    finally { submittingRef.current = false; setSubmitting(false); }
  }, [enabled, available]);

  const refreshing = submitting || pendingRequest(status) || (targetRequest != null
    && requestNumber(status?.completed_request_id) < BigInt(targetRequest));
  useEffect(() => {
    setWaitingLong(false);
    if (!refreshing) return;
    const timer = window.setTimeout(() => setWaitingLong(true), 90_000);
    return () => window.clearTimeout(timer);
  }, [refreshing]);
  const targetError = targetRequest != null && requestNumber(status?.completed_request_id) >= BigInt(targetRequest)
    && requestNumber(status?.request_id) === BigInt(targetRequest) ? status?.last_request_error : null;
  const error = requestError || targetError || status?.last_error || '';
  const refreshMessage = refreshing
    ? waitingLong ? 'ยังรอเครื่องในร้าน กรุณาตรวจว่า Agent โปรโมชั่นเปิดอยู่' : 'กำลังรอเครื่องในร้านอัปเดตข้อมูลโปรโมชั่น…'
    : error || (targetRequest != null ? 'ตรวจข้อมูลโปรโมชั่นเรียบร้อยแล้ว' : '');

  // ── กดรับทราบ ──
  const acknowledge = useCallback(async (): Promise<boolean> => {
    if (!enabled || !profileId) return false;
    try {
      const { error: rpcError } = await supabase.rpc('mark_promotions_seen', { target_profile: profileId });
      if (rpcError) return false;
    } catch { return false; }
    setUnread({ profileId, count: 0, lastSeenAt: new Date().toISOString() });
    void refreshUnreadRef.current(true); // ซิงค์ค่าจริงจากเซิร์ฟเวอร์ทับ (เวลาในเครื่องอาจเหลื่อม)
    return true;
  }, [enabled, profileId]);

  // กันตัวนับของคนเดิมติดไปแสดงให้คนใหม่ระหว่างรอโหลดหลังสลับโปรไฟล์ (แบบ pendingDocsNotification)
  const mine = unread.profileId === (profileId ?? '') && profileId != null;
  const ms = (value: string | null | undefined) => Date.parse(value ?? '') || 0;
  return {
    available,
    status,
    dataKey,
    today,
    syncProblem,
    unread: mine ? unread.count : 0,
    lastSeenAt: mine ? unread.lastSeenAt : null,
    /** อ่านจุดแดง/เวลารับทราบของโปรไฟล์นี้สำเร็จแล้ว — ก่อนหน้านั้นห้ามแสดงป้าย NEW (ไม่รู้ว่าอะไรรับทราบแล้ว จะกะพริบป้าย NEW ผิดตอนเปิดหน้า) */
    unreadReady: mine,
    checkedMs: status ? Math.max(ms(status.last_success_at), ms(status.last_checked_at)) || null : null,
    successMs: status ? ms(status.last_success_at) || null : null,
    skippedPromotions: Number(status?.skipped_promotions ?? 0),
    neverSynced: status != null && String(status.data_version) === '0' && !status.last_checked_at,
    acknowledge,
    requestRefresh,
    refreshing,
    refreshMessage,
    refreshError: !!error,
  };
}

export type PromotionSyncApi = ReturnType<typeof usePromotionSync>;
