import { useState, useEffect, useRef } from 'react';
import { supabase } from './supabase';
import { AnimatedLogoText } from './AnimatedLogo';
import { PageNavRow } from './pageAccess';
import { SearchIcon } from './SearchIcon';
import { useCustomerSync } from './useCustomerSync';

interface CustomerRecord {
  purchase_date: string | null;
  phone: string;
  first_name: string;
  last_name: string;
  sku: string;
  product_name: string;
}

/** ดึงดิบสูงสุดกี่แถวต่อการค้นหา (ยุบแถวซ้ำฝั่งเว็บหลังจากนี้) */
const ROW_LIMIT = 1000;

interface Props {
  onGoPriceTag: () => void;
  onGoDrugLabel: () => void;
  onGoStockCheck: () => void;
  onGoCustomerHistory: () => void;
  onGoOutbound: () => void;
  onGoSaleSupport: () => void;
  onGoPendingDocs: () => void;
  onGoPromotion: () => void;
}

export function CustomerHistoryPage({ onGoPriceTag, onGoDrugLabel, onGoStockCheck, onGoCustomerHistory, onGoOutbound, onGoSaleSupport, onGoPendingDocs, onGoPromotion }: Props) {
  const [results,       setResults]       = useState<CustomerRecord[]>([]);
  const [search,        setSearch]        = useState('');
  const [searching,     setSearching]     = useState(false);
  const [showSkeleton,  setShowSkeleton]  = useState(false);
  const [searched,      setSearched]      = useState(false);
  const [lastUploaded,  setLastUploaded]  = useState<number | null>(null);
  const [productSearch, setProductSearch] = useState('');
  const [truncated,     setTruncated]     = useState(false);
  const [loadError,     setLoadError]     = useState('');
  const [searchVersion, setSearchVersion] = useState(0);
  const searchSeqRef = useRef(0);
  const prevSearchRef = useRef('');
  const prevManualRef = useRef(0);
  const loadedQueryRef = useRef('');
  const loadedCountRef = useRef(0);
  const hasSearchRpcRef = useRef(true);
  const sync = useCustomerSync();
  const [refreshComplete, setRefreshComplete] = useState(false);
  const wasSyncBusy = useRef(false);

  useEffect(() => {
    const completed = wasSyncBusy.current && !sync.busy && sync.dataMs !== null
      && !sync.statusError && !sync.agentError && !sync.agentSilent;
    wasSyncBusy.current = sync.busy;
    setRefreshComplete(completed);
    if (!completed) return;
    const timer = window.setTimeout(() => setRefreshComplete(false), 1800);
    return () => window.clearTimeout(timer);
  }, [sync.busy, sync.dataMs, sync.statusError, sync.agentError, sync.agentSilent]);

  // ระหว่างรอติดตั้ง customer-history-sync-setup.sql ยังแสดงเวลาอัปโหลดล่าสุดจาก customer_history ได้เหมือนเดิม
  useEffect(() => {
    if (sync.available !== false) return;
    let cancelled = false;
    const loadLastUploaded = async () => {
      const { data, error } = await supabase
        .from('customer_history')
        .select('uploaded_at')
        .order('uploaded_at', { ascending: false })
        .limit(1);
      if (cancelled) return;
      if (data?.[0]?.uploaded_at) {
        const d = new Date(data[0].uploaded_at);
        if (Number.isFinite(d.getTime())) setLastUploaded(d.getTime());
      } else if (error) {
        setLoadError('อ่านข้อมูลประวัติลูกค้าไม่สำเร็จ กรุณาลองอีกครั้ง');
      }
    };
    void loadLastUploaded();
    const interval = window.setInterval(() => { void loadLastUploaded(); }, 60_000);
    const whenVisible = () => { if (document.visibilityState === 'visible') void loadLastUploaded(); };
    window.addEventListener('focus', whenVisible);
    document.addEventListener('visibilitychange', whenVisible);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', whenVisible);
      document.removeEventListener('visibilitychange', whenVisible);
    };
  }, [sync.available]);

  useEffect(() => {
    const seq = ++searchSeqRef.current;
    const q = search.trim();
    const termChanged = q !== prevSearchRef.current;
    prevSearchRef.current = q;
    const manualTrigger = searchVersion !== prevManualRef.current;
    prevManualRef.current = searchVersion;

    if (!q) {
      loadedQueryRef.current = '';
      loadedCountRef.current = 0;
      setResults([]);
      setSearched(false);
      setSearching(false);
      setShowSkeleton(false);
      setTruncated(false);
      setLoadError('');
      return;
    }

    const hasLoadedRowsForTerm = loadedQueryRef.current === q && loadedCountRef.current > 0;
    const backgroundSyncOnly = !termChanged && !manualTrigger && hasLoadedRowsForTerm;

    setSearched(true);
    setLoadError('');
    setSearching(true);
    setShowSkeleton(!backgroundSyncOnly);

    const controller = new AbortController();
    const delay = termChanged ? 250 : 0;
    const timer = window.setTimeout(async () => {
      try {
        const parts = q.split(/\s+/).filter(Boolean);
        const runTableQuery = (phoneOnly: boolean) => {
          let query = supabase
            .from('customer_history')
            .select('purchase_date, phone, first_name, last_name, sku, product_name')
            .order('purchase_date', { ascending: false })
            .limit(ROW_LIMIT);
          if (parts.length >= 2) {
            query = query.ilike('first_name', `%${parts[0]}%`).ilike('last_name', `%${parts[1]}%`);
          } else if (phoneOnly) {
            query = query.ilike('phone', `%${q}%`);
          } else {
            query = query.or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%,phone.ilike.%${q}%`);
          }
          return query.abortSignal(controller.signal);
        };
        const isMissingRpc = (err: { code?: string; message?: string; status?: number } | null) =>
          Boolean(err && (err.code === '42883' || err.code === 'PGRST202' || err.status === 404
            || /search_customer_history/i.test(err.message ?? '')));

        const executeSearch = async (phoneOnly: boolean) => {
          if (hasSearchRpcRef.current && !phoneOnly) {
            const rpcRes = await supabase
              .rpc('search_customer_history', { p_query: q })
              .abortSignal(controller.signal);
            if (!rpcRes.error) return rpcRes;
            if (!isMissingRpc(rpcRes.error)) return rpcRes;
            hasSearchRpcRef.current = false;
          }
          return runTableQuery(phoneOnly);
        };

        let { data, error } = await executeSearch(false);
        if (controller.signal.aborted || seq !== searchSeqRef.current) return;
        if (error) {
          // ถ้าช้าหรือ timeout (เช่น ช่วงตารางกำลังเปิด/ยังไม่มีดัชนีครบ) ลองใหม่อีก 1 ครั้งอัตโนมัติ
          await new Promise<void>(resolve => {
            const retryTimer = window.setTimeout(resolve, 150);
            controller.signal.addEventListener('abort', () => { window.clearTimeout(retryTimer); resolve(); }, { once: true });
          });
          if (controller.signal.aborted || seq !== searchSeqRef.current) return;
          ({ data, error } = await executeSearch(parts.length === 1 && /^\d{4,}$/.test(q)));
          if (controller.signal.aborted || seq !== searchSeqRef.current) return;
        }
        if (error) throw error;
        setTruncated((data ?? []).length === ROW_LIMIT);
        // ลูกค้าคนเดียวกันซื้อสินค้าเดิมซ้ำ → เหลือแถวเดียว เอาวันที่ล่าสุด
        const latest = new Map<string, CustomerRecord>();
        for (const r of data ?? []) {
          const rec: CustomerRecord = {
            purchase_date: r.purchase_date ?? null,
            phone:        r.phone        ?? '',
            first_name:   r.first_name   ?? '',
            last_name:    r.last_name    ?? '',
            sku:          r.sku          ?? '',
            product_name: r.product_name ?? '',
          };
          const key = `${rec.phone}|${rec.first_name}|${rec.last_name}|${rec.sku}|${rec.product_name}`;
          const prev = latest.get(key);
          if (!prev || (rec.purchase_date ?? '') > (prev.purchase_date ?? '')) latest.set(key, rec);
        }
        const deduped = [...latest.values()];
        loadedQueryRef.current = q;
        loadedCountRef.current = deduped.length;
        setResults(deduped);
      } catch {
        if (controller.signal.aborted || seq !== searchSeqRef.current) return;
        setLoadError('ค้นหาประวัติลูกค้าไม่สำเร็จ กรุณาลองอีกครั้ง');
      } finally {
        if (seq === searchSeqRef.current) {
          setSearching(false);
          setShowSkeleton(false);
        }
      }
    }, delay);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
      ++searchSeqRef.current;
    };
  }, [search, sync.dataVersion, searchVersion]);

  const visible = results.filter(r => r.product_name.toLowerCase().includes(productSearch.toLowerCase()));
  const formatTime = (ms: number) => new Date(ms).toLocaleString('en-GB', {
    dateStyle: 'short', timeStyle: 'medium', timeZone: 'Asia/Bangkok',
  });
  const stampMs = sync.dataMs ?? lastUploaded;
  const initialLoading = sync.available === null && !sync.statusError;
  const syncLoading = !sync.statusError && !sync.agentSilent && (sync.busy || initialLoading);
  const syncMessage = sync.statusError || (sync.agentSilent ? 'เครื่องในร้านไม่ตอบ กรุณาลองอีกครั้ง'
    : sync.busy ? '' : sync.agentError || (stampMs === null && sync.available !== null
      ? sync.available ? 'ยังไม่มีข้อมูลจากเครื่องในร้าน' : 'ยังไม่มีข้อมูลลูกค้า' : ''));
  const syncFailed = Boolean(sync.statusError || (!sync.busy && !sync.agentSilent && sync.agentError));
  const syncState = syncLoading ? 'loading' : refreshComplete ? 'success' : 'idle';
  const refreshLabel = initialLoading ? 'กำลังตรวจสอบ…' : syncLoading ? 'กำลังดึงข้อมูล…'
    : refreshComplete ? 'อัปเดตแล้ว' : 'ดึงข้อมูลล่าสุด';

  return (
    <div className="app-container">
      <div className="hero-header pd-glass-hero">
        <div className="hero-content">
          <h1 className="logo-premium"><AnimatedLogoText text="CUSTOMER HISTORY" /></h1>
          <div className="tagline-row pd-glass-row">
            <div className="pd-glass-controls" data-state={syncState} aria-busy={syncLoading}>
              <div className="pd-glass-stamp" title={sync.successMs !== null ? `ข้อมูลลูกค้าอัปเดตครั้งล่าสุด ${formatTime(sync.successMs)}` : undefined}>
                <span className="pd-glass-caption">ข้อมูล ณ <time className="pd-glass-date" dateTime={stampMs !== null ? new Date(stampMs).toISOString() : undefined}>
                  {stampMs !== null ? new Date(stampMs).toLocaleDateString('en-GB', { timeZone: 'Asia/Bangkok' }) : '—'}
                </time></span>
                <time className="pd-glass-clock" dateTime={stampMs !== null ? new Date(stampMs).toISOString() : undefined}>
                  {stampMs !== null ? new Date(stampMs).toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok' }) : '--:--:--'}
                </time>
              </div>
              {(sync.available !== false || sync.statusError) && <button
                type="button"
                className="pd-glass-refresh"
                disabled={initialLoading || (sync.busy && !sync.agentSilent)}
                onClick={() => { void sync.refresh(); }}
                title="ขอข้อมูลล่าสุดจาก ProMaxx"
              >
                {syncLoading ? <span className="pd-glass-loader" aria-hidden="true" /> : <svg className={refreshComplete ? 'pd-glass-check' : undefined} viewBox="0 0 24 24" aria-hidden="true">
                  {refreshComplete ? <path d="m5 12 4.5 4.5L19 7" /> : <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M6.1 7a7 7 0 0 1 11.6-1.7L20 8M4 16l2.3 2.7A7 7 0 0 0 17.9 17" /></>}
                </svg>}
                <span>{refreshLabel}</span>
              </button>}
            </div>
            <span className="pd-glass-announcement" role="status" aria-live="polite">{syncLoading
              ? initialLoading ? 'กำลังอ่านสถานะข้อมูลลูกค้า' : 'กำลังดึงข้อมูลล่าสุด'
              : refreshComplete ? 'ตรวจข้อมูลล่าสุดสำเร็จ' : ''}</span>
            {syncMessage && <div className={`pd-glass-feedback${syncFailed ? ' pd-glass-feedback--error' : ''}`} role="status" aria-live="polite">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 10 18H2L12 3Z" /><path d="M12 9v4m0 4h.01" /></svg>
              <span>{syncMessage}</span>
            </div>}
          </div>
          <PageNavRow current="customerhistory" handlers={{ pricetag: onGoPriceTag, druglabel: onGoDrugLabel, stockcheck: onGoStockCheck, customerhistory: onGoCustomerHistory, outbound: onGoOutbound, salesupport: onGoSaleSupport, pendingdocs: onGoPendingDocs, promotion: onGoPromotion }} />
        </div>
      </div>

      <div className="container">
        <div className="table-search-row table-search-row--match-table">
          <div className="search-premium">
            <input
              type="text"
              className="search-input-premium"
              placeholder="ค้นหาชื่อ นามสกุล หรือเบอร์โทร..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) setSearchVersion(value => value + 1); }}
            />
            <button className="search-btn-premium" type="button" aria-label="ค้นหา" onClick={() => setSearchVersion(value => value + 1)}>
              {searching ? '⏳' : <SearchIcon />}
            </button>
          </div>
        </div>

        {loadError && <div className="pd-load-error" role="alert">{loadError}</div>}

        {searched && (
          <div className="product-table-wrap stock-table-wrap">
            <div className="selected-table-header">
              <span>{showSkeleton ? 'กำลังค้นหา…' : `${visible.length} รายการ ${truncated ? `(จากข้อมูล ${ROW_LIMIT.toLocaleString()} แถวล่าสุด)` : ''}${searching ? ' (กำลังอัปเดต…)' : ''}`}</span>
              <input
                type="text"
                placeholder="ค้นหาชื่อยา..."
                value={productSearch}
                onChange={e => setProductSearch(e.target.value)}
                className="search-input-premium"
                style={{ fontSize: '0.82rem', padding: '4px 10px', width: '200px', marginLeft: 'auto' }}
              />
            </div>
            <table className="product-table stock-table">
              <thead>
                <tr>
                  <th className="cust-col-date">วันที่ซื้อ</th>
                  <th className="cust-col-phone">เบอร์โทร</th>
                  <th className="cust-col-name">ชื่อลูกค้า</th>
                  <th className="cust-col-sku">SKU</th>
                  <th className="cust-col-product">ชื่อสินค้า</th>
                </tr>
              </thead>
              {showSkeleton ? (
                <tbody className="ch-skeleton">
                  {Array.from({ length: 6 }, (_, i) => (
                    <tr key={i}>
                      <td className="cust-col-date"><span /></td>
                      <td className="cust-col-phone"><span /></td>
                      <td className="cust-col-name"><span /></td>
                      <td className="cust-col-sku"><span /></td>
                      <td className="cust-col-product"><span /></td>
                    </tr>
                  ))}
                </tbody>
              ) : (
                <tbody>
                  {visible.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: '2rem', color: '#999' }}>
                        {loadError ? 'ไม่สามารถแสดงผลการค้นหาได้' : 'ไม่พบข้อมูล'}
                      </td>
                    </tr>
                  ) : (
                    visible.map((item, i) => (
                      <tr key={i}>
                        <td className="cust-col-date">{item.purchase_date ? new Date(item.purchase_date).toLocaleDateString('th-TH') : '-'}</td>
                        <td className="cust-col-phone">{item.phone}</td>
                        <td className="cust-col-name">{item.first_name} {item.last_name}</td>
                        <td className="cust-col-sku">{item.sku}</td>
                        <td className="cust-col-product">{item.product_name}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              )}
            </table>
          </div>
        )}

        {!searched && (
          <div className="stock-empty-state">
            <div className="stock-empty-icon">
              <svg className="stock-empty-icon-img" viewBox="0 0 96 96" aria-hidden="true">
                <rect x="22" y="30" width="52" height="36" rx="4" fill="none" stroke="#4891db" strokeWidth="3.5" />
                <circle cx="35" cy="48" r="7" fill="none" stroke="#4891db" strokeWidth="3" />
                <line x1="50" y1="41" x2="66" y2="41" stroke="#4891db" strokeWidth="2.5" strokeLinecap="round" />
                <line x1="50" y1="49" x2="66" y2="49" stroke="#4891db" strokeWidth="2.5" strokeLinecap="round" />
                <line x1="50" y1="57" x2="60" y2="57" stroke="#4891db" strokeWidth="2.5" strokeLinecap="round" />
              </svg>
            </div>
            <div>พิมพ์ชื่อหรือนามสกุลลูกค้าในช่องค้นหาด้านบน</div>
          </div>
        )}
      </div>
    </div>
  );
}
