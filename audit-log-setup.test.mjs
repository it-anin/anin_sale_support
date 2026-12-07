import { PGlite } from '@electric-sql/pglite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('.', import.meta.url));
const setupSql = readFileSync(root + 'audit-log-setup.sql', 'utf8');

async function createTestDb() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
  `);
  await db.exec(setupSql);
  return db;
}

test('Audit Log SQL: RLS lockdown, IP extraction, System Admin auth, dashboard, labels, export, and 30-day prune', { timeout: 60_000 }, async () => {
  const db = await createTestDb();
  try {
    const scalar = async (sql, params) => Object.values((await db.query(sql, params)).rows[0])[0];
    const asRole = async (name, fn) => {
      await db.exec(`set role ${name}`);
      try {
        return await fn();
      } finally {
        await db.exec('reset role');
      }
    };

    // 1. Direct table access from anon/authenticated must be completely blocked
    for (const table of ['audit_logs', 'system_admin_config', 'system_admin_sessions', 'audit_device_labels']) {
      await asRole('anon', async () => {
        await assert.rejects(db.query(`select * from public.${table}`), /permission denied/);
        await assert.rejects(db.query(`delete from public.${table}`), /permission denied/);
      });
      await asRole('authenticated', async () => {
        await assert.rejects(db.query(`select * from public.${table}`), /permission denied/);
      });
    }

    // Internal functions must not be callable by anon
    assert.equal(await scalar("select has_function_privilege('anon', 'public.prune_expired_audit_logs()', 'EXECUTE')"), false);
    assert.equal(await scalar("select has_function_privilege('anon', 'public.set_system_admin_password(text)', 'EXECUTE')"), false);
    assert.equal(await scalar("select has_function_privilege('anon', 'public.audit_hash_password(text,text,integer)', 'EXECUTE')"), false);
    assert.equal(await scalar("select has_function_privilege('service_role', 'public.prune_expired_audit_logs()', 'EXECUTE')"), true);
    assert.equal(await scalar("select has_function_privilege('service_role', 'public.set_system_admin_password(text)', 'EXECUTE')"), true);

    // 2. write_audit_log extracts server-side IP from request.headers and blocks forged SYSTEM_ADMIN
    await asRole('anon', async () => {
      await db.query("select set_config('request.headers', $1, false)", [
        JSON.stringify({ 'cf-connecting-ip': '203.0.113.42', 'x-forwarded-for': '198.51.100.1, 10.0.0.1' }),
      ]);
      await db.query(
        'select public.write_audit_log($1, $2, $3, $4, $5, $6)',
        ['SRC', 'login', 'login', 'เข้าสู่ระบบด้วยรหัส SRC', 'DEV-SRC001', 'Windows · Chrome'],
      );
      await db.query("select set_config('request.headers', $1, false)", [
        JSON.stringify({ 'x-forwarded-for': '198.51.100.77, 10.0.0.2' }),
      ]);
      await db.query(
        'select public.write_audit_log($1, $2, $3, $4, $5, $6)',
        ['PURCHASING', 'create', 'salesupport', 'สร้าง Order SKU 100234 จำนวน 5 กล่อง', 'DEV-PUR001', 'Windows · Edge'],
      );
      await db.query(
        'select public.write_audit_log($1, $2, $3, $4, $5, $6)',
        ['KKL', 'print', 'pricetag', 'พิมพ์ป้ายราคา 12 รายการ', 'DEV-KKL001', 'macOS · Safari'],
      );

      // Cannot spoof SYSTEM_ADMIN via public write_audit_log
      await assert.rejects(
        db.query('select public.write_audit_log($1, $2, $3, $4)', ['SYSTEM_ADMIN', 'login', 'login', 'forged']),
        /invalid audit profile_id/,
      );
      // Rejects invalid event_type / empty summary
      await assert.rejects(
        db.query('select public.write_audit_log($1, $2, $3, $4)', ['SRC', 'bogus', 'pricetag', 'test']),
        /invalid audit event_type/,
      );
      await assert.rejects(
        db.query('select public.write_audit_log($1, $2, $3, $4)', ['SRC', 'create', 'pricetag', '   ']),
        /cannot be empty/,
      );
    });

    const rawLogs = (await db.query('select profile_id, event_type, ip_address, device_id from public.audit_logs order by id')).rows;
    assert.equal(rawLogs.length, 3);
    assert.equal(rawLogs[0].ip_address, '203.0.113.42');
    assert.equal(rawLogs[1].ip_address, '198.51.100.77');

    // 3. System Admin login rejects wrong password without storing attempted password
    const badLogin = await asRole('anon', () =>
      scalar('select public.system_admin_login($1, $2, $3)', ['wrong-secret-999', 'DEV-ADM001', 'Windows · Chrome']),
    );
    assert.equal(badLogin.ok, false);
    const failedRow = (await db.query("select * from public.audit_logs where event_type = 'login_failed'")).rows[0];
    assert.equal(failedRow.profile_id, 'SYSTEM_ADMIN');
    assert.ok(!failedRow.summary.includes('wrong-secret-999'));

    // 4. Custom password via set_system_admin_password works & default password stops working
    await asRole('service_role', () => db.query('select public.set_system_admin_password($1)', ['SuperSecure#2026']));
    const oldLogin = await asRole('anon', () =>
      scalar('select public.system_admin_login($1, $2, $3)', ['AninAdmin@2026', 'DEV-ADM001', 'Windows · Chrome']),
    );
    assert.equal(oldLogin.ok, false);

    // Re-running setup SQL MUST preserve custom password and existing logs
    await db.exec(setupSql);
    const goodLogin = await asRole('anon', () =>
      scalar('select public.system_admin_login($1, $2, $3)', ['SuperSecure#2026', 'DEV-ADM001', 'Windows · Chrome']),
    );
    assert.equal(goodLogin.ok, true);
    assert.equal(typeof goodLogin.token, 'string');
    assert.equal(goodLogin.token.length, 64);

    // Verify token works & invalid token is rejected
    assert.equal(await asRole('anon', () => scalar('select public.verify_system_admin_session($1)', [goodLogin.token])), true);
    assert.equal(await asRole('anon', () => scalar('select public.verify_system_admin_session($1)', ['invalid-token-12345678901234567890'])), false);

    // 5. Device label alias + dashboard query + filtering + summary
    const unauthDash = await asRole('anon', () => scalar('select public.get_audit_dashboard($1)', ['bad-token']));
    assert.equal(unauthDash.ok, false);
    assert.equal(unauthDash.error, 'unauthorized');

    const labelRes = await asRole('anon', () =>
      scalar('select public.set_audit_device_label($1, $2, $3, $4, $5)', [
        goodLogin.token, 'DEV-SRC001', 'เคาน์เตอร์ SRC 1', 'DEV-ADM001', 'Windows · Chrome',
      ]),
    );
    assert.equal(labelRes.ok, true);
    assert.equal(labelRes.label, 'เคาน์เตอร์ SRC 1');

    const dash = await asRole('anon', () =>
      scalar('select public.get_audit_dashboard($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [
        goodLogin.token, null, null, null, null, null, null, 50, 0, true,
      ]),
    );
    assert.equal(dash.ok, true);
    assert.equal(dash.profile_summary.length, 6);
    const srcSummary = dash.profile_summary.find(s => s.profile_id === 'SRC');
    assert.equal(srcSummary.last_device_id, 'DEV-SRC001');
    assert.equal(srcSummary.last_device_label, 'เคาน์เตอร์ SRC 1');
    assert.equal(srcSummary.today_count, 1);

    // Search matches device label alias even when summary does not contain the alias text
    const searchDash = await asRole('anon', () =>
      scalar('select public.get_audit_dashboard($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [
        goodLogin.token, 'SRC', null, null, null, null, 'เคาน์เตอร์ SRC', 50, 0, false,
      ]),
    );
    assert.equal(searchDash.ok, true);
    assert.equal(searchDash.total, 1);
    assert.equal(searchDash.profile_summary, null);
    assert.equal(searchDash.rows[0].profile_id, 'SRC');
    assert.equal(searchDash.rows[0].device_label, 'เคาน์เตอร์ SRC 1');

    // Clear device label removes alias
    const clearLabel = await asRole('anon', () =>
      scalar('select public.set_audit_device_label($1, $2, $3)', [goodLogin.token, 'DEV-SRC001', '']),
    );
    assert.equal(clearLabel.ok, true);
    assert.equal(clearLabel.label, null);

    // 6. Export logs returns matching rows and logs export event
    const exp = await asRole('anon', () =>
      scalar('select public.export_audit_logs($1, $2)', [goodLogin.token, 'PURCHASING']),
    );
    assert.equal(exp.ok, true);
    assert.equal(exp.count, 1);
    assert.equal(exp.truncated, false);
    assert.equal(exp.rows[0].profile_id, 'PURCHASING');

    // 7. log_system_admin_action records verified admin action
    const adminAct = await asRole('anon', () =>
      scalar('select public.log_system_admin_action($1, $2, $3, $4)', [
        goodLogin.token, 'admin_action', 'pricetag', 'สั่งอัปเดตข้อมูลป้ายราคาเร่งด่วน',
      ]),
    );
    assert.equal(adminAct, true);

    // 8. Prune deletes only logs older than 30 days and expired sessions
    await db.query(`
      insert into public.audit_logs (created_at, profile_id, event_type, page, summary)
      values
        (now() - interval '31 days', 'SRC', 'login', 'login', 'old log 31d'),
        (now() - interval '29 days', 'SRC', 'login', 'login', 'recent log 29d')
    `);
    await db.query(`
      insert into public.system_admin_sessions (token_hash, expires_at)
      values ('expired_hash', now() - interval '1 hour')
    `);

    const pruneRes = await asRole('service_role', () => scalar('select public.prune_expired_audit_logs()'));
    assert.equal(pruneRes.deleted_logs, 1);
    assert.equal(pruneRes.deleted_sessions, 1);
    assert.equal(await scalar("select count(*) from public.audit_logs where summary = 'old log 31d'"), 0);
    assert.equal(await scalar("select count(*) from public.audit_logs where summary = 'recent log 29d'"), 1);

    // 9. Logout revokes session token
    await asRole('anon', () => db.query('select public.system_admin_logout($1)', [goodLogin.token]));
    assert.equal(await asRole('anon', () => scalar('select public.verify_system_admin_session($1)', [goodLogin.token])), false);

    // 10. Brute force protection locks out after 10 failures in 15 minutes
    await asRole('anon', async () => {
      await db.query("select set_config('request.headers', $1, false)", [
        JSON.stringify({ 'cf-connecting-ip': '203.0.113.99' }),
      ]);
      for (let i = 0; i < 10; i++) {
        const res = await scalar('select public.system_admin_login($1)', ['nope']);
        assert.equal(res.ok, false);
      }
      // 11th attempt even with right password is rate-limited
      const blocked = await scalar('select public.system_admin_login($1)', ['SuperSecure#2026']);
      assert.equal(blocked.ok, false);
      assert.match(blocked.error, /หลายครั้งเกินไป/);
    });
  } finally {
    await db.close();
  }
});

test('Audit Log SQL defines monthly pg_cron retention on day 1 (0 0 1 * * UTC = 07:00 ICT)', () => {
  assert.match(setupSql, /audit-log-monthly-prune-30d/);
  assert.match(setupSql, /'0 0 1 \* \*'/);
  assert.doesNotMatch(setupSql, /alter publication supabase_realtime add table.*audit_logs/i);
});
