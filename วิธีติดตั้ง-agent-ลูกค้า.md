# Agent หน้า Customer — ประวัติการซื้อลูกค้าสดจาก ProMaxx (รายงาน R06.158)

เปิดหน้า **Customer** / กลับมาที่แท็บ (เมื่อข้อมูลเก่ากว่า 2 นาที) / กด **ดึงข้อมูลล่าสุด** → Supabase ส่งคำขอ → `customer-agent.mjs` ในร้านอ่าน ProMaxx ด้วย `SELECT` แบบ incremental → เพิ่ม/อัปเดตเฉพาะรายการที่ใหม่กว่าหรือเปลี่ยนแปลงใน `customer_history` → หน้าเว็บรีเฟรชผลค้นหาที่เปิดอยู่อัตโนมัติ

- **ไม่มีใครเปิดหน้า Customer = ไม่ถาม ProMaxx เลย** (ใช้ทรัพยากรร่วมกับ POS ทุกสาขา จึงไม่มีรอบ `setInterval` ถาม MSSQL ตามเวลา)
- ใช้ `dedupe_key` ตัวเดียวกับ `upload-customer-history.mjs` จึงต่อยอดกับข้อมูลเดิม ~2.4 แสนแถวใน Supabase ได้ทันทีโดยไม่ลบข้อมูลเก่าและไม่ซ้ำ
- **แยก Task และไฟล์ `.bat` อิสระ** (`run-customer-agent.bat` → `node customer-agent.mjs`) ไม่รวมกับ Promotion, Price, Stock หรือ Pending

## ขั้นที่ 1 — ให้สิทธิ์ SELECT ตาราง `PERSON` (ใน SSMS ด้วยบัญชี admin)

บัญชี `web_readonly` (ใช้ร่วมกับ Pending/Stock/Price/Promotion) มีสิทธิ์ตาราง `TRANS`, `TRANDETAILITEM`, `VOUCHER`, `ITEMS` อยู่แล้ว — เพิ่มสิทธิ์อีก **1 ตาราง** คือ `PERSON`:

```sql
SET LOCK_TIMEOUT 3000;
USE [<ชื่อฐานข้อมูลของ ProMaxx>];   -- ค่าเดียวกับ MSSQL_DATABASE ใน .env
GO
GRANT SELECT ON dbo.PERSON TO web_readonly;
```

จากนั้นรัน query ตรวจสิทธิ์ (20 ตาราง) ใน [docs/mssql-readonly-grants.md](docs/mssql-readonly-grants.md) ด้วยบัญชี `web_readonly` — `PERSON` ต้องได้ `can_select = 1`

## ขั้นที่ 2 — ติดตั้งใน Supabase

1. เปิด **Supabase SQL Editor** ของโปรเจกต์เดิม (ไม่ใช่ SSMS)
2. วางไฟล์ **[customer-history-sync-setup.sql](customer-history-sync-setup.sql)** ทั้งไฟล์แล้วกด **Run** (รันซ้ำได้ ไม่ลบข้อมูล `customer_history` เดิม · สร้างดัชนีค้นหา `pg_trgm` บนเบอร์โทร/ชื่อ-สกุลเพื่อไม่ให้ค้นหาช้าเกิน 3 วิ และตั้ง `latest_purchase_date` จากข้อมูลล่าสุดให้อัตโนมัติ)
3. หลังทดสอบ Agent ผ่านแล้ว ให้ **Disable/หยุด Task Upload Customer History CSV เดิม** (`run-upload-customer-history.bat` / `Bot-Customer`) เพื่อไม่ให้มี 2 ตัวเขียนแข่งกัน

## ขั้นที่ 3 — วางไฟล์ที่เครื่อง Agent และทดสอบอ่านอย่างเดียว

> เลือกวางได้ 2 แบบ (ไม่มีการแก้ไข Promotion หรือ Agent ตัวอื่น):
> - **แบบ A (ใช้โฟลเดอร์ repo เดิมที่มี `.env` + `mssql-readonly.mjs` + `node_modules` อยู่แล้ว):** วางเพิ่มเฉพาะ `customer-agent.mjs` และ `run-customer-agent.bat` (ไม่ต้อง `npm ci`)
> - **แบบ B (แยกโฟลเดอร์ใหม่สำหรับ Customer โดยเฉพาะ):** วาง `customer-agent.mjs`, `run-customer-agent.bat`, `mssql-readonly.mjs`, `package.json`, `package-lock.json` แล้วคัดลอก `.env` (ตั้ง `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `MSSQL_*`) และรัน `npm ci`

⚠️ **สำคัญสำหรับ `.bat`:** `run-customer-agent.bat` **ต้องเป็น CRLF** — ถ้าดาวน์โหลดจาก GitHub raw (ซึ่งเสิร์ฟเป็น LF) ให้เปิดใน VS Code แล้วเปลี่ยน End of Line จาก `LF` เป็น `CRLF` ก่อนเซฟ

ทดสอบแบบอ่านอย่างเดียว (ไม่เขียน Supabase · รันได้แม้ Agent อื่นเปิดอยู่):

```bat
node customer-agent.mjs --print-sql
node customer-agent.mjs --dry-run
```

ควรเห็น:
- จำนวนแถวดิบจาก MSSQL แยกตามสาขา (`สาขา 0: ...`)
- `รายการสุทธิ (ลูกค้า+SKU) N แถว` และตัวอย่าง 3 รายการล่าสุด
- ถ้า query ช้าเกิน 1 วิ จะมีคำเตือนแจ้งให้ตรวจ
- ถ้าต้องการซิงค์ข้อมูลย้อนหลังช่วงที่ขาดด้วยตนเอง (เช่น ขาดไป 30 วัน): `node customer-agent.mjs --once --days 30` (หรือ `--since YYYY-MM-DD`)

## ขั้นที่ 4 — ตั้ง Task Scheduler แยกสำหรับ Customer Agent

ใช้รูปแบบเดียวกับ [คู่มือ Promotion ขั้นที่ 4](วิธีติดตั้ง-agent-โปรโมชั่น.md) โดยตั้งเป็น Task แยกต่างหาก:

1. เปิด **Task Scheduler** → **Create Task...** (ไม่ใช่ Create Basic Task)
2. แท็บ **General** — Name: `ANIN Customer Agent` · เลือก **Run whether user is logged on or not**
3. แท็บ **Triggers** → New → **At startup** (ติ๊ก Delay task for: 1 minute)
4. แท็บ **Actions** → New → Start a program
   - Program/script: `<โฟลเดอร์ Agent>\run-customer-agent.bat`
   - Start in: `<โฟลเดอร์ Agent>`
5. แท็บ **Settings**
   - ❌ **เอาติ๊กออก: "Stop the task if it runs longer than 3 days"**
   - If the task is already running: **Do not start a new instance**
6. OK → ใส่รหัส Windows → คลิกขวาที่ Task `ANIN Customer Agent` → **Run**
7. ตรวจ `customer-agent.log` (หมุนเมื่อเกิน 5 MB) ต้องเห็น `🔌 Realtime พร้อม — รอคำขอจากหน้า Customer`

## ขั้นที่ 5 — ตรวจบนหน้าเว็บ

เปิดหน้า **Customer** บนเว็บ (กด **Ctrl+Shift+R** ให้ได้หน้าเว็บล่าสุด) → กด **ดึงข้อมูลล่าสุด** หรือพิมพ์ค้นหาชื่อลูกค้าที่เพิ่งซื้อใหม่เพื่อยืนยันว่าข้อมูลและผลค้นหาบนจออัปเดตอัตโนมัติ
