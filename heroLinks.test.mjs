import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import { createElement, useContext } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// โหลด pageAccess.tsx ตรง ๆ (เหมือน editprice/navigation.test.mjs) — ไม่ต้อง build
const compiled = ts.transpileModule(readFileSync(new URL('./pageAccess.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const exports = {};
vm.runInNewContext(compiled, { exports, require: createRequire(import.meta.url) });
const { HeroLinkRail, EXTERNAL_LINKS, PageNavRow, DEFAULT_VISIBILITY, PageVisibilityContext, PAGE_NAV, IconReturnRound, ReturnRoundContext } = exports;

const rail = renderToStaticMarkup(createElement(HeroLinkRail));
const anchors = [...rail.matchAll(/<a [^>]*>/g)].map(match => match[0]);

test('ปุ่มลิงก์มี 2 ปุ่ม ชื่อและ URL ตรงตามที่กำหนด เรียงคืนเงิน → ขนส่ง', () => {
  // EXTERNAL_LINKS ถูกสร้างใน vm.runInNewContext (คนละ "โลก" JS) → .map() คืน Array ของโลกนั้น
  // assert/strict เทียบ prototype ด้วยจึงมองว่าไม่เท่ากัน — Array.from สร้างอาร์เรย์ฝั่งเทสให้ก่อนเทียบ
  assert.deepEqual(Array.from(EXTERNAL_LINKS, link => [link.label, link.href]), [
    ['แบบฟอร์มขอคืนเงิน', 'https://it-anin.github.io/Refund_Request_Form/'],
    ['แบบฟอร์มขออนุมัติขนส่ง', 'https://it-anin.github.io/transport_request_form/'],
  ]);
  assert.equal(anchors.length, 2);
  assert.ok(anchors[0].includes('href="https://it-anin.github.io/Refund_Request_Form/"'));
  assert.ok(anchors[1].includes('href="https://it-anin.github.io/transport_request_form/"'));
});

test('ทุกลิงก์เปิดแท็บใหม่และกัน window.opener (noopener noreferrer)', () => {
  for (const anchor of anchors) {
    assert.ok(anchor.includes('target="_blank"'));
    assert.match(anchor, /rel="noopener noreferrer"/);
  }
});

test('ชื่อเต็มอยู่ใน title และ aria-label (มือถือไม่ขยายชื่อ ผู้ใช้โปรแกรมอ่านหน้าจอยังรู้ว่าเป็นปุ่มอะไร)', () => {
  for (const link of EXTERNAL_LINKS) {
    assert.ok(rail.includes(`title="${link.label} — เปิดในแท็บใหม่"`));
    assert.ok(rail.includes(`aria-label="${link.label} (เปิดในแท็บใหม่)"`));
  }
});

test('ปุ่มลิงก์ไม่ทำให้แถวเมนูเดิมเปลี่ยน — มี 8 ปุ่ม (รวม Promotion) และไม่มีลิงก์ปน (ปุ่มส่งผ่าน portal เฉพาะบนเบราว์เซอร์)', () => {
  const handlers = Object.fromEntries(['pricetag', 'druglabel', 'stockcheck', 'customerhistory', 'outbound', 'salesupport', 'pendingdocs', 'promotion'].map(id => [id, () => {}]));
  const html = renderToStaticMarkup(createElement(PageVisibilityContext.Provider, { value: DEFAULT_VISIBILITY },
    createElement(PageNavRow, { current: 'pricetag', handlers })));
  assert.equal((html.match(/class="page-nav-card/g) ?? []).length, 8);
  assert.ok(!html.includes('hero-link'));
  assert.ok(html.startsWith('<div class="search-nav-row"'));
});

test('ปุ่ม Promotion เป็นปุ่มที่ 8 (ท้ายแถว) เปิดได้ทุกโปรไฟล์โดยค่าเริ่มต้น ไม่ผูก app_page_settings และไม่ใช้ไอคอนซ้ำกับ Price', () => {
  assert.equal(PAGE_NAV.length, 8);
  assert.deepEqual(PAGE_NAV.at(-1).id, 'promotion');
  assert.equal(PAGE_NAV.at(-1).label, 'Promotion');
  assert.equal(DEFAULT_VISIBILITY.promotion, true);
  const iconMarkup = new Set(Array.from(PAGE_NAV, page => renderToStaticMarkup(page.icon)));
  assert.equal(iconMarkup.size, 8, 'ไอคอนของทั้ง 8 ปุ่มต้องไม่ซ้ำกัน (เทียบ SVG ที่ render จริง ไม่ใช่ object reference)');
  const handlers = Object.fromEntries(PAGE_NAV.map(page => [page.id, () => {}]));
  const html = renderToStaticMarkup(createElement(PageVisibilityContext.Provider, { value: DEFAULT_VISIBILITY },
    createElement(PageNavRow, { current: 'promotion', handlers })));
  const labels = [...html.matchAll(/class="page-nav-label">([^<]+)/g)].map(match => match[1]);
  assert.deepEqual(labels, ['Price', 'Label', 'Stock', 'Customer', 'Outbound', 'Support', 'Pending', 'Promotion']);
  assert.match(html, /<button[^>]*page-nav-card--active[^>]*title="โปรโมชั่น"[^>]*aria-current="page"/);
});

// ─── ปุ่มที่ 3 "ตารางรอบรถ" (2026-12-08) — เปิดหน้าต่างปฏิทินในแอป ไม่ใช่ลิงก์ภายนอก ───
// พฤติกรรมตอนกดจริง (เปิด/ปิด popup, สิทธิ์แก้ไข) ตรวจด้วยเบราว์เซอร์ใน returnRoundPage.test.mjs + Playwright · ที่นี่ตรวจโครงสร้างที่ render

test('ปุ่มที่ 3 "ตารางรอบรถ" เป็น <button> ต่อท้ายสองลิงก์ — ไม่มี href/target/rel และบอกโปรแกรมอ่านหน้าจอว่าเปิดหน้าต่าง', () => {
  const buttons = [...rail.matchAll(/<button [^>]*>/g)].map(match => match[0]);
  assert.equal(buttons.length, 1, 'ต้องมีปุ่ม (ไม่ใช่ลิงก์) เพิ่มมาแค่ 1 ปุ่ม');
  const [button] = buttons;
  assert.match(button, /type="button"/);
  assert.match(button, /class="hero-link"/);
  assert.match(button, /title="ตารางจัดสินค้า\/รอบรถกลับ"/);
  assert.match(button, /aria-label="ตารางจัดสินค้า\/รอบรถกลับ \(เปิดหน้าต่างปฏิทิน\)"/);
  assert.match(button, /aria-haspopup="dialog"/);
  assert.ok(!/ (href|target|rel)=/.test(button), 'ปุ่มในแอปไม่ใช่ลิงก์ภายนอก');
  assert.ok(rail.lastIndexOf('</a>') < rail.indexOf('<button'), 'ต้องเป็นวงกลมที่ 3 ต่อจากสองลิงก์');
  assert.ok(rail.includes('<span class="hero-link-label">ตารางจัดสินค้า/รอบรถกลับ</span>'), 'ชื่อที่ขยายตอนชี้เมาส์');
  assert.equal(anchors.length, 2, 'ลิงก์ภายนอกยังเหลือ 2 ปุ่มเดิม');
});

test('ปุ่มรอบรถใช้ไอคอนปฏิทิน+รถบรรทุกเล็ก (แบบ A5) ที่ไม่ซ้ำปุ่มเมนู 8 ปุ่มและสองลิงก์ — กันสับสนกับ Outbound ที่เป็นรถบรรทุก', () => {
  const mine = renderToStaticMarkup(IconReturnRound);
  const others = [
    ...Array.from(PAGE_NAV, page => renderToStaticMarkup(page.icon)),
    ...Array.from(EXTERNAL_LINKS, link => renderToStaticMarkup(link.icon)),
  ];
  assert.equal(others.length, 10);
  assert.ok(!others.includes(mine));
  assert.ok(mine.includes('<rect'), 'กรอบปฏิทิน');
  assert.ok(rail.includes(mine), 'ปุ่มบน Hero ต้องใช้ไอคอนตัวเดียวกับหน้าต่างปฏิทิน/ป๊อปอัป');
});

test('ReturnRoundContext: ไม่มี Host = null (กดปุ่มแล้วไม่ทำอะไร ไม่พัง) · มี Host = ฟังก์ชันเปิดหน้าต่าง', () => {
  const Probe = () => {
    const value = useContext(ReturnRoundContext);
    return value === null ? 'null' : typeof value;
  };
  assert.equal(renderToStaticMarkup(createElement(Probe)), 'null');
  assert.equal(renderToStaticMarkup(createElement(ReturnRoundContext.Provider, { value: () => {} }, createElement(Probe))), 'function');
  // มี Host ครอบ → ปุ่มยังหน้าตาเดิม (onClick ไม่ปรากฏใน markup) และไม่เพิ่มลิงก์
  const withHost = renderToStaticMarkup(createElement(ReturnRoundContext.Provider, { value: () => {} }, createElement(HeroLinkRail)));
  assert.equal(withHost, rail);
});
