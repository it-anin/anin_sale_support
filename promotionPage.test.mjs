import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformWithEsbuild } from 'vite';

// เทสสัญญาของไฟล์หน้า Promotion (CSS/TSX) — กันพลาดสามเรื่องที่เคยเป็นความเสี่ยงของหน้านี้:
//   1) CSS ของหน้าหลุดไปกระทบหน้าอื่น (App.css ใช้ร่วมทุกหน้า)  2) @page ในเอกสารหลักไปทับการพิมพ์ของหน้า Price
//   3) ลอก CSS ป้าย (.pl*) มาแก้ซ้ำ จนพรีวิว ≠ ตัวพิมพ์ · และกฎ "ห้ามถาม MSSQL ตามเวลา" ฝั่งเว็บ
const read = name => readFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)), 'utf8');
const css = read('PromotionPage.css');
const pageSource = read('PromotionPage.tsx');
const cardsSource = read('PromotionCards.tsx');
const animSource = read('promotionCardAnim.ts');
const animPath = fileURLToPath(new URL('./promotionCardAnim.ts', import.meta.url));
const animModule = await import(
  `data:text/javascript;base64,${Buffer.from((await transformWithEsbuild(animSource, animPath, { loader: 'ts' })).code).toString('base64')}`,
);

/** ตัวเลือก (selector) ของทุกกฎ รวมกฎที่อยู่ใน @media — ตัดคอมเมนต์ก่อน */
function selectorsOf(source) {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const found = [];
  for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const head = match[1].trim();
    if (head.startsWith('@')) continue; // เช่น @media (...) ที่ตามด้วยกฎซ้อน ถูกจับเฉพาะกฎข้างใน
    found.push(...head.split(',').map(part => part.trim()).filter(Boolean));
  }
  return found;
}

test('PromotionPage.css: ทุกกฎอยู่ใต้ .promo-page (ไม่หลุดไปกระทบหน้าอื่น)', () => {
  const selectors = selectorsOf(css);
  assert.ok(selectors.length > 80, `ต้องอ่านกฎได้ครบ (ได้ ${selectors.length})`);
  const leaked = selectors.filter(selector => !selector.startsWith('.promo-page'));
  assert.deepEqual(leaked, [], `ตัวเลือกที่ไม่ขึ้นต้นด้วย .promo-page: ${leaked.join(' | ')}`);
});

test('PromotionPage.css: ไม่มี @page และไม่แตะ CSS ของป้ายราคา FROZEN (.lbl-* / .label-print / .print-only)', () => {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/@page/.test(code), '@page ในหน้าหลักจะไปทับการพิมพ์ของหน้า Price');
  assert.ok(!/\.lbl-|\.label-print|\.print-only/.test(code));
});

test('PromotionPage.css: ไม่นิยาม .pl* ซ้ำ — ป้ายมาจาก promotionLabel.ts ที่เดียว (ที่นี่แค่ย่อ/ขยายด้วย --k ใน .promo-lbl .pl)', () => {
  const offenders = selectorsOf(css).filter(selector => /\.pl(?![\w-])/.test(selector) && !selector.includes('.promo-lbl'));
  assert.deepEqual(offenders, [], offenders.join(' | '));
  const scale = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/\.promo-page \.promo-lbl \.pl\s*\{([^}]*)\}/);
  assert.ok(scale, 'ต้องมีกฎย่อ/ขยายป้าย .promo-lbl .pl');
  assert.match(scale[1], /transform:\s*scale\(var\(--k/);
  assert.match(scale[1], /transform-origin:\s*0 0/);
});

test('ไฟล์หน้า Promotion ไม่มี timer ถามข้อมูลตามเวลา (กฎ: ห้ามเพิ่มรอบ SELECT ตามเวลาฝั่งเว็บ/Agent)', () => {
  for (const [name, source] of [['PromotionPage.tsx', pageSource], ['PromotionCards.tsx', cardsSource]]) {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!/setInterval|setTimeout/.test(code), `${name} ต้องไม่ตั้ง timer`);
  }
});

test('PromotionCards.tsx เป็นส่วนแสดงผลล้วน: ไม่แตะ Supabase / localStorage / window.open ของหน้า', () => {
  const code = cardsSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(!/from '\.\/supabase'|localStorage|window\.open/.test(code));
});

test('หน้า Promotion: การ์ดและไทล์ใช้ markup ป้ายเดียวกับตัวพิมพ์ (labelHtmlFor) และตัวพิมพ์ยังเป็นหน้าต่างแยก', () => {
  assert.match(cardsSource, /labelHtmlFor\(row, generateBarcode\)/);
  assert.match(pageSource, /printPromotionLabels\(entries, generateBarcode\)/);
  // พรีวิว 🔍 ยังอยู่ (ขยาย ×2 พร้อมคำเตือน) และใช้ markup เดียวกัน
  assert.match(pageSource, /labelHtmlFor\(preview, generateBarcode\)/);
});

test('ไทล์ป้าย: เลือกด้วยคีย์บอร์ดได้ (role=checkbox + aria-checked) · การ์ดโปรเปิดด้วย Enter/Space (role=button)', () => {
  assert.match(cardsSource, /role="checkbox"[\s\S]{0,80}aria-checked=\{selected\}/);
  assert.match(cardsSource, /role="button"[\s\S]{0,40}tabIndex=\{0\}/);
  assert.match(cardsSource, /event\.key === 'Enter' \|\| event\.key === ' '/);
});

test('หน้า Promotion: ไม่มีโน้ต "โปรโมชั่นที่ไม่แสดง" และไม่มีข้อความแนะนำ "แตะที่ภาพป้ายเพื่อเลือก" บนหัวโปร (ผู้ใช้สั่งเอาออก 2026-12-02) · CSS ของสองข้อความนั้นถูกลบด้วย', () => {
  const code = pageSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(code, /ไม่แสดงในหน้านี้|แตะที่ภาพป้ายเพื่อเลือก|promo-note|promo-detail-tip|skippedPromotions/);
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /promo-note|promo-detail-tip/);
});

test('การ์ดโปร: บรรทัดเงื่อนไข (group.condition) อยู่ถัดจากบรรทัดชนิดโปร (ซื้อสินค้า …) และแสดงเมื่อมีข้อความเท่านั้น', () => {
  assert.match(cardsSource, /\{kind && <div className="promo-card-kind">\{kind\}<\/div>\}\s*\{group\.condition && <div className="promo-card-cond">\{group\.condition\}<\/div>\}/);
  assert.match(css, /\.promo-page \.promo-card-cond\s*\{/);
});

// ── การ์ดข้อมูลอย่างเดียว + Popup รายการสินค้าร่วมรายการ (แบบที่ 32 — ผู้ใช้สั่ง 2026-12-03) ──
const stripComments = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

test('การ์ดข้อมูล (PromotionInfoCard): กดเปิด Popup ดูรายการสินค้าได้ (onViewItems) แต่ไม่เข้าหน้าพิมพ์ป้ายและไม่วาดป้ายจริง (labelHtmlFor/LabelThumb)', () => {
  const match = cardsSource.match(/export function PromotionInfoCard[\s\S]*?\n}\n/);
  assert.ok(match, 'ต้องมี PromotionInfoCard');
  const code = stripComments(match[0]);
  assert.match(code, /onViewItems\(group\.id\)/, 'ต้องเรียก onViewItems เพื่อเปิด Popup รายการสินค้า');
  assert.match(code, /role="button"\s+tabIndex=\{0\}/, 'ต้องเปิดด้วยคีย์บอร์ดได้');
  assert.match(code, /activateOnKey/);
  assert.doesNotMatch(code, /onOpen|openPromotion|labelHtmlFor|LabelThumb|<button|<a /);
  assert.match(code, /className="promo-card promo-card--info"/);
  assert.match(code, /data-promo-card=\{group\.id\}/);
  assert.match(code, /ไม่ต้องพิมพ์ป้าย|ไม่พิมพ์ป้าย/, 'ต้องบอกผู้ใช้ว่าไม่มีป้ายให้พิมพ์');
  // tooltip ใช้ร่วมกันทั้งชุด 11/1/1 ("ลดเฉพาะ x บาทแรก") และ 11/2/1 ("ทุกๆ x บาท") — ห้ามเจาะจงแค่ชื่อชุดเดียว
  const explain = cardsSource.match(/export const INFO_ONLY_EXPLAIN = '([^']+)'/);
  assert.ok(explain, 'ต้องมี INFO_ONLY_EXPLAIN');
  assert.doesNotMatch(explain[1], /ทุกๆ x บาท/, 'tooltip ใช้ร่วมกับ 11/1/1 MYBACIN ด้วย ห้ามเจาะจงแค่ "ทุกๆ x บาท"');
  // การ์ดปกติยังเป็นปุ่ม (ไม่ถูกกระทบ)
  assert.match(cardsSource, /className="promo-card" role="button" tabIndex=\{0\}/);
});

test('หน้า Promotion: โปรชุดการ์ดข้อมูลใช้ PromotionInfoCard (ส่ง onViewItems ไม่ส่ง onOpen) · ไม่เข้าหน้าพิมพ์ป้าย (openGroup ตัด infoOnly) · ตัดแถวชุดนี้ออกจากตะกร้าเก่า', () => {
  const code = stripComments(pageSource);
  assert.match(code, /group\.infoOnly \? \(\s*<PromotionInfoCard/);
  const use = code.match(/<PromotionInfoCard[\s\S]*?\/>/);
  assert.ok(use, 'ต้องใช้ PromotionInfoCard');
  assert.match(use[0], /onViewItems=\{openInfoPopup\}/);
  assert.doesNotMatch(use[0], /onOpen|openPromotion|selection|generateBarcode/);
  assert.match(code, /group\.id === openId && !group\.infoOnly/);
  assert.match(code, /group\.id === infoPopup\.id && group\.infoOnly/);
  assert.match(code, /isInRange\(item, today\) && !isInfoOnly\(item\)/);
  assert.match(code, /<PromotionInfoPopup/);
});

test('CSS การ์ดข้อมูลและ Popup: กดได้ (cursor: pointer) · ยกตัวตอนชี้ · :only-child ยังคงแนวตั้ง · มีกฎชั้นฉีกคูปองและ Popup ครบ', () => {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = selector => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = code.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
    assert.ok(match, `ไม่พบกฎ ${selector}`);
    return match[1];
  };
  assert.match(rule('.promo-page .promo-card.promo-card--info'), /cursor:\s*pointer/);
  assert.match(rule('.promo-page .promo-card.promo-card--info:hover'), /transform:\s*translateY\(-4px\)/);
  assert.match(rule('.promo-page .promo-card.promo-card--info:only-child'), /flex-direction:\s*column/);
  assert.match(rule('.promo-page .promo-card-fan--info'), /display:\s*flex/);
  assert.match(rule('.promo-page .promo-info-ticket.is-lifted'), /opacity:\s*0/);
  assert.match(rule('.promo-page .promo-tear-stage'), /position:\s*fixed/);
  assert.match(rule('.promo-page .promo-info-pop'), /max-width:\s*680px/);
  assert.match(rule('.promo-page .promo-info-pop'), /height:\s*86vh\b/);
  assert.match(rule('.promo-page .promo-info-pop'), /height:\s*86dvh\b/);
  assert.match(rule('.promo-page .promo-info-pop-list'), /flex:\s*1\b/);
  assert.match(rule('.promo-page .promo-info-pop-list'), /min-height:\s*0\b/);
});

test('ภาพหัวการ์ดข้อมูล (แบบที่ 5 · Ticket Stub & Gift Coupon): แสดงภาพสินค้าทั่วไป + เงื่อนไขจริง + ตรา "+ FREE" โดยไม่ใช้ dangerouslySetInnerHTML', () => {
  const match = cardsSource.match(/export function PromotionInfoCard[\s\S]*?\n}\n/);
  assert.ok(match, 'ต้องมี PromotionInfoCard');
  const code = stripComments(match[0]);
  assert.match(code, /className="promo-info-ticket"/);
  assert.match(code, /<InfoProductsArt\s*\/>/);
  assert.match(code, /<InfoGiftArt\s*\/>/);
  assert.match(code, /renderInfoCondition\(group\.condition\)/);
  assert.match(code, /className="promo-info-stamp">\+ FREE<\/span>/);
  assert.doesNotMatch(code, /dangerouslySetInnerHTML/);
  assert.match(stripComments(cardsSource), /condition\.trim\(\) \|\| 'โปรโมชั่นของแถม'/);
  assert.match(css, /\.promo-page \.promo-info-ticket\s*\{/);
  assert.match(css, /\.promo-page \.promo-info-stamp\s*\{/);
});

test('Popup สินค้าร่วมรายการ (PromotionInfoPopup · แบบที่ 32): มีบรรทัด "สินค้าที่ร่วมรายการ" ต่อจากชื่อโปร · ไม่มี Badge + FREE · ไม่แสดงราคาสินค้า · ไม่มีปุ่มพิมพ์', () => {
  const match = cardsSource.match(/export function PromotionInfoPopup[\s\S]*?\n}\n/);
  assert.ok(match, 'ต้องมี PromotionInfoPopup');
  const code = stripComments(match[0]);
  assert.match(code, /role="dialog"/);
  assert.match(code, /aria-modal="true"/);
  assert.match(
    code,
    /<h2 className="promo-info-pop-title">\{title\}<\/h2>\s*<div className="promo-info-pop-subtitle">สินค้าที่ร่วมรายการ<\/div>/,
    'ต้องมีบรรทัดใหม่ "สินค้าที่ร่วมรายการ" ต่อจากชื่อโปรทันที',
  );
  // ผู้ใช้สั่งเอา Badge "+ Free" ด้านบนออกกันสับสน และไม่แสดงราคาของสินค้าทั้งตัวเลขและข้อความ
  assert.doesNotMatch(code, /\+\s*FREE|promo-info-stamp|InfoGiftArt/i, 'Popup ต้องไม่มี Badge + FREE หรือภาพกล่องของแถมด้านบน');
  assert.doesNotMatch(code, /row\.price|promo_price|formatMoney|ราคาปกติ|฿/, 'Popup ต้องไม่แสดงราคาสินค้าทั้งตัวเลขและข้อความ');
  assert.doesNotMatch(code, /labelHtmlFor|LabelThumb|printPromotionLabels|พิมพ์ป้าย/, 'Popup ต้องไม่มีปุ่มพิมพ์ป้าย');
  assert.match(code, /matchesQuery\(row, popQuery\)/);
  assert.match(code, /event\.key === 'Escape'/);
});

// ── อนิเมชั่นกดเข้าการ์ดที่พิมพ์ป้ายได้ (แบบที่ 13 — ลอยขึ้นเหนือการ์ด → ซ้อนรวม 1 ป้าย ค้าง 0.1 วิ → พลิก 3 มิติกระจายทีละใบ) ──
test('promotionCardAnim.ts: ไม่มี setInterval/setTimeout และไม่แตะ Supabase/เครือข่าย', () => {
  const code = stripComments(animSource);
  assert.ok(!/setInterval|setTimeout/.test(code), 'อนิเมชั่นใช้ Web Animations API เท่านั้น ห้ามตั้ง timer');
  assert.ok(!/supabase|fetch\(/.test(code), 'โมดูลอนิเมชั่นต้องไม่ยิงคำขอเครือข่าย');
});

test('อนิเมชั่นกดการ์ด (แบบที่ 13) และฉีกคูปอง (แบบที่ 32): จังหวะเวลาถูกต้องและปลอดภัยเมื่อไม่มี window', () => {
  const {
    CARD_OPEN_TIMING, INFO_TEAR_TIMING, staggerDelay, stackPoseForSlot,
    capturePromotionCardOrigin, captureInfoTicketOrigin,
  } = animModule;
  assert.equal(CARD_OPEN_TIMING.holdMs, 100, 'เวลาค้างหลังซ้อนรวมเป็น 1 ป้ายต้องเท่ากับ 0.1 วิ (100ms)');
  assert.equal(CARD_OPEN_TIMING.launchMs, CARD_OPEN_TIMING.stackMs + CARD_OPEN_TIMING.holdMs);
  assert.ok(CARD_OPEN_TIMING.liftMs < CARD_OPEN_TIMING.stackMs && CARD_OPEN_TIMING.stackMs < CARD_OPEN_TIMING.launchMs);

  // จังหวะฉีกคูปองแบบที่ 32: ลอย → ฉีกโค้ง → เปิด Popup ก่อนฉีกจบเล็กน้อย
  assert.ok(INFO_TEAR_TIMING.liftMs > 0);
  assert.ok(INFO_TEAR_TIMING.revealOffsetMs > 0 && INFO_TEAR_TIMING.revealOffsetMs < INFO_TEAR_TIMING.peelMs);
  assert.ok(INFO_TEAR_TIMING.popupEnterMs > 0 && INFO_TEAR_TIMING.popupExitMs > 0);

  // staggerDelay: ใบแรก 0ms · กลุ่มเล็กใช้ baseStep ตรง ๆ · กลุ่มใหญ่คุมไม่เกิน maxStaggerMs
  assert.equal(staggerDelay(0, 6), 0);
  assert.equal(staggerDelay(1, 6), CARD_OPEN_TIMING.tileStaggerMs);
  assert.equal(staggerDelay(11, 12), CARD_OPEN_TIMING.maxStaggerMs);
  assert.equal(staggerDelay(19, 20), CARD_OPEN_TIMING.maxStaggerMs);
  assert.ok(staggerDelay(5, 38) < staggerDelay(6, 38));

  // stackPoseForSlot: ป้ายซ้าย/ขวา (CSS top 34px) ต้องยกขึ้นสูงกว่ากลาง (CSS top 24px) เพื่อให้ซ้อนรวมเป็น 1 ป้ายเดียว
  const left = stackPoseForSlot('left');
  const mid = stackPoseForSlot('mid');
  const right = stackPoseForSlot('right');
  assert.ok(left.yStack < mid.yStack && right.yStack < mid.yStack);
  assert.equal(mid.xLift, 0);

  // สภาพแวดล้อม Node (ไม่มี window/WAAPI): คืน null อย่างปลอดภัยไม่โยน error
  assert.equal(capturePromotionCardOrigin({}, 1), null);
  assert.equal(captureInfoTicketOrigin({}, 1), null);
});

test('PromotionPage.tsx + PromotionCards.tsx: เชื่อมอนิเมชั่นการ์ดพิมพ์ป้าย (แบบที่ 13) และฉีกคูปองการ์ดข้อมูล (แบบที่ 32) แยกกันชัดเจน', () => {
  const pageCode = stripComments(pageSource);
  assert.match(pageCode, /capturePromotionCardOrigin\(containerRef\.current, id\)/);
  assert.match(pageCode, /playPromotionCardOpen\(containerRef\.current, fxLayerRef\.current, detailRef\.current, origin\)/);
  assert.match(pageCode, /captureInfoTicketOrigin\(containerRef\.current, id\)/);
  assert.match(pageCode, /playInfoTicketTear\(infoFxRef\.current, origin/);
  assert.match(pageCode, /className="promo-fx-layer"/);
  assert.match(pageCode, /className="promo-tear-stage"/);
  assert.match(stripComments(animSource), /promo-card--info/);
  assert.match(stripComments(animSource), /prefers-reduced-motion:\s*reduce/);
  assert.match(stripComments(cardsSource), /className="promo-tile-sheen"/);
  assert.match(stripComments(cardsSource), /className="promo-tile-meta"/);
  // กดการ์ดต้องไม่เลื่อนตัด hero-header ออก (เลื่อนกลับ top: 0 เฉพาะเมื่อเลยหัวเนื้อหาไปแล้ว)
  assert.doesNotMatch(pageCode, /window\.scrollTo\(\{\s*top:\s*Math\.max\(0,\s*top\s*-\s*8\)/);
  assert.match(pageCode, /if\s*\(window\.scrollY\s*>\s*containerTop\)\s*\{\s*window\.scrollTo\(\{\s*top:\s*0\s*\}\)/);
});

test('หน้าต่างตัวอย่างป้าย: ปุ่ม ปิด/พิมพ์ ใช้ดีไซน์แบบที่ 1 "Primary + Ghost" และปุ่มพิมพ์มีสไตล์ :disabled', () => {
  const pageCode = stripComments(pageSource);
  // ไม่กลับไปใช้ .btn-premium/.btn-outline (ใช้ร่วมกับโมดัลอื่น และไม่มี :disabled → ปุ่มพิมพ์ตอนไม่มีราคาโปรดูเหมือนกดได้)
  // (ปุ่มค้นหาใช้ .search-btn-premium ซึ่งเป็นคนละคลาส — จึงจับเฉพาะชื่อคลาสเต็ม ไม่ใช่ข้อความที่ลงท้ายเหมือนกัน)
  assert.doesNotMatch(pageCode, /(?<![\w-])btn-(?:premium|outline)(?![\w-])/);
  assert.match(pageCode, /className="promo-pv-btn promo-pv-btn--close"/);
  assert.match(pageCode, /className="promo-pv-btn promo-pv-btn--print" disabled=\{!canPrint\(preview\)\}/);
  assert.match(pageCode, /<PrintIcon \/>/);
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(code, /\.promo-page \.promo-pv-btn--print:disabled\s*\{[^}]*cursor:\s*not-allowed/);
  // hover/active ยกปุ่มเฉพาะตอนกดได้ (ต่างจากของเดิมที่ปุ่มพิมพ์ที่ถูกปิดยังลอยขึ้นตอนชี้)
  assert.match(code, /\.promo-pv-btn--print:hover:not\(:disabled\)/);
  assert.match(code, /\.promo-pv-btn--print:active:not\(:disabled\)/);
});

test('อนิเมชั่นปุ่ม "← กลับ" (แบบที่ 1 · Slide Right & Reveal): จังหวะเวลาถูกต้อง ปลอดภัยเมื่อไม่มี WAAPI และเชื่อมครบในหน้า/CSS', () => {
  const { DETAIL_BACK_TIMING, playDetailBackExit, playOverviewBackEnter } = animModule;
  assert.ok(DETAIL_BACK_TIMING.btnMs > 0);
  assert.ok(DETAIL_BACK_TIMING.exitDelayMs >= 0 && DETAIL_BACK_TIMING.exitMs > 0);
  assert.ok(DETAIL_BACK_TIMING.enterMs > 0 && DETAIL_BACK_TIMING.highlightMs > 0);

  // ไม่มี WAAPI (Node) → เรียก onDone ทันทีและคืนฟังก์ชัน cleanup โดยไม่โยน error
  let doneCount = 0;
  const cancelExit = playDetailBackExit({}, {}, () => { doneCount += 1; });
  assert.equal(doneCount, 1);
  assert.equal(typeof cancelExit, 'function');
  cancelExit();

  const cancelEnter = playOverviewBackEnter({}, {});
  assert.equal(typeof cancelEnter, 'function');
  cancelEnter();

  // สัญญาการเชื่อมใน PromotionPage.tsx และ PromotionPage.css
  const pageCode = stripComments(pageSource);
  assert.match(pageCode, /playDetailBackExit\(detailRef\.current, backRef\.current, finishClose\)/);
  assert.match(pageCode, /playOverviewBackEnter\(overviewRef\.current, cardEl\)/);
  assert.match(pageCode, /className="promo-btn promo-btn--back"/);
  assert.match(pageCode, /key="detail"\s+className="promo-detail-view"/);
  assert.match(pageCode, /key="overview"\s+className="promo-overview-view"/);
  assert.match(css.replace(/\/\*[\s\S]*?\*\//g, ''), /\.promo-page \.promo-btn--back:hover:not\(:disabled\) \.promo-ic/);
});

test('สินค้าแถม (แบบที่ 5 Pill Chips + Copy SKU): การ์ดใช้ชิปคงที่ไม่ซ้อนปุ่ม · การ์ดของแถมที่ไม่มีใน PROFREEITEM แสดง "สินค้าแถมนอกระบบ" · Popup กดชิปคัดลอก SKU ได้โดยไม่ละเมิดข้อห้าม · ค้นหาหน้าหลักเจอของแถมได้โดยไม่กวนรายการร่วมใน Popup', () => {
  const infoCardMatch = cardsSource.match(/export function PromotionInfoCard[\s\S]*?\n}\n/);
  assert.ok(infoCardMatch);
  const infoCardCode = stripComments(infoCardMatch[0]);
  assert.match(infoCardCode, /<FreeCardChips items=\{group\.freeItems\} emptyText="สินค้าแถมนอกระบบ" \/>/);
  assert.doesNotMatch(infoCardCode, /<button|<a /);

  const cardMatch = cardsSource.match(/export function PromotionCard[\s\S]*?\n}\n/);
  assert.ok(cardMatch);
  assert.match(stripComments(cardMatch[0]), /group\.freeItems\.length > 0 && <FreeCardChips items=\{group\.freeItems\} \/>/);

  const freeChipsMatch = cardsSource.match(/function FreeCardChips[\s\S]*?\n}\n/);
  assert.ok(freeChipsMatch);
  const freeChipsCode = stripComments(freeChipsMatch[0]);
  assert.match(freeChipsCode, /<GiftIcon \/>/);
  assert.match(freeChipsCode, /<span>สินค้าแถม<\/span>/);
  assert.match(freeChipsCode, /className="promo-free-chip"/);
  assert.match(freeChipsCode, /className="promo-free-empty">\{emptyText\}/);
  assert.match(freeChipsCode, /formatFreeItemQty\(free\)/);
  assert.doesNotMatch(freeChipsCode, /<button|<a |dangerouslySetInnerHTML/);

  const popMatch = cardsSource.match(/export function PromotionInfoPopup[\s\S]*?\n}\n/);
  assert.ok(popMatch);
  const popCode = stripComments(popMatch[0]);
  assert.match(popCode, /className="promo-free-pop"/);
  assert.match(popCode, /คลิกที่รายการเพื่อคัดลอก SKU/);
  assert.match(popCode, /className="promo-free-empty">สินค้าแถมนอกระบบ<\/span>/);
  assert.match(popCode, /onClick=\{\(\) => copySku\(key, free\.sku!\)\}/);
  assert.match(popCode, /คัดลอก SKU แล้ว ✓/);
  assert.match(popCode, /<span key=\{key\} className="promo-free-pop-chip">/);

  // ค้นหาหน้าแรกด้วย matchesFreeItems แต่ค้นหาใน Popup ยังคงใช้ matchesQuery เพื่อไม่ให้เจอทุกแถวที่ร่วมรายการ
  const pageCode = stripComments(pageSource);
  assert.match(pageCode, /matchedRows\.has\(group\.id\) \|\| matchesFreeItems\(group\.freeItems, query\)/);
  assert.match(pageCode, /matchCount=\{matchedRows \? \(matchedRows\.get\(group\.id\) \?\? null\) : null\}/);

  const cleanCss = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const cls of ['.promo-free-card', '.promo-free-card.promo-free-card--empty', '.promo-free-chip', '.promo-free-empty', '.promo-free-sku', '.promo-free-pop', '.promo-free-pop-chip']) {
    assert.match(cleanCss, new RegExp(`\\.promo-page ${cls.replace(/\./g, '\\.')}\\b`));
  }
});
