import { buildPromotionLabelHtml, buildPromotionSheetHtml, type PromotionLabelData } from './promotionLabel';
import { canPrint, formatMoney, formatPromoRange, promoValue, type PromotionItem } from './promotionRows';

/** แถวโปร → ข้อมูลป้าย (จัดรูปราคา/ช่วงวันที่นี่ที่เดียว — พรีวิวกับตัวพิมพ์ใช้ตัวเดียวกัน จึงไม่มีทางเห็นไม่ตรงกับที่พิมพ์) */
export function labelDataFor(item: PromotionItem, generateBarcode: (barcode: string) => string): PromotionLabelData {
  const promo = promoValue(item);
  const price = promo.kind === 'price' ? formatMoney(promo.price) : null;
  return {
    name: item.item_name ?? '',
    unit: item.unit ?? '',
    sku: item.sku,
    barcode: item.barcode ?? '',
    barcodeSrc: item.barcode ? generateBarcode(item.barcode) : '',
    period: formatPromoRange(item.beg_date, item.end_date),
    oldPrice: item.price != null ? formatMoney(item.price).text : '',
    promoPrice: price ? { int: price.int, dec: price.dec } : null,
    promoText: promo.kind === 'text' ? promo.text : '',
  };
}

export const labelHtmlFor = (item: PromotionItem, generateBarcode: (barcode: string) => string): string =>
  buildPromotionLabelHtml(labelDataFor(item, generateBarcode));

export interface PromotionPrintEntry { item: PromotionItem; qty: number }

export type PromotionPrintResult =
  | { ok: true; labels: number }
  | { ok: false; reason: 'empty' | 'blocked' };

const delay = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms));

/** รอจนสไตล์/ฟอนต์/รูปในหน้าต่างพิมพ์พร้อม (ไม่เกิน 4 วินาที — ออฟไลน์ก็พิมพ์ด้วยฟอนต์สำรองได้ ไม่ค้าง) */
async function waitUntilReady(win: Window): Promise<void> {
  const doc = win.document;
  const loaded = new Promise<void>(resolve => {
    if (doc.readyState === 'complete') resolve();
    else win.addEventListener('load', () => resolve(), { once: true });
  });
  const ready = (async () => {
    await loaded;
    // ฟอนต์เว็บถูกขอเมื่อ layout เจอข้อความที่ใช้ — สั่งโหลดชัด ๆ (พร้อมตัวอย่างข้อความเพื่อให้ได้ subset ไทย/ละตินถูกชุด)
    await Promise.all([
      doc.fonts.load('800 10px Inter', 'Aa0'),
      doc.fonts.load('700 10px Inter', 'Aa0'),
      doc.fonts.load('800 10px Sarabun', 'กขค'),
      doc.fonts.load('400 10px "Lilita One"', 'NEW'),
    ]).catch(() => undefined);
    await doc.fonts.ready;
    await Promise.all(Array.from(doc.images, image => image.decode().catch(() => undefined)));
  })().catch(() => undefined);
  await Promise.race([ready, delay(4000)]);
  await delay(150);
}

/**
 * พิมพ์ป้ายผ่านหน้าต่างแยก (A4 แนวนอน 30 ป้าย/หน้า) — ไม่ใช้ .print-only ของหน้า Price ซึ่งพิมพ์ตะกร้า Price อยู่ทุกหน้า
 *
 * ⚠️ ต้องเรียกจาก event handler ของการคลิกโดยตรง และ window.open ต้องมาก่อน await ใด ๆ — ไม่งั้น popup blocker ของเบราว์เซอร์ปิดกั้น
 *    (ฟังก์ชันนี้สร้าง HTML แบบ sync ทั้งหมด: บาร์โค้ดมาจาก generateBarcode ที่ cache แล้ว ไม่มีการรอก่อนเปิดหน้าต่าง)
 * แถวที่ไม่มีราคา/ข้อความโปร (canPrint = false) ถูกข้าม — ไม่ปล่อยป้ายว่างออกมา
 */
export function printPromotionLabels(
  entries: PromotionPrintEntry[],
  generateBarcode: (barcode: string) => string,
): PromotionPrintResult {
  const labels: string[] = [];
  for (const { item, qty } of entries) {
    if (!canPrint(item)) continue;
    const html = labelHtmlFor(item, generateBarcode);
    for (let i = 0; i < qty; i++) labels.push(html);
  }
  if (labels.length === 0) return { ok: false, reason: 'empty' };

  // ฟอนต์ป้ายต้องตรงกับที่เห็นในพรีวิว — คัดลอก <link> ของ Google Fonts จากหน้าหลักไปใส่ใน popup
  // (ไม่คัดลอก <style>/CSS หลัก: App.css มี @page ของหน้า Price ที่จะไปทับการตั้งค่ากระดาษของหน้าต่างนี้)
  const fontLinks = Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href*="fonts.googleapis.com"]'))
    .map(link => link.outerHTML).join('');
  const win = window.open('', '_blank', 'width=900,height=700,left=-1000,top=-1000');
  if (!win) return { ok: false, reason: 'blocked' };
  win.document.open();
  win.document.write(buildPromotionSheetHtml(labels, fontLinks));
  win.document.close();
  win.focus();
  void waitUntilReady(win).then(() => {
    if (win.closed) return;
    win.print();
    win.close();
  });
  return { ok: true, labels: labels.length };
}
