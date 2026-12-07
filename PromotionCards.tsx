/**
 * ชิ้นส่วนหน้า Promotion แบบ "แบบที่ 6 · Label Stack" (ผู้ใช้เลือกจาก public/promotion-page-designs.html — 2026-12-02)
 *   ชั้น 1 = การ์ดโปร (พัดป้ายจริง 3 ใบ) → ชั้น 2 = ไทล์ภาพป้ายให้แตะเลือก + จำนวนป้าย + พิมพ์
 *
 * ไฟล์นี้เป็นเพียงส่วนแสดงผล (ไม่มี state ของหน้า ไม่แตะ Supabase) — state/โหลดข้อมูล/พิมพ์อยู่ที่ PromotionPage.tsx
 * ตัวป้ายที่เห็นคือ markup เดียวกับที่พิมพ์ (labelHtmlFor → promotionLabel.ts) จึงไม่มีทางเห็นไม่ตรงกับที่พิมพ์
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { SearchIcon } from './SearchIcon';
import { playInfoPopupEnter, playInfoPopupExit } from './promotionCardAnim';
import { labelHtmlFor } from './promotionPrint';
import {
  LABELS_PER_SHEET, MAX_LABELS_PER_ROW, canPrint, daysLeft, describeDaysLeft, describeFacts, fanSlots, formatFreeItemQty,
  formatPromoRange, itemWarnings, matchesQuery, promotionKey, wizardName,
  type CartSummary, type PromotionFreeItem, type PromotionGroup, type PromotionItem,
} from './promotionRows';

/** คำอธิบายเดียวใช้ทั้งปุ่มสลับและป้าย "ซ่อน N" — บอกว่าทำไมแถวพวกนี้จึงมีใน ProMaxx แต่ไม่มีราคาให้พิมพ์ */
export const UNPRICED_EXPLAIN = 'โปรแบบ “ซื้อครบ…” ใน ProMaxx ลิสต์สินค้าที่ “นับตามเงื่อนไข” ทั้งชุด แต่ลดราคาจริงเฉพาะรายการที่มีราคาระดับ 9 — รายการที่ไม่มีราคาโปรพิมพ์ป้ายไม่ได้ จึงซ่อนไว้ก่อน';

type GenerateBarcode = (barcode: string) => string;

// ── ไอคอนเส้น (currentColor) ──
const Svg = ({ children }: { children: ReactNode }) => (
  <svg className="promo-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
export const CalendarIcon = () => <Svg><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></Svg>;
export const ArrowIcon = () => <Svg><path d="M5 12h14M13 6l6 6-6 6" /></Svg>;
export const BackIcon = () => <Svg><path d="M19 12H5M11 6l-6 6 6 6" /></Svg>;
export const PrintIcon = () => <Svg><path d="M7 9V4h10v5" /><rect x="4" y="9" width="16" height="8" rx="2" /><path d="M7 14h10v6H7z" /></Svg>;
const CheckIcon = () => <Svg><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>;
const GiftIcon = () => (
  <Svg>
    <rect x="3" y="8" width="18" height="4" rx="1" />
    <path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
    <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
  </Svg>
);

/** ชิปสินค้าแถมบนการ์ด (static span เท่านั้น — ห้ามใช้ button/a ซ้อนใน article[role="button"]) */
function FreeCardChips({ items, emptyText }: { items: PromotionFreeItem[]; emptyText?: string }) {
  if (items.length === 0 && !emptyText) return null;
  const isEmpty = items.length === 0;
  return (
    <div className={`promo-free-card${isEmpty ? ' promo-free-card--empty' : ''}`}>
      <div className="promo-free-lbl">
        <GiftIcon />
        <span>สินค้าแถม</span>
      </div>
      <div className="promo-free-chips">
        {items.length > 0 ? (
          items.map((free, idx) => {
            const qtyText = formatFreeItemQty(free);
            return (
              <span key={`${free.sku ?? free.name ?? idx}-${free.unit ?? ''}-${idx}`} className="promo-free-chip">
                {free.sku && <span className="promo-free-sku">{free.sku}</span>}
                {free.name ?? free.sku}
                {qtyText && <span className="promo-free-qty"> จำนวน {qtyText}</span>}
              </span>
            );
          })
        ) : (
          <span className="promo-free-empty">{emptyText}</span>
        )}
      </div>
    </div>
  );
}

/** ป้ายจริง 1 ใบ — วาดที่ขนาดจริง (4.5×4 ซม.) แล้วย่อ/ขยายด้วย --k จาก CSS ของบริบทนั้น (พัด/ไทล์) · ทุกค่าใน html ผ่าน escapeHtml แล้ว */
function LabelThumb({ html }: { html: string }) {
  return <div className="promo-lbl" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** กดด้วยคีย์บอร์ดได้เหมือนปุ่ม: Enter / Space */
function activateOnKey(event: KeyboardEvent<HTMLElement>, action: () => void) {
  if (event.target !== event.currentTarget) return; // ปุ่ม/ช่องกรอกข้างในจัดการเอง
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    action();
  }
}

export function groupTitle(group: Pick<PromotionGroup, 'name' | 'code' | 'id'>): string {
  return group.name ?? group.code ?? `โปร ${group.id}`;
}

// ───────────────────────── การ์ดโปร (ชั้น 1) ─────────────────────────

interface CardProps {
  /** แถวที่แสดง (ตามตัวเลือกซ่อน/แสดงรายการไม่มีราคา) — ไม่กรองตามคำค้น */
  group: PromotionGroup;
  today: string;
  /** จำนวนแถวที่ตรงคำค้นของโปรนี้ (null = ไม่ได้ค้นอยู่) */
  matchCount: number | null;
  selection: { items: number; labels: number };
  generateBarcode: GenerateBarcode;
  onOpen: (id: number) => void;
}

export function PromotionCard({ group, today, matchCount, selection, generateBarcode, onOpen }: CardProps) {
  const title = groupTitle(group);
  const kind = group.wizardId != null ? wizardName(group.wizardId) : '';
  const printable = useMemo(() => group.rows.filter(canPrint), [group.rows]);
  // พัดป้าย: ใช้ 3 รายการแรกที่ปริ้นได้ (เรียงตาม SKU เหมือนในไทล์) — สร้าง markup ใหม่เฉพาะตอนแถวของโปรเปลี่ยน
  const sample = useMemo(() => printable.slice(0, 3), [printable]);
  const fan = useMemo(() => sample.map(row => labelHtmlFor(row, generateBarcode)), [sample, generateBarcode]);
  const slots = fanSlots(sample.length);
  const remaining = daysLeft(group.endDate, today);
  const left = describeDaysLeft(remaining);
  const soon = remaining !== null && remaining <= 2;
  const open = () => onOpen(group.id);

  return (
    <article
      className="promo-card" role="button" tabIndex={0} data-promo-card={group.id}
      aria-label={`เปิดรายการโปรโมชั่น ${title}`} onClick={open} onKeyDown={event => activateOnKey(event, open)}
    >
      <div className="promo-card-fan" aria-hidden="true">
        {sample.length === 0
          ? <div className="promo-fan-empty">ยังไม่มีรายการที่พิมพ์ป้ายได้</div>
          : sample.map((row, index) => (
            <div key={promotionKey(row)} className={`promo-fan-l promo-fan-l--${slots[index]}`}><LabelThumb html={fan[index]} /></div>
          ))}
      </div>
      <div className="promo-card-body">
        <div className="promo-card-head">
          <h3 className="promo-card-name">{title}</h3>
          {group.newCount > 0 && <span className="promo-badge-new">NEW {group.newCount}</span>}
        </div>
        {kind && <div className="promo-card-kind">{kind}</div>}
        {group.condition && <div className="promo-card-cond">{group.condition}</div>}
        {group.freeItems.length > 0 && <FreeCardChips items={group.freeItems} />}
        {group.code && group.name && group.code !== group.name && <div className="promo-card-code">{group.code}</div>}
        <div className="promo-card-meta">
          <CalendarIcon />
          <span>{formatPromoRange(group.begDate, group.endDate)}</span>
          {left && <span className={`promo-pill${soon ? ' promo-pill--soon' : ''}`}>{left}</span>}
        </div>
        <div className="promo-card-foot">
          <span className="promo-card-count">
            <b>{(matchCount ?? printable.length).toLocaleString()}</b>{matchCount !== null ? 'ป้ายที่ตรงคำค้น' : 'ป้ายที่พิมพ์ได้'}
          </span>
          {group.hiddenCount > 0 && (
            <span className="promo-pill promo-pill--hide" title={UNPRICED_EXPLAIN}>ซ่อน {group.hiddenCount.toLocaleString()} รายการที่ไม่มีราคา</span>
          )}
          {selection.items > 0 && (
            <span className="promo-pill promo-pill--sel">เลือกแล้ว {selection.items.toLocaleString()} · {selection.labels.toLocaleString()} ป้าย</span>
          )}
          <span className="promo-card-go">พิมพ์ป้ายราคา <ArrowIcon /></span>
        </div>
      </div>
    </article>
  );
}

// ───────────────────────── การ์ดข้อมูลอย่างเดียว (ชั้น 1) ─────────────────────────

/** คำอธิบายบนป้าย "ข้อมูลเท่านั้น" — บอกว่าทำไมกดเข้าไปพิมพ์ป้ายไม่ได้ */
export const INFO_ONLY_EXPLAIN = 'โปรครบมูลค่ากลุ่มนี้ปกติเป็นโปรซื้อครบเงื่อนไข/แถม ไม่ใช่ป้ายราคาลดต่อชิ้น — แสดงเป็นข้อมูลให้ดูเท่านั้น ไม่มีป้ายให้พิมพ์';

interface InfoCardProps {
  /** กลุ่มที่ group.infoOnly เป็นจริง (isInfoOnly ทุกแถว) */
  group: PromotionGroup;
  today: string;
  /** จำนวนแถวที่ตรงคำค้นของโปรนี้ (null = ไม่ได้ค้นอยู่) */
  matchCount: number | null;
  /** กดที่การ์ดเพื่อฉีกคูปอง (แบบที่ 32) แล้วเปิด Popup ดูรายการสินค้าที่ร่วมรายการ (ไม่เข้าหน้าพิมพ์ป้าย) */
  onViewItems: (id: number) => void;
}

/** ภาพสินค้าทั่วไปในร้านยา (กล่องอาหารเสริม + ขวดวิตามิน) สำหรับการ์ดข้อมูลโปรโมชั่นแบบที่ 5 */
function InfoProductsArt() {
  return (
    <svg className="promo-info-art-prod" viewBox="0 0 104 82" fill="none" aria-hidden="true">
      <ellipse cx="52" cy="76" rx="40" ry="4.5" fill="#1e3a6e" fillOpacity="0.12" />
      <g transform="translate(6,16)">
        <rect x="0" y="4" width="42" height="54" rx="5" fill="#ffffff" stroke="#2d6cad" strokeWidth="2" />
        <rect x="0" y="4" width="42" height="11" rx="4" fill="#4891db" />
        <rect x="7" y="22" width="28" height="16" rx="3" fill="#eaf3fc" />
        <path d="M21 26v8M17 30h8" stroke="#2d6cad" strokeWidth="2.2" strokeLinecap="round" />
        <rect x="9" y="44" width="24" height="3" rx="1.5" fill="#b8d3ee" />
      </g>
      <g transform="translate(46,4)">
        <rect x="12" y="0" width="24" height="10" rx="3" fill="#1e3a6e" />
        <rect x="14" y="10" width="20" height="5" fill="#2d6cad" />
        <path d="M7 20c0-3.5 3-5.5 7-5.5h20c4 0 7 2 7 5.5v44c0 4.5-3.5 7-7.5 7h-19c-4 0-7.5-2.5-7.5-7V20z" fill="#3a84cf" stroke="#1e3a6e" strokeWidth="2" />
        <rect x="9" y="28" width="30" height="30" rx="3" fill="#fff" />
        <rect x="9" y="28" width="30" height="8" fill="#ff7a00" />
        <rect x="14" y="42" width="20" height="3.2" rx="1.6" fill="#4891db" />
        <rect x="17" y="49" width="14" height="2.6" rx="1.3" fill="#b8d3ee" />
      </g>
    </svg>
  );
}

/** ภาพกล่องของแถมผูกริบบิ้น สำหรับการ์ดข้อมูลโปรโมชั่นแบบที่ 5 */
function InfoGiftArt() {
  return (
    <svg className="promo-info-art-gift" viewBox="0 0 92 92" fill="none" aria-hidden="true">
      <ellipse cx="46" cy="84" rx="30" ry="5" fill="#e85d00" fillOpacity="0.18" />
      <path d="M14 18l2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5z" fill="#ff9c3a" />
      <path d="M79 25l1.5 3.5 3.5 1.5-3.5 1.5L79 35l-1.5-3.5L74 30l3.5-1.5L79 25z" fill="#4891db" />
      <path d="M46 28c-9-11-22-9-20 0 1.5 6 12 6 20 0z" fill="#ff9c3a" stroke="#c94900" strokeWidth="2" strokeLinejoin="round" />
      <path d="M46 28c9-11 22-9 20 0-1.5 6-12 6-20 0z" fill="#ff7a00" stroke="#c94900" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="46" cy="28" r="5" fill="#ffe3c7" stroke="#c94900" strokeWidth="2" />
      <rect x="16" y="39" width="60" height="42" rx="6" fill="#fff7ee" stroke="#e85d00" strokeWidth="2.2" />
      <rect x="12" y="29" width="68" height="14" rx="4.5" fill="#ff7a00" stroke="#c94900" strokeWidth="2.2" />
      <rect x="40" y="29" width="12" height="52" fill="#1e3a6e" />
      <rect x="40" y="29" width="12" height="14" fill="#2d6cad" />
      <path d="M21 48v24" stroke="#ffd2a6" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** เน้นเฉพาะตัวเลขในข้อความเงื่อนไขจริง (เช่น 490 / 65 / 1,490) โดยไม่เปลี่ยนข้อความจริง · ไม่มีเงื่อนไข = "โปรโมชั่นของแถม" */
function renderInfoCondition(condition: string): ReactNode {
  const text = condition.trim() || 'โปรโมชั่นของแถม';
  return text.split(/(\d[\d,]*(?:\.\d+)?)/g).map((part, index) => (
    index % 2 === 1 ? <span key={index} className="promo-info-num">{part}</span> : part
  ));
}

/**
 * การ์ดของโปรที่เป็น "ข้อมูลอย่างเดียว" (isInfoOnly — ตอนนี้ = ชุด 11/1/1 "ลดเฉพาะ x บาทแรก" และ 11/2/1 "ทุกๆ x บาท"):
 * ไม่พิมพ์ป้ายและไม่เข้าหน้าเลือกป้าย (ไม่มี onOpen / labelHtmlFor / LabelThumb) แต่ผู้ใช้สั่ง (2026-12-03) ให้กดเพื่อฉีกคูปอง (แบบที่ 32)
 * แล้วเปิด Popup ดูรายการสินค้าร่วมรายการได้ · ภาพหัวการ์ดใช้ "แบบที่ 5 · Ticket Stub & Gift Coupon"
 */
export function PromotionInfoCard({ group, today, matchCount, onViewItems }: InfoCardProps) {
  const title = groupTitle(group);
  const kind = group.wizardId != null ? wizardName(group.wizardId) : '';
  const remaining = daysLeft(group.endDate, today);
  const left = describeDaysLeft(remaining);
  const soon = remaining !== null && remaining <= 2;
  const view = () => onViewItems(group.id);

  return (
    <article
      className="promo-card promo-card--info" role="button" tabIndex={0} data-promo-card={group.id}
      aria-label={`ดูรายการสินค้าที่ร่วมรายการ ${title}`} onClick={view} onKeyDown={event => activateOnKey(event, view)}
    >
      <div className="promo-card-fan promo-card-fan--info" aria-hidden="true">
        <div className="promo-info-ticket">
          <span className="promo-info-notch promo-info-notch--t" />
          <span className="promo-info-notch promo-info-notch--b" />
          <div className="promo-info-left">
            <div className="promo-info-toprow">
              <InfoProductsArt />
              <div className="promo-info-copy">
                <div className="promo-info-sub">เงื่อนไขโปรโมชั่น</div>
                <div className="promo-info-cond">{renderInfoCondition(group.condition)}</div>
              </div>
            </div>
            <div className="promo-info-sub">โปรของแถมประจำช่วง ไม่ต้องพิมพ์ป้ายราคา</div>
          </div>
          <div className="promo-info-right">
            <InfoGiftArt />
            <span className="promo-info-stamp">+ FREE</span>
            <span className="promo-info-giftcap">รับของแถม</span>
          </div>
        </div>
      </div>
      <div className="promo-card-body">
        <div className="promo-card-head">
          <h3 className="promo-card-name">{title}</h3>
        </div>
        {kind && <div className="promo-card-kind">{kind}</div>}
        {group.condition && <div className="promo-card-cond">{group.condition}</div>}
        <FreeCardChips items={group.freeItems} emptyText="สินค้าแถมนอกระบบ" />
        {group.code && group.name && group.code !== group.name && <div className="promo-card-code">{group.code}</div>}
        <div className="promo-card-meta">
          <CalendarIcon />
          <span>{formatPromoRange(group.begDate, group.endDate)}</span>
          {left && <span className={`promo-pill${soon ? ' promo-pill--soon' : ''}`}>{left}</span>}
        </div>
        <div className="promo-card-foot">
          <span className="promo-card-count">
            <b>{(matchCount ?? group.rows.length).toLocaleString()}</b>{matchCount !== null ? 'สินค้าที่ตรงคำค้น' : 'สินค้าร่วมรายการ'}
          </span>
          <span className="promo-card-view">ดูรายการสินค้า <ArrowIcon /></span>
          <span className="promo-pill promo-pill--info" title={INFO_ONLY_EXPLAIN}>ตรวจสอบโปรโมชั่นจากไฟล์ประกาศอีกครั้ง</span>
        </div>
      </div>
    </article>
  );
}

// ───────────────────────── Popup รายการสินค้าร่วมรายการ (แบบที่ 32) ─────────────────────────

interface InfoPopupProps {
  group: PromotionGroup;
  today: string;
  /** เปิดต่อจากอนิเมชั่นฉีกคูปองหรือไม่ (true = พื้นหลังมืดรออยู่แล้ว ไม่ต้องเฟดซ้ำ) */
  fromTear: boolean;
  onClose: () => void;
}

/**
 * Popup แสดงรายการสินค้าที่ร่วมรายการของการ์ดข้อมูล (ผู้ใช้เลือกแบบที่ 32 · 2026-12-03):
 *   • หัวลายจุดสีฟ้าพร้อมภาพสินค้า · ชื่อโปร · บรรทัดใหม่ "สินค้าที่ร่วมรายการ" · เงื่อนไขและช่วงวัน
 *   • ไม่แสดง Badge "+ FREE" ด้านบนเพื่อกันสับสน · ไม่แสดงราคาสินค้า (ทั้งตัวเลขและข้อความ) · ไม่มีปุ่มพิมพ์ป้าย
 *   • ค้นหาในรายการได้ด้วย matchesQuery และคลิกแถวเพื่อคัดลอก SKU ได้ทันที
 */
export function PromotionInfoPopup({ group, today, fromTear, onClose }: InfoPopupProps) {
  const [popQuery, setPopQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const closingRef = useRef(false);
  const backdropDownRef = useRef(false);
  const exitCancelRef = useRef<(() => void) | null>(null);

  const title = groupTitle(group);
  const remaining = daysLeft(group.endDate, today);
  const left = describeDaysLeft(remaining);
  const soon = remaining !== null && remaining <= 2;

  const filtered = useMemo(
    () => (popQuery.trim() ? group.rows.filter(row => matchesQuery(row, popQuery)) : group.rows),
    [group.rows, popQuery],
  );

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (overlayRef.current && boxRef.current) {
      exitCancelRef.current = playInfoPopupExit(overlayRef.current, boxRef.current, onClose);
    } else {
      onClose();
    }
  }, [onClose]);

  useLayoutEffect(() => {
    closeBtnRef.current?.focus({ preventScroll: true });
    if (!overlayRef.current || !boxRef.current) return;
    const cancelEnter = playInfoPopupEnter(overlayRef.current, boxRef.current, fromTear);
    return () => {
      cancelEnter();
      exitCancelRef.current?.();
    };
  }, [fromTear]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [requestClose]);

  const copySku = (key: string, sku: string) => {
    setCopiedKey(key);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(sku).catch(() => {});
    }
  };

  return (
    <div
      ref={overlayRef}
      className="promo-info-pop-ov"
      role="dialog"
      aria-modal="true"
      aria-label={`สินค้าที่ร่วมรายการ ${title}`}
      onMouseDown={event => { backdropDownRef.current = event.target === event.currentTarget; }}
      onClick={event => {
        if (backdropDownRef.current && event.target === event.currentTarget) requestClose();
        backdropDownRef.current = false;
      }}
    >
      <div ref={boxRef} className="promo-info-pop">
        <div className="promo-info-pop-head">
          <div className="promo-info-pop-head-l">
            <InfoProductsArt />
            <div className="promo-info-pop-head-text">
              <h2 className="promo-info-pop-title">{title}</h2>
              <div className="promo-info-pop-subtitle">สินค้าที่ร่วมรายการ</div>
              <div className="promo-info-pop-meta">
                {group.condition && <span className="promo-info-pop-cond">{group.condition}</span>}
                <span className="promo-info-pop-range"><CalendarIcon /> {formatPromoRange(group.begDate, group.endDate)}</span>
                {left && <span className={`promo-pill${soon ? ' promo-pill--soon' : ''}`}>{left}</span>}
              </div>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="promo-info-pop-close"
            onClick={requestClose}
            aria-label="ปิด"
          >
            ✕
          </button>
        </div>

        <div className="promo-free-pop">
          <div className="promo-free-pop-lbl">
            <GiftIcon />
            <span>สินค้าแถม</span>
            {group.freeItems.some(free => free.sku) && (
              <span className="promo-free-pop-hint">คลิกที่รายการเพื่อคัดลอก SKU</span>
            )}
          </div>
          <div className="promo-free-pop-chips">
            {group.freeItems.length > 0 ? (
              group.freeItems.map((free, idx) => {
                const key = `free:${free.sku ?? free.name ?? idx}:${free.unit ?? ''}:${idx}`;
                const copied = copiedKey === key;
                const qtyText = formatFreeItemQty(free);
                const chipContent = (
                  <>
                    {free.sku && <span className="promo-free-sku">{free.sku}</span>}
                    <span>{free.name ?? free.sku}</span>
                    {qtyText && <span className="promo-free-qty"> · {qtyText}</span>}
                    {copied && <span className="promo-info-pop-copied promo-free-copied">คัดลอก SKU แล้ว ✓</span>}
                  </>
                );
                return free.sku ? (
                  <button
                    key={key}
                    type="button"
                    className={`promo-free-pop-chip is-clickable${copied ? ' is-copied' : ''}`}
                    onClick={() => copySku(key, free.sku!)}
                    title={`คลิกเพื่อคัดลอก SKU ${free.sku}`}
                  >
                    {chipContent}
                  </button>
                ) : (
                  <span key={key} className="promo-free-pop-chip">
                    {chipContent}
                  </span>
                );
              })
            ) : (
              <span className="promo-free-empty">สินค้าแถมนอกระบบ</span>
            )}
          </div>
        </div>

        <div className="promo-info-pop-bar">
          <div className="promo-info-pop-search">
            <span className="promo-info-pop-search-ic" aria-hidden="true"><SearchIcon /></span>
            <input
              type="search"
              className="promo-info-pop-input"
              placeholder="ค้นหาชื่อสินค้า, SKU หรือบาร์โค้ด..."
              value={popQuery}
              onChange={event => setPopQuery(event.target.value)}
              aria-label="ค้นหาสินค้าที่ร่วมรายการ"
            />
          </div>
          <span className="promo-info-pop-count">
            {filtered.length === group.rows.length
              ? `${filtered.length.toLocaleString()} รายการ`
              : `${filtered.length.toLocaleString()} / ${group.rows.length.toLocaleString()} รายการ`}
          </span>
        </div>

        <div className="promo-info-pop-list">
          {filtered.length === 0 ? (
            <div className="promo-info-pop-empty">ไม่พบสินค้าที่ตรงกับคำค้น</div>
          ) : (
            filtered.map((row, index) => {
              const key = promotionKey(row);
              const copied = copiedKey === key;
              return (
                <button
                  key={key}
                  type="button"
                  className={`promo-info-pop-row${copied ? ' is-copied' : ''}`}
                  onClick={() => copySku(key, row.sku)}
                  title="คลิกเพื่อคัดลอก SKU"
                >
                  <span className="promo-info-pop-idx">{index + 1}</span>
                  <span className="promo-info-pop-main">
                    <span className="promo-info-pop-name">{row.item_name ?? row.sku}</span>
                    <span className="promo-info-pop-sub">
                      <span className="promo-info-pop-sku">{row.sku}</span>
                      {row.unit && <span className="promo-info-pop-unit">{row.unit}</span>}
                      {row.barcode && <span className="promo-info-pop-bc">{row.barcode}</span>}
                    </span>
                  </span>
                  {copied && <span className="promo-info-pop-copied">คัดลอก SKU แล้ว ✓</span>}
                </button>
              );
            })
          )}
        </div>

        <div className="promo-info-pop-foot">
          <span>ตรวจสอบโปรโมชั่นจากไฟล์ประกาศอีกครั้ง ► SKU ที่ไม่ได้อยู่ในรายการไม่เข้าร่วมโปรโมชั่น</span>
          <button type="button" className="promo-btn promo-btn--primary" onClick={requestClose}>ปิด</button>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── ไทล์ภาพป้าย (ชั้น 2) ─────────────────────────

interface TileProps {
  row: PromotionItem;
  selected: boolean;
  qty: number;
  /** ใหม่ตั้งแต่ครั้งที่กดรับทราบล่าสุด (เฉพาะแถวที่ปริ้นได้) */
  isNew: boolean;
  generateBarcode: GenerateBarcode;
  onToggle: (key: string) => void;
  onQty: (key: string, value: unknown) => void;
  onPreview: (row: PromotionItem) => void;
  onPrint: (row: PromotionItem) => void;
}

/** memo: ติ๊ก/เปลี่ยนจำนวนป้ายของไทล์เดียว ไม่ต้องวาดไทล์อื่นใหม่ทั้งหน้า (โปรหนึ่งมีได้หลายสิบรายการ) — handler ที่ส่งมาต้องคงที่ */
export const PromotionTile = memo(function PromotionTile({ row, selected, qty, isNew, generateBarcode, onToggle, onQty, onPreview, onPrint }: TileProps) {
  const key = promotionKey(row);
  const printable = canPrint(row);
  const html = useMemo(() => (printable ? labelHtmlFor(row, generateBarcode) : ''), [row, printable, generateBarcode]);
  const warnings = itemWarnings(row);
  const warn = warnings.filter(w => w.level === 'warn');
  const name = row.item_name ?? row.sku;

  return (
    <div className={`promo-tile${selected ? ' promo-tile--sel' : ''}${printable ? '' : ' promo-tile--off'}`}>
      {printable ? (
        <div
          className="promo-tile-pick" role="checkbox" aria-checked={selected} tabIndex={0} aria-label={`เลือกป้าย ${name}`}
          onClick={() => onToggle(key)} onKeyDown={event => activateOnKey(event, () => onToggle(key))}
        >
          <LabelThumb html={html} />
          <span className="promo-tile-sheen" aria-hidden="true" />
          <span className="promo-tile-check" aria-hidden="true"><CheckIcon /></span>
        </div>
      ) : (
        <div className="promo-tile-ph" title={describeFacts(row) || 'ไม่มีราคาระดับ 9 ของสินค้า/หน่วยนี้ใน ProMaxx'}>
          ยังไม่มีราคาโปร<br />พิมพ์ป้ายไม่ได้
        </div>
      )}
      <div className="promo-tile-meta">
        <div className="promo-tile-name" title={row.item_name ?? undefined}>{row.item_name}</div>
        <div className="promo-tile-sub">
          <span className="promo-tile-sku">{row.sku}</span>
          {row.unit && <span className="promo-unit">{row.unit}</span>}
          {isNew && <span className="promo-badge-new">NEW</span>}
          {warnings.length > 0 && (
            <span className={`promo-warn${warn.length === 0 ? ' promo-warn--info' : ''}`} title={warnings.map(w => w.text).join('\n')}>
              {warn.length > 0 ? '⚠️' : 'ℹ️'} {warnings.length}
            </span>
          )}
        </div>
        {printable && (
          <div className="promo-tile-act">
            <span className="promo-qty">
              <button type="button" aria-label="ลดจำนวนป้าย" onClick={() => onQty(key, qty - 1)} disabled={qty <= 1}>−</button>
              <input
                type="number" min={1} max={MAX_LABELS_PER_ROW} value={qty}
                onChange={event => onQty(key, event.target.value)}
                aria-label={`จำนวนป้ายของ ${row.sku}`}
              />
              <button type="button" aria-label="เพิ่มจำนวนป้าย" onClick={() => onQty(key, qty + 1)} disabled={qty >= MAX_LABELS_PER_ROW}>+</button>
            </span>
            <button type="button" className="promo-icon-btn" title="ดูตัวอย่างป้ายขยาย" aria-label={`ดูตัวอย่างป้าย ${row.sku}`} onClick={() => onPreview(row)}>🔍</button>
            <button
              type="button" className="promo-icon-btn promo-icon-btn--print" title={`พิมพ์ป้าย ${qty} ใบ`}
              aria-label={`พิมพ์ป้าย ${row.sku}`} onClick={() => onPrint(row)}
            >🖨️</button>
          </div>
        )}
      </div>
    </div>
  );
});

// ───────────────────────── แถบพิมพ์ติดล่าง (ตะกร้าจำข้ามโปร) ─────────────────────────

interface PrintBarProps {
  summary: CartSummary;
  /** ข้อความผิดพลาดจากการพิมพ์ (popup ถูกบล็อก/ไม่มีรายการที่พิมพ์ได้) — แสดงในแถบเพื่อให้เห็นแม้เลื่อนหน้าอยู่ */
  message: string;
  onClear: () => void;
  onPrint: () => void;
}

export function PromotionPrintBar({ summary, message, onClear, onPrint }: PrintBarProps) {
  const has = summary.labels > 0;
  return (
    <div className={`promo-printbar${has ? '' : ' is-empty'}`}>
      {message && <div className="promo-printbar-msg" role="alert">{message}</div>}
      <div className="promo-printbar-row">
        <div className="promo-printbar-text">
          {has ? (
            <>
              <b>เลือกแล้ว {summary.items.toLocaleString()} รายการ · {summary.labels.toLocaleString()} ป้าย</b>
              <span>จาก {summary.promotions.toLocaleString()} โปรโมชั่น · ≈ {summary.sheets.toLocaleString()} แผ่น A4 (ปริ้นได้ {LABELS_PER_SHEET} ป้าย/แผ่น)</span>
            </>
          ) : (
            <>
              <b>ยังไม่ได้เลือกรายการ</b>
              <span>เลือกป้ายราคา — </span>
            </>
          )}
        </div>
        <div className="promo-printbar-actions">
          <button type="button" className="promo-btn" onClick={onClear} disabled={!has}>ล้างที่เลือก</button>
          <button type="button" className="promo-btn promo-btn--print" onClick={onPrint} disabled={!has}>
            🖨️ พิมพ์ที่เลือก ({summary.labels.toLocaleString()} ป้าย)
          </button>
        </div>
      </div>
    </div>
  );
}
