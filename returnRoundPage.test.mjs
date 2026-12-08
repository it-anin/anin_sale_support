import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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
  assert.match(notice, /วันนี้มีรอบรถกลับ/);
  // ถ้อยคำหัวข้อ/คำอธิบายผู้ใช้แก้เองบน GitHub ได้ (เคยแก้ใน c448811 แล้วเทสที่ล็อกถ้อยคำเดิมแดงบน master) →
  // ล็อกแค่ว่า "ยังบอกเรื่องรอบรถกลับวันนี้" + หัวข้อ/คำอธิบายผูกกับ dialog ให้โปรแกรมอ่านหน้าจอ ไม่ล็อกตัวอักษร
  assert.match(notice, /aria-labelledby=\{titleId\}/);
  assert.match(notice, /aria-describedby=\{descId\}/);
  assert.match(notice, /<h2 [^>]*id=\{titleId\}>[^<]+<\/h2>/, 'หัวข้อป๊อปอัปต้องมีข้อความและผูก aria-labelledby');
  assert.match(notice, /<div [^>]*id=\{descId\}>[^<]+<\/div>/, 'คำอธิบายป๊อปอัปต้องมีข้อความและผูก aria-describedby');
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
  for (const word of ['return-round-setup.sql', 'test:return-round', 'WAREHOUSE', 'return_rounds']) assert.ok(doc.includes(word), `docs/return-round.md ไม่มี "${word}"`);
  assert.ok(read('CLAUDE.md').includes('docs/return-round.md'));
  assert.ok(read('AGENTS.md').includes('return-round-setup.sql'));
});
