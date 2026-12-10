import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// เทสสัญญาของไฟล์ฟีเจอร์ "ตารางรอบรถ" (ปุ่มวงกลมที่ 3 บน Hero + หน้าต่างปฏิทิน + ป๊อปอัปแจ้งเตือน)
// ไม่รัน React จริง — อ่านซอร์สแล้วล็อก "กติกาที่เคยตกลงกับผู้ใช้/เคยเป็นบั๊กจริง" ไม่ให้หลุดตอนมีคนแก้ไฟล์ทีหลัง:
//   1) ไม่มี polling/Realtime/timer ถามข้อมูล  2) คำสั่ง Supabase ต้อง await (บั๊ก void supabase.from)  3) ป๊อปอัปไม่ปิดเมื่อคลิกฉากหลัง
//   4) เขียนข้อมูลได้เฉพาะ canEdit (= คลังสินค้า)  5) pageAccess.tsx ต้องไม่ import หน้าต่าง/Supabase  6) ไม่เพิ่ม PageId ใหม่
//   7) CSS ของฟีเจอร์ไม่หลุดไปหน้าอื่น/ไม่ไปทับการพิมพ์  8) บนมือถือแถบผู้ใช้ต้องไม่ทับรางปุ่มวงกลม (เลขในสูตรต้องตรงกับจำนวนปุ่มจริง)
const root = new URL('./', import.meta.url);
const path = name => fileURLToPath(new URL(name, root));
const read = name => readFileSync(path(name), 'utf8');
const stripCss = source => source.replace(/\/\*[\s\S]*?\*\//g, '');
/** ตัดคอมเมนต์ TS/TSX — `//` ที่ตามหลัง `:` (เช่น https://) ไม่ใช่คอมเมนต์ */
const stripCode = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const FEATURE_FILES = [
  'ReturnRoundHost.tsx', 'ReturnRoundDialog.tsx', 'ReturnRoundNotice.tsx',
  'useReturnRoundNotice.ts', 'returnRoundData.ts', 'returnRounds.ts', 'useModalDialog.ts',
];
const code = Object.fromEntries(FEATURE_FILES.map(name => [name, stripCode(read(name))]));

/** ข้อความของแท็กเปิด `<tag ...>` ตัวแรก — นับ {} เพื่อไม่หลงไปจบที่ `=>` ในพร็อพ */
function openingTag(source, tag) {
  const start = source.indexOf(`<${tag}`);
  assert.ok(start >= 0, `ไม่พบ <${tag}`);
  let depth = 0;
  let quote = null;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) { if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
    else if (ch === '>' && depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`แท็ก <${tag}> ไม่ปิด`);
}

/** เนื้อในของบล็อก `{ ... }` แรกที่ตามหลัง `head` (นับวงเล็บปีกกา รองรับบล็อกซ้อน) */
function blockAfter(source, from, head) {
  const at = source.indexOf(head, from);
  if (at < 0) return null;
  const open = source.indexOf('{', at + head.length);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') { depth -= 1; if (depth === 0) return { inner: source.slice(open + 1, i), end: i + 1 }; }
  }
  return null;
}

/** ทุกบล็อก `@media <query> { ... }` ที่ query ตรงกับ head */
function mediaBlocks(source, head) {
  const found = [];
  let from = 0;
  for (;;) {
    const block = blockAfter(source, from, head);
    if (!block) return found;
    found.push(block.inner);
    from = block.end;
  }
}

/** ตัวเลือกของทุกกฎ (รวมกฎที่ซ้อนใน @media) — ข้ามหัว @ ที่ตามด้วยกฎซ้อน */
function selectorsOf(source) {
  const found = [];
  for (const match of stripCss(source).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const head = match[1].trim();
    if (head.startsWith('@')) continue;
    found.push(...head.split(',').map(part => part.trim()).filter(Boolean));
  }
  return found;
}

// ───────────────────────── 1) ไม่มี polling / Realtime / timer ถามข้อมูล ─────────────────────────

test('ไฟล์ฟีเจอร์ไม่มี polling/Realtime: ไม่มี setInterval, channel/subscribe, postgres_changes, WebSocket, EventSource', () => {
  for (const [name, source] of Object.entries(code)) {
    const hit = source.match(/\bsetInterval\b|\.channel\(|\.subscribe\(|postgres_changes|\bWebSocket\b|\bEventSource\b/);
    assert.equal(hit, null, `${name} ต้องไม่มี ${hit?.[0]} — ฟีเจอร์นี้โหลดเมื่อเปิดหน้าต่าง/เปลี่ยนเดือน/กดรีเฟรช/เข้าเว็บเท่านั้น (กฎโควต้า Supabase Free)`);
  }
});

test('setTimeout มีที่เดียว: ปิดข้อความ toast ในหน้าต่างปฏิทิน (ล้างด้วย clearTimeout) — ไม่ใช่ตัวถามข้อมูล', () => {
  for (const [name, source] of Object.entries(code)) {
    const count = (source.match(/\bsetTimeout\(/g) ?? []).length;
    assert.equal(count, name === 'ReturnRoundDialog.tsx' ? 1 : 0, `${name}: setTimeout ${count} ครั้ง`);
  }
  assert.match(code['ReturnRoundDialog.tsx'], /const timer = setTimeout\(\(\) => setToast\(''\), \d+\);\s*return \(\) => clearTimeout\(timer\);/);
});

test('ป๊อปอัปแจ้งเตือน: เช็กตอน mount ครั้งเดียวต่อรหัส + เช็กใหม่เฉพาะเมื่อ "วันเปลี่ยน" (ไม่ใช่ทุกครั้งที่สลับแท็บ)', () => {
  const hook = code['useReturnRoundNotice.ts'];
  assert.match(hook, /void evaluate\(\);/, 'ต้องเช็กทันทีตอน mount = ทุกครั้งที่เข้า/รีเฟรชเว็บ และล็อกอินใหม่');
  assert.match(hook, /\},\s*\[profileId\]\);/, 'effect ผูกกับรหัสที่ล็อกอินเท่านั้น (สลับหน้าในแอปไม่ทำให้เด้งซ้ำ)');
  assert.match(hook, /addEventListener\('visibilitychange'/);
  assert.match(hook, /needsNoticeRefresh\(evaluatedOn\.current, bangkokToday\(\)\)/, 'กลับมาที่แท็บแล้วเช็กใหม่เฉพาะเมื่อวันที่ (เวลาไทย) ต่างจากที่เช็กไปแล้ว');
  assert.match(hook, /isNoticeOff\(browserStorage\(\), profileId, today\)/, 'ติ๊ก "ไม่ต้องแจ้งเตือนอีกวันนี้" แล้ว = ไม่ยิงคำขอเลย');
  assert.match(hook, /removeEventListener\('visibilitychange'/, 'ต้องถอด listener ตอนออกจากหน้า');
});

// ───────────────────────── 2) คำสั่ง Supabase ต้อง await ─────────────────────────

test('ไม่มี `void supabase…`/`void client…` (query builder เป็น thenable — ไม่ await = คำสั่งไม่ถูกส่งเลย) และทุก client.from อยู่ใน settle()', () => {
  for (const [name, source] of Object.entries(code)) {
    assert.equal(source.match(/\bvoid\s+(supabase|client)\b/), null, `${name}: ห้าม void ตรงกับ query builder`);
  }
  const data = code['returnRoundData.ts'];
  const calls = [...data.matchAll(/client\.from\(/g)];
  assert.equal(calls.length, 5, 'โหลดเดือน / โหลดวัน / เพิ่ม / แก้ / ลบ');
  for (const call of calls) {
    assert.match(data.slice(Math.max(0, call.index - 140), call.index), /await settle\(/, 'ทุกคำสั่งต้องผ่าน await settle(...)');
  }
});

// ───────────────────────── 3) ป๊อปอัปปิดด้วย ✕/Esc/ปุ่มเท่านั้น ─────────────────────────

test('<dialog> ปฏิทินและแจ้งเตือน: ไม่มี onClick/onMouseDown/onPointerDown/closedby บนตัว dialog (ไม่ปิดเมื่อคลิกฉากหลัง)', () => {
  for (const name of ['ReturnRoundDialog.tsx', 'ReturnRoundNotice.tsx']) {
    const source = code[name];
    assert.equal(source.split('<dialog').length - 1, 1, `${name}: ต้องมี <dialog> เดียว`);
    const tag = openingTag(source, 'dialog');
    assert.ok(!/\bonClick\b|\bonMouseDown\b|\bonMouseUp\b|\bonPointerDown\b|\bonPointerUp\b|\bclosedby\b/.test(tag), `${name}: ${tag.replace(/\s+/g, ' ').slice(0, 200)}`);
    assert.match(tag, /onCancel=\{event => \{ event\.preventDefault\(\);/, `${name}: Esc ต้องผ่านการดักของเราเอง ไม่ให้เบราว์เซอร์ปิดทั้งใบ`);
    assert.match(tag, /onClose=\{event => \{ if \(!event\.currentTarget\.open\) onClose\(\); \}\}/, `${name}: ต้องเช็ก open ก่อน (StrictMode รัน effect ซ้ำ)`);
  }
  assert.ok(!/addEventListener\(\s*['"](click|mousedown|pointerdown)['"]/.test(code['useModalDialog.ts']));
});

test('useModalDialog: showModal() ใน useLayoutEffect + กันเปิดซ้ำด้วย dialog.open + ปิดใน cleanup', () => {
  const hook = code['useModalDialog.ts'];
  assert.match(hook, /useLayoutEffect\(/);
  assert.match(hook, /if \(!dialog\.open\) dialog\.showModal\(\);/);
  assert.match(hook, /if \(dialog\.open\) dialog\.close\(\);/);
});

test('ป๊อปอัปแจ้งเตือน: มีช่องติ๊ก "ไม่ต้องแจ้งเตือนอีกวันนี้" (บันทึกทันที), ปุ่ม ✕ และปุ่ม รับทราบ (โฟกัสตอนเปิด)', () => {
  const notice = code['ReturnRoundNotice.tsx'];
  assert.match(notice, /role="alertdialog"/);
  assert.match(notice, /<input type="checkbox" checked=\{off\} onChange=\{event => toggle\(event\.target\.checked\)\} \/>\s*ไม่ต้องแจ้งเตือนอีกวันนี้/);
  assert.match(notice, /const toggle = \(next: boolean\) => \{\s*setOff\(next\);\s*setSaveFailed\(!onSetOff\(next\)\);/, 'ติ๊กแล้วบันทึกทันที ไม่ต้องรอกดปุ่มอื่น และบอกผู้ใช้เมื่อเก็บค่าไม่ได้');
  assert.match(notice, /className="rr-x"[^>]*aria-label="ปิดการแจ้งเตือน"/);
  assert.match(notice, /<button type="button" className="rr-pb" onClick=\{onClose\} data-autofocus>รับทราบ<\/button>/);
  // ถ้อยคำหัวข้อ/ข้อความผู้ใช้แก้เองบน GitHub ได้ (เคยแก้ใน c448811 แล้วเทสที่ล็อกถ้อยคำเดิมแดงบน master) →
  // ล็อกแค่ว่า "แต่ละชนิดรอบมีข้อความของตัวเอง และยังพูดถึงชนิดนั้น" + หัวข้อ/คำอธิบายผูกกับ dialog ให้โปรแกรมอ่านหน้าจอ ไม่ล็อกตัวอักษร
  assert.match(notice, /const WHAT: Record<RoundKind, string> = \{\s*picking: '[^']*จัดสินค้า[^']*',\s*return: '[^']*รถกลับ[^']*',?\s*\};/, 'ทั้งสองชนิดรอบต้องมีข้อความของตัวเอง (Record<RoundKind,…> ทำให้ชนิดใหม่ที่ลืมใส่ tsc ไม่ผ่าน)');
  assert.match(notice, /aria-labelledby=\{titleId\}/);
  assert.match(notice, /aria-describedby=\{descId\}/);
  assert.match(notice, /<h2 [^>]*id=\{titleId\}>[^<]+<\/h2>/, 'หัวข้อป๊อปอัปต้องมีข้อความและผูก aria-labelledby');
  // คำอธิบาย (aria-describedby): วันนี้มีรอบเดียว = ข้อความของรอบนั้น (markup เดิมของป๊อปอัป) · มีสองรอบ = รายการการ์ด — วนจาก notice.items ไม่ฮาร์ดโค้ดชนิดรอบ
  assert.match(notice, /const single = notice\.items\.length === 1 \? notice\.items\[0\] : null;/);
  assert.match(notice, /<div className="rr-notice-what" id=\{descId\}>\{WHAT\[single\.kind\]\}<\/div>/, 'รอบเดียว: ข้อความเดิม (div.rr-notice-what) ผูก aria-describedby');
  assert.match(notice, /<ul className="rr-notice-rounds" id=\{descId\}>\s*\{notice\.items\.map\(item => \(/, 'สองรอบ: รายการการ์ดวนจาก notice.items และผูก aria-describedby');
  assert.match(notice, /\{WHAT\[item\.kind\]\}/, 'ข้อความของแต่ละรอบอ้างด้วยชนิดรอบ ไม่แตกกิ่งฮาร์ดโค้ด');
  assert.match(notice, /\{ROUND_LABELS\[item\.kind\]\}/, 'ป้ายชนิดใช้ชื่อชนิดเดียวกับปฏิทิน (ROUND_LABELS) ไม่พิมพ์ซ้ำ');
});

// ───────────────────────── 3b) render จริงของป๊อปอัปแจ้งเตือน: แจ้งแยกตามชนิดรอบ (ผู้ใช้สั่ง 2026-12-09) ─────────────────────────
// "แก้ไขแจ้งเตือนหน้า ReturnRound ให้แจ้งเตือนแยกตาม รอบจัดสินค้า หรือ รอบรถกลับ หรือทั้งสองถ้าอยู่ในวันเดียวกัน"
// โหลด ReturnRoundNotice.tsx ผ่าน TypeScript → vm (แบบเดียวกับ heroLinks.test.mjs) แล้ว renderToStaticMarkup จริง — ไม่ผ่านเบราว์เซอร์/Supabase
// ไม่ล็อกถ้อยคำเต็ม (ผู้ใช้แก้ข้อความเองบน GitHub ได้) ล็อกแค่ "ชนิดไหนมีวันนี้ → ชนิดนั้นต้องปรากฏ และอีกชนิดต้องไม่ปรากฏ"

/** โหลดโมดูล .ts/.tsx ของฟีเจอร์ผ่าน TypeScript → vm · stubs = โมดูลที่ไม่ต้องการของจริง (CSS, useModalDialog ที่แตะ DOM) */
function loadFeatureModule(file, stubs = {}, cache = new Map()) {
  if (cache.has(file)) return cache.get(file);
  const compiled = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  cache.set(file, exports); // กันวนอ้างอิงกัน
  const nodeRequire = createRequire(import.meta.url);
  const localRequire = id => {
    if (id in stubs) return stubs[id];
    if (id.startsWith('./')) {
      const target = ['.tsx', '.ts'].map(ext => id.slice(2) + ext).find(name => existsSync(path(name)));
      assert.ok(target, `หาโมดูล ${id} ไม่เจอ`);
      return loadFeatureModule(target, stubs, cache);
    }
    return nodeRequire(id);
  };
  vm.runInNewContext(compiled, { exports, require: localRequire, console });
  return exports;
}

const noticeStubs = { './ReturnRound.css': {}, './useModalDialog': { useModalDialog: () => {} } };
const NoticeModule = loadFeatureModule('ReturnRoundNotice.tsx', noticeStubs);
const RoundsModule = loadFeatureModule('returnRounds.ts', noticeStubs);

/** render ป๊อปอัปด้วยรายการรอบ {kind, note}[] ของวันที่ 2026-12-09 (วันพุธ) → markup */
function renderNotice(items, props = {}) {
  const notice = { date: '2026-12-09', items };
  return renderToStaticMarkup(createElement(NoticeModule.default, { notice, onSetOff: () => true, onClose: () => {}, ...props }));
}
const pickLabel = RoundsModule.ROUND_LABELS.picking;
const returnLabel = RoundsModule.ROUND_LABELS.return;
const countOf = (markup, pattern) => (markup.match(pattern) ?? []).length;

test('ป๊อปอัป (render จริง) — วันนี้มีรอบจัดสินค้าอย่างเดียว: บอกเรื่องรอบจัดสินค้า ไม่พูดถึงรอบรถกลับ · หน้าตาเดิมของป๊อปอัป (ไม่มีป้ายชนิด/การ์ด/รายการ)', () => {
  const html = renderNotice([{ kind: 'picking', note: '' }]);
  assert.match(html, /จัดสินค้า/, 'ต้องบอกว่าวันนี้มีรอบจัดสินค้า');
  assert.ok(!/รถกลับ/.test(html), 'ห้ามพูดถึงรอบรถกลับเมื่อวันนี้ไม่มี');
  assert.ok(!/<li\b|<ul\b/.test(html) && !html.includes('rr-notice-tag') && !html.includes('rr-notice-round'), 'รอบเดียวไม่ต้องมีป้ายชนิด/การ์ด/รายการ');
  assert.ok(!html.includes('rr-notice-note'), 'ไม่มีหมายเหตุ = ไม่วาดกล่องหมายเหตุ');
});

test('ป๊อปอัป (render จริง) — วันนี้มีรอบรถกลับอย่างเดียว: บอกเรื่องรอบรถกลับ ไม่พูดถึงรอบจัดสินค้า · ลำดับ+markup เดิมของป๊อปอัปทุกประการ (หัวข้อ → ข้อความ → วันที่ → หมายเหตุ → ช่องติ๊ก)', () => {
  const html = renderNotice([{ kind: 'return', note: 'ฝากของ KKL ด้วย' }]);
  assert.match(html, /รถกลับ/);
  assert.ok(!/จัดสินค้า/.test(html), 'ห้ามพูดถึงรอบจัดสินค้าเมื่อวันนี้ไม่มี (รวมถึงข้อความอธิบายใต้ช่องติ๊ก ณ ตอนยังไม่ติ๊ก)');
  assert.ok(!/<li\b|<ul\b/.test(html) && !html.includes('rr-notice-tag') && !html.includes('rr-notice-round'));
  // หน้าตาที่ผู้ใช้เห็นอยู่ทุกวันนี้ (และแก้ถ้อยคำเองบน GitHub) ต้องไม่เปลี่ยนเมื่อเพิ่มรอบจัดสินค้า — ล็อกโครงและลำดับ ไม่ล็อกถ้อยคำ
  assert.match(html, /<h2 class="rr-notice-big" id="[^"]+">[^<]+<\/h2><div class="rr-notice-what" id="[^"]+">[^<]+<\/div><div class="rr-notice-date">[^<]+<\/div><div class="rr-notice-note"><b>หมายเหตุ:<\/b> ฝากของ KKL ด้วย<\/div><label class="rr-notice-check">/);
});

test('ป๊อปอัป (render จริง) — วันเดียวกันมีทั้งสองรอบ: การ์ด 2 ใบในป๊อปอัปเดียว เรียงรอบจัดสินค้าก่อนรอบรถกลับ แต่ละใบมีป้ายชนิด (ชื่อชนิดตรงกับปฏิทิน) + หมายเหตุของตัวเอง', () => {
  const html = renderNotice([{ kind: 'picking', note: 'จัดของ SSS ก่อนเที่ยง' }, { kind: 'return', note: 'ฝากของ KKL ด้วย' }]);
  assert.equal(countOf(html, /<dialog\b/g), 1, 'ป๊อปอัปเดียว ไม่ซ้อนสองหน้าต่าง');
  assert.equal(countOf(html, /<li\b/g), 2);
  assert.match(html, /<li class="rr-notice-round is-pick">/, 'การ์ดรอบจัดสินค้า = โทนแดง (is-pick)');
  assert.match(html, /<li class="rr-notice-round">/, 'การ์ดรอบรถกลับ = โทนน้ำเงิน');
  assert.ok(html.indexOf(pickLabel + '</span>') > 0 && html.indexOf(pickLabel + '</span>') < html.indexOf(returnLabel + '</span>'), 'รอบจัดสินค้าต้องอยู่ก่อน (ตรงกับลำดับป้ายในปฏิทิน)');
  assert.match(html, new RegExp(`<span class="rr-pill rr-notice-tag is-pick">${pickLabel}</span>`), 'ป้ายรอบจัดสินค้า = สีแดงของปฏิทิน (.rr-pill.is-pick)');
  assert.match(html, new RegExp(`<span class="rr-pill rr-notice-tag">${returnLabel}</span>`), 'ป้ายรอบรถกลับ = สีน้ำเงินของปฏิทิน (.rr-pill)');
  assert.equal(countOf(html, /class="rr-notice-note"/g), 2, 'หมายเหตุอยู่ในการ์ดของรอบนั้น ไม่ปนกัน');
  const [first, second] = html.split('<li ').slice(1);
  assert.ok(first.includes('จัดของ SSS ก่อนเที่ยง') && !first.includes('ฝากของ KKL ด้วย'));
  assert.ok(second.includes('ฝากของ KKL ด้วย') && !second.includes('จัดของ SSS ก่อนเที่ยง'));
  // การ์ดไม่มีหมายเหตุ = ไม่วาดกล่องหมายเหตุของการ์ดนั้น
  assert.equal(countOf(renderNotice([{ kind: 'picking', note: '' }, { kind: 'return', note: 'x' }]), /class="rr-notice-note"/g), 1);
});

test('ป๊อปอัป (render จริง) — หมายเหตุถูก escape เป็นข้อความล้วน ไม่ถูกตีเป็น HTML (หมายเหตุมาจากตารางที่ anon key เขียนได้ทุกคน) ทั้งแบบรอบเดียวและสองรอบ', () => {
  const evil = '<img src=x onerror=alert(1)> & "ส่ง"';
  for (const items of [[{ kind: 'return', note: evil }], [{ kind: 'picking', note: evil }, { kind: 'return', note: evil }]]) {
    const html = renderNotice(items);
    assert.ok(!html.includes('<img'), 'หมายเหตุต้องถูก escape ไม่ใช่ HTML จริง');
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt; &amp; &quot;ส่ง&quot;/);
  }
});

test('ป๊อปอัป (render จริง) — วันที่ขึ้นครั้งเดียวเสมอ: รอบเดียวอยู่ใต้ข้อความ (เดิม) · สองรอบอยู่ใต้หัวข้อก่อนการ์ด (ไม่ซ้ำต่อการ์ด) · ช่องติ๊ก/✕/รับทราบมีอย่างละ 1 ทุกกรณี', () => {
  const formatted = RoundsModule.formatLongDate('2026-12-09');
  const at = (html, needle) => html.indexOf(needle);
  for (const [label, items] of [
    ['picking', [{ kind: 'picking', note: '' }]],
    ['return', [{ kind: 'return', note: '' }]],
    ['picking+return', [{ kind: 'picking', note: 'ก' }, { kind: 'return', note: 'ข' }]],
  ]) {
    const html = renderNotice(items);
    assert.equal(countOf(html, /class="rr-notice-date"/g), 1, `${label}: วันที่ต้องมีครั้งเดียว`);
    assert.ok(html.includes(`<div class="rr-notice-date">${formatted}</div>`), `${label}: วันที่ต้องอยู่ในรูปวันเต็ม ${formatted}`);
    assert.ok(at(html, 'rr-notice-big') < at(html, 'rr-notice-date'), `${label}: หัวข้อมาก่อนวันที่`);
    if (items.length === 1) assert.ok(at(html, 'rr-notice-what') < at(html, 'rr-notice-date'), `${label}: รอบเดียว = ข้อความมาก่อนวันที่ (ลำดับเดิม)`);
    else assert.ok(at(html, 'rr-notice-date') < at(html, '<ul'), `${label}: สองรอบ = วันที่อยู่ก่อนการ์ด`);
    assert.equal(countOf(html, /type="checkbox"/g), 1, `${label}: ช่องติ๊กเดียว`);
    assert.equal(countOf(html, /ไม่ต้องแจ้งเตือนอีกวันนี้/g), 1);
    assert.equal(countOf(html, /class="rr-x"/g), 1);
    assert.equal(countOf(html, /class="rr-pb"/g), 1);
    assert.match(html, /<button type="button" class="rr-pb" data-autofocus="true">รับทราบ<\/button>/, 'ปุ่มรับทราบรับโฟกัสตอนเปิด (useModalDialog หา [data-autofocus])');
  }
});

test('ป๊อปอัป (render จริง) — aria: aria-labelledby ชี้หัวข้อจริง · aria-describedby ชี้ข้อความ/รายการรอบจริงที่มีข้อความ (ทั้ง 3 กรณี)', () => {
  const escapeId = id => id.replace(/:/g, '\\:');
  for (const items of [
    [{ kind: 'picking', note: '' }],
    [{ kind: 'return', note: '' }],
    [{ kind: 'picking', note: '' }, { kind: 'return', note: '' }],
  ]) {
    const html = renderNotice(items);
    const dialog = html.match(/<dialog [^>]*>/)[0];
    const labelledby = dialog.match(/aria-labelledby="([^"]+)"/)?.[1];
    const describedby = dialog.match(/aria-describedby="([^"]+)"/)?.[1];
    assert.ok(labelledby && describedby && labelledby !== describedby, dialog);
    assert.match(html, new RegExp(`<h2 class="rr-notice-big" id="${escapeId(labelledby)}">[^<]+</h2>`));
    const target = html.match(new RegExp(`<(div|ul) class="rr-notice-(?:what|rounds)" id="${escapeId(describedby)}">([\\s\\S]*?)</\\1>`));
    assert.ok(target, 'aria-describedby ต้องชี้ข้อความ (รอบเดียว) หรือรายการ (สองรอบ) ที่มีอยู่จริง');
    assert.equal(target[1], items.length === 1 ? 'div' : 'ul');
    assert.ok(target[2].replace(/<[^>]*>/g, '').trim().length > 10, 'ข้อความที่ถูกอ้างต้องมีเนื้อหาให้โปรแกรมอ่านหน้าจออ่าน');
    assert.match(dialog, /role="alertdialog"/);
  }
});

test('ป๊อปอัป (render จริง) — ข้อความใต้ช่องติ๊กพูดถึงทั้งสองชนิดรอบ (ติ๊กแล้ว = วันนี้ปิดทุกชนิด แต่วันอื่นที่มีรอบชนิดไหนก็ยังแจ้ง) และไม่โผล่ตอนยังไม่ติ๊ก', () => {
  const source = code['ReturnRoundNotice.tsx'];
  const offText = source.match(/\? '(จำไว้แล้ว[^']*)'/)?.[1] ?? '';
  assert.match(offText, /จัดสินค้า/);
  assert.match(offText, /รถกลับ/);
  const html = renderNotice([{ kind: 'return', note: '' }]);
  assert.ok(!html.includes('จำไว้แล้ว'), 'ยังไม่ติ๊ก = ไม่แสดงข้อความ "จำไว้แล้ว"');
  assert.ok(!html.includes('ถ้าไม่ติ๊ก'), 'ยังไม่ติ๊ก = ไม่แสดงข้อความ "ถ้าไม่ติ๊ก…" อีกแล้ว (ผู้ใช้สั่งเอาออก)');
});

// ───────────────────────── 4) เขียนข้อมูลได้เฉพาะ canEdit ─────────────────────────

test('การเขียน (เพิ่ม/แก้/ย้าย/ลบ): ทุกคำสั่งผ่าน runWrite ที่เช็ก canEdit ก่อนเสมอ และแผงแก้ไขวาดเฉพาะ canEdit', () => {
  const dialog = code['ReturnRoundDialog.tsx'];
  const run = dialog.slice(dialog.indexOf('const runWrite'));
  const guard = run.indexOf('if (!canEdit) return;');
  assert.ok(guard > 0, 'runWrite ต้องมี if (!canEdit) return;');
  assert.ok(guard < run.indexOf('writing.current'), 'ด่าน canEdit ต้องมาก่อนทุกอย่างใน runWrite');

  const writes = [...dialog.matchAll(/\b(addRound|updateRound|deleteRound)\(supabase,/g)];
  assert.equal(writes.length, 4, 'เพิ่ม 1 · แก้/ย้าย 2 · ลบ 1');
  for (const write of writes) {
    assert.match(dialog.slice(Math.max(0, write.index - 60), write.index), /void runWrite\(async \(\) => \{\s*await $/, `${write[1]} ต้องอยู่ใน runWrite`);
  }
  // แผงแก้ไข (ที่เดียวที่มีปุ่มเพิ่ม/บันทึก/ย้าย/ลบ) วาดเมื่อ canEdit เท่านั้น
  assert.equal((dialog.match(/<EditorPopover\b/g) ?? []).length, 1);
  assert.match(dialog, /\{canEdit && selected && \(\s*<EditorPopover/);
  for (const handler of ['onAdd', 'onSave', 'onMove', 'onDelete']) {
    assert.equal((dialog.match(new RegExp(`\\b${handler}=\\{`, 'g')) ?? []).length, 1, `${handler} ถูกส่งให้แผงแก้ไขที่เดียว`);
  }
});

test('หน้าต่างปฏิทิน: ไม่มีแถบข้อความ "รหัสนี้ดูได้อย่างเดียว…" (ผู้ใช้สั่งเอาออก 2026-12-08) · รหัสอื่นเห็นรายละเอียดวันที่เลือกในแผง DayDetail แทน', () => {
  const dialog = code['ReturnRoundDialog.tsx'];
  assert.ok(!dialog.includes('รหัสนี้ดูได้อย่างเดียว'), 'ห้ามใส่ข้อความแถบนี้กลับโดยไม่ถามผู้ใช้');
  assert.ok(!/\brr-ro\b/.test(dialog), 'ห้ามมี element แถบ .rr-ro กลับมา');
  assert.ok(!/\.rr-ro\b/.test(stripCss(read('ReturnRound.css'))), 'ห้ามเหลือสไตล์ .rr-ro ค้างไว้');
  assert.match(dialog, /\{!canEdit && !loadProblem && <DayDetail\b/, 'รหัสที่ดูอย่างเดียวยังต้องเห็นรายละเอียดวัน (แผงใต้ปฏิทิน)');
});

test('App.tsx: ReturnRoundHost ครอบหลังผ่านหน้าล็อกอินครั้งเดียว · canEdit = รหัส WAREHOUSE รหัสเดียว · import แบบ static', () => {
  const app = stripCode(read('App.tsx'));
  assert.equal((app.match(/<ReturnRoundHost\b/g) ?? []).length, 1);
  assert.equal((app.match(/<\/ReturnRoundHost>/g) ?? []).length, 1);
  assert.match(app, /<ReturnRoundHost profileId=\{authProfile\.id\} canEdit=\{authProfile\.id === 'WAREHOUSE'\}>/);
  assert.equal((app.match(/canEdit=/g) ?? []).length, 1, 'สิทธิ์แก้ตัดสินที่จุดเดียว');
  assert.match(app, /^import ReturnRoundHost from '\.\/ReturnRoundHost';$/m);
  assert.ok(app.indexOf('if (!authProfile) {') > 0 && app.indexOf('if (!authProfile) {') < app.indexOf('<ReturnRoundHost'), 'ต้องอยู่หลังด่านล็อกอิน (ยังไม่ล็อกอินห้ามยิงคำขอ)');
  assert.ok(app.indexOf('if (systemAdminSession) {') < app.indexOf('<ReturnRoundHost'), 'หน้า System Admin ไม่มีรางปุ่ม/ป๊อปอัป');
  const auth = read('auth.ts');
  assert.match(auth, /\{ id: 'WAREHOUSE',/, 'รหัส WAREHOUSE ต้องมีจริงใน PROFILES');
  for (const name of FEATURE_FILES) {
    assert.ok(!/\blazy\(|\bimport\(/.test(code[name]), `${name}: ใช้ static import เท่านั้น (แท็บที่ค้างข้าม deploy จะหา chunk เดิมไม่เจอ — โปรเจกต์ไม่มี ErrorBoundary)`);
  }
});

test('ReturnRoundHost.tsx: รับ canEdit เป็นพร็อพแล้วส่งต่อให้หน้าต่างปฏิทินตามที่รับมาเท่านั้น (ห้ามฮาร์ดโค้ด/คำนวณซ้ำ) · ป๊อปอัปแจ้งเตือนไม่ได้สิทธิ์แก้', () => {
  // ที่มา: ตรวจกลายพันธุ์ (mutation check) พบว่าถ้าเปลี่ยน `canEdit={canEdit}` เป็น `canEdit` เฉย ๆ (= true) ทุกรหัสจะเห็นแผงเพิ่ม/แก้/ลบ
  // โดยเทสอื่นทั้งหมดยังเขียว เพราะเทส App.tsx ตรวจแค่ต้นทางของสิทธิ์ ไม่ได้ตรวจทางส่งต่อ
  const host = code['ReturnRoundHost.tsx'];
  assert.match(host, /export default function ReturnRoundHost\(\{[^}]*\bcanEdit\b[^}]*\}: ReturnRoundHostProps\)/, 'canEdit ต้องมาจากพร็อพของตัวครอบ');
  assert.ok(!/\b(?:const|let|var)\s+canEdit\b/.test(host), 'ห้ามประกาศ canEdit ซ้อนทับพร็อพในตัวครอบ');
  assert.equal((host.match(/<ReturnRoundDialog\b/g) ?? []).length, 1, 'หน้าต่างปฏิทินถูกวาดที่เดียว');
  assert.match(openingTag(host, 'ReturnRoundDialog'), /\bcanEdit=\{canEdit\}/, 'ต้องส่ง canEdit={canEdit} (ไม่ใช่ `canEdit` เฉย ๆ ที่แปลว่า true และไม่ใช่ค่าคงที่)');
  assert.ok(!/\bcanEdit\b/.test(openingTag(host, 'ReturnRoundNotice')), 'ป๊อปอัปแจ้งเตือนดูอย่างเดียวทุกรหัส');
});

// ───────────────────────── 4b) รอบจัดสินค้า (เพิ่ม 2026-12-08) ─────────────────────────
// ผู้ใช้สั่ง: (1) เปลี่ยนชื่อหน้าต่างเป็น "ตารางจัดสินค้า + รอบรถกลับ" (2) ในปฏิทินเพิ่ม "รอบจัดสินค้า" ใส่วันเดียวกับรอบรถกลับได้
// ขอบสีแดง ตัวหนังสือสีขาว และเพิ่ม rr-chip is-on — เทสด้านล่างล็อกสิ่งที่สั่งและกติกาที่ตามมา ไม่ให้หลุดตอนมีคนแก้ไฟล์ทีหลัง

/** เนื้อของกฎ CSS ที่ตัวเลือกตรงเป๊ะ (ตัวเลือกเดี่ยว — ไม่นับกฎที่รวมหลายตัวเลือกด้วยจุลภาค) */
const cssRule = (css, selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
};
const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const luminance = hex => {
  const [r, g, b] = channels(hex).map(value => value / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** อัตราความต่างสีตาม WCAG (1–21) */
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const isRed = hex => { const [r, g, b] = channels(hex); return r >= 150 && r >= g * 2 && r >= b * 2; };
const hexes = text => [...text.matchAll(/#[0-9a-f]{6}\b/gi)].map(match => match[0]);

test('ชื่อหน้าต่างปฏิทินคือ "ตารางจัดสินค้า + รอบรถกลับ" และผูกกับ dialog · ชื่อเดิม "ตารางรอบรถ" ไม่เหลือในหน้าต่าง (ปุ่มวงกลมบน Hero ยังใช้ชื่อเดิม — ผู้ใช้ระบุแก้เฉพาะหน้าต่าง · heroLinks.test.mjs ล็อกไว้)', () => {
  const dialog = code['ReturnRoundDialog.tsx'];
  assert.match(dialog, /<h2 className="rr-title" id=\{titleId\}>\{IconReturnRound\}ตารางจัดสินค้า \+ รอบรถกลับ<\/h2>/);
  assert.match(openingTag(dialog, 'dialog'), /aria-labelledby=\{titleId\}/);
  for (const name of FEATURE_FILES) assert.ok(!/ตารางรอบรถ(?!กลับ)/.test(code[name]), `${name}: ไม่ควรมีชื่อเดิม "ตารางรอบรถ" ในสิ่งที่ผู้ใช้เห็น`);
  // ข้อความ error "โหลดไม่สำเร็จ" ใช้ชื่อใหม่ด้วย (ผู้ใช้เห็นในแผงโหลดไม่สำเร็จ)
  assert.ok(code['returnRoundData.ts'].includes('โหลดตารางจัดสินค้า + รอบรถกลับไม่สำเร็จ'));
});

test('ป้าย "รอบจัดสินค้า" ในปฏิทิน: ขอบแดง ตัวหนังสือขาว (ผู้ใช้สั่ง) · ตัวหนังสือบนพื้นแดงอ่านออก (ความต่างสี WCAG ≥ 4.5:1) · ป้ายรอบรถกลับยังเป็นสีน้ำเงินเดิม', () => {
  const css = stripCss(read('ReturnRound.css'));

  const pick = cssRule(css, '.rr-pill.is-pick');
  assert.ok(pick, 'ต้องมีกฎ .rr-pill.is-pick');
  const border = pick.match(/border-color:\s*(#[0-9a-f]{6})\b/i)?.[1];
  assert.ok(border && isRed(border), `ขอบต้องเป็นสีแดง: ${pick}`);
  assert.match(pick, /(?:^|[;\s])color:\s*#fff(?:fff)?\s*(?:;|$)/i, 'ตัวหนังสือต้องเป็นสีขาว');
  const fills = hexes(pick.match(/background:[^;]*/i)?.[0] ?? '');
  assert.ok(fills.length >= 1 && fills.every(isRed), `พื้นป้ายต้องเป็นสีแดงทุกจุดของไล่สี: ${fills.join(', ')}`);
  for (const fill of fills) assert.ok(contrast(fill, '#ffffff') >= 4.5, `${fill} กับตัวหนังสือขาวต้องต่างสี ≥ 4.5:1 (ได้ ${contrast(fill, '#ffffff').toFixed(2)})`);

  const base = cssRule(css, '.rr-pill');
  const blues = hexes(base.match(/background:[^;]*/i)?.[0] ?? '');
  assert.ok(blues.length >= 1 && blues.every(hex => !isRed(hex)), `ป้ายรอบรถกลับต้องไม่เป็นสีแดง: ${blues.join(', ')}`);
  assert.match(base, /(?:^|[;\s])color:\s*#fff\s*;/i);

  // ช่องวันที่มีรอบจัดสินค้า = ขอบแดง · วงแหวนวันที่เลือก (is-selected) ต้องมาทีหลังเพื่อทับ (ความเฉพาะเจาะจงเท่ากัน — ตัดสินที่ลำดับ)
  const cell = cssRule(css, '.rr-cell.is-pick');
  const cellBorder = cell.match(/border-color:\s*(#[0-9a-f]{6})\b/i)?.[1];
  assert.ok(cellBorder && isRed(cellBorder), `ช่องที่มีรอบจัดสินค้าต้องมีขอบแดง: ${cell}`);
  assert.ok(css.indexOf('.rr-cell.is-selected') > css.indexOf('.rr-cell.is-pick {'), 'วงแหวนวันที่เลือกต้องมาหลังกฎขอบแดง ไม่งั้นกดเลือกแล้วไม่เห็นวงแหวน');
  assert.ok(isRed(hexes(cssRule(css, '.rr-sw.is-pick'))[0] ?? '#000000'), 'จุดสีในคำอธิบายสี (legend) ของรอบจัดสินค้าต้องเป็นแดง');
});

test('ปฏิทิน: ช่องวันแสดงป้ายตามชนิดที่มี — รอบจัดสินค้าอยู่บน รอบรถกลับอยู่ล่าง · มีทั้งสองใส่ is-two · ป้ายมีคำเต็ม + คำสั้นสำหรับจอแคบ · aria-label และคำอธิบายสีบอกครบทั้งสองชนิด', () => {
  const dialog = code['ReturnRoundDialog.tsx'];
  assert.match(dialog, /const classes = \['rr-cell', onReturn && 'is-on', onPick && 'is-pick', onReturn && onPick && 'is-two',/);
  const pills = dialog.slice(dialog.indexOf('<span className="rr-pills">'));
  const pickAt = pills.indexOf('<span className="rr-pill is-pick">');
  const returnAt = pills.indexOf('<span className="rr-pill">');
  assert.ok(pickAt > 0 && returnAt > pickAt, 'ป้ายรอบจัดสินค้าต้องอยู่ก่อน (บน) ป้ายรอบรถกลับ');
  assert.match(pills, /\{onPick && <span className="rr-pill is-pick"><span className="rr-pill-full">\{ROUND_LABELS\.picking\}<\/span><span className="rr-pill-short">จัด<\/span><\/span>\}/);
  assert.match(pills, /\{onReturn && <span className="rr-pill"><span className="rr-pill-full">\{ROUND_LABELS\.return\}<\/span><span className="rr-pill-short">รอบ<\/span><\/span>\}/);
  // [^\n]*? (ไม่ใช่ [^`]*) เพราะ aria-label ซ้อน template literal ในนิพจน์ ${…} → มีเครื่องหมาย ` อยู่กลางข้อความ
  assert.match(dialog, /aria-label=\{`\$\{formatLongDate\(key\)\}[^\n]*?มี\$\{ROUND_LABELS\.picking\}[^\n]*?มี\$\{ROUND_LABELS\.return\}/, 'โปรแกรมอ่านหน้าจอต้องได้ยินทั้งสองชนิด (สีอย่างเดียวบอกไม่ได้)');
  assert.match(dialog, /<i className="rr-sw is-pick" \/>มีรอบจัดสินค้า/);
  assert.match(dialog, /<i className="rr-sw is-on" \/>มีรอบรถกลับ/);
  // รายละเอียดวันที่เลือก (แผง DayDetail ของรหัสที่ดูอย่างเดียว) บอกครบทั้งสองชนิดเช่นกัน
  assert.equal((dialog.match(/ROUND_KINDS\.map\(which =>/g) ?? []).length, 2, 'แผงแก้ไข (ชิป) 1 · แผงรายละเอียด 1 — วนจาก ROUND_KINDS ไม่ฮาร์ดโค้ดสองชนิด');
});

test('ป้ายคำเต็มไม่ถูกตัดห้วน: หน้าต่างกว้างสุดขึ้น "รอบจัดสินค้า" เต็มคำ · ต่ำกว่า 680px ขึ้นคำสั้น "จัด"/"รอบ" (เคยเห็น "รอบจัดสิ…" เมื่อหน้าต่าง 640px) · ช่อง .rr-cell ไม่ใช้ aspect-ratio (ช่อง is-two ที่สูงขึ้นจะบวมกว้างจนทับช่องข้าง ๆ — วัดจริง 83→104px)', () => {
  const css = stripCss(read('ReturnRound.css'));
  const maxWidth = Number(cssRule(css, '.rr-dialog').match(/\bwidth:\s*min\((\d+)px/)?.[1]);
  assert.ok(maxWidth > 0, 'ต้องกำหนดความกว้างสูงสุดของ .rr-dialog');
  // ป้ายเต็มคำ ~71px ใส่ช่องวันได้เมื่อหน้าต่าง ≥ ~680px (ช่องกว้าง (W−56)/7−16) — วัดด้วยฟอนต์ Noto Sans Thai จริง · ถ้าเปลี่ยนฟอนต์/padding/ความกว้างหน้าต่างให้วัดใหม่
  const query = css.match(/@container \(max-width:\s*(\d+)px\)\s*\{\s*\.rr-pill-full\s*\{\s*display:\s*none;?\s*\}\s*\.rr-pill-short\s*\{\s*display:\s*inline;?\s*\}/);
  assert.ok(query, 'ต้องมี @container ที่สลับคำเต็ม → คำสั้นเมื่อหน้าต่างแคบ');
  const breakpoint = Number(query[1]);
  assert.ok(breakpoint >= 680, `จุดสลับ ${breakpoint}px ต่ำเกินไป — ที่ 650–680px คำเต็มของรอบจัดสินค้ายาวเกินช่อง`);
  assert.ok(breakpoint < maxWidth, `จุดสลับ ${breakpoint}px ต้องต่ำกว่าความกว้างสูงสุด ${maxWidth}px ไม่งั้นไม่มีวันได้เห็นคำเต็ม`);
  assert.match(cssRule(css, '.rr-pill-full'), /overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis/, 'ตาข่ายกันตก: ถ้ายาวเกินให้ขึ้น … ไม่ใช่ถูกตัดห้วน');
  assert.match(cssRule(css, '.rr-pill-short'), /display:\s*none/, 'ค่าเริ่มต้นแสดงคำเต็ม');

  const cellRules = [...css.matchAll(/\.rr-cell[^{},]*\{([^}]*)\}/g)];
  assert.ok(cellRules.length >= 5, 'ต้องอ่านกฎ .rr-cell ได้ครบ');
  for (const [rule, body] of cellRules) assert.ok(!/aspect-ratio/.test(body), `ห้ามใช้ aspect-ratio กับช่องวัน: ${rule.slice(0, 80)}`);
  const normal = Number(cssRule(css, '.rr-cell').match(/min-height:\s*(\d+)px/)?.[1]);
  const two = Number(cssRule(css, '.rr-cell.is-two').match(/min-height:\s*(\d+)px/)?.[1]);
  assert.ok(normal >= 72, `ช่องปกติควรสูงพอแตะง่าย (ได้ ${normal}px)`);
  assert.ok(two > normal, 'ช่องที่มีสองป้ายซ้อนกันต้องสูงกว่าช่องปกติ');
});

test('แผงแก้ไข (คลังสินค้า): ชิป rr-chip บอกว่าวันนั้นมีรอบชนิดไหน — ติด is-on เมื่อมี · ชิปรอบจัดสินค้าติด is-pick · ชิปเป็นปุ่มเลือกชนิดที่แก้ (aria-pressed + is-active) · ปิดชิปรอบจัดสินค้าเมื่อใช้ตารางนั้นไม่ได้', () => {
  const dialog = code['ReturnRoundDialog.tsx'];
  const pop = dialog.slice(dialog.indexOf('function EditorPopover'), dialog.indexOf('function DayDetail'));
  assert.match(pop, /className=\{`rr-chip[^`]*is-pick[^`]*is-on[^`]*is-active[^`]*`\}/);
  assert.match(pop, /\$\{on \? ' is-on' : ''\}/, 'is-on = วันนั้นมีรอบชนิดนั้น (ผู้ใช้สั่งให้มี rr-chip is-on)');
  assert.match(pop, /const on = p\.has\[which\];/);
  assert.match(pop, /ROUND_KINDS\.map\(which =>/);
  assert.match(pop, /aria-pressed=\{which === p\.kind\}/);
  assert.match(pop, /const unavailable = which === 'picking' && p\.pickingProblem !== '';/);
  assert.match(pop, /disabled=\{p\.busy \|\| unavailable\}/);
  assert.match(pop, /onClick=\{\(\) => p\.onKind\(which\)\}/);

  const css = stripCss(read('ReturnRound.css'));
  const chip = cssRule(css, '.rr-chip');
  assert.match(chip, /cursor:\s*pointer/);
  assert.ok(Number(chip.match(/min-height:\s*(\d+)px/)?.[1]) >= 28, 'ชิปเป็นปุ่มกด ต้องสูงพอแตะ (≥ 28px)');
  const on = cssRule(css, '.rr-chip.is-on');
  const pickOn = cssRule(css, '.rr-chip.is-pick.is-on');
  assert.ok(on && pickOn, 'ต้องมีกฎ .rr-chip.is-on และ .rr-chip.is-pick.is-on');
  const blue = on.match(/background:\s*(#[0-9a-f]{6})/i)?.[1];
  const red = pickOn.match(/background:\s*(#[0-9a-f]{6})/i)?.[1];
  assert.ok(blue && !isRed(blue) && contrast(blue, '#ffffff') >= 4.5, `ชิปรอบรถกลับ is-on: ${on}`);
  assert.ok(red && isRed(red) && contrast(red, '#ffffff') >= 4.5, `ชิปรอบจัดสินค้า is-on ต้องแดงและตัวหนังสือขาวอ่านออก: ${pickOn}`);
  assert.match(on, /color:\s*#fff/);
  assert.match(pickOn, /color:\s*#fff/);
  assert.match(cssRule(css, '.rr-chip:disabled'), /cursor:\s*not-allowed/);
});

test('รอบจัดสินค้าใช้ตารางไม่ได้ (ยังไม่ได้รัน SQL ใหม่/ไม่มีสิทธิ์) → ปฏิทินยังแสดงรอบรถกลับ + แถบเตือนเฉพาะคลังสินค้า + บังคับแก้ได้แค่รอบรถกลับ · ความล้มเหลวอื่น (เน็ตหลุด) ต้องขึ้นแผงโหลดไม่สำเร็จ ไม่กลืนเงียบ', () => {
  const dialog = code['ReturnRoundDialog.tsx'];
  const fn = dialog.slice(dialog.indexOf('async function loadPickingRounds'), dialog.indexOf('export default function ReturnRoundDialog'));
  assert.match(fn, /loadRoundsBetween\(supabase, from, to, 'picking'\)/);
  assert.match(fn, /error instanceof ReturnRoundError && \(error\.kind === 'not-installed' \|\| error\.kind === 'forbidden'\)/, 'กลืนเฉพาะ 2 กรณีที่เป็นเรื่องติดตั้ง');
  assert.match(fn, /throw error;\s*\}\s*\}/, 'ความล้มเหลวอื่นต้อง throw ต่อ');
  // โหลดคู่กัน: รอบรถกลับล้ม = ทั้งปฏิทินล้ม (ผ่าน catch ของ load) · รอบจัดสินค้าล้มแบบติดตั้ง = แค่แถบเตือน
  assert.match(dialog, /Promise\.all\(\[\s*loadRoundsBetween\(supabase, from, to, 'return'\),\s*loadPickingRounds\(from, to\),?\s*\]\)/);
  assert.match(dialog, /const editKind: RoundKind = pickingProblem \? 'return' : kind;/);
  assert.match(dialog, /\{canEdit && pickingProblem && !loadProblem && \(\s*<div className="rr-warn" role="status">/, 'แถบเตือนให้รัน SQL เห็นเฉพาะคลังสินค้า (ผู้ดูอย่างเดียวทำอะไรไม่ได้)');
  // ทุกคำสั่งเขียนจับชนิดรอบไว้ตั้งแต่ตอนกดปุ่ม (which) แล้วส่งให้ชั้นข้อมูลเป็นพารามิเตอร์ท้าย
  const writes = [...dialog.matchAll(/\b(addRound|updateRound|deleteRound)\(supabase,([^;]*);/g)];
  assert.equal(writes.length, 4);
  for (const [, name, args] of writes) assert.match(args, /,\s*which\)\s*$/, `${name}(…) ต้องส่งชนิดรอบ which เป็นอาร์กิวเมนต์ท้าย: ${args.trim()}`);
  assert.equal((dialog.match(/const which = editKind;/g) ?? []).length, 4, 'ทั้ง 4 คำสั่งเก็บชนิดไว้ตอนกดปุ่ม (ไม่อ่าน editKind ตอนส่ง)');
});

test('ป๊อปอัปแจ้งเตือนตอนเข้าเว็บแจ้งตามชนิดรอบ (ผู้ใช้สั่ง 2026-12-09): useReturnRoundNotice โหลดทุกชนิดผ่าน loadAllRoundsOn ครั้งเดียว (ล้มแยกรายชนิด) แล้วส่งให้ noticeFromRows · ไม่เรียก loadRoundOn ตรง ๆ และไม่ฮาร์ดโค้ดชนิดรอบ', () => {
  const hook = code['useReturnRoundNotice.ts'];
  const calls = [...hook.matchAll(/loadAllRoundsOn\(([^)]*)\)/g)];
  assert.equal(calls.length, 1, 'โหลดครั้งเดียวต่อรอบเช็ก (ชนิดละ 1 คำขอเล็ก ๆ อยู่ใน loadAllRoundsOn)');
  assert.equal(calls[0][1].replace(/\s+/g, ''), 'supabase,today', `ส่ง (client, วันที่เวลาไทย): ${calls[0][1]}`);
  assert.ok(!/\bloadRoundOn\(/.test(hook), 'ห้ามเรียก loadRoundOn รายชนิดเอง — จะเลี่ยงด่านกันล้มแยกรายชนิด (picking_rounds ที่ยังไม่ถูกสร้างจะทำให้ป๊อปอัปรอบรถกลับที่ใช้งานอยู่เงียบไป)');
  assert.ok(!/\bPromise\.all\(/.test(hook), 'ห้าม Promise.all ในตัวฮุก — ชนิดหนึ่งล้มแล้วอีกชนิดต้องยังแจ้งได้');
  assert.match(hook, /const \{ rows, failures \} = await loadAllRoundsOn\(supabase, today\);/);
  assert.match(hook, /const found = noticeFromRows\(rows, today\);\s*if \(found\) setNotice\(found\);/, 'ส่งผลทุกชนิดให้ noticeFromRows ตัดสินครั้งเดียว (ได้ทั้งชนิดเดียวและทั้งสองชนิด)');
  assert.match(hook, /for \(const kind of Object\.keys\(failures\) as RoundKind\[\]\) \{\s*console\.warn\(`[^`]*\$\{ROUND_LABELS\[kind\]\}[^`]*`, failures\[kind\]\);/, 'ชนิดที่ล้ม = เตือนใน console ต่อชนิด แล้วแจ้งชนิดที่เหลือตามปกติ (ไม่ขึ้นข้อความผิดพลาดให้ผู้ใช้)');
  assert.ok(!/'(?:picking|return)'/.test(hook), 'ฮุกไม่รู้จักชนิดรอบเฉพาะเจาะจง — ชนิดที่มีมาจาก ROUND_KINDS ในชั้นตรรกะ/ข้อมูล');
  // ไม่ผูกกับ Realtime/polling เพิ่ม (กฎโควต้า) — เทสข้อ 1 ตรวจแล้ว · ที่นี่ล็อกว่ายังเช็กเฉพาะตอนเข้าเว็บ/วันเปลี่ยน
  assert.equal((hook.match(/\bloadAllRoundsOn\b/g) ?? []).length, 2, 'import 1 + เรียก 1 เท่านั้น');
});

test('ชั้นข้อมูล: ค่าเริ่มต้นชนิดรอบของ 5 ฟังก์ชันเดิมยังเป็น "return" (ผู้เรียกเดิมไม่ต้องแก้) · loadAllRoundsOn ใช้ Promise.allSettled วนตาม ROUND_TABLES ไม่ฮาร์ดโค้ดชนิด', () => {
  const data = code['returnRoundData.ts'];
  assert.equal((data.match(/round: RoundKind = 'return'/g) ?? []).length, 5, 'โหลดเดือน/โหลดวัน/เพิ่ม/แก้/ลบ — ชนิดเริ่มต้น = รอบรถกลับ');
  const fn = data.slice(data.indexOf('export async function loadAllRoundsOn'));
  assert.match(fn, /Promise\.allSettled\(kinds\.map\(kind => loadRoundOn\(client, date, kind\)\)\)/);
  assert.match(fn, /const kinds = Object\.keys\(ROUND_TABLES\) as RoundKind\[\];/);
  assert.ok(!/\bPromise\.all\(/.test(data), 'ชั้นข้อมูลไม่มี Promise.all (กันผลของชนิดหนึ่งลากอีกชนิดล้มตาม)');
});

test('ป๊อปอัปแจ้งเตือนดูอย่างเดียว (ทุกรหัสที่ได้รับแจ้ง): ReturnRoundHost ไม่ส่ง canEdit ให้ป๊อปอัป และไม่แยกชนิดรอบเอง (ตัดสินที่ฮุก/ชั้นตรรกะ)', () => {
  const host = code['ReturnRoundHost.tsx'];
  assert.ok(!/\bROUND_KINDS\b|\bpicking\b|'return'/.test(host), 'Host แค่ส่ง notice ต่อให้ป๊อปอัป');
  assert.match(host, /<ReturnRoundNotice\b[^>]*\bnotice=\{notice\}/, 'ส่งออบเจ็กต์แจ้งเตือน (มีรายการรอบหลายชนิด) ให้ป๊อปอัปทั้งก้อน');
});

test('ป๊อปอัปแจ้งเตือนไม่เด้งให้รหัสจัดซื้อ (ผู้ใช้สั่ง 2026-12-10): ฮุกออกก่อนถามข้อมูล/ฟัง visibilitychange + กันซ้ำที่ทางออก · ตัดสินที่ isNoticeProfile จุดเดียว', () => {
  const hook = code['useReturnRoundNotice.ts'];
  assert.match(hook, /import \{[^}]*\bisNoticeProfile\b[^}]*\} from '\.\/returnRounds';/, 'ใช้กฎจากชั้นตรรกะ (ที่มีเทสพฤติกรรม) ไม่เขียนเงื่อนไขรหัสซ้ำในฮุก');
  assert.ok(!/PURCHASING|WAREHOUSE|SALE_ADMIN|'(?:SRC|KKL|SSS)'/.test(hook), 'ฮุกไม่ฮาร์ดโค้ดชื่อรหัส — รายชื่อที่ยกเว้นอยู่ที่ NOTICE_EXCLUDED_PROFILES ที่เดียว');

  // (1) ต้นของ effect ต้องออกก่อนทุกอย่างที่ทำให้เกิดคำขอ/การฟังเหตุการณ์ → จัดซื้อไม่ยิงคำขอเปล่า ๆ และไม่มี listener ค้าง
  assert.equal((hook.match(/\buseEffect\(/g) ?? []).length, 1, 'ฮุกมี effect เดียว (ด่านอยู่ที่ต้น effect นั้น)');
  const effect = hook.slice(hook.indexOf('useEffect(() => {'));
  const guard = effect.indexOf('if (!isNoticeProfile(profileId)) return;');
  assert.ok(guard > 0, 'effect ต้องเริ่มด้วย if (!isNoticeProfile(profileId)) return;');
  for (const later of ['let alive = true;', 'const evaluate = async', 'void evaluate();', "addEventListener('visibilitychange'", 'loadAllRoundsOn(supabase']) {
    const at = effect.indexOf(later);
    assert.ok(at > guard, `ด่าน isNoticeProfile ต้องมาก่อน ${later}`);
  }
  assert.equal((hook.match(/\bisNoticeProfile\(/g) ?? []).length, 2, 'ใช้ 2 จุดพอดี: ต้น effect (ไม่ถามข้อมูล) + ทางออก (ไม่แสดงผล)');

  // (2) ทางออก: รหัสที่ไม่ได้รับแจ้งต้องไม่เห็นป๊อปอัปแม้ state จะค้าง
  assert.match(hook, /return \{[^}]*\bnotice: isNoticeProfile\(profileId\) \? notice : null\b[^}]*\};/, 'ค่า notice ที่ส่งกลับต้องผ่านด่าน isNoticeProfile');
  // ติ๊ก "ไม่ต้องแจ้งเตือนอีกวันนี้" ยังเป็นด่านถัดไปของรหัสที่ได้รับแจ้ง (ไม่ถูกด่านใหม่ทับ)
  assert.match(hook, /isNoticeOff\(browserStorage\(\), profileId, today\)/);
});

test('ตัดเฉพาะ "ป๊อปอัปแจ้งเตือน" ของจัดซื้อ: ปุ่มวงกลม/หน้าต่างปฏิทินยังเปิดได้ทุกรหัสรวมจัดซื้อ (ผู้ใช้ไม่ได้สั่งให้เอาปุ่มออก) · ไม่ผูกสิทธิ์ผ่านทางอื่น', () => {
  // ปุ่ม: HeroLinkRail วาดครบทุกปุ่มไม่มีเงื่อนไขตามรหัส
  const page = stripCode(read('pageAccess.tsx'));
  const rail = page.slice(page.indexOf('export function HeroLinkRail'), page.indexOf('export function PageNavRow'));
  assert.ok(rail.includes('onClick={openReturnRounds ?? undefined}'), 'ต้องหาตัวปุ่มปฏิทินเจอ (กันเทสผ่านเปล่า ๆ)');
  assert.ok(!/PURCHASING|authProfile|profileId/.test(rail), 'รางปุ่มบน Hero ต้องไม่มีเงื่อนไขตามรหัส');
  // หน้าต่าง: Host วาดหน้าต่างปฏิทินโดยไม่มีเงื่อนไขรหัส — ที่รับ profileId มาใช้กับฮุกแจ้งเตือนอย่างเดียว
  const host = code['ReturnRoundHost.tsx'];
  assert.match(host, /\{open && <ReturnRoundDialog\b/, 'หน้าต่างปฏิทินเปิดตาม state ของปุ่ม ไม่ขึ้นกับรหัส');
  assert.match(host, /<ReturnRoundContext\.Provider value=\{openDialog\}>/, 'ปุ่มได้ฟังก์ชันเปิดหน้าต่างเสมอ');
  assert.ok(!/PURCHASING|isNoticeProfile|NOTICE_EXCLUDED_PROFILES/.test(host), 'Host ไม่ตัดสินเรื่องรหัส — ตัดสินที่ฮุกเท่านั้น');
  assert.equal((host.match(/\bprofileId\b/g) ?? []).length, 3, 'profileId ใน Host: ประกาศในพร็อพ 1 + รับมา 1 + ส่งให้ฮุก 1 เท่านั้น (ไม่เอาไปเทียบรหัสเอง)');
  assert.match(host, /useReturnRoundNotice\(profileId\)/);
  // App.tsx: ไม่มีเงื่อนไขรหัสจัดซื้อผูกกับตัวครอบนี้เพิ่ม (canEdit ยังเป็นของ WAREHOUSE รหัสเดียว — เทสก่อนหน้าล็อกแล้ว)
  const app = stripCode(read('App.tsx'));
  assert.ok(!/ReturnRoundHost[^>]*PURCHASING|isNoticeProfile/.test(app), 'App.tsx ไม่ต้องรู้เรื่องรายชื่อที่ไม่ได้รับแจ้ง');
});

// ───────────────────────── 5-6) pageAccess.tsx ─────────────────────────

test('pageAccess.tsx ไม่ import หน้าต่างปฏิทิน/Supabase/CSS (heroLinks.test.mjs โหลดไฟล์นี้ใน vm เปล่า) — ส่งผ่าน ReturnRoundContext', () => {
  const page = stripCode(read('pageAccess.tsx'));
  const imports = [...page.matchAll(/^import [^;]*? from '([^']+)';/gm)].map(match => match[1]);
  assert.deepEqual([...new Set(imports)].sort(), ['react', 'react-dom']);
  assert.ok(!/^import\s+'/m.test(page), 'ห้าม side-effect import (เช่น CSS)');
  assert.match(page, /export const ReturnRoundContext = createContext<\(\(\) => void\) \| null>\(null\);/);
  assert.match(page, /<button\s+type="button"\s+className="hero-link"\s+onClick=\{openReturnRounds \?\? undefined\}/, 'ปุ่มที่ 3 ต้องเป็น <button> (heroLinks.test.mjs นับ <a> = 2)');
});

test('ไม่เพิ่ม PageId / ปุ่มเมนู / แถว app_page_settings ใหม่ให้ตารางรอบรถ (เป็นหน้าต่างซ้อนบนหน้าเดิม ไม่ใช่หน้า)', () => {
  const page = stripCode(read('pageAccess.tsx'));
  const union = page.slice(page.indexOf('export type PageId'), page.indexOf(';', page.indexOf('export type PageId')));
  assert.ok(!/return|round|รอบรถ/i.test(union), union);
  const nav = page.slice(page.indexOf('export const PAGE_NAV'), page.indexOf('\n];', page.indexOf('export const PAGE_NAV')));
  assert.ok(!/return|round|รอบรถ/i.test(nav));
  assert.ok(!/currentPage === 'return/i.test(stripCode(read('App.tsx'))));
  const sql = stripCss(read('return-round-setup.sql').replace(/--.*$/gm, ''));
  assert.ok(!/app_page_settings/.test(sql), 'ไม่แตะตารางตั้งค่าเปิด/ปิดหน้า');
});

// ───────────────────────── 7) CSS ─────────────────────────

test('ReturnRound.css: ทุกกฎขึ้นต้น .rr- (ไม่หลุดไปกระทบหน้าอื่น) · ไม่มี @page · ไม่แตะ CSS ป้ายราคา FROZEN · ซ่อนตอนพิมพ์', () => {
  const css = read('ReturnRound.css');
  const selectors = selectorsOf(css);
  assert.ok(selectors.length > 60, `ต้องอ่านกฎได้ครบ (ได้ ${selectors.length})`);
  const leaked = selectors.filter(selector => !/^\.rr-/.test(selector) && !/^(from|to|\d+(\.\d+)?%)$/.test(selector)); // from/to/% = ขั้นของ @keyframes
  assert.deepEqual(leaked, [], `ตัวเลือกที่ไม่ขึ้นต้นด้วย .rr-: ${leaked.join(' | ')}`);
  const plain = stripCss(css);
  // ชื่อ @keyframes เป็น global ทั้งแอป — ต้องขึ้นต้น rr- ไม่งั้นไปทับ/ถูกทับโดย keyframes ชื่อเดียวกันใน App.css
  const frames = [...plain.matchAll(/@keyframes\s+([\w-]+)/g)].map(match => match[1]);
  assert.deepEqual(frames.filter(name => !name.startsWith('rr-')), [], `keyframes ที่ไม่ขึ้นต้น rr-: ${frames.join(', ')}`);
  assert.ok(!/@page/.test(plain), '@page ในเอกสารหลักไปทับการพิมพ์ของหน้าป้ายราคา');
  assert.ok(!/\.lbl-|\.label-print|\.print-only/.test(plain));
  assert.match(plain, /@media print\s*\{\s*\.rr-dialog,\s*\.rr-notice\s*\{\s*display:\s*none\s*!important/);
});

test('ReturnRound.css: dialog ต้องตั้ง margin: auto เอง (App.css `* { margin: 0 }` ทับค่าเริ่มต้นของเบราว์เซอร์ → ไม่งั้นหน้าต่างไปติดมุมซ้ายบน)', () => {
  const plain = stripCss(read('ReturnRound.css'));
  const rule = plain.match(/\.rr-dialog,\s*\.rr-notice\s*\{([^}]*)\}/);
  assert.ok(rule, 'ต้องมีกฎร่วมของ .rr-dialog และ .rr-notice');
  assert.match(rule[1], /margin:\s*auto/);
  assert.match(plain, /\.rr-dialog\s*\{[^}]*container-type:\s*inline-size/, 'ช่องวันบนมือถือใช้ container query ตามความกว้างหน้าต่าง');
});

test('ReturnRound.css: ✕ ปิดแผงแก้ไขในป๊อปโอเวอร์ แตะง่ายบนมือถือ — สูงและกว้าง ≥ 32px เท่าปุ่มอื่นในแผง (เดิม ~20px ตรวจเจอจากเทสเบราว์เซอร์ที่ 390/360px)', () => {
  const plain = stripCss(read('ReturnRound.css'));
  const rule = plain.match(/\n\.rr-x2\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.ok(rule, 'ต้องมีกฎ .rr-x2');
  assert.ok(Number(rule.match(/\bheight:\s*(\d+)px/)?.[1]) >= 32, `สูงต้อง ≥ 32px: ${rule}`);
  assert.ok(Number(rule.match(/\bmin-width:\s*(\d+)px/)?.[1]) >= 32, `กว้างต้อง ≥ 32px: ${rule}`);
});

// ───────────────────────── 8) มือถือ: แถบผู้ใช้ไม่ทับรางปุ่ม ─────────────────────────

test('มือถือ: ความกว้างสูงสุดของแถบผู้ใช้ต้องเว้นที่ให้รางปุ่มวงกลมตามจำนวนปุ่มจริง (เพิ่ม/ลดปุ่มบนราง = ต้องแก้เลขใน App.css)', () => {
  const css = stripCss(read('App.css'));
  const page = stripCode(read('pageAccess.tsx'));

  // จำนวนปุ่มบนราง = ลิงก์ภายนอก + ปุ่ม <button className="hero-link">
  const links = page.slice(page.indexOf('export const EXTERNAL_LINKS'), page.indexOf('];', page.indexOf('export const EXTERNAL_LINKS')));
  const count = (links.match(/\{ id: '/g) ?? []).length + (page.match(/<button\s+type="button"\s+className="hero-link"/g) ?? []).length;
  assert.equal(count, 3, 'ฟีเจอร์นี้ออกแบบสำหรับ 3 ปุ่ม — ถ้าจำนวนเปลี่ยน ให้ตรวจเลข 148/168 ใน App.css แล้วแก้เทสนี้');

  const base = css.match(/\n\.hero-links\s*\{([^}]*)\}/)?.[1] ?? '';
  const gap = Number(base.match(/gap:\s*(\d+)px/)?.[1]);
  const link = css.match(/\n\.hero-link\s*\{([^}]*)\}/)?.[1] ?? '';
  const size = Number(link.match(/min-width:\s*(\d+)px/)?.[1]);
  assert.equal(Number(link.match(/\bheight:\s*(\d+)px/)?.[1]), size, 'ปุ่มต้องเป็นวงกลม (สูง = min-width)');
  const phoneRail = mediaBlocks(css, '@media (max-width: 768px)').map(block => block.match(/\.hero-links\s*\{([^}]*)\}/)?.[1]).find(Boolean) ?? '';
  assert.match(phoneRail, /flex-direction:\s*row/, 'บนมือถือรางเรียงแนวนอน');
  const left = Number(phoneRail.match(/left:\s*(\d+)px/)?.[1]);
  assert.ok(gap > 0 && size > 0 && left > 0, JSON.stringify({ gap, size, left }));
  const railRight = left + count * size + (count - 1) * gap;

  const compact = mediaBlocks(css, '@media (max-width: 480px)').find(block => block.includes('.app-container > .app-userbar {'));
  assert.ok(compact, 'ต้องมีกฎแถบผู้ใช้สำหรับจอ ≤ 480px');
  const bar = compact.match(/\.app-container > \.app-userbar\s*\{([^}]*)\}/)[1];
  const right = Number(bar.match(/\bright:\s*(\d+)px/)?.[1]);
  const reserved = Number(bar.match(/max-width:\s*calc\(100%\s*-\s*(\d+)px\)/)?.[1]);
  assert.ok(Number.isFinite(right) && Number.isFinite(reserved), bar);
  const MIN_GAP = 8;
  assert.ok(reserved >= railRight + right + MIN_GAP, `max-width ต้องกันที่ ≥ ${railRight} (ปลายราง) + ${right} (ขอบขวา) + ${MIN_GAP} = ${railRight + right + MIN_GAP}px แต่เป็น ${reserved}px`);
  assert.ok(reserved <= railRight + right + 24, 'กันที่เกินจำเป็นมาก ชื่อจะถูกตัดโดยไม่จำเป็น');
  assert.match(bar, /max-width:\s*calc\(100%/, 'ใช้ % ไม่ใช่ vw (แถบเป็น position: fixed — vw รวม scrollbar)');
  assert.ok(480 <= 768, 'กฎแถบผู้ใช้ต้องใช้เฉพาะตอนรางเรียงแนวนอนแล้ว');
});

test('มือถือ: กฎแถบผู้ใช้สโคปเฉพาะ .app-container > .app-userbar (หน้า System Admin ใช้ class เดียวกันแต่ไม่มีรางปุ่ม) และปุ่มออกจากระบบยังมีข้อความใน DOM', () => {
  const css = stripCss(read('App.css'));
  const compact = mediaBlocks(css, '@media (max-width: 480px)').find(block => block.includes('.app-container > .app-userbar {'));
  const selectors = selectorsOf(compact);
  assert.ok(selectors.length >= 5, selectors.join(' | '));
  const stray = selectors.filter(selector => !selector.startsWith('.app-container > .app-userbar'));
  assert.deepEqual(stray, [], `ต้องไม่แตะแถบผู้ใช้ของหน้าอื่น: ${stray.join(' | ')}`);

  const logout = [...compact.matchAll(/\.app-container > \.app-userbar > \.app-userbar-logout\s*\{([^}]*)\}/g)].map(match => match[1]).find(body => body.includes('text-indent')) ?? '';
  assert.ok(logout, 'ต้องมีกฎที่ซ่อนข้อความปุ่มออกจากระบบด้วย text-indent');
  assert.match(logout, /text-indent:\s*100%/, 'ดันข้อความออกนอกกรอบ ไม่ใช้ display:none/font-size:0 (บาง screen reader ข้ามข้อความพวกนั้น)');
  assert.ok(!/display:\s*none|font-size:\s*0\b|visibility:\s*hidden/.test(logout), logout);
  assert.match(logout, /overflow:\s*hidden/);
  const icon = compact.match(/\.app-userbar-logout::before\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.match(icon, /background:\s*currentColor/, 'สีไอคอนตามปุ่ม (hover แล้วเปลี่ยนเป็นสีขาวเอง)');
  assert.match(icon, /-webkit-mask:/);
  assert.match(icon, /\bmask:/);
  assert.match(compact, /@media \(forced-colors: active\)/, 'โหมดสีบังคับ: ไอคอนแบบ mask ต้องมีสีระบบกำกับ ไม่งั้นมองไม่เห็น');
  // ปุ่มจริงใน App.tsx ยังมี title + ข้อความ "ออกจากระบบ" (ชื่อที่เข้าถึงได้)
  assert.match(read('App.tsx'), /<button className="app-userbar-logout" onClick=\{handleLogout\} title="ออกจากระบบ">ออกจากระบบ<\/button>/);
});

// ───────────────────────── 9) สคริปต์เทส + เอกสาร ─────────────────────────

test('package.json: test:return-round รันครบทุกไฟล์เทสของฟีเจอร์ (ไฟล์ใหม่ที่ชื่อ return-round*/returnRound* ห้ามตกหล่น) และยังมี test:hero-links', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.ok(scripts['test:return-round'], 'ต้องมี script test:return-round');
  assert.ok(scripts['test:hero-links']);
  const files = readdirSync(path('.')).filter(name => /^(return-round|returnRound).*\.test\.mjs$/.test(name));
  assert.ok(files.length >= 4, files.join(', '));
  for (const name of files) assert.ok(scripts['test:return-round'].includes(name), `test:return-round ไม่ได้รัน ${name}`);
});

test('เอกสาร: docs/return-round.md มีอยู่และอ้างถึง SQL/สคริปต์เทส/สิทธิ์คลังสินค้า · CLAUDE.md และ AGENTS.md ชี้มาที่เอกสารนี้', () => {
  assert.ok(existsSync(path('docs/return-round.md')), 'ต้องมี docs/return-round.md');
  const doc = read('docs/return-round.md');
  for (const word of ['return-round-setup.sql', 'test:return-round', 'WAREHOUSE', 'return_rounds', 'picking_rounds', 'รอบจัดสินค้า', 'ตารางจัดสินค้า + รอบรถกลับ']) assert.ok(doc.includes(word), `docs/return-round.md ไม่มี "${word}"`);
  assert.ok(read('CLAUDE.md').includes('docs/return-round.md'));
  assert.ok(read('AGENTS.md').includes('return-round-setup.sql'));
  // ตารางที่สอง (รอบจัดสินค้า) ต้องถึงมือคนที่มาแก้ทีหลัง — ไม่งั้นจะนึกว่ามีตารางเดียว แล้วรัน SQL ฉบับเก่า/ลืมรันซ้ำ
  for (const name of ['CLAUDE.md', 'AGENTS.md']) assert.ok(read(name).includes('picking_rounds'), `${name} ไม่มี picking_rounds`);
  assert.ok(read('CONTEXT.md').includes('รอบจัดสินค้า'), 'CONTEXT.md ต้องนิยามคำว่า "รอบจัดสินค้า" ไว้ (แยกจาก "รอบรถกลับ" และ "รอบส่งสินค้า" ของ BackOrder)');
});
