-- Promotion feed: ProMaxx (MSSQL, SELECT only) → promotion-agent.mjs → Supabase → หน้า Promotion
-- รันทั้งไฟล์ใน Supabase SQL Editor (ไม่ใช่ SSMS) · รันซ้ำได้ ไม่ล้างข้อมูลเดิม · ต้องมีตาราง products ก่อน
-- MSSQL ไม่ถูกแก้ไขเลย — ทุกคำสั่งในไฟล์นี้รันใน Supabase เท่านั้น
-- รายละเอียดและเหตุผลของแต่ละข้อ: docs/promotion.md
begin;

do $$
begin
  if to_regclass('public.products') is null then
    raise exception 'Install the products table first (v_promotion_items joins public.products)';
  end if;
end $$;

-- ── 1. สถานะการซิงค์ (แถวเดียว id = 1) — ตารางเดียวของฝั่งข้อมูลที่ publish realtime คู่กับ promotion_seen ──
create table if not exists public.promotion_sync (
  id integer primary key check (id = 1),
  data_hash text,
  data_version bigint not null default 0,
  row_count integer not null default 0,
  promo_count integer not null default 0,
  skipped_promotions integer not null default 0,
  last_success_at timestamptz,
  last_checked_at timestamptz,
  last_error text,
  last_error_at timestamptz,
  request_id bigint not null default 0,
  completed_request_id bigint not null default 0,
  refresh_requested_at timestamptz,
  last_request_completed_at timestamptz,
  last_request_error text,
  last_scheduled_date date
);
insert into public.promotion_sync (id) values (1) on conflict (id) do nothing;
-- เผื่อรันซ้ำหลังเพิ่มคอลัมน์ในเวอร์ชันหน้า (additive เท่านั้น)
alter table public.promotion_sync add column if not exists promo_count integer not null default 0;
alter table public.promotion_sync add column if not exists skipped_promotions integer not null default 0;

-- ── 2. สินค้าในโปรที่ยังไม่หมดอายุ (1 แถว = โปร × สินค้า × หน่วย) ──
-- sys_unit_id = 0 แปลว่าโปรไม่ระบุหน่วย (PK ห้าม NULL) · ไม่เก็บราคาปกติ — ราคาปกติ/บาร์โค้ดมาจาก products ผ่าน view
-- notify_at = เวลาที่ "ถือว่าใหม่" ของแถวนี้ (ใช้กับจุดแดง) — กติกาอยู่ใน sync_promotion_items
create table if not exists public.promotion_items (
  sys_promotion_id bigint not null,
  sys_item_id bigint not null,
  sys_unit_id bigint not null default 0,
  promo_code text,
  promo_name text,
  beg_date date not null,
  end_date date not null,
  wizard_id integer,
  result_type text,
  priority_no integer,
  opt_condition_value integer,
  opt_discount_item integer,
  condition_amount numeric,
  free_items jsonb,
  sku text not null,
  item_name text,
  unit text,
  buy_qty numeric,
  free_qty numeric,
  limit_qty numeric,
  promo_price numeric,
  promo_text text,
  every_day boolean,
  all_branch boolean,
  all_member boolean,
  notify_at timestamptz not null default now(),
  primary key (sys_promotion_id, sys_item_id, sys_unit_id)
);
-- ⚠️ อัปเกรดที่ "เพิ่มคอลัมน์ใหม่" ต้องล้าง hash ของการซิงค์ล่าสุด (เช็กก่อน alter ด้านล่าง) เพื่อให้ Agent ส่งชุดข้อมูลเต็มอีกครั้งในรอบถัดไป
--   ถ้าไม่ล้าง: Agent รุ่นใหม่ซิงค์ "ก่อน" รันไฟล์นี้ → data_hash ถูกบันทึกแต่คอลัมน์ใหม่ยังไม่มีที่เก็บ → รันไฟล์นี้ภายหลัง → รอบถัดไป hash ตรงเดิม
--   = "ข้อมูลเหมือนเดิม" ไม่ส่งซ้ำ → คอลัมน์ใหม่ว่าง (NULL) ค้างจนกว่าข้อมูลโปรจะเปลี่ยนเอง · ล้างแล้วลำดับ SQL/Agent ใครมาก่อนก็ได้
--   รันซ้ำเมื่อคอลัมน์ครบแล้ว = ไม่ล้าง (เช็กจำนวนคอลัมน์ก่อนเพิ่ม) · ติดตั้งใหม่ (ตารางเพิ่งสร้างพร้อมคอลัมน์ครบ) = ไม่ล้าง (ยังไม่มี hash อยู่แล้ว)
do $$
begin
  if (select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'promotion_items'
         and column_name in ('opt_condition_value', 'opt_discount_item', 'condition_amount', 'free_items')) < 4 then
    update public.promotion_sync set data_hash = null where id = 1;
  end if;
end $$;
-- ตัวเลือกของโปรใน ProMaxx (PROMOTION.OPTCONDITIONVALUE / OPTPRODISCITEM) — เลขดิบ ให้เว็บแปลงเป็นบรรทัด "เงื่อนไข" บนการ์ดโปร
-- (เพิ่ม 2026-12-02 · additive: รันซ้ำบนตารางเดิมได้ ไม่ล้างข้อมูล · แถวเดิมเป็น NULL จนกว่า Agent รุ่นใหม่จะซิงค์รอบถัดไป)
alter table public.promotion_items add column if not exists opt_condition_value integer;
alter table public.promotion_items add column if not exists opt_discount_item integer;
-- จำนวนที่เงื่อนไขของโปรกำหนด (PROCONDITIONVALUE.VALUEA) — x ของ "ทุกๆ x บาท" · หน่วยตามรูปแบบโปร: 11–13 = บาท, 21–23 = ชิ้น
-- (เพิ่ม 2026-12-02 · NULL = Agent ยังไม่ส่ง/ไม่มีสิทธิ์อ่านตาราง/โปรหลายช่วง)
alter table public.promotion_items add column if not exists condition_amount numeric;
-- รายการสินค้าแถมของโปร (PROFREEITEM + ITEMS + UNITNAME) — [{ sku, name, unit, qty }] · NULL = โปรไม่มีของแถมหรือ Agent รุ่นเก่า
alter table public.promotion_items add column if not exists free_items jsonb;
create index if not exists promotion_items_end_date_idx on public.promotion_items (end_date);
create index if not exists promotion_items_notify_at_idx on public.promotion_items (notify_at);

-- ── 3. watermark "อ่านถึงไหนแล้ว" รายโปรไฟล์ (6 แถวตลอดกาล) ──
-- เว็บอ่านได้อย่างเดียว · เขียนได้ผ่าน mark_promotions_seen() เท่านั้น (ต่างจาก price_change_seen ที่ anon เขียนอะไรก็ได้
-- เช่น ตั้งเวลาเป็นอนาคตเพื่อปิดจุดแดงถาวร)
create table if not exists public.promotion_seen (
  profile_id text primary key
    check (profile_id in ('SRC', 'KKL', 'SSS', 'SALE_ADMIN', 'PURCHASING', 'WAREHOUSE')),
  last_seen_at timestamptz not null default '1970-01-01T00:00:00Z'
);
-- `create table if not exists` ข้าม CHECK ที่เขียน inline ถ้าตารางมีอยู่แล้ว → ต้องมีแบบ alter คู่กัน
-- ชุดรหัสต้องตรงกับ PROFILES ใน auth.ts เป๊ะ (มีเทสเทียบ)
alter table public.promotion_seen drop constraint if exists promotion_seen_profile_id_check;
alter table public.promotion_seen add constraint promotion_seen_profile_id_check
  check (profile_id in ('SRC', 'KKL', 'SSS', 'SALE_ADMIN', 'PURCHASING', 'WAREHOUSE'));
insert into public.promotion_seen (profile_id)
values ('SRC'), ('KKL'), ('SSS'), ('SALE_ADMIN'), ('PURCHASING'), ('WAREHOUSE')
on conflict (profile_id) do nothing;

-- ── 4. RLS + สิทธิ์ — เว็บ (anon) อ่านอย่างเดียว ──
-- Supabase ให้สิทธิ์เต็มแก่ anon เป็นค่าเริ่มต้น จึงต้อง revoke ก่อนแล้วค่อย grant select
alter table public.promotion_sync enable row level security;
alter table public.promotion_items enable row level security;
alter table public.promotion_seen enable row level security;
drop policy if exists "read promotion sync" on public.promotion_sync;
create policy "read promotion sync" on public.promotion_sync for select to anon, authenticated using (true);
drop policy if exists "read promotion items" on public.promotion_items;
create policy "read promotion items" on public.promotion_items for select to anon, authenticated using (true);
drop policy if exists "read promotion seen" on public.promotion_seen;
create policy "read promotion seen" on public.promotion_seen for select to anon, authenticated using (true);
revoke all on public.promotion_sync, public.promotion_items, public.promotion_seen from anon, authenticated;
grant select on public.promotion_sync, public.promotion_items, public.promotion_seen to anon, authenticated;
grant select, update on public.promotion_sync to service_role;
grant select, insert, update, delete on public.promotion_items to service_role;
grant select on public.promotion_seen to service_role;

-- ── 5. view: โปร + ราคาปกติ/บาร์โค้ดจาก products (ราคาเดียวกับป้าย Price) ──
-- ⚠️ ระบุรายชื่อคอลัมน์เอง ไม่ใช้ select * — Postgres ขยาย * ตอนสร้าง view แล้วไม่เห็นคอลัมน์ที่เพิ่มทีหลัง
--    (บทเรียน view dl_* ใน druglabel/CLAUDE.md) จึง drop + create ใหม่ทุกครั้งที่รันไฟล์นี้
-- security_invoker = สิทธิ์/RLS ของผู้เรียก (anon) ไม่ใช่ของเจ้าของ view
-- lateral: เลือกบาร์โค้ดต่ำสุดของ SKU+หน่วยเดียวกันให้ได้ 1 แถวต่อโปร·สินค้า·หน่วยเสมอ · หน่วย 0 ไม่ join
drop view if exists public.v_promotion_items;
create view public.v_promotion_items with (security_invoker = true) as
select i.sys_promotion_id, i.sys_item_id, i.sys_unit_id, i.promo_code, i.promo_name, i.beg_date, i.end_date,
       i.wizard_id, i.result_type, i.priority_no, i.opt_condition_value, i.opt_discount_item, i.condition_amount, i.free_items,
       i.sku, i.item_name, i.unit, i.buy_qty, i.free_qty, i.limit_qty,
       i.promo_price, i.promo_text, i.every_day, i.all_branch, i.all_member, i.notify_at,
       p.barcode, p.price
  from public.promotion_items i
  left join lateral (
    select pr.barcode, pr.price
      from public.products pr
     where i.sys_unit_id <> 0 and pr.sku = i.sku and pr.unit = i.unit
     order by pr.barcode
     limit 1
  ) p on true;
revoke all on public.v_promotion_items from anon, authenticated;
grant select on public.v_promotion_items to anon, authenticated;

-- ── 6. ตัวช่วยของ Agent (service_role เท่านั้น) ──
-- แปลง JSON ของ Agent เป็นแถว — ใช้ซ้ำในหลายคำสั่งของ sync โดยไม่ต้องเขียนนิยามคอลัมน์ซ้ำ
-- drop ก่อนเสมอ: `create or replace` เปลี่ยนชุดคอลัมน์ที่คืนไม่ได้ (เพิ่ม opt_* 2026-12-02) — ฟังก์ชัน sync ที่เรียกใช้ถูกสร้างใหม่ด้านล่างในไฟล์เดียวกัน
-- (ฟังก์ชัน plpgsql/sql ไม่ผูก dependency กับตัวที่เรียก จึง drop ได้โดยไม่ลาก sync_promotion_items ไปด้วย)
-- JSON จาก Agent รุ่นเก่าที่ไม่มี opt_* = NULL (jsonb_to_recordset ไม่ error เมื่อคีย์หาย)
drop function if exists public.promotion_parse_rows(jsonb);
create function public.promotion_parse_rows(p_rows jsonb)
returns table (
  sys_promotion_id bigint, sys_item_id bigint, sys_unit_id bigint, promo_code text, promo_name text,
  beg_date date, end_date date, wizard_id integer, result_type text, priority_no integer,
  opt_condition_value integer, opt_discount_item integer, condition_amount numeric, free_items jsonb,
  sku text, item_name text, unit text, buy_qty numeric, free_qty numeric, limit_qty numeric,
  promo_price numeric, promo_text text, every_day boolean, all_branch boolean, all_member boolean
)
language sql immutable set search_path = '' as $$
  select r.sys_promotion_id, r.sys_item_id, coalesce(r.sys_unit_id, 0), r.promo_code, r.promo_name,
         r.beg_date, r.end_date, r.wizard_id, r.result_type, r.priority_no,
         r.opt_condition_value, r.opt_discount_item, r.condition_amount, r.free_items,
         r.sku, r.item_name, r.unit, r.buy_qty, r.free_qty, r.limit_qty,
         r.promo_price, r.promo_text, r.every_day, r.all_branch, r.all_member
    from jsonb_to_recordset(p_rows) as r(
      sys_promotion_id bigint, sys_item_id bigint, sys_unit_id bigint, promo_code text, promo_name text,
      beg_date date, end_date date, wizard_id integer, result_type text, priority_no integer,
      opt_condition_value integer, opt_discount_item integer, condition_amount numeric, free_items jsonb,
      sku text, item_name text, unit text, buy_qty numeric, free_qty numeric, limit_qty numeric,
      promo_price numeric, promo_text text, every_day boolean, all_branch boolean, all_member boolean
    );
$$;
revoke all on function public.promotion_parse_rows(jsonb) from public, anon, authenticated;
grant execute on function public.promotion_parse_rows(jsonb) to service_role;

-- เวลาที่แถวใหม่ "ถือว่าใหม่" = เที่ยงคืน (เวลาไทย) ของวันเริ่มโปร หรือตอนนี้ แล้วแต่อันไหนช้ากว่า
-- โปรที่เพิ่งสร้างและเริ่มแล้ว → ตอนนี้ · โปรที่สร้างล่วงหน้า → แจ้งตอนถึงวันเริ่ม ไม่ใช่ตอนสร้าง
create or replace function public.promotion_notify_at(p_beg date)
returns timestamptz language sql stable set search_path = '' as $$
  select greatest(now(), p_beg::timestamp at time zone 'Asia/Bangkok');
$$;
revoke all on function public.promotion_notify_at(date) from public, anon, authenticated;
grant execute on function public.promotion_notify_at(date) to service_role;

-- บันทึกผลคำขอ (สำเร็จ/ล้มเหลว) — คำขอที่ล้มต้องไม่ทำให้ Agent วน SELECT MSSQL ซ้ำเอง
create or replace function public.complete_promotion_refresh(p_request_id bigint, p_error text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_request_id < 0 then raise exception 'Invalid Promotion request'; end if;
  if p_request_id > 0 then
    update public.promotion_sync
       set completed_request_id = p_request_id, last_request_completed_at = clock_timestamp(),
           last_request_error = p_error, last_error = p_error,
           last_error_at = case when p_error is null then null else clock_timestamp() end
     where id = 1 and request_id >= p_request_id and completed_request_id < p_request_id;
  elsif p_error is not null then
    update public.promotion_sync set last_error = p_error, last_error_at = clock_timestamp() where id = 1;
  end if;
end;
$$;
revoke all on function public.complete_promotion_refresh(bigint, text) from public, anon, authenticated;
grant execute on function public.complete_promotion_refresh(bigint, text) to service_role;

-- ข้อมูลเหมือนเดิม (hash ตรง) → ขยับแค่เวลาตรวจ + ปิดคำขอ ไม่ส่งชุดข้อมูลซ้ำ
-- hash ที่ Agent คำนวณครอบทั้งแถวและจำนวนโปรที่ข้าม (skipped) จึงไม่ต้องอัปเดต skipped ตรงนี้
create or replace function public.mark_promotion_unchanged(p_hash text, p_request_id bigint)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.promotion_sync
     set last_checked_at = now(), last_error = null, last_error_at = null
   where id = 1 and data_hash = p_hash;
  if not found then return false; end if;
  perform public.complete_promotion_refresh(p_request_id, null);
  return true;
end;
$$;
revoke all on function public.mark_promotion_unchanged(text, bigint) from public, anon, authenticated;
grant execute on function public.mark_promotion_unchanged(text, bigint) to service_role;

-- ซิงค์ชุดโปรทั้งชุดแบบ delta ใน transaction เดียว: เขียนเฉพาะแถวที่ต่าง ลบแถวที่หาย
--   • ผลว่างส่งได้ (โปรชุดเก่าหมดก่อนชุดใหม่เริ่มเป็นเรื่องปกติ) — ความผิดพลาดของ SQL/สิทธิ์ไม่ถึงขั้นเขียนที่นี่อยู่แล้ว
--   • notify_at: แถวใหม่ = promotion_notify_at(beg_date) · แถวเดิมที่ ราคาโปร/ข้อความโปร/วันเริ่ม/วันสิ้นสุด เปลี่ยน
--     = รีเซ็ตด้วยสูตรเดียวกัน (ป้ายที่ติดอยู่ต้องปริ้นใหม่) · แถวอื่นไม่แตะ
--     (opt_condition_value / opt_discount_item / condition_amount เปลี่ยน = แก้ข้อความบนการ์ดเท่านั้น ไม่กระทบป้าย → ไม่รีเซ็ต notify_at ไม่ขึ้นจุดแดง)
--   • ซิงค์ครั้งแรกของระบบ (data_version = 0 — ไม่ใช่ "ตารางว่าง" เพราะโปรหมดทุกตัวแล้วตารางว่างได้ตามปกติ
--     และโปรแรกที่เข้ามาใหม่ต้องแจ้ง) ตั้ง notify_at = epoch เฉพาะแถวที่เริ่มแล้ว กันจุดแดงขึ้นพร้อมกันทุกเครื่องวันเปิดระบบ
--     แถวที่ยังไม่ถึงวันเริ่มยังแจ้งตอนถึงวันเริ่ม
create or replace function public.sync_promotion_items(p_rows jsonb, p_hash text, p_skipped integer, p_request_id bigint)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  n integer;
  affected integer;
  changed integer := 0;
  first_run boolean;
  today date := (clock_timestamp() at time zone 'Asia/Bangkok')::date;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or coalesce(p_hash, '') !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid promotion snapshot/hash';
  end if;
  if p_request_id is null or p_request_id < 0 then
    raise exception 'Invalid Promotion request';
  end if;
  if exists (select 1 from public.promotion_parse_rows(p_rows) r
              where r.sys_promotion_id is null or r.sys_item_id is null or r.beg_date is null
                 or r.end_date is null or coalesce(btrim(r.sku), '') = '') then
    raise exception 'Invalid promotion row (missing key, date or SKU); snapshot was not applied';
  end if;
  if exists (select 1 from public.promotion_parse_rows(p_rows) r
             group by r.sys_promotion_id, r.sys_item_id, r.sys_unit_id having count(*) > 1) then
    raise exception 'Duplicate promotion key in snapshot; the Agent must merge duplicates';
  end if;

  lock table public.promotion_items in share row exclusive mode;
  select s.data_version = 0 into first_run from public.promotion_sync s where s.id = 1 for update;
  if first_run is null then raise exception 'Promotion Agent is not configured'; end if;
  n := jsonb_array_length(p_rows);

  with incoming as materialized (select * from public.promotion_parse_rows(p_rows))
  insert into public.promotion_items as t (
    sys_promotion_id, sys_item_id, sys_unit_id, promo_code, promo_name, beg_date, end_date, wizard_id, result_type,
    priority_no, opt_condition_value, opt_discount_item, condition_amount, free_items, sku, item_name, unit, buy_qty, free_qty, limit_qty,
    promo_price, promo_text, every_day, all_branch, all_member, notify_at)
  select r.sys_promotion_id, r.sys_item_id, r.sys_unit_id, r.promo_code, r.promo_name, r.beg_date, r.end_date, r.wizard_id,
         r.result_type, r.priority_no, r.opt_condition_value, r.opt_discount_item, r.condition_amount, r.free_items, r.sku, r.item_name, r.unit,
         r.buy_qty, r.free_qty, r.limit_qty, r.promo_price, r.promo_text, r.every_day, r.all_branch, r.all_member,
         case when first_run and r.beg_date <= today then '1970-01-01T00:00:00Z'::timestamptz
              else public.promotion_notify_at(r.beg_date) end
    from incoming r
  on conflict (sys_promotion_id, sys_item_id, sys_unit_id) do update
     set promo_code = excluded.promo_code, promo_name = excluded.promo_name, beg_date = excluded.beg_date,
         end_date = excluded.end_date, wizard_id = excluded.wizard_id, result_type = excluded.result_type,
         priority_no = excluded.priority_no, opt_condition_value = excluded.opt_condition_value,
         opt_discount_item = excluded.opt_discount_item, condition_amount = excluded.condition_amount, free_items = excluded.free_items,
         sku = excluded.sku, item_name = excluded.item_name, unit = excluded.unit,
         buy_qty = excluded.buy_qty, free_qty = excluded.free_qty, limit_qty = excluded.limit_qty,
         promo_price = excluded.promo_price, promo_text = excluded.promo_text, every_day = excluded.every_day,
         all_branch = excluded.all_branch, all_member = excluded.all_member,
         notify_at = case
           when (t.promo_price, t.promo_text, t.beg_date, t.end_date)
                is distinct from (excluded.promo_price, excluded.promo_text, excluded.beg_date, excluded.end_date)
           then public.promotion_notify_at(excluded.beg_date)
           else t.notify_at end
   where (t.promo_code, t.promo_name, t.beg_date, t.end_date, t.wizard_id, t.result_type, t.priority_no,
          t.opt_condition_value, t.opt_discount_item, t.condition_amount, t.free_items, t.sku,
          t.item_name, t.unit, t.buy_qty, t.free_qty, t.limit_qty, t.promo_price, t.promo_text,
          t.every_day, t.all_branch, t.all_member)
         is distinct from
         (excluded.promo_code, excluded.promo_name, excluded.beg_date, excluded.end_date, excluded.wizard_id,
          excluded.result_type, excluded.priority_no, excluded.opt_condition_value, excluded.opt_discount_item,
          excluded.condition_amount, excluded.free_items, excluded.sku, excluded.item_name, excluded.unit,
          excluded.buy_qty, excluded.free_qty, excluded.limit_qty, excluded.promo_price, excluded.promo_text,
          excluded.every_day, excluded.all_branch, excluded.all_member);
  get diagnostics affected = row_count;
  changed := changed + affected;

  with incoming as materialized (select * from public.promotion_parse_rows(p_rows))
  delete from public.promotion_items t
   where not exists (select 1 from incoming r
                      where r.sys_promotion_id = t.sys_promotion_id and r.sys_item_id = t.sys_item_id
                        and r.sys_unit_id = t.sys_unit_id);
  get diagnostics affected = row_count;
  changed := changed + affected;

  update public.promotion_sync
     set data_hash = p_hash, row_count = n,
         promo_count = (select count(distinct i.sys_promotion_id) from public.promotion_items i),
         skipped_promotions = greatest(coalesce(p_skipped, 0), 0),
         data_version = case when changed > 0 or first_run then data_version + 1 else data_version end,
         last_success_at = case when changed > 0 or first_run then now() else last_success_at end,
         last_checked_at = now(), last_error = null, last_error_at = null
   where id = 1;
  perform public.complete_promotion_refresh(p_request_id, null);
  return n;
end;
$$;
revoke all on function public.sync_promotion_items(jsonb, text, integer, bigint) from public, anon, authenticated;
grant execute on function public.sync_promotion_items(jsonb, text, integer, bigint) to service_role;

-- Agent เลือกเวลา 08:05 น. ไทยเอง · จองรอบลง DB ก่อน SELECT กันเปิดซ้ำ/รีสตาร์ทแล้วดึงซ้ำ
create or replace function public.claim_promotion_scheduled_run(p_run_date date)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.promotion_sync set last_scheduled_date = p_run_date
   where id = 1 and p_run_date = (clock_timestamp() at time zone 'Asia/Bangkok')::date
     and last_scheduled_date is distinct from p_run_date;
  return found;
end;
$$;
revoke all on function public.claim_promotion_scheduled_run(date) from public, anon, authenticated;
grant execute on function public.claim_promotion_scheduled_run(date) to service_role;

-- ── 7. RPC ของเว็บ (anon) ──
-- ปุ่ม Admin เข้าคิวงานได้ แต่อ่าน MSSQL/เขียนโปรไม่ได้ · ค้างได้ 1 คำขอ · คำขอใหม่ห่างกัน ≥ 10 วินาที
-- (anon key เป็นสาธารณะ — throttle ตรงนี้เป็นด่านเดียวที่กัน SQL Server Express ของ POS โดนยิงถี่)
create or replace function public.request_promotion_refresh()
returns bigint language plpgsql security definer set search_path = '' as $$
declare s public.promotion_sync%rowtype;
begin
  select * into s from public.promotion_sync where id = 1 for update;
  if not found then raise exception 'Promotion Agent is not configured'; end if;
  if s.request_id > s.completed_request_id then return s.request_id; end if;
  if s.refresh_requested_at > clock_timestamp() - interval '10 seconds' then return null; end if;
  update public.promotion_sync
     set request_id = request_id + 1, refresh_requested_at = clock_timestamp(), last_request_error = null
   where id = 1 returning request_id into s.request_id;
  return s.request_id;
end;
$$;
revoke all on function public.request_promotion_refresh() from public, anon, authenticated;
grant execute on function public.request_promotion_refresh() to anon, authenticated;

-- จำนวนแถวที่อยู่ในช่วงวันนี้ "และปริ้นป้ายได้" (มีราคาโปรหรือข้อความโปร) และยังไม่เคยรับทราบ (จุดแดงที่ปุ่ม Promotion)
-- แถวที่ไม่มีราคาโปร/ข้อความโปรไม่นับ (2026-12-02): โปรแบบ "ซื้อครบ…" ลิสต์สินค้า "นับตามเงื่อนไข" ทั้งชุดแม้ลดราคาจริงแค่บางรายการ
-- แถวพวกนั้นหน้าเว็บซ่อนไว้ตั้งต้นและพิมพ์ป้ายไม่ได้ — ถ้านับด้วย จุดแดง/"(N ใหม่)" จะโตเป็นสิบ ๆ ทั้งที่ตารางไม่เห็นอะไรใหม่
-- เงื่อนไขต้องตรงกับ canPrint() ใน promotionRows.ts · แถวที่เพิ่งได้ราคาโปรภายหลัง notify_at ขยับ (ดู sync_promotion_items) จึงกลับมานับเอง
-- "วันนี้" = วันที่เวลาไทยของฐานข้อมูล ไม่ขึ้นกับนาฬิกาเครื่องผู้ใช้ · p_today มีไว้ให้เทสทดสอบขอบเขตวัน
-- (PGlite fake now() ไม่ได้) เว็บไม่ส่งค่านี้ · รหัสโปรไฟล์ที่ไม่รู้จัก = นับเสมือนไม่เคยรับทราบอะไร
create or replace function public.promotion_unread_count(p_profile text, p_today date default null)
returns integer language sql stable security invoker set search_path = '' as $$
  select count(*)::integer
    from public.promotion_items i
   where i.beg_date <= coalesce(p_today, (now() at time zone 'Asia/Bangkok')::date)
     and i.end_date >= coalesce(p_today, (now() at time zone 'Asia/Bangkok')::date)
     and (i.promo_price is not null or nullif(btrim(i.promo_text), '') is not null)
     and i.notify_at > coalesce(
           (select s.last_seen_at from public.promotion_seen s where s.profile_id = upper(btrim(coalesce(p_profile, '')))),
           '1970-01-01T00:00:00Z'::timestamptz);
$$;
revoke all on function public.promotion_unread_count(text, date) from public, anon, authenticated;
grant execute on function public.promotion_unread_count(text, date) to anon, authenticated;

-- ปุ่ม "✓ รับทราบ": ขยับ watermark ของโปรไฟล์เดียวเป็นเวลาตอนนี้ (1 แถว ไม่ว่ามีกี่แถวโปร)
-- รหัสที่ไม่รู้จัก → เงียบ ๆ ไม่ error (แบบเดียวกับ mark_price_changes_seen)
create or replace function public.mark_promotions_seen(target_profile text)
returns void language plpgsql security definer set search_path = '' as $$
declare normalized text := upper(btrim(coalesce(target_profile, '')));
begin
  if normalized not in ('SRC', 'KKL', 'SSS', 'SALE_ADMIN', 'PURCHASING', 'WAREHOUSE') then return; end if;
  insert into public.promotion_seen (profile_id, last_seen_at) values (normalized, now())
  on conflict (profile_id) do update set last_seen_at = excluded.last_seen_at;
end;
$$;
revoke all on function public.mark_promotions_seen(text) from public, anon, authenticated;
grant execute on function public.mark_promotions_seen(text) to anon, authenticated;

-- ── 8. Realtime: สรุปสถานะ + watermark เท่านั้น (ไม่ publish promotion_items ทีละแถว) ──
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'promotion_sync') then
      alter publication supabase_realtime add table public.promotion_sync;
    end if;
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'promotion_seen') then
      alter publication supabase_realtime add table public.promotion_seen;
    end if;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
