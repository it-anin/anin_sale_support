import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformWithEsbuild } from 'vite';

const tsPath = fileURLToPath(new URL('./promotionLabel.ts', import.meta.url));
const { code } = await transformWithEsbuild(readFileSync(tsPath, 'utf8'), tsPath, { loader: 'ts' });
const {
  buildPromotionLabelHtml, buildPromotionSheetHtml, escapeHtml, priceFontPt, textFontPt,
  leftFontPt, isLongPeriod, PROMOTION_LABEL_CSS, PROMOTION_PRINT_PAGE_CSS, PROMOTION_LABEL_DECO,
} = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const label = (extra = {}) => ({
  name: 'Antacil 1x10 (แผง)', unit: 'แผง', sku: '100098', barcode: '8851234567890', barcodeSrc: PNG,
  period: '1–15 ธ.ค. 69', oldPrice: '15', promoPrice: { int: '12', dec: '' }, promoText: '', ...extra,
});

test('ป้ายราคาโปร: มีแคปซูลคู่ SALE | เฉพาะสมาชิก · ช่วงวัน · ราคาปกติขีดฆ่า · ราคาโปร · หน่วย · รูปบาร์โค้ด · SKU+เลขบาร์โค้ด', () => {
  const html = buildPromotionLabelHtml(label());
  assert.ok(html.includes('<span class="pl-duo"><span class="pl-new"><span>SALE</span></span><span class="pl-mem">เฉพาะสมาชิก</span></span>'), 'ทุกป้ายต้องมีแคปซูลคู่ SALE | เฉพาะสมาชิก');
  assert.ok(html.includes('<span class="pl-period">1–15 ธ.ค. 69</span>'));
  assert.ok(html.includes('<span class="pl-left" style="--lf:13pt">'));
  assert.ok(html.includes('<s>฿15</s>'));
  assert.ok(html.includes('<b class="hl">12</b>'));
  assert.ok(html.includes('ต่อแผง'));
  assert.ok(html.includes('<img class="bars" src="data:image/png;base64,'));
  assert.ok(html.includes('100098 · 8851234567890'));
  assert.ok(!html.includes('class="dec"'), 'ราคาเต็มบาทไม่มีทศนิยม');
  assert.ok(html.includes('style="--pf:26pt"'));
});

test('ราคามีสตางค์: แสดงทศนิยมเล็ก และลดขนาดตัวเลขตามจำนวนหลัก', () => {
  const html = buildPromotionLabelHtml(label({ promoPrice: { int: '1,099', dec: '.75' }, oldPrice: '1,290.50' }));
  assert.ok(html.includes('<b class="hl">1,099</b><i class="dec">.75</i>'));
  assert.ok(html.includes('<s>฿1,290.50</s>'));
  assert.ok(html.includes('style="--pf:17pt"'));
});

test('priceFontPt: 26/21/17/14pt ตามจำนวนหลัก (ตรงกับที่วัดในแกลเลอรี) — เครื่องหมายจุลภาคนับ 0.4 หลัก ทศนิยมนับ 1.3 หลัก', () => {
  assert.equal(priceFontPt('12', ''), 26);
  assert.equal(priceFontPt('999', ''), 26);
  assert.equal(priceFontPt('49', '.50'), 21, '2 + 1.3 = 3.3 หลัก');
  assert.equal(priceFontPt('4,290', ''), 21, '4 + 0.4 = 4.4 หลัก');
  assert.equal(priceFontPt('1,099', '.75'), 17, '4 + 0.4 + 1.3 = 5.7 หลัก — ราคา 4 หลักมีสตางค์ที่ผ่านการวัดในแกลเลอรี');
  assert.equal(priceFontPt('12,345', ''), 17);
  assert.equal(priceFontPt('12,345', '.50'), 14);
  assert.equal(priceFontPt('123,456', ''), 14);
});

test('leftFontPt: ปกติ 13pt (ราคาเก่า + หน่วย) และลดขนาดอัตโนมัติเมื่อหน่วย/ราคายาวเพื่อไม่ให้ชนราคาโปร', () => {
  assert.equal(leftFontPt('131', 'ขวด', { int: '105', dec: '' }, ''), 13);
  assert.equal(leftFontPt('144', 'ขวด', { int: '110', dec: '.53' }, ''), 13);
  assert.equal(leftFontPt('573', 'ขวด', { int: '550', dec: '' }, ''), 13);
  assert.equal(leftFontPt('888', 'แคปซูล', { int: '888', dec: '' }, ''), 11, 'สระ แ กว้างพิเศษ — ลดเป็น 11pt ไม่เบียด ฿888');
  assert.equal(leftFontPt('516', 'กระปุก', { int: '478', dec: '.95' }, ''), 9.5);
  assert.equal(leftFontPt('1,290.50', 'กระป๋อง', { int: '1,099', dec: '.75' }, ''), 8);
  assert.equal(leftFontPt('15', 'แผง', null, 'ซื้อครบ 500 ลด 50'), 11);
  assert.equal(leftFontPt('', '', { int: '105', dec: '' }, ''), 13);
  assert.ok(leftFontPt('999,999.99', 'กล่องขนาดพิเศษมาก', { int: '1,099', dec: '.75' }, '') >= 6);
});

test('ช่วงวันโปร: ช่วงวันในเดือนเดียวกันใช้ 6pt บรรทัดเดียว · ช่วงวันข้ามเดือน/ข้ามปี (> 14 ตัวอักษร) ใช้ .is-long ตัดขึ้น 2 บรรทัดไม่ล้นขอบขวา', () => {
  assert.equal(isLongPeriod('1–31 ธ.ค. 69'), false);
  assert.equal(isLongPeriod('28–30 เม.ย. 69'), false);
  assert.equal(isLongPeriod('20 พ.ย. – 15 ธ.ค. 69'), true);
  assert.equal(isLongPeriod('25 ธ.ค. 69 – 15 ม.ค. 70'), true);
  const sameMonth = buildPromotionLabelHtml(label({ period: '1–31 ธ.ค. 69' }));
  assert.ok(sameMonth.includes('<span class="pl-period">1–31 ธ.ค. 69</span>'));
  const crossYear = buildPromotionLabelHtml(label({ period: '25 ธ.ค. 69 – 15 ม.ค. 70' }));
  assert.ok(crossYear.includes('<span class="pl-period is-long">25 ธ.ค. 69 –<br>15 ม.ค. 70</span>'));
  const asciiHyphen = buildPromotionLabelHtml(label({ period: '25 ธ.ค. 69 - 15 ม.ค. 70' }));
  assert.ok(asciiHyphen.includes('<span class="pl-period is-long">25 ธ.ค. 69 -<br>15 ม.ค. 70</span>'));
  const compactCross = buildPromotionLabelHtml(label({ period: '25 ธ.ค. 69–15 ม.ค. 70' }));
  assert.ok(compactCross.includes('<span class="pl-period is-long">25 ธ.ค. 69–<br>15 ม.ค. 70</span>'));
});

test('โปรแบบข้อความ: ใช้ .is-text และขนาดตามความยาว · ไม่มีเครื่องหมาย ฿ ของราคาโปร', () => {
  const html = buildPromotionLabelHtml(label({ promoPrice: null, promoText: 'ซื้อ 2 แถม 1' }));
  assert.ok(html.includes('<span class="pl-promo is-text" style="--pf:11pt">ซื้อ 2 แถม 1</span>'));
  assert.ok(!html.includes('class="cur"'));
  assert.equal(textFontPt('ซื้อครบ 500 ลด 50'), 11, 'ตัวอย่างที่วัดในแกลเลอรี (11pt 2 บรรทัด) ต้องไม่ถูกลดขนาด');
  assert.equal(textFontPt('x'.repeat(26)), 11);
  assert.equal(textFontPt('x'.repeat(27)), 9);
  assert.equal(textFontPt('x'.repeat(40)), 9);
  assert.equal(textFontPt('x'.repeat(41)), 7.5);
  assert.equal(textFontPt('x'.repeat(57)), 6.5);
});

test('ข้อมูลที่ไม่มี: ไม่วาดราคาขีดฆ่า/หน่วย/รูปบาร์โค้ด แต่ยังมีป้ายครบ (SALE, เฉพาะสมาชิก, ชื่อ, ราคาโปร, SKU)', () => {
  const html = buildPromotionLabelHtml(label({ oldPrice: '', unit: '', barcode: '', barcodeSrc: '' }));
  assert.ok(!html.includes('pl-old'));
  assert.ok(!html.includes('pl-unit'));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('<span class="num">100098</span>'));
  assert.ok(html.includes('SALE') && html.includes('เฉพาะสมาชิก') && html.includes('class="pl-name"') && html.includes('class="pl-promo"'));
});

test('ลายขอบฟันปลา (แบบที่ 4): SVG ฝังทุกป้าย — ซิกแซก 66/58 ทุก 8.5 หน่วยครบ 21 จุด ปิดที่มุมล่างขวา/ซ้าย · ไม่ใช่ <img> และไม่รับค่าจากข้อมูล', () => {
  const html = buildPromotionLabelHtml(label());
  assert.ok(html.includes(`<div class="pl-deco">${PROMOTION_LABEL_DECO}</div>`));
  assert.match(PROMOTION_LABEL_DECO, /^<svg viewBox="0 0 170 151" preserveAspectRatio="none" aria-hidden="true"><polygon style="fill:var\(--or\)" points="[^"]+"\/><\/svg>$/);
  const points = PROMOTION_LABEL_DECO.match(/points="([^"]+)"/)[1].split(' ').map(point => point.split(',').map(Number));
  assert.deepEqual(points[0], [0, 66]);
  const teeth = points.slice(1, -2);
  assert.equal(teeth.length, 21, 'x = 0, 8.5, 17 … 170');
  teeth.forEach(([x, y], index) => {
    assert.equal(x, index * 8.5);
    assert.equal(y, index % 2 ? 58 : 66, `ฟันซี่ที่ ${index}`);
  });
  assert.deepEqual(points.slice(-2), [[170, 151], [0, 151]]);
  assert.ok(!PROMOTION_LABEL_DECO.includes('<img'));
  // SVG ในชื่อสินค้าต้องถูก escape — ทั้งป้ายมี <svg> จากลายตกแต่งเพียงอันเดียว
  assert.equal(buildPromotionLabelHtml(label({ name: '<svg onload=x>' })).match(/<svg/g).length, 1);
});

test('CSS ดีไซน์แบบที่ 4 + แคปซูลคู่ SALE | เฉพาะสมาชิก (แบบที่ 2): .pl-mem 8pt · .pl-period 6pt (+ .is-long 4.6pt) · .pl-old/.pl-unit 13pt · เส้นนำตัด ::after เหนือลายส้ม · ไม่เหลือสไตล์ของแบบที่ 11', () => {
  assert.match(PROMOTION_LABEL_CSS, /\.pl\{background:var\(--nv\);color:#fff\}/);
  assert.match(PROMOTION_LABEL_CSS, /\.pl-duo\{display:inline-flex;align-items:stretch;border-radius:\.07cm;overflow:hidden;border:\.28mm solid var\(--or\);background:#fff6ec;flex-shrink:0\}/);
  assert.match(PROMOTION_LABEL_CSS, /\.pl-new\{background:var\(--or\);color:var\(--nv-d\);font-size:8pt;padding:\.045cm \.075cm \.03cm;border-radius:0;display:inline-flex;align-items:center;justify-content:center\}/);
  assert.match(PROMOTION_LABEL_CSS, /\.pl-mem\{background:#fff6ec;color:var\(--nv-d\);font-size:8pt;font-weight:800;line-height:1\.05;white-space:nowrap;padding:\.04cm \.065cm \.035cm \.06cm;display:inline-flex;align-items:center;justify-content:center\}/);
  assert.match(PROMOTION_LABEL_CSS, /\.pl-period\{color:var\(--or-l\);font-size:6pt\}/);
  assert.match(PROMOTION_LABEL_CSS, /\.pl-period\.is-long\{font-size:4\.6pt;line-height:1\.05;white-space:normal;min-width:0;overflow-wrap:anywhere\}/);
  assert.match(PROMOTION_LABEL_CSS, /\.pl-period\.is-long\{font-size:4\.6pt\}/);
  assert.match(PROMOTION_LABEL_CSS, /\.pl-left\{display:flex;flex-direction:column;align-items:flex-start;gap:\.08cm;min-width:0\}/);
  assert.match(PROMOTION_LABEL_CSS, /\.pl-unit\{font-size:var\(--lf,13pt\);[^}]*padding-bottom:\.03cm/);
  assert.match(PROMOTION_LABEL_CSS, /\.pl-old\{font-size:var\(--lf,13pt\);/);
  assert.match(PROMOTION_LABEL_CSS, /\.pl-old,\.pl-promo,\.pl-unit\{color:var\(--nv-d\)\}/);
  assert.match(PROMOTION_LABEL_CSS, /\.pl-deco>svg\{position:absolute;inset:0;width:100%;height:100%;display:block\}/);
  assert.match(PROMOTION_LABEL_CSS, /\.pl::after\{content:"";position:absolute;inset:0;z-index:2;pointer-events:none;box-shadow:inset 0 0 0 \.15mm rgba\(255,255,255,\.75\)\}/);
  assert.ok(!PROMOTION_LABEL_CSS.includes('linear-gradient(var(--or) 0 .57cm'), 'แถบส้มบนสุดของแบบที่ 11 ต้องไม่เหลือ');
  assert.ok(!PROMOTION_LABEL_CSS.includes('#cfd8e3'), 'เส้นนำตัดสีเทาของแบบที่ 11 (พื้นขาว) ต้องไม่เหลือ');
  assert.ok(!PROMOTION_LABEL_CSS.includes('#5b6f90'), 'สีราคาปกติของแบบที่ 11 ต้องไม่เหลือ (บนพื้นส้มต้องใช้สีเข้ม)');
});

test('กัน HTML injection: ทุกค่าที่มาจากข้อมูลถูก escape (ชื่อ/หน่วย/SKU/ข้อความโปร/ช่วงวัน/เลขบาร์โค้ด)', () => {
  const evil = '<img src=x onerror=alert(1)>"&\'';
  const html = buildPromotionLabelHtml(label({ name: evil, unit: evil, sku: evil, barcode: evil, promoPrice: null, promoText: evil, period: `${evil} – ${evil}`, oldPrice: evil }));
  assert.ok(!html.includes('<img src=x'), 'ต้องไม่มี tag ที่ฝังมาจากข้อมูล');
  assert.ok(!/onerror=alert\(1\)>/.test(html.replace(/&lt;img src=x onerror=alert\(1\)&gt;/g, '')));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;&quot;&amp;&#39;'));
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(5), '5');
});

test('รูปบาร์โค้ดรับเฉพาะ data URL ของรูป — ค่าอื่นไม่ถูกใส่ใน src', () => {
  for (const bad of ['javascript:alert(1)', 'https://evil.example/x.png', 'data:text/html;base64,PHNjcmlwdD4=', 'data:image/png;base64,AAAA"onerror="x', '//evil/x.png']) {
    assert.ok(!buildPromotionLabelHtml(label({ barcodeSrc: bad })).includes('<img'), bad);
  }
  assert.ok(buildPromotionLabelHtml(label({ barcodeSrc: 'data:image/jpeg;base64,/9j/4AAQ' })).includes('<img'));
});

test('CSS ตัวป้าย: ไม่มี @page (inject ในหน้าหลักได้) · ไม่ชนคลาส FROZEN ของป้ายราคา · บาร์โค้ดสูง .82cm + quiet zone .27cm', () => {
  assert.ok(!PROMOTION_LABEL_CSS.includes('@page'), '@page ในเอกสารหลักจะไปทับการพิมพ์ของหน้า Price');
  assert.ok(!PROMOTION_LABEL_CSS.includes('@media print'));
  for (const frozen of ['.lbl-', '.label-print', '.print-only', '.label-preview', '.live-preview-panel']) {
    assert.ok(!PROMOTION_LABEL_CSS.includes(frozen), `ห้ามแตะ ${frozen}`);
    assert.ok(!PROMOTION_PRINT_PAGE_CSS.includes(frozen), `ห้ามแตะ ${frozen}`);
  }
  assert.match(PROMOTION_LABEL_CSS, /\.pl\{[^}]*width:4\.5cm;height:4cm/);
  assert.match(PROMOTION_LABEL_CSS, /\.pl-bar \.bars\{[^}]*height:\.82cm/, 'ห้ามลดความสูงบาร์โค้ด (แท่งแคบสุดต้อง ≥ 0.19 มม.)');
  assert.match(PROMOTION_LABEL_CSS, /\.pl-bar\{[^}]*padding:\.03cm \.27cm \.035cm/);
  assert.match(PROMOTION_LABEL_CSS, /print-color-adjust:exact/);
  assert.match(PROMOTION_LABEL_CSS, /-webkit-print-color-adjust:exact/);
});

test('CSS หน้าพิมพ์: A4 แนวนอน margin .5cm (เท่าหน้า Price) · รีเซ็ต margin ของ body · พิมพ์พื้นสีโดยไม่ต้องติ๊ก Background graphics', () => {
  assert.match(PROMOTION_PRINT_PAGE_CSS, /@page\{size:A4 landscape;margin:\.5cm\}/);
  assert.match(PROMOTION_PRINT_PAGE_CSS, /html,body\{margin:0;padding:0/);
  assert.match(PROMOTION_PRINT_PAGE_CSS, /print-color-adjust:exact/);
  assert.match(PROMOTION_PRINT_PAGE_CSS, /\.sheet\{display:flex;flex-wrap:wrap/);
});

test('buildPromotionSheetHtml: เอกสารเต็ม — doctype, ฟอนต์, CSS หน้าพิมพ์ก่อนตัวป้าย, ป้ายครบทุกใบตามลำดับ', () => {
  const fonts = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">';
  const labels = ['<div class="pl">A</div>', '<div class="pl">B</div>', '<div class="pl">C</div>'];
  const html = buildPromotionSheetHtml(labels, fonts);
  assert.ok(html.startsWith('<!doctype html><html lang="th"><head><meta charset="UTF-8">'));
  assert.ok(html.includes(fonts));
  assert.ok(html.indexOf('@page') < html.indexOf('.pl-bar'));
  assert.ok(html.includes('<div class="sheet"><div class="pl">A</div><div class="pl">B</div><div class="pl">C</div></div>'));
  assert.ok(html.endsWith('</body></html>'));
  assert.ok(buildPromotionSheetHtml([], '').includes('<div class="sheet"></div>'));
});
