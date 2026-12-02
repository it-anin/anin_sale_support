import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import { AnimatedLogoText } from './AnimatedLogo';
import { PageNavRow, type NavHandlers } from './pageAccess';
import { SearchIcon } from './SearchIcon';
import type { PromotionSyncApi } from './usePromotionSync';
import { loadPromotionItems } from './promotionData';
import { PROMOTION_LABEL_CSS } from './promotionLabel';
import { labelHtmlFor, printPromotionLabels, type PromotionPrintEntry } from './promotionPrint';
import {
  EMPTY_CART, MAX_LABELS_PER_ROW, canPrint, countLabels, countUnpriced, daysLeft, describeDaysLeft, describeFacts,
  describePromotionProblem, formatMoney, formatPromoRange, groupItems, isInRange, isNewItem, itemWarnings,
  normalizeQty, parseCart, promoValue, promotionKey, pruneCart, summarize, wizardName,
  type PromotionCart, type PromotionItem,
} from './promotionRows';
import './PromotionPage.css';

const CART_STORAGE_KEY = 'promotionCartItems';
// ปุ่ม "แสดงรายการที่ไม่มีราคา" — จำข้ามการรีเฟรชต่อเบราว์เซอร์ · ค่าเริ่มต้น = ซ่อน (ผู้ใช้เลือก 2026-12-02)
const SHOW_UNPRICED_STORAGE_KEY = 'promotionShowUnpriced';

// คำอธิบายเดียวใช้ทั้งปุ่มสลับและป้าย "ซ่อน N" ที่หัวโปร — บอกว่าทำไมแถวพวกนี้จึงมีใน ProMaxx แต่ไม่มีราคาให้พิมพ์
const UNPRICED_EXPLAIN = 'โปรแบบ “ซื้อครบ…” ใน ProMaxx ลิสต์สินค้าที่ “นับตามเงื่อนไข” ทั้งชุด แต่ลดราคาจริงเฉพาะรายการที่มีราคาระดับ 9 — รายการที่ไม่มีราคาโปรพิมพ์ป้ายไม่ได้ จึงซ่อนไว้ก่อน';

// แคชระดับโมดูล — กลับเข้าหน้านี้โดยข้อมูลไม่เปลี่ยน (โปรและราคาปกติเท่าเดิม) ไม่ต้องดึงซ้ำ (ประหยัด egress ของ Supabase Free)
let itemsCache: { key: string; items: PromotionItem[] } | null = null;

function loadStoredCart(): PromotionCart {
  try { return parseCart(localStorage.getItem(CART_STORAGE_KEY)); }
  catch { return EMPTY_CART; }
}

function loadShowUnpriced(): boolean {
  try { return localStorage.getItem(SHOW_UNPRICED_STORAGE_KEY) === '1'; }
  catch { return false; }
}

interface Props {
  handlers: NavHandlers;
  promotion: PromotionSyncApi;
  /** ตัวนับการเปลี่ยนของตาราง products (usePriceSync) — ราคาปกติบนป้ายต้องไม่เก่ากว่าหน้า Price */
  priceDataVersion: number;
  /** generateBarcode ของ App.tsx (โค้ด FROZEN + มี cache) — ส่งเป็น prop ไม่ย้ายไฟล์ */
  generateBarcode: (barcode: string) => string;
}

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

export function PromotionPage({ handlers, promotion, priceDataVersion, generateBarcode }: Props) {
  const [items, setItems] = useState<PromotionItem[] | null>(itemsCache?.items ?? null);
  const [loadState, setLoadState] = useState<LoadState>(itemsCache ? 'ready' : 'idle');
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [cart, setCart] = useState<PromotionCart>(loadStoredCart);
  const [showUnpriced, setShowUnpriced] = useState(loadShowUnpriced);
  const [preview, setPreview] = useState<PromotionItem | null>(null);
  const [message, setMessage] = useState('');
  const [acknowledging, setAcknowledging] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const { today, available, dataKey } = promotion;
  const cacheKey = dataKey != null ? `${dataKey}|${priceDataVersion}` : null;

  // ── โหลดรายการ: เมื่อข้อมูลโปรเปลี่ยน (data_version) หรือราคาปกติเปลี่ยน — ไม่ใช่ทุกครั้งที่เปิดหน้า ──
  useEffect(() => {
    if (available !== true || cacheKey == null) return;
    if (itemsCache?.key === cacheKey) {
      setItems(itemsCache.items);
      setLoadState('ready');
      return;
    }
    let cancelled = false;
    setLoadState('loading');
    loadPromotionItems(supabase, today).then(list => {
      if (cancelled) return;
      itemsCache = { key: cacheKey, items: list };
      setItems(list);
      setLoadError('');
      setLoadState('ready');
    }).catch(error => {
      if (cancelled) return;
      // โหลดล้ม: คงรายการเดิมที่เห็นอยู่ (ถ้ามี) และไม่แตะตะกร้า — แจ้งให้ลองใหม่
      setLoadError(error instanceof Error ? error.message : 'โหลดรายการโปรโมชั่นไม่สำเร็จ');
      setLoadState('error');
    });
    return () => { cancelled = true; };
    // today ใช้เป็นแค่ขอบล่างของการดึง (ชุดที่ได้ครอบคลุมวันถัด ๆ ไป) — ข้ามเที่ยงคืนไม่ต้องดึงใหม่
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [available, cacheKey, reloadTick]);

  // ── ตะกร้า: จำข้ามการรีเฟรช · ตัดแถวที่หมดอายุ/หายไป "หลังโหลดสำเร็จเท่านั้น" (โหลดล้ม = ไม่ลบอะไร) ──
  useEffect(() => {
    try { localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart)); } catch { /* โหมดส่วนตัว/เต็ม — ใช้ต่อได้โดยไม่จำ */ }
  }, [cart]);
  useEffect(() => {
    try { localStorage.setItem(SHOW_UNPRICED_STORAGE_KEY, showUnpriced ? '1' : '0'); } catch { /* ใช้ต่อได้โดยไม่จำ */ }
  }, [showUnpriced]);
  useEffect(() => {
    if (!items || loadState !== 'ready') return;
    const valid = new Set(items.filter(item => isInRange(item, today)).map(promotionKey));
    setCart(previous => pruneCart(previous, valid));
  }, [items, loadState, today]);

  useEffect(() => {
    if (!preview) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setPreview(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [preview]);

  // ยังอ่านเวลารับทราบไม่สำเร็จ = ไม่รู้ว่าแถวไหนใหม่ → ไม่แสดง NEW เลย (Infinity: ไม่มี notify_at ไหนมาหลัง) แทนที่จะกะพริบ NEW ผิดทุกแถว
  const seenMs = !promotion.unreadReady ? Number.POSITIVE_INFINITY : promotion.lastSeenAt ? Date.parse(promotion.lastSeenAt) || 0 : 0;
  const groups = useMemo(
    () => groupItems(items ?? [], today, query, seenMs, { includeUnpriced: showUnpriced }),
    [items, today, query, seenMs, showUnpriced],
  );
  const summary = useMemo(() => summarize(groups), [groups]);
  // แถวที่ไม่มีราคาโปร/ข้อความโปร (ตามคำค้นปัจจุบัน) — ใช้บอกจำนวนที่ซ่อน และตัดสินว่าจะแสดงปุ่มสลับหรือไม่
  const unpriced = useMemo(() => countUnpriced(items ?? [], today, query), [items, today, query]);
  const rowsByKey = useMemo(() => new Map((items ?? []).map(item => [promotionKey(item), item])), [items]);
  const selectedSet = useMemo(() => new Set(cart.selected), [cart.selected]);
  const labelTotal = countLabels(cart, rowsByKey);
  const inRangeTotal = useMemo(() => (items ?? []).filter(item => isInRange(item, today)).length, [items, today]);
  const hasUnread = promotion.unread > 0 || summary.fresh > 0;

  const toggleSelected = useCallback((key: string) => {
    setCart(previous => previous.selected.includes(key)
      ? { ...previous, selected: previous.selected.filter(value => value !== key) }
      : { ...previous, selected: [...previous.selected, key] });
  }, []);
  const setQty = useCallback((key: string, value: unknown) => {
    setCart(previous => ({ ...previous, qty: { ...previous.qty, [key]: normalizeQty(value) } }));
  }, []);
  const selectAllVisible = () => {
    const keys = groups.flatMap(group => group.rows).filter(canPrint).map(promotionKey);
    setCart(previous => ({ ...previous, selected: [...new Set([...previous.selected, ...keys])] }));
  };
  const clearSelection = () => setCart(previous => ({ ...previous, selected: [] }));

  const print = (entries: PromotionPrintEntry[]) => {
    setMessage('');
    const result = printPromotionLabels(entries, generateBarcode);
    if (!result.ok) {
      setMessage(result.reason === 'blocked'
        ? 'เปิดหน้าต่างพิมพ์ไม่ได้ — กรุณาอนุญาต pop-ups ของเว็บนี้แล้วลองอีกครั้ง'
        : 'ไม่มีรายการที่พิมพ์ได้ (ต้องมีราคาโปรหรือข้อความโปร)');
    }
  };
  const printRow = (item: PromotionItem) => print([{ item, qty: cart.qty[promotionKey(item)] ?? 1 }]);
  const printSelected = () => print(cart.selected.flatMap(key => {
    const item = rowsByKey.get(key);
    return item ? [{ item, qty: cart.qty[key] ?? 1 }] : [];
  }));

  const acknowledge = async () => {
    if (!window.confirm('รับทราบโปรโมชั่นใหม่ทั้งหมดแล้ว?\nจุดแดงที่ปุ่ม Promotion จะหายไปสำหรับรหัสนี้')) return;
    setAcknowledging(true);
    const ok = await promotion.acknowledge();
    setAcknowledging(false);
    setMessage(ok ? '' : 'บันทึกการรับทราบไม่สำเร็จ กรุณาลองอีกครั้ง');
  };

  const formatTime = (ms: number) => new Date(ms).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'Asia/Bangkok' });
  const stampMs = promotion.checkedMs;
  const problem = promotion.syncProblem;
  const neverSynced = promotion.neverSynced;
  const loading = available === null || (available === true && (loadState === 'idle' || (loadState === 'loading' && !items)));

  return (
    <div className="app-container promo-page">
      <style>{PROMOTION_LABEL_CSS}</style>
      <div className="hero-header pd-glass-hero">
        <div className="hero-content">
          <h1 className="logo-premium"><AnimatedLogoText text="PROMOTION" /></h1>
          <div className="tagline-row pd-glass-row">
            <div className="pd-glass-controls">
              <div className="pd-glass-stamp" title={promotion.successMs !== null ? `ข้อมูลโปรโมชั่นเปลี่ยนครั้งล่าสุด ${formatTime(promotion.successMs)}` : undefined}>
                <span className="pd-glass-caption">ข้อมูล ณ <time className="pd-glass-date" dateTime={stampMs !== null ? new Date(stampMs).toISOString() : undefined}>
                  {stampMs !== null ? new Date(stampMs).toLocaleDateString('en-GB', { timeZone: 'Asia/Bangkok' }) : '—'}
                </time></span>
                <time className="pd-glass-clock" dateTime={stampMs !== null ? new Date(stampMs).toISOString() : undefined}>
                  {stampMs !== null ? new Date(stampMs).toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok' }) : '--:--:--'}
                </time>
              </div>
            </div>
          </div>
          <PageNavRow current="promotion" handlers={handlers} />
        </div>
      </div>

      {available === true && problem && !(neverSynced && problem.kind === 'stale') && (
        <div className="price-sync-alert" role="alert" title={describePromotionProblem(problem)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
            <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <span>ตรวจโปรโมชั่นล้มเหลว</span>
        </div>
      )}

      <div className="container promo-container">
        {available === false && (
          <div className="promo-state" role="status">
            <strong>ระบบโปรโมชั่นยังไม่พร้อมใช้งาน</strong>
            <span>ผู้ดูแลระบบต้องรัน promotion-setup.sql ใน Supabase และเปิด Promotion Agent ที่เครื่องในร้านก่อน (ดูวิธีติดตั้ง-agent-โปรโมชั่น.md)</span>
          </div>
        )}

        {available === true && neverSynced && (
          <div className="promo-state" role="status">
            <strong>ยังไม่มีข้อมูลโปรโมชั่น</strong>
            <span>เครื่องในร้านยังไม่เคยซิงค์ข้อมูลโปรโมชั่น — Agent จะอ่านข้อมูลทุกวันเวลา 08:05 น. หรือให้ผู้ดูแลกดอัปเดตจากปุ่มเฟือง ⚙️</span>
          </div>
        )}

        {loading && <div className="promo-state" role="status">กำลังโหลดโปรโมชั่น…</div>}

        {available === true && loadState === 'error' && (
          <div className="promo-error" role="alert">
            {loadError}
            <button type="button" className="promo-link-btn" onClick={() => { itemsCache = null; setLoadError(''); setReloadTick(tick => tick + 1); }}>ลองอีกครั้ง</button>
          </div>
        )}

        {available === true && items && !neverSynced && (
          <>
            {promotion.skippedPromotions > 0 && (
              <div className="promo-note" role="note">
                ℹ️ มี {promotion.skippedPromotions.toLocaleString()} โปรโมชั่นแบบ “ทั้งร้าน / กลุ่มสินค้า” ที่ไม่ระบุสินค้าเจาะจง จึงไม่แสดงในตารางป้ายนี้ (ดูได้ใน ProMaxx)
              </div>
            )}

            <div className="table-search-row table-search-row--center promo-search">
              <div className="search-premium">
                <input
                  type="text"
                  className="search-input-premium"
                  placeholder="ค้นหา SKU / ชื่อสินค้า / ชื่อโปร..."
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  aria-label="ค้นหาสินค้าโปรโมชั่น"
                />
                <button className="search-btn-premium" type="button" aria-label="ค้นหา" onClick={() => setQuery(value => value.trim())}>
                  <SearchIcon />
                </button>
              </div>
            </div>

            <div className="product-table-wrap promo-table-wrap">
              <div className="promo-toolbar">
                <span className="promo-count">
                  {summary.rows.toLocaleString()} รายการ · {summary.promotions.toLocaleString()} โปรโมชั่น
                  {summary.printable < summary.rows && <em> · พิมพ์ได้ {summary.printable.toLocaleString()}</em>}
                  {!showUnpriced && unpriced.rows > 0 && <em title={UNPRICED_EXPLAIN}> · ซ่อน {unpriced.rows.toLocaleString()} รายการที่ไม่มีราคาโปร</em>}
                  {loadState === 'loading' && <em> · กำลังอัปเดตรายการ…</em>}
                </span>
                <span className="promo-toolbar-actions">
                  {/* ยังแสดงปุ่มต่อเมื่อเปิดอยู่ แม้คำค้นปัจจุบันไม่มีแถวไร้ราคา — ไม่งั้นปิดสวิตช์ไม่ได้จนกว่าจะล้างคำค้น */}
                  {(showUnpriced || unpriced.rows > 0) && (
                    // ป้ายข้อความบอกสิ่งที่ "กดแล้วจะเกิด" อยู่แล้ว — ไม่ใส่ aria-pressed ซ้ำ (โปรแกรมอ่านหน้าจอจะอ่านซ้ำซ้อนและชวนสับสน)
                    <button type="button" className={`promo-btn promo-btn--toggle${showUnpriced ? ' is-on' : ''}`}
                      onClick={() => setShowUnpriced(value => !value)} title={UNPRICED_EXPLAIN}>
                      {showUnpriced ? 'ซ่อนรายการที่ไม่มีราคา' : `แสดงรายการที่ไม่มีราคา (${unpriced.rows.toLocaleString()})`}
                    </button>
                  )}
                  {hasUnread && (
                    <button type="button" className="promo-btn promo-btn--ack" onClick={() => { void acknowledge(); }} disabled={acknowledging}
                      title="รับทราบโปรโมชั่นใหม่ทั้งหมด — เปิดดูเฉย ๆ ไม่ทำให้จุดแดงหาย">
                      ✓ รับทราบ{promotion.unread > 0 ? ` (${promotion.unread.toLocaleString()} ใหม่)` : ''}
                    </button>
                  )}
                  <button type="button" className="promo-btn" onClick={selectAllVisible} disabled={summary.printable === 0}>เลือกทั้งหมด</button>
                  <button type="button" className="promo-btn" onClick={clearSelection} disabled={cart.selected.length === 0}>ล้างที่เลือก</button>
                  <button type="button" className="promo-btn promo-btn--print" onClick={printSelected} disabled={labelTotal === 0}>
                    🖨️ พิมพ์ที่เลือก ({labelTotal.toLocaleString()} ป้าย)
                  </button>
                </span>
              </div>

              {message && <div className="promo-error" role="alert">{message}</div>}

              <table className="promo-table">
                <thead>
                  <tr>
                    <th className="promo-col-check" aria-label="เลือก" />
                    <th className="promo-col-sku">SKU</th>
                    <th className="promo-col-name">NAME</th>
                    <th className="promo-col-price">Price</th>
                    <th className="promo-col-promo" title="ราคาโปร = ราคาระดับ 9 (FMLPRICE) ใน ProMaxx">Promotion</th>
                    <th className="promo-col-qty">จำนวนป้าย</th>
                    <th className="promo-col-act">ปริ้น</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.length === 0 ? (
                    <tr><td colSpan={7} className="promo-empty">
                      {inRangeTotal === 0
                        ? 'ตอนนี้ไม่มีสินค้าที่อยู่ในช่วงโปรโมชั่น'
                        : unpriced.rows > 0 && !showUnpriced
                          // มีแถวตรงเงื่อนไข แต่ทุกแถวไม่มีราคาโปร (ซ่อนอยู่) — อย่าบอกว่า "ไม่พบ" ทั้งที่มี
                          ? `ตอนนี้ไม่มีรายการที่พิมพ์ป้ายได้ — มี ${unpriced.rows.toLocaleString()} รายการที่ยังไม่มีราคาโปร (ซ่อนอยู่) กด “แสดงรายการที่ไม่มีราคา” เพื่อดู`
                          : 'ไม่พบรายการที่ตรงกับคำค้น'}
                    </td></tr>
                  ) : groups.map(group => {
                    const remaining = daysLeft(group.endDate, today);
                    const left = describeDaysLeft(remaining);
                    return (
                      <Fragment key={group.id}>
                        <tr className="promo-group-row">
                          <td colSpan={7}>
                            <span className="promo-group-name">{group.name ?? group.code ?? `โปร ${group.id}`}</span>
                            {group.code && group.name && <span className="promo-group-code">{group.code}</span>}
                            {group.wizardId != null && <span className="promo-group-kind">{wizardName(group.wizardId)}</span>}
                            <span className="promo-group-range">{formatPromoRange(group.begDate, group.endDate)}</span>
                            {left && <span className={`promo-group-left${remaining !== null && remaining <= 2 ? ' promo-group-left--soon' : ''}`}>{left}</span>}
                            {group.newCount > 0 && <span className="promo-badge-new">NEW {group.newCount}</span>}
                            {group.hiddenCount > 0 && (
                              <span className="promo-group-hidden" title={UNPRICED_EXPLAIN}>ซ่อน {group.hiddenCount.toLocaleString()} รายการที่ไม่มีราคา</span>
                            )}
                          </td>
                        </tr>
                        {group.rows.map(row => {
                          const key = promotionKey(row);
                          const printable = canPrint(row);
                          const promo = promoValue(row);
                          const warnings = itemWarnings(row);
                          const warn = warnings.filter(w => w.level === 'warn');
                          const qty = cart.qty[key] ?? 1;
                          const facts = describeFacts(row);
                          return (
                            <tr key={key} className={selectedSet.has(key) ? 'row-selected' : undefined}>
                              <td className="promo-col-check">
                                <input
                                  type="checkbox"
                                  checked={selectedSet.has(key)}
                                  disabled={!printable}
                                  onChange={() => toggleSelected(key)}
                                  aria-label={`เลือก ${row.sku}`}
                                />
                              </td>
                              <td className="promo-col-sku">{row.sku}</td>
                              <td className="promo-col-name">
                                <div className="promo-name" title={row.item_name ?? undefined}>{row.item_name}</div>
                                <div className="promo-sub">
                                  {row.unit && <span className="promo-unit">{row.unit}</span>}
                                  {printable && isNewItem(row, seenMs) && <span className="promo-badge-new">NEW</span>}
                                  {warnings.length > 0 && (
                                    <span className={`promo-warn${warn.length === 0 ? ' promo-warn--info' : ''}`} title={warnings.map(w => w.text).join('\n')}>
                                      {warn.length > 0 ? '⚠️' : 'ℹ️'} {warnings.length}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="promo-col-price">{row.price != null ? formatMoney(row.price).text : '-'}</td>
                              <td className="promo-col-promo">
                                {promo.kind === 'price' && <span className="promo-chip promo-chip--price">฿{formatMoney(promo.price).text}</span>}
                                {promo.kind === 'text' && <span className="promo-chip promo-chip--text" title={promo.text}>{promo.text}</span>}
                                {promo.kind === 'none' && <span className="promo-chip promo-chip--none" title={facts || 'ไม่มีราคาระดับ 9 ของสินค้า/หน่วยนี้ใน ProMaxx'}>ยังไม่มีราคาโปร</span>}
                              </td>
                              <td className="promo-col-qty">
                                <span className="promo-qty">
                                  <button type="button" aria-label="ลดจำนวนป้าย" onClick={() => setQty(key, qty - 1)} disabled={qty <= 1}>−</button>
                                  <input
                                    type="number" min={1} max={MAX_LABELS_PER_ROW} value={qty}
                                    onChange={event => setQty(key, event.target.value)}
                                    aria-label={`จำนวนป้ายของ ${row.sku}`}
                                  />
                                  <button type="button" aria-label="เพิ่มจำนวนป้าย" onClick={() => setQty(key, qty + 1)} disabled={qty >= MAX_LABELS_PER_ROW}>+</button>
                                </span>
                              </td>
                              <td className="promo-col-act">
                                <button type="button" className="promo-icon-btn" title="ดูตัวอย่างป้าย" aria-label={`ดูตัวอย่างป้าย ${row.sku}`}
                                  onClick={() => setPreview(row)}>🔍</button>
                                <button type="button" className="promo-icon-btn promo-icon-btn--print"
                                  title={printable ? `พิมพ์ป้าย ${qty} ใบ` : 'ไม่มีราคาระดับ 9 หรือข้อความโปร — พิมพ์ไม่ได้'}
                                  aria-label={`พิมพ์ป้าย ${row.sku}`} disabled={!printable} onClick={() => printRow(row)}>🖨️</button>
                              </td>
                            </tr>
                          );
                        })}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {preview && (
        <div className="modal-overlay promo-modal" role="dialog" aria-modal="true" aria-label="ตัวอย่างป้ายโปรโมชั่น">
          <div className="modal-content promo-modal-content">
            <div className="modal-header">
              <h2>ตัวอย่างป้าย · {preview.sku}</h2>
              <button className="modal-close" type="button" onClick={() => setPreview(null)} aria-label="ปิด" autoFocus>✕</button>
            </div>
            <div className="promo-preview-body">
              <div className="promo-preview-stage">
                {/* markup เดียวกับที่พิมพ์ (labelHtmlFor) — ทุกค่าผ่าน escapeHtml ใน promotionLabel.ts */}
                <div className="promo-preview-scaler" dangerouslySetInnerHTML={{ __html: labelHtmlFor(preview, generateBarcode) }} />
              </div>
              <ul className="promo-preview-notes">
                <li>ช่วงโปร {formatPromoRange(preview.beg_date, preview.end_date)} · {preview.promo_name ?? preview.promo_code ?? ''}</li>
                {itemWarnings(preview).map(w => <li key={w.code} className={w.level === 'warn' ? 'is-warn' : undefined}>{w.level === 'warn' ? '⚠️' : 'ℹ️'} {w.text}</li>)}
                {!canPrint(preview) && <li className="is-warn">⚠️ ไม่มีราคาระดับ 9 ของสินค้า/หน่วยนี้ใน ProMaxx (และไม่มีข้อความโปร) — พิมพ์ไม่ได้{describeFacts(preview) ? ` (ProMaxx: ${describeFacts(preview)})` : ''}</li>}
              </ul>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn-outline" onClick={() => setPreview(null)}>ปิด</button>
              <button type="button" className="btn-premium" disabled={!canPrint(preview)} onClick={() => printRow(preview)}>🖨️ พิมพ์ ({cart.qty[promotionKey(preview)] ?? 1} ป้าย)</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
