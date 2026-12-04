# สิทธิ์ SQL Server ของบัญชีอ่านอย่างเดียว (`web_readonly`) — Agent Price / Stock / Pending / Promotion / Customer

> เพิ่ม 2026-11-18 (Asia/Bangkok) หลังเหตุ Price Agent อ่าน ProMaxx ไม่ได้เพราะสิทธิ์ถูกถอน — ดู [บันทึกเหตุการณ์](#บันทึกเหตุการณ์-2026-11-18)

## สรุปสั้น

- Agent ทั้ง 5 ตัวบนเครื่องร้าน (**Pending, Stock, Price, Promotion, Customer**) ใช้ login เดียวกันจากไฟล์ `.env` (`MSSQL_USER` — ตามคู่มือคือ `web_readonly`) และรวมกันต้องอ่าน **20 ตาราง** (Promotion อ่าน 9 ตาราง · Customer อ่าน 5 ตารางจากรายงาน R06.158 โดยใช้ `TRANS`, `TRANDETAILITEM`, `VOUCHER`, `ITEMS` ร่วมกับ Agent อื่น และเพิ่มตาราง `PERSON` 1 ตาราง — ดู [คู่มือ Customer](../วิธีติดตั้ง-agent-ลูกค้า.md))
- ใครแก้ `GRANT` / `REVOKE` / สร้าง user ใหม่ของ login นี้ (เช่น เอาไปใช้กับโปรเจ็คอื่น) จะกระทบ Agent ทั้ง 5 ตัวโดยไม่มีสัญญาณ: Pending/Stock/Customer ถาม ProMaxx เฉพาะตอนมีคนเปิดหน้า ส่วน Price ถามวันละครั้ง 08:00 น. และ Promotion วันละครั้ง 08:05 น. (สองตัวหลังไม่ลองซ้ำเมื่อล้ม)
- **หลังแก้สิทธิ์ของ login นี้ทุกครั้ง ให้รัน [query ตรวจสิทธิ์](#ตรวจสิทธิ์-อ่านอย่างเดียว) ก่อนปิดงาน**

## ตารางที่แต่ละ Agent ต้องอ่าน

อ้างอิงจาก SQL ในโค้ดจริง: `PRICE_SQL` ใน `price-agent.mjs`, `STOCK_SQL` ใน `stock-agent.mjs`, `TRANSFER_SQL` ใน `pending-docs-agent.mjs`, `PROMOTION_SQL` + `PROMOTION_SKIPPED_SQL` + `PROMOTION_CONDITION_SQL` + `PROMOTION_FREE_ITEMS_SQL` ใน `promotion-agent.mjs`, `CUSTOMER_HISTORY_SQL` ใน `customer-agent.mjs` — **แก้ SQL ของ Agent ตัวไหน ต้องแก้ตารางนี้ด้วย**

| ตาราง | Pending | Stock | Price | Promotion | Customer | หมายเหตุ |
| --- | :---: | :---: | :---: | :---: | :---: | --- |
| `TRANS` | ✓ | ✓ |  |  | ✓ |  |
| `VOUCHER` | ✓ | ✓ |  |  | ✓ |  |
| `TRANDETAILITEM` | ✓ | ✓ |  |  | ✓ |  |
| `WAREHOUSE` | ✓ | ✓ |  |  |  |  |
| `ITEMS` | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| `TRANEXTRAINFO` | ✓ |  |  |  |  |  |
| `BRANCH` | ✓ |  |  |  |  |  |
| `ITEMUNIT` |  | ✓ | ✓ | ✓ |  |  |
| `UNITNAME` |  | ✓ | ✓ | ✓ |  |  |
| `ITEMPRICELEVEL` |  | ✓ |  | ✓ |  | Stock อ่านเฉพาะระดับ 0 · **Promotion อ่านเฉพาะระดับ 0 และ 9** (ระดับ 9 = ราคาโปร ค่าอยู่ที่ `FMLPRICE` ซึ่งเป็นสูตรราคา ส่วนระดับ 0 เป็นฐานของสูตร `%`/`+`/`-`) แต่ `GRANT` ได้ทั้งตารางเท่านั้น (จำกัดแถวต้องสร้าง view ซึ่งห้ามทำใน ProMaxx) ตามหน้า Edit Price และรายงาน R05.105 ระดับ 4 คือทุน ตารางนี้จึงมีราคาทุนด้วย — Agent ต้องไม่อ่านระดับอื่น (มีเทสตรวจเลข `LEVELNO` ใน SQL) |
| `ITEMPRICELEVELONBRANCH` |  | ✓ |  |  |  | เช่นเดียวกับ `ITEMPRICELEVEL` |
| `COMPANY` |  | ✓ |  |  |  | Stock อ่านคอลัมน์เดียวคือ `WORKSYSBRANCHID` (`stock-agent.mjs:82`) จึงให้สิทธิ์ระดับคอลัมน์ได้ |
| `ITEMBARCODE` |  |  | ✓ |  |  |  |
| `ITEMGROUPL1` |  |  | ✓ |  |  | ใช้ดึงชื่อหมวด (`GROUPNAME`) |
| `PROMOTION` |  |  |  | ✓ |  | หัวโปร: วันเริ่ม/สิ้นสุด รูปแบบ (`PROWIZARDID`) เงื่อนไขสาขา/วัน/สมาชิก |
| `PROSELECTITEM` |  |  |  | ✓ |  | สินค้าที่เข้าร่วม ประเภท `I` (เดี่ยว) / `L` (รายการ) / `G` (กลุ่ม) |
| `PROSELECTITEMLIST` |  |  |  | ✓ |  | รายการสินค้าของโปรแบบ list (`L`) |
| `PROFREEITEM` |  |  |  | ✓ |  | จำนวนแถม (`SUM(QUANTITY)`), รายการสินค้าแถม (`PROMOTION_FREE_ITEMS_SQL` ดึง SKU/ชื่อ/หน่วย/จำนวน เพื่อแสดงบนการ์ดข้อมูลและ Popup) และตรวจว่าโปรมีของแถมหรือไม่ (`GIFT_PROMOTION_PREDICATE`) |
| `PROCONDITIONVALUE` |  |  |  | ✓ |  | จำนวนที่เงื่อนไขของโปรกำหนด — อ่านเฉพาะ `SYSPROMOTIONID`, `SYSCONDITIONNO`, `VALUEA`, `OPERATOR` (x ของ "ลดเฉพาะ x บาทแรก" / "ทุกๆ x บาท" = `VALUEA` · ตารางนี้มีคอลัมน์ผลลัพธ์อื่นด้วย — `PROFIXPRICE`, `PROFML…`, `PROFIXPRICELEVEL` — **ไม่อ่าน**) · **ยังไม่ได้ GRANT = Agent ข้ามเฉพาะจำนวนเงิน (ไม่ล้มทั้งรอบ)** การ์ดข้อมูล (`200776 MYBACIN` 11/1/1 · `BMSs 490 free S00159` 11/2/1) ยังขึ้นหน้าเว็บตามปกติ แต่บรรทัด "ลดเฉพาะ x บาทแรก" / "ซื้อครบ x บาท" จะไม่ขึ้น — ต้องรัน GRANT บรรทัดนี้เพื่อให้แสดงจำนวนเงิน (เพิ่ม 2026-12-02) |
| `PERSON` |  |  |  |  | ✓ | ประวัติลูกค้า (R06.158) — อ่านเฉพาะ `SYSPERSONID`, `PERSONID`, `FNAME`, `LNAME` เพื่ออัปเดตตาราง `customer_history` (เพิ่ม 2026-12-04) |

รวม: Pending 7 · Stock 10 · Price 5 · Promotion 9 · Customer 5 · ไม่ซ้ำกัน **20 ตาราง**

## ตรวจสิทธิ์ (อ่านอย่างเดียว)

เข้า SSMS ด้วยบัญชีเดียวกับที่อยู่ใน `.env` (`MSSQL_USER`) เลือกฐานข้อมูลของ ProMaxx แล้วรัน — เป็นการถามว่ามีสิทธิ์อะไร ไม่ได้ลองเขียน:

```sql
SELECT t.name AS table_name, t.used_by,
       HAS_PERMS_BY_NAME('dbo.' + t.name, 'OBJECT', 'SELECT') AS can_select
FROM (VALUES
  ('TRANS','Pending, Stock, Customer'),   ('VOUCHER','Pending, Stock, Customer'),
  ('TRANDETAILITEM','Pending, Stock, Customer'), ('WAREHOUSE','Pending, Stock'),
  ('ITEMS','Pending, Stock, Price, Promotion, Customer'), ('TRANEXTRAINFO','Pending'),
  ('BRANCH','Pending'),                ('ITEMUNIT','Stock, Price, Promotion'),
  ('UNITNAME','Stock, Price, Promotion'), ('ITEMPRICELEVEL','Stock, Promotion'),
  ('ITEMPRICELEVELONBRANCH','Stock'),  ('COMPANY','Stock'),
  ('ITEMBARCODE','Price'),             ('ITEMGROUPL1','Price'),
  ('PROMOTION','Promotion'),           ('PROSELECTITEM','Promotion'),
  ('PROSELECTITEMLIST','Promotion'),   ('PROFREEITEM','Promotion'),
  ('PROCONDITIONVALUE','Promotion'),   ('PERSON','Customer')
) AS t(name, used_by)
ORDER BY can_select, t.name;
```

- ตารางที่ไม่ใช่ `1` จะอยู่บนสุด · `0` หรือ `NULL` = ยังไม่มีสิทธิ์ (หรือตารางไม่ได้อยู่ใน schema `dbo` — เช็กด้วย `SELECT TABLE_SCHEMA, TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = '<ชื่อตาราง>';`)
- **`COMPANY` ขึ้น `0` เป็นเรื่องปกติ** เมื่อให้สิทธิ์ระดับคอลัมน์ เพราะตัวเช็กนี้ดูระดับตาราง ให้ยืนยันด้วย log ของ Stock Agent แทน (ดู [ทดสอบ Stock](#ทดสอบแต่ละ-agent))
- ⚠️ **ห้ามทดสอบสิทธิ์ด้วยการลองเขียนข้อมูลจริง**

## ให้สิทธิ์ (GRANT)

รันใน SSMS ด้วยบัญชี admin **ช่วงร้านปิดหรือคนน้อย** `GRANT` ซ้ำได้ไม่ error จึงรันทั้งชุดได้ทุกครั้ง แก้ `web_readonly` ให้ตรงกับ database user ของ `MSSQL_USER` (ไม่แน่ใจให้รัน `SELECT USER_NAME();` ในหน้าต่างที่ล็อกอินด้วยบัญชีนั้น):

```sql
SET LOCK_TIMEOUT 3000;
USE [<ชื่อฐานข้อมูลของ ProMaxx>];   -- ค่าเดียวกับ MSSQL_DATABASE ใน .env
GO
GRANT SELECT ON dbo.TRANS                     TO web_readonly;
GRANT SELECT ON dbo.VOUCHER                   TO web_readonly;
GRANT SELECT ON dbo.TRANDETAILITEM            TO web_readonly;
GRANT SELECT ON dbo.WAREHOUSE                 TO web_readonly;
GRANT SELECT ON dbo.ITEMS                     TO web_readonly;
GRANT SELECT ON dbo.TRANEXTRAINFO             TO web_readonly;
GRANT SELECT ON dbo.BRANCH                    TO web_readonly;
GRANT SELECT ON dbo.ITEMUNIT                  TO web_readonly;
GRANT SELECT ON dbo.UNITNAME                  TO web_readonly;
GRANT SELECT ON dbo.ITEMPRICELEVEL            TO web_readonly;
GRANT SELECT ON dbo.ITEMPRICELEVELONBRANCH    TO web_readonly;
GRANT SELECT ON dbo.COMPANY (WORKSYSBRANCHID) TO web_readonly;
GRANT SELECT ON dbo.ITEMBARCODE               TO web_readonly;
GRANT SELECT ON dbo.ITEMGROUPL1               TO web_readonly;
GRANT SELECT ON dbo.PROMOTION                 TO web_readonly;
GRANT SELECT ON dbo.PROSELECTITEM             TO web_readonly;
GRANT SELECT ON dbo.PROSELECTITEMLIST         TO web_readonly;
GRANT SELECT ON dbo.PROFREEITEM               TO web_readonly;
GRANT SELECT ON dbo.PROCONDITIONVALUE         TO web_readonly;
GRANT SELECT ON dbo.PERSON                    TO web_readonly;
```

- `SET LOCK_TIMEOUT 3000` — `GRANT` ต้องขอล็อกตารางแป๊บเดียว ถ้าตารางกำลังถูกรายงานหนักอ่านอยู่ คำสั่งจะยกเลิกตัวเองหลัง 3 วินาที แทนที่จะรอจนคำสั่งของ POS ต้องต่อคิว · ขึ้น `Lock request time out period exceeded` → รอจังหวะแล้วรันเฉพาะบรรทัดที่ยังไม่ผ่านซ้ำ
- เป็นการให้สิทธิ์ "ผู้ใช้" อ่านอย่างเดียว ไม่ได้สร้างหรือแก้ตาราง ข้อมูล หรือ view ใน ProMaxx
- 5 บรรทัดก่อนสุดท้าย (`PROMOTION`…`PROCONDITIONVALUE`) เป็นของ Agent Promotion · บรรทัดสุดท้าย (`PERSON`) เป็นของ Agent Customer (`TRANS`, `VOUCHER`, `TRANDETAILITEM`, `ITEMS` ใช้ร่วมกับ Agent เดิมอยู่แล้ว) · ถ้าวันหนึ่งพบว่าต้องอ่านตารางอื่นเพิ่ม ให้เติมในตารางสิทธิ์ query ตรวจ และสคริปต์นี้พร้อมกัน
- ถ้าถูก `DENY` ไว้ด้วย `GRANT` จะไม่ช่วย (`DENY` ชนะ) ให้ตรวจ `sys.database_permissions` ของตารางนั้น

## ทดสอบแต่ละ Agent

| Agent | วิธีทดสอบที่ใช้ได้จริง | สัญญาณผ่าน |
| --- | --- | --- |
| **Price** | `node price-agent.mjs --dry-run` (อ่านอย่างเดียว ไม่เขียน Supabase) แล้วกด Admin → **ดึงข้อมูลล่าสุด** | `Dry run: N products ...` และใน `price-agent.log` มีบรรทัด `Admin request ... — ...` |
| **Stock** | เปิดหน้า Stock บนเว็บหรือกดรีเฟรช แล้วดู `stock-agent.log` | `อ่านได้ N รายการ (… วิ) · คลังสินค้า … · SRC … · KKL … · SSS …` ตามด้วย `✅ ส่งชุดใหม่` หรือ `✓ ข้อมูลเหมือนเดิม ไม่ส่งซ้ำ` |
| **Pending** | เปิดหน้า Pending บนเว็บแล้วกด 🔄 | ตารางโหลดและไม่มีข้อความผิดพลาด |
| **Promotion** | `node promotion-agent.mjs --dry-run` (อ่านอย่างเดียว ไม่เขียน Supabase · ไม่มี lock จึงรันได้แม้ Agent ตัวจริงเปิดอยู่) แล้วกดอัปเดตโปรโมชั่นจาก Admin | `Dry run: N rows from M promotions ...` และใน `promotion-agent.log` มีบรรทัด `Admin request ... — ...` |
| **Customer** | `node customer-agent.mjs --dry-run` (อ่านอย่างเดียว ไม่เขียน Supabase · ไม่มี lock จึงรันได้แม้ Agent ตัวจริงเปิดอยู่) แล้วเปิดหน้า Customer หรือกดดึงข้อมูลล่าสุด | `รายการสุทธิ (ลูกค้า+SKU) N แถว` และใน `customer-agent.log` มี `✅ ...` หรือ `✓ ... ข้อมูลเหมือนเดิม ไม่เขียนซ้ำ` |

⚠️ **`node stock-agent.mjs --dry-run` อาจไม่ได้ทดสอบอะไร:** Stock Agent ขอ lock ก่อนทุกโหมด (`acquireStockAgentLock` ใน `main()`) ถ้า Agent ตัวจริงเปิดค้างอยู่บนเครื่องเดียวกัน (ปกติเปิดพร้อม Pending) คำสั่งจะพิมพ์ `Stock Agent อีกตัวกำลังทำงานอยู่บนเครื่องนี้ — ไม่เปิดตัวซ้ำ` แล้วออกทันที **ข้อความนี้ไม่ได้แปลว่าผ่าน** — ให้ทดสอบผ่านหน้าเว็บ + `stock-agent.log` ตามตาราง (Price / Promotion / Customer ไม่ขอ lock ใน `--dry-run` จึงทดสอบอ่าน MSSQL ได้เสมอ)

## อาการเมื่อสิทธิ์หาย (จะเห็นอะไร)

| ที่เห็น | แปลว่า |
| --- | --- |
| หน้า Price มีแถบแดง **"ตรวจราคาล้มเหลว"** | รอบล่าสุดของ Price Agent ล้ม หรือไม่ได้ตรวจสำเร็จเกิน 25 ชั่วโมง (รายละเอียดอยู่ใน tooltip ของแถบ) · popup 💰 Update Price จะไม่มีสินค้าที่ราคาเปลี่ยนของรอบนั้น |
| `price-agent.log` มี `RequestError EREQUEST: The SELECT permission was denied on the object '<ตาราง>', database '<ฐาน>', schema 'dbo'.` | ตารางที่ชื่อในข้อความนั้นยังไม่มีสิทธิ์ (SQL Server รายงานตารางแรกที่เจอเท่านั้น — แก้แล้วให้รันตรวจ 20 ตารางซ้ำ) |
| `stock-agent.log` มีบรรทัด `❌ ...` ที่มี `permission was denied` | Stock Agent อ่านไม่ได้ · หน้า Stock จะค้างที่ข้อมูลชุดล่าสุดที่ซิงค์สำเร็จ |
| `promotion-agent.log` มี `The SELECT permission was denied on the object 'PROMOTION'` (หรือตารางโปรอื่น) | Agent Promotion อ่านไม่ได้ · หน้า Promotion จะค้างที่ข้อมูลชุดล่าสุดที่ซิงค์สำเร็จ (ไม่กระทบ Price/Stock/Pending/Customer เพราะแยก Agent และตารางสถานะกัน) |
| `promotion-agent.log` มี `⚠️ PROCONDITIONVALUE: ยังไม่มีสิทธิ์ SELECT — ข้ามจำนวนที่เงื่อนไขกำหนด …` (หรือ `--dry-run` ขึ้น `⚠️ อ่านตาราง PROCONDITIONVALUE ไม่ได้`) | **ไม่กระทบการซิงค์โปร** — Agent ข้ามเฉพาะจำนวนเงิน/จำนวนของเงื่อนไข (`condition_amount` เป็น NULL) หน้าเว็บทำงานปกติ และการ์ดข้อมูลทั้งสองชุด (`200776 MYBACIN` 11/1/1 และ `BMSs 490 free S00159` 11/2/1 — ผู้ใช้สั่ง 2026-12-03) ยังขึ้นเป็นการ์ดข้อมูลอย่างเดียวไม่ว่ามีสิทธิ์หรือไม่ เพียงไม่มีบรรทัด "ลดเฉพาะ x บาทแรก" / "ซื้อครบ x บาท" · แก้: รัน `GRANT SELECT ON dbo.PROCONDITIONVALUE TO web_readonly;` (ดูหัวข้อ GRANT) แล้วกด Admin อัปเดตข้อมูลโปรโมชั่น 1 ครั้ง |
| `customer-agent.log` มี `The SELECT permission was denied on the object 'PERSON'` (หรือตารางที่เกี่ยวข้อง) | Customer Agent อ่านไม่ได้ · หน้า Customer ขึ้น `login นี้ไม่มีสิทธิ์อ่านตารางที่ต้องใช้` และยังค้นหาข้อมูลเดิมที่มีอยู่ได้ · แก้: รัน `GRANT SELECT ON dbo.PERSON TO web_readonly;` แล้วกดดึงข้อมูลล่าสุดบนหน้า Customer |
| หน้า Pending/Stock/Customer ขึ้นข้อความเครื่องในร้านผิดพลาด | ดู log ของ Agent นั้นบนเครื่องร้าน |

แบนเนอร์ **ไม่ใช่เครื่องมือตรวจสุขภาพของ Agent ทั้งหมด:** ถ้าหลัง Agent ล้มมีคนอัปโหลด R05.106 ผ่าน Admin (CSV) สำเร็จ ฐานข้อมูลจะถือว่าตรวจข้อมูลสดแล้ว (`last_checked_at` ใหม่ และล้าง `last_error`) แถบจะหายทั้งที่ Agent ยังอ่าน SQL Server ไม่ได้ — ปัญหาจะโผล่อีกครั้งตอนรอบ 08:00 ถัดไป หรือดูได้จาก `price-agent.log` เสมอ

## ความเสี่ยงของการใช้บัญชีเดียวร่วมกันหลายโปรเจ็ค

| ทางเลือก | ข้อดี | ข้อเสีย |
| --- | --- | --- |
| ใช้ `web_readonly` ร่วมกัน (ปัจจุบัน) | จัดการง่าย ไม่ต้องสร้างบัญชีเพิ่ม | แก้ของโปรเจ็คหนึ่งกระทบอีกโปรเจ็คแบบเงียบ ๆ และทุกโปรเจ็คที่ใช้บัญชีนี้อ่านได้ครบทั้ง 19 ตาราง รวมใบโอน ข้อมูลบริษัท ราคาทุกระดับ และข้อมูลโปรโมชั่น |
| **แยกบัญชีต่อโปรเจ็ค (แนะนำระยะยาว)** | แก้ฝั่งหนึ่งไม่ชนอีกฝั่ง และแต่ละโปรเจ็คอ่านได้เฉพาะตารางของตัวเอง | มีบัญชีและรหัสให้ดูแลเพิ่ม ต้องเปลี่ยนค่าเชื่อมต่อของโปรเจ็คที่ย้าย |

Agent ทั้ง 4 ตัวอ่านค่าเชื่อมต่อจาก `.env` ไฟล์เดียว (`buildMssqlConfig` ใน `mssql-readonly.mjs`) การคง `web_readonly` ไว้กับ Agent แล้วสร้างบัญชีใหม่ให้โปรเจ็คอื่น จึงไม่ต้องแก้ `.env` ที่เครื่องร้าน · สร้างบัญชีด้วยรูปแบบเดียวกับ [คู่มือ Pending](../วิธีติดตั้ง-agent-เอกสารค้าง.md) (`CREATE LOGIN` → `CREATE USER` → `GRANT SELECT` เฉพาะตารางที่โปรเจ็คนั้นใช้)

## บันทึกเหตุการณ์ 2026-11-18

- **อาการ:** popup 💰 Update Price ไม่มีสินค้าที่ราคาเปลี่ยนของวันนั้น
- **สาเหตุ:** วันที่ 17 พ.ย. มีการแก้ `GRANT` ของ `web_readonly` เพื่อใช้กับโปรเจ็คอื่น ทำให้ Agent เสียสิทธิ์ 4 ตาราง คือ `ITEMGROUPL1` (Price) กับ `COMPANY`, `ITEMPRICELEVEL`, `ITEMPRICELEVELONBRANCH` (Stock) ส่วนอีก 10 ตารางยังมีสิทธิ์ (ตารางทั้ง 5 ของ Price สร้างพร้อมกันเมื่อปี 2023 ไม่ได้ถูกสร้างใหม่) รอบ 08:00 ของ Price วันที่ 18 พ.ย. ได้ `The SELECT permission was denied on the object 'ITEMGROUPL1'` จึงไม่มีข้อมูลเข้า Supabase ไม่มีการเทียบราคา และไม่มี log ราคาเปลี่ยน
- **ทำไมไม่มีใครรู้:** Agent ไม่ลองซ้ำเมื่ออ่านล้ม (ตั้งใจ เพื่อไม่ถาม MSSQL ของ POS ซ้ำ) และหน้าเว็บไม่แสดงอะไร จนพนักงานเห็นว่า popup ว่าง
- **ตรวจพบจาก:** `price-agent.log` บรรทัดเดียว + query ตรวจสิทธิ์ 14 ตาราง (ตรวจฝั่ง DB แล้วพบว่าฟังก์ชันและ log ถูกต้อง สาเหตุไม่ได้อยู่ที่โค้ดหรือการเขียน log)
- **แก้:** `GRANT SELECT` 4 ตารางข้างต้น (`COMPANY` ระดับคอลัมน์ `WORKSYSBRANCHID`)
- **ยืนยัน:** Price `--dry-run` อ่านได้ 10,908 รายการ · Stock อ่านได้ 19,544 รายการแล้ว `✅ ส่งชุดใหม่` · Pending ตรวจสิทธิ์ครบทั้ง 7 ตาราง
- **มาตรการที่เพิ่ม:** แบนเนอร์ "ตรวจราคาล้มเหลว" ในหน้า Price (ดู [คู่มือ Price](../วิธีติดตั้ง-agent-ราคา.md)) · เอกสารนี้ · ข้อควรระวังเรื่อง `--dry-run` ของ Stock
