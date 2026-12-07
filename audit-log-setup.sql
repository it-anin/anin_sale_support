-- ============================================================
-- Audit Log & System Admin — ระบบบันทึกประวัติการใช้งาน + โปรไฟล์ System Admin
-- วิธีใช้: เปิด Supabase Dashboard → SQL Editor → แก้รหัสผ่านเริ่มต้นด้านล่าง → Run
-- รันซ้ำได้ปลอดภัย (idempotent) — ไม่ลบ Log เดิม ไม่ล้างชื่อเครื่อง และไม่ทับรหัสที่เปลี่ยนไปแล้ว
--
-- สิทธิ์ & ความปลอดภัย:
--   - ปิดสิทธิ์ SELECT/INSERT/UPDATE/DELETE โดยตรงจาก anon/authenticated ทุกตาราง
--   - หน้าเว็บเขียน Log ได้ทางเดียวผ่าน RPC write_audit_log() (SECURITY DEFINER, คืนค่า void)
--   - ดึง Public IP ฝั่ง Server จาก request.headers (cf-connecting-ip / x-real-ip / x-forwarded-for)
--   - อ่าน Log / Export / ตั้งชื่อเครื่อง ทำได้เฉพาะผ่าน RPC ที่ตรวจ session token ของ System Admin
--   - ไม่เปิด Realtime · ไม่ใช้ Edge Function · เก็บเฉพาะข้อความสรุป (ประหยัดโควต้า Supabase Free)
--
-- การลบ Log เก่าเกิน 30 วัน:
--   - ตั้ง pg_cron รันเดือนละ 1 ครั้ง ทุกวันที่ 1 ของเดือน เวลา 07:00 น. ไทย ('0 0 1 * *' UTC)
--   - ลบเฉพาะแถวที่เก่าเกิน 30 วัน และล้าง session token ที่หมดอายุแล้ว (ไม่รันทุกคืน)
--
-- เปลี่ยนรหัสผ่าน System Admin ภายหลังได้ทุกเมื่อใน Supabase SQL Editor:
--   select public.set_system_admin_password('รหัสผ่านใหม่ของคุณ');
-- ============================================================

-- ── 1. ตารางหลัก (Private — ห้าม anon/authenticated เข้าถึงโดยตรง) ──

create table if not exists public.system_admin_config (
  id            smallint primary key default 1 check (id = 1),
  password_hash text not null,
  updated_at    timestamptz not null default now()
);

create table if not exists public.system_admin_sessions (
  token_hash  text primary key,
  ip_address  text,
  device_id   text,
  device_info text,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);

create index if not exists system_admin_sessions_expires_at_idx
  on public.system_admin_sessions (expires_at);

create table if not exists public.audit_device_labels (
  device_id   text primary key,
  label       text not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  profile_id   text not null,
  event_type   text not null,
  page         text not null,
  summary      text not null,
  ip_address   text,
  device_id    text,
  device_info  text
);

create index if not exists audit_logs_created_at_idx
  on public.audit_logs (created_at desc);

create index if not exists audit_logs_profile_created_idx
  on public.audit_logs (profile_id, created_at desc);

alter table public.system_admin_config enable row level security;
alter table public.system_admin_sessions enable row level security;
alter table public.audit_device_labels enable row level security;
alter table public.audit_logs enable row level security;

revoke all on public.system_admin_config from public, anon, authenticated;
revoke all on public.system_admin_sessions from public, anon, authenticated;
revoke all on public.audit_device_labels from public, anon, authenticated;
revoke all on public.audit_logs from public, anon, authenticated;
revoke all on sequence public.audit_logs_id_seq from public, anon, authenticated;

-- ── 2. ฟังก์ชันช่วยภายใน (ใช้เฉพาะฝั่ง DB — ไม่เปิดให้ anon เรียกตรง) ──

-- แฮชรหัสผ่านด้วย salted iterated SHA-256 (ใช้ฟังก์ชันมาตรฐานของ PostgreSQL ไม่พึ่ง extension ภายนอก)
create or replace function public.audit_hash_password(
  p_password text,
  p_salt     text default null,
  p_rounds   integer default 2000
)
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  v_salt   text := coalesce(nullif(p_salt, ''), replace(gen_random_uuid()::text, '-', ''));
  v_rounds integer := greatest(1000, least(coalesce(p_rounds, 2000), 10000));
  v_pw     bytea := convert_to(coalesce(p_password, ''), 'UTF8');
  v_digest bytea := sha256(convert_to(v_salt || ':', 'UTF8') || v_pw);
  v_i      integer;
begin
  for v_i in 1..v_rounds loop
    v_digest := sha256(v_digest || v_pw);
  end loop;
  return 's256$' || v_rounds::text || '$' || v_salt || '$' || encode(v_digest, 'hex');
end;
$$;

revoke all on function public.audit_hash_password(text, text, integer) from public, anon, authenticated;

-- เทียบสตริงแบบคงที่ (constant-time) กัน timing side-channel
create or replace function public.audit_const_eq(p_a text, p_b text)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  v_a bytea := convert_to(coalesce(p_a, ''), 'UTF8');
  v_b bytea := convert_to(coalesce(p_b, ''), 'UTF8');
  v_len integer := octet_length(v_a);
  v_diff integer := 0;
  v_i integer;
begin
  if p_a is null or p_b is null or v_len <> octet_length(v_b) then
    return false;
  end if;
  for v_i in 0..(v_len - 1) loop
    v_diff := v_diff | (get_byte(v_a, v_i) # get_byte(v_b, v_i));
  end loop;
  return v_diff = 0;
end;
$$;

revoke all on function public.audit_const_eq(text, text) from public, anon, authenticated;

create or replace function public.audit_verify_password(p_password text, p_stored_hash text)
returns boolean
language plpgsql
stable
set search_path = public
as $$
declare
  v_parts  text[];
  v_rounds integer;
  v_salt   text;
  v_calc   text;
begin
  if p_password is null or p_stored_hash is null then
    return false;
  end if;
  v_parts := string_to_array(p_stored_hash, '$');
  if array_length(v_parts, 1) <> 4 or v_parts[1] <> 's256' then
    return false;
  end if;
  v_rounds := v_parts[2]::integer;
  v_salt := v_parts[3];
  v_calc := public.audit_hash_password(p_password, v_salt, v_rounds);
  return public.audit_const_eq(v_calc, p_stored_hash);
exception
  when others then
    return false;
end;
$$;

revoke all on function public.audit_verify_password(text, text) from public, anon, authenticated;

create or replace function public.audit_hash_token(p_token text)
returns text
language sql
immutable
set search_path = public
as $$
  select encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
$$;

revoke all on function public.audit_hash_token(text) from public, anon, authenticated;

-- อ่าน Public IP ของผู้เรียกฝั่ง Server จาก PostgREST request.headers
create or replace function public.audit_request_ip()
returns text
language plpgsql
stable
set search_path = public
as $$
declare
  v_raw     text;
  v_headers jsonb;
  v_ip      text;
begin
  v_raw := current_setting('request.headers', true);
  if v_raw is null or trim(v_raw) = '' then
    return null;
  end if;
  v_headers := v_raw::jsonb;
  v_ip := nullif(trim(coalesce(v_headers ->> 'cf-connecting-ip', '')), '');
  if v_ip is null then
    v_ip := nullif(trim(coalesce(v_headers ->> 'x-real-ip', '')), '');
  end if;
  if v_ip is null then
    v_ip := nullif(trim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), '');
  end if;
  if v_ip is null then
    return null;
  end if;
  return left(v_ip, 64);
exception
  when others then
    return null;
end;
$$;

revoke all on function public.audit_request_ip() from public, anon, authenticated;

create or replace function public.audit_assert_admin_session(p_token text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select
    p_token is not null
    and length(trim(p_token)) >= 32
    and exists (
      select 1
      from public.system_admin_sessions s
      where s.token_hash = public.audit_hash_token(trim(p_token))
        and s.expires_at > now()
    );
$$;

revoke all on function public.audit_assert_admin_session(text) from public, anon, authenticated;

-- ตั้ง/เปลี่ยนรหัสผ่าน System Admin (รันได้เฉพาะจาก SQL Editor / service_role เท่านั้น)
create or replace function public.set_system_admin_password(p_new_password text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pw text := coalesce(p_new_password, '');
begin
  if length(trim(v_pw)) < 6 then
    raise exception 'รหัสผ่าน System Admin ต้องมีอย่างน้อย 6 ตัวอักษร';
  end if;

  insert into public.system_admin_config (id, password_hash, updated_at)
  values (1, public.audit_hash_password(v_pw), now())
  on conflict (id) do update
    set password_hash = excluded.password_hash,
        updated_at = excluded.updated_at;

  -- ล้าง session เก่าทั้งหมดทันทีเมื่อเปลี่ยนรหัสผ่าน
  delete from public.system_admin_sessions;
end;
$$;

revoke all on function public.set_system_admin_password(text) from public, anon, authenticated;
grant execute on function public.set_system_admin_password(text) to service_role;

-- ตั้งรหัสผ่านเริ่มต้นเฉพาะครั้งแรกที่ยังไม่มีค่าในตาราง (รันซ้ำจะไม่ทับรหัสที่คุณเปลี่ยนไปแล้ว)
-- ⚠️ กรุณาเปลี่ยน 'AninAdmin@2026' เป็นรหัสผ่านที่คุณต้องการก่อนกด Run ครั้งแรก
do $$
begin
  if not exists (select 1 from public.system_admin_config where id = 1) then
    insert into public.system_admin_config (id, password_hash, updated_at)
    values (1, public.audit_hash_password('AninAdmin@2026'), now());
  end if;
end;
$$;

-- ── 3. RPC สำหรับหน้าเว็บเขียน Log (append-only, คืนค่า void เพื่อลด Egress) ──

create or replace function public.write_audit_log(
  p_profile_id  text,
  p_event_type  text,
  p_page        text,
  p_summary     text,
  p_device_id   text default null,
  p_device_info text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile text := upper(trim(coalesce(p_profile_id, '')));
  v_event   text := lower(trim(coalesce(p_event_type, '')));
  v_page    text := lower(trim(coalesce(p_page, '')));
  v_summary text := left(trim(coalesce(p_summary, '')), 300);
  v_dev_id  text := nullif(left(trim(coalesce(p_device_id, '')), 32), '');
  v_dev_inf text := nullif(left(trim(coalesce(p_device_info, '')), 80), '');
begin
  -- ห้าม anon ปลอม log ในนาม SYSTEM_ADMIN (SYSTEM_ADMIN บันทึกผ่าน RPC ที่ตรวจ token เท่านั้น)
  if v_profile not in ('SRC', 'KKL', 'SSS', 'SALE_ADMIN', 'WAREHOUSE', 'PURCHASING', 'GUEST') then
    raise exception 'invalid audit profile_id';
  end if;

  if v_event not in (
    'login', 'logout', 'session_start', 'login_failed',
    'admin_unlock', 'admin_unlock_failed',
    'create', 'update', 'delete', 'upload', 'print', 'export', 'admin_action'
  ) then
    raise exception 'invalid audit event_type';
  end if;

  if v_page not in (
    'login', 'pricetag', 'druglabel', 'editprice', 'stockcheck',
    'customerhistory', 'outbound', 'salesupport', 'pendingdocs', 'promotion'
  ) then
    raise exception 'invalid audit page';
  end if;

  if v_summary = '' then
    raise exception 'audit summary cannot be empty';
  end if;

  insert into public.audit_logs (
    profile_id, event_type, page, summary, ip_address, device_id, device_info
  ) values (
    v_profile, v_event, v_page, v_summary, public.audit_request_ip(), v_dev_id, v_dev_inf
  );
end;
$$;

revoke all on function public.write_audit_log(text, text, text, text, text, text) from public;
grant execute on function public.write_audit_log(text, text, text, text, text, text) to anon, authenticated;

-- ── 4. RPC สำหรับโปรไฟล์ System Admin (ล็อกอิน / ตรวจ session / ออกจากระบบ / ดูและ Export Log) ──

create or replace function public.system_admin_login(
  p_password    text,
  p_device_id   text default null,
  p_device_info text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ip          text := public.audit_request_ip();
  v_dev_id      text := nullif(left(trim(coalesce(p_device_id, '')), 32), '');
  v_dev_inf     text := nullif(left(trim(coalesce(p_device_info, '')), 80), '');
  v_stored_hash text;
  v_failed_cnt  integer;
  v_token       text;
  v_expires_at  timestamptz;
begin
  -- ป้องกันการเดารหัสผ่านรัว ๆ (เกิน 10 ครั้งใน 15 นาทีจาก IP หรือ Device เดียวกัน)
  select count(*)
  into v_failed_cnt
  from public.audit_logs
  where profile_id = 'SYSTEM_ADMIN'
    and event_type = 'login_failed'
    and created_at >= now() - interval '15 minutes'
    and (
      (v_ip is not null and ip_address = v_ip)
      or (v_ip is null and v_dev_id is not null and device_id = v_dev_id)
    );

  if v_failed_cnt >= 10 then
    return jsonb_build_object(
      'ok', false,
      'error', 'ลองใส่รหัสผ่านผิดหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่'
    );
  end if;

  select password_hash into v_stored_hash
  from public.system_admin_config
  where id = 1;

  if v_stored_hash is null then
    return jsonb_build_object('ok', false, 'error', 'ยังไม่ได้ตั้งค่ารหัสผ่าน System Admin ในฐานข้อมูล');
  end if;

  if not public.audit_verify_password(coalesce(p_password, ''), v_stored_hash) then
    -- ไม่เก็บรหัสผ่านที่ผู้ใช้พิมพ์เด็ดขาด
    insert into public.audit_logs (
      profile_id, event_type, page, summary, ip_address, device_id, device_info
    ) values (
      'SYSTEM_ADMIN', 'login_failed', 'login',
      'เข้าสู่ระบบ System Admin ไม่สำเร็จ (รหัสผ่านไม่ถูกต้อง)',
      v_ip, v_dev_id, v_dev_inf
    );
    return jsonb_build_object('ok', false, 'error', 'รหัสผ่านไม่ถูกต้อง');
  end if;

  -- ล้าง session เก่าที่หมดอายุแล้วเพื่อไม่ให้ตารางค้าง
  delete from public.system_admin_sessions where expires_at <= now();

  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_expires_at := now() + interval '12 hours';

  insert into public.system_admin_sessions (
    token_hash, ip_address, device_id, device_info, expires_at
  ) values (
    public.audit_hash_token(v_token), v_ip, v_dev_id, v_dev_inf, v_expires_at
  );

  insert into public.audit_logs (
    profile_id, event_type, page, summary, ip_address, device_id, device_info
  ) values (
    'SYSTEM_ADMIN', 'login', 'login', 'เข้าสู่ระบบ System Admin',
    v_ip, v_dev_id, v_dev_inf
  );

  return jsonb_build_object(
    'ok', true,
    'token', v_token,
    'expires_at', v_expires_at
  );
end;
$$;

revoke all on function public.system_admin_login(text, text, text) from public;
grant execute on function public.system_admin_login(text, text, text) to anon, authenticated;

create or replace function public.verify_system_admin_session(p_token text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select public.audit_assert_admin_session(p_token);
$$;

revoke all on function public.verify_system_admin_session(text) from public;
grant execute on function public.verify_system_admin_session(text) to anon, authenticated;

create or replace function public.system_admin_logout(
  p_token       text,
  p_device_id   text default null,
  p_device_info text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer := 0;
begin
  if p_token is null or trim(p_token) = '' then
    return;
  end if;

  delete from public.system_admin_sessions
  where token_hash = public.audit_hash_token(trim(p_token));
  get diagnostics v_deleted = row_count;

  if v_deleted > 0 then
    insert into public.audit_logs (
      profile_id, event_type, page, summary, ip_address, device_id, device_info
    ) values (
      'SYSTEM_ADMIN', 'logout', 'systemadmin', 'ออกจากระบบ System Admin',
      public.audit_request_ip(),
      nullif(left(trim(coalesce(p_device_id, '')), 32), ''),
      nullif(left(trim(coalesce(p_device_info, '')), 80), '')
    );
  end if;
end;
$$;

revoke all on function public.system_admin_logout(text, text, text) from public;
grant execute on function public.system_admin_logout(text, text, text) to anon, authenticated;

create or replace function public.log_system_admin_action(
  p_token       text,
  p_event_type  text,
  p_page        text,
  p_summary     text,
  p_device_id   text default null,
  p_device_info text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event   text := lower(trim(coalesce(p_event_type, '')));
  v_page    text := lower(trim(coalesce(p_page, '')));
  v_summary text := left(trim(coalesce(p_summary, '')), 300);
begin
  if not public.audit_assert_admin_session(p_token) then
    return false;
  end if;

  if v_event not in ('admin_action', 'export', 'update') then
    raise exception 'invalid system admin event_type';
  end if;

  if v_page not in ('systemadmin', 'pricetag', 'promotion') then
    raise exception 'invalid system admin page';
  end if;

  if v_summary = '' then
    raise exception 'audit summary cannot be empty';
  end if;

  insert into public.audit_logs (
    profile_id, event_type, page, summary, ip_address, device_id, device_info
  ) values (
    'SYSTEM_ADMIN', v_event, v_page, v_summary,
    public.audit_request_ip(),
    nullif(left(trim(coalesce(p_device_id, '')), 32), ''),
    nullif(left(trim(coalesce(p_device_info, '')), 80), '')
  );

  return true;
end;
$$;

revoke all on function public.log_system_admin_action(text, text, text, text, text, text) from public;
grant execute on function public.log_system_admin_action(text, text, text, text, text, text) to anon, authenticated;

-- ดึงหน้า Dashboard + ตาราง Log (แบ่งหน้า 50 แถว + แผงสรุป 6 รหัสเมื่อ p_include_summary = true)
create or replace function public.get_audit_dashboard(
  p_token           text,
  p_profile_id      text default null,
  p_event_type      text default null,
  p_page            text default null,
  p_date_from       date default null,
  p_date_to         date default null,
  p_search          text default null,
  p_limit           integer default 50,
  p_offset          integer default 0,
  p_include_summary boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile     text := nullif(upper(trim(coalesce(p_profile_id, ''))), '');
  v_event       text := nullif(lower(trim(coalesce(p_event_type, ''))), '');
  v_page        text := nullif(lower(trim(coalesce(p_page, ''))), '');
  v_search_raw  text := nullif(trim(coalesce(p_search, '')), '');
  v_search_pat  text;
  v_from_ts     timestamptz := case when p_date_from is not null then (p_date_from::timestamp at time zone 'Asia/Bangkok') else null end;
  v_to_ts       timestamptz := case when p_date_to is not null then ((p_date_to + 1)::timestamp at time zone 'Asia/Bangkok') else null end;
  v_limit       integer := greatest(1, least(coalesce(p_limit, 50), 100));
  v_offset      integer := greatest(0, coalesce(p_offset, 0));
  v_total       bigint := 0;
  v_rows        jsonb := '[]'::jsonb;
  v_summary     jsonb := null;
  v_labels      jsonb := null;
  v_today_start timestamptz := (date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok');
begin
  if not public.audit_assert_admin_session(p_token) then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;

  if v_search_raw is not null then
    v_search_pat := '%' || replace(replace(replace(v_search_raw, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  select count(*)
  into v_total
  from public.audit_logs l
  left join public.audit_device_labels dl on dl.device_id = l.device_id
  where (v_profile is null or l.profile_id = v_profile)
    and (v_event is null or l.event_type = v_event)
    and (v_page is null or l.page = v_page)
    and (v_from_ts is null or l.created_at >= v_from_ts)
    and (v_to_ts is null or l.created_at < v_to_ts)
    and (
      v_search_pat is null
      or l.summary ilike v_search_pat escape '\'
      or coalesce(l.ip_address, '') ilike v_search_pat escape '\'
      or coalesce(l.device_id, '') ilike v_search_pat escape '\'
      or coalesce(l.device_info, '') ilike v_search_pat escape '\'
      or coalesce(dl.label, '') ilike v_search_pat escape '\'
    );

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id desc), '[]'::jsonb)
  into v_rows
  from (
    select
      l.id,
      l.created_at,
      l.profile_id,
      l.event_type,
      l.page,
      l.summary,
      l.ip_address,
      l.device_id,
      l.device_info,
      dl.label as device_label
    from public.audit_logs l
    left join public.audit_device_labels dl on dl.device_id = l.device_id
    where (v_profile is null or l.profile_id = v_profile)
      and (v_event is null or l.event_type = v_event)
      and (v_page is null or l.page = v_page)
      and (v_from_ts is null or l.created_at >= v_from_ts)
      and (v_to_ts is null or l.created_at < v_to_ts)
      and (
        v_search_pat is null
        or l.summary ilike v_search_pat escape '\'
        or coalesce(l.ip_address, '') ilike v_search_pat escape '\'
        or coalesce(l.device_id, '') ilike v_search_pat escape '\'
        or coalesce(l.device_info, '') ilike v_search_pat escape '\'
        or coalesce(dl.label, '') ilike v_search_pat escape '\'
      )
    order by l.created_at desc, l.id desc
    limit v_limit offset v_offset
  ) t;

  if coalesce(p_include_summary, true) then
    select coalesce(jsonb_agg(to_jsonb(s) order by s.ord), '[]'::jsonb)
    into v_summary
    from (
      select
        p.ord,
        p.profile_id,
        latest.created_at as last_seen_at,
        latest.event_type as last_event_type,
        latest.page as last_page,
        latest.ip_address as last_ip,
        latest.device_id as last_device_id,
        dl.label as last_device_label,
        latest.device_info as last_device_info,
        coalesce((
          select count(*)::integer
          from public.audit_logs tc
          where tc.profile_id = p.profile_id
            and tc.created_at >= v_today_start
        ), 0) as today_count
      from (
        values
          (1, 'SRC'),
          (2, 'KKL'),
          (3, 'SSS'),
          (4, 'SALE_ADMIN'),
          (5, 'WAREHOUSE'),
          (6, 'PURCHASING')
      ) as p(ord, profile_id)
      left join lateral (
        select l2.created_at, l2.event_type, l2.page, l2.ip_address, l2.device_id, l2.device_info
        from public.audit_logs l2
        where l2.profile_id = p.profile_id
        order by l2.created_at desc, l2.id desc
        limit 1
      ) latest on true
      left join public.audit_device_labels dl on dl.device_id = latest.device_id
    ) s;

    select coalesce(jsonb_agg(to_jsonb(d) order by d.updated_at desc), '[]'::jsonb)
    into v_labels
    from (
      select device_id, label, updated_at
      from public.audit_device_labels
    ) d;
  end if;

  return jsonb_build_object(
    'ok', true,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'has_more', (v_offset + v_limit) < v_total,
    'rows', v_rows,
    'profile_summary', v_summary,
    'device_labels', v_labels
  );
end;
$$;

revoke all on function public.get_audit_dashboard(text, text, text, text, date, date, text, integer, integer, boolean) from public;
grant execute on function public.get_audit_dashboard(text, text, text, text, date, date, text, integer, integer, boolean) to anon, authenticated;

-- ส่งออก Log ตามตัวกรอง (จำกัดไม่เกิน 5,000 แถว/ครั้ง เพื่อคุม Egress ของ Supabase Free)
create or replace function public.export_audit_logs(
  p_token       text,
  p_profile_id  text default null,
  p_event_type  text default null,
  p_page        text default null,
  p_date_from   date default null,
  p_date_to     date default null,
  p_search      text default null,
  p_device_id   text default null,
  p_device_info text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile    text := nullif(upper(trim(coalesce(p_profile_id, ''))), '');
  v_event      text := nullif(lower(trim(coalesce(p_event_type, ''))), '');
  v_page       text := nullif(lower(trim(coalesce(p_page, ''))), '');
  v_search_raw text := nullif(trim(coalesce(p_search, '')), '');
  v_search_pat text;
  v_from_ts    timestamptz := case when p_date_from is not null then (p_date_from::timestamp at time zone 'Asia/Bangkok') else null end;
  v_to_ts      timestamptz := case when p_date_to is not null then ((p_date_to + 1)::timestamp at time zone 'Asia/Bangkok') else null end;
  v_rows       jsonb := '[]'::jsonb;
  v_raw_count  integer := 0;
  v_truncated  boolean := false;
  v_export_cnt integer := 0;
begin
  if not public.audit_assert_admin_session(p_token) then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;

  if v_search_raw is not null then
    v_search_pat := '%' || replace(replace(replace(v_search_raw, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with matched as (
    select
      l.id,
      l.created_at,
      l.profile_id,
      l.event_type,
      l.page,
      l.summary,
      l.ip_address,
      l.device_id,
      l.device_info,
      dl.label as device_label
    from public.audit_logs l
    left join public.audit_device_labels dl on dl.device_id = l.device_id
    where (v_profile is null or l.profile_id = v_profile)
      and (v_event is null or l.event_type = v_event)
      and (v_page is null or l.page = v_page)
      and (v_from_ts is null or l.created_at >= v_from_ts)
      and (v_to_ts is null or l.created_at < v_to_ts)
      and (
        v_search_pat is null
        or l.summary ilike v_search_pat escape '\'
        or coalesce(l.ip_address, '') ilike v_search_pat escape '\'
        or coalesce(l.device_id, '') ilike v_search_pat escape '\'
        or coalesce(l.device_info, '') ilike v_search_pat escape '\'
        or coalesce(dl.label, '') ilike v_search_pat escape '\'
      )
    order by l.created_at desc, l.id desc
    limit 5001
  ),
  capped as (
    select * from matched limit 5000
  )
  select
    (select count(*)::integer from matched),
    coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc, c.id desc) from capped c), '[]'::jsonb)
  into v_raw_count, v_rows;

  v_truncated := v_raw_count > 5000;
  v_export_cnt := least(v_raw_count, 5000);

  insert into public.audit_logs (
    profile_id, event_type, page, summary, ip_address, device_id, device_info
  ) values (
    'SYSTEM_ADMIN',
    'export',
    'systemadmin',
    'ส่งออก Audit Log CSV ' || v_export_cnt::text || ' รายการ' ||
      case when v_profile is not null then ' (รหัส ' || v_profile || ')' else '' end,
    public.audit_request_ip(),
    nullif(left(trim(coalesce(p_device_id, '')), 32), ''),
    nullif(left(trim(coalesce(p_device_info, '')), 80), '')
  );

  return jsonb_build_object(
    'ok', true,
    'count', v_export_cnt,
    'truncated', v_truncated,
    'rows', v_rows
  );
end;
$$;

revoke all on function public.export_audit_logs(text, text, text, text, date, date, text, text, text) from public;
grant execute on function public.export_audit_logs(text, text, text, text, date, date, text, text, text) to anon, authenticated;

-- ตั้ง/แก้ไข/ลบชื่อเล่นกำกับ Device ID (เฉพาะ System Admin)
create or replace function public.set_audit_device_label(
  p_token           text,
  p_device_id       text,
  p_label           text,
  p_actor_device_id text default null,
  p_actor_info      text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dev_id text := left(trim(coalesce(p_device_id, '')), 32);
  v_label  text := left(trim(coalesce(p_label, '')), 60);
begin
  if not public.audit_assert_admin_session(p_token) then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;

  if v_dev_id = '' then
    return jsonb_build_object('ok', false, 'error', 'กรุณาระบุ Device ID');
  end if;

  if v_label = '' then
    delete from public.audit_device_labels where device_id = v_dev_id;
    insert into public.audit_logs (
      profile_id, event_type, page, summary, ip_address, device_id, device_info
    ) values (
      'SYSTEM_ADMIN', 'admin_action', 'systemadmin',
      'ลบชื่อเล่นเครื่อง ' || v_dev_id,
      public.audit_request_ip(),
      nullif(left(trim(coalesce(p_actor_device_id, '')), 32), ''),
      nullif(left(trim(coalesce(p_actor_info, '')), 80), '')
    );
    return jsonb_build_object('ok', true, 'device_id', v_dev_id, 'label', null);
  end if;

  insert into public.audit_device_labels (device_id, label, updated_at)
  values (v_dev_id, v_label, now())
  on conflict (device_id) do update
    set label = excluded.label,
        updated_at = excluded.updated_at;

  insert into public.audit_logs (
    profile_id, event_type, page, summary, ip_address, device_id, device_info
  ) values (
    'SYSTEM_ADMIN', 'admin_action', 'systemadmin',
    'ตั้งชื่อเครื่อง ' || v_dev_id || ' → ' || v_label,
    public.audit_request_ip(),
    nullif(left(trim(coalesce(p_actor_device_id, '')), 32), ''),
    nullif(left(trim(coalesce(p_actor_info, '')), 80), '')
  );

  return jsonb_build_object('ok', true, 'device_id', v_dev_id, 'label', v_label);
end;
$$;

revoke all on function public.set_audit_device_label(text, text, text, text, text) from public;
grant execute on function public.set_audit_device_label(text, text, text, text, text) to anon, authenticated;

-- ── 5. การลบ Log ที่เก่าเกิน 30 วัน (รันเดือนละ 1 ครั้ง ไม่รันทุกคืน) ──

create or replace function public.prune_expired_audit_logs()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted_logs     bigint := 0;
  v_deleted_sessions bigint := 0;
begin
  delete from public.audit_logs
  where created_at < now() - interval '30 days';
  get diagnostics v_deleted_logs = row_count;

  delete from public.system_admin_sessions
  where expires_at < now();
  get diagnostics v_deleted_sessions = row_count;

  return jsonb_build_object(
    'deleted_logs', v_deleted_logs,
    'deleted_sessions', v_deleted_sessions,
    'pruned_at', now()
  );
end;
$$;

revoke all on function public.prune_expired_audit_logs() from public, anon, authenticated;
grant execute on function public.prune_expired_audit_logs() to service_role;

-- Supabase Cron ใช้ UTC: '0 0 1 * *' = วันที่ 1 ของทุกเดือน เวลา 00:00 UTC (07:00 น. เวลาไทย)
do $$
declare
  v_job_id bigint;
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    for v_job_id in
      select jobid from cron.job where jobname = 'audit-log-monthly-prune-30d'
    loop
      perform cron.unschedule(v_job_id);
    end loop;
    perform cron.schedule(
      'audit-log-monthly-prune-30d',
      '0 0 1 * *',
      'select public.prune_expired_audit_logs();'
    );
  end if;
end;
$$;

notify pgrst, 'reload schema';
