/**
 * ชิ้นส่วนหน้า Promotion แบบ "แบบที่ 6 · Label Stack" (ผู้ใช้เลือกจาก public/promotion-page-designs.html — 2026-12-02)
 *   ชั้น 1 = การ์ดโปร (พัดป้ายจริง 3 ใบ) → ชั้น 2 = ไทล์ภาพป้ายให้แตะเลือก + จำนวนป้าย + พิมพ์
 *
 * ไฟล์นี้เป็นเพียงส่วนแสดงผล (ไม่มี state ของหน้า ไม่แตะ Supabase) — state/โหลดข้อมูล/พิมพ์อยู่ที่ PromotionPage.tsx
 * ตัวป้ายที่เห็นคือ markup เดียวกับที่พิมพ์ (labelHtmlFor → promotionLabel.ts) จึงไม่มีทางเห็นไม่ตรงกับที่พิมพ์
 */
import { memo, useMemo, type KeyboardEvent, type ReactNode } from 'react';
import { labelHtmlFor } from './promotionPrint';
import {
  LABELS_PER_SHEET, MAX_LABELS_PER_ROW, canPrint, daysLeft, describeDaysLeft, describeFacts, fanSlots, formatPromoRange,
  itemWarnings, promotionKey, wizardName,
  type CartSummary, type PromotionGroup, type PromotionItem,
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
const CheckIcon = () => <Svg><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>;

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
 * การ์ดของโปรที่เป็น "ข้อมูลอย่างเดียว" (isInfoOnly — ตอนนี้ = ชุด 11/1/1 "ลดเฉพาะ x บาทแรก" และ 11/2/1 "ทุกๆ x บาท") — ผู้ใช้สั่ง 2026-12-03:
 * ให้การ์ดยังโชว์เป็นข้อมูล แต่กดเข้าไปพิมพ์ป้ายไม่ได้ · ภาพหัวการ์ดใช้ดีไซน์ "แบบที่ 5 · Ticket Stub & Gift Coupon" (ผู้ใช้เลือก 2026-12-03):
 * คูปองฉีกครึ่งแสดงภาพสินค้าทั่วไป + เงื่อนไขจริงจาก group.condition | ของแถม + ตรา "+ FREE"
 * ⚠️ ห้ามมี role="button" / tabIndex / onClick / onKeyDown / onOpen และห้ามวาดพัดป้าย (labelHtmlFor) ในการ์ดนี้ —
 *    การ์ดต้องกดไม่ได้จริง (ไม่ใช่แค่ดูจาง) และการวาดป้ายจริงจะชวนให้เข้าใจว่าพิมพ์ได้ · มีเทสสัญญาไฟล์ใน promotionPage.test.mjs กันไว้
 */
export function PromotionInfoCard({ group, today, matchCount }: InfoCardProps) {
  const title = groupTitle(group);
  const kind = group.wizardId != null ? wizardName(group.wizardId) : '';
  const remaining = daysLeft(group.endDate, today);
  const left = describeDaysLeft(remaining);
  const soon = remaining !== null && remaining <= 2;

  return (
    <article className="promo-card promo-card--info" data-promo-card={group.id}>
      <div className="promo-card-fan promo-card-fan--info" aria-hidden="true">
        <div className="promo-info-ticket">
          <span className="promo-info-notch promo-info-notch--t" />
          <span className="promo-info-notch promo-info-notch--b" />
          <div className="promo-info-left">
            <div className="promo-info-toprow">
              <InfoProductsArt />
              <div className="promo-info-copy">
                <div className="promo-info-sub">เงื่อนไขรับสิทธิ์</div>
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
          <span className="promo-pill promo-pill--info" title={INFO_ONLY_EXPLAIN}>ตรวจสอบโปรโมชั่นจากไฟล์ประกาศอีกครั้ง</span>
        </div>
      </div>
    </article>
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
              <span>จาก {summary.promotions.toLocaleString()} โปรโมชั่น · ≈ {summary.sheets.toLocaleString()} แผ่น A4 ({LABELS_PER_SHEET} ป้าย/แผ่น)</span>
            </>
          ) : (
            <>
              <b>ยังไม่ได้เลือกรายการ</b>
              <span>แตะที่ภาพป้ายเพื่อเลือก — ตะกร้าจำไว้ข้ามโปรโมชั่น</span>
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
