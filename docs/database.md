# Database & CSV/Excel Import — รายละเอียดเต็ม

> เอกสารนี้แยกออกมาจาก `CLAUDE.md` (root) เพื่อลด context ที่โหลดทุกเซสชัน — อ่านไฟล์นี้เมื่อแตะโค้ดที่เกี่ยวกับตาราง `products` / `product_category` / `stock` / `customer_history`, ฟีเจอร์ "เลือกตามหมวด", หรือการอัปโหลด CSV/XLSX ใดๆ ก็ตาม ส่วนกฎย่อ + คำเตือนสำคัญที่สุดยังอยู่ใน root `CLAUDE.md` หัวข้อ "Database (Supabase)" เหมือนเดิม

## Products (`products` table)

### Price MSSQL Agent (2026-11-10)

`price-agent.mjs` replaces the scheduled R05.106 CSV export/upload for Price. It SELECTs the seven report fields from MSSQL once daily at **08:00 Asia/Bangkok**, or for an explicit **Admin → ดึงข้อมูลล่าสุด** badge request. Normal startup, navigation, focus and idle polls never query MSSQL. `PRICE_POLL_SECONDS` is retired. The Agent compares a durable hash through `mark_price_unchanged`; changed snapshots use the service-role-only `sync_price_products` RPC. Setup: `price-agent-setup.sql`; installation: `วิธีติดตั้ง-agent-ราคา.md`.

The setup changes the existing `swap_products_from_import()` entry point to diff by barcode. It calls `log_price_changes()` before mutations, preserves IDs/timestamps of unchanged rows, and commits staging, products, notifications and `price_sync` together. CSV/web callers retain the integer return contract and invalidate the Agent hash when products change. Only `price_sync` is published; `data_version` changes only when products change. `usePriceSync` observes status across navigation and refreshes searches, category lists and saved products on a new version.

Only the Admin badge calls `request_price_refresh()` (the existing client-side Admin gate). This minimal definer RPC queues one outstanding request globally and throttles new requests to 10 seconds; it cannot update products. Agent-only RPCs acknowledge success atomically with the hash/snapshot through explicit overloads with `p_request_id`, or durably record failure via `complete_price_refresh`. The Agent observes requests via Realtime plus a 10-second Supabase-only queue poll. Jobs are serialized and repeated/stale status events cannot repeat a SELECT. `claim_price_scheduled_run` persists each day's claim before the daily query, preventing duplicates after restart. Missed daily runs are not caught up outside 08:00; explicit pending Admin requests are caught up on startup. Failed MSSQL attempts wait for another Admin request/the next daily run rather than polling MSSQL again.

Stop the old scheduled R05.106 writer before enabling this Agent. Do not re-run the old bot's `products-import-swap.sql` over this version. The historical CSV/swap descriptions below describe the system before Agent installation; the CSV parser and column contract remain applicable.

**Table: `products`** (barcode, sku, name, unit, price, category, updated_at)
- RLS: `public read` (SELECT) + `public write` (ALL)
- Search: queries Supabase directly — NOT client-side filter
- On mount: fetches only latest `updated_at` for timestamp display
- ⛔ **ปุ่ม Admin `Upload R05.106` แบบเดิม (delete-all → insert) ถูกตัดออกทั้งชุด (2569-09-06)** · คนเขียนประจำคือ `upload-products.mjs` ใน [it-anin/botr05106](https://github.com/it-anin/botr05106) ที่รันต่อท้ายบอท export ด้วย staging + RPC swap (รายละเอียดหัวข้อถัดไป)
- 🔄 **ยกเว้นอัปโหลดด่วนด้วยมือ (2569-09-25)** — ⚙️ Admin → `📤 Upload R05.106` ผ่าน RPC `upload_products_from_web` ที่จบที่ swap ตัวเดียวกับบอท (หัวข้อ "อัปโหลดด่วนจากหน้าเว็บ" ด้านล่าง) — **ห้ามกลับไปเขียน `products` ตรงจากเว็บ**
- เดิมหน้าเว็บใช้ **delete-all + insert** ซึ่งไม่ atomic (insert พังกลางทางตารางจะว่าง) — เป็นเหตุผลหนึ่งที่ตัดออก อีกเหตุผลคือ 2 ทางเขียนตารางเดียวกันเสี่ยงอัปโหลดซ้ำซ้อนและต้องซิงค์ mapping คอลัมน์ข้าม repo

### Products CSV — รูปแบบไฟล์ R05.106

**Products CSV** — เรียกไฟล์นี้ว่า **R05.106** (บอทอัปโหลดทุกเช้า · ด่วน: ⚙️ Admin → Upload R05.106):
27 คอลัมน์ · ตรวจกับ export จริง 11 ไฟล์ (พ.ค.–ส.ค. 2569) หัวคอลัมน์นิ่งทุกไฟล์

> 📌 **ชื่อเรียกกลาง = `R05.106`** (ตามเลขรายงานของ Promax) ใช้ชื่อนี้ในโค้ด เอกสาร และ UI ทุกที่
> **ตัวตัดสินคือหัวคอลัมน์ ไม่ใช่ชื่อไฟล์** — `upload-products.mjs` หาไฟล์จาก `CSV_CANDIDATES` (หรือ `--file`) แล้วตรวจหัวคอลัมน์ก่อนแตะ DB เสมอ แบบเดียวกับ `upload-stock.mjs` / `upload-customer-history.mjs`
> ชื่อที่ export กันมาจริงไม่นิ่ง — `05106.CSV`, `R05106.CSV`, `R05.106-26-5-2026.CSV`, `R05106-11082026.CSV` ฯลฯ จึงยึดหัวคอลัมน์เป็นตัวตัดสิน ไม่ใช่ชื่อไฟล์
> ตารางคอลัมน์ด้านล่างยังต้องรู้ไว้ เพราะเป็นสัญญาของข้อมูลที่เข้าตาราง `products` · โค้ดอ่านไฟล์มี 2 ชุด: `upload-products.mjs` (repo `botr05106`) + `r05106.ts` (repo นี้ — ลอกมา ต้องแก้คู่กัน)

| field | idx | คอลัมน์ | header |
|---|---|---|---|
| barcode | 0 | A | `CF_BARCODE` |
| price | 1 | B | `CF_FMLPRICE` |
| sku | 4 | E | `CF_ITEMID` |
| name | 5 | F | `CF_ITEMNAME` |
| unit | 6 | G | `CF_UNITNAME` |
| **base_multiple** | **7** | **H** | `CF_BASEMULTIPLE` |
| **category** | **16** | **Q** | `CF_ITEMGROUPL1_GROUPNAME` |

- **`CF_BASEMULTIPLE` (H) = ตัวคูณหน่วย** — `1` = หน่วยเล็กสุด, `>1` = หน่วยใหญ่ที่บรรจุหลายหน่วยเล็ก
  - ตัวอย่าง SKU 100098 Antacil: `1`=แผง ฿15 · `10`=10แผง ฿116 · `12`=โหล ฿139 · `50`=กล่อง ฿512
  - **เก็บทุกแถวลง DB ไม่กรองตอนอัปโหลด** — ไม่งั้นสแกนบาร์โค้ดกล่องแล้วค้นหาไม่เจอ
  - กรองเหลือ `=1` ที่ **view `v_products_by_category`** เท่านั้น (เฉพาะหน้าเลือกตามหมวด)
  - ข้อมูลจริง: 10,761 คู่ `sku-unit` → กรองแล้วเหลือ **7,905 = 1 ป้ายต่อ SKU พอดี** · ทุก SKU มีแถว `=1` เสมอ ไม่มีตัวไหนหาย
- ⚠️ **หมวดอยู่คอลัมน์ Q ไม่ใช่ C** — คอลัมน์ C คือ `CF_COMMENTS` (โน้ตอิสระ ว่าง 10,792/10,841 แถว ที่เหลือเป็นค่ามั่ว เช่น `บาร์เก่า`, `WEGO`) · โค้ดเดิมอ่าน C มาตลอดจน `products.category` เป็น `'ทั่วไป'` เกือบทั้งตาราง — แก้แล้ว 2569-08-11
- **ค้นคอลัมน์จากชื่อหัวเท่านั้น ไม่มี fallback ตำแหน่ง** — `PRODUCT_CSV_COLUMNS` + `resolveProductCsvColumns()` ใน `upload-products.mjs` (repo `botr05106`) และสำเนาใน `r05106.ts` · ขาดคอลัมน์ไหน throw ก่อนแตะ DB
- ทดสอบแล้วว่ากันไฟล์ผิดได้ด้วยรายงาน Promax ตัวจริงที่หน้าตาใกล้เคียง: `R05.105` (ขาด `CF_BARCODE`), `R01.102` สต๊อค (ขาด `CF_BARCODE` + `CF_FMLPRICE`) — สองตัวนี้คือไฟล์ที่มีโอกาสหยิบผิดจริง
- UTF-8 BOM: ไฟล์จริงมี BOM — parser ทั้ง 2 ชุดตัดเองก่อนเช็คหัว (`readCsvText()` ของบอท / `parseR05106()` ของเว็บ) · เว็บไม่ได้ใช้ PapaParse แล้ว (ถอด dependency 2569-09-06)
- `DELETE` เป็นค่าหมวดที่พบมากสุด (4,818 แถว) — **ไม่กรองออก** เก็บตามไฟล์ เพื่อให้ยังค้นหาเจอ
- ⚠️ **ห้ามสร้างไฟล์ CSV ตัวอย่างสมมติขึ้นมาใหม่** — เดิมมี `sample-products.csv` ที่คอลัมน์ไม่ตรงกับ R05.106 (B เป็น `Brand`) แล้ว `README.md` / `QUICKSTART.md` ก็ไปลอก layout ของไฟล์สมมตินั้นมาเขียนเป็น "รูปแบบไฟล์ CSV" (ราคาอยู่ I) ทำให้เอกสารผิดตามกันทั้งชุด · ลบไฟล์และแก้เอกสารแล้ว 2569-08-11 — ถ้าต้องการไฟล์เทส ให้ใช้ export จริงจาก Promax

### Products — อัปโหลดอัตโนมัติ อยู่คนละ repo แล้ว (ย้ายออก 2569-09-06)

**โค้ดไม่อยู่ repo นี้แล้ว** — `upload-products.mjs` + เทส + `products-import-swap.sql` ย้ายไป **[it-anin/botr05106](https://github.com/it-anin/botr05106)** ซึ่งเป็นบอท Python ที่ automate ProMaxx เพื่อ export ไฟล์นี้อยู่แล้ว (บอท 1 ตัว = 1 โปรเจกต์จบ เหมือน `bot-export` ที่พอร์ต `upload-stock.mjs` เป็น Python ไว้ในตัวเอง และ `Bot-Customer`) · ที่นั่นบอทเรียก uploader ต่อท้ายตอน export เสร็จผ่าน `tools\run_and_upload.ps1` ใน Task Scheduler งานเดียว

> ⚠️ **กลับมามีจุดต้องซิงค์ข้าม repo 1 จุด (2569-09-25)** — `r05106.ts` ลอก parser/หัวคอลัมน์จาก `upload-products.mjs` สำหรับอัปโหลดด่วน · ฝั่งเขียน DB **ไม่ต้องซิงค์** เพราะทั้งคู่จบที่ `swap_products_from_import()` ตัวเดียวกัน (เดิม 2569-09-06 ตัดชุดที่ 2 ออกหมด เพราะปุ่มเก่าเขียน `products` เองคนละวิธี)

**สิ่งที่ยังเป็นเรื่องของ repo นี้ เพราะกระทบตาราง `products` โดยตรง:**

- ตาราง `products_import` + RPC `swap_products_from_import()` อยู่ใน Supabase project เดียวกัน (`eogqnedbdpjuptwlqudn`) — สคริปต์เขียนลงตารางพักทีละ 500 แถวแล้วเรียก RPC สลับเข้า `products` ใน **transaction เดียว** พังตรงไหนก็ rollback หมด ตารางไม่มีทางว่างหรือมีครึ่งเดียว (ต่างจากหน้าเว็บที่ `delete-all → insert` ซึ่งพังแล้วตารางว่าง)
- RPC ใช้ `delete` ไม่ใช่ `truncate` — truncate จับ ACCESS EXCLUSIVE lock จะบล็อกคนที่กำลังค้นหาสินค้าอยู่
- 🚨 **`delete` ใน RPC ต้องมี `WHERE` เสมอ** — Supabase เปิดส่วนขยาย `safeupdate` ไว้ `DELETE` ที่ไม่มี WHERE จะถูกปฏิเสธด้วย `DELETE requires a WHERE clause` (เจอจริงตอนรันของจริงครั้งแรก 2569-09-05 · ตอนนั้น rollback หมด `products` ไม่ถูกแตะเลย) · ฝั่งเว็บไม่เคยเจอเพราะ PostgREST บังคับให้ใส่ filter อยู่แล้ว (`.delete().neq('id', 0)`)
- RPC เขียน `updated_at = now()` ให้ทุกแถว → badge "Last Updated" หน้า Admin แสดงเวลาที่อัปโหลดรอบนั้น (ถ้าปล่อยเป็น NULL badge จะว่างเพราะ `order desc` เอา NULL ขึ้นก่อน)
- `grant execute` ให้ `service_role` เท่านั้น — anon เรียกทีเดียวลบทั้งตารางได้ · เว็บเข้าทางอ้อมผ่าน `upload_products_from_web` (security definer) ที่มีด่านไฟล์หด + ด่านชนบอทก่อนเรียก swap
- ⚠️ **ห้ามตั้ง Task Scheduler อัปโหลดแยกอีกทาง** — เวลาที่ไฟล์ออกไม่แน่นอน (วัดจริงได้ 15:14 และ 18:04 คนละวัน) และ 2 ทางรันพร้อมกันจะแย่งกันเขียน `products`
- 🚫 **ห้ามก๊อป `upload-*.mjs` ไปวางหลายที่** — `upload-customer-history.mjs` มี **3 สำเนาที่โค้ดไม่ตรงกัน** (repo นี้ + `run-upload-stock` เป็นตัวใหม่ · `Bot-Customer` + `Bot-R16` เป็นตัวเก่า) และตัวที่ scheduled เรียกจริงคือ**ตัวเก่า**
- log ทุกบรรทัดถูก mirror ลง `upload-products.log` ข้างสคริปต์ (`.gitignore` มี `*.log`) — ไม่ redirect ใน .bat เพราะจะทำให้รันมือแล้วไม่เห็น progress
- ⚠️ **`parseCSV` ที่คัดลอกจาก `upload-stock.mjs` ไม่ตัด UTF-8 BOM** — ต้องอ่านผ่าน `readCsvText()` ซึ่ง strip BOM ตัวแรกทิ้งให้ ไม่งั้นหัวคอลัมน์แรกจะมี BOM ติดหน้า (`indexOf('CF_BARCODE')` หาไม่เจอ) แล้ว header check fail ทุกวัน · มีเทสกันไว้แล้วใน `upload-products.test.mjs`
- ⚠️ **ตั้ง Task Scheduler เครื่องเดียวเท่านั้น** — 2 เครื่องรันพร้อมกันจะแย่งกัน swap ตารางเดียวกัน (ข้อควรระวังเดียวกับ `upload-stock.mjs`)
- ทดสอบกับไฟล์จริง 2569-09-04: 10,858 แถว ผ่าน header check ครบ ข้าม 0 แถว หน่วยเล็กสุด 7,984 รายการ

#### 🚨 RPC มีบรรทัดที่ repo นี้เพิ่มเข้าไป — re-run ไฟล์จาก repo บอทจะลบทิ้งเงียบ ๆ (2569-09-15)

`swap_products_from_import()` ถูกแก้ด้วยมือใน Supabase SQL Editor ให้เรียก `log_price_changes()` **1 บรรทัด ก่อน** `delete from products`:

```sql
begin
  perform public.log_price_changes();                -- ⬅️ บรรทัดที่ repo นี้เพิ่ม
  delete from public.products where id is not null;
  insert into public.products (...) select ... from public.products_import;
```

- **ทำไมต้องอยู่ก่อน delete** — หลัง delete แล้ว `products` ว่าง join ไม่เจออะไร → log ว่างเงียบ ๆ **ไม่มี error** เป็นวิธีพลาดที่เป็นไปได้มากที่สุด
- **ทำไมไม่ใช้ trigger** — `products` เขียนด้วย DELETE + INSERT ไม่ใช่ UPDATE → `AFTER UPDATE` ไม่มีทางยิงเลย · `AFTER INSERT ON products_import` ก็ไม่ได้เพราะบอทเขียนทีละ 500 แถว trigger จะเห็น staging ที่ยังโหลดไม่ครบ
- ⚠️ **`products-import-swap.sql` ใน [it-anin/botr05106](https://github.com/it-anin/botr05106) ไม่มีบรรทัดนี้** — รันไฟล์นั้นทับเมื่อไหร่ แจ้งเตือนราคาจะหยุดทำงานแบบไม่มีสัญญาณอะไรเลย (ไม่ error ไม่ log แค่ไม่มีแจ้งเตือนอีก) ต้องเพิ่มกลับทุกครั้ง
- ✅ รันใน transaction เดียวกับ swap → swap rollback (แบบ 2569-09-05) log ก็ rollback ด้วย ไม่มีแจ้งเตือนผีของรอบที่ไม่ได้ลงจริง
- นิยามของ `log_price_changes()` + ตาราง `price_change_log` / `price_change_seen` อยู่ที่ `price-change-setup.sql` (repo นี้)

#### คีย์เทียบราคาคือ `barcode` ไม่ใช่ `sku` หรือ `(sku, unit)` (วัดจริง 2569-09-15)

| คีย์ | ค่าไม่ซ้ำ | กลุ่มที่ซ้ำ | แถวในกลุ่มซ้ำ |
|---|---|---|---|
| `sku` | 7,959 | 2,485 | 5,390 |
| `(sku, unit)` | 10,830 | **34** | 68 |
| **`barcode`** | **10,864** | **0** | **0** |

`(sku,unit)` ซ้ำเพราะ SKU เดียวมี EAN 2 ตัวสำหรับแพ็กเดียวกัน (เช่น `100379|ขวด` → `8002660043375` / `8852796916032` ราคาเท่ากันทั้งคู่) — ใน 34 กลุ่มนั้นมี **2 กลุ่มที่ราคาต่างกัน** ซึ่งจะ diff กำกวมถ้าใช้ `(sku,unit)` · `barcode` ไม่ซ้ำเลยสักแถวและไม่มีแถวไหนว่าง จึงเป็นคีย์ธรรมชาติของแถว R05.106

> ยังต้องใส่ `distinct on (barcode)` กันไว้อยู่ดี — "ไม่ซ้ำ" เป็นคุณสมบัติของข้อมูลวันนี้ ไม่มี unique constraint บังคับ

⚠️ **`updated_at` ใช้หาแถวที่ราคาเปลี่ยนไม่ได้** — RPC เขียน `now()` ให้ทุกแถวทุกรอบ (ดูข้อด้านบน) ต้องเทียบราคาตรง ๆ เท่านั้น

### Products — อัปโหลดด่วนจากหน้าเว็บ (⚙️ Admin → Upload R05.106, 2569-09-25)

ราคาเปลี่ยนเร่งด่วน ไม่รอรอบบอท → ปุ่มเฟือง ⚙️ (ทุกหน้า) → รหัส admin (`VITE_ADMIN_PASSWORD`) → modal `⚙️ Admin` → `📤 Upload R05.106` · วันเดียวกันเคยเป็นปุ่มแยกใน `.tagline-row` แล้วผู้ใช้ให้ย้ายรวมเข้า modal admin และถอดส่วนเปิด/ปิดหน้าออกจาก modal

**ไม่ใช่ implementation ที่ 2 ของฝั่งเขียน DB** — เว็บมีแค่ anon key แต่ `swap_products_from_import()` grant ให้ `service_role` เท่านั้น และ `products_import` เปิด RLS แบบไม่มี policy จึงเพิ่ม RPC ตัวกลาง `upload_products_from_web(p_rows jsonb, p_force boolean)` (security definer, anon เรียกได้ — migration `202609250001`) ทำตามลำดับ:

1. `lock table products_import in exclusive mode` → ปฏิเสธถ้ามีแถวพัก `created_at` อายุ < 15 นาที (= บอทอยู่กลางรอบ) · แถวเก่ากว่านั้น = ค้างจาก swap ที่ล้ม ล้างทิ้งได้
2. ลง staging จาก jsonb → ด่านไฟล์หด 20% (ข้ามได้เมื่อ `p_force`)
3. เรียก `swap_products_from_import()` **ตัวเดียวกับบอท** → `log_price_changes()` ทำงาน → ปุ่ม 💰 Update Price ขึ้นแจ้งเตือนเหมือนรอบบอท

ทั้งก้อนเป็น transaction เดียว พังตรงไหนข้อมูลเดิมอยู่ครบ

- ⚠️ **ห้ามกลับไปเขียน `products` ตรงจากเว็บ (delete-all → insert แบบปุ่มเดิม)** — ข้าม `log_price_changes()` = รอบอัปโหลดด่วน (รอบที่ต้องการแจ้งเตือนที่สุด) ไม่ขึ้นแจ้งเตือนเลย + ไม่ atomic
- ⚠️ **RPC ไหนที่ `delete from products_import` ต้องมีด่าน 15 นาทีแบบเดียวกัน** — บอทเขียน staging ทีละ 500 แถวคนละ transaction ถ้าเว็บล้างกลางรอบ บอทจะ insert chunk ที่เหลือแล้ว swap ด้วยข้อมูลครึ่งเดียว
- คอลัมน์ `products_import.created_at` เพิ่มแบบ nullable ก่อนแล้วค่อยตั้ง default — แถวค้างเดิมได้ `NULL` (= ค้าง) · ถ้า `add column ... default now()` ทีเดียว แถวค้างจะได้เวลาตอน migrate แล้วบล็อกเว็บ 15 นาที · บอทไม่ส่งคอลัมน์นี้ → ได้ `now()` เอง
- ด่านไฟล์หดมี 2 ชั้น: หน้าเว็บ confirm (🚨 ถ้าหด > 20%) แล้วส่ง `p_force` · RPC บังคับซ้ำ กันคนเรียก RPC ตรงโดยไม่ผ่านหน้าเว็บ
- ⚠️ anon `statement_timeout` ของ Supabase = 3 วิ — ไฟล์จริง 10,871 แถว ≈ 1.75 MB ส่งใน RPC เดียว ถ้าช้าเกิน Postgres ยกเลิกทั้งก้อน (ข้อมูลเดิมอยู่ครบ แต่อัปโหลดไม่เข้า) · ตอนเพิ่มฟีเจอร์ยังไม่ได้วัดเวลาจริง
- ไม่มีเช็ควันที่ไฟล์ (`isStaleFile` ของบอท) เพราะคนเลือกไฟล์เอง · modal ปิดได้ทาง ✕ เท่านั้น คลิกพื้นหลังไม่ปิด (กันลากเมาส์ออกนอกกล่องแล้ว modal หาย) และ ✕ ถูก disable ระหว่างอัปโหลด (`uploadBusy`) ไม่งั้นผลสำเร็จ/error ไม่มีที่แสดง · สำเร็จแล้ว `fetchLastUpdated()` refetch badge Last Updated
- ปุ่มเลือกไฟล์ = ดีไซน์ **File Card** (แบบที่ 7 จาก `public/r05106-upload-btn-designs.html`, CSS `.r05106-card*`) — บรรทัดล่างบอก `ข้อมูลในระบบ {lastUpdated}` ให้เห็นก่อนกดแทนที่ · ระหว่างอัปโหลดบรรทัดนั้นแสดง `uploadStatus` แทน และซ่อนกล่องสถานะด้านล่างจนเสร็จ (ไม่ให้ข้อความซ้ำ 2 ที่) · `<input type=file>` ซ่อนแบบยังโฟกัสได้ — **ห้ามใช้ attribute `hidden`** (display:none = กด Tab ไม่ถึง)
- ⚠️ รหัส admin อยู่ฝั่ง client (`VITE_ADMIN_PASSWORD` ฝังใน JS) และ RPC เปิดให้ anon เรียกได้ — เป็น gate กันกดพลาด ไม่ใช่ security จริง (แบบเดียวกับรหัสล็อกอินแผนก)

### Products — เลข 6 หลักเป็นได้ทั้ง SKU และ barcode (แก้ 2569-08-16)

ตาราง `products` มี barcode หลายความยาวปนกัน: **13 หลัก 7,267 แถว · 6 หลัก 1,308 · 8 หลัก 1,224 · มีตัวอักษรปน 602 · 12 หลัก 203 · 14 หลัก 172** (ที่เหลือหลักหน่วย) — เลขที่พิมพ์มา 6 ตัวจึงตัดสินไม่ได้ว่าเป็น SKU หรือ barcode ต้องค้นทั้งคู่

**บั๊ก 1 — ค้นเจอแค่หน่วยเดียวทั้งที่มีหลายหน่วย** (พบจากการค้น SKU `100074`)
- **647 SKU** (26% ของ SKU ที่มีหลายหน่วย) ใช้**เลข SKU เป็น barcode ของหน่วยเล็ก** เพราะไม่มี EAN จริง เช่น `100074` → `แผง` barcode `100074` · `กล่อง` barcode `8850239003882`
- พิมพ์ `100074` → query ได้ 2 แถวถูกต้อง → แต่ effect auto-add เจอ `barcode === search` เลยนึกว่าสแกนบาร์โค้ด → ใส่ตะกร้า + `setSearchTerm('')` → `visibleProducts` ตกไปโหมด scan → **เหลือโชว์แถวเดียว แถว `กล่อง` หายไป**
- แก้: ได้หลายแถว = คำค้นกำกวม → ไม่ auto-add ปล่อยให้เลือกเอง

**บั๊ก 2 — barcode 6 หลักบางตัวค้นไม่เจอเลย**
- barcode 6 หลัก 1,308 แถว ในนั้น **159 แถวไม่ตรงกับ `sku` ของตัวเอง** เช่น barcode `109331` เป็นของ sku `100056` · barcode `101014` เป็นของ sku `900572`
- ของเดิมค้นแค่ `sku.eq()` → เลขพวกนี้ได้ 0 แถวทั้งที่มีสินค้าอยู่จริง (ยิ่งเจอบ่อยกับ sku ที่ขึ้นต้นด้วยตัวอักษรอย่าง `X00313` / `S00014` ซึ่งไม่มีทางตรงกับเลข 6 หลักอยู่แล้ว)
- แก้: เปลี่ยนเป็น `.or('sku.eq.x,barcode.eq.x')` → เจอแถวเดียว → auto-add ทำงานตามปกติ

> ⚠️ **ห้ามกลับไปใช้ `.eq('sku', …)` อย่างเดียว** จะทำให้ 159 แถวนั้นหายไปอีก
> ⚠️ การสแกน EAN-13 ไม่กระทบเลย เพราะยาวเกิน 6 หลักจึงไปเข้า branch `.or(name/barcode ilike)` คนละทาง

## product_category (`product_category` table) + Category Select feature

**Table: `product_category`** (sku, branch, category_no 1-9, category_name, location, uploaded_at) — **PK = (sku, branch)**
- `location` = ตำแหน่งชั้นวางจากคอลัมน์ A ของไฟล์ Location (เช่น `A14` / `1A12`) → แสดงมุมซ้ายบนของป้ายราคา (`.lbl-loc`)
- `branch` = **`SRC / KKL / SSS` เท่านั้น** (ดู `CATEGORY_BRANCHES` ใน `App.tsx`) — ⚠️ **ไม่มี `คลังสินค้า`** เพราะคลังไม่ได้ติดป้ายราคาที่ชั้นวาง จึงเป็นชุดที่**สั้นกว่า** `stock.branch` / `TABS` ใน `StockCheckPage` ที่มี 4 สาขา · เขียนสะกดเหมือนกันเป๊ะเพื่อให้เทียบข้ามตารางได้
- RLS: `public read` + `public write` (ALL) — **เว็บเป็นคนเขียนเอง** ด้วย anon key (ไม่ใช่ .mjs + service_role แบบ stock/customer_history) ถ้าไม่เปิด write policy ปุ่มอัปโหลดจะ 403 เงียบ ๆ · ข้อมูลนี้อ่อนไหวน้อยกว่า `products` ที่เปิด write อยู่แล้วพร้อมราคา
- สร้างด้วย `product-category-setup.sql` (รันซ้ำได้ ไม่ลบข้อมูล — มี migration ในตัวสำหรับตารางเวอร์ชันแรกที่ PK เป็น `sku` เดี่ยว)
- Upload: ไฟล์ Location (.xlsx) ผ่านปุ่มในเมนู "เลือกตามหมวด" หน้าป้ายราคา — **ไม่ต้องใส่รหัส admin**
- **สาขาปลายทาง = สาขาของโปรไฟล์ที่ล็อกอิน เลือกเองไม่ได้** — `guessBranchFromFileName()` ใช้แค่เตือนใน confirm ถ้าชื่อไฟล์ดูเป็นของสาขาอื่น
- **"แทนที่ทั้งสาขา" ด้วย mark-and-sweep** (ไม่ใช่ merge ล้วน และไม่ใช่ delete-all):
  1. upsert ทุกแถวด้วย `uploaded_at` ค่าเดียวกันทั้งชุด (`onConflict: 'sku,branch'`)
  2. `DELETE WHERE branch = X AND uploaded_at < <ชุดนี้>` → ลบ SKU ที่ไม่มีในไฟล์รอบนี้
  - ⚠️ **ลำดับสำคัญ** — sweep ต้องอยู่หลัง loop upsert สำเร็จครบทุก chunk (chunk ไหน error จะ `throw` ออกไปก่อน) ไม่งั้นจะลบข้อมูลทิ้งตอน upsert ยังไม่ครบ
  - แก้ปัญหาแถวค้าง: SKU ที่ถูกย้ายไปหมวด `DELETE` หรือเลิกขาย จะถูก parser ข้าม ถ้าใช้ merge ล้วนแถวเก่าจะค้างพร้อมหมวดเดิมตลอดไป
  - idempotent · ไม่กระทบสาขาอื่น (มี `.eq('branch', …)` คุมทั้ง upsert และ delete)
- **safety net กันไฟล์ export ไม่ครบ**: ก่อน confirm query จำนวนเดิมของสาขานั้นมาโชว์เทียบ (`เดิม X SKU → ไฟล์ใหม่ Y SKU`) และถ้าไฟล์ใหม่เล็กลงเกิน 20% จะขึ้นเตือน 🚨 ให้ตรวจก่อน
- ⚠️ มีไฟล์ Location แค่ 2 สาขา (WH→คลังสินค้า, SSS) — **SRC / KKL จะไม่มีหมวดจนกว่าจะมีไฟล์** ปุ่มหมวดของสาขาที่ไม่มีข้อมูลจะ disabled พร้อมข้อความบอก
- **ไม่มี FK ไป `products(sku)` โดยตั้งใจ:** (1) `products.sku` ไม่ unique (**7,959 unique จาก 10,864 แถว** — วัดใหม่ 2569-09-15 · `(sku, unit)` ก็ยังซ้ำ 34 กลุ่ม ดูหัวข้อคีย์เทียบราคาด้านบน) เป็น FK target ไม่ได้ (2) การอัปโหลด R05.106 ลบ `products` ทั้งตารางทุกครั้ง (ทั้งของเดิมที่หน้าเว็บ และ RPC swap ปัจจุบัน) → FK จะพังหรือ cascade ลบหมวดทิ้ง · INNER JOIN ใน view ซ่อน SKU กำพร้าให้อยู่แล้ว
- View `v_products_by_category` — join `products` × `product_category` ดึงหมวดเดียวจบในคำขอเดียว
- View `v_product_category_counts` — จำนวนแถวต่อหมวด (badge ทั้ง 9 หมวดในคำขอเดียว)
- ⚠️ **สินค้าใหม่ใน `products` จะไม่มีหมวด** จนกว่าจะอัปโหลดไฟล์ Location ใหม่
- ⚠️ `WITH (security_invoker = true)` ต้องใช้ PG15+ — ถ้า error ให้ตัด clause ออก (ทั้ง 2 ตารางเป็น `SELECT USING (true)` อยู่แล้ว)

### Location XLSX — รูปแบบไฟล์ (2 layout)

**Location XLSX** (export จาก Promax → อัปโหลดผ่านเว็บ ปุ่มในเมนู "เลือกตามหมวด"):
มี **2 layout จริง** ที่ต้องรองรับพร้อมกัน — ตำแหน่งคอลัมน์ SKU ต่างกัน แต่ชื่อหัวคอลัมน์เหมือนกัน:

| ไฟล์ | SKU | หมวด | ตำแหน่งชั้นวาง |
|---|---|---|---|
| `Location-SSS*.xlsx` | **D**(3) `CF_ITEMID` | **F**(5) `CF_ITEMGROUPL1_GROUPNAME` | **A**(0) `Location` |
| `Location-SRC.xlsx` | **D**(3) `CF_ITEMID` | **F**(5) `CF_ITEMGROUPL1_GROUPNAME` | **A**(0) `Location` |
| `Location-WH.xlsx` | **A**(0) `CF_ITEMID` | **F**(5) `CF_ITEMGROUPL1_GROUPNAME` | **E**(4) `LOCATION` |

- ตำแหน่งชั้นวางก็ต้อง**หาโดยชื่อหัวคอลัมน์**เหมือนกัน — ไฟล์สาขาอยู่คอลัมน์ A แต่ไฟล์ WH อยู่คอลัมน์ E · ไม่บังคับ ถ้าไม่มีคอลัมน์นี้ก็ปล่อยว่าง ไม่ throw
- ค่า `-` (พบในไฟล์ WH) ถือเป็นว่าง ตัดทิ้งไม่ให้ไปโผล่บนป้าย
- ข้อมูลจริง: SSS 2,640 SKU · SRC 3,225 SKU · **มี location ครบ 100% ทั้งคู่**

- ⚠️ **หาคอลัมน์ด้วยชื่อหัวคอลัมน์เสมอ ไม่ใช่ตำแหน่ง** (`parseLocationSheet` ใน `App.tsx`) — fallback หมวด = index 5
- ⚠️ **key ที่เสถียรคือ "เลขนำหน้า" ไม่ใช่ข้อความไทย** — ข้อความต่างกันระหว่างไฟล์: SSS = `"6. เครื่องสำอาง"` แต่ WH = `"6. เวชสำอาง / เครื่องสำอาง"` · WH = `"7. เวชภัณฑ์ / เครื่องมือแพทย์ / ทำแผล"` (มีเว้นวรรครอบ `/`)
- parse ด้วย `/^\s*(\d{1,2})\s*\./` เก็บเฉพาะ **1–9** — regex เดียวคัด `DELETE` (3,460 แถวใน WH), `อุปกรณ์สำนักงาน / ค่าใช้จ่าย / ขนส่ง`, `12. ของใช้ประจำภายในร้าน`, ค่าว่าง ออกครบ ไม่ต้องทำ blocklist
- ⚠️ **อ่านชีทแรกเท่านั้น** (ชื่อ `Location`) — ชีท 2 (`R5.106` / `หน่วยสินค้า(R5.106)`) คอลัมน์คนละตำแหน่ง
- ใช้ `sheet_to_json(ws, { header: 1, ... })` (array-of-arrays) **ไม่ใช่ object mode** เพราะ (ก) ต้องรู้ตำแหน่งคอลัมน์เพื่อทำ fallback (ข) `Location-WH` มี `CF_UNITNAME` ซ้ำ 2 คอลัมน์ object mode จะเปลี่ยนชื่อตัวที่สองเงียบ ๆ
- ข้อมูลจริง (ส.ค. 2569): รวม 2 ไฟล์ = **4,018 SKU** ในหมวด 1–9 · ไม่มี SKU ชนคนละหมวด · 4,017/4,018 match `products`

### Category Select — เลือกตามหมวด (หน้าป้ายราคา) — deep-dive

ปุ่ม "เลือกตามหมวด" ที่ `.selected-table-header` → dropdown **tab สาขา + 9 หมวด** → กดแล้วโหลดสินค้าของหมวดนั้นเฉพาะสาขาที่เลือกขึ้นตาราง (ไม่เข้าตะกร้าทันที) ผู้ใช้ตรวจ/ลบก่อน แล้วกด "เลือกทั้งหมด" → พิมพ์

- **label ปุ่มใช้คำของผู้ใช้ ไม่ใช่ข้อความในไฟล์ Excel** — `PRODUCT_CATEGORIES` ใน `App.tsx` · key คือเลขนำหน้า 1-9
- ⚠️ **สาขาล็อกตามโปรไฟล์ที่ล็อกอิน เลือกเองไม่ได้** — `Profile.branch` ใน `auth.ts` · ไม่มี tab ให้สลับ แสดงเป็นป้าย `🔒 สาขา X` · เจตนาคือกันปริ้นป้ายผิดสาขา
- **ฟีเจอร์นี้ใช้เฉพาะสาขาหน้าร้าน `SRC` / `KKL` / `SSS`** — โปรไฟล์ `WAREHOUSE` (คลังสินค้า) และ `PURCHASING` (จัดซื้อ) มี `branch: null` → **ซ่อนปุ่ม "เลือกตามหมวด" ทั้งปุ่ม** เพราะคลังไม่ได้ติดป้ายราคาที่ชั้นวาง และจัดซื้อไม่ใช่หน่วยหน้าร้าน
- `profileBranch` ตรวจว่าค่าใน `auth.ts` อยู่ใน `CATEGORY_BRANCHES` จริง — สะกดไม่ตรงจะ `console.error` + ซ่อนปุ่ม แทนที่จะได้ 0 แถวเงียบ ๆ (ชื่อสาขาอยู่คนละไฟล์กับที่ใช้ query)
- เปลี่ยนโปรไฟล์ (logout/login คนละคน) → `useEffect` บน `authProfile?.id` ล้าง category state ทิ้ง เพราะ component ไม่ได้ unmount ตอน logout
- ปุ่มอัปโหลดบันทึกลง**สาขาของโปรไฟล์เท่านั้น** — `guessBranchFromFileName()` ใช้แค่เตือนใน confirm ถ้าชื่อไฟล์ดูเป็นของสาขาอื่น
- ปุ่มหมวดของสาขาที่ยังไม่มีข้อมูลจะ disabled + ขึ้นข้อความให้อัปโหลดไฟล์สาขานั้นก่อน
- ดึงข้อมูลผ่าน view `v_products_by_category` + `.eq('branch', …)` + `.range()` ทีละ 1000 แถว วนจนได้ `< 1000` (**ไม่ใช้ two-step `.in()`** — `.in()` โดน cap 1000 เหมือนกันและตัดข้อมูลเงียบได้ · view ใช้ 2 requests แทน ~11 และ order ที่ server ทำให้ pagination ถูกต้อง)
- `categoryCounts` cache key = `` `${branch}|${category_no}` `` — 1 คำขอได้ครบทุกสาขาทุกหมวด (สูงสุด 4×9 = 36 แถว)
- **dedupe `sku-unit` ฝั่ง client** — `products` มีคู่ซ้ำ 80 คู่ (10,843 แถว / 10,763 คู่) ที่ 1,300 แถวชนแน่ → React duplicate key + cart ชนกัน
- `categoryReqRef` token กัน race — ปุ่ม 9 อันติดกัน fetch ~400ms กดรัวแล้วผลสลับหมวดได้ เช็ค token หลังทุก `await`
- badge จำนวนต่อหมวดยิงตอน**เปิด dropdown** ไม่ใช่ตอน mount · cache ทั้ง session · ล้างหลังอัปโหลด
- `เลือกทั้งหมด` เป็น **setState เดียว** (ของเดิมเรียก `handleAddToCart` ใน loop = O(n²)) + `window.confirm` เมื่อเกิน 200 รายการ
- CSS prefix `.cat-` ทุกตัว — `.selected-table-header` **ใช้ร่วมกับ StockCheck / CustomerHistory / Outbound ห้ามแตะ** · `.cat-dropdown` ต้อง `position: fixed` เลียนแบบ `.cart-dropdown` เพราะ `.product-table-wrap` มี `overflow: auto`
- **กรองเหลือหน่วยเล็กสุด** — view มี `WHERE COALESCE(p.base_multiple, 1) = 1` → 1 ป้ายต่อ SKU ไม่มีหน่วยใหญ่ (กล่อง/โหล) ปนมา · ดูรายละเอียด `CF_BASEMULTIPLE` ในหัวข้อ "Products CSV — รูปแบบไฟล์ R05.106" ด้านบน
  - ⚠️ ตัวกรองจะทำงานจริง**หลังอัปโหลด R05.106 รอบใหม่**เท่านั้น — แถวเก่าที่ยังไม่มี `base_multiple` เป็น `NULL` ซึ่ง `COALESCE` ถือว่าเป็นหน่วยเล็กสุด (พฤติกรรมเท่าเดิม ไม่พังระหว่างรอ)
- จำนวนป้ายต่อหมวด **หลังกรอง** (คาดการณ์จากไฟล์จริง ส.ค. 2569):

| สาขา | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
|---|---|---|---|---|---|---|---|---|---|
| SSS | 538 | 390 | 170 | 163 | 290 | 177 | 538 | 167 | 207 |
| SRC / KKL | — ยังไม่มีไฟล์ Location ของสาขานี้ — |

> ก่อนกรอง SSS หมวด 1 คือ 1,024 แถว → หลังกรองเหลือ 538 (**ลดลง ~47%**) เพราะตัดหน่วยกล่อง/โหล/แพ็กออก
> หมวดหนักสุดเหลือ ~540 แถว ปัญหา DOM หนักจึงหมดไป

- ⚠️ **`Location-WH.xlsx` ใช้กับฟีเจอร์นี้ไม่ได้แล้ว** — เป็นไฟล์ของคลังซึ่งถูกตัดออก · SRC และ KKL ต้อง export ไฟล์ Location ของสาขาตัวเองมาอัปโหลด ถึงจะใช้ปุ่มนี้ได้ (ระหว่างนี้ปุ่มหมวดจะ disabled พร้อมข้อความบอก)

- ไม่ทำ pagination ฝั่ง UI — โจทย์คือ "พิมพ์ทั้งหมดในหมวด"

## stock (`stock` table)

**Table: `stock`** (id, branch, sku, name, qty, unit, price, uploaded_at)
- RLS: `public read stock` (SELECT) เท่านั้น — **ไม่มี public write** (anon เขียนไม่ได้)
- สร้างด้วย `stock-setup.sql` · ตัด write policy ด้วย `lock-rls-readonly.sql`
- Upload: ผ่าน `upload-stock.mjs` (Node.js script) — ไม่ผ่านเว็บ — ใช้ **service_role key** (env `SUPABASE_SERVICE_KEY` หรือ `.env`)
- ไม่มี web upload UI — ใช้ Task Scheduler รัน script ทุก 5 นาทีแทน

### Stock CSV — รูปแบบไฟล์

**Stock CSV** (export จาก POS → `upload-stock.mjs`):
Columns (zero-indexed): D=Branch(3), E=SKU(4), F=Name(5), G=จำนวน(6), H=หน่วย(7), I=ราคาต่อหน่วย(8). Row 0 = header.
Branch mapping (case-insensitive): `Warehouse`→คลังสินค้า, `Front Store`→SRC, `Main KKL`→KKL, `Main SSS`→SSS
ชื่อไฟล์: `All_stock.csv` — `CSV_CANDIDATES` ใน `upload-stock.mjs` เช็คหลาย path ใช้ path แรกที่เจอ (เครื่อง Server `C:\Users\AninMainPC\Desktop\run-upload-stock\` ก่อน → Arm → BigYa-spare)

## customer_history (`customer_history` + `customer_history_sync` tables)

### Customer History MSSQL Agent (`customer-agent.mjs`, 2026-12-04)

- `customer-agent.mjs` อ่านข้อมูลยอดขายจาก ProMaxx MSSQL (รายงาน **R06.158.REP** `d_06158_h25671122`) แบบ **on-demand** เฉพาะตอนเปิดหน้า Customer / กลับมาที่แท็บ (เก่ากว่า 2 นาที) / กดปุ่ม **ดึงข้อมูลล่าสุด** (ไม่มีรอบถาม MSSQL ตามเวลา — ไม่เปิดหน้า = 0 query)
- รันแยก Task และแยกไฟล์ `.bat` อิสระผ่าน `run-customer-agent.bat` (CRLF) ไม่รวมกับ Promotion หรือ Agent ตัวอื่น
- ดึงแบบ incremental ย้อนหลัง 7 วันจาก `latest_purchase_date` (`OVERLAP_DAYS = 7` — ถ้าช่วงห่างเกิน 14 วันแบ่งหน้าต่าง 7 วัน) ด้วย 8 เงื่อนไขเดียวกับ `R06.158.REP` (`VOUCHERINOUT = 'O'`, `FTaxInvoiceReplacement = 0`, `FVoidTaxInvoice = 0`, `ITEMS.FShowOnReport = 1`, `TRANDETAILITEM.FPROCESS = 1`, `TRANS.FCANCEL = 0`, `VOUCHER.FSALE <> 0`, `TRANS.FAPPROVE = 1`) จาก `TRANS`, `TRANDETAILITEM`, `VOUCHER`, `PERSON`, `ITEMS` (ต้อง `GRANT SELECT ON dbo.PERSON TO web_readonly;` ใน SSMS)
- ใช้ `dedupe_key` เดียวกับ `upload-customer-history.mjs` · hash เหมือนเดิมเรียก `mark_customer_history_unchanged` (ไม่เขียนแถว) · ต่างกันส่งทีละ 500 แถวผ่าน `sync_customer_history_batch` (อัปเดตเฉพาะแถวใหม่หรือวันที่ใหม่กว่า/ข้อมูลวันเดียวกันที่เปลี่ยน โดยไม่ลบแถวประวัติเดิม) และปิดท้ายด้วย `complete_customer_history_sync`
- Realtime publish เฉพาะ `customer_history_sync` (1 แถว — ไม่ publish `customer_history`) · `useCustomerSync` ติดตามสถานะและเพิ่ม `dataVersion` เมื่อ `last_success_at` ขยับ → `CustomerHistoryPage.tsx` รีเฟรชผลค้นหาที่เปิดอยู่ให้อัตโนมัติ (ใช้ `.abortSignal()` + retry อัตโนมัติ 1 ครั้ง และ fallback ไปอ่าน `customer_history.uploaded_at` หากยังไม่ได้รัน `customer-history-sync-setup.sql`)
- ดัชนีค้นหา: `customer-history-sync-setup.sql` สร้าง `customer_history_phone_pattern_idx` (`text_pattern_ops`), `pg_trgm` GIN indexes (`phone`, `first_name`, `last_name`), `analyze` และ RPC `search_customer_history(p_query)` (ใช้ `MATERIALIZED CTE` บังคับใช้ GIN index ไม่ให้ชน `statement_timeout` 3 วินาทีของ `anon`; หน้าเว็บ fallback เป็น query ตรงอัตโนมัติถ้ายังไม่ได้รัน SQL)
- ติดตั้ง: `customer-history-sync-setup.sql` + คู่มือ [`วิธีติดตั้ง-agent-ลูกค้า.md`](../วิธีติดตั้ง-agent-ลูกค้า.md) · หลังเปิดใช้จริงให้หยุด Task Upload Customer History CSV เดิม

**Table: `customer_history`** (id, purchase_date, phone, first_name, last_name, sku, product_name, dedupe_key, uploaded_at)
- RLS: `public read customer_history` (SELECT) เท่านั้น — **ไม่มี public write** (มี PII: เบอร์โทร/ชื่อลูกค้า)
- สร้างด้วย `customer-history-setup.sql` / `customer-history-sync-setup.sql` · ตัด write policy ด้วย `lock-rls-readonly.sql`
- Upload เดิม (CSV): `upload-customer-history.mjs` (`node upload-customer-history.mjs [--full-scan]`) — ใช้ `service_role` key และ `dedupe_key` เดียวกัน
- `dedupe_key` มี unique index; เหลือเฉพาะตัวเลขในเบอร์โทร (เติม 0 เมื่อมี 8 หรือ 9 หลัก) · เก็บเฉพาะรายการล่าสุดต่อ ลูกค้า+SKU

### Customer History CSV — รูปแบบไฟล์ R06.158 (CSV uploader รุ่นเดิม)

**Customer History CSV** (export รายงาน **R06.158** จาก Promax → `upload-customer-history.mjs`):
Columns (zero-indexed): B=วันที่ซื้อ(1, format D/M/YYYY H:MM:SS), X=SKU(23), Y=ชื่อสินค้า(24), AJ=เบอร์โทร(35), AK=ชื่อ(36), AL=นามสกุล(37). Row 0 = header.
> ⚠️ column layout ผูกกับรูปแบบรายงาน R06.158 — ตรงกับ `TRANS.TRANDATE`, `ITEMS.ITEMID`, `ITEMS.ITEMNAME`, `PERSON.PERSONID`, `PERSON.FNAME`, `PERSON.LNAME` ใน `R06.158.REP`
ชื่อไฟล์: `customer_history.csv` — script เช็คหลาย path ตามลำดับ ใช้ path แรกที่เจอ:
1. `C:\Users\AninMainPC\Desktop\run-upload-stock\customer_history.csv` (เครื่อง Server — ตัวหลักปัจจุบัน)
2. `C:\Users\AninMainPC\Desktop\run-upload-stock\customer_history.CSV` (เครื่อง Server, ตัวพิมพ์ใหญ่)
3. `C:\Users\Arm\Documents\update_stock\customer_history.csv` (เครื่อง Arm)
4. `C:\Users\BigYa-spare\Desktop\run-upload-stock\customer_history.csv` (เครื่อง BigYa-spare Bot)
5. `C:\Users\BigYa-spare\Desktop\run-upload-stock\customer_history.CSV` (เครื่อง BigYa-spare Bot, ตัวพิมพ์ใหญ่)
6. `C:\Users\BigYa-spare\Documents\update_stock\customer_history.csv` (เครื่อง BigYa-spare)
7. `C:\Users\BigYa-spare\Documents\update_stock\customer_history.CSV` (เครื่อง BigYa-spare, ตัวพิมพ์ใหญ่)

Phone: เหลือเฉพาะตัวเลข และเติม 0 อัตโนมัติเมื่อมี 8 หรือ 9 หลักแต่ยังไม่มี 0 นำหน้า
Parser: custom `parseCSV()` — `"` เริ่ม quoted mode เฉพาะตอน `field === ''` เพื่อรองรับ inch symbol `2"` กลางชื่อสินค้า

### Customer History — Recent Changes

- **2026-12-04 (แก้ค้นหาช้า/timeout):** เพิ่ม `pg_trgm` GIN indexes + `phone` pattern index + RPC `search_customer_history` (materialized CTE) ใน `customer-history-sync-setup.sql` และเพิ่ม `.abortSignal()` + retry + skeleton feedback ตอนกด Enter ใน `CustomerHistoryPage.tsx`
- **2026-12-04:** เพิ่ม `customer-agent.mjs` + `run-customer-agent.bat` (แยก Task อิสระจาก Promotion) + `customer-history-sync-setup.sql` + `useCustomerSync.ts` ดึง R06.158 จาก ProMaxx MSSQL แบบ on-demand และรีเฟรชผลค้นหาหน้า Customer อัตโนมัติเมื่อข้อมูลเปลี่ยน
- **2026-07-27 ถึง 2026-07-28:** เปลี่ยน CSV uploader เป็น incremental/idempotent, `dedupe_key`, 7-day cutoff, strict validation, tests และ badge เวลาล่าสุด
