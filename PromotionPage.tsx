/**
 * หน้า Promotion — แบบที่ 6 "Label Stack" (ผู้ใช้เลือกจาก public/promotion-page-designs.html — 2026-12-02)
 *   ชั้น 1 (หน้าการ์ด): การ์ดใหญ่ของแต่ละโปร มีพัดป้ายจริง 3 ใบ · ช่วงวัน · เหลือกี่วัน · NEW · จำนวนป้ายที่พิมพ์ได้
 *   ชั้น 2 (กดการ์ดเข้าไป): ไทล์ภาพป้ายจริงของทุกรายการในโปร แตะที่ป้ายเพื่อเลือก + จำนวนป้าย + 🔍 ขยาย + 🖨️ พิมพ์ทีละใบ
 *   ตะกร้าจำข้ามโปร (เลือกจากหลายโปรแล้วพิมพ์รวมครั้งเดียว) — แถบพิมพ์ติดล่างบอกจำนวนป้าย/โปร/แผ่น A4
 * ส่วนแสดงผลของการ์ด/ไทล์/แถบพิมพ์อยู่ที่ PromotionCards.tsx · ตรรกะบริสุทธิ์อยู่ที่ promotionRows.ts (มีเทส)
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './supabase';
import { AnimatedLogoText } from './AnimatedLogo';
import { PageNavRow, type NavHandlers } from './pageAccess';
import { SearchIcon } from './SearchIcon';
import type { PromotionSyncApi } from './usePromotionSync';
import { loadPromotionItems } from './promotionData';
import { PROMOTION_LABEL_CSS } from './promotionLabel';
import { labelHtmlFor, printPromotionLabels, type PromotionPrintEntry } from './promotionPrint';
import { compactSummary, logAuditEvent } from './auditLog';
import {
  EMPTY_CART, canPrint, countUnpriced, daysLeft, describeDaysLeft, describePromotionProblem, formatPromoRange, groupItems,
  groupSelection, isInRange, isInfoOnly, isNewItem, itemWarnings, matchesFreeItems, matchesQuery, normalizeQty, parseCart, promotionKey, pruneCart,
  summarize, summarizeCart, wizardName,
  type PromotionCart, type PromotionItem,
} from './promotionRows';
import {
  BackIcon, CalendarIcon, PrintIcon, PromotionCard, PromotionInfoCard, PromotionInfoPopup, PromotionPrintBar, PromotionTile, UNPRICED_EXPLAIN, groupTitle,
} from './PromotionCards';
import {
  captureInfoTicketOrigin, capturePromotionCardOrigin, playDetailBackExit, playInfoTicketTear, playOverviewBackEnter, playPromotionCardOpen,
  type CardOpenOrigin,
} from './promotionCardAnim';
import './PromotionPage.css';

const CART_STORAGE_KEY = 'promotionCartItems';
// ปุ่ม "แสดงรายการที่ไม่มีราคา" — จำข้ามการรีเฟรชต่อเบราว์เซอร์ · ค่าเริ่มต้น = ซ่อน (ผู้ใช้เลือก 2026-12-02)
const SHOW_UNPRICED_STORAGE_KEY = 'promotionShowUnpriced';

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
  // ชั้น 2: โปรที่กดเข้าไปอยู่ (null = หน้าการ์ด) + คำค้นภายในโปรนั้น (แยกจากช่องค้นหาหน้าการ์ด)
  const [openId, setOpenId] = useState<number | null>(null);
  const [itemQuery, setItemQuery] = useState('');
  // Popup ดูรายการสินค้าร่วมรายการของการ์ดข้อมูล (กดการ์ดข้อมูล → ลอยฉีกคูปองแบบที่ 32 → เปิด Popup — ไม่เข้าหน้าพิมพ์ป้าย)
  const [infoPopup, setInfoPopup] = useState<{ id: number; fromTear: boolean } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const fxLayerRef = useRef<HTMLDivElement>(null);
  const infoFxRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const overviewRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const savedScroll = useRef(0);
  const lastOpened = useRef<number | null>(null);
  const lastInfoCardRef = useRef<number | null>(null);
  const pendingAnimRef = useRef<CardOpenOrigin | null>(null);
  const pendingBackEnterRef = useRef(false);
  const closingBackRef = useRef(false);
  const cancelAnimRef = useRef<(() => void) | null>(null);
  const cancelBackAnimRef = useRef<(() => void) | null>(null);
  const cancelInfoAnimRef = useRef<(() => void) | null>(null);
  const liftedTicketRef = useRef<HTMLElement | null>(null);
  // handler ของไทล์ต้องคงที่ (ไทล์เป็น memo) — พิมพ์ทีละใบอ่านจำนวนป้ายล่าสุดจาก ref ไม่ผูกกับ state โดยตรง
  const cartRef = useRef(cart);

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
    cartRef.current = cart;
    try { localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart)); } catch { /* โหมดส่วนตัว/เต็ม — ใช้ต่อได้โดยไม่จำ */ }
  }, [cart]);
  useEffect(() => {
    try { localStorage.setItem(SHOW_UNPRICED_STORAGE_KEY, showUnpriced ? '1' : '0'); } catch { /* ใช้ต่อได้โดยไม่จำ */ }
  }, [showUnpriced]);
  useEffect(() => {
    if (!items || loadState !== 'ready') return;
    // การ์ดข้อมูลไม่มีป้ายให้เลือก — ตัดคีย์ของโปรชุดนี้ที่ค้างในตะกร้าเก่า (เช่นเลือกไว้ตอนที่โปรชุด 11/1/1 หรือ 11/2/1 ยังพิมพ์ได้)
    const valid = new Set(items.filter(item => isInRange(item, today) && !isInfoOnly(item)).map(promotionKey));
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
  // การ์ด = โปรที่อยู่ในช่วงวันนี้ "ไม่กรองคำค้น" (ตัวเลขบนการ์ดต้องไม่แกว่งตามที่พิมพ์) · คำค้นแค่เลือกว่าการ์ดไหนแสดง
  const baseGroups = useMemo(
    () => groupItems(items ?? [], today, '', seenMs, { includeUnpriced: showUnpriced }),
    [items, today, seenMs, showUnpriced],
  );
  const searching = query.trim() !== '';
  const matchedRows = useMemo(
    () => (searching ? new Map(groupItems(items ?? [], today, query, seenMs, { includeUnpriced: showUnpriced }).map(group => [group.id, group.rows.length] as const)) : null),
    [items, today, query, seenMs, showUnpriced, searching],
  );
  const cards = useMemo(
    () => (matchedRows
      ? baseGroups.filter(group => matchedRows.has(group.id) || matchesFreeItems(group.freeItems, query))
      : baseGroups),
    [baseGroups, matchedRows, query],
  );
  const summary = useMemo(() => summarize(baseGroups), [baseGroups]);
  // แถวที่ไม่มีราคาโปร/ข้อความโปร (ตามคำค้นปัจจุบัน) — ใช้บอกจำนวนที่ซ่อน และตัดสินว่าจะแสดงปุ่มสลับหรือไม่
  const unpriced = useMemo(() => countUnpriced(items ?? [], today, query), [items, today, query]);
  const rowsByKey = useMemo(() => new Map((items ?? []).map(item => [promotionKey(item), item])), [items]);
  const selectedSet = useMemo(() => new Set(cart.selected), [cart.selected]);
  const basket = useMemo(() => summarizeCart(cart, rowsByKey), [cart, rowsByKey]);
  const inRangeTotal = useMemo(() => (items ?? []).filter(item => isInRange(item, today)).length, [items, today]);
  const hasUnread = promotion.unread > 0 || summary.fresh > 0;

  // ชั้น 2: โปรที่เปิดอยู่ (ถ้าโปรหายไป เช่น ข้ามเที่ยงคืน/ซ่อนแถวไร้ราคาจนไม่เหลือแถว → กลับหน้าการ์ดเอง)
  // การ์ดข้อมูล (infoOnly) เปิดเข้าไปหน้าพิมพ์ป้ายไม่ได้ — ถ้าโปรที่เปิดอยู่กลายเป็นชุดนี้ตอนข้อมูลโหลดใหม่ ก็กลับหน้าการ์ดเอง
  const openGroup = useMemo(() => (openId != null ? baseGroups.find(group => group.id === openId && !group.infoOnly) ?? null : null), [baseGroups, openId]);
  const infoGroup = useMemo(() => (infoPopup != null ? baseGroups.find(group => group.id === infoPopup.id && group.infoOnly) ?? null : null), [baseGroups, infoPopup]);
  const detailRows = useMemo(
    () => (openGroup ? openGroup.rows.filter(row => matchesQuery(row, itemQuery)) : []),
    [openGroup, itemQuery],
  );
  const isDetail = openGroup !== null;

  useEffect(() => {
    if (openId != null && items && loadState === 'ready' && !openGroup) {
      cancelBackAnimRef.current?.();
      cancelBackAnimRef.current = null;
      closingBackRef.current = false;
      pendingBackEnterRef.current = false;
      setOpenId(null);
      setItemQuery('');
    }
  }, [openId, items, loadState, openGroup]);

  useEffect(() => {
    if (infoPopup != null && items && loadState === 'ready' && !infoGroup) {
      liftedTicketRef.current?.classList.remove('is-lifted');
      liftedTicketRef.current = null;
      setInfoPopup(null);
    }
  }, [infoPopup, items, loadState, infoGroup]);

  useEffect(() => () => {
    cancelBackAnimRef.current?.();
    cancelBackAnimRef.current = null;
    closingBackRef.current = false;
    pendingBackEnterRef.current = false;
    cancelInfoAnimRef.current?.();
    cancelInfoAnimRef.current = null;
    liftedTicketRef.current?.classList.remove('is-lifted');
    liftedTicketRef.current = null;
  }, []);

  // เข้า/ออกจากโปร: คงแถบ .hero-header ไว้บนจอเสมอ (ไม่เลื่อนตัดหัวหน้าออกจนภาพกระตุกตอนอนิเมชั่นเริ่ม)
  // เฉพาะกรณีเลื่อนลงมาไกลเกินหัวเนื้อหาจึงเลื่อนกลับ top: 0 · ออกแล้วกลับตำแหน่งเดิม โฟกัสการ์ดใบเดิม และเล่นอนิเมชั่นเลื่อนขวาคืนหน้าหลัก (แบบที่ 1)
  // ตอนกดเข้าการ์ดที่พิมพ์ป้ายได้ เล่นอนิเมชั่นป้ายลอยขึ้นซ้อนรวม 1 ป้าย (ค้าง 0.1 วิ) แล้วพลิก 3 มิติกระจายลงแต่ละช่องทีละใบ
  useLayoutEffect(() => {
    cancelAnimRef.current?.();
    cancelAnimRef.current = null;
    if (isDetail) {
      cancelBackAnimRef.current?.();
      cancelBackAnimRef.current = null;
      pendingBackEnterRef.current = false;
      closingBackRef.current = false;
      const containerTop = containerRef.current ? containerRef.current.getBoundingClientRect().top + window.scrollY : 0;
      if (window.scrollY > containerTop) {
        window.scrollTo({ top: 0 });
      }
      backRef.current?.focus({ preventScroll: true });
      const origin = pendingAnimRef.current;
      pendingAnimRef.current = null;
      if (origin && containerRef.current && fxLayerRef.current && detailRef.current) {
        cancelAnimRef.current = playPromotionCardOpen(containerRef.current, fxLayerRef.current, detailRef.current, origin);
      }
    } else if (lastOpened.current !== null) {
      pendingAnimRef.current = null;
      cancelBackAnimRef.current?.();
      cancelBackAnimRef.current = null;
      const returnedId = lastOpened.current;
      lastOpened.current = null;
      const shouldAnimateBack = pendingBackEnterRef.current;
      pendingBackEnterRef.current = false;
      closingBackRef.current = false;
      window.scrollTo({ top: savedScroll.current });
      const cardEl = document.querySelector<HTMLElement>(`[data-promo-card="${returnedId}"]`);
      cardEl?.focus({ preventScroll: true });
      if (shouldAnimateBack && overviewRef.current) {
        cancelBackAnimRef.current = playOverviewBackEnter(overviewRef.current, cardEl);
      }
    }
    return () => {
      cancelAnimRef.current?.();
      cancelAnimRef.current = null;
    };
  }, [isDetail]);

  // ถ้าผู้ใช้พิมพ์ค้นหาหรือสลับแสดงรายการไม่มีราคาระหว่างอนิเมชั่นกำลังเล่น ให้ยกเลิกทันทีเพื่อไม่ให้ไทล์ที่กรองใหม่ค้างจาง
  useEffect(() => {
    cancelAnimRef.current?.();
    cancelAnimRef.current = null;
  }, [itemQuery, showUnpriced]);

  const openPromotion = useCallback((id: number) => {
    cancelBackAnimRef.current?.();
    cancelBackAnimRef.current = null;
    closingBackRef.current = false;
    pendingBackEnterRef.current = false;
    cancelInfoAnimRef.current?.();
    cancelInfoAnimRef.current = null;
    liftedTicketRef.current?.classList.remove('is-lifted');
    liftedTicketRef.current = null;
    setInfoPopup(null);
    savedScroll.current = window.scrollY;
    lastOpened.current = id;
    pendingAnimRef.current = containerRef.current ? capturePromotionCardOrigin(containerRef.current, id) : null;
    setMessage('');
    setItemQuery('');
    setOpenId(id);
  }, []);
  const closePromotion = useCallback(() => {
    if (closingBackRef.current) return;
    cancelAnimRef.current?.();
    cancelAnimRef.current = null;
    cancelBackAnimRef.current?.();
    cancelBackAnimRef.current = null;
    pendingAnimRef.current = null;
    closingBackRef.current = true;
    pendingBackEnterRef.current = true;
    const finishClose = () => {
      closingBackRef.current = false;
      setItemQuery('');
      setOpenId(null);
    };
    cancelBackAnimRef.current = playDetailBackExit(detailRef.current, backRef.current, finishClose);
  }, []);

  const openInfoPopup = useCallback((id: number) => {
    cancelBackAnimRef.current?.();
    cancelBackAnimRef.current = null;
    closingBackRef.current = false;
    pendingBackEnterRef.current = false;
    cancelInfoAnimRef.current?.();
    cancelInfoAnimRef.current = null;
    liftedTicketRef.current?.classList.remove('is-lifted');
    liftedTicketRef.current = null;
    lastInfoCardRef.current = id;

    const origin = containerRef.current ? captureInfoTicketOrigin(containerRef.current, id) : null;
    if (origin && infoFxRef.current) {
      liftedTicketRef.current = origin.sourceTicket;
      cancelInfoAnimRef.current = playInfoTicketTear(infoFxRef.current, origin, () => {
        setInfoPopup({ id, fromTear: true });
      });
    } else {
      setInfoPopup({ id, fromTear: false });
    }
  }, []);

  const closeInfoPopup = useCallback(() => {
    cancelInfoAnimRef.current?.();
    cancelInfoAnimRef.current = null;
    liftedTicketRef.current?.classList.remove('is-lifted');
    liftedTicketRef.current = null;
    setInfoPopup(null);
    if (lastInfoCardRef.current !== null) {
      document.querySelector<HTMLElement>(`[data-promo-card="${lastInfoCardRef.current}"]`)?.focus({ preventScroll: true });
      lastInfoCardRef.current = null;
    }
  }, []);

  const toggleSelected = useCallback((key: string) => {
    setCart(previous => previous.selected.includes(key)
      ? { ...previous, selected: previous.selected.filter(value => value !== key) }
      : { ...previous, selected: [...previous.selected, key] });
  }, []);
  const setQty = useCallback((key: string, value: unknown) => {
    setCart(previous => ({ ...previous, qty: { ...previous.qty, [key]: normalizeQty(value) } }));
  }, []);
  // "เลือกทั้งหมด/ล้าง" ในหน้าโปร = เฉพาะโปรที่เปิดอยู่ (ตะกร้าของโปรอื่นไม่ถูกแตะ) — เลือกเฉพาะแถวที่เห็นตามคำค้นและปริ้นได้
  const selectAllInOpen = () => {
    const keys = detailRows.filter(canPrint).map(promotionKey);
    setCart(previous => ({ ...previous, selected: [...new Set([...previous.selected, ...keys])] }));
  };
  const clearOpenSelection = () => {
    if (!openGroup) return;
    const keys = new Set(openGroup.rows.map(promotionKey));
    setCart(previous => ({ ...previous, selected: previous.selected.filter(key => !keys.has(key)) }));
  };
  const clearSelection = () => setCart(previous => ({ ...previous, selected: [] }));

  const print = useCallback((entries: PromotionPrintEntry[]) => {
    setMessage('');
    const result = printPromotionLabels(entries, generateBarcode);
    if (!result.ok) {
      setMessage(result.reason === 'blocked'
        ? 'เปิดหน้าพิมพ์ไม่ได้ — กรุณาอนุญาต pop-ups ของเว็บนี้แล้วลองอีกครั้ง'
        : 'ไม่มีรายการที่พิมพ์ได้ (ต้องมีราคาโปรหรือข้อความโปร)');
    } else {
      const totalCopies = entries.reduce((sum, e) => sum + (e.qty || 1), 0);
      const first = entries.length === 1 ? entries[0].item : null;
      void logAuditEvent({
        eventType: 'print',
        page: 'promotion',
        summary: compactSummary([
          `พิมพ์ป้ายโปรโมชั่น ${entries.length.toLocaleString()} รายการ (${totalCopies.toLocaleString()} ป้าย)`,
          first ? `SKU ${first.sku}` : null,
          first ? first.item_name : null,
        ]),
      });
    }
  }, [generateBarcode]);
  const printRow = useCallback((item: PromotionItem) => print([{ item, qty: cartRef.current.qty[promotionKey(item)] ?? 1 }]), [print]);
  // พิมพ์ "ทั้งตะกร้า" (ทุกโปรที่เลือกไว้ ไม่ใช่เฉพาะโปรที่เปิดอยู่) ตามลำดับที่ติ๊ก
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

  const toggleUnpricedButton = (hiddenCount: number) => (
    // ป้ายข้อความบอกสิ่งที่ "กดแล้วจะเกิด" อยู่แล้ว — ไม่ใส่ aria-pressed ซ้ำ (โปรแกรมอ่านหน้าจอจะอ่านซ้ำซ้อนและชวนสับสน)
    <button type="button" className={`promo-btn promo-btn--toggle${showUnpriced ? ' is-on' : ''}`}
      onClick={() => setShowUnpriced(value => !value)} title={UNPRICED_EXPLAIN}>
      {showUnpriced ? 'ซ่อนรายการที่ไม่มีราคา' : `แสดงรายการที่ไม่มีราคา (${hiddenCount.toLocaleString()})`}
    </button>
  );

  // ── ส่วนของโปรที่เปิดอยู่ (ชั้น 2) ──
  const renderDetail = (group: NonNullable<typeof openGroup>) => {
    const remaining = daysLeft(group.endDate, today);
    const left = describeDaysLeft(remaining);
    const kind = group.wizardId != null ? wizardName(group.wizardId) : '';
    const inGroup = groupSelection(group.rows, selectedSet, cart.qty);
    const printableVisible = detailRows.filter(canPrint).length;
    return (
      <>
        <nav className="promo-crumb" aria-label="เส้นทาง">
          <button type="button" className="promo-btn promo-btn--back" ref={backRef} onClick={closePromotion}><BackIcon /> กลับ</button>
          <span aria-hidden="true">/</span>
          <b>{groupTitle(group)}</b>
        </nav>

        <div className="promo-detail-head">
          <div className="promo-detail-info">
            <div className="promo-detail-name">{groupTitle(group)}</div>
            <div className="promo-detail-meta">
              {kind && <span className="promo-pill promo-pill--kind">{kind}</span>}
              <span className="promo-detail-range"><CalendarIcon /> {formatPromoRange(group.begDate, group.endDate)}</span>
              {left && <span className={`promo-pill${remaining !== null && remaining <= 2 ? ' promo-pill--soon' : ''}`}>{left}</span>}
              {group.newCount > 0 && <span className="promo-badge-new">NEW {group.newCount}</span>}
              {group.hiddenCount > 0 && (
                <span className="promo-pill promo-pill--hide" title={UNPRICED_EXPLAIN}>ซ่อน {group.hiddenCount.toLocaleString()} รายการที่ไม่มีราคา</span>
              )}
            </div>
          </div>
        </div>

        <div className="promo-detail-tools">
          <div className="search-premium promo-itemsearch">
            <input
              type="text"
              className="search-input-premium"
              placeholder="ค้นหาในโปรนี้..."
              value={itemQuery}
              onChange={event => setItemQuery(event.target.value)}
              aria-label="ค้นหารายการในโปรนี้"
            />
            <button className="search-btn-premium" type="button" aria-label="ค้นหา" onClick={() => setItemQuery(value => value.trim())}>
              <SearchIcon />
            </button>
          </div>
          {(showUnpriced || group.hiddenCount > 0) && toggleUnpricedButton(group.hiddenCount)}
          <button type="button" className="promo-btn" onClick={selectAllInOpen} disabled={printableVisible === 0}>เลือกทั้งหมด</button>
          <button type="button" className="promo-btn" onClick={clearOpenSelection} disabled={inGroup.items === 0}>ล้างที่เลือก</button>
        </div>

        {detailRows.length === 0 ? (
          <div className="promo-empty">{itemQuery.trim() ? 'ไม่พบรายการที่ตรงกับคำค้น' : 'ไม่มีรายการที่พิมพ์ได้'}</div>
        ) : (
          <div className="promo-tiles">
            {detailRows.map(row => {
              const key = promotionKey(row);
              return (
                <PromotionTile
                  key={key} row={row} selected={selectedSet.has(key)} qty={cart.qty[key] ?? 1}
                  isNew={canPrint(row) && isNewItem(row, seenMs)} generateBarcode={generateBarcode}
                  onToggle={toggleSelected} onQty={setQty} onPreview={setPreview} onPrint={printRow}
                />
              );
            })}
          </div>
        )}
      </>
    );
  };

  // ── หน้าการ์ด (ชั้น 1) ──
  const renderOverview = () => (
    <>
      <div className="promo-obar">
        <div className="search-premium">
          <input
            type="text"
            className="search-input-premium"
            placeholder="ค้นหา SKU / ชื่อสินค้า"
            value={query}
            onChange={event => setQuery(event.target.value)}
            aria-label="ค้นหาสินค้าโปรโมชั่น"
          />
          <button className="search-btn-premium" type="button" aria-label="ค้นหา" onClick={() => setQuery(value => value.trim())}>
            <SearchIcon />
          </button>
        </div>
        <div className="promo-obar-actions">
          {/* ยังแสดงปุ่มต่อเมื่อเปิดอยู่ แม้คำค้นปัจจุบันไม่มีแถวไร้ราคา — ไม่งั้นปิดสวิตช์ไม่ได้จนกว่าจะล้างคำค้น */}
          {(showUnpriced || unpriced.rows > 0) && toggleUnpricedButton(unpriced.rows)}
          {hasUnread && (
            <button type="button" className="promo-btn promo-btn--ack" onClick={() => { void acknowledge(); }} disabled={acknowledging}
              title="รับทราบโปรโมชั่นใหม่">
              ✓ รับทราบ{promotion.unread > 0 ? ` (${promotion.unread.toLocaleString()} ใหม่)` : ''}
            </button>
          )}
          <span className="promo-osum">
            มี {summary.promotions.toLocaleString()} โปรโมชั่น · มีป้ายราคา {summary.printable.toLocaleString()} รายการที่พิมพ์ได้
            {!showUnpriced && unpriced.rows > 0 && <em title={UNPRICED_EXPLAIN}> · ซ่อน {unpriced.rows.toLocaleString()} รายการที่ไม่มีราคาโปรโมชั่น</em>}
            {showUnpriced && summary.printable < summary.rows && <em> · ไม่มีราคาโปรโมชั่น {(summary.rows - summary.printable).toLocaleString()}</em>}
            {loadState === 'loading' && <em> · กำลังอัปเดตรายการ…</em>}
          </span>
        </div>
      </div>

      {cards.length === 0 ? (
        <div className="promo-empty">
          {inRangeTotal === 0
            ? 'ตอนนี้ไม่มีสินค้าที่อยู่ในช่วงโปรโมชั่น'
            : unpriced.rows > 0 && !showUnpriced
              // มีแถวตรงเงื่อนไข แต่ทุกแถวไม่มีราคาโปร (ซ่อนอยู่) — อย่าบอกว่า "ไม่พบ" ทั้งที่มี
              ? `ตอนนี้ไม่มีรายการที่พิมพ์ป้ายได้ — มี ${unpriced.rows.toLocaleString()} รายการที่ยังไม่มีราคาโปร (ซ่อนอยู่) กด “แสดงรายการที่ไม่มีราคา” เพื่อดู`
              : 'ไม่พบรายการที่ตรงกับคำค้น'}
        </div>
      ) : (
        <div className="promo-cards">
          {cards.map(group => group.infoOnly ? (
            <PromotionInfoCard
              key={group.id} group={group} today={today} matchCount={matchedRows ? (matchedRows.get(group.id) ?? null) : null}
              onViewItems={openInfoPopup}
            />
          ) : (
            <PromotionCard
              key={group.id} group={group} today={today} matchCount={matchedRows ? (matchedRows.get(group.id) ?? null) : null}
              selection={groupSelection(group.rows, selectedSet, cart.qty)} generateBarcode={generateBarcode} onOpen={openPromotion}
            />
          ))}
        </div>
      )}
    </>
  );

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

      <div className="container promo-container" ref={containerRef}>
        <div className="promo-fx-layer" ref={fxLayerRef} aria-hidden="true" />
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
            {openGroup
              ? <div key="detail" className="promo-detail-view" ref={detailRef}>{renderDetail(openGroup)}</div>
              : <div key="overview" className="promo-overview-view" ref={overviewRef}>{renderOverview()}</div>}

            {/* แถบพิมพ์ติดล่าง: ในหน้าโปรแสดงตลอด · หน้าการ์ดแสดงเมื่อมีของในตะกร้า (ตะกร้าจำข้ามโปร) */}
            {(isDetail || basket.items > 0) && (
              <PromotionPrintBar summary={basket} message={message} onClear={clearSelection} onPrint={printSelected} />
            )}
          </>
        )}
      </div>

      <div className="promo-tear-stage" ref={infoFxRef} aria-hidden="true" />

      {infoGroup && (
        <PromotionInfoPopup
          group={infoGroup} today={today} fromTear={infoPopup?.fromTear ?? false} onClose={closeInfoPopup}
        />
      )}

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
                {!canPrint(preview) && <li className="is-warn">⚠️ ไม่มีราคาโปรโมชั่น</li>}
              </ul>
            </div>
            <div className="modal-footer">
              {/* แบบที่ 1 "Primary + Ghost" (ผู้ใช้เลือก 2026-12-03): พิมพ์ = ปุ่มหลักน้ำเงิน · ปิด = ขาวขอบฟ้า
                  ไม่ใช้ .btn-premium/.btn-outline อีก — 2 คลาสนั้นใช้ร่วมกับโมดัลอื่นและไม่มีสไตล์ :disabled */}
              <button type="button" className="promo-pv-btn promo-pv-btn--close" onClick={() => setPreview(null)}>ปิด</button>
              <button
                type="button" className="promo-pv-btn promo-pv-btn--print" disabled={!canPrint(preview)}
                title={canPrint(preview) ? undefined : 'ไม่มีราคาโปรโมชั่น พิมพ์ไม่ได้'} onClick={() => printRow(preview)}
              >
                <PrintIcon /><span>พิมพ์ ({cart.qty[promotionKey(preview)] ?? 1} ป้าย)</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
