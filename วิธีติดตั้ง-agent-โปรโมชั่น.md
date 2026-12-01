# Agent หน้า Promotion — MSSQL รายงาน R17.101 / R17.103

Agent อ่านสินค้าที่เข้าร่วมโปรโมชั่นจาก ProMaxx ด้วย `SELECT` **วันละครั้งเวลา 08:05 น. ตามเวลาไทย (Asia/Bangkok)** (เหลื่อมจาก Price 08:00 เพื่อไม่ให้สองงานชน SQL Server ตัวเดียวกัน) หรือเมื่อ Admin กดอัปเดตข้อมูลโปรโมชั่น แล้วเทียบ hash กับ Supabase — ถ้าเหมือนเดิมส่งเฉพาะ hash ถ้าต่างกันบันทึกใน transaction เดียวโดยเพิ่ม/แก้/ลบเฉพาะแถวที่เปลี่ยน

**ปุ่ม Promotion เปลี่ยนหน้าเท่านั้น** ไม่สั่ง Agent ไม่เรียก MSSQL · เปิดหน้า/สลับหน้า/กลับมาที่แท็บ/เริ่ม Agent นอกเวลา ไม่มีการ SELECT เลย (ProMaxx เป็น SQL Server Express ที่ POS ทุกสาขาใช้ร่วมกัน) · Agent รันค้างเพื่อรอเวลาและคำขอ โดยตรวจเฉพาะคิวใน **Supabase** ทุก 30 วินาทีเพื่อเก็บตกกรณี Realtime หลุด

> ⚠️ **สถานะปัจจุบัน — ยังต้องรอผลสำรวจก่อนเปิดใช้จริง:** รายงาน R17.101 / R17.103 **ไม่มีคอลัมน์ราคาโปรโมชั่น** (มีแค่ราคาปกติ จำนวนที่ต้องซื้อ และจำนวนแถม) ราคา/ข้อความโปรจึงยังไม่ถูกดึง (`promo_price` / `promo_text` เป็น NULL) สินค้าจะขึ้นในตารางได้ แต่ **ปุ่มปริ้นของแถวที่ไม่มีทั้งราคาโปรและข้อความโปรจะถูกปิด** ต้องทำ [ขั้นที่ 0](#ขั้นที่-0--สำรวจตารางโปรใน-ssms-ครั้งเดียว) ก่อน แล้วส่งผลให้ผู้พัฒนาใส่นิพจน์ราคาลง SQL
>
> และ **SQL ชุดนี้ยังไม่เคยรันกับ MSSQL จริง** — ตรวจได้แค่โครงสร้างและด่าน SELECT-only ในเครื่องพัฒนา ต้องรัน `--dry-run` ที่เครื่องร้านแล้วเทียบกับรายงานจริง (ขั้นที่ 3) ก่อนเปิด Task

## ขั้นที่ 0 — สำรวจตารางโปรใน SSMS (ครั้งเดียว)

ใช้บัญชี **admin** ใน SSMS (ไม่ใช่ `web_readonly` — ตารางที่ยังไม่ได้ GRANT จะมองไม่เห็นใน `INFORMATION_SCHEMA`) ทุกคำสั่งอ่านอย่างเดียว ไม่เพิ่ม/แก้อะไรใน ProMaxx:

```sql
-- 0) ตารางลูกทั้งหมดของโปร (ตารางที่มีคอลัมน์ SYSPROMOTIONID — ไม่พึ่งชื่อตาราง)
SELECT TABLE_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE COLUMN_NAME = 'SYSPROMOTIONID' ORDER BY TABLE_NAME;

-- 1) คอลัมน์ที่น่าจะเก็บ "ราคา/ส่วนลด" (ดูผลนี้ก่อน)
SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS
WHERE (TABLE_NAME LIKE 'PRO%' OR TABLE_NAME LIKE '%PROMO%')
  AND (COLUMN_NAME LIKE '%PRICE%' OR COLUMN_NAME LIKE '%DISC%' OR COLUMN_NAME LIKE '%AMOUNT%'
       OR COLUMN_NAME LIKE '%PERCENT%' OR COLUMN_NAME LIKE '%VALUE%')
ORDER BY TABLE_NAME, COLUMN_NAME;

-- 2) โครงสร้างเต็มของตารางโปร
SELECT TABLE_NAME, ORDINAL_POSITION, COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, NUMERIC_PRECISION, NUMERIC_SCALE
FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME LIKE 'PRO%' OR TABLE_NAME LIKE '%PROMO%' ORDER BY TABLE_NAME, ORDINAL_POSITION;

-- 3) จำนวนแถวต่อตาราง
SELECT t.name, SUM(p.rows) AS row_count FROM sys.tables t
JOIN sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0,1)
WHERE t.name LIKE 'PRO%' OR t.name LIKE '%PROMO%' GROUP BY t.name ORDER BY t.name;

-- 4) โปรที่ใช้งานอยู่ แยกตามรูปแบบ (บอกว่าร้านใช้โปรแบบไหนอยู่จริง)
SELECT PROWIZARDID, PRORESULTTYPE, COUNT(*) AS promos FROM PROMOTION
WHERE FACTIVE = 1 AND ENDDATE >= CAST(GETDATE() AS date) GROUP BY PROWIZARDID, PRORESULTTYPE ORDER BY promos DESC;

-- 5) ตัวอย่างโปรที่ใช้งานอยู่
SELECT TOP 20 * FROM PROMOTION WHERE FACTIVE = 1 AND ENDDATE >= CAST(GETDATE() AS date) ORDER BY BEGDATE DESC;
```

ส่งผลทั้ง 6 ข้อให้ผู้พัฒนา พร้อม **ตัวอย่างโปรจริง 1–2 รายการ** (SKU + สิ่งที่เห็นบนหน้าจอ ProMaxx เช่น "ซื้อ 2 แถม 1" หรือ "ราคาพิเศษ 49 บาท") และบอกว่า **โปรรูปแบบไหนต้องมีป้าย** — ผลนี้ตัดสินว่า ช่อง Promotion ในตารางเป็น "ราคา" "ข้อความ" หรือทั้งคู่ และต้อง GRANT ตารางโปรเพิ่มตัวไหน

## ขั้นที่ 1 — ให้สิทธิ์ SELECT ตารางโปร (ใน SSMS ด้วยบัญชี admin)

บัญชี `web_readonly` (ตัวเดียวกับ Pending/Stock/Price) ยังไม่มีสิทธิ์ตารางโปร ต้องให้เพิ่มอย่างน้อย 4 ตาราง: `PROMOTION`, `PROSELECTITEM`, `PROSELECTITEMLIST`, `PROFREEITEM` (+ ตารางราคา/ส่วนลดที่ขั้นที่ 0 พบ) · สคริปต์ `GRANT` + query ตรวจสิทธิ์ครบทุก Agent อยู่ที่ [docs/mssql-readonly-grants.md](docs/mssql-readonly-grants.md) — ทำช่วงร้านปิดหรือคนน้อย และ **หลังแก้สิทธิ์ทุกครั้งต้องรัน query ตรวจ** (เหตุการณ์จริง 2026-11-18 รอบ 08:00 ล้มเพราะสิทธิ์ถูกถอด)

ถ้าลืมข้อนี้ Agent จะล้มด้วย `The SELECT permission was denied on the object 'PROMOTION'` — ล้มเฉพาะ Agent โปรโมชั่น ไม่กระทบ Price/Stock/Pending เพราะแยกกันโดยตั้งใจ

## ขั้นที่ 2 — ติดตั้ง Supabase

1. เปิด **Supabase SQL Editor** ของโปรเจกต์เดิม (ไม่ใช่ SSMS)
2. วางไฟล์ **`promotion-setup.sql`** ทั้งไฟล์ แล้ว Run — รันซ้ำได้ ไม่ล้างข้อมูลเดิม ต้องมีตาราง `products` อยู่ก่อน (มีแล้วจากหน้า Price)
3. ไฟล์นี้ไม่เปลี่ยนตาราง `products`, `app_page_settings` หรือระบบแจ้งเตือนเดิม · ปุ่ม Promotion เปิดให้ทุกรหัสโดยค่าเริ่มต้น ไม่ต้องรัน SQL เปิดปุ่มแบบที่ Pending ทำ

## ขั้นที่ 3 — ตั้งค่าเครื่องในร้าน + ทดสอบแบบอ่านอย่างเดียว

ใช้ `.env` ของ Agent เดิมได้เลย (ค่า `MSSQL_*` และ `SUPABASE_SERVICE_KEY` ชุดเดียวกัน) **ไม่มีตัวแปรใหม่** · ห้ามใส่ service key หรือรหัส MSSQL ในตัวแปรที่ขึ้นต้น `VITE_` และห้าม commit `.env`

```bat
git pull origin master
npm install
node promotion-agent.mjs --print-sql
node promotion-agent.mjs --dry-run
```

- `--print-sql` พิมพ์ SQL พร้อมหัว `DECLARE @today ...` ให้ก๊อปไปวางใน SSMS ตรวจเทียบกับรายงาน R17.103 ได้ (ไม่ต้องมี credentials ไม่ต้อง `npm install`) — **SQL ไม่ได้ถูกคัดลอกไว้ในคู่มือนี้โดยตั้งใจ** เพื่อไม่ให้ซ้ำสองที่แล้วไม่ตรงกัน
- `--dry-run` อ่าน MSSQL จริงแต่ไม่เขียน Supabase แล้วสรุป: จำนวนแถว/โปร · โปรที่ข้าม (ทั้งร้าน/กลุ่มสินค้า) · แยกตามรูปแบบโปร (`PROWIZARDID`) · จำนวนที่ถูกตัด (สินค้าที่ไม่ใช้งาน, DEPOSIT) · แถวซ้ำที่รวมแล้ว · แถวที่ไม่ระบุหน่วย · จำนวนแถวที่มีราคาโปร/ข้อความโปร
- **ส่งบรรทัดสรุปของ `--dry-run` ให้ผู้พัฒนา** แล้วเทียบกับรายงาน R17.103 บนหน้าจอ ProMaxx ว่าสินค้าและโปรตรงกันก่อน — ช่อง "มีราคาโปร 0 · มีข้อความโปร 0" เป็นเรื่องปกติจนกว่าจะใส่นิพจน์ราคาตามผลขั้นที่ 0

ซิงค์ครั้งแรก (จองรอบทันทีโดยไม่รอ 08:05):

```bat
node promotion-agent.mjs --once
```

รอบแรกของระบบถือว่าสินค้าที่เริ่มโปรแล้ว "ไม่ใหม่" (จุดแดงไม่ขึ้นพร้อมกันทุกเครื่อง) แต่โปรที่ยังไม่ถึงวันเริ่มจะแจ้งเมื่อถึงวันเริ่ม

## ขั้นที่ 4 — ตั้ง Task Scheduler ให้ Agent รันค้างตลอด

Task นี้ **แยกจาก** Task ของ Pending+Stock และ Task ของ Price (ล้มแยกกัน ไม่ลากกัน) · ใช้รูปแบบเดียวกับ [คู่มือ Pending ขั้นที่ 7](วิธีติดตั้ง-agent-เอกสารค้าง.md):

1. เปิด **Task Scheduler** → **Create Task...** (ไม่ใช่ Create Basic Task)
2. แท็บ **General** — Name: `ANIN Promotion Agent` · เลือก **Run whether user is logged on or not**
3. แท็บ **Triggers** → New → **At startup** (ติ๊ก Delay task for: 1 minute)
4. แท็บ **Actions** → New → Start a program
   - Program/script: `<โฟลเดอร์ repo>\run-promotion-agent.bat`
   - Start in: `<โฟลเดอร์ repo>`
5. แท็บ **Settings**
   - ❌ **เอาติ๊กออก: "Stop the task if it runs longer than 3 days"** (ค่าเริ่มต้นจะฆ่า Agent ทุก 3 วัน)
   - If the task is already running: **Do not start a new instance**
6. OK → ใส่รหัส Windows → คลิกขวาที่ Task → **Run**
7. เปิด `promotion-agent.log` (หมุนเมื่อเกิน 5 MB) ต้องเห็น `Promotion Agent started (08:05 Asia/Bangkok + Admin request; no interval SELECT)`

⚠️ ตั้งเครื่องเดียวพอ · เครื่องและ Agent ต้องเปิดอยู่เวลา 08:05 — ถ้าพลาดช่วงนั้น ระบบไม่ชดเชยรอบที่พลาด ให้กดอัปเดตจาก Admin · `.bat` ต้องเป็น CRLF (กำหนดใน `.gitattributes` แล้ว) · เมื่ออ่าน MSSQL ล้มเหลวจะบันทึกผลผิดพลาดและ **ไม่วน SELECT ซ้ำเอง** ให้แก้สาเหตุแล้วกดอัปเดตใหม่

## ขั้นที่ 5 — ตรวจว่าทำงาน

ดูสถานะใน Supabase SQL Editor:

```sql
select data_version, row_count, promo_count, skipped_promotions,
       last_success_at, last_checked_at, last_scheduled_date,
       request_id, completed_request_id, last_error
from public.promotion_sync where id = 1;
```

`last_checked_at` = ตรวจสำเร็จล่าสุด · `last_success_at` = ข้อมูลเปลี่ยนล่าสุด · `last_scheduled_date` = รอบ 08:05 ที่เริ่มทำไปแล้ว · `request_id` > `completed_request_id` = มีคำขอ Admin ค้างอยู่

- [ ] `promotion-agent.log` เช้าวันถัดไปมีบรรทัด `08:05 <วันที่> — ...` (ถ้าไม่มี = เครื่อง/Agent ปิดอยู่ตอน 08:05)
- [ ] ทั้งวันไม่มีใครกดอะไร → log ไม่มีบรรทัดอื่นนอกจากรอบ 08:05 (ไม่มีรอบ SELECT ตามเวลา)
- [ ] กด Admin → อัปเดตข้อมูลโปรโมชั่น → log ขึ้น `Admin request <เลข> — ...` ภายในไม่กี่วินาที

## อัปเดต Agent เมื่อมีโค้ดใหม่

1. ถ้าผู้พัฒนาบอกว่ารอบนี้ต้องรัน SQL → Supabase SQL Editor → วาง `promotion-setup.sql` ทั้งไฟล์ → Run **ก่อน** (รันซ้ำได้)
2. ที่เครื่อง Agent: `git status` (ต้องไม่มีไฟล์ modified) → `git pull origin master` → `npm ci`
3. Task Scheduler → คลิกขวาที่ Task → **End** → **Run**
4. `promotion-agent.log` ต้องมีบรรทัด `Promotion Agent started` เวลาล่าสุด

## แก้ปัญหาเบื้องต้น

| ที่เห็น | แปลว่า / ทำอะไร |
| --- | --- |
| log: `Run the latest promotion-setup.sql in Supabase first` | ยังไม่ได้รัน SQL ขั้นที่ 2 (หรือรันรุ่นเก่า) → รันไฟล์ล่าสุด แล้วรีสตาร์ท Agent |
| log: `The SELECT permission was denied on the object '...'` | บัญชีใน `.env` ขาดสิทธิ์ตารางนั้น (SQL Server รายงานตารางแรกที่เจอเท่านั้น) → รัน query ตรวจใน [docs/mssql-readonly-grants.md](docs/mssql-readonly-grants.md) ให้ครบทุกตาราง |
| log: `Promotion row is missing promotion/item id, SKU or date ... snapshot was not sent` | มีแถวโปรที่ข้อมูลไม่ครบ Agent จึงไม่ส่งทั้งชุดและเก็บข้อมูลเดิมไว้ → ส่งชื่อโปรในข้อความให้ผู้พัฒนา |
| log: `Merged N duplicate (promotion, item, unit) rows` | ปกติ — สินค้าเดียวกันอยู่หลายกลุ่มของโปรเดียวกัน ระบบรวมเป็นแถวเดียวให้ |
| หน้าเว็บ: แถบแดงตรวจโปรโมชั่นล้มเหลว / ข้อมูลเก่ากว่า 1 วัน | ดู `promotion-agent.log` ตามตารางนี้ แล้วกด Admin → อัปเดตข้อมูลโปรโมชั่น |
| ตารางเว็บไม่มีสินค้าโปรที่เห็นใน ProMaxx | โปรแบบ **ทั้งร้าน / กลุ่มสินค้า** ไม่มี SKU เจาะจง ระบบข้ามโดยตั้งใจและแจ้งจำนวนไว้บนหน้า · โปรที่ `FACTIVE = 0` หรือวันที่สิ้นสุดผ่านแล้วไม่แสดง · สินค้าที่ไม่ใช้งาน/ไม่แสดงในรายงาน (`FUSED`/`FShowOnReport`) และ DEPOSIT ถูกตัด |

## ข้อกำหนดที่ห้ามละเมิด

- 🚨 **MSSQL ของ ProMaxx: SELECT เท่านั้น** ห้ามเพิ่ม/แก้/สร้าง view/index/procedure/ตารางพักใดๆ · Agent ผ่านด่าน `assertReadOnlySql()` ทุกคำสั่ง (ปฏิเสธ `;` และคำเขียนแม้อยู่ในสตริง) · ทดสอบสิทธิ์ด้วย `HAS_PERMS_BY_NAME` **ห้ามลองเขียนจริง**
- 🚨 ห้ามให้เบราว์เซอร์ต่อ MSSQL / เปิดพอร์ต 1433 ออกอินเทอร์เน็ต — Agent ต่อออกอย่างเดียว
- ห้ามเพิ่มรอบ SELECT ตามเวลา (`setInterval`) ที่ทำให้ Agent ถาม MSSQL กลับมา — ผู้ใช้กำหนดไว้ที่ วันละครั้ง + ปุ่ม Admin
- เมื่อ SQL ของ Agent นี้เปลี่ยน ต้องแก้ตารางสิทธิ์ใน `docs/mssql-readonly-grants.md` ด้วย
