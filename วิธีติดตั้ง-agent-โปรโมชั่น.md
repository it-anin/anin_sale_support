# Agent หน้า Promotion — MSSQL รายงาน R17.101 / R17.103 (+ ราคาโปรจาก R05.105)

Agent อ่านสินค้าที่เข้าร่วมโปรโมชั่นจาก ProMaxx ด้วย `SELECT` **วันละครั้งเวลา 08:05 น. ตามเวลาไทย (Asia/Bangkok)** (เหลื่อมจาก Price 08:00 เพื่อไม่ให้สองงานชน SQL Server ตัวเดียวกัน) หรือเมื่อ Admin กดอัปเดตข้อมูลโปรโมชั่น แล้วเทียบ hash กับ Supabase — ถ้าเหมือนเดิมส่งเฉพาะ hash ถ้าต่างกันบันทึกใน transaction เดียวโดยเพิ่ม/แก้/ลบเฉพาะแถวที่เปลี่ยน

**ปุ่ม Promotion เปลี่ยนหน้าเท่านั้น** ไม่สั่ง Agent ไม่เรียก MSSQL · เปิดหน้า/สลับหน้า/กลับมาที่แท็บ/เริ่ม Agent นอกเวลา ไม่มีการ SELECT เลย (ProMaxx เป็น SQL Server Express ที่ POS ทุกสาขาใช้ร่วมกัน) · Agent รันค้างเพื่อรอเวลาและคำขอ โดยตรวจเฉพาะคิวใน **Supabase** ทุก 30 วินาทีเพื่อเก็บตกกรณี Realtime หลุด

> 💰 **ราคาโปร = ระดับราคา 9 ของรายงาน R05.105** (ผู้ใช้ยืนยัน 2026-12-01): Agent อ่าน `ITEMPRICELEVEL` ระดับ 9 ซึ่งค่าอยู่ที่ `FMLPRICE` เป็น **สูตรราคา** เช่น `495` / `-10%` / `+20` แล้วคำนวณให้เหมือนช่อง "ราคาขาย" ของ R05.105 (สูตร `%`/`+`/`-` ใช้ราคาระดับ 0 เป็นฐาน) · **อ่านเฉพาะระดับ 9 และ 0 — ระดับ 4 คือราคาทุน ห้ามอ่าน** · แถวที่ไม่มีราคาระดับ 9 **หน้าเว็บซ่อนไว้ตั้งต้น** (มีปุ่ม "แสดงรายการที่ไม่มีราคา" สลับดูได้ — ปุ่มปริ้นของแถวนั้นปิดเสมอ) · ข้อความโปร (`promo_text`) ยังไม่มีที่มา เป็น NULL
>
> **SQL ชุดนี้ยังไม่เคยรันกับ MSSQL จริง** — ตรวจได้แค่ด่าน SELECT-only กับการรันบน SQLite จำลองในเครื่องพัฒนา ต้องรัน `--dry-run` ที่เครื่องร้านแล้วเทียบกับหน้าจอ R05.105 (ขั้นที่ 3) ก่อนเปิด Task
>
> 🎁 **โปรแถม (โปรที่มีของแถม) ไม่ทำป้าย** (ผู้ใช้สั่ง 2026-12-02: "ซื้อครบมูลค่า แถมสินค้า" และ "ซื้อ 1 แถม 1"): Agent ตัดโปรที่มีของแถมใน `PROFREEITEM` ไม่ว่ารูปแบบโปรใด ก่อนส่งขึ้น Supabase (ตอนนี้ = `BMSs 490 free S00159` และ `200776 MYBACIN`) และนับรวมในจำนวน "โปรที่ข้าม" ที่เว็บแจ้ง · **SQL ส่วนนี้ (ธง `is_gift_promo` + ตัวนับโปรที่ข้าม) ยังไม่เคยรันผ่าน Agent กับ MSSQL จริง** — รัน `node promotion-agent.mjs --dry-run` ก่อนเปิดใช้ แล้วตรวจบรรทัด `โปรแถม … ไม่ทำป้าย` ว่าเป็นโปรที่คาดไว้ · เหตุผลและผล SSMS: [docs/promotion.md](docs/promotion.md) หัวข้อ "โปรแถม"

## ขั้นที่ 0 — (เลือกทำ) สำรวจตารางโปรใน SSMS

**ไม่ต้องทำเพื่อให้ได้ราคาโปรแล้ว** (ใช้ระดับราคา 9 ของ R05.105) · ทำเมื่ออยากรู้ว่าร้านใช้โปรรูปแบบไหนบ้าง จะได้ตัดสินเรื่องข้อความโปร (`promo_text` เช่น "ซื้อ 2 แถม 1") หรือกรองโปรบางรูปแบบออกจากหน้านี้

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

ส่งผลทั้ง 6 ข้อให้ผู้พัฒนา พร้อม **ตัวอย่างโปรจริง 1–2 รายการ** (SKU + สิ่งที่เห็นบนหน้าจอ ProMaxx เช่น "ซื้อ 2 แถม 1" หรือ "ราคาพิเศษ 49 บาท") และบอกว่า **โปรรูปแบบไหนต้องมีป้าย** — ผลนี้ใช้ตัดสินเรื่องข้อความโปร และว่าควรกรองโปรบางรูปแบบ (`PRORESULTTYPE`) ออกจากหน้านี้หรือไม่

> ✅ **ตอบแล้ว (2026-12-02):** `PRORESULTTYPE` เป็น `P` ทุกโปร จึงกรองด้วยค่านี้ไม่ได้ — โปรแถมแยกด้วย "มีของแถมใน `PROFREEITEM`" (ไม่ผูกเลขรูปแบบโปร) ([docs/promotion.md](docs/promotion.md) หัวข้อ "โปรแถม") · คำสั่งตรวจชนิดของโปรที่ผู้ใช้รันสำเร็จบน SQL Server จริงแล้วอยู่ที่ [docs/promotion-ssms-queries.md](docs/promotion-ssms-queries.md)

## ขั้นที่ 1 — ให้สิทธิ์ SELECT ตารางโปร (ใน SSMS ด้วยบัญชี admin)

บัญชี `web_readonly` (ตัวเดียวกับ Pending/Stock/Price) ยังไม่มีสิทธิ์ตารางโปร ต้องให้เพิ่ม 5 ตาราง: `PROMOTION`, `PROSELECTITEM`, `PROSELECTITEMLIST`, `PROFREEITEM` และ `PROCONDITIONVALUE` (เพิ่มทีหลัง 2026-12-02 — จำนวนที่เงื่อนไขของโปรกำหนด เช่น x ของ "ทุกๆ x บาท") · **ราคาโปรอ่านจาก `ITEMPRICELEVEL` ซึ่ง Stock Agent มีสิทธิ์อยู่แล้ว ไม่ต้อง GRANT เพิ่ม แต่ให้ query ตรวจสิทธิ์ขึ้น 1 ที่ตารางนี้ด้วย** (สิทธิ์ตารางนี้เคยถูกถอดเมื่อ 2026-11-18) · สคริปต์ `GRANT` + query ตรวจสิทธิ์ครบทุก Agent อยู่ที่ [docs/mssql-readonly-grants.md](docs/mssql-readonly-grants.md) — ทำช่วงร้านปิดหรือคนน้อย และ **หลังแก้สิทธิ์ทุกครั้งต้องรัน query ตรวจ** (เหตุการณ์จริง 2026-11-18 รอบ 08:00 ล้มเพราะสิทธิ์ถูกถอด)

ถ้าลืมข้อนี้ Agent จะล้มด้วย `The SELECT permission was denied on the object 'PROMOTION'` — ล้มเฉพาะ Agent โปรโมชั่น ไม่กระทบ Price/Stock/Pending เพราะแยกกันโดยตั้งใจ

**ข้อยกเว้น `PROCONDITIONVALUE`:** ถ้ายังไม่ได้ GRANT เฉพาะตารางนี้ Agent **ไม่ล้ม** — ข้ามเฉพาะจำนวนที่เงื่อนไขกำหนด (log ขึ้น `⚠️ PROCONDITIONVALUE: ยังไม่มีสิทธิ์ SELECT …`, `--dry-run` ขึ้น `⚠️ อ่านตาราง PROCONDITIONVALUE ไม่ได้`) การซิงค์โปรทำงานปกติ แต่การ์ดจะไม่ขึ้น "ทุกๆ x บาท" จนกว่าจะรัน `GRANT SELECT ON dbo.PROCONDITIONVALUE TO web_readonly;` แล้วกด Admin อัปเดตข้อมูลโปรโมชั่น 1 ครั้ง · **แนะนำให้ GRANT ก่อนอัปเดต Agent** (ลำดับ: GRANT → รัน SQL ใน Supabase → `git pull` → `--dry-run` → รีสตาร์ท Task → Admin อัปเดต)

## ขั้นที่ 2 — ติดตั้ง Supabase

1. เปิด **Supabase SQL Editor** ของโปรเจกต์เดิม (ไม่ใช่ SSMS)
2. วางไฟล์ **`promotion-setup.sql`** ทั้งไฟล์ แล้ว Run — รันซ้ำได้ ไม่ล้างข้อมูลเดิม ต้องมีตาราง `products` อยู่ก่อน (มีแล้วจากหน้า Price)
3. ไฟล์นี้ไม่เปลี่ยนตาราง `products`, `app_page_settings` หรือระบบแจ้งเตือนเดิม · ปุ่ม Promotion เปิดให้ทุกรหัสโดยค่าเริ่มต้น ไม่ต้องรัน SQL เปิดปุ่มแบบที่ Pending ทำ

## ขั้นที่ 3 — ตั้งค่าเครื่องในร้าน + ทดสอบแบบอ่านอย่างเดียว

ใช้ `.env` ของ Agent เดิมได้เลย (ค่า `MSSQL_*` และ `SUPABASE_SERVICE_KEY` ชุดเดียวกัน) **ไม่มีตัวแปรใหม่** · ห้ามใส่ service key หรือรหัส MSSQL ในตัวแปรที่ขึ้นต้น `VITE_` และห้าม commit `.env`

```bat
REM เครื่องร้านใช้ git pull ไม่ได้ — วางไฟล์ promotion-agent.mjs ทับเองก่อน (ดูหัวข้อ "อัปเดต Agent เมื่อมีโค้ดใหม่")
npm install
node promotion-agent.mjs --print-sql
node promotion-agent.mjs --dry-run
```

- `--print-sql` พิมพ์ SQL พร้อมหัว `DECLARE @today ...` ให้ก๊อปไปวางใน SSMS ตรวจเทียบกับรายงาน R17.103 ได้ (ไม่ต้องมี credentials ไม่ต้อง `npm install`) — **SQL ไม่ได้ถูกคัดลอกไว้ในคู่มือนี้โดยตั้งใจ** เพื่อไม่ให้ซ้ำสองที่แล้วไม่ตรงกัน
- `--dry-run` อ่าน MSSQL จริงแต่ไม่เขียน Supabase แล้วสรุป: จำนวนแถว/โปร · บรรทัด `จำนวนที่เงื่อนไขกำหนด (PROCONDITIONVALUE.VALUEA …): 307 1-31 DEC 2026 = 1` (และ `ใช้ไม่ได้ N โปร: … (เหตุผล)` ถ้ามีโปรหลายช่วง/ตัวดำเนินการอื่น) · บรรทัด `ชุดค่าตัวเลือกโปร` · โปรที่ข้าม (ทั้งร้าน/กลุ่มสินค้า/โปรแถม) · บรรทัด `โปรแถม … ไม่ทำป้าย: N โปร (M แถว ไม่ส่งขึ้นตาราง)` พร้อมชื่อโปรที่ตัด · แยกตามรูปแบบโปร (`PROWIZARDID`) พร้อมจำนวนที่ได้ราคา (`× N (มีราคา M)`) · จำนวนที่ถูกตัด (สินค้าที่ไม่ใช้งาน, DEPOSIT) · แถวซ้ำที่รวมแล้ว · แถวที่ไม่ระบุหน่วย
- บรรทัด **`ราคาโปร (ระดับ 9): คำนวณได้ X/Y (ตัวเลขตรง A · สูตร %/+/- B) · ไม่มีระดับ 9/ว่าง C · ใช้ไม่ได้ D …`** บอกว่าสินค้าในโปรมีราคาระดับ 9 กี่แถว · ถ้ามีสินค้าราคาแยกสาขา (`FONEPRICEALLBRANCH = 0`) จะมีบรรทัด ⚠️ แจ้งจำนวน · ท้ายผลมี **ตัวอย่างไม่เกิน 8 แถว** รูปแบบ `SKU · หน่วย · ราคาระดับ 0 · FMLPRICE ระดับ 9 → ราคาโปร`
- **ส่งบรรทัดสรุปของ `--dry-run` (รวมตัวอย่างท้ายผล) ให้ผู้พัฒนา** แล้วเทียบ 2 อย่าง: (1) สินค้าและโปรตรงกับรายงาน R17.103 บนหน้าจอ ProMaxx (2) ตัวอย่างตรงกับรายงาน **R05.105** ของสินค้าเดียวกัน เช่น 600309 หน่วยขวด ระดับ 9 ต้องได้ 495 — `มีข้อความโปร 0` เป็นเรื่องปกติ (ข้อความโปรยังไม่มีที่มา)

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
   - **รอบ "เงื่อนไขของโปร" (2026-12-02) ต้องรัน SQL** — เพิ่มคอลัมน์ `opt_condition_value` / `opt_discount_item` (ข้อมูลเดิมไม่หาย) · ถ้าลืม: Agent ยังทำงานได้แต่ไม่เก็บสองค่านี้ และเว็บไม่มีบรรทัดเงื่อนไข (ไม่พัง)
2. **ที่เครื่อง Agent — ใช้ `git pull` ไม่ได้ (ผู้ใช้แจ้ง 2026-12-02) จึงวางไฟล์ทับเอง:**
   1. Task Scheduler → คลิกขวาที่ Task → **End** (หยุด Agent ก่อนเปลี่ยนไฟล์)
   2. **ดาวน์โหลดไฟล์ `promotion-agent.mjs`** ตามลิงก์ที่ผู้พัฒนาให้ (ลิงก์ล่าสุดบน master: <https://github.com/it-anin/anin_sale_support/raw/master/promotion-agent.mjs> — คลิกขวา → "บันทึกลิงก์เป็น…" หรือเปิดหน้า `/blob/…` แล้วกดปุ่ม Download raw file) แล้ววางทับไฟล์เดิมในโฟลเดอร์ Agent · ⚠️ ดาวน์โหลดเป็นไฟล์ ไม่ใช่เปิด Notepad แล้วคัดลอกข้อความมาวาง (ภาษาไทยเพี้ยนถ้าบันทึกไม่ใช่ UTF-8)
   3. ไฟล์ของ Agent โปรโมชั่นมี **ไฟล์เดียวคือ `promotion-agent.mjs`** (ใช้ `mssql-readonly.mjs` ร่วมกับ Agent อื่น ซึ่งไม่เปลี่ยนตั้งแต่ 2026-11-10 · ถ้ารอบไหนมีไฟล์อื่นต้องวางด้วย ผู้พัฒนาจะบอกชื่อไฟล์) · **ไม่ต้อง `npm ci`** ถ้าผู้พัฒนาไม่ได้บอกว่า `package.json` เปลี่ยน · `.env` ไม่ถูกแตะ (ไม่อยู่ใน repo)
   4. (ไม่บังคับ) ตรวจว่าวางถูกไฟล์ด้วย `certutil -hashfile promotion-agent.mjs SHA256` ต้องตรงกับค่าที่ผู้พัฒนาให้มา — ถ้าไม่ตรง (เช่น คัดลอกข้อความมาวาง) ให้ดูผลข้อ 3 แทน
3. **ทดสอบแบบอ่านอย่างเดียวก่อนเปิด:** `node promotion-agent.mjs --dry-run` (รันได้แม้ Agent ปิดอยู่/เปิดค้างอยู่ — ไม่เขียน Supabase แค่อ่าน MSSQL 1 รอบ) **รอบ "เงื่อนไขของโปร"** ต้องเห็นบรรทัด `ชุดค่าตัวเลือกโปร …` และ `จำนวนที่เงื่อนไขกำหนด (PROCONDITIONVALUE.VALUEA …)` · ถ้าขึ้น `⚠️ อ่านตาราง PROCONDITIONVALUE ไม่ได้` แปลว่ายังไม่ได้ GRANT (ดูขั้นที่ 1) — Agent ยังทำงานได้ แค่ "ทุกๆ x บาท" ไม่ขึ้น
4. Task Scheduler → คลิกขวาที่ Task → **Run** แล้วดู `promotion-agent.log` ต้องมีบรรทัด `Promotion Agent started` เวลาล่าสุด
5. **รอบ "เงื่อนไขของโปร":** Admin กด **อัปเดตข้อมูลโปรโมชั่น** 1 ครั้ง (รอบแรกส่งทั้งชุดหนึ่งครั้งเพราะ hash เปลี่ยน — ปกติ)

## แก้ปัญหาเบื้องต้น

| ที่เห็น | แปลว่า / ทำอะไร |
| --- | --- |
| log: `Run the latest promotion-setup.sql in Supabase first` | ยังไม่ได้รัน SQL ขั้นที่ 2 (หรือรันรุ่นเก่า) → รันไฟล์ล่าสุด แล้วรีสตาร์ท Agent |
| log: `The SELECT permission was denied on the object '...'` | บัญชีใน `.env` ขาดสิทธิ์ตารางนั้น (SQL Server รายงานตารางแรกที่เจอเท่านั้น) → รัน query ตรวจใน [docs/mssql-readonly-grants.md](docs/mssql-readonly-grants.md) ให้ครบทุกตาราง |
| log: `Promotion row is missing promotion/item id, SKU or date ... snapshot was not sent` | มีแถวโปรที่ข้อมูลไม่ครบ Agent จึงไม่ส่งทั้งชุดและเก็บข้อมูลเดิมไว้ → ส่งชื่อโปรในข้อความให้ผู้พัฒนา |
| log: `Merged N duplicate (promotion, item, unit) rows` | ปกติ — สินค้าเดียวกันอยู่หลายกลุ่มของโปรเดียวกัน ระบบรวมเป็นแถวเดียวให้ |
| log: `Promo price unusable for N rows (level 9 formula unreadable, no level 0 base price, or result <= 0)` | N แถวมี `FMLPRICE` ระดับ 9 แต่คำนวณเป็นราคาไม่ได้ (อ่านสูตรไม่ออก เช่น `abc`/`1,200` · สูตร `%`/`+`/`-` แต่ไม่มีราคาระดับ 0 หรือเป็น 0 · ผลไม่เกิน 0) — แถวเหล่านี้ถูกเก็บไว้แต่ไม่มีราคา ปุ่มพิมพ์ปิด · ไปตั้งราคาระดับ 9 / ระดับ 0 ใน ProMaxx ให้ถูก แล้วกด Admin → อัปเดตข้อมูลโปรโมชั่น |
| หน้าเว็บ: สินค้าอยู่ในตารางแต่ช่อง Promotion เป็น "ยังไม่มีราคาโปร" และปุ่มพิมพ์ปิด (เห็นเมื่อกด "แสดงรายการที่ไม่มีราคา") | สินค้า × หน่วยนั้นไม่มีราคาระดับ 9 ใน ProMaxx (หรือสูตรใช้ไม่ได้ — ดูแถวก่อนหน้า) · ตรวจที่รายงาน R05.105 ว่าระดับ 9 มี "สูตรราคา" หรือไม่ |
| หน้าเว็บ: ไม่เห็นโปร `BMSs 490 free S00159` / `200776 MYBACIN` ที่ยังใช้งานอยู่ใน ProMaxx | ปกติ — เป็น **โปรแถม** (มีของแถมใน `PROFREEITEM`) ไม่ทำป้าย (ผู้ใช้สั่ง 2026-12-02 — โปร "ซื้อ 1 แถม 1" ก็ถูกตัดด้วย) · Agent ไม่ส่งขึ้นตารางโดยตั้งใจ และนับรวมใน `skipped_promotions` (หน้าเว็บเคยแสดงโน้ต "มี N โปรโมชั่นที่ไม่แสดง…" — ผู้ใช้สั่งเอาออกแล้ว 2026-12-02 ตอนนี้ไม่แสดงที่ไหน) · `--dry-run` และ `promotion-agent.log` (`Gift promotions not shown as labels …`) บอกชื่อโปรที่ตัด · ถ้าโปรไหนต้องมีป้ายแต่ถูกตัด → รันคำสั่งใน [docs/promotion-ssms-queries.md](docs/promotion-ssms-queries.md) แล้วส่งผลให้ผู้พัฒนา (อย่าแก้ฐานข้อมูล ProMaxx) |
| หน้าเว็บ: โปรอื่นที่ลิสต์สินค้าครบแต่ลดจริงแค่บาง SKU (ราคาระดับ 9 มีแค่บางรายการ) | ปกติ — ProMaxx ลิสต์สินค้าที่ "นับตามเงื่อนไข" ทั้งชุด แต่ลดราคาจริงเฉพาะแถวที่มีราคาระดับ 9 · หน้าเว็บซ่อนแถวที่ไม่มีราคานั้นตั้งต้นและขึ้นป้าย "ซ่อน N รายการที่ไม่มีราคา" ที่หัวโปร (กดปุ่ม "แสดงรายการที่ไม่มีราคา" เพื่อดูทั้งหมด) · ถ้ายังเห็น SKU ที่ไม่ควรลดพร้อมราคา ฿ แปลว่าแถวนั้นมีราคาระดับ 9 จริง → ตรวจใน R05.105 |
| หน้าเว็บ: การ์ดโปรไม่มีบรรทัดเงื่อนไข (เช่น "ได้ส่วนลดทุกชิ้น") | ① ยังไม่ได้รัน `promotion-setup.sql` ใหม่ / ยังไม่ได้รีสตาร์ท Agent / ยังไม่ได้กด Admin อัปเดตข้อมูลโปรโมชั่น → ทำตามหัวข้อ "อัปเดต Agent" ข้อ 5 ② ชุดค่าตัวเลือกของโปรนั้นยังไม่มีข้อความที่ผู้ใช้ยืนยัน (ปัจจุบันยืนยันชุดเดียว) → รัน `--dry-run` ดูบรรทัด `ชุดค่าตัวเลือกโปร` หรือคำสั่งข้อ 6 ใน [docs/promotion-ssms-queries.md](docs/promotion-ssms-queries.md) แล้วส่ง "ชุดค่า → ข้อความที่ ProMaxx แสดง" ให้ผู้พัฒนา · ระบบไม่เดาและไม่แสดงเลขดิบโดยตั้งใจ ③ บรรทัด "ทุกๆ x บาท" ไม่ขึ้น: ยังไม่ได้ GRANT `PROCONDITIONVALUE` (ดูขั้นที่ 1) หรือโปรนั้นมีหลายช่วงเงื่อนไข/ตัวดำเนินการที่ไม่ใช่ `>=` (ดู `--dry-run` บรรทัด `ใช้ไม่ได้`) |
| หน้าเว็บ: แถบแดงตรวจโปรโมชั่นล้มเหลว / ข้อมูลเก่ากว่า 1 วัน | ดู `promotion-agent.log` ตามตารางนี้ แล้วกด Admin → อัปเดตข้อมูลโปรโมชั่น |
| ตารางเว็บไม่มีสินค้าโปรที่เห็นใน ProMaxx | โปรแบบ **ทั้งร้าน / กลุ่มสินค้า** ไม่มี SKU เจาะจง และ **โปรแถม** (มีของแถมใน `PROFREEITEM` ไม่ว่ารูปแบบใด รวม "ซื้อ 1 แถม 1") ระบบข้ามโดยตั้งใจ (นับเก็บไว้ใน `skipped_promotions` ตามคำสั่ง SQL ขั้นที่ 5 — ไม่แสดงบนหน้าเว็บแล้ว) · โปรที่ `FACTIVE = 0` หรือวันที่สิ้นสุดผ่านแล้วไม่แสดง · สินค้าที่ไม่ใช้งาน/ไม่แสดงในรายงาน (`FUSED`/`FShowOnReport`) และ DEPOSIT ถูกตัด |

## ข้อกำหนดที่ห้ามละเมิด

- 🚨 **MSSQL ของ ProMaxx: SELECT เท่านั้น** ห้ามเพิ่ม/แก้/สร้าง view/index/procedure/ตารางพักใดๆ · Agent ผ่านด่าน `assertReadOnlySql()` ทุกคำสั่ง (ปฏิเสธ `;` และคำเขียนแม้อยู่ในสตริง) · ทดสอบสิทธิ์ด้วย `HAS_PERMS_BY_NAME` **ห้ามลองเขียนจริง**
- 🚨 ห้ามให้เบราว์เซอร์ต่อ MSSQL / เปิดพอร์ต 1433 ออกอินเทอร์เน็ต — Agent ต่อออกอย่างเดียว
- ห้ามเพิ่มรอบ SELECT ตามเวลา (`setInterval`) ที่ทำให้ Agent ถาม MSSQL กลับมา — ผู้ใช้กำหนดไว้ที่ วันละครั้ง + ปุ่ม Admin
- เมื่อ SQL ของ Agent นี้เปลี่ยน ต้องแก้ตารางสิทธิ์ใน `docs/mssql-readonly-grants.md` ด้วย
- 🚨 **`ITEMPRICELEVEL` อ่านเฉพาะระดับ 9 (ราคาโปร) และ 0 (ฐานของสูตร) เท่านั้น** — ระดับ 4 = ราคาทุน ห้ามอ่านหรือส่งขึ้น Supabase (มีเทสตรวจ)
