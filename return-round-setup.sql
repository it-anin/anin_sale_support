-- ============================================================
-- ตารางจัดสินค้า + รอบรถกลับ — วันที่ที่มี "รอบรถกลับ" และ/หรือ "รอบจัดสินค้า"
-- รอบรถกลับ = เที่ยววิ่งเดียวของขนส่งภายนอกที่ส่งของและรับของกลับพร้อมกัน (ไม่ใช่ "รอบส่งสินค้า" ของ BackOrder)
-- รอบจัดสินค้า = วันที่คลังสินค้าจัดสินค้า (เพิ่ม 2026-12-08 ตามคำสั่งผู้ใช้ — วันเดียวกันมีทั้งสองรอบได้)
-- ใช้กับ: ปุ่มวงกลมที่ 3 บนราง Hero + หน้าต่างปฏิทิน · ป๊อปอัปแจ้งเตือนเมื่อวันนี้มีรอบจัดสินค้าและ/หรือรอบรถกลับ
--   (แจ้งแยกตามชนิดรอบ — ผู้ใช้สั่ง 2026-12-09 · เว็บอ่านทั้งสองตารางตอนเข้าเว็บ ชนิดละ 1 คำขอเล็ก ๆ)
--
-- วิธีใช้: Supabase Dashboard → SQL Editor → วางทั้งไฟล์ → Run (รันซ้ำได้ปลอดภัย — ไม่ลบ ไม่ทับข้อมูลเดิม)
--   ★ เคยรันฉบับเก่า (มีแต่ return_rounds) แล้ว → ให้รันทั้งไฟล์นี้อีกครั้งเพื่อสร้างตารางใหม่ picking_rounds
--     ข้อมูลรอบรถกลับเดิมไม่ถูกแตะ · ระหว่างที่ยังไม่รัน หน้าเว็บยังใช้รอบรถกลับได้ตามปกติทั้งปฏิทินและป๊อปอัป
--     (ส่วนรอบจัดสินค้าบันทึกไม่ได้ และป๊อปอัปรอบจัดสินค้าจะไม่ขึ้นจนกว่าตารางนี้จะถูกสร้าง)
--
-- เก็บเป็น 2 ตารางแยกกัน (รูปแบบเหมือนกันทุกประการ) ไม่ใช่ตารางเดียวที่มีคอลัมน์ "ชนิด":
--   - return_rounds  : รอบรถกลับ   (ตารางเดิม ไม่เปลี่ยนโครงสร้าง)
--   - picking_rounds : รอบจัดสินค้า (ตารางใหม่)
--   เหตุผล: คีย์หลักของแต่ละตารางคือวันที่ → วันเดียวกันมีได้ "อย่างละ 1 รอบ" โดยไม่ต้องแก้คีย์หลักของตารางที่ใช้งานอยู่
--   และแท็บเว็บรุ่นเก่าที่เปิดค้างข้ามการ deploy (ยังอ่านแค่ return_rounds) จะไม่เห็นรอบจัดสินค้าปนเป็นรอบรถกลับ
--
-- สิ่งที่ตกลงกับผู้ใช้ไว้ (ห้ามเพิ่มโดยไม่ถาม):
--   - แต่ละตาราง 1 วัน = 1 แถว (round_date เป็นคีย์หลัก) + หมายเหตุไม่บังคับ ≤200 ตัวอักษร
--   - ไม่มีเวลา/จุดแวะ/เส้นทาง/ทะเบียน/คนขับ/สถานะ/ชื่อขนส่ง/เลขอ้างอิงใบอนุมัติ
--   - ตั้งไว้ล่วงหน้าเป็น "แผน" ไม่ใช่บันทึกผลหลังเกิดจริง · ไม่มีรอบซ้ำ/ปุ่มคัดลอก
--   - ไม่ผูกกับระบบ Audit Log · ไม่ผูกกับฟอร์มขออนุมัติขนส่งภายนอก
--
-- สิทธิ์: เว็บอ่าน/เขียนด้วย anon key เหมือนตารางปฏิบัติการอื่นของแอป (outbound_requests, ss_*)
--   "ทุกรหัสดูได้ เฉพาะรหัสคลังสินค้าแก้ไขได้" คุมที่ฝั่ง UI เท่านั้น — ใครมี anon key ก็เขียนตารางนี้ได้
--   ซึ่งเป็นข้อจำกัดเดียวกับทั้งแอป (ล็อกอินเป็น gate ฝั่ง client ไม่ใช่ความปลอดภัยจริง)
--
-- Realtime: ไม่เปิด (ตั้งใจ) — เว็บอ่านเฉพาะตอนเปิดหน้าต่างปฏิทิน/เปลี่ยนเดือน/กดรีเฟรช และตอนเข้าเว็บ
--   (ป๊อปอัปแจ้งเตือน) ประหยัดโควต้า Realtime ของ Supabase Free
-- ============================================================
begin;

-- ─── 1) รอบรถกลับ (ตารางเดิม — ไม่เปลี่ยนโครงสร้าง) ───
create table if not exists public.return_rounds (
  round_date date primary key,
  note       text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- updated_at ขยับเองทุกครั้งที่แก้ (หมายเหตุ/ย้ายวัน) — ไม่พึ่งนาฬิกาของเบราว์เซอร์
create or replace function public.return_rounds_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists return_rounds_touch on public.return_rounds;
create trigger return_rounds_touch before update on public.return_rounds
  for each row execute function public.return_rounds_touch();

alter table public.return_rounds enable row level security;

drop policy if exists "public read return rounds" on public.return_rounds;
create policy "public read return rounds" on public.return_rounds
  for select to anon, authenticated using (true);

drop policy if exists "public write return rounds" on public.return_rounds;
create policy "public write return rounds" on public.return_rounds
  for all to anon, authenticated using (true) with check (true);

-- ให้สิทธิ์ตรง ๆ ไม่พึ่ง default privileges ของ Supabase (โปรเจ็กต์ใหม่บางรุ่นไม่แจกให้ตารางที่สร้างเอง)
grant select, insert, update, delete on public.return_rounds to anon, authenticated;
grant all on public.return_rounds to service_role;

-- ─── 2) รอบจัดสินค้า (ตารางใหม่ — รูปแบบเดียวกับรอบรถกลับทุกอย่าง) ───
-- วันที่เดียวกันมีได้ทั้งแถวใน return_rounds และแถวใน picking_rounds (คนละตาราง คีย์หลักไม่ชนกัน)
create table if not exists public.picking_rounds (
  round_date date primary key,
  note       text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.picking_rounds_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists picking_rounds_touch on public.picking_rounds;
create trigger picking_rounds_touch before update on public.picking_rounds
  for each row execute function public.picking_rounds_touch();

alter table public.picking_rounds enable row level security;

drop policy if exists "public read picking rounds" on public.picking_rounds;
create policy "public read picking rounds" on public.picking_rounds
  for select to anon, authenticated using (true);

drop policy if exists "public write picking rounds" on public.picking_rounds;
create policy "public write picking rounds" on public.picking_rounds
  for all to anon, authenticated using (true) with check (true);

grant select, insert, update, delete on public.picking_rounds to anon, authenticated;
grant all on public.picking_rounds to service_role;

notify pgrst, 'reload schema';

commit;
