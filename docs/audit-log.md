# ระบบ Audit Log & โปรไฟล์ System Admin

เอกสารอ้างอิงสำหรับระบบบันทึกประวัติการใช้งาน (Audit Log) และหน้าผู้ดูแลระบบ (`System Admin`) ในแอป `anin_sale_support` — ออกแบบให้อยู่ในแผน **Supabase Free Plan** โดยไม่เพิ่มภาระ Realtime, Edge Function หรือ polling อัตโนมัติ

## 1. สิ่งที่ระบบบันทึก

1. **การเข้าใช้งาน (`login`, `logout`, `session_start`, `login_failed`, `admin_unlock`, `admin_unlock_failed`)**
   - บันทึกจังหวะกดเข้าสู่ระบบ / ออกจากระบบของทั้ง 6 รหัสแผนก และ `System Admin`
   - กรณีเครื่องล็อกอินค้างใน `localStorage`: บันทึก `session_start` เมื่อเปิดแท็บ/เบราว์เซอร์ใหม่ หรือขึ้นวันใหม่ตามเวลาไทย (`Asia/Bangkok`) โดยใช้ `sessionStorage` กันการบันทึกซ้ำเมื่อกด F5
   - กรณีใส่รหัสผิด: บันทึกเฉพาะแผนก/จุดที่ลองเข้า, เวลา, Public IP และ Device ID — **ไม่เก็บรหัสผ่านที่พิมพ์เด็ดขาด**
2. **กิจกรรมเพิ่ม / แก้ไข / ลบ / อัปโหลด / พิมพ์ / ส่งออก (เก็บเฉพาะข้อความสรุปอย่างเดียว)**
   - **Sale Support (`SaleSupportPage.tsx`):** `ss_orders`, `ss_backorders`, `ss_request_items`, `ss_new_products`, `ss_tickets` (สร้าง/แก้ไข/เปลี่ยนสถานะ/ยกเลิก/คืนสถานะ/ลบ), `product_master` (เพิ่มเดี่ยว / อัปโหลดไฟล์ = 1 แถวสรุป), `ss_suppliers` (อัปโหลด = 1 แถวสรุป)
   - **Outbound (`OutboundPage.tsx`):** เพิ่ม/แก้ไข/อนุมัติ/แจ้งของหมด/ลบ (ลบหลายรายการหรือล้างสาขา = 1 แถวสรุป) และส่งออก Picklist
   - **Drug Label (`druglabel/DrugLabelPage.tsx`):** เพิ่ม/แก้ไข/ลบฉลากยา, นำเข้า XLSX/CSV (1 แถวสรุป), พิมพ์ฉลากยา (1 แถวสรุป/ครั้ง)
   - **Price / Promotion / Edit Price (`App.tsx`, `PromotionPage.tsx`, `editprice/EditPricePage.tsx`):** อัปโหลดหมวดสินค้าสาขา `product_category` (1 แถวสรุป), ปุ่ม Admin สั่งอัปเดตราคา/โปรโมชั่นเร่งด่วน, พิมพ์ป้ายราคา/QR/Thermal/ป้ายโปรโมชั่น (1 แถวสรุป/ครั้ง), ส่งออกไฟล์จาก Edit Price (1 แถวสรุป/ครั้ง)
   - **ไม่เก็บ:** การรีเฟรชอัตโนมัติ/กดรีเฟรชของ Stock, Pending, Customer
3. **การระบุตัวตนเครื่อง (แทน MAC Address)**
   - เบราว์เซอร์ไม่สามารถอ่าน MAC Address หรือ LAN IP ได้ ระบบจึงดึง **Public IP ฝั่ง Server** ผ่าน `current_setting('request.headers', true)` (`cf-connecting-ip` → `x-real-ip` → `x-forwarded-for`) ใน Supabase Postgres RPC คู่กับ **Device ID** ถาวรใน `localStorage` (`DEV-XXXXXXXX`) และ **OS / Browser**
   - `System Admin` สามารถตั้งชื่อเล่นกำกับให้แต่ละ `Device ID` ได้จากหน้า Admin (เช่น `DEV-A1B2C3D4` → `"เคาน์เตอร์ SRC 1"`) โดยพนักงานไม่ต้องตั้งค่าเอง

## 2. การติดตั้งใน Supabase (ทำครั้งเดียว)

1. เปิด **Supabase Dashboard → SQL Editor**
2. เปิดไฟล์ [`audit-log-setup.sql`](../audit-log-setup.sql) และแก้ไขรหัสผ่านเริ่มต้นที่บรรทัด seed (`'AninAdmin@2026'`) เป็นรหัสผ่านที่ต้องการ
3. วาง SQL ทั้งไฟล์แล้วกด **Run**
   - รันซ้ำได้ปลอดภัย (idempotent) — ไม่ลบ Log เดิม ไม่ล้างชื่อเครื่อง และไม่ทับรหัสผ่านที่คุณเปลี่ยนไปแล้ว
   - ถ้ายังไม่ได้รัน SQL นี้ หน้างานเดิมทุกหน้ายังคงทำงานได้ปกติ (การบันทึก Log เป็น best-effort และหยุดยิงซ้ำในแท็บนั้นอัตโนมัติหากยังไม่พบ RPC)

### การเปลี่ยนรหัสผ่าน System Admin ภายหลัง

รันคำสั่งนี้ใน **Supabase Dashboard → SQL Editor** (ล้าง session เก่าทั้งหมดทันที):

```sql
select public.set_system_admin_password('รหัสผ่านใหม่ที่ต้องการ');
```

*(รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร · เก็บแบบ salted iterated SHA-256 hash ฝั่ง DB · ไม่มีรหัสผ่านฝังในโค้ดเว็บ)*

## 3. โปรไฟล์ System Admin และความปลอดภัย

- เข้าสู่ระบบผ่านปุ่ม **System Admin** มุมบนขวาของหน้าล็อกอิน ([`LoginPage.tsx`](../LoginPage.tsx)) — วงกลม 3 แผนกเดิมไม่ถูกแก้ไข
- ล็อกอินตรวจรหัสฝั่ง Supabase DB ผ่าน RPC `system_admin_login()` (ป้องกันเดารหัสเกิน 10 ครั้งใน 15 นาที) ออก session token 256-bit เก็บแบบ SHA-256 hash ใน `system_admin_sessions`
- ฝั่งเบราว์เซอร์เก็บ token ใน `sessionStorage` → **ออกจากระบบอัตโนมัติเมื่อปิดแท็บ/เบราว์เซอร์** และหมดอายุฝั่ง DB ใน **12 ชั่วโมง**
- ปิดสิทธิ์เข้าถึงตาราง `audit_logs`, `system_admin_config`, `system_admin_sessions`, `audit_device_labels` จาก `anon`/`authenticated` โดยตรงทั้งหมด:
  - หน้าเว็บเขียน Log ได้ทางเดียวผ่าน `write_audit_log(...)` (ห้ามปลอมเป็น `SYSTEM_ADMIN`)
  - อ่านหน้าสรุป/ค้นหา/Export CSV/ตั้งชื่อเครื่อง ทำได้เฉพาะผ่าน RPC ที่ตรวจ session token ของ `System Admin`
- หน้า [`SystemAdminPage.tsx`](../SystemAdminPage.tsx) แยกจากหน้างานแผนกอื่น (ไม่โหลด Realtime/ข้อมูลสต๊อค-ออเดอร์-เอกสารค้าง) ประกอบด้วย:
  - แผงสรุปสถานะล่าสุดของทั้ง 6 รหัส (`SRC`, `KKL`, `SSS`, `SALE_ADMIN`, `WAREHOUSE`, `PURCHASING`)
  - ตาราง Audit Log พร้อมตัวกรอง + แบ่งหน้าทีละ 50 แถว
  - ตั้ง/แก้ไข/ลบชื่อเล่นเครื่อง (`audit_device_labels`)
  - Export CSV (UTF-8 BOM เปิดใน Excel ภาษาไทยไม่เพี้ยน, ป้องกัน CSV formula injection, จำกัดสูงสุด 5,000 แถว/ครั้ง)
  - ปุ่มลัดสั่งอัปเดตข้อมูลป้ายราคาและโปรโมชั่นเร่งด่วน (ไม่ตั้ง polling)

## 4. การคุมโควต้า Supabase Free Plan & การลบข้อมูลเก่าเกิน 30 วัน

- **Retention 30 วัน (ล้างเดือนละครั้ง ไม่รันทุกคืน):** `pg_cron` งานชื่อ `audit-log-monthly-prune-30d` รันทุก **วันที่ 1 ของเดือน เวลา 07:00 น. เวลาไทย** (`0 0 1 * *` UTC) เรียก `public.prune_expired_audit_logs()` เพื่อลบแถวที่ `created_at < now() - interval '30 days'` และ session ที่หมดอายุ
- **ประมาณการเฉพาะฟีเจอร์ใหม่** *(ยังยืนยันยอด Usage รวมปัจจุบันจาก Supabase Dashboard ไม่ได้ เป็นค่าประมาณภายใต้สมมติฐาน ~100–250 เหตุการณ์/วัน)*:
  - **Database Storage:** ~1.5–3.5 MB ในรอบ 30 วัน (สูงสุด ~3–7 MB ก่อนถึงรอบล้างวันที่ 1 — ~1% ของโควต้า 500 MB)
  - **Realtime Messages / Peak Connections:** `0 / 0` (ไม่เปิด Realtime)
  - **Edge Function Invocations:** `0` (ใช้ Postgres RPC ทั้งหมด)
  - **Uncached Egress:** ขาเขียนคืนค่าว่าง (`returns void`) · ขาอ่านเกิดเฉพาะเมื่อ `System Admin` กดเปิด/ค้นหา/เปลี่ยนหน้า (~15–20 KB ต่อ 50 แถว และไม่ดึงแผงสรุปซ้ำเมื่อกดเปลี่ยนหน้า)

## 5. ไฟล์และชุดเทส

- SQL ตั้งต้น: [`audit-log-setup.sql`](../audit-log-setup.sql)
- โมดูล client: [`auditLogCore.ts`](../auditLogCore.ts) (ตรรกะบริสุทธิ์) · [`auditLog.ts`](../auditLog.ts) (Supabase RPC wrapper)
- หน้าจอ System Admin: [`SystemAdminPage.tsx`](../SystemAdminPage.tsx) · [`SystemAdminPage.css`](../SystemAdminPage.css)
- ชุดเทส: `npm run test:audit-log` (`auditLog.test.mjs` + `audit-log-setup.test.mjs` บน PGlite)
