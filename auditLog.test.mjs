import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformWithEsbuild } from 'vite';

const corePath = fileURLToPath(new URL('./auditLogCore.ts', import.meta.url));
const { code } = await transformWithEsbuild(readFileSync(corePath, 'utf8'), corePath, { loader: 'ts' });
const core = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

function memStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
  };
}

test('getOrCreateDeviceId generates valid persistent DEV-* id and replaces corrupted values', () => {
  const storage = memStorage();
  const id1 = core.getOrCreateDeviceId(storage);
  assert.match(id1, /^DEV-[A-Z0-9]{8}$/);
  assert.equal(core.getOrCreateDeviceId(storage), id1);

  storage.setItem(core.DEVICE_ID_STORAGE_KEY, 'not-valid');
  const id2 = core.getOrCreateDeviceId(storage);
  assert.match(id2, /^DEV-[A-Z0-9]{8}$/);
  assert.notEqual(id2, 'not-valid');
});

test('detectDeviceInfo identifies Windows/macOS/Android/iOS and major browsers cleanly', () => {
  assert.equal(
    core.detectDeviceInfo('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0'),
    'Windows · Edge',
  );
  assert.equal(
    core.detectDeviceInfo('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36'),
    'Windows · Chrome',
  );
  assert.equal(
    core.detectDeviceInfo('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15'),
    'macOS · Safari',
  );
  assert.equal(
    core.detectDeviceInfo('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'),
    'iOS · Safari',
  );
  assert.equal(
    core.detectDeviceInfo('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36'),
    'Android · Chrome',
  );
});

test('shouldLogSessionStart deduplicates F5 reloads within same Thailand day and fires on profile switch or next Thailand day', () => {
  const session = memStorage();
  const day1 = new Date('2026-12-07T02:00:00Z'); // 09:00 Asia/Bangkok Dec 7
  const day1Later = new Date('2026-12-07T16:30:00Z'); // 23:30 Asia/Bangkok Dec 7
  const day2Early = new Date('2026-12-07T17:05:00Z'); // 00:05 Asia/Bangkok Dec 8

  assert.equal(core.shouldLogSessionStart('SRC', session, day1), true);
  core.markSessionStarted('SRC', session, day1);

  // Same tab + same Thailand day → do NOT log duplicate session_start
  assert.equal(core.shouldLogSessionStart('SRC', session, day1Later), false);
  // Different profile → log
  assert.equal(core.shouldLogSessionStart('KKL', session, day1Later), true);
  // Next Thailand day → log
  assert.equal(core.shouldLogSessionStart('SRC', session, day2Early), true);

  core.clearSessionMarker(session);
  assert.equal(core.shouldLogSessionStart('SRC', session, day1), true);
});

test('System Admin sessionStorage loader respects expiry and clears expired tokens', () => {
  const session = memStorage();
  const nowMs = Date.parse('2026-12-07T08:00:00Z');
  core.saveSystemAdminSession({ token: 'tok123', expiresAt: '2026-12-07T20:00:00Z' }, session);
  assert.deepEqual(core.loadSystemAdminSession(session, nowMs), {
    token: 'tok123',
    expiresAt: '2026-12-07T20:00:00Z',
  });

  // Expired token returns null and clears storage
  const afterExpiry = Date.parse('2026-12-07T20:00:01Z');
  assert.equal(core.loadSystemAdminSession(session, afterExpiry), null);
  assert.equal(session.getItem(core.SYSADMIN_SESSION_STORAGE_KEY), null);
});

test('buildAuditCsv outputs UTF-8 BOM, Thai headers, proper quoting, and neutralizes Excel formula injection', () => {
  const csv = core.buildAuditCsv([
    {
      id: 1,
      created_at: '2026-12-07T01:30:00Z',
      profile_id: 'SALE_ADMIN',
      event_type: 'create',
      page: 'salesupport',
      summary: '=SUM(A1:A2), "ทดสอบ"',
      ip_address: '203.0.113.10',
      device_id: 'DEV-ABCD1234',
      device_info: 'Windows · Chrome',
      device_label: 'เคาน์เตอร์ 1',
    },
  ]);

  assert.equal(csv.startsWith('\uFEFF'), true);
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^วัน-เวลา \(ไทย\),รหัสโปรไฟล์,ประเภทเหตุการณ์/);
  assert.match(lines[1], /Sale Admin/);
  assert.match(lines[1], /เพิ่มข้อมูล/);
  assert.match(lines[1], /"'=SUM\(A1:A2\), ""ทดสอบ"""/);
  assert.match(lines[1], /เคาน์เตอร์ 1/);
});

test('compactSummary normalizes whitespace, joins non-empty parts, and truncates safely', () => {
  assert.equal(core.compactSummary(['สร้าง Order', 'SKU 100234', null, '  จำนวน   5  ']), 'สร้าง Order · SKU 100234 · จำนวน 5');
  const longText = core.compactSummary(['ก'.repeat(400)], 50);
  assert.equal(longText.length, 50);
  assert.equal(longText.endsWith('…'), true);
});
