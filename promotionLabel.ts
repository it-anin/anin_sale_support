/**
 * ป้ายโปรโมชั่น 4.5 × 4 cm — markup + CSS + หน้าพิมพ์ A4 (เพิ่ม 2026-12-01)
 *
 * ไฟล์นี้ต้องไม่ import อะไร: เทสต์โหลดผ่าน esbuild เป็น data: URL
 * ค่าที่รับเข้ามาเป็นข้อความที่จัดรูปแล้ว (ดู promotionRows.ts: formatMoney/formatPromoRange) — ที่นี่มีหน้าที่ประกอบ HTML เท่านั้น
 *
 * 🎨 ดีไซน์ที่ใช้อยู่ = "แบบที่ 4 · ขอบฟันปลา" (ผู้ใช้เลือก 2026-12-02) + แคปซูลคู่ "SALE | เฉพาะสมาชิก" แบบที่ 2 (ผู้ใช้เลือก 2026-12-03)
 *    ครึ่งบนน้ำเงิน ครึ่งล่างส้มขอบฟันปลา — หัวซ้ายเป็นแคปซูลคู่ SALE + เฉพาะสมาชิก (ทุกป้ายโปรโมชั่น) · ราคา/บาร์โค้ดอยู่บนพื้นส้ม · ใช้หมึกมาก (พื้นสีเต็มใบ) ควรพิมพ์ทดลองก่อนพิมพ์จริง
 *    เปลี่ยนแบบในอนาคต: แทนที่ส่วน "ดีไซน์" ท้าย PROMOTION_LABEL_CSS ด้วย CSS ของแบบนั้นจากแกลเลอรีตรง ๆ (ตัด prefix .vN ออก)
 *    และถ้าแบบมีลายตกแต่ง SVG ให้แก้ PROMOTION_LABEL_DECO ด้วย
 *
 * 🚫 ห้ามใส่ @page ใน PROMOTION_LABEL_CSS — ไฟล์นี้ถูก inject เข้าหน้าเว็บหลักด้วย (พรีวิว) และ @page ในเอกสารหลัก
 *    จะไปทับการพิมพ์ของหน้า Price · @page อยู่ใน PROMOTION_PRINT_PAGE_CSS ซึ่งใช้เฉพาะใน popup พิมพ์
 */

export interface PromotionLabelData {
  /** ชื่อสินค้า (บรรทัดเดียว — ตัดที่ 3 บรรทัดด้วย CSS) */
  name: string;
  /** หน่วยขาย ('' = ไม่ทราบ → ไม่แสดง "ต่อ…") */
  unit: string;
  sku: string;
  /** ตัวเลขบาร์โค้ดใต้แท่ง ('' = ไม่มี) */
  barcode: string;
  /** data URL ของรูป CODE128 จาก generateBarcode() ('' = ไม่มีรูป → ไม่วาดบาร์โค้ด) */
  barcodeSrc: string;
  /** ช่วงวันโปรที่จัดรูปแล้ว เช่น "1–15 ธ.ค. 69" */
  period: string;
  /** ราคาปกติที่จัดรูปแล้ว เช่น "15" / "1,290.50" ('' = ไม่ทราบ → ไม่มีราคาขีดฆ่า) */
  oldPrice: string;
  /** ราคาโปร แยกส่วนจำนวนเต็ม/ทศนิยมแล้ว (dec มีจุดนำหน้า เช่น ".50") · null = โปรแบบข้อความ */
  promoPrice: { int: string; dec: string } | null;
  /** ข้อความโปร (ใช้เมื่อ promoPrice = null) */
  promoText: string;
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, ch => ESCAPES[ch]);

/** ขนาดตัวเลขราคาโปรตามจำนวนหลัก — 26/21/17/14pt (เหมือนที่วัดในแกลเลอรี: ราคา 4 หลัก + สตางค์ไม่ล้นป้าย) */
export function priceFontPt(int: string, dec: string): number {
  const digits = int.replace(/,/g, '').length + (int.includes(',') ? 0.4 : 0) + (dec ? 1.3 : 0);
  return digits <= 3.2 ? 26 : digits <= 4.6 ? 21 : digits <= 5.8 ? 17 : 14;
}

/**
 * ขนาดตัวอักษรโปรแบบข้อความตามความยาว — กล่องข้อความกว้าง 2.7 ซม. ที่ 11pt ลงได้ราว 13 ตัวอักษรต่อบรรทัด
 * (≤ 26 ตัว = 2 บรรทัด เท่าตัวอย่าง "ซื้อครบ 500 ลด 50" ที่วัดในแกลเลอรี) · ยาวกว่านั้นลดขนาดลง
 * และ CSS ตัดที่ 3 บรรทัดเป็นด่านสุดท้าย
 */
export function textFontPt(text: string): number {
  const length = [...text].length;
  return length <= 26 ? 11 : length <= 40 ? 9 : length <= 56 ? 7.5 : 6.5;
}

/** สระบน-ล่าง/วรรณยุกต์ไทยที่ไม่กินความกว้างแนวนอน — ไม่นับตอนประมาณความกว้างคำหน่วย */
const THAI_COMBINING_RE = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g;

/**
 * ขนาดตัวอักษรราคาเก่า (.pl-old) และหน่วย (.pl-unit) — ปกติ 13pt (ครึ่งหนึ่งของราคาโปร 26pt)
 * ลดขนาดอัตโนมัติ (11/9.5/8/7/6pt) เฉพาะเมื่อราคาเก่า/หน่วยยาวร่วมกับราคาโปรหลายหลัก/สตางค์หรือข้อความโปร เพื่อไม่ให้ชนกัน
 */
export function leftFontPt(
  oldPrice: string,
  unit: string,
  promoPrice: { int: string; dec: string } | null,
  promoText: string,
): number {
  const oldDigits = oldPrice ? oldPrice.replace(/[,.]/g, '').length : 0;
  const oldPunct = oldPrice ? oldPrice.length - oldDigits : 0;
  const oldUnits = oldPrice ? 0.72 + oldDigits * 0.64 + oldPunct * 0.28 : 0;
  const unitBase = unit ? `ต่อ${unit}`.replace(THAI_COMBINING_RE, '') : '';
  // สระ 'แ' กว้างราว 1.5 เท่าของพยัญชนะปกติ (เช่น "แคปซูล") — บวกเพิ่ม 0.5 หน่วยต่อตัว
  const wideVowels = (unitBase.match(/\u0E41/g) ?? []).length;
  const unitUnits = ([...unitBase].length + wideVowels * 0.5) * 0.58;
  const leftUnits = Math.max(oldUnits, unitUnits);
  if (leftUnits <= 0) return 13;

  let rightPt: number;
  if (promoPrice) {
    const pf = priceFontPt(promoPrice.int, promoPrice.dec);
    const intDigits = promoPrice.int.replace(/,/g, '').length;
    const commas = promoPrice.int.length - intDigits;
    rightPt = pf * (0.42 + intDigits * 0.64 + commas * 0.28 + (promoPrice.dec ? promoPrice.dec.length * 0.30 : 0));
  } else {
    // ข้อความโปรถูกจำกัด max-width: 2.7cm (≈ 76.5pt)
    rightPt = promoText ? 76.5 : 0;
  }
  // พื้นที่ภายใน .pl กว้าง 4.26cm ≈ 120.75pt · เผื่อ gap .1cm + ระยะปลอดภัยรวม 8.5pt
  const maxPt = (120.75 - rightPt - 8.5) / leftUnits;
  for (const step of [13, 11, 9.5, 8, 7] as const) {
    if (maxPt >= step) return step;
  }
  return 6;
}

/** ช่วงวันยาว (> 14 ตัวอักษร เช่น ข้ามเดือน/ข้ามปี) → ตัดขึ้น 2 บรรทัดขนาด 4.6pt เพื่อไม่ให้ล้นขอบขวาเมื่อแคปซูลขยายเป็น 8pt */
export function isLongPeriod(period: string): boolean {
  return [...period].length > 14;
}

function formatPeriodHtml(period: string): { long: boolean; html: string } {
  const text = String(period ?? '');
  if (!isLongPeriod(text)) return { long: false, html: escapeHtml(text) };
  for (const sep of [' – ', ' - ', '–'] as const) {
    const idx = text.indexOf(sep);
    if (idx > 0) {
      const trail = sep === '–' ? '–' : sep.trimEnd();
      return { long: true, html: `${escapeHtml(text.slice(0, idx))}${trail}<br>${escapeHtml(text.slice(idx + sep.length))}` };
    }
  }
  return { long: true, html: escapeHtml(text) };
}

/** รับเฉพาะรูปที่ฝังมาเป็น data URL — กันค่าอื่นหลุดเข้า attribute src */
const isImageDataUrl = (value: string) => /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(value);

/**
 * ลายขอบฟันปลาของแบบที่ 4 — SVG viewBox 170×151 ≈ ป้าย 4.5×4 cm (ยืดตามกล่องด้วย preserveAspectRatio="none")
 * พื้นส้มเริ่มที่ y = 66 ซิกแซกขึ้นไปที่ y = 58 ทุก 8.5 หน่วย (x = 0…170 รวม 21 จุด) แล้วปิดที่มุมล่างขวา/ซ้าย
 * ค่าคงที่ล้วน ๆ (ไม่รับค่าจากข้อมูล) — ชื่อ 3 บรรทัดจบที่ราว 1.47 cm ส่วนยอดฟัน y = 58 อยู่ที่ 1.54 cm จึงไม่ทับ
 */
const SAW_POINTS = (() => {
  const points = ['0,66'];
  for (let x = 0; x <= 170; x += 8.5) points.push(`${x},${(x / 8.5) % 2 ? 58 : 66}`);
  points.push('170,151', '0,151');
  return points.join(' ');
})();
export const PROMOTION_LABEL_DECO = `<svg viewBox="0 0 170 151" preserveAspectRatio="none" aria-hidden="true"><polygon style="fill:var(--or)" points="${SAW_POINTS}"/></svg>`;

/** ป้าย 1 ใบ — โครง DOM เดียวกับแกลเลอรี (ทุกค่าที่มาจากข้อมูลผ่าน escapeHtml) · แสดงแคปซูลคู่ SALE | เฉพาะสมาชิก ทุกป้ายโปรโมชั่น */
export function buildPromotionLabelHtml(d: PromotionLabelData): string {
  const old = d.oldPrice ? `<span class="pl-old"><s>฿${escapeHtml(d.oldPrice)}</s></span>` : '';
  const unit = d.unit ? `<span class="pl-unit">ต่อ${escapeHtml(d.unit)}</span>` : '';
  const leftStyle = old || unit ? ` style="--lf:${leftFontPt(d.oldPrice, d.unit, d.promoPrice, d.promoText)}pt"` : '';
  const promo = d.promoPrice
    ? `<span class="pl-promo" style="--pf:${priceFontPt(d.promoPrice.int, d.promoPrice.dec)}pt"><span class="cur">฿</span><b class="hl">${escapeHtml(d.promoPrice.int)}</b>${d.promoPrice.dec ? `<i class="dec">${escapeHtml(d.promoPrice.dec)}</i>` : ''}</span>`
    : `<span class="pl-promo is-text" style="--pf:${textFontPt(d.promoText)}pt">${escapeHtml(d.promoText)}</span>`;
  const period = formatPeriodHtml(d.period);
  const periodClass = period.long ? 'pl-period is-long' : 'pl-period';
  const bars = d.barcodeSrc && isImageDataUrl(d.barcodeSrc) ? `<img class="bars" src="${escapeHtml(d.barcodeSrc)}" alt="">` : '';
  const caption = [d.sku, d.barcode].filter(Boolean).map(escapeHtml).join(' · ');
  return `<div class="pl"><div class="pl-deco">${PROMOTION_LABEL_DECO}</div>`
    + `<div class="pl-head"><span class="pl-duo"><span class="pl-new"><span>SALE</span></span><span class="pl-mem">เฉพาะสมาชิก</span></span><span class="${periodClass}">${period.html}</span></div>`
    + `<div class="pl-body"><div class="pl-nameRow"><div class="pl-name">${escapeHtml(d.name)}</div></div>`
    + `<div class="pl-prices"><span class="pl-left"${leftStyle}>${old}${unit}</span>${promo}</div></div>`
    + `<div class="pl-foot"><div class="pl-bar">${bars}<span class="num">${caption}</span></div></div></div>`;
}

/**
 * CSS ของตัวป้ายอย่างเดียว (ใช้ทั้งพรีวิวในแอปและหน้าต่างพิมพ์)
 * ตัวเลขทุกตัวเป็นค่าจริงที่ใช้พิมพ์ — วัดในแกลเลอรีแล้ว (ชื่อ 83 ตัว/วันข้ามปี/ราคา 4 หลัก+สตางค์/โปรแบบข้อความ) ไม่ล้นไม่ทับ
 */
export const PROMOTION_LABEL_CSS = `
.pl,.pl *{box-sizing:border-box}
.pl{
  --pad:.12cm;--or:#FF7A00;--or-d:#E85D00;--or-l:#FFE3C7;--nv:#1E3A6E;--nv-d:#0F2547;
  width:4.5cm;height:4cm;position:relative;overflow:hidden;
  display:flex;flex-direction:column;gap:.035cm;padding:var(--pad);
  background:#fff;color:var(--nv-d);
  font-family:'Inter','Sarabun',sans-serif;line-height:normal;letter-spacing:normal;text-align:left;text-transform:none;font-style:normal;
  -webkit-print-color-adjust:exact;print-color-adjust:exact;
  break-inside:avoid;page-break-inside:avoid;
}
.pl-deco{position:absolute;inset:0;z-index:0;pointer-events:none}
.pl-deco>svg{position:absolute;inset:0;width:100%;height:100%;display:block}
.pl>*:not(.pl-deco){position:relative;z-index:1}
.pl-head{display:flex;align-items:center;justify-content:space-between;gap:.04cm;min-height:.46cm}
.pl-new{font-family:'Lilita One','Inter',sans-serif;font-size:9pt;line-height:1;letter-spacing:.3pt;white-space:nowrap;isolation:isolate}
.pl-period{font-size:6pt;font-weight:700;line-height:1.1;text-align:right;white-space:nowrap}
.pl-period.is-long{font-size:4.6pt;line-height:1.05;white-space:normal;min-width:0;overflow-wrap:anywhere}
.pl-body{flex:1;min-height:0;display:flex;flex-direction:column;gap:.035cm}
.pl-nameRow{display:flex;align-items:flex-start;gap:.08cm}
.pl-name{flex:1;min-width:0;font-size:7pt;font-weight:800;line-height:1.15;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.pl-left{display:flex;flex-direction:column;align-items:flex-start;gap:.08cm;min-width:0}
.pl-unit{font-size:var(--lf,13pt);font-weight:800;white-space:nowrap;line-height:1;padding-bottom:.03cm;color:inherit}
.pl-prices{display:flex;align-items:flex-end;justify-content:space-between;gap:.1cm;margin-top:auto}
.pl-old{font-size:var(--lf,13pt);font-weight:700;line-height:1;white-space:nowrap}
.pl-old s{text-decoration-thickness:.085em}
.pl-promo{position:relative;isolation:isolate;display:flex;align-items:flex-start;line-height:1;font-weight:800;white-space:nowrap;font-size:var(--pf,26pt)}
.pl-promo b{font-weight:800}
.pl-promo .cur{font-size:.36em;margin:.2em .06em 0 0}
.pl-promo .dec{font-style:normal;font-size:.46em;margin-top:.1em}
.pl-promo.is-text{font-size:var(--pf,11pt);white-space:normal;line-height:1.05;text-align:right;max-width:2.7cm;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.pl-foot{display:flex;justify-content:center}
/* แผ่นขาวหลังบาร์โค้ด = พื้นที่ว่างสองข้าง (quiet zone) 0.27 cm ≈ 10 โมดูล — ต้องมีเสมอแม้ป้ายพื้นสี ไม่งั้นสแกนไม่ติด */
.pl-bar{background:#fff;padding:.03cm .27cm .035cm;display:flex;flex-direction:column;align-items:center;border-radius:.05cm}
/* รูป CODE128 จาก generateBarcode() (width 3 / height 90) สูง .82cm เหมือนป้ายราคา — ห้ามจำกัดความสูงน้อยกว่านี้
   max-width เผื่อ quiet zone: .pl กว้างใน 4.26cm − .54cm = 3.72cm */
.pl-bar .bars{display:block;height:.82cm;width:auto;max-width:3.7cm;object-fit:contain}
.pl-bar .num{font-size:3.5pt;color:#000;margin-top:.5pt;line-height:1;white-space:nowrap}

/* ───────── ดีไซน์: แบบที่ 4 · ขอบฟันปลา (2026-12-02) + แคปซูลคู่ SALE | เฉพาะสมาชิก แบบที่ 2 (2026-12-03) ───────── */
/* ครึ่งบนน้ำเงิน (พื้นของ .pl) ครึ่งล่างส้มขอบฟันปลา (SVG ใน .pl-deco) — หัวซ้ายเป็นแคปซูลคู่สองสี SALE (ส้ม) + เฉพาะสมาชิก (ครีมขาวตัวกรมท่า) */
.pl{background:var(--nv);color:#fff}
.pl-duo{display:inline-flex;align-items:stretch;border-radius:.07cm;overflow:hidden;border:.28mm solid var(--or);background:#fff6ec;flex-shrink:0}
.pl-new{background:var(--or);color:var(--nv-d);font-size:8pt;padding:.045cm .075cm .03cm;border-radius:0;display:inline-flex;align-items:center;justify-content:center}
.pl-mem{background:#fff6ec;color:var(--nv-d);font-size:8pt;font-weight:800;line-height:1.05;white-space:nowrap;padding:.04cm .065cm .035cm .06cm;display:inline-flex;align-items:center;justify-content:center}
.pl-period{color:var(--or-l);font-size:6pt}
.pl-period.is-long{font-size:4.6pt}
.pl-old,.pl-promo,.pl-unit{color:var(--nv-d)}
/* เส้นนำตัดสีขาวบางด้านในป้าย — ป้ายพื้นเข้ม 30 ใบพิมพ์ชิดกัน (ไม่มีช่องไฟ) รอยต่อจะมองไม่เห็นถ้าไม่มีเส้นนี้
   ใช้ ::after (z-index เหนือลายส้ม) ไม่ใช่ box-shadow ของ .pl เพราะลายส้มจะทับเส้นตรงครึ่งล่าง · ไม่ทำให้ขนาดป้ายเปลี่ยน */
.pl::after{content:"";position:absolute;inset:0;z-index:2;pointer-events:none;box-shadow:inset 0 0 0 .15mm rgba(255,255,255,.75)}
`;

/** เฉพาะหน้าต่างพิมพ์ — A4 แนวนอน margin .5cm เท่าหน้า Price (ป้ายอาจติดบนสติกเกอร์ตัดไว้ล่วงหน้า ห้ามเปลี่ยน margin) */
export const PROMOTION_PRINT_PAGE_CSS = `
@page{size:A4 landscape;margin:.5cm}
/* ต้องรีเซ็ต margin ของ body (ปกติ 8px) — ไม่งั้น 30 ป้ายล้นเป็น 2 หน้า (วัดจริงแล้ว) */
html,body{margin:0;padding:0;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{display:flex;flex-wrap:wrap;align-content:flex-start;gap:0;padding:0}
.sheet>.pl{flex:none}
`;

/** เอกสารเต็มของหน้าต่างพิมพ์ — fontLinks = แท็ก <link> ฟอนต์ที่คัดลอกจากหน้าหลัก (ฟอนต์ของป้ายต้องตรงกับที่เห็นในพรีวิว) */
export function buildPromotionSheetHtml(labelHtml: string[], fontLinks = ''): string {
  return `<!doctype html><html lang="th"><head><meta charset="UTF-8"><title>Promotion Labels</title>${fontLinks}`
    + `<style>${PROMOTION_PRINT_PAGE_CSS}${PROMOTION_LABEL_CSS}</style></head>`
    + `<body><div class="sheet">${labelHtml.join('')}</div></body></html>`;
}
