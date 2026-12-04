-- Customer History แบบ on-demand — รันใน Supabase SQL Editor ก่อนเริ่ม customer-agent.mjs.
-- หยุด Task Export/Upload Customer CSV เดิมหลังเปลี่ยนมาใช้ Agent (ป้องกันอัปโหลดซ้ำ).
-- รันซ้ำได้; ไม่ลบข้อมูลลูกค้าเดิม (~2.4 แสนแถว). MSSQL ของ ProMaxx ไม่ต้องสร้าง/แก้ไขอะไร.
begin;

create table if not exists public.customer_history (
  id            bigserial primary key,
  purchase_date timestamp,
  phone         text,
  first_name    text,
  last_name     text,
  sku           text,
  product_name  text,
  dedupe_key    text not null,
  uploaded_at   timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'customer_history' and column_name = 'dedupe_key'
  ) then
    raise exception 'กรุณารัน customer-history-incremental-migration.sql ก่อนติดตั้ง Customer Agent';
  end if;
end $$;

create unique index if not exists customer_history_dedupe_key_uidx
  on public.customer_history (dedupe_key);

create index if not exists customer_history_purchase_date_idx
  on public.customer_history (purchase_date desc);

create index if not exists customer_history_phone_pattern_idx
  on public.customer_history (phone text_pattern_ops);

-- เร่งการค้นหา %คำค้น% บนตารางหลายแสนแถวไม่ให้เกิน statement_timeout 3 วิของ anon.
-- ค้นหา schema ของ gin_trgm_ops เผื่อ Supabase ติดตั้ง pg_trgm ไว้ใน schema extensions.
do $$
declare
  trgm_ns text;
begin
  begin
    execute 'create extension if not exists pg_trgm';
  exception when others then
    null;
  end;
  select n.nspname into trgm_ns
    from pg_opclass c
    join pg_namespace n on n.oid = c.opcnamespace
   where c.opcname = 'gin_trgm_ops'
   limit 1;
  if trgm_ns is not null then
    execute format('create index if not exists customer_history_phone_trgm_idx on public.customer_history using gin (phone %I.gin_trgm_ops)', trgm_ns);
    execute format('create index if not exists customer_history_first_name_trgm_idx on public.customer_history using gin (first_name %I.gin_trgm_ops)', trgm_ns);
    execute format('create index if not exists customer_history_last_name_trgm_idx on public.customer_history using gin (last_name %I.gin_trgm_ops)', trgm_ns);
  end if;
end $$;

alter table public.customer_history enable row level security;
drop policy if exists "public read customer_history" on public.customer_history;
create policy "public read customer_history"
  on public.customer_history for select to anon, authenticated using (true);
revoke insert, update, delete on public.customer_history from anon, authenticated;
grant select on public.customer_history to anon, authenticated;
grant select, insert, update on public.customer_history to service_role;

do $$
declare seq text;
begin
  seq := pg_get_serial_sequence('public.customer_history', 'id');
  if seq is not null then
    execute format('grant usage, select on sequence %s to service_role', seq);
  end if;
end $$;

create table if not exists public.customer_history_sync (
  id                   smallint primary key check (id = 1),
  sync_version         smallint not null default 1,
  refresh_requested_at timestamptz,
  last_success_at      timestamptz,
  last_checked_at      timestamptz,
  data_hash            text,
  latest_purchase_date timestamp,
  last_error           text,
  last_error_at        timestamptz,
  row_count            integer not null default 0
);
alter table public.customer_history_sync add column if not exists sync_version smallint not null default 1;
alter table public.customer_history_sync add column if not exists latest_purchase_date timestamp;
insert into public.customer_history_sync (id) values (1) on conflict (id) do nothing;

update public.customer_history_sync
   set latest_purchase_date = (
     select max(purchase_date) from public.customer_history where purchase_date is not null
   )
 where id = 1 and latest_purchase_date is null;

alter table public.customer_history_sync enable row level security;
drop policy if exists "public read customer_history sync" on public.customer_history_sync;
create policy "public read customer_history sync"
  on public.customer_history_sync for select to anon, authenticated using (true);
revoke insert, update, delete on public.customer_history_sync from anon, authenticated;
grant select on public.customer_history_sync to anon, authenticated;
grant select, update on public.customer_history_sync to service_role;

-- ความสามารถเขียนเพียงอย่างเดียวของเว็บ: ขอ refresh 1 แถวที่กำหนดตายตัวและมี throttle.
-- ต้องเป็น definer เพราะ anon ไม่มี UPDATE; ไม่มี dynamic SQL และ search_path ว่าง.
create or replace function public.request_customer_history_refresh(p_auto boolean default false)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare requested timestamptz;
begin
  update public.customer_history_sync set refresh_requested_at = now()
   where id = 1 and case
     when p_auto then coalesce(greatest(refresh_requested_at, last_success_at, last_checked_at), '-infinity')
                           < now() - interval '2 minutes'
     else coalesce(refresh_requested_at, '-infinity') < now() - interval '10 seconds'
   end
   returning refresh_requested_at into requested;
  return requested;
end;
$$;
revoke all on function public.request_customer_history_refresh(boolean) from public, anon, authenticated;
grant execute on function public.request_customer_history_refresh(boolean) to anon, authenticated;

create or replace function public.mark_customer_history_unchanged(p_hash text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.customer_history_sync
     set last_checked_at = now(), last_error = null, last_error_at = null
   where id = 1 and data_hash = p_hash;
  return found;
end;
$$;
revoke all on function public.mark_customer_history_unchanged(text) from public, anon, authenticated;
grant execute on function public.mark_customer_history_unchanged(text) to service_role;

-- บันทึกข้อมูลลูกค้าแบบ incremental ใน 1 batch: อัปเดตเฉพาะแถวใหม่หรือวันที่ซื้อใหม่กว่า/ข้อมูลวันเดียวกันที่เปลี่ยน.
-- คงข้อมูลประวัติเดิมใน customer_history ไว้ทั้งหมด ไม่ลบแถวเก่า.
create or replace function public.sync_customer_history_batch(p_rows jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  written integer := 0;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'ข้อมูลประวัติลูกค้าต้องเป็น array';
  end if;
  if jsonb_array_length(p_rows) = 0 then
    return 0;
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_rows) as r(
      purchase_date timestamp, phone text, first_name text, last_name text,
      sku text, product_name text, dedupe_key text
    )
     where r.purchase_date is null
        or coalesce(btrim(r.dedupe_key), '') = ''
        or (coalesce(btrim(r.phone), '') = '' and coalesce(btrim(r.first_name), '') = '' and coalesce(btrim(r.last_name), '') = '')
        or (coalesce(btrim(r.sku), '') = '' and coalesce(btrim(r.product_name), '') = '')
  ) then
    raise exception 'พบข้อมูลประวัติลูกค้าไม่ถูกต้อง';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_rows) as r(dedupe_key text)
     group by r.dedupe_key having count(*) > 1
  ) then
    raise exception 'พบ dedupe_key ซ้ำภายในชุดเดียวกัน';
  end if;

  perform 1 from public.customer_history_sync where id = 1 for update;
  if not found then
    raise exception 'ไม่พบแถวสถานะประวัติลูกค้า';
  end if;

  with incoming as materialized (
    select r.purchase_date,
           coalesce(r.phone, '') as phone,
           coalesce(r.first_name, '') as first_name,
           coalesce(r.last_name, '') as last_name,
           coalesce(r.sku, '') as sku,
           coalesce(r.product_name, '') as product_name,
           r.dedupe_key
      from jsonb_to_recordset(p_rows) as r(
        purchase_date timestamp, phone text, first_name text, last_name text,
        sku text, product_name text, dedupe_key text
      )
  ), upserted as (
    insert into public.customer_history as target (
      purchase_date, phone, first_name, last_name, sku, product_name, dedupe_key, uploaded_at
    )
    select i.purchase_date, i.phone, i.first_name, i.last_name, i.sku, i.product_name, i.dedupe_key, now()
      from incoming i
    on conflict (dedupe_key) do update
      set purchase_date = excluded.purchase_date,
          phone         = excluded.phone,
          first_name    = excluded.first_name,
          last_name     = excluded.last_name,
          sku           = excluded.sku,
          product_name  = excluded.product_name,
          uploaded_at   = excluded.uploaded_at
      where target.purchase_date is null
         or excluded.purchase_date > target.purchase_date
         or (
           excluded.purchase_date = target.purchase_date
           and (coalesce(target.phone, ''), coalesce(target.first_name, ''), coalesce(target.last_name, ''), coalesce(target.sku, ''), coalesce(target.product_name, ''))
               is distinct from
               (excluded.phone, excluded.first_name, excluded.last_name, excluded.sku, excluded.product_name)
         )
    returning target.id
  )
  select count(*)::integer into written from upserted;

  return written;
end;
$$;
revoke all on function public.sync_customer_history_batch(jsonb) from public, anon, authenticated;
grant execute on function public.sync_customer_history_batch(jsonb) to service_role;

create or replace function public.complete_customer_history_sync(
  p_hash text,
  p_row_count integer,
  p_latest_purchase_date timestamp,
  p_changed boolean
)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if coalesce(p_hash, '') = '' then
    raise exception 'ต้องระบุ hash ของข้อมูลประวัติลูกค้า';
  end if;

  update public.customer_history_sync
     set last_checked_at = now(),
         data_hash = p_hash,
         row_count = greatest(coalesce(p_row_count, 0), 0),
         latest_purchase_date = case
           when p_latest_purchase_date is null then latest_purchase_date
           when latest_purchase_date is null or p_latest_purchase_date > latest_purchase_date then p_latest_purchase_date
           else latest_purchase_date
         end,
         last_success_at = case
           when coalesce(p_changed, false) or last_success_at is null then now()
           else last_success_at
         end,
         last_error = null,
         last_error_at = null
   where id = 1;

  if not found then
    raise exception 'ไม่พบแถวสถานะประวัติลูกค้า';
  end if;
end;
$$;
revoke all on function public.complete_customer_history_sync(text, integer, timestamp, boolean) from public, anon, authenticated;
grant execute on function public.complete_customer_history_sync(text, integer, timestamp, boolean) to service_role;

create or replace function public.report_customer_history_sync_error(p_message text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.customer_history_sync
     set last_error = left(p_message, 200), last_error_at = now()
   where id = 1;
end;
$$;
revoke all on function public.report_customer_history_sync_error(text) from public, anon, authenticated;
grant execute on function public.report_customer_history_sync_error(text) to service_role;

-- ค้นหาประวัติลูกค้าโดยใช้ CTE แบบ materialized สำหรับคำค้น >= 3 ตัวอักษร เพื่อบังคับใช้ pg_trgm GIN index แทนการไล่สแกน 2.4 แสนแถวตาม purchase_date.
create or replace function public.search_customer_history(p_query text)
returns table (
  purchase_date timestamp,
  phone         text,
  first_name    text,
  last_name     text,
  sku           text,
  product_name  text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  q text := btrim(coalesce(p_query, ''));
  parts text[];
  p1 text;
  p2 text;
begin
  if q = '' then
    return;
  end if;

  parts := regexp_split_to_array(q, '[[:space:]]+');
  if array_length(parts, 1) >= 2 then
    p1 := '%' || parts[1] || '%';
    p2 := '%' || parts[2] || '%';
    if char_length(parts[1]) < 3 and char_length(parts[2]) < 3 then
      return query
      select ch.purchase_date, ch.phone, ch.first_name, ch.last_name, ch.sku, ch.product_name
        from public.customer_history ch
       where ch.first_name ilike p1
         and ch.last_name ilike p2
       order by ch.purchase_date desc nulls last
       limit 1000;
      return;
    end if;

    return query
    with filtered as materialized (
      select ch.purchase_date, ch.phone, ch.first_name, ch.last_name, ch.sku, ch.product_name
        from public.customer_history ch
       where ch.first_name ilike p1
         and ch.last_name ilike p2
    )
    select f.purchase_date, f.phone, f.first_name, f.last_name, f.sku, f.product_name
      from filtered f
     order by f.purchase_date desc nulls last
     limit 1000;
    return;
  end if;

  p1 := '%' || q || '%';
  if char_length(q) < 3 then
    return query
    select ch.purchase_date, ch.phone, ch.first_name, ch.last_name, ch.sku, ch.product_name
      from public.customer_history ch
     where ch.first_name ilike p1
        or ch.last_name ilike p1
        or ch.phone ilike p1
     order by ch.purchase_date desc nulls last
     limit 1000;
    return;
  end if;

  return query
  with filtered as materialized (
    select ch.purchase_date, ch.phone, ch.first_name, ch.last_name, ch.sku, ch.product_name
      from public.customer_history ch
     where ch.first_name ilike p1
        or ch.last_name ilike p1
        or ch.phone ilike p1
  )
  select f.purchase_date, f.phone, f.first_name, f.last_name, f.sku, f.product_name
    from filtered f
   order by f.purchase_date desc nulls last
   limit 1000;
end;
$$;
revoke all on function public.search_customer_history(text) from public, anon, authenticated;
grant execute on function public.search_customer_history(text) to anon, authenticated, service_role;

-- publish แค่สถานะ 1 แถว ไม่ publish ตาราง customer_history ที่มีข้อมูลหลายแสนแถว.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'customer_history_sync'
  ) then
    alter publication supabase_realtime add table public.customer_history_sync;
  end if;
end $$;

update public.customer_history_sync set sync_version = 1 where id = 1 and sync_version <> 1;
analyze public.customer_history;
notify pgrst, 'reload schema';
commit;
