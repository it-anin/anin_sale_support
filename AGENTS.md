# AGENTS.md

คำแนะนำสำหรับผู้ช่วยที่ทำงานใน repository นี้ อ่าน `CLAUDE.md` ในส่วนที่เกี่ยวข้องกับงานร่วมด้วย และรักษางานเดิมที่ผู้ใช้กำลังทำอยู่

> **ปรับปรุงล่าสุด 2026-12-03 (Asia/Bangkok)** · ตรวจกับโค้ดบน `master` ที่ `9c1b2c4` ([PR #32](https://github.com/it-anin/anin_sale_support/pull/32)) · เทสทั้ง 13 ชุดรวม **326 ข้อผ่านทั้งหมด** และ `npm run build` ผ่านตอนปรับปรุงเอกสารนี้ · **รอบนี้ไม่ได้ตรวจกับระบบจริง** (เว็บจริง · Supabase จริง · MSSQL จริง · เครื่องร้าน) — สถานะที่เกี่ยวกับระบบจริงในหัวข้อ 3 อ้างจากที่ผู้ใช้แจ้งไว้ใน `docs/promotion.md` ไม่ใช่การตรวจใหม่ (สิ่งที่ยังค้างอยู่ท้ายหัวข้อ 3)
> วันที่ในไฟล์นี้ใช้ ค.ศ. ส่วน `CLAUDE.md` มีทั้ง พ.ศ. และ ค.ศ. ปนกัน (ปี 2569 = 2026 เช่น 2569-10-27 คือ 2026-10-27)
> เอกสารล้าหลังโค้ดได้ — เมื่อข้อความขัดกับโค้ด ให้ยึดโค้ดปัจจุบัน แล้วแก้เอกสารให้ตรงและแจ้งผู้ใช้

**โครงไฟล์นี้:** หัวข้อ 1–3 (มีเลขกำกับ) คือภาพรวมที่ตรวจกับโค้ดแล้ว — โครงสร้างโปรเจ็กต์ ขั้นตอนการทำงาน สิ่งที่แก้ไขล่าสุด · หัวข้อไม่มีเลขถัดจากนั้นเป็นบันทึกเฉพาะเรื่อง (Product Master, Price Agent, ช่องค้นหา SaleSupport, Edit Price, Promotion) และกฎโควต้า Supabase Free ที่ `CLAUDE.md` อ้างถึงไฟล์นี้ — อย่าเปลี่ยนชื่อหัวข้อเหล่านั้น

### อ่านอะไรเมื่อแก้อะไร

| งานที่จะทำ | อ่านก่อนแก้ |
| --- | --- |
| `SaleSupportPage.tsx`, ตาราง `ss_*`, ระบบแจ้งเตือน, Product Master | [`docs/salesupport.md`](docs/salesupport.md) |
| ตาราง `products` / `product_category` / `stock` / `customer_history`, parse CSV/XLSX | [`docs/database.md`](docs/database.md) |
| Edit Price (เปรียบเทียบทุน/ปรับราคา) | [`docs/edit-price.md`](docs/edit-price.md) |
| Promotion (ป้ายราคาโปรโมชั่น) | [`docs/promotion.md`](docs/promotion.md) · [`docs/promotion-ssms-queries.md`](docs/promotion-ssms-queries.md) · [`วิธีติดตั้ง-agent-โปรโมชั่น.md`](วิธีติดตั้ง-agent-โปรโมชั่น.md) |
| ตารางจัดสินค้า + รอบรถกลับ (ปฏิทินรอบจัดสินค้า/รอบรถกลับ + ป๊อปอัปแจ้งเตือน) · ปุ่มวงกลมบนราง Hero · `ReturnRound*.tsx` | [`docs/return-round.md`](docs/return-round.md) · [`return-round-setup.sql`](return-round-setup.sql) · คำศัพท์ "รอบรถกลับ"/"รอบจัดสินค้า" ใน [`CONTEXT.md`](CONTEXT.md) |
| SQL ของ Agent ตัวใดก็ตาม / สิทธิ์บัญชี `web_readonly` | [`docs/mssql-readonly-grants.md`](docs/mssql-readonly-grants.md) |
| หน้า Label (ฉลากยา, schema `label`, แปลภาษา) | `druglabel/CLAUDE.md` (โหลดอัตโนมัติในโฟลเดอร์นั้น) · `ExSupabase.md` · `AITranslate.md` |
| หน้าล็อกอินแยกแผนก | [`docs/department-login.md`](docs/department-login.md) |
| Audit Log และโปรไฟล์ `System Admin` | [`docs/audit-log.md`](docs/audit-log.md) · [`audit-log-setup.sql`](audit-log-setup.sql) |
| ติดตั้ง/อัปเดต Agent ที่ร้าน | [`วิธีติดตั้ง-agent-ราคา.md`](วิธีติดตั้ง-agent-ราคา.md) · [`วิธีติดตั้ง-agent-สต๊อค.md`](วิธีติดตั้ง-agent-สต๊อค.md) · [`วิธีติดตั้ง-agent-เอกสารค้าง.md`](วิธีติดตั้ง-agent-เอกสารค้าง.md) · [`วิธีติดตั้ง-agent-ลูกค้า.md`](วิธีติดตั้ง-agent-ลูกค้า.md) |
| CSV uploader รุ่นเดิม | [`โครงสร้าง-upload-csv-supabase.md`](โครงสร้าง-upload-csv-supabase.md) · [`วิธีติดตั้ง-task-scheduler.md`](วิธีติดตั้ง-task-scheduler.md) (รุ่น Stock CSV — ตอนนี้ Stock ใช้ Agent) · [`วิธีใช้-deduplicate-customer.md`](วิธีใช้-deduplicate-customer.md) (legacy) |

> **กฎประหยัด token เมื่ออ่านเอกสารขนาดใหญ่** (ฉบับเต็มที่ [`.agent/rules/promotion-token-guard.md`](.agent/rules/promotion-token-guard.md)): **ห้ามอ่านทั้งไฟล์** สำหรับ `docs/promotion.md`, `docs/salesupport.md`, `CLAUDE.md`, `AGENTS.md` (เมื่อเปิดอ่านส่วนเพิ่มเอง) และไฟล์ Markdown อื่นใน `docs/` หรือราก repo ที่ใหญ่กว่า ~50 KB หรือ ~300 บรรทัด — ให้ไล่หัวข้อ (`rg -n '^#' <ไฟล์>`) และค้นคำสำคัญก่อน แล้วอ่านเฉพาะช่วงบรรทัดแคบ ๆ (~15–30 บรรทัดต่อจุด) ไม่เปิดอ่านหลายบล็อกใหญ่พร้อมกัน และสรุปอ้างอิงหัวข้อ/ช่วงบรรทัดแทนการคัดลอกก้อนใหญ่

`README.md` / `QUICKSTART.md` เป็นเอกสารธีมทองรุ่นแรก ไม่ใช่สถานะปัจจุบัน

## 1. โครงสร้างโปรเจ็กต์

### 1.1 ภาพรวมและเทคโนโลยี

- เว็บแอปภายในร้าน (ป้ายราคา ฉลากยา เช็คสต๊อค ประวัติลูกค้า เบิกด่วน ซัพพอร์ตการขาย เอกสารค้างส่ง โปรโมชั่น และเปรียบเทียบราคาของจัดซื้อ) สร้างด้วย **React 18 + TypeScript 5 + Vite 5** ใช้ **Supabase** (Postgres + Realtime + Edge Function) เป็นที่เก็บข้อมูลเดียว ไม่มี backend ของตัวเอง
- ข้อมูลจาก ProMaxx (MSSQL ของระบบ POS) เข้า Supabase ผ่าน **Agent** (Node.js ESM บนเครื่อง Windows ที่ร้าน) ซึ่ง **SELECT อย่างเดียว** เว็บไม่ต่อ MSSQL ตรง
- ไม่มีโฟลเดอร์ `src/` — โค้ดหน้าอยู่ที่ราก repo กับ `druglabel/` และ `editprice/` · `tsconfig.json` include เฉพาะ `*.ts`/`*.tsx` ที่ราก (ไฟล์ในโฟลเดอร์ย่อยถูกตรวจเมื่อมีไฟล์รากนำเข้า) และ exclude `*.backup.*`
- **ไม่มี CI และไม่มี lint ที่ใช้งานจริง** — ไม่มี `.github/`, ไม่มีสคริปต์หรือไฟล์ตั้งค่า lint (`devDependencies` มี `@typescript-eslint/*` ค้างอยู่แต่ไม่มี `eslint` ตัวหลัก) ด่านตรวจมีแค่ `npm run build` (`tsc` + `vite build`) กับเทส `node --test` ที่ต้องรันเอง
- `.env` ไม่อยู่ใน git · เว็บ: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_ADMIN_PASSWORD` · Agent: `SUPABASE_URL` (หรือ `VITE_SUPABASE_URL`), `SUPABASE_SERVICE_KEY`, `MSSQL_SERVER` / `MSSQL_INSTANCE` / `MSSQL_PORT` / `MSSQL_DATABASE` / `MSSQL_USER` / `MSSQL_PASSWORD` / `MSSQL_ENCRYPT` / `MSSQL_TDS_VERSION`, `PENDING_TRANSFER_DAYS`
- ล็อกอินและรหัส Admin เป็น gate ฝั่ง client (รหัสอยู่ใน `auth.ts` และฝังในบันเดิล JS) ไม่ใช่ความปลอดภัยจริง ใช้เป็นเครื่องมือภายในเท่านั้น — ไฟล์นี้จึงไม่คัดลอกรหัสมาซ้ำ ให้อ่านที่ `auth.ts`
- Dev: `npm run dev` → `http://localhost:5200` (host `0.0.0.0` เปิดใน LAN) · เว็บจริง: https://anin-label.vercel.app/ (Vercel auto-deploy จาก `master` ดู 2.3)

### 1.2 หน้าและปุ่มนำทาง

`PageId` มี 9 ค่า (`pageAccess.tsx`) แต่แถบนำทางมี **8 ช่อง** — Edit Price ไม่ใช่ปุ่มเพิ่ม แต่เข้ามาแทนช่อง Label เฉพาะ `PURCHASING` · `App.tsx` ถือ state `currentPage`, ตัวสลับหน้า, `effectiveVisibility` (สิทธิ์ต่อโปรไฟล์) และ `PageNavRow` (ปุ่มนำทางกลางของทุกหน้า)

| `PageId` | ปุ่ม | ไฟล์หลัก | ข้อมูล / หมายเหตุ |
| --- | --- | --- | --- |
| `pricetag` | Price | `App.tsx` (+ `usePriceSync.ts`, `priceCache.ts`, `priceChangePrint.ts`) | `products` จาก Price Agent · พิมพ์ป้ายราคา/บาร์โค้ด · แจ้งเตือนราคาเปลี่ยน · ⚙️ Admin (ต้องใส่รหัสก่อน แล้วมี 2 ปุ่ม: "ดึงข้อมูลล่าสุด" (class `price-refresh-badge` — ที่ `CLAUDE.md` เรียกว่า Badge) · "อัปเดตข้อมูลโปรโมชั่น" — เอาส่วน `📤 Upload R05.106` CSV ด้วยมือออกแล้ว 2026-12-07) |
| `druglabel` | Label | `druglabel/DrugLabelPage.tsx` | ฉลากยา 95×65 มม. 6 ภาษา · schema `label` · Edge Function `translate-medicine` |
| `editprice` | Edit Price | `editprice/EditPricePage.tsx` | เฉพาะ `PURCHASING` (แทนช่อง Label) · ประมวลผลไฟล์ R05.105 ในเครื่อง |
| `stockcheck` | Stock | `StockCheckPage.tsx` + `useStockSync.ts` | `stock` จาก Stock Agent (ซิงค์ตามคำขอ) |
| `customerhistory` | Customer | `CustomerHistoryPage.tsx` + `useCustomerSync.ts` | `customer_history` จาก Customer Agent (ซิงค์ตามคำขอ · fallback CSV uploader) |
| `outbound` | Outbound | `OutboundPage.tsx` | `outbound_requests` + Realtime · สาขา/คลัง/จัดซื้อสิทธิ์ต่างกัน |
| `salesupport` | Support | `SaleSupportPage.tsx` (~350 KB ไฟล์ใหญ่สุด) | Order / BackOrder / Request Item / New Product / Ticket / Products · อัปโหลด Product Master (จัดซื้อ) |
| `pendingdocs` | Pending | `PendingDocsPage.tsx` | `pending_transfers` จาก Pending Agent (ใบโอนที่สาขายังไม่กด "ส่ง") |
| `promotion` | Promotion (ป้าย `DEMO`) | `PromotionPage.tsx`, `PromotionCards.tsx`, `usePromotionSync.ts` | `promotion_items` จาก Promotion Agent · ปุ่มที่ 8 · ไม่มีแถวใน `app_page_settings` |

**ตารางจัดสินค้า + รอบรถกลับ (2026-12-08 · เดิมชื่อ "ตารางรอบรถ" — ชื่อบนปุ่มยังเป็นชื่อเดิม) ไม่ใช่ `PageId` และไม่ใช่ปุ่มที่ 9 ของแถบนำทาง** — เป็นปุ่มวงกลมที่ 3 บนราง Hero ซ้ายบน (แถวเดียวกับปุ่มลิงก์ฟอร์ม 2 ปุ่ม; `<button>` ไม่ใช่ `<a>`) กดแล้วเปิดหน้าต่างปฏิทิน (native `<dialog>`) ซ้อนบนหน้าเดิม · ทุกรหัสดูได้ **เฉพาะ `WAREHOUSE` เพิ่ม/แก้/ลบ** (คุมที่หน้าจอ — anon key เขียนได้ทุกคน) · System Admin ไม่ได้ปุ่ม/ป๊อปอัป · ปฏิทินบันทึกรอบ 2 ชนิดที่ลงวันเดียวกันได้: **รอบรถกลับ** (`return_rounds` — ชนิดเดียวที่ทำให้ป๊อปอัปแจ้งเตือนเด้ง) และ **รอบจัดสินค้า** (`picking_rounds`) จาก `return-round-setup.sql` (ใครเคยรันฉบับเก่าต้องรันซ้ำ) · ไม่มีแถวใน `app_page_settings` · ไม่มี Realtime/polling · รายละเอียด: [`docs/return-round.md`](docs/return-round.md)

### 1.3 โปรไฟล์ล็อกอินและสิทธิ์ปุ่ม

`auth.ts` กำหนด 6 โปรไฟล์ (`PROFILES`) · หน้าล็อกอินเป็น Guided Path เลือกแผนก (ขาย/จัดซื้อ/คลังสินค้า) แล้วใส่รหัส (`LoginPage.tsx`, `departmentLogin.ts`) · `App.tsx` แสดง `<LoginPage />` ก่อนหน้าหลักเมื่อยังไม่ล็อกอิน (early-return อยู่หลัง hooks ทั้งหมด — อย่าย้ายขึ้นก่อน hooks)

| `id` | ชื่อบนจอ | `group` | `branch` (รหัสใน DB) |
| --- | --- | --- | --- |
| `SRC` / `KKL` / `SSS` | SRC / KKL / SSS | สาขา | เท่ากับ `id` |
| `SALE_ADMIN` | Sale Admin | สาขา (ตั้งใจ — ทุกจุดที่เช็ค `group === 'สาขา'` รับเข้าอัตโนมัติ) | `SALE_ADMIN` — **ห้ามเก็บเป็น `Sale Admin`** (RPC แจ้งเตือน `upper(trim())` แล้ว badge ค้าง 0 แบบไม่มี error) |
| `WAREHOUSE` | คลังสินค้า | คลังสินค้า | `null` |
| `PURCHASING` | จัดซื้อ | จัดซื้อ | `null` |

- `Profile.branch` ทำ 3 หน้าที่พร้อมกัน: ค่าคอลัมน์ `branch`/`actor_code` ใน DB · สาขาของปุ่ม "เลือกตามหมวด" (ผ่านเฉพาะ `CATEGORY_BRANCHES` = SRC/KKL/SSS) · สาขา+เภสัชกรบนฉลากยา (จับคู่ `BRANCH_PROFILES[].code`) · `SALE_ADMIN` ผ่านแค่ข้อแรก (ซ่อนปุ่มหมวด/ไม่แสดงฉลาก โดยตั้งใจ ไม่ใช่บั๊ก) · `null` ไม่ผ่านทั้งหมด
- `BRANCH_PROFILE_CODES` (SRC/KKL/SSS/SALE_ADMIN) = ผู้ที่ลงข้อมูลเป็นผู้ขอได้ · `STORE_BRANCH_CODES` (SRC/KKL/SSS **ไม่รวม** Sale Admin) ใช้กับสิทธิ์ที่ผู้ใช้ระบุ "เฉพาะ SRC/KKL/SSS" (ยกเลิก Order, Products ดูอย่างเดียว, หน้า Pending) — คนละลิสต์ อย่ายุบรวม · `branchCodeLabel()` แปลงรหัส DB เป็นชื่อบนจอ

สิทธิ์ปุ่มต่อโปรไฟล์ (`effectiveVisibility` ใน `App.tsx` — ปุ่มที่ใช้ไม่ได้แสดงจางด้วย `disabled` ไม่ซ่อน):

| โปรไฟล์ | ใช้ได้ | จาง (disabled) |
| --- | --- | --- |
| SRC / KKL / SSS | Price · Label · Stock · Customer · Outbound · Support · Pending · Promotion | — |
| WAREHOUSE | Price · Stock · Outbound · Support · Pending · Promotion | Label · Customer |
| PURCHASING | Price · **Edit Price (แทน Label)** · Stock · Support · Promotion | Customer · Pending · Outbound |
| SALE_ADMIN | ตามค่า `app_page_settings` (บันทึกว่า 6 หน้าเดิมเปิดหมด ณ 2026-09-25) + Promotion — Outbound เปิดปุ่มได้แต่หน้าแสดงว่าไม่รองรับ (`branchNotSupported`) · Label ไม่มีฉลากให้ดู/พิมพ์ | Pending (โค้ดบังคับ) · ไม่มี Edit Price |

### 1.4 แผนผังไฟล์

- **แอปและสิทธิ์:** `index.html`, `main.tsx`, `App.tsx` (หน้า Price + ตัวสลับหน้า), `App.css` (สไตล์ร่วมทุกหน้า รวม `@media print`), `supabase.ts` (client เดียวของเว็บ ใช้ anon key), `auth.ts`, `LoginPage.tsx/.css`, `departmentLogin.ts`, `pageAccess.tsx` (`PageId`, `PAGE_NAV`, `DEFAULT_VISIBILITY`, `PageNavRow`, `EXTERNAL_LINKS` ปุ่มลิงก์ฟอร์มบน Hero, `IconReturnRound` + `ReturnRoundContext` ปุ่มที่ 3 "ตารางรอบรถ" — ห้าม import dialog/supabase/CSS เข้าไฟล์นี้ เพราะ `heroLinks.test.mjs` โหลดด้วย `vm` เปล่า), `AnimatedLogo.tsx`
- **หน้าอื่น:** `druglabel/` (+ `CLAUDE.md` ของตัวเอง) · `editprice/` (`EditPricePage.tsx/.css`, `engine.ts`, `productMaster.ts` + เทส) · `StockCheckPage.tsx` · `CustomerHistoryPage.tsx` · `OutboundPage.tsx` · `SaleSupportPage.tsx` + `masterColumns.ts`, `MasterUploadNotice.tsx`, `MasterRejectNotice.tsx`, `MasterUploadProgress.tsx` · `PendingDocsPage.tsx` · `PromotionPage.tsx/.css`, `PromotionCards.tsx`
- **ตารางจัดสินค้า + รอบรถกลับ (ไม่ใช่หน้า — หน้าต่างปฏิทินที่เปิดจากปุ่มบนราง Hero):** `ReturnRoundHost.tsx` (ครอบ `.app-container` ใน `App.tsx` · ให้ context เปิดหน้าต่าง), `ReturnRoundDialog.tsx` (ปฏิทิน 2 ชนิดรอบ + ป๊อปโอเวอร์เพิ่ม/แก้/ลบ พร้อมชิปเลือกชนิด เฉพาะ `canEdit`), `ReturnRoundNotice.tsx` + `useReturnRoundNotice.ts` (ป๊อปอัปแจ้งเตือนวันนี้ **เฉพาะรอบรถกลับ** + ช่องติ๊กใน localStorage), `useModalDialog.ts`, `ReturnRound.css` (`.rr-*`), `public/return-round-designs.html` (แกลเลอรีที่ผู้ใช้เลือก A5·B1·C2·D1)
- **ตรรกะที่แยกออกจาก React (ทดสอบด้วย `node --test`):** Price — `priceCache.ts`, `priceSyncHealth.ts`, `priceChangePrint.ts` · Promotion — `promotionRows.ts`, `promotionData.ts`, `promotionLabel.ts`, `promotionPrint.ts`, `promotionCardAnim.ts` · Edit Price — `editprice/engine.ts` · SaleSupport — `masterColumns.ts` · ตารางจัดสินค้า + รอบรถกลับ — `returnRounds.ts` (วันที่เวลาไทย/ตารางเดือน/กฎต่อชนิดรอบ/ช่องติ๊ก), `returnRoundData.ts` (คำสั่ง Supabase ต่อชนิดรอบ ค่าเริ่มต้น `'return'` + จำแนกชนิด error)
- **Hook ซิงค์สถานะ:** `usePriceSync.ts` และ `usePromotionSync.ts` mount ที่ `App.tsx` เหนือด่านล็อกอิน (คงอยู่ข้ามการสลับหน้า) · `useStockSync.ts` อยู่ในหน้า Stock · `useCustomerSync.ts` อยู่ในหน้า Customer
- **Agent บนเครื่องร้าน (Node ESM, SELECT-only):** `price-agent.mjs`, `stock-agent.mjs`, `pending-docs-agent.mjs`, `promotion-agent.mjs`, `customer-agent.mjs`, `mssql-readonly.mjs` (ค่าเชื่อมต่อ + ด่าน `assertReadOnlySql` ร่วม), `promaxx-agents.mjs` (supervisor เปิด Pending + Stock), `repair-promaxx-agents.mjs`, `run-*.bat`
- **CSV uploader รุ่นเดิม:** `upload-customer-history.mjs` (ทางสำรอง/manual ของ `customer_history` — แทนที่ประจำวันด้วย `customer-agent.mjs`), `upload-stock.mjs` (ปฏิเสธเขียนเมื่อพบ `stock_sync`), `deduplicate-customer.mjs` (legacy), `run-upload-*.bat`
- **SQL ตั้งต้น (รันใน Supabase SQL Editor ไม่ใช่ SSMS):** `price-agent-setup.sql`, `stock-sync-setup.sql`, `pending-docs-setup.sql`, `promotion-setup.sql`, `return-round-setup.sql`, `price-change-setup.sql`, `page-settings-setup.sql`, `product-category-setup.sql`, `salesupport-setup.sql`, `outbound-setup.sql`, `stock-setup.sql`, `customer-history-*.sql` (`customer-history-sync-setup.sql` สำหรับ Agent), `supabase-setup.sql` (schema `label`) · `supabase/migrations/` (SaleSupport/BackOrder/ราคาเปลี่ยน/Product Master — ตัวล่าสุด `202610120002`) · `supabase/functions/translate-medicine/`
- **เครื่องมือข้อมูลฉลากยา (ใช้เฉพาะนำเข้า/กู้ข้อมูล):** `label-backup.mjs`, `label-rollback-import.mjs`, `label-restore-th.mjs`, `label-scripts-common.mjs`, `import-labels.mjs`, `scripts/import-xlsx.mjs` (ดู `druglabel/CLAUDE.md`)
- **ไม่ใช่โค้ดที่ใช้งาน:** `public/*-designs.html` (แกลเลอรีเลือกดีไซน์ ไม่ถูก import) · `App.backup.20260507_110405.*` (ยัง import `papaparse` ที่ถอดแล้ว) · `design-template.css`, `animation-preview.html`, `sample-products.csv`, `product_label.xlsx`

### 1.5 ทางเดินข้อมูล ProMaxx → Supabase → เว็บ (Agent 5 ตัว)

`ProMaxx MSSQL ──(SELECT เท่านั้น · บัญชี web_readonly)──► Agent ที่ร้าน ──RPC (service_role)──► Supabase ──► เว็บ`

| Agent | ไฟล์ · launcher | อ่าน MSSQL เมื่อ | ดูนาฬิกา/คิวใน Supabase | เว็บปลุกด้วย | SQL ตั้งต้น |
| --- | --- | --- | --- | --- | --- |
| Price | `price-agent.mjs` · `run-price-agent.bat` | **08:00 น. ไทยวันละครั้ง** หรือ Admin กด "ดึงข้อมูลล่าสุด" | นาฬิกาทุก 1 วิ · คิวทุก 10 วิ | `request_price_refresh()` | `price-agent-setup.sql` |
| Stock | `stock-agent.mjs` · ผ่าน `run-pending-docs-agent.bat` → `promaxx-agents.mjs` | **เฉพาะมีคำขอ**: เปิดหน้า / 🔄 / กลับมาที่แท็บที่ข้อมูลเก่ากว่า 2 นาที | คิวทุก 30 วิ | `request_stock_refresh(p_auto)` | `stock-sync-setup.sql` |
| Pending | `pending-docs-agent.mjs` · `run-pending-docs-agent.bat` | **เฉพาะมีคำขอ** (เหมือน Stock) | คิวทุก 30 วิ | `request_pending_docs_refresh(p_auto)` | `pending-docs-setup.sql` |
| Promotion | `promotion-agent.mjs` · `run-promotion-agent.bat` | **08:05 น. ไทยวันละครั้ง** หรือ Admin กด "อัปเดตข้อมูลโปรโมชั่น" | นาฬิกาทุก 1 วิ · คิวทุก 30 วิ | `request_promotion_refresh()` | `promotion-setup.sql` |
| Customer | `customer-agent.mjs` · `run-customer-agent.bat` | **เฉพาะมีคำขอ** (เหมือน Stock/Pending — incremental จาก `latest_purchase_date`) | คิวทุก 30 วิ | `request_customer_history_refresh(p_auto)` | `customer-history-sync-setup.sql` |

- ไม่มีรอบ SELECT ถี่ — **Price/Promotion** อ่านเฉพาะรอบรายวันกับคำขอ Admin: เปิดหน้า สลับหน้า โฟกัสแท็บ หรือรีสตาร์ท Agent ไม่ทำให้ SELECT เอง (เว้นแต่มีคำขอ Admin ค้าง) · **Stock/Pending/Customer** อ่านเฉพาะเมื่อมีคำขอจากหน้าเว็บ (เปิดหน้า / 🔄 / กลับมาที่แท็บ) — ไม่มีใครเปิดหน้า = 0 query · timer ที่เหลือดูแค่นาฬิกา/คิว/แถวสถานะใน Supabase **อย่าแปลงเป็นการถาม ProMaxx**
- ⚠️ **รอบรายวันตรงนาทีเดียวเท่านั้น และไม่ชดเชยรอบที่พลาด:** `scheduledPriceDate()` ให้วันที่เฉพาะนาที 08:00 ไทย (`scheduledPromotionDate()` = นาที 08:05) — Agent ที่ไม่ได้ทำงานตอนนั้น (เครื่องดับ/รีสตาร์ทพอดี/เปิดหลังเวลา) ข้ามรอบของวันนั้นเลย ไม่มี catch-up เมื่อเปิดทีหลัง · ทางแก้คือรอรอบวันถัดไปหรือให้ Admin กดขอ · แบนเนอร์ "ตรวจราคาล้มเหลว" ของ Price (ไม่ได้ตรวจเกิน 25 ชม. หรือรอบล่าสุดล้ม) จะขึ้นในกรณีนี้ด้วย · มีเทสตรึงพฤติกรรมนี้ไว้ (`price-agent.test.mjs`, `promotion-agent.test.mjs`) — จะเพิ่ม catch-up = เปลี่ยนกฎ "อ่านเฉพาะรอบรายวันหรือคำขอ Admin" ต้องถามผู้ใช้ก่อน
- `request_*_refresh` เป็น RPC เดียวที่เว็บใช้ปลุก Agent (anon เรียกได้ throttle 10 วินาที; Stock/Pending/Customer ที่เรียกอัตโนมัติด้วย `p_auto` ต้องข้อมูลเก่ากว่า 2 นาที) ส่วนตัวเขียนข้อมูล/claim/completion เป็น `service_role` เท่านั้น
- Hash เหมือนเดิม → ส่งเฉพาะ hash/สถานะ (ขยับ `last_checked_at`) · เปลี่ยน → ส่ง snapshot/batch เข้า RPC แต่ DB เขียนเฉพาะแถวที่เปลี่ยน/ใหม่กว่าใน transaction เดียว · Realtime publish เฉพาะตารางสถานะแถวเดียว (`price_sync`, `stock_sync`, `pending_docs_sync`, `promotion_sync`, `customer_history_sync`) ไม่ publish ตารางข้อมูล
- Stock + Pending รันใน Task Scheduler ตัวเดียวผ่าน `promaxx-agents.mjs` (แต่ละตัวล้มแล้วเปิดใหม่เองใน 10 วินาที) — **ห้ามตั้ง Task `run-stock-agent.bat` ซ้อนกับ Task รวม** · Price, Promotion และ Customer แต่ละตัวมี `.bat` และ Task Scheduler แยกของตัวเอง
- บัญชี `web_readonly` ใช้ร่วม 5 Agent รวม **20 ตาราง** (Pending 7 · Stock 10 · Price 5 · Promotion 9 · Customer 5) ดู `docs/mssql-readonly-grants.md`

### 1.6 ตาราง Supabase หลัก (เต็ม: `docs/database.md`, `docs/salesupport.md`, `CLAUDE.md` หัวข้อ Database)

| กลุ่ม | ตาราง | ผู้เขียน / หมายเหตุ |
| --- | --- | --- |
| สินค้า/ราคา | `products`, `price_sync`, `price_change_log`, `price_change_seen`, `product_category` | `products` เขียนผ่าน `swap_products_from_import()` เท่านั้น (Price Agent → `sync_price_products`; ตัดปุ่มอัปโหลด CSV ด่วนในหน้า Admin ออกแล้ว 2026-12-07 แต่ RPC เดิม `upload_products_from_web` ยังคงอยู่ใน migration) · `price_sync` = สถานะแถวเดียว anon อ่านอย่างเดียว · `price_change_seen` = watermark ต่อโปรไฟล์ · `product_category` อัปโหลด XLSX ผ่านหน้า Price |
| สต๊อค | `stock`, `stock_sync` | Stock Agent (`replace_stock_snapshot`) · `stock` ไม่มี public write |
| เอกสารค้าง | `pending_transfers`, `pending_docs_sync` | Pending Agent (`replace_pending_transfers`) · anon อ่านอย่างเดียว |
| โปรโมชั่น | `promotion_items`, `promotion_sync`, `promotion_seen` + view `v_promotion_items` | Promotion Agent · เว็บเขียน `promotion_seen` ผ่าน `mark_promotions_seen` เท่านั้น · ไม่เก็บราคาปกติ (view join `products`) |
| ตารางจัดสินค้า + รอบรถกลับ — **รอบรถกลับ** | `return_rounds` | เว็บ (anon/authenticated อ่าน+เขียน — สิทธิ์ `WAREHOUSE` คุมที่หน้าจอเท่านั้น) · 1 วัน = 1 รอบ · **ไม่ publish Realtime** · ป๊อปอัปแจ้งเตือนอ่านตารางนี้ตารางเดียว · `return-round-setup.sql` รันซ้ำได้ · [`docs/return-round.md`](docs/return-round.md) |
| ตารางจัดสินค้า + รอบรถกลับ — **รอบจัดสินค้า** (เพิ่ม 2026-12-08) | `picking_rounds` | โครงสร้าง/สิทธิ์/นโยบายเหมือน `return_rounds` ทุกประการ · วันเดียวกับรอบรถกลับมีได้ (1 วัน = 1 รอบ **ต่อชนิด**) · **ไม่ publish Realtime** · ไม่เกี่ยวกับป๊อปอัป · **ต้องรัน `return-round-setup.sql` ฉบับล่าสุดซ้ำถึงจะมีตาราง** (ยังไม่รัน = ปฏิทินรอบรถกลับใช้ได้ตามปกติ แต่บันทึกรอบจัดสินค้าไม่ได้) |
| ลูกค้า | `customer_history`, `customer_history_sync` | Customer Agent (`sync_customer_history_batch` + `complete_customer_history_sync`) หรือ CSV uploader (service key) · มี PII · เว็บอ่านอย่างเดียว |
| เบิกด่วน | `outbound_requests` | เว็บ (สาขา/คลัง) · Realtime + polling 30 วินาที |
| ซัพพอร์ต | `ss_orders`, `ss_backorders`, `ss_request_items`, `ss_new_products`, `ss_tickets`, `ss_suppliers`, `product_master`, `ss_branch_notifications`, `ss_branch_notification_events` | เว็บ (anon `for all`) · แจ้งเตือนสองทางผ่าน RPC · `salesupport-setup.sql` + `supabase/migrations/` |
| ตั้งค่า | `app_page_settings` | SQL ด้วยมือเท่านั้น (ไม่มี UI แล้ว) · `editprice` และ `promotion` ไม่มีแถว |
| ฉลากยา | schema `label` | เว็บหน้า Label · `supabase-setup.sql` · ดู `ExSupabase.md` |

## 2. ขั้นตอนการทำงาน

### 2.1 คำสั่งและเทส

| คำสั่ง | ครอบคลุม | จำนวนเทส (2026-12-04 · แถว `test:hero-links` และ `test:return-round` วัดใหม่ 2026-12-08) |
| --- | --- | --- |
| `npm ci` (หรือ `npm install`) | ติดตั้ง dependencies — **ต้องทำก่อนเทส** เพราะบางชุดใช้ PGlite/esbuild | — |
| `npm run dev` · `npm run build` · `npm run preview` | dev server `:5200` · `tsc && vite build` → `dist/` · ดู build | build ผ่าน |
| `npm run test:edit-price` | สูตร/ส่งออก/ปุ่มนำทาง/Product Master ของ Edit Price | 33 |
| `npm run test:price-agent` | Price Agent, `priceCache`, `priceSyncHealth`, SQL/RLS/คิวบน PGlite | 42 |
| `npm run test:promotion` | Promotion: SQL/RLS บน PGlite, Agent, ตรรกะหน้า/โหลดรายการ/ป้าย, สัญญาไฟล์หน้า | 147 |
| `npm run test:pending-docs` | Pending Agent | 35 |
| `npm run test:stock-agent` · `npm run test:stock-sync` | Stock Agent · SQL/RPC ของ Stock บน PGlite | 13 · 3 |
| `npm run test:promaxx-agents` · `npm run test:repair-agents` | supervisor Pending+Stock · สคริปต์ซ่อม Task | 2 · 6 |
| `npm run test:master-columns` | หัวคอลัมน์ Product Master | 33 |
| `npm run test:price-change-print` | พิมพ์ป้ายทั้ง batch ราคาเปลี่ยน | 8 |
| `npm run test:department-login` · `npm run test:hero-links` | หน้าล็อกอินแยกแผนก · ปุ่มลิงก์ฟอร์ม 2 ปุ่ม + ปุ่ม "ตารางรอบรถ" บนราง Hero + ปุ่มนำทาง 8 ช่อง | 6 · 8 |
| `npm run test:return-round` | ตารางจัดสินค้า + รอบรถกลับ: `return_rounds` + `picking_rounds` SQL/RLS บน PGlite (รวมจำลองอัปเกรดจากฉบับเก่า) · ตรรกะวันที่เวลาไทย/ปฏิทิน/กฎต่อชนิดรอบ · ชั้นข้อมูล Supabase (client จำลองหลายตาราง) · สัญญาไฟล์หน้า (ไม่มี polling/Realtime, สิทธิ์ `WAREHOUSE`, ปิดด้วย ✕/Esc เท่านั้น, ขอบเขต CSS, เรขาคณิตมือถือ, ชื่อหน้าต่าง, ป้ายแดงตัวขาว, ชิป `is-on`, จุดสลับคำสั้น, ป๊อปอัปเฉพาะรอบรถกลับ) + `heroLinks.test.mjs` | 98 (19 + 16 + 28 + 27 + heroLinks 8) · วัดใหม่ 2026-12-08 หลังเพิ่มรอบจัดสินค้า (เดิม 64) |
| `npm run test:customer-upload` · `npm run test:customer-agent` | `upload-customer-history.mjs` · Customer Agent + SQL/RPC บน PGlite | 8 · 21 |
| `npm run test:audit-log` | `auditLogCore.ts` · `audit-log-setup.sql` (RLS/RPC/IP/Auth/Prune บน PGlite) | 8 |

รวม `node --test *.test.mjs editprice/*.test.mjs` = **470 ข้อ** (วัดจริง 2026-12-08 ผ่านทั้งหมด — เดิม 377 ข้อ ณ 2026-12-04 + ตารางจัดสินค้า + รอบรถกลับ 90 ข้อ (เดิม 56 ข้อก่อนเพิ่มรอบจัดสินค้า) + heroLinks เพิ่ม 3 ข้อ) + `npm run test:repair-agents` = **6 ข้อ** (16 สคริปต์เทส + สคริปต์ซ่อม Task) — ถ้าจำนวนลดลงแปลว่าเทสหาย ให้ตรวจก่อนสรุปว่า "ผ่าน" · Agent ทุกตัวมี `--dry-run` (อ่าน MSSQL อย่างเดียว) `--once` (ซิงค์ทันทีนอกตารางเวลา) `--print-sql` (ไม่ต่อ DB) และ Price/Promotion/Customer มี `--help`

**แก้อะไรให้รันอะไรเพิ่ม:**
- helper ร่วมของ Agent (`mssql-readonly.mjs`) → รันชุด Price + Pending + Stock + Promotion + Customer ทั้งหมด
- ปุ่ม/สิทธิ์/การนำทาง (`pageAccess.tsx`, ส่วนสิทธิ์ใน `App.tsx`) → `test:hero-links` + `test:edit-price` แล้วตรวจทั้ง 6 รหัสและกรณี logout/login ขณะอยู่หน้า Edit Price (รหัสอื่นต้องไม่เห็นหรือ mount หน้านี้)
- ตารางจัดสินค้า + รอบรถกลับ (`ReturnRound*.tsx`, `returnRound*.ts`, `useReturnRoundNotice.ts`, `useModalDialog.ts`, `return-round-setup.sql`, ปุ่มที่ 3 บนราง Hero ใน `pageAccess.tsx`, กฎย่อ `.app-userbar` ≤ 480px ใน `App.css`) → `npm run test:return-round` + `npm run build` แล้วตรวจในเบราว์เซอร์ด้วย **Supabase จำลอง** (ปุ่มเปิดปฏิทิน ป๊อปอัปแจ้งเตือน และมือถือ 320–480px) — ห้ามใช้ Supabase จริงเขียนข้อมูลทดสอบ · เพิ่ม/ลบปุ่มบนราง Hero ต้องคำนวณ `calc(100% - 168px)` ใหม่
- UI/CSS → `npm run build` + ตรวจในเบราว์เซอร์ด้วยข้อมูลจำลอง **ไม่อัปโหลดข้อมูลจริงเข้า Supabase เพื่อทดสอบ**
- เอกสารอย่างเดียว → ตรวจเนื้อหา ลิงก์ภายใน และ `git diff --check` ไม่ต้องรันเทสแอปซ้ำ

### 2.2 ทำงานหนึ่งรอบ

1. **อ่านก่อนแก้** — เปิดเอกสารตามตาราง "อ่านอะไรเมื่อแก้อะไร" (เอกสารขนาดใหญ่ให้ค้นหัวข้อ/คำสำคัญแล้วอ่านเฉพาะช่วงตามกฎประหยัด token ด้านบน ห้ามอ่านทั้งไฟล์) · รักษางานเดิมที่ผู้ใช้ค้างไว้ (`git status`) · ตรวจข้อความในเอกสารกับโค้ดก่อนอ้าง
2. **ห้ามเดาข้อความ/ชุดค่า/กฎธุรกิจที่ผู้ใช้ยังไม่ยืนยัน** (เช่น ข้อความของโปรชุดค่าใหม่ — ต้องถามและให้ผู้ใช้ยืนยันก่อน) · แกลเลอรี `public/*-designs.html` ใช้ให้ผู้ใช้เทียบแบบก่อนใส่จริง
3. **แก้เฉพาะขอบเขตงาน** ตามกฎใน 2.5
4. **ตรวจ** ตามตาราง 2.1
5. **อัปเดตเอกสารให้ตรงโค้ด** — ฟีเจอร์: `docs/<ฟีเจอร์>.md` + หัวข้อใน `CLAUDE.md`/`AGENTS.md` เมื่อกฎ/สถานะ/ข้อห้ามเปลี่ยน · เปลี่ยน SQL ของ Agent: `docs/mssql-readonly-grants.md` · เปลี่ยนไฟล์ฝั่ง Agent: `วิธีติดตั้ง-agent-*.md` · เพิ่มหน้า: `PageId` + `PAGE_NAV` + props/handlers ของทุกหน้า + `app_page_settings` (Edit Price/Promotion เป็นข้อยกเว้น)
6. **ประเมินโควต้า Supabase** เมื่อกระทบการอ่าน/เขียน/Realtime (หัวข้อ "Supabase Free Plan")
7. **เมื่อผู้ใช้สั่งให้ส่งงานขึ้นระบบ** — รวมผ่าน Pull Request เข้า `master` (ประวัติ repo ใช้ branch `codex/*` และ `claude/*`) → Vercel deploy → ตรวจเว็บจริงตาม 2.3 · ถ้าไฟล์ฝั่ง Agent เปลี่ยน แจ้งผู้ใช้ 4 อย่างตาม 2.4
8. **รายงานตามจริง** — แยก "ทดสอบใน workspace" ออกจาก "ยืนยันบนเว็บจริง/MSSQL จริง/เครื่องร้าน" และบอกสิ่งที่ยังรอผู้ใช้

### 2.3 เผยแพร่และตรวจเว็บจริง

- branch หลักคือ **`master`** · **push/merge เข้า `master` = Vercel deploy เว็บจริงอัตโนมัติ** (build ราว 90 วินาที) ไม่ต้องรัน `npx vercel --prod` (ใน repo มีทั้ง `vercel.json` และ `netlify.toml` ที่เป็นแค่ config build/SPA redirect — ช่องทาง deploy ที่ใช้จริงตาม `CLAUDE.md` คือ Vercel)
- **ผู้ใช้ทดสอบจากเว็บจริง ไม่ใช่ localhost** — ถ้าผู้ใช้บอกว่า "แก้แล้วยังไม่เห็น" อย่าเพิ่งแก้โค้ดซ้ำ ตรวจตามลำดับ: (1) `curl -s https://anin-label.vercel.app/ | grep -o 'assets/index-[A-Za-z0-9_-]*\.\(js\|css\)'` เทียบ hash กับ `dist/assets/` ที่เพิ่ง build (2) **CSS hash ตรง = deploy แล้ว · JS hash ไม่ตรงไม่ได้แปลว่ายังไม่ deploy** (ค่าจาก `.env` ฝังอยู่ใน JS Vercel ใช้ค่าของตัวเอง hash จึงต่างเสมอ) ให้ดึงไฟล์ JS มา `grep` หาข้อความใหม่ที่เพิ่งเขียนแทน (3) ยืนยันแล้วว่า deploy → ให้ผู้ใช้กด **Ctrl+Shift+R** (F5 เฉย ๆ ได้ไฟล์เก่าจาก cache)
- ตรวจสถานะ Vercel ของ merge commit และ assets บนเว็บจริงให้ตรงกับ build ก่อนบอกว่า "เผยแพร่แล้ว" · การแก้ใน workspace หรือส่ง ZIP ไปเครื่องร้านอย่างเดียวยังไม่ deploy Badge/หน้าเว็บ · `--print-sql` ที่ผ่านยืนยันเพียงว่าไฟล์/SELECT พร้อม ไม่ได้ยืนยันการเชื่อมต่อ MSSQL หรือการซิงค์จริง

### 2.4 อัปเดต Agent ที่เครื่องร้าน — **ใช้ `git pull` ไม่ได้** (ผู้ใช้แจ้ง 2026-12-02)

เครื่องที่รัน Agent อัปเดตด้วย **ดาวน์โหลดไฟล์ที่เปลี่ยนแล้ววางทับ** ข้อความใน `วิธีติดตั้ง-agent-*.md` ที่ให้ `git pull` / `git status` / ใช้โฟลเดอร์ `git clone` ล้าสมัยแล้ว (ส่วนเครื่องพัฒนา Arm / BigYa-spare ยัง `git pull origin master` แล้ว `npm install` ได้ตามปกติ — ตรวจ `git status` ก่อนเพื่อไม่ชนกับของค้าง) · ทุกครั้งที่ไฟล์ฝั่ง Agent เปลี่ยน ต้องบอกผู้ใช้ครบ 4 อย่าง:

1. **ชื่อไฟล์ที่ต้องวางทับ** — ไล่ด้วย `git diff --name-only <รุ่นที่เครื่องร้านมี>..HEAD` เฉพาะไฟล์ฝั่ง Agent: `*-agent.mjs`, `mssql-readonly.mjs`, `promaxx-agents.mjs`, `*.bat`, `package.json`/`package-lock.json` · ตรวจก่อนว่าไฟล์ช่วยที่ Agent `import` ไม่เปลี่ยน (ถ้าเปลี่ยนต้องวางทุกไฟล์ที่เปลี่ยน) · บอกชัดว่าต้อง `npm ci` หรือไม่ (เฉพาะรอบที่ `package*.json` เปลี่ยน)
2. **ลิงก์ดาวน์โหลด** (repo เป็น public) — หลัง merge: `https://github.com/it-anin/anin_sale_support/raw/master/<ไฟล์>` · ก่อน merge: ลิงก์ผูก commit SHA เต็ม (`…/blob/<SHA>/<ไฟล์>` หรือ `https://raw.githubusercontent.com/it-anin/anin_sale_support/<SHA>/<ไฟล์>`) เพราะ branch อาจถูกลบหลัง merge แต่ SHA ไม่หาย · เครื่อง Agent อาจออก GitHub ไม่ได้ → ผู้ใช้ดาวน์โหลดจากเครื่องอื่นแล้วนำไปวาง
3. **SHA-256 ของไฟล์** (`sha256sum <ไฟล์>`) ให้ตรวจที่เครื่องร้านด้วย `certutil -hashfile <ไฟล์> SHA256` · ถ้าคัดลอกข้อความมาวางค่าอาจต่าง (ขึ้นบรรทัด/BOM) ให้ดูผล `--dry-run` แทน
4. **ลำดับและวิธีตรวจ** — End Task → วางทับ → `node <agent>.mjs --dry-run` (บอกว่าต้องเห็นบรรทัดอะไร) → Run Task · บอกด้วยว่า SQL ใน Supabase / `GRANT` ใน SSMS ต้องทำก่อน หลัง หรือไม่ต้องทำ

- ให้ **ดาวน์โหลดไฟล์** ไม่ใช่เปิด Notepad แล้ววางข้อความ (ภาษาไทยเพี้ยนถ้าไม่ได้บันทึกเป็น UTF-8) · `.env` ของ Agent ไม่อยู่ใน repo จึงไม่ถูกทับ · ไฟล์ `.bat` ต้องเป็น **CRLF** — ไฟล์ที่ดาวน์โหลดจาก raw เป็น LF ต้องแปลงก่อนใช้ (VS Code → เปลี่ยน End of Line เป็น CRLF)
- Task Scheduler: **เอาติ๊ก "Stop the task if it runs longer than 3 days" ออก** · `.bat` ใช้ `ping` หน่วงเวลา ไม่ใช้ `timeout` (ใช้ไม่ได้ตอนไม่มีหน้าจอ)
- แยกให้ชัดเสมอ: (ก) merge/push ให้มีไฟล์ให้ดาวน์โหลด (ข) Vercel deploy เว็บ (ค) SQL/Agent บนเครื่องร้าน — อย่าบอกว่าพร้อมใช้จริงทั้งหมดเพียงเพราะทดสอบใน workspace

### 2.5 กฎที่ห้ามพลาด (สรุปข้ามฟีเจอร์ — รายละเอียดอยู่ในหัวข้อเฉพาะเรื่องและ `CLAUDE.md`)

| หมวด | กฎ | ตรวจที่ |
| --- | --- | --- |
| MSSQL | ProMaxx เป็น POS หลัก — **SELECT อย่างเดียว** ห้ามสร้าง/แก้ view/index/trigger/procedure/ตารางพัก · ห้ามเบราว์เซอร์ต่อ MSSQL · ห้ามเปิดพอร์ต 1433 หรือทำ API ในร้านแล้วเปิด tunnel · ทุก SQL ของ Agent ผ่าน `assertReadOnlySql`: ต้องขึ้นต้นด้วย `SELECT` (CTE ที่ขึ้นต้น `WITH` จึงใช้ไม่ได้) · ห้ามมี `;` · ห้ามมีคำ `INSERT/UPDATE/DELETE/MERGE/DROP/ALTER/CREATE/TRUNCATE/EXEC/EXECUTE/GRANT/REVOKE/DENY/INTO/BACKUP/RESTORE/DBCC/SHUTDOWN/KILL` แม้อยู่ในสตริง (คอมเมนต์ถูกตัดก่อนตรวจ) | `mssql-readonly.mjs` |
| MSSQL | บัญชี `web_readonly` ใช้ร่วม 5 Agent (20 ตาราง) — แก้ SQL/GRANT ตัวไหนต้องแก้ตารางสิทธิ์และรัน query ตรวจ · ทดสอบสิทธิ์ด้วย `fn_my_permissions` ห้ามลองเขียนจริง | `docs/mssql-readonly-grants.md` |
| ถามเมื่อไร | ห้ามเพิ่มรอบ SELECT ตามเวลา/focus/สลับหน้า — Price 08:00 + Admin · Promotion 08:05 + Admin · Stock/Pending/Customer เฉพาะมีคำขอ | 1.5 |
| Supabase | คำสั่งที่เปลี่ยนข้อมูลต้อง `await` และเช็ก `error` เสมอ — `void supabase.from(...)...` ไม่เคยส่งคำขอจริง (query builder เป็น thenable ไม่ใช่ Promise) · ห้ามลบแถวใน state ก่อน DB ยืนยัน | `CLAUDE.md` หัวข้อ `void supabase` |
| Supabase | `products` เขียนทางเดียวคือ `swap_products_from_import()` (เทียบ barcode แก้เฉพาะแถวที่ต่าง) และต้องเรียก `log_price_changes()` ก่อนแก้ในธุรกรรมเดียวกัน — ห้ามรัน swap รุ่นเก่าของบอท CSV ทับ | `price-agent-setup.sql` |
| Supabase | Realtime publish เฉพาะตารางสถานะ/สรุปแถวเดียว ไม่ publish ตารางที่เขียนทีละหลายร้อยแถว (`price_change_log`, `stock`, `pending_transfers`, `promotion_items`, `customer_history`) · `pending_docs_sync`/`customer_history_sync` (`last_error`) อ่านได้สาธารณะ — ใส่ข้อความสั้นจาก `publicErrorMessage()` ห้ามข้อความดิบของ driver | `*-setup.sql` |
| โควต้า | ใช้ Supabase Free เป็นค่าเริ่มต้น ประเมินก่อนเพิ่ม polling/Realtime/query ก้อนใหญ่ ห้ามอัปเกรดแผนหรือซื้อ add-on เอง | หัวข้อ "Supabase Free Plan" |
| ความลับ | `.env`, log และ ZIP ติดตั้งห้าม commit · ค่าลับของ Agent ห้ามขึ้นต้น `VITE_` (Vite ฝังลง JS สาธารณะ) | `.gitignore` |
| ป้ายราคา | **FROZEN**: ห้ามแก้ `.lbl-*`, `.label-print`, `.print-only`, `generateBarcode` (CODE128 `width: 3, height: 90` + `barcodeCache` ห้ามเอา cache ออก), `FIXED_THERMAL` โดยผู้ใช้ไม่สั่ง · เปลี่ยนโครงป้ายต้องแก้ 3 จุดพร้อมกัน (Live Preview / Preview modal / `.print-only`) | `App.tsx`, `App.css` |
| ป้ายโปรโมชั่น | `PROMOTION_LABEL_CSS` **ห้ามมี `@page`** (ถูก inject เข้าหน้าหลักเพื่อพรีวิว จะไปทับการพิมพ์ของหน้า Price) — `@page` อยู่ใน `PROMOTION_PRINT_PAGE_CSS` ที่ใช้เฉพาะ popup พิมพ์ | `promotionLabel.ts` |
| ตาราง UI | `.product-table` (หน้า Price, Stock, Customer, Outbound, Pending — ทุกหน้ายกเว้น Price ใส่ `.stock-table` ซ้อนอีกชั้น) และ `.ss-table` (Sale Support, กว้างขั้นต่ำ 1500px) เป็น `table-layout: fixed` — มีเพียง `.ss-table--order` / `.ss-table--backorder` ที่ override เป็น `auto` · เพิ่มปุ่ม/ข้อความในเซลล์ของตาราง fixed ต้องขยาย `width` คอลัมน์นั้นและหั่นจากคอลัมน์อื่นให้รวม 100% (เนื้อหาที่ล้นถูก `overflow` ตัดหายทั้งที่อยู่ใน DOM) · ผลรวม % เกิน 100 ไม่ได้แปลว่าเป็น auto layout · `grep -n table-layout App.css` ก่อนสรุป (ข้อความใน `CLAUDE.md` ที่ว่า `.ss-table` เป็น auto ล้าสมัยแล้ว) | `App.css` |
| ค้นหา | ค้นเลข 6 หลักต้อง `.or('sku.eq.x,barcode.eq.x')` (ตรงตัวทั้งสองคอลัมน์) ห้ามกลับเป็น `.eq('sku', …)` อย่างเดียว | `App.tsx` |
| สิทธิ์/หน้า | Edit Price เปิดเฉพาะ `PURCHASING` (ตรวจซ้ำตอน render) ไม่เพิ่ม row ใน `app_page_settings` ไม่เพิ่ม `onGoEditPrice` · Pending ปิดสำหรับ PURCHASING/SALE_ADMIN · ห้ามเอา `branchNotSupported` ออกจาก `OutboundPage.tsx` (Sale Admin จะส่งใบเบิกในนามสาขา SRC โดยไม่รู้ตัว) | `App.tsx`, `pageAccess.tsx` |
| โปรไฟล์ | `Profile.branch` ทำ 3 หน้าที่ (ดู 1.3) · CHECK ของ `promotion_seen` ต้องตรงกับ `PROFILES` · เพิ่มรหัส/สาขาใหม่ต้องไล่ทุกจุดที่ใช้ `branch` | `auth.ts` |
| Windows | `.bat` ที่มี label/goto ต้องเป็น **CRLF** — `.gitattributes` บังคับเฉพาะ `run-pending-docs-agent.bat`, `run-price-agent.bat`, `run-promotion-agent.bat`, `run-customer-agent.bat` (`run-stock-agent.bat` เป็น CRLF ใน repo แต่ไม่มีกฎบังคับ) อย่าแปลงเป็น LF | `.gitattributes` |
| เอกสาร | เอกสารขนาดใหญ่ (`docs/promotion.md`, `docs/salesupport.md`, `CLAUDE.md`, `AGENTS.md` ส่วนที่เปิดอ่านเพิ่ม หรือ Markdown > ~50 KB / ~300 บรรทัด) **ห้ามอ่านทั้งไฟล์** — ไล่หัวข้อ (`rg -n '^#'`) + ค้นคำสำคัญแล้วอ่านเฉพาะช่วง ~15–30 บรรทัด และไม่เปิดอ่านหลายบล็อกใหญ่พร้อมกัน | [`.agent/rules/promotion-token-guard.md`](.agent/rules/promotion-token-guard.md) |

## 3. สิ่งที่แก้ไขล่าสุด

เรียงใหม่สุดก่อน (จาก `git log --first-parent` ของ `master` กับ `docs/promotion.md`) · ✅ = ทดสอบใน workspace แล้ว · ⏳ = ยังต้องทำ/ยืนยันนอก workspace

| วันที่ | การเปลี่ยนแปลง | อ้างอิง |
| --- | --- | --- |
| 2026-12-08 | **ตารางจัดสินค้า + รอบรถกลับ — เพิ่ม "รอบจัดสินค้า" เป็นรอบชนิดที่ 2 ในปฏิทินเดียวกัน (ตามคำสั่งผู้ใช้):** เปลี่ยนชื่อหน้าต่างปฏิทินเป็น "ตารางจัดสินค้า + รอบรถกลับ" · ตารางใหม่ `picking_rounds` ใน `return-round-setup.sql` (รูปแบบเหมือน `return_rounds` ทุกประการ · เลือก **2 ตารางแยก** แทนคอลัมน์ "ชนิด": ไม่ต้องแก้คีย์หลักของตารางที่ใช้งานจริง · แท็บเว็บรุ่นเก่าไม่เห็นรอบใหม่ปนเป็นรอบรถกลับ · ป๊อปอัปไม่ต้องกรองชนิด · รันซ้ำได้ — แลกกับ 2 คำขอต่อการโหลดเดือน) · วันเดียวกันมีได้ทั้งสองชนิด · ป้ายรอบจัดสินค้า = พื้นแดงเข้ม ขอบแดง ตัวหนังสือขาว (ความต่างสี ≈ 5.6–6.6:1) · ชิป `rr-chip` ในป๊อปโอเวอร์ 2 อัน (`is-on` = วันนั้นมีรอบชนิดนั้น · ส่วนที่กดเลือกชนิดที่จะแก้ได้ผู้ช่วยเพิ่มเอง) · หน้าต่างกว้าง 640→720px + ป้ายคำสั้น "จัด"/"รอบ" ที่ ≤ 700px · `.rr-cell` ห้ามใช้ `aspect-ratio` (ช่องสองป้ายกว้างทับช่องข้าง) · ชั้นข้อมูลรับชนิดรอบ (ค่าเริ่มต้น `'return'` — **ป๊อปอัปแจ้งเตือนยังเป็นรอบรถกลับล้วน**) · โหลดรอบจัดสินค้าแยกและ degrade ได้ (ตารางยังไม่ถูกสร้าง = ปฏิทินรอบรถกลับไม่พัง + แถบเตือนสีอำพันเฉพาะคลังสินค้า) · **ชื่อปุ่มบนราง Hero ยังเป็น "ตารางรอบรถ"** (ผู้ใช้ระบุแก้เฉพาะ `ReturnRoundDialog.tsx`) · `npm run test:return-round` 98 ข้อ + เทสทั้งชุด 470 ข้อผ่าน + `tsc --noEmit` + `npm run build` ผ่าน + ตรวจกลายพันธุ์ 19 แบบจับได้ครบ + Chromium (Vite dev server) กับ Supabase จำลอง 74/74 + ความกว้าง 320–1280px 42/42 ✅ · ⏳ **ต้องรัน `return-round-setup.sql` ฉบับล่าสุดซ้ำใน Supabase จริง** เพื่อสร้าง `picking_rounds` (ยังไม่เคยสร้างบนของจริง) · ⏳ ยังไม่ merge เข้า `master` (commit แล้วบน branch `claude/focused-franklin-o8pvm1` — ยังไม่เปิด PR) · ⏳ ยังไม่ได้ตรวจกับ Supabase จริง/มือถือจริง/Safari/Firefox | [`docs/return-round.md`](docs/return-round.md) |
| 2026-12-08 | **ตารางรอบรถ — ปฏิทินบันทึก "รอบรถกลับ" + ป๊อปอัปแจ้งเตือน (ปุ่มวงกลมที่ 3 บนราง Hero ไม่ใช่หน้าใหม่):** ตาราง `return_rounds` ใน `return-round-setup.sql` (1 วัน = 1 รอบ + หมายเหตุ ≤ 200 · ไม่ publish Realtime) · `ReturnRoundHost/Dialog/Notice.tsx` + `useReturnRoundNotice.ts` + `useModalDialog.ts` + `returnRounds.ts` + `returnRoundData.ts` + `ReturnRound.css` · ทุกรหัสดูได้ **เฉพาะ `WAREHOUSE` เพิ่ม/แก้/ลบ** (คุมที่หน้าจอ) · ป๊อปอัปเมื่อ "วันนี้" (เวลาไทย) มีรอบ พร้อมช่องติ๊กไม่ต้องแจ้งเตือนอีกวันนี้ (localStorage ต่อรหัส+วัน) · ไม่มี Realtime/polling/จุดแดง · เพิ่มกฎย่อแถบผู้ใช้ `.app-userbar` ที่ ≤ 480px (ปุ่มออกจากระบบเหลือไอคอน) กันทับปุ่มที่ 3 · `npm run test:return-round` 64 ข้อ + เทสทั้งชุด 436 ข้อผ่าน + `tsc --noEmit` + `npm run build` ผ่าน + ตรวจกลายพันธุ์ 27 แบบจับได้ครบ + ตรวจใน Chromium กับ Supabase จำลอง 198/198 จุดตรวจ ✅ · ✅ merge เข้า `master` แล้ว (PR [#57](https://github.com/it-anin/anin_sale_support/pull/57) · squash `7496869` · Vercel production deploy สำเร็จ 2026-12-08) · ⏳ ต้องรัน `return-round-setup.sql` ใน Supabase จริงก่อนใช้ (ผู้ใช้ยังไม่ยืนยันว่ารันแล้ว) · ⏳ ยังไม่ได้ตรวจกับ Supabase จริง/มือถือจริง/Safari/Firefox · **ติดตามผล (2026-12-08 ตามคำสั่งผู้ใช้):** เอาแถบ "รหัสนี้ดูได้อย่างเดียว — เพิ่ม/แก้ไข/ลบได้เฉพาะรหัสคลังสินค้า" ออกจากหน้าต่างปฏิทิน (รหัสอื่นแค่ไม่เห็นปุ่มแก้ไข — อย่าใส่กลับโดยไม่ถาม · มีเทสกัน) และปรับเทสป๊อปอัปไม่ให้ล็อกถ้อยคำ เพราะผู้ใช้แก้ข้อความป๊อปอัปเองบน GitHub (`c448811`) ทำให้เทสเดิมแดงบน `master` | PR [#57](https://github.com/it-anin/anin_sale_support/pull/57) · [`docs/return-round.md`](docs/return-round.md) |
| 2026-12-07 | **Promotion — ขยายขนาดข้อความบนป้ายราคาโปรโมชั่น (`promotionLabel.ts` + `promotionLabel.test.mjs` + `docs/promotion.md`):** ขยาย `.pl-mem` (`เฉพาะสมาชิก`) เป็น `8pt` เท่า `SALE` (ปรับ padding แคปซูลและ `.pl-head` gap ให้เดือนกว้างสุดอย่าง `28–30 เม.ย. 69` ไม่ล้น) · ขยาย `.pl-period` (วันที่มุมขวาบน) เป็น `6pt` พร้อมคลาส `.is-long` (`4.6pt` ตัดขึ้น 2 บรรทัดรองรับทั้ง `–` และ `-` พร้อม `overflow-wrap:anywhere` เมื่อยาวเกิน 14 ตัวอักษร) · ขยายราคาเก่า `.pl-old` และหน่วย `.pl-unit` เป็น `13pt` (`--lf` ผ่าน `leftFontPt()` นับความกว้างสระ `แ` และลดขนาดอัตโนมัติเฉพาะรายการยาวเพื่อไม่ให้ชนราคาโปร · เพิ่ม `gap:.08cm` / `padding-bottom:.03cm` กันวรรณยุกต์ซ้อนอย่าง `ต่อชิ้น` และสระล่างอย่าง `ต่อถุง`/`ต่อคู่` ชิด) · คงขนาดป้าย `4.5×4cm` และบาร์โค้ด `.82cm` + quiet zone `.27cm` · ตรวจ Chromium 20 กรณี × 3 ฟอนต์ (Sarabun / Noto Sans Thai / fallback) + หน้าแอปจริง + PDF A4 แนวนอน 30/31 ป้าย = 1/2 หน้า, `npm run test:promotion` **147 ข้อ**, `node --test *.test.mjs editprice/*.test.mjs` **369 ข้อ**, `test:repair-agents` **6 ข้อ**, `npm run build` ผ่าน ✅ · แก้เฉพาะฝั่งเว็บ ไม่ต้องอัปเดต Agent หรือ SQL/GRANT และไม่เพิ่มคำขอ Supabase | — |
| 2026-12-04 | **Customer — ซิงค์ประวัติการซื้อ R06.158 จาก MSSQL อัตโนมัติแบบ on-demand แยก Task และ `.bat` อิสระ (`customer-agent.mjs` + `run-customer-agent.bat` + `customer-history-sync-setup.sql` + `useCustomerSync.ts` + `CustomerHistoryPage.tsx`):** รันผ่าน `run-customer-agent.bat` (CRLF) แยกจาก Promotion โดยไม่แก้ไฟล์ Promotion · อ่าน MSSQL ด้วย query จากรายงาน `R06.158` (`TRANS`, `TRANDETAILITEM`, `VOUCHER`, `PERSON`, `ITEMS` เฉพาะเปิดหน้า / กด 🔄 / กลับมาแท็บที่เก่ากว่า 2 นาที · overlap 7 วัน · แบ่งช่วงละ 7 วัน · เทียบ `dedupe_key` + `normalizePhone` เดียวกับ `upload-customer-history.mjs` และตรวจ SHA-256) · เพิ่ม `customer_history_sync` (1 แถว เปิด Realtime เฉพาะตารางนี้ + `sync_customer_history_batch` แบบ incremental) + ดัชนีค้นหา `pg_trgm` GIN + `phone text_pattern_ops` + `analyze` + RPC `search_customer_history(p_query)` (`MATERIALIZED CTE` กัน `statement_timeout` 3 วิของ `anon`) · หน้า `Customer` เพิ่ม Glass Loop + ปุ่ม 🔄, re-run เมื่อ `dataVersion` เปลี่ยน, `.abortSignal()`, skeleton ตอนกด Enter, และ retry อัตโนมัติ 1 ครั้ง · `npm run test:customer-agent` **21 ข้อ**, `node --test *.test.mjs editprice/*.test.mjs` **367 ข้อ**, `test:repair-agents` **6 ข้อ**, `npm run build` ผ่าน ✅ · ⏳ ยังรอ `GRANT SELECT ON dbo.PERSON`, รัน/อัปเดต `customer-history-sync-setup.sql` (รวมดัชนีค้นหาและ RPC `search_customer_history`), วางไฟล์ที่เครื่องร้าน (รวมแปลง CRLF ของ `run-customer-agent.bat`), `--dry-run`, ตั้ง Task ใหม่ `ANIN Customer Agent` และปิด Task CSV เดิม | [#50](https://github.com/it-anin/anin_sale_support/pull/50) + fix |
| 2026-12-03 | **Promotion — แสดงสินค้าแถมบนการ์ดข้อมูลและ Popup แบบที่ 5 · Pill Chips + Copy SKU (`promotion-agent.mjs` + `promotion-setup.sql` + `promotionRows.ts` + `promotionData.ts` + `PromotionCards.tsx` + `PromotionPage.tsx/.css`):** Agent อ่านจาก `dbo.PROFREEITEM` + `ITEMS` + `UNITNAME` ด้วย `PROMOTION_FREE_ITEMS_SQL` (ไม่ต้องขอ MSSQL `GRANT` เพิ่ม) → ส่ง `free_items jsonb` (`[{ sku, name, unit, qty }]`) · `promotion-setup.sql` เพิ่มคอลัมน์ `free_items` + ล้าง `data_hash` เมื่อ `< 4` คอลัมน์ (ไม่รีเซ็ต `notify_at`) · เว็บมี fallback `42703` เมื่อ view ยังเก่า · การ์ดข้อมูล (`PromotionInfoCard`) แสดงชิป `FreeCardChips` (ไม่ใช่ button ซ้อน `article`) และแสดง `"สินค้าแถมนอกระบบ"` เมื่อไม่มีข้อมูลใน `PROFREEITEM` (ไม่แสดงบนการ์ดพิมพ์ป้ายปกติ `PromotionCard`) · Popup (`PromotionInfoPopup`) แสดงแถบสินค้าแถมพร้อมปุ่มชิปคัดลอก SKU (`คัดลอก SKU แล้ว ✓` หรือ `"สินค้าแถมนอกระบบ"`, คงห้าม `+ FREE`/ราคา) · ช่องค้นหาหลักหาของแถมได้ (`matchesFreeItems`) โดยไม่กวนค้นหาใน Popup · `npm run test:promotion` **145 ข้อ**, `node --test *.test.mjs editprice/*.test.mjs` **346 ข้อ**, `test:repair-agents` **6 ข้อ**, `npm run build` ผ่าน ✅ · ⏳ รอรัน `promotion-setup.sql` ใน Supabase และวาง `promotion-agent.mjs` ทับที่ร้าน | [#45](https://github.com/it-anin/anin_sale_support/pull/45) |
| 2026-12-03 | **Promotion — อนิเมชั่นตอนกดปุ่ม “← กลับ” แบบที่ 1 · Slide Right & Reveal (`promotionCardAnim.ts` + `PromotionPage.tsx` + `PromotionPage.css` + `promotionPage.test.mjs`):** ปุ่ม `.promo-btn--back` ชี้เมาส์แล้วลูกศรขยับซ้าย · กดกลับแล้วปุ่มยุบ + ลูกศร `←` สไลด์ซ้าย หน้าโปรเลื่อนขวาจางออก แล้วหน้าการ์ดเลื่อนเข้าจากซ้ายพร้อมขอบการ์ดเดิมเรืองฟ้าสั้น ๆ · แยก `key="detail"` / `key="overview"` กัน React นำ DOM มาใช้ซ้ำ · Web Animations API ล้วน ไม่มี timer และเคารพ `prefers-reduced-motion` · แก้เฉพาะฝั่งเว็บ ไม่ต้องอัปเดต Agent หรือ SQL/GRANT และไม่เพิ่มคำขอ Supabase ✅ | — |
| 2026-12-03 | **Promotion — เพิ่มคำว่า “เฉพาะสมาชิก” บนทุกป้ายโปรโมชั่น (แบบที่ 2 · แคปซูลคู่ `SALE \| เฉพาะสมาชิก` ใน `promotionLabel.ts` + `promotionLabel.test.mjs`):** เชื่อมป้าย `SALE` (พื้นส้ม · คงตาม `584c12c`) กับ `เฉพาะสมาชิก` (พื้นครีมขาว `#fff6ec` ตัวน้ำเงินเข้ม) เป็นแคปซูลคู่ขอบส้ม `.pl-duo` มุมซ้ายบน แสดงบนทุกป้ายโปรโมชั่นทั้งพรีวิว/การ์ดพัด/หน้าต่างพิมพ์ A4 (ไม่แตะป้ายราคาปกติ FROZEN) · คงขนาดราคาโปรเต็ม `26pt`, ชื่อ 3 บรรทัด และบาร์โค้ดสูง `0.82cm` + quiet zone `0.27cm` · แก้เฉพาะฝั่งเว็บ ไม่ต้องอัปเดต Agent หรือ SQL/GRANT และไม่เพิ่มคำขอ Supabase ✅ | [#42](https://github.com/it-anin/anin_sale_support/pull/42) |
| 2026-12-03 | **Promotion — กดการ์ดข้อมูลฉีกคูปอง (แบบที่ 32 · Right-Stub Peel Down) เปิด Popup ดูรายการสินค้าร่วมรายการ (`PromotionCards.tsx` + `PromotionPage.tsx` + `PromotionPage.css` + `promotionCardAnim.ts`):** กดการ์ดข้อมูล (`200776 MYBACIN` 11/1/1 · `BMSs 490 free S00159` 11/2/1) คูปองใบจริงลอยขึ้นกลางจอแล้วฉีกซีกขวา `+ FREE` โค้งร่วงลงล่าง ก่อนเปิด `PromotionInfoPopup` · หัว Popup มีชื่อโปร + บรรทัดใหม่ **"สินค้าที่ร่วมรายการ"** · **ไม่มี Badge `+ FREE`** · **ไม่แสดงราคาสินค้า** (ทั้งตัวเลขและข้อความ) · ค้นหาได้และคลิกแถวเพื่อคัดลอก SKU · ยังเข้าหน้าพิมพ์ป้ายไม่ได้/ไม่มีปุ่มพิมพ์ · ใช้ WAAPI ล้วน ไม่มี `setTimeout`/`setInterval` · แก้เฉพาะฝั่งเว็บ ไม่ต้องอัปเดต Agent หรือ SQL/GRANT และไม่เพิ่มคำขอ Supabase ✅ | — |
| 2026-12-03 | **Promotion — ภาพหัวการ์ดข้อมูลโปรโมชั่น แบบที่ 5 · Ticket Stub & Gift Coupon (`PromotionCards.tsx` + `PromotionPage.css`):** แทนที่ไอคอน ⓘ เดิมด้วยคูปองฉีกครึ่ง SVG สินค้าทั่วไป + เงื่อนไขจริง (`group.condition` · ไม่มีเงื่อนไข = `"โปรโมชั่นของแถม"`) และกล่องของแถม + ตรา `+ FREE` · คงสิทธิ์ไม่เข้าหน้าพิมพ์ป้ายและไม่ใช้ `dangerouslySetInnerHTML` · ไม่เพิ่มคำขอ/Storage/Egress ใน Supabase ✅ | [#37](https://github.com/it-anin/anin_sale_support/pull/37) |
| 2026-12-03 | **Promotion — อนิเมชั่นกดเข้าการ์ดที่พิมพ์ป้ายได้ (`promotionCardAnim.ts`):** เมื่อกดการ์ด `PromotionCard` ป้ายบนการ์ด (สูงสุด 3 ใบ) ลอยขึ้นเหนือขอบการ์ด → หุบซ้อนรวมกันเป็น 1 ป้ายค้าง 0.1 วิ → พลิกแผ่น 3 มิติ (+ แสงกวาดผิวป้าย) กระจายลงแต่ละช่องทีละใบ · Web Animations API ล้วน ไม่มี `setTimeout`/`setInterval` · ข้ามการ์ดข้อมูล `PromotionInfoCard` และเคารพ `prefers-reduced-motion` ✅ | [#35](https://github.com/it-anin/anin_sale_support/pull/35) |
| 2026-12-03 | **Promotion — `200776 MYBACIN` (ชุด 11/1/1 "ลดเฉพาะ x บาทแรก") เป็นการ์ดข้อมูลอย่างเดียวเหมือน 11/2/1:** ย้าย 11/1/1 จาก `SHOWN_GIFT_COMBOS` (ว่างแล้ว) ไป `INFO_ONLY_PROMOTION_COMBOS` / `INFO_ONLY_COMBOS` — การ์ดยังโชว์พร้อม "ลดเฉพาะ 65 บาทแรก" แต่กดเข้าหน้าพิมพ์ไม่ได้ · Agent ส่งแถวโดย `promo_price`/`promo_text` เป็น NULL จุดแดง/NEW จึงไม่นับ · ปรับ tooltip `INFO_ONLY_EXPLAIN` และข้อความ `--dry-run` ให้ครอบคลุมทั้ง 11/1/1 และ 11/2/1 ✅ | [#34](https://github.com/it-anin/anin_sale_support/pull/34) |
| 2026-12-03 | **Promotion — ชุด 11/2/1 "ทุกๆ x บาท" (ตอนนี้ `BMSs 490 free S00159`) เป็นการ์ดข้อมูลอย่างเดียว:** ขึ้นหน้าแรกพร้อม "ซื้อครบ x บาท" แต่กดเข้าไปพิมพ์ป้ายไม่ได้ (`PromotionInfoCard` ไม่มี onClick/role/tabIndex) · Agent ยังส่งแถวขึ้น Supabase แต่ `promo_price`/`promo_text` เป็น NULL จุดแดง/NEW จึงไม่นับ · ตัดสินใน JS 2 ที่ที่ต้องตรงกัน (`isInfoOnlyPromotion` ใน Agent · `isInfoOnly` ใน `promotionRows.ts`) · ใน PR เดียวกันเคยตัดทั้งชนิดโปร (`25cbe07`) แล้วกลับเป็นการ์ดข้อมูล (`765bebf`) ตามที่ผู้ใช้อธิบายเพิ่ม ✅ | [#32](https://github.com/it-anin/anin_sale_support/pull/32) |
| 2026-12-02 → 03 | **Promotion — `200776 MYBACIN` (ชุด 11/1/1 "ลดเฉพาะ x บาทแรก")** เดิมเคยเปิดเป็นข้อยกเว้นให้ขึ้นหน้าเว็บแบบพิมพ์ป้ายได้ (ผู้ใช้ส่งภาพหน้าจอ ProMaxx ยืนยันข้อความ) — เปลี่ยนเป็นการ์ดข้อมูลอย่างเดียวแล้วเมื่อ 2026-12-03 (ดูแถวบนสุด) ✅ | [#31](https://github.com/it-anin/anin_sale_support/pull/31) |
| 2026-12-02 | **Promotion — อ่านจำนวนเงิน x** จาก `PROCONDITIONVALUE.VALUEA` (คำสั่งแยก `PROMOTION_CONDITION_SQL` เฉพาะ 4 คอลัมน์ · ทนต่อ "ยังไม่มีสิทธิ์ SELECT") · `promotion-setup.sql` ล้าง `data_hash` เองเมื่อเพิ่มคอลัมน์ · บันทึกผล SSMS/`--dry-run` จริง · **บันทึกว่าเครื่อง Agent ที่ร้านใช้ `git pull` ไม่ได้** (2.4) ✅ | [#29](https://github.com/it-anin/anin_sale_support/pull/29) · ต่อมา [#30](https://github.com/it-anin/anin_sale_support/pull/30) เคยให้ 11/2/1 พิมพ์ป้ายได้ แล้วถูกแทนที่ด้วย [#32](https://github.com/it-anin/anin_sale_support/pull/32) |
| 2026-12-02 | **Promotion — บรรทัด "เงื่อนไข" บนการ์ดโปร** (`describeCondition` + `CONDITION_RULES`) · เอาโน้ต "มี N โปรโมชั่นที่ไม่แสดง" และข้อความแนะนำออกตามคำสั่งผู้ใช้ ✅ | [#28](https://github.com/it-anin/anin_sale_support/pull/28) |
| 2026-12-02 | **Promotion — หน้าแบบที่ 6 "Label Stack"** (การ์ดโปรพร้อมพัดป้าย → ไทล์ภาพป้ายให้แตะเลือก + ตะกร้าพิมพ์ข้ามโปร) · แกลเลอรี 10 แบบ `public/promotion-page-designs.html` ✅ | [#27](https://github.com/it-anin/anin_sale_support/pull/27) |
| 2026-12-02 | **Promotion — ตัดโปรที่มีของแถมทุกรูปแบบ** (`PROFREEITEM`) ไม่ทำป้าย ✅ | [#26](https://github.com/it-anin/anin_sale_support/pull/26) |
| 2026-12-02 | **Promotion — ปรับหลังเริ่มฟีเจอร์ (4 รายการ):** ป้ายใช้แบบที่ 4 "ขอบฟันปลา" · ซ่อนแถวที่ไม่มีราคาโปรตั้งต้น + ปุ่มสลับดู · เปลี่ยนข้อความเตือนในตัวอย่างป้ายเป็น "ไม่มีราคาโปรโมชั่น" · **เพิ่มป้าย `DEMO` ที่ปุ่ม Promotion** (`badge: 'DEMO'` ใน `PAGE_NAV` ของ `pageAccess.tsx` + CSS `.page-nav-badge` — เป็น commit ตรงบน `master` ไม่ผ่าน PR · **ยังอยู่ ณ 2026-12-03** ลบค่า `badge` ได้เมื่อผู้ใช้ยืนยันว่าพร้อมใช้งานจริง) ✅ | [#23](https://github.com/it-anin/anin_sale_support/pull/23) (ป้าย) · [#24](https://github.com/it-anin/anin_sale_support/pull/24) (ซ่อนแถว) · [#25](https://github.com/it-anin/anin_sale_support/pull/25) (ข้อความเตือน) · `b19e5ee` (DEMO) |
| 2026-12-01 → 02 | **Promotion — เริ่มฟีเจอร์ (ปุ่มนำทางที่ 8):** Agent (08:05 + คำขอ Admin) · `promotion-setup.sql` · หน้า/ตะกร้า/พิมพ์ผ่าน popup · จุดแดง · **ราคาโปร = ราคาระดับ 9 ของ R05.105** ✅ | [#22](https://github.com/it-anin/anin_sale_support/pull/22) |
| 2026-11-23 | **ปุ่มลิงก์ฟอร์มภายนอกบน Hero** (ขอคืนเงิน / ขออนุมัติขนส่ง · แบบ Expanding Rail · แก้ที่ `EXTERNAL_LINKS` ใน `pageAccess.tsx`) ✅ | [#21](https://github.com/it-anin/anin_sale_support/pull/21) |
| 2026-11-18 | **Price — แบนเนอร์ "ตรวจราคาล้มเหลว"** (`last_error` หรือไม่ได้ตรวจเกิน 25 ชม.) หลังสิทธิ์ `web_readonly` ถูกถอดตอนแก้ GRANT ให้โปรเจ็คอื่น → รอบ 08:00 ล้มโดยไม่มีใครรู้ · เพิ่ม `docs/mssql-readonly-grants.md` ✅ | `a978840` |
| 2026-11-10 → 11 | **Edit Price (จัดซื้อ):** เปิดตัว `4fd749f` · TXT เฉพาะหน่วยที่เลือก ([#13](https://github.com/it-anin/anin_sale_support/pull/13)) · TXT ทุกทิศทางทุน ([#14](https://github.com/it-anin/anin_sale_support/pull/14)) · Product Master ใช้ตาราง Supabase ร่วมกับ SaleSupport ([#15](https://github.com/it-anin/anin_sale_support/pull/15)) · ดีไซน์ 14 Comparison Matrix ([#16](https://github.com/it-anin/anin_sale_support/pull/16)) · คง Header เดิม ([#17](https://github.com/it-anin/anin_sale_support/pull/17)) · ตาราง 10 แถวต่อหน้า · อนุญาตคอลัมน์เพิ่มใน Product Master ([#20](https://github.com/it-anin/anin_sale_support/pull/20)) ✅ | รายละเอียด: `docs/edit-price.md` |
| 2026-11-10 | **Price Agent อ่าน MSSQL 08:00 น. + Admin ขอ** แทนไฟล์ CSV ([#10](https://github.com/it-anin/anin_sale_support/pull/10)) · **ช่องค้นหา Order/BackOrder** ([#11](https://github.com/it-anin/anin_sale_support/pull/11)) · **Stock Agent แบบ on-demand** + launcher รวม Pending/Stock (`0a4e995`) ✅ | หัวข้อ Price Agent ด้านล่าง |
| 2026-11-04 → 07 | สิทธิ์ปุ่มนำทางตามโปรไฟล์ (ปุ่มจาง) · จุดแดง Pending · พิมพ์ป้ายทั้ง batch ราคาเปลี่ยน · หน้าล็อกอิน Guided Path · Stock ขอข้อมูลสดจากหน้าเว็บ · กฎโควต้า Supabase Free ที่ผู้ใช้กำหนด 2026-11-07 | `git log` |
| ก่อนหน้านี้ | Pending Docs (2026-10-27) · ตรวจหัวคอลัมน์ Product Master (2026-10-29) · Sale Admin (2026-08-19) ฯลฯ | `CLAUDE.md`, `git log` |

**ที่ยังค้าง / ยังไม่ได้ยืนยัน (ณ 2026-12-04)** — อย่ารายงานว่าเสร็จสมบูรณ์จนกว่าผู้ใช้ยืนยัน:

- ✅ **ที่ผู้ใช้แจ้งว่าทำแล้ว (บันทึกใน `docs/promotion.md` ไม่ใช่ที่ตรวจเองรอบนี้):** รัน `promotion-setup.sql` บน Supabase จริง (2026-12-02) · `GRANT` 4 ตารางโปรแรกผ่าน · วาง Agent รุ่น "เงื่อนไข + จำนวน" ([#29](https://github.com/it-anin/anin_sale_support/pull/29)) ทับที่เครื่องร้านและ `--dry-run` กับ MSSQL จริงผ่าน (98 แถว / 3 โปร / มีราคา 50 / ข้าม 0) · ซิงค์ครั้งแรกแล้ว
- ⏳ **Customer · เครื่องร้าน & Supabase & SSMS (รุ่น 2026-12-04 — `customer-agent.mjs` + auto-refresh หน้า Customer, แยก Task อิสระ):** ต้องขอสิทธิ์ `GRANT SELECT ON dbo.PERSON TO web_readonly;` ใน SSMS (ตรวจ `can_select = 1` ครบ **20 ตาราง** ตาม `docs/mssql-readonly-grants.md`) → รัน **`customer-history-sync-setup.sql`** ใน Supabase SQL Editor → วาง **`customer-agent.mjs`**, **`run-customer-agent.bat`** (ตรวจ CRLF หากดาวน์โหลดแบบ raw; ใช้ `.env`/`mssql-readonly.mjs`/`node_modules` เดิมหรือวางแยกโฟลเดอร์พร้อม `npm ci`) → ทดสอบ `node customer-agent.mjs --dry-run` → ตั้ง Task Scheduler แยกใหม่ `ANIN Customer Agent` ชี้ที่ `run-customer-agent.bat` แล้ว Run ตรวจ `customer-agent.log` → ปิด/Disable Task อัปโหลด CSV ลูกค้าเดิม (`upload-customer-history.mjs`) → หลัง merge ขึ้น `master` ให้ Ctrl+Shift+R ที่หน้า Customer แล้วตรวจสถานะซิงค์และการอัปเดตผลค้นหาอัตโนมัติ (รายละเอียดใน `วิธีติดตั้ง-agent-ลูกค้า.md`)
- ⏳ **Promotion · เครื่องร้าน & Supabase (รุ่น 2026-12-03 — การ์ดข้อมูล + สินค้าแถม `free_items`):** รุ่นนี้ต้องรัน **`promotion-setup.sql`** ใน Supabase SQL Editor เพิ่ม (เพิ่มคอลัมน์ `free_items jsonb` + ล้าง `data_hash`) และวางไฟล์ **`promotion-agent.mjs`** ทับที่เครื่องร้าน (`mssql-readonly.mjs` และ `package*.json` ไม่เปลี่ยน → วางไฟล์เดียว ไม่ต้อง `npm ci`, ไม่ต้องขอ MSSQL `GRANT` เพิ่ม) · ขั้นตอนตามหัวข้อ 2.4: รัน `promotion-setup.sql` → End Task → วางทับ `promotion-agent.mjs` → `node promotion-agent.mjs --dry-run` → Run Task → Admin กด "อัปเดตข้อมูลโปรโมชั่น" 1 ครั้ง → Ctrl+Shift+R
- ⏳ **Promotion · สิทธิ์ `PROCONDITIONVALUE`:** ยังไม่มีบันทึกว่ารัน `GRANT SELECT ON dbo.PROCONDITIONVALUE TO web_readonly;` (GRANT 4 ตารางโปรแรกผ่านแล้ว แต่ตารางนี้เพิ่มทีหลังใน [#29](https://github.com/it-anin/anin_sale_support/pull/29)) — ถ้ายังไม่ได้ GRANT Agent ข้ามเฉพาะจำนวนเงินและไม่ล้มทั้งรอบ: การ์ดข้อมูล (`200776 MYBACIN` 11/1/1 · `BMSs 490 free S00159` 11/2/1) ยังขึ้นหน้าเว็บปกติ เพียงไม่มีบรรทัด "ลดเฉพาะ x บาทแรก" / "ซื้อครบ x บาท" · หลัง GRANT ให้รัน query ตรวจใน `docs/mssql-readonly-grants.md` (ต้อง `can_select = 1` ครบ 20 ตารางรวม `PERSON` หรือ 19 ตารางก่อนเพิ่ม Customer) แล้ว Admin กด "อัปเดตข้อมูลโปรโมชั่น" 1 ครั้ง
- ⏳ **Promotion · ข้อมูลจริง:** รอผู้ใช้เทียบ 3 ตัวอย่างราคากับหน้าจอ R05.105 (`800352` ขวด 144→110.53 · `500059` ขวด 573→550 · `500060` กระปุก 516→478.95) · ยังไม่ได้ยืนยันกลับว่าหน้าเว็บจริงแสดงถูกต้องกับข้อมูลจริง · Task Scheduler ของ `run-promotion-agent.bat` ยังไม่ยืนยัน · ปุ่ม Promotion ยังมีป้าย `DEMO` (รอผู้ใช้ยืนยันว่าพร้อมใช้งานจริง)
- ⏳ **ตารางจัดสินค้า + รอบรถกลับ · Supabase & เว็บจริง (2026-12-08):** ✅ ฟีเจอร์รอบรถกลับ merge เข้า `master` + Vercel deploy แล้ว (PR [#57](https://github.com/it-anin/anin_sale_support/pull/57)/[#58](https://github.com/it-anin/anin_sale_support/pull/58)) · ⏳ **ต้องรัน `return-round-setup.sql` ฉบับล่าสุดใน Supabase SQL Editor ซ้ำหนึ่งครั้ง** เพื่อสร้างตาราง `picking_rounds` ของรอบจัดสินค้า (ยังไม่มีบันทึกว่ารัน — ถ้ายังไม่รันปฏิทินยังใช้รอบรถกลับได้ตามปกติ แต่บันทึกรอบจัดสินค้าไม่ได้ และคลังสินค้าเห็นแถบเตือนสีอำพัน; ถ้า `return_rounds` ก็ยังไม่เคยสร้าง รันไฟล์เดียวได้ทั้งสองตาราง) · การเปลี่ยนแปลงรอบจัดสินค้ายังอยู่ใน branch `claude/focused-franklin-o8pvm1` (ยังไม่ merge) — Vercel deploy จริงเมื่อ merge เข้า `master` เท่านั้น · ไม่มีไฟล์ฝั่ง Agent เปลี่ยน (ไม่ต้องวางไฟล์ทับ/ไม่ต้อง GRANT) · ตัวเลขโควต้าของฟีเจอร์นี้ใน `docs/return-round.md` เป็นค่าประมาณ ไม่ใช่ยอดใช้จริง
- ⏳ **ทั่วไป:** ไม่มีสิทธิ์ดู Supabase Usage — ยังยืนยันยอดโควต้าจริงไม่ได้ ตัวเลขในหัวข้อโควต้าเป็นสมมติฐาน

---

## SaleSupport — อัปโหลด Product Master (2026-11-11)

- ไฟล์ `.xlsx` ต้องมีหัวมาตรฐานทั้ง 16 ช่องครบ: `SKU`, `Name`, `BASE_UNIT`, `ABC`, `XYZ`, `ABCXYZ`, `MULTIPLY`, `SUPPLIER`, `Set_Deal`, `PURCHASE_UNIT`, `ทุนซื้อ`, `Buying_deal_normal`, `Buying_deal_free`, `Group`, `Group %`, `BREAK_PACK` · สลับลำดับได้และเทียบชื่อแบบ normalize โดยไม่สนตัวพิมพ์ใหญ่/เล็ก
- เพิ่มคอลัมน์ได้โดยไม่ต้องระบุชื่อล่วงหน้า แต่ระบบไม่นำเข้าคอลัมน์เพิ่ม · หากหัวมาตรฐานหายหรือเปลี่ยนชื่อ ให้ popup ปฏิเสธไฟล์ก่อนเขียนฐานข้อมูล · จับคู่ข้อมูลเฉพาะหัวมาตรฐานเพื่อป้องกันคอลัมน์ใหม่ชื่อคล้ายกันเขียนทับค่าเดิม
- คงการนำเข้ามาตรฐาน 13 ช่องตามเดิม ส่วน `XYZ`, `ABCXYZ`, `BREAK_PACK` ต้องมีในไฟล์แต่ไม่นำเข้า · คอลัมน์มาตรฐานที่เว้นว่างยังล้างค่าเดิม และ merge ตาม SKU ไม่ลบ SKU ที่ไม่มีในไฟล์ · ดู `docs/salesupport.md` และทดสอบ `npm run test:master-columns`

## Price Agent — R05.106 (2026-11-10, Asia/Bangkok)

หน้า **Price** พิมพ์ป้ายราคาจาก R05.106 ส่วนหน้า **Edit Price** ของจัดซื้อใช้ R05.105 เพื่อเปรียบเทียบราคา เป็นคนละฟีเจอร์และคนละรายงาน รักษาสิทธิ์และ mapping ของแต่ละหน้าไว้

### เวลาและคำขอที่ทำให้อ่าน MSSQL

- `price-agent.mjs` อ่าน MSSQL **วันละครั้งเวลา 08:00 น. ตามเวลาไทย** หรือเมื่อกด **Admin → ใส่รหัส → Badge ดึงข้อมูลล่าสุด** เท่านั้น ไม่กลับไปอ่านทุก 60 วินาที; `PRICE_POLL_SECONDS` เลิกใช้แล้ว
- ปุ่ม Price การเปิดหน้า การกลับมา focus และการเริ่ม Agent นอกเวลา ไม่ทำให้ SELECT MSSQL เว้นแต่มีคำขอ Admin ค้างอยู่ รอบที่พลาดเพราะ Agent ปิดตอน 08:00 รอวันถัดไปหรือให้ผู้ใช้กด Badge
- Agent ตรวจนาฬิกาทุกวินาทีและคิว **Supabase** ทุก 10 วินาทีเพื่อเก็บตก Realtime; เว็บอ่านสถานะทุก 60 วินาทีและทุก 3 วินาทีระหว่างรอ อย่าแปลง timer เหล่านี้เป็นการถาม ProMaxx
- `createPriceJobs` ทำงานทีละรอบและยุบคำขอซ้ำ; `claim_price_scheduled_run` จองรอบรายวันใน DB ก่อน SELECT ป้องกันเปิดซ้ำ/รีสตาร์ทแล้วดึงซ้ำ รักษาการปฏิเสธเหตุการณ์เก่าและ high-water mark ของคำขอที่เสร็จแล้ว
- ผลผิดพลาดต้องบันทึก completion ด้วย อย่าวน SELECT คำขอเดิมหลังล้มเหลว `createPriceFailureReporter` ลองส่งผลผิดพลาดเข้า Supabase ใหม่ได้โดยไม่ทำ SELECT ซ้ำ

### ข้อมูลและสิทธิ์ที่ต้องรักษา

- MSSQL ของ ProMaxx ใช้ **SELECT อย่างเดียว** ไม่สร้าง/แก้ table, view, index, trigger, procedure หรือ Change Tracking ค่าเชื่อมต่อและด่าน SELECT-only อยู่ `mssql-readonly.mjs`; Pending re-export API เดิมเพื่อให้ Stock ใช้ต่อได้
- SQL อ้างอิง R05.106.REP: ราคา `ITEMBARCODE.FMLPRICE`, หน่วย/ตัวคูณจับคู่ `ITEMUNIT` ด้วย `SYSITEMID` + `SYSUNITID`, หมวด `ITEMGROUPL1.GROUPNAME`, ตัด `DEPOSIT`/`DEPOSIT-NV`, กรอง `FShowOnReport = 1` เก็บทุกหน่วยบรรจุและเลขศูนย์นำหน้าของ barcode
- Hash เหมือนเดิมส่งเฉพาะ hash/สถานะ เปลี่ยนแล้วส่ง snapshot เต็มเข้า RPC แต่ `swap_products_from_import()` แก้เฉพาะแถวที่ต่าง/เพิ่ม/หายโดยใช้ **barcode** เป็นคีย์ แถวเดิมคง ID และ `updated_at`; อย่าเปลี่ยนกลับเป็นล้างทั้งตาราง
- เรียก `log_price_changes()` ก่อนแก้สินค้าภายใน transaction เดียวกับ staging/swap/status; คง API เดิมสำหรับ `upload_products_from_web` ห้ามนำ swap SQL รุ่นเก่าจากบอท CSV มารันทับ
- ปฏิเสธผลว่าง ข้อมูลหดเกิน 20% หรือ barcode/SKU ผิด/ซ้ำขัดกัน โดยเก็บข้อมูลเดิมไว้ ไม่ข้ามด่านนี้อัตโนมัติ
- `price_sync` เป็นแถวสรุปเดียวที่ publish สำหรับข้อมูล Price ไม่ publish สินค้าหรือ log ทีละแถว `data_version` เปลี่ยนเมื่อข้อมูลสินค้าเปลี่ยนเท่านั้น คำขอ/heartbeat/completion ที่ข้อมูลเท่าเดิมไม่ทำให้เว็บโหลดสินค้าซ้ำ
- `request_price_refresh()` เปิดให้เว็บคิวงานผ่าน Admin gate เดิม: ค้างได้หนึ่งคำขอและ throttle คำขอใหม่ 10 วินาที RPC นี้ไม่เขียนสินค้า ส่วน sync/claim/completion เป็น `service_role` เท่านั้น ห้ามส่ง service key หรือรหัส MSSQL ผ่าน `VITE_*`
- `usePriceSync.ts` ต้องฟังสถานะข้ามการสลับหน้า `priceCache.ts` อัปเดตตะกร้า ประวัติสแกน และ preview โดยคงจำนวนป้าย/ชั้นวาง และไม่ลบสินค้าที่ผู้ใช้เพิ่มระหว่างรอ request
- **แบนเนอร์ "ตรวจราคาล้มเหลว" (2026-11-18, ผู้ใช้สั่ง):** แสดงในหน้า Price เมื่อ `price_sync.last_error` มีค่า หรือ `last_checked_at` เก่ากว่า **25 ชั่วโมง** (24 + เผื่อ 1 ชม. กันเตือนผิดช่วงรอบ 08:00 กำลังทำงาน) หรือไม่เคยตรวจ ข้อความบนแถบต้องคงสั้นว่า "ตรวจราคาล้มเหลว" รายละเอียดอยู่ใน `title` · ตรรกะอยู่ `priceSyncHealth.ts` (ไม่ import อะไร ทดสอบด้วย `npm run test:price-agent`) ต่อผ่าน `syncProblem` ของ `usePriceSync.ts` · **ห้ามเพิ่มคำขอ Supabase หรือ polling ใหม่เพื่อแบนเนอร์นี้** ใช้แถวสถานะเดิมและ timer ฝั่งเบราว์เซอร์ (setState เฉพาะตอนสถานะเปลี่ยน) · ห้ามย้ายแถบเข้า `.tagline-row` (สูงคงที่ + เลื่อนแนวนอนบนมือถือ คำเตือนหลุดจอ) · ปุ่มอัปโหลด CSV ใน Admin ถูกเอาออกแล้ว (2026-12-07) ดูข้อจำกัดใน [`วิธีติดตั้ง-agent-ราคา.md`](วิธีติดตั้ง-agent-ราคา.md) หัวข้อ 5
- **บัญชี SQL Server `web_readonly` ใช้ร่วม Agent Price/Stock/Pending/Promotion รวม 19 ตาราง** (เหตุการณ์ 2026-11-18: แก้ GRANT ให้โปรเจ็คอื่นแล้ว `ITEMGROUPL1`/`COMPANY`/`ITEMPRICELEVEL`/`ITEMPRICELEVELONBRANCH` หาย → รอบ 08:00 ของ Price ล้ม) แก้ SQL ของ Agent ตัวไหนต้องแก้ตารางใน [`docs/mssql-readonly-grants.md`](docs/mssql-readonly-grants.md) ด้วย · `node stock-agent.mjs --dry-run` ไม่ทดสอบอะไรถ้า Stock Agent เปิดค้างอยู่ (ขอ lock ก่อนทุกโหมด) ให้ทดสอบผ่านหน้า Stock + `stock-agent.log`

### การติดตั้งและการตรวจสอบ

- อ่าน [`วิธีติดตั้ง-agent-ราคา.md`](วิธีติดตั้ง-agent-ราคา.md) และ [`docs/database.md`](docs/database.md) ก่อนแก้ flow นี้ ติดตั้ง `price-agent-setup.sql` ใน **Supabase SQL Editor** ไม่ใช่ SSMS แล้วรีสตาร์ท Agent; SQL เป็น additive/idempotent และเก็บข้อมูลเดิม
- `node price-agent.mjs --print-sql` และ `--help` ต้องใช้ได้ก่อน `npm install` โดยไม่ต้องมี credentials และไม่ต่อ DB ส่วน `--dry-run` อ่าน MSSQL อย่างเดียว; `--once` เป็นคำสั่งซิงค์โดยผู้ดูแลนอกตารางเวลาได้
- เครื่องร้านต้องมี `price-agent.mjs` และ `mssql-readonly.mjs` ข้าง `.env`/`package.json`; wrapper `run-price-agent.bat` ต้อง checkout เป็น CRLF ตาม `.gitattributes` อย่า commit `.env`, log หรือชุด ZIP ติดตั้ง
- แยกการส่งโค้ดสามส่วนให้ชัด: merge/push เพื่อให้มีไฟล์ให้ดาวน์โหลด (**เครื่อง Agent ที่ร้านใช้ `git pull` ไม่ได้** — ผู้ใช้แจ้ง 2026-12-02: ต้องบอกชื่อไฟล์ที่ต้องวางทับ + ลิงก์ดาวน์โหลด (หลัง merge `…/raw/master/<ไฟล์>` · ก่อน merge ลิงก์ผูก commit SHA) + SHA-256 + ว่าต้อง `npm ci` หรือไม่ · ตรวจก่อนว่าไฟล์ช่วยที่ Agent `import` ไม่เปลี่ยน · รายละเอียดใน `CLAUDE.md` หัวข้อ Multi-Machine Sync), Vercel deploy เว็บสำหรับ Badge, และ SQL/Agent บนเครื่องร้าน อย่าบอกว่าพร้อมใช้จริงทั้งหมดเพียงเพราะทดสอบใน workspace หรือยังไม่ได้ push ไฟล์
- `promaxx-agents.mjs` เดิมดูแล Stock + Pending เท่านั้น Price ใช้ wrapper ของตัวเอง ห้ามเปลี่ยน schedule/launcher/สิทธิ์ของสองหน้าเดิมตามไปด้วยโดยไม่ได้อยู่ในงานที่ผู้ใช้ขอ
- แก้ Price: รัน `npm run test:price-agent` และ `npm run build`; แก้ helper ร่วมให้รัน Pending และ Stock tests เพิ่ม ตรวจ navigation ของ Edit Price หลังรวมโค้ด App; ใช้ DB/browser fixtures ในเครื่อง ไม่อัปโหลดข้อมูลจริงเพื่อทดสอบ
- ประเมินโควต้าตามกฎแผนฟรีด้านล่าง คิว Agent ทุก 10 วินาที × 30 วัน = 259,200 requests ตัวอย่าง JSON คิว 43 bytes ≈ 11.15 MB เฉพาะ response body ไม่รวม headers/Realtimes/เว็บ/Stock/Pending; status เว็บสมมติ 1 KiB ทุกนาที × 30 วัน ≈ 44.24 MB ต่อแท็บที่เปิดตลอด ตัวเลขนี้เป็น **สมมติฐาน ไม่ใช่ Usage จริง** ยังยืนยันยอดรวมปัจจุบันไม่ได้เมื่อไม่มีสิทธิ์ Dashboard/API

## SaleSupport — ช่องค้นหา Order / BackOrder (2026-11-10, Asia/Bangkok)

- อ่าน [`docs/salesupport.md`](docs/salesupport.md) ก่อนแก้ `SaleSupportPage.tsx`; ช่องค้นหาใน toolbar ของ Order และ BackOrder เปิดให้ทั้ง 6 โปรไฟล์ ใช้รูปแบบเดียวกับ Products (`ss-search-center` / `ss-search-input`)
- ค้น `sku` แบบขึ้นต้น หรือ `product_name` แบบมีคำอยู่ส่วนใดก็ได้ด้วย `ilike` หน่วง 250ms; กรองในคำสั่งอ่านตารางก่อน `limit 500` เพื่อค้นรายการเก่าได้ ไม่กรองเฉพาะแถวที่โหลดไว้ในเบราว์เซอร์
- `orderSearch` / `orderQuery` เก็บคำค้นแยก Order กับ BackOrder และไม่ปนกับ Products; ล้างคำค้นแล้วคืนรายการปกติ ค่าใน `.or()` ต้อง quote/escape เพื่อรองรับชื่อสินค้าที่มี comma วงเล็บ และเครื่องหมายคำพูด
- รักษาขอบเขตข้อมูลล่าสุด: SRC กับ Sale Admin ใช้ `visibleBranches = ['SRC', 'SALE_ADMIN']` ร่วมกัน; KKL/SSS เห็นเฉพาะสาขาตัวเอง; จัดซื้อยังกรองผู้รับ Order `PURCHASING`/`BOTH` และดู BackOrder ทุกสาขา; คลังเห็นทุกใบ คำค้นต้องใช้ร่วมกับตัวกรองเหล่านี้ ไม่แทนที่ตัวกรองสิทธิ์
- ตัวกรองสถานะ 3 ขั้นของ Order กรองต่อจากผลค้นหาได้; ตัวนับเมนูย่อยยังนับงานค้างทั้งหมดตามสิทธิ์ เปิดรายการจากประวัติแจ้งเตือนต้องล้างคำค้นของเมนูปลายทางทันที
- ตรวจด้วย `npm run build` และเบราว์เซอร์ที่จำลอง API ครบ 6 รหัส: SKU/ชื่อสินค้า ตัวพิมพ์เล็กใหญ่ อักขระพิเศษ ไม่พบผล ล้างคำค้น จำคำค้นแยกเมนู รายการเก่านอก 500 แถว และการใช้ร่วมกับตัวกรองสถานะ/ขอบเขตสาขา

## Edit Price — เพิ่มและเผยแพร่ 2026-11-10 (Asia/Bangkok)

ระบบเปรียบเทียบทุนและคำนวณราคาขายใหม่จาก Product Master กับ R05.105 (ชื่อเดิมบน Card: Promaxx) อยู่ใน `editprice/` คู่มือและรายละเอียดรูปแบบไฟล์: [`docs/edit-price.md`](docs/edit-price.md) และหัวข้อ Edit Price ใน [`CLAUDE.md`](CLAUDE.md) โค้ดฟีเจอร์เผยแพร่ครั้งแรกด้วย commit `4fd749f` บน https://anin-label.vercel.app/

### สิทธิ์และปุ่มนำทางที่ต้องรักษา

- **เฉพาะโปรไฟล์ `PURCHASING`** เห็นปุ่ม **Edit Price** แทน **Label** ในช่องที่สองของแถบนำทางทุกหน้า จำนวนปุ่มเป็น 8 ช่อง (ช่องที่ 8 คือ **Promotion** ที่ผู้ใช้สั่งเพิ่มเมื่อ 2026-12-01 เห็นทุกรหัส) รหัสอื่นคง Label และสิทธิ์เดิม รวมถึง Label แบบ disabled ของ `WAREHOUSE`
- `PAGE_NAV` เก็บเมนูปกติไว้ตามเดิม `PageNavRow` ใช้ `PurchasingNavigationContext` แทนช่อง `druglabel` ด้วย `editprice` เฉพาะเมื่อ `App.tsx` ส่ง callback ของจัดซื้อ ห้ามเปลี่ยนชื่อ Label ใน config กลางจนกระทบรหัสอื่น หรือเพิ่ม Edit Price เป็นปุ่มเพิ่มอีกปุ่ม (ปุ่มที่ 8 ปัจจุบันเป็นของ Promotion ไม่ใช่ Edit Price)
- `DEFAULT_VISIBILITY.editprice` เป็น `false`; `effectiveVisibility` เปิดให้ `PURCHASING` เท่านั้น และจุด render ตรวจรหัสซ้ำ ห้ามอาศัยการซ่อนปุ่มอย่างเดียวหรือให้ค่าจาก `app_page_settings` เปิดหน้านี้แก่รหัสอื่น เมื่อสลับบัญชีจาก Edit Price ต้องไม่ mount หน้านี้ให้บัญชีที่ไม่มีสิทธิ์
- `editprice` เป็นข้อยกเว้นของแนวทางเพิ่มหน้าทั่วไป: ไม่เพิ่ม row ใน `app_page_settings` และไม่เพิ่ม `onGoEditPrice` ให้ props ของทุกหน้า `NavHandlers` ใช้ `Exclude<PageId, 'editprice'>` เพราะ callback นี้ส่งผ่าน context

### ข้อมูลและพฤติกรรมที่ต้องรักษา

- **ดีไซน์ 14 · Comparison Matrix (2026-11-11):** หน้าเดียวรวมต้นทาง/สรุป/ส่งออก/ตาราง 12 คอลัมน์ ไม่มีแท็บ Upload/Compare/Export แผงส่งออกเหนือผลมีขอบเขต `selected`/`filtered`/`base`/`unit`: `selected` ใช้ `allRows` + `exportRowIds` เพื่อรวมการเลือกข้ามตัวกรอง ส่วนที่เหลือใช้ `rows` ตามตัวกรองและคำค้น Excel ใช้ `rows` เสมอ รักษาสูตร การนับต่อ SKU และสิทธิ์เดิม ดู `docs/edit-price.md`
- **Header เดิมต้องคงอยู่ (ผู้ใช้สั่ง 2026-11-11):** หน้า Edit Price ใช้ `hero-header`/`hero-content`/`logo-premium` + `AnimatedLogoText` และ `PageNavRow` แบบสีฟ้าลายคลื่นของหน้าอื่น เมนูยังเป็นการ์ด 8 ช่อง ห้ามนำ Header ขาวแบบต้นแบบหรือสไตล์เมนูแนวนอนย่อกลับมา ดีไซน์ 14 ใช้เฉพาะเนื้อหาด้านล่าง จำกัด typography reset ไว้ในเนื้อหา/Popup เพื่อไม่ทับ Header ร่วม บนเดสก์ท็อปคง overflow ที่แสดงเงาการ์ดได้; ใช้การเลื่อนแนวนอนเฉพาะมือถือ พร้อมพื้นที่เผื่อเงาและสถานะโฟกัส

- **Product Master ใช้ Supabase ตารางเดียวกับปุ่มอัปโหลด SaleSupport (ผู้ใช้สั่ง 2026-11-11):** `editprice/productMaster.ts` อ่าน `product_master` เฉพาะ `sku,name,base_unit,purchase_unit,cost` ครบทุกหน้า เรียง SKU ไม่กรอง ABC แล้วแปลงเป็นหัว `SKU,NAME,BASE_UNIT,PURCHASE_UNIT,ทุนซื้อ` ให้ engine เดิม ไม่เปิดให้อัปโหลด Master แยกใน Edit Price โหลดเมื่อ mount/กด **โหลดข้อมูลล่าสุด** เท่านั้น ยกเลิกคำขอเมื่อออกจากหน้า โหลดใหม่ต้องล้างผล/การเลือกเดิมและไม่ยอมใช้ชุดเก่าหรือชุดที่โหลดได้บางส่วนเมื่อเกิดข้อผิดพลาด ส่วน R05.105 ยังเลือก `.xlsx` / `.xls` / `.csv` เฉพาะชีตแรก แถวแรกเป็นหัวตาราง ตำแหน่งเดิมและระดับ 0/1/4/5 ไม่เปลี่ยน mapping หรือชื่อ state ภายใน `promaxx` `resolveMasterColumns` ยังคงตรวจหัวที่ engine รับเข้าโดยไม่ fallback ไป A/B/C/J/K
- หากแถวที่มี SKU ไม่มีหน่วยใน `PURCHASE_UNIT` (รวมช่องว่างล้วน) ให้แสดง Popup พร้อมรายการและปุ่ม **ยกเลิก / เปรียบเทียบราคา** ก่อนคำนวณ ยกเลิกต้องไม่เริ่มเปรียบเทียบ; เปรียบเทียบราคาต้องข้ามเฉพาะแถวที่ `PURCHASE_UNIT` ว่าง ไม่ข้ามแถวอื่นของ SKU เดียวกันหรือเดาหน่วยจาก `BASE_UNIT`/ไฟล์ 2 หากไม่มีแถวที่มีหน่วยเหลือให้ปิดใช้ปุ่มเปรียบเทียบและอธิบายให้แก้ Product Master ใน SaleSupport แล้วโหลดใหม่
- `compareSheets` ยังปฏิเสธ `PURCHASE_UNIT` ว่างตามค่าเริ่มต้น UI ส่ง `skipMissingUnits: true` หลังผู้ใช้ยืนยันเท่านั้น ผลลัพธ์เก็บ `skippedMissingUnits` เพื่อแสดงจำนวนและรายการที่ข้ามในผลเปรียบเทียบและแผงส่งออกบนหน้าเดียว โดยไม่นับรวมในผลหรือไฟล์ส่งออก Popup และรายการที่ข้ามแสดง 100 แถวแรกพร้อมระบุจำนวนทั้งหมดเมื่อเกิน 100
- รักษาเลขศูนย์นำหน้าของ SKU: `XLSX.read` ใช้ `raw: true` สำหรับ CSV และ `sheet_to_json` ใช้ `raw: false` เพื่อรักษารูปแบบที่แสดงใน Excel ค่าว่าง/ตัวหารศูนย์/ผลไม่จำกัดแสดง `-` แต่ราคา `0` เป็นค่าที่ใช้ได้ Product Master ที่ SKU ซ้ำต้องแจ้งข้อผิดพลาดก่อนส่งออก
- คำนวณใน `editprice/engine.ts` โดยไม่พึ่ง UI สถานะไม่ตรงคิดรวมทั้ง SKU จากราคา 0/1/5 ต่างเกิน 0.001; ราคาขายใหม่ปัดเป็นจำนวนเต็ม ส่วนระดับ 4 ใช้ทุนใหม่
- **ส่งออก TXT เฉพาะหน่วยที่เลือก (ผู้ใช้แก้ไข 2026-11-10):** ช่อง “เลือกหน่วย” ในตารางผลเปรียบเทียบ ใช้ `exportRowIds` แยกจากแถว Selected Results คีย์คือ `ComparisonRow.id = JSON.stringify([sku, unit])` เลือกและยกเลิกเฉพาะแถวนั้น ห้ามใช้ SKU เป็นคีย์หรือเลือกทุกหน่วยตามไปด้วย ไม่จำกัด 10 รายการและคงรายการระหว่างค้นหา/เปลี่ยนตัวกรอง ปุ่ม “เลือกตามตัวกรอง” เพิ่ม ID จากทุกแถวที่กรองได้ รวมแถวทุกหน้า โดยไม่เพิ่มหน่วยอื่นของ SKU เดียวกัน ปุ่ม TXT ใช้แถวทั้งหมดของผลเปรียบเทียบร่วมกับ `ExportOptions.rowIds` Set ว่างต้องได้ไฟล์ว่าง/ปุ่ม disabled ห้าม fallback ส่งออกทั้งหมด ชื่อไฟล์ขึ้นต้น `SELECTED_` ใช้ในแผงส่งออกเหนือตาราง
- ขอบเขตส่งออก `filtered`/`base`/`unit` ยังคงใช้ **ตัวกรองและคำค้น** ส่วนการคลิกดูเทียบ Selected Results ไม่จำกัดผลของปุ่มเหล่านี้ **TXT ทุกแบบส่งออกได้ทั้งทุนเพิ่ม ทุนลด และทุนเท่าเดิม (ผู้ใช้สั่ง 2026-11-11)** ห้ามใส่เงื่อนไข `newCost > oldCost` หรือบังคับมีทุนเก่ากลับมา ส่งออกเมื่อมีราคาใหม่ของระดับที่เลือกเท่านั้น (`priceAtLevel(..., 'new') !== null`) ระดับ 4 ใช้ทุนใหม่และส่งออกได้แม้ไม่มีทุนเก่า ราคา 0 ใช้ได้ แต่ค่าว่าง/คำนวณไม่ได้ไม่แทนด้วย 0; หน่วยฐานต้องตรงคอลัมน์ `BASE_UNIT`; Excel รวมทุกแถวที่กรองได้ TXT ต้องเป็น UTF-8 BOM + CRLF + Tab และราคามีคอมมาหลักพัน/ทศนิยมสองตำแหน่ง
- เก็บ Product Master ที่โหลด ไฟล์ R05.105 ผลคำนวณ และแถว SKU/หน่วยที่เลือกสำหรับ TXT เฉพาะหน่วยความจำของหน้า เปลี่ยนหน้า/รีเฟรชต้องโหลด Master และเลือก R05.105 ใหม่; ไม่เก็บไฟล์หรือราคาใน localStorage เมื่อโหลด Master ใหม่หรือเปลี่ยนไฟล์ต้องล้างผลและแถวที่เลือกเดิมเพื่อกันส่งออกจากข้อมูลเก่า
- ตารางแสดงหน้าละ 10 รายการ ไม่มีช่อง “ตรวจแล้ว” และเลือกดูเทียบได้สูงสุด 10 แถว CSS ของโมดูลต้องอยู่ใต้ `.edit-price-page` และแถบนำทางบนมือถือเลื่อนได้ ไม่แก้รูปแบบฉลากหรือปุ่มของหน้าอื่นตามไปด้วย
- อ่าน Master จากตารางเดิมเท่านั้น ไม่เพิ่มตาราง/RPC/Storage/polling/Realtime และไม่ส่งไฟล์/ผลคำนวณไป Supabase ประมาณการการอ่านและข้อจำกัดการตรวจ Usage อยู่ใน `docs/edit-price.md` การแก้ UI/สูตร/ส่งออกภายในเครื่องไม่ต้องตรวจ Usage ซ้ำ หากจะเพิ่มการอ่านเขียนฝั่งเซิร์ฟเวอร์ ให้ประเมินตามกฎแผนฟรีด้านล่างก่อน

### การตรวจสอบ

- **ฐานเวอร์ชันล่าสุด (2026-11-11):** Master ร่วม SaleSupport รวมแล้วใน [PR #15](https://github.com/it-anin/anin_sale_support/pull/15) (`0432a4f`), ดีไซน์ 14 ใน [PR #16](https://github.com/it-anin/anin_sale_support/pull/16) (`a715f09`), Header เดิมใน [PR #17](https://github.com/it-anin/anin_sale_support/pull/17) (`126a38c`) ทั้งหมดอยู่บน `master` ซึ่งเป็น branch หลัก และเผยแพร่แล้ว
- ผลตรวจล่าสุด: ชุดทดสอบ 33 รายการและ production build ผ่าน; ดีไซน์ 14 ตรวจเบราว์เซอร์ 9 กลุ่ม และ Header ตรวจเพิ่ม 4 กลุ่ม เทียบสี/ลายคลื่น/ชื่อหน้า/การ์ด 72×66px กับ Stock รวมจอ 320/390/768px และครบ 6 รหัส เว็บจริงตอบ HTTP 200 และโหลด Master 4,194 รายการได้ ณ วันตรวจ จำนวนนี้ไม่ใช่ค่าคงที่ในโค้ด
- หลัง merge เข้า `master` ตรวจ Vercel ของ merge commit และเว็บจริงก่อนรายงานว่าเผยแพร่แล้ว งานเอกสารอย่างเดียวตรวจเนื้อหา ลิงก์ และ `git diff --check` โดยไม่ต้องรันชุดทดสอบแอปซ้ำ
- แก้สูตร การอ่านไฟล์ การกรอง หรือส่งออก: รัน `npm run test:edit-price` และ `npm run build`
- แก้ TXT เฉพาะหน่วย: ตรวจเลือกหน่วยเดียวไม่ติ๊กหน่วยอื่นของ SKU เดียวกัน เลือกสองหน่วยแล้วเอาหนึ่งหน่วยออกต้องเหลืออีกหน่วยไว้ เลือกสะสมข้ามคำค้น/ตัวกรองและสลับขอบเขตส่งออก เลือกเกิน 10 รายการและเลือกทั้งหมดจากผลกรองที่มากกว่าจำนวนแถวใน viewport ค้นชื่อหน่วยแล้วกดเลือกตามตัวกรองต้องไม่เพิ่มหน่วยอื่น ตรวจ Set ว่างและระดับราคาที่ไม่มีแถวเข้าเงื่อนไขว่าไม่ส่งออกทั้งหมด ล้างการเลือกเมื่อเปลี่ยนไฟล์หรือเปรียบเทียบใหม่ และคงปุ่มส่งออกปกติให้ใช้ตัวกรองเดิม
- Selected Results ยังดูเทียบได้สูงสุด 10 แถวผ่านการคลิกแถวหรือกด Enter/Space บนแถวที่มีโฟกัส การติ๊กเลือกหน่วยต้องไม่เปลี่ยนการเลือกดูเทียบ ตรวจไฟล์ TXT ที่ดาวน์โหลดจริงทั้งระดับ 0/1/4/5 พร้อม BOM/Tab/CRLF/เลขศูนย์นำหน้าและจำนวนแถวบนปุ่ม
- ตรวจทุนเพิ่ม/ลด/เท่าเดิมทั้ง TXT เฉพาะแถวที่เลือกและ TXT ปกติ/ตามหน่วย/BASE_UNIT กรณีเลือก 100008 กล่อง + 100016 แผง + 100016 10แผง ต้องส่งออก 3 แถวสำหรับระดับที่มีราคาครบ แม้สองหน่วยของ 100016 มีทุนลดลง ตรวจระดับ 4 ที่ไม่มีทุนเก่าหรือทุนใหม่เป็น 0 และคงการปิดปุ่มเมื่อไม่มีราคาใหม่ของระดับนั้น
- แก้สิทธิ์หรือ navigation: ตรวจทั้ง 6 รหัสและกรณี logout/login ขณะอยู่หน้า Edit Price; รหัสอื่นต้องไม่เห็นหรือ mount หน้านี้ และต้องยังเห็น Label ตามเดิม
- ทดสอบไฟล์ส่งออกและ UI ด้วยข้อมูลจำลองในเครื่อง ไม่ใช้การอัปโหลดข้อมูลราคาจริงเข้า Supabase เพื่อทดสอบโมดูลนี้
- แก้เฉพาะเอกสาร: ตรวจเนื้อหา ลิงก์ภายใน และ `git diff --check` ไม่จำเป็นต้องรันชุดทดสอบแอปใหม่

ผลตรวจการส่งออก TXT วันที่ 2026-11-11: `npm run test:edit-price` ผ่าน 27 รายการ, production build ผ่าน และ Playwright ผ่าน 10 กลุ่ม รวมกรณีในภาพที่เลือก 100008 กล่อง + 100016 แผง + 100016 10แผง แล้วดาวน์โหลดครบ 3 แถวสำหรับระดับ 0/1/4, ทุนเพิ่ม/ลด/เท่าเดิมใน TXT เฉพาะที่เลือก/ปกติ/BASE_UNIT/ตามหน่วย, ระดับ 4 เมื่อไม่มีทุนเก่า, ราคา 0, การเลือกทีละหน่วยข้ามคำค้น/ตัวกรอง/แท็บ, 43 แถวเกิน viewport, ล้างการเลือกเมื่อเปลี่ยนไฟล์หรือเปรียบเทียบใหม่ และมือถือ 390px คงการข้ามเฉพาะระดับที่ไม่มีราคาใหม่ ทุก API ภายนอกจำลองและไม่มีคำสั่งเขียนฐานข้อมูล รายละเอียดการใช้งานอยู่ใน [`docs/edit-price.md`](docs/edit-price.md)

## Promotion — ป้ายราคาโปรโมชั่น (2026-12-01, Asia/Bangkok)

ปุ่มนำทางที่ 8 สำหรับพิมพ์ป้ายราคาโปรโมชั่น (ผู้ใช้สั่งเพิ่มเอง) รายละเอียดเต็ม สถานะ และข้อห้าม: [`docs/promotion.md`](docs/promotion.md) · คู่มือติดตั้ง: [`วิธีติดตั้ง-agent-โปรโมชั่น.md`](วิธีติดตั้ง-agent-โปรโมชั่น.md)

- **ราคาโปร = ระดับราคา 9 ของ R05.105** (ผู้ใช้ยืนยัน 2026-12-01): Agent อ่าน `ITEMPRICELEVEL` `LEVELNO = 9` ค่าอยู่ที่ `FMLPRICE` ซึ่งเป็น**สูตรราคา** (ตัวเลข / `+N` / `-N` / `±N%` จากราคาระดับ 0 — `computeLevelPrice` คำนวณเหมือนช่อง "ราคาขาย" ของรายงาน) **อ่านเฉพาะระดับ 9 และ 0 เท่านั้น — ระดับ 4 = ราคาทุน ห้ามอ่าน/ห้ามส่งขึ้น Supabase** (เทสตรวจเลข `LEVELNO` ใน SQL และรัน SQL จริงบน SQLite) · ไม่มีราคาระดับ 9 หรือสูตรใช้ไม่ได้ = `promo_price` NULL แถวต้องพิมพ์ไม่ได้ ห้ามปล่อยป้ายว่าง ห้ามเอาราคาปกติ/ราคาทุนมาแทน · **เว็บซ่อนแถวแบบนี้ตั้งต้น + ปุ่มสลับดู** (ผู้ใช้เลือก 2026-12-02: โปรแบบ "ซื้อครบ…" ลิสต์สินค้านับตามเงื่อนไขทั้งชุดแต่ลดจริงแค่บางตัว — ห้ามเปลี่ยนค่าเริ่มต้นเป็นแสดง) · **โปรแถม = โปรที่มีของแถม (แถวใน `PROFREEITEM`) ไม่ว่ารูปแบบใด ไม่ทำป้าย (ผู้ใช้สั่ง 2026-12-02: "ซื้อครบมูลค่า แถมสินค้า" และ "ซื้อ 1 แถม 1"): Agent ตัดทั้งโปรและนับรวมใน `skipped_promotions` (`GIFT_PROMOTION_PREDICATE` ที่เดียว ไม่ผูกเลขรูปแบบโปร) — `PRORESULTTYPE`/`COUNTINGQUANTITY` เท่ากันทุกโปร ห้ามใช้แยก · **ข้อยกเว้นให้พิมพ์ป้าย (`SHOWN_GIFT_COMBOS`): ปัจจุบันว่าง** (เดิมเคยมี 11/2/1 และ 11/1/1 — ผู้ใช้สั่งย้ายเป็นการ์ดข้อมูลอย่างเดียวทั้งคู่ 2026-12-03 · โปรแถมชุดอื่นยังตัด) · ℹ️ **โปรชุด 11/1/1 "ลดเฉพาะ x บาทแรก" (`200776 MYBACIN`) และชุด 11/2/1 "ทุกๆ x บาท" (`BMSs 490 free S00159`) = การ์ดข้อมูลอย่างเดียว กดเข้าไปพิมพ์ป้ายไม่ได้ ไม่ว่ามีของแถมหรือไม่ (ผู้ใช้สั่ง 2026-12-03 ทั้งสองชุด)** — Agent ยังส่งแถวขึ้น Supabase แต่ `promo_price`/`promo_text` เป็น NULL (จุดแดง/ป้าย NEW นับจากแถวใน Supabase จึงไม่นับ) ตัดสินใน JS `isInfoOnlyPromotion`/`INFO_ONLY_PROMOTION_COMBOS` (เว็บ: `isInfoOnly`/`INFO_ONLY_COMBOS` — 2 ที่ต้องตรงกัน · ต้องไม่ซ้ำกับ `SHOWN_GIFT_COMBOS`) · เปลี่ยนขอบเขตเพิ่มต้องถามผู้ใช้ก่อน (ดู `docs/promotion.md` หัวข้อ "โปรแถม")** และจุดแดง/"(N ใหม่)"/ป้าย NEW นับเฉพาะแถวที่ปริ้นได้ (`promotion_unread_count` ใน SQL ต้องตรงกับ `canPrint()`) · `promo_text` ยังไม่มีที่มา (NULL) · `node promotion-agent.mjs --dry-run`/`--once` กับ MSSQL จริงสำเร็จแล้ว (2026-12-02 รุ่นก่อนการ์ดข้อมูล: 98 แถว / 3 โปร / มีราคา 50 / ข้าม 0 — รุ่น 2026-12-03 ล่าสุดคาดว่ายังเป็น 98 แถว / 3 โปร / ข้าม 0 + การ์ดข้อมูล 2 โปร 60 แถว (305 MYBACIN 9 · 306 BMSs 51 ไม่มีราคา) และราคาคำนวณได้ N/38 ⏳ ยังไม่ได้ `--dry-run`) แต่ ⏳ ยังรอผู้ใช้เทียบ 3 ตัวอย่างกับหน้าจอ R05.105
- **ดีไซน์ป้าย = แบบที่ 4 "ขอบฟันปลา"** (ผู้ใช้เลือก 2026-12-02) จาก `public/promotion-label-designs.html` (ทุกแบบมีคำว่า NEW) ใช้หมึกมาก ควรพิมพ์ทดลองก่อนใช้จริง วิธีเปลี่ยนแบบดู `docs/promotion.md`
- `promotion-agent.mjs` ถาม MSSQL เฉพาะ **08:05 น. ไทย** (เหลื่อมจาก Price 08:00) หรือคำขอ Admin ห้ามเพิ่มรอบ SELECT ตามเวลา · SQL ต้องผ่าน `assertReadOnlySql` (ห้าม `;`, CTE, คำเขียนแม้ในสตริง) · `@today` ส่งเป็น `VarChar(10)` ไม่ส่ง JS Date · ราคาปกติ/บาร์โค้ดมาจาก `products` ผ่าน view ไม่ดึงจาก MSSQL
- ตารางเฉพาะของโปร **5 ตาราง** (`PROMOTION`, `PROSELECTITEM`, `PROSELECTITEMLIST`, `PROFREEITEM` + `PROCONDITIONVALUE` ที่เพิ่มทีหลังเมื่อ 2026-12-02) ต้อง `GRANT SELECT` ให้ `web_readonly` — Agent Promotion อ่านรวม **9 ตาราง** (5 ตารางนี้ + `ITEMS`, `ITEMUNIT`, `UNITNAME` + `ITEMPRICELEVEL` ที่ใช้ร่วมกับ Stock อยู่แล้ว) แก้ SQL ของ Agent แล้วต้องแก้ `docs/mssql-readonly-grants.md` (มีเทสเทียบ)
- ปุ่ม Promotion: `DEFAULT_VISIBILITY.promotion = true` ทุกรหัส **ไม่มีแถวใน `app_page_settings`** · **ป้าย `DEMO` มุมบนซ้ายของปุ่ม** (`badge: 'DEMO'` ใน `PAGE_NAV` ของ `pageAccess.tsx` → `<span className="page-nav-badge">` + CSS `.page-nav-badge` ใน `App.css` · เพิ่ม 2026-12-02 ตอนทดลองใช้ · **ยังอยู่ ณ 2026-12-03**) — ผู้ใช้ยังไม่ได้บอกให้เอาออก อย่าลบเอง ลบเมื่อผู้ใช้ยืนยันว่าพร้อมใช้จริงด้วยการลบค่า `badge` บรรทัดเดียว (ไม่มีเทสผูกกับป้ายนี้; `docs/promotion.md` บันทึกไว้แล้ว) · `usePromotionSync` mount ที่ App เหนือด่านล็อกอิน · จุดแดงดับด้วย "✓ รับทราบ" เท่านั้น เปิดดูเฉย ๆ ไม่ดับ · เว็บกรองช่วงวันด้วยวันที่เวลาไทยและไม่ดึงข้อมูลใหม่เมื่อข้ามเที่ยงคืน
- **บรรทัดเงื่อนไขบนการ์ดโปร (2026-12-02):** Agent อ่าน `PROMOTION.OPTCONDITIONVALUE`/`OPTPRODISCITEM` เป็น "ข้อมูลแสดงผล" (🚫 ห้ามใช้ตัดสินว่าโปรไหนเข้า/ออกใน SQL — เทส `NEVER_A_FILTER` กัน · ข้อยกเว้นที่ผู้ใช้สั่ง ทำใน JS ไม่ใช่ SQL: ชุด 11/1/1 และ 11/2/1 ใช้ตัดสินว่า "เป็นการ์ดข้อมูล พิมพ์ป้ายไม่ได้" (2026-12-03)) → `promotion_items.opt_condition_value`/`opt_discount_item` → เว็บแปลงเป็นข้อความด้วย `describeCondition` (`promotionRows.ts` ตาราง `CONDITION_RULES`) **เฉพาะชุดค่าที่ผู้ใช้ยืนยันและขึ้นเว็บ (ตอนนี้ 21/3/4 = "ได้ส่วนลดทุกชิ้น" · 11/1/1 และ 11/2/1)** ชุดอื่น/ข้อมูลไม่ครบ = ไม่แสดง ห้ามเดา ห้ามแสดงเลขดิบ · ℹ️ **ชุด 11/1/1 = "ลดเฉพาะ x บาทแรก" (`200776 MYBACIN` — ผู้ใช้ส่งภาพ ProMaxx ยืนยัน 2026-12-02 · สั่งไม่ต้องพิมพ์ป้าย 2026-12-03) และชุด 11/2/1 = "ซื้อครบ x บาท" (`BMSs 490 free S00159` — ผู้ใช้สั่ง 2026-12-03) เป็นการ์ดข้อมูลอย่างเดียว กดเข้าไปพิมพ์ป้ายไม่ได้ — แต่กดการ์ดเพื่อเล่นอนิเมชั่นฉีกคูปองแบบที่ 32 แล้วเปิด `PromotionInfoPopup` ดูรายการสินค้าที่ร่วมรายการได้ (ผู้ใช้เลือก 2026-12-03: มีบรรทัดใหม่ "สินค้าที่ร่วมรายการ" ต่อจากชื่อโปร · ไม่มี Badge `+ FREE` · ไม่แสดงราคาสินค้าทั้งตัวเลขและข้อความ · ห้ามมี `onOpen`/ปุ่มพิมพ์ — เทสสัญญาไฟล์กัน)** · x = `PROCONDITIONVALUE.VALUEA` — Agent อ่านด้วยคำสั่งแยก `PROMOTION_CONDITION_SQL` (เฉพาะ `SYSPROMOTIONID`/`SYSCONDITIONNO`/`VALUEA`/`OPERATOR` ห้าม `SELECT *`) และ **ทนต่อ "ยังไม่มีสิทธิ์ SELECT"** (ข้ามเฉพาะจำนวน ไม่ล้มทั้งรอบ) · **ต้อง `GRANT SELECT ON dbo.PROCONDITIONVALUE TO web_readonly;`** (ผู้ใช้รัน · ตารางที่ Agent อ่านเป็น 19 · `docs/mssql-readonly-grants.md`) · ใช้จำนวนเฉพาะโปรที่มีแถวเงื่อนไขเดียว + `>=` + ค่า > 0 · `loadPromotionItems` ถอยกลับทีละชั้นเมื่อ view ยังไม่มี `opt_*`/`condition_amount` (เว็บ deploy ก่อน SQL เสมอ) · ต้องรัน `promotion-setup.sql` ซ้ำ (เพิ่มคอลัมน์ + `drop`/สร้าง `promotion_parse_rows` ใหม่) แล้วอัปเดต Agent
- **ข้อความที่เอาออกตามคำสั่งผู้ใช้ 2026-12-02:** โน้ต "มี N โปรโมชั่นที่ไม่แสดงในหน้านี้" และ "👆 แตะที่ภาพป้ายเพื่อเลือก · ตัวเลขใต้ป้าย = จำนวนที่จะพิมพ์" — อย่าใส่กลับโดยไม่ถาม (`skipped_promotions` ยังนับแต่ไม่แสดง)
- ห้ามแก้โค้ด FROZEN ของป้ายราคา (`.lbl-*`, `.label-print`, `.print-only`, `generateBarcode`) ป้ายโปรโมชั่นใช้ `.pl*` ใน `promotionLabel.ts` และ **ห้ามมี `@page` ใน `PROMOTION_LABEL_CSS`** (พิมพ์ผ่าน popup ที่มี `@page` ของตัวเอง ต้องมี `html,body{margin:0}` และ `print-color-adjust: exact`)
- เทสในรีโปใช้ PGlite, fixture (SQLite) และ Supabase จำลองเท่านั้น ไม่ต่อระบบจริง — ผลบนระบบจริงที่ผู้ใช้แจ้งแล้ว (รัน SQL บน Supabase จริง · `--dry-run`/`--once` กับ MSSQL จริงของรุ่นก่อนการ์ดข้อมูล · เทียบจำนวนแถวกับ SSMS/R17.103) กับสิ่งที่ยังค้าง (รุ่น 2026-12-03 บนเครื่องร้าน · GRANT `PROCONDITIONVALUE` · เทียบราคา 3 ตัวอย่างกับ R05.105) อยู่ท้ายหัวข้อ 3 และใน `docs/promotion.md`
- เทส: `npm run test:promotion` **137 ข้อ ณ 2026-12-03** (SQL บน PGlite, Agent, ฟังก์ชันบริสุทธิ์, โหลดรายการ, ป้าย, สัญญาไฟล์หน้า/อนิเมชั่น/Popup) + `npm run test:hero-links` (ปุ่ม 8 ช่อง) · รันแล้วจำนวนต่ำกว่า 137 = มีเทสหาย ต้องหาสาเหตุก่อนสรุปว่าผ่าน

## Supabase Free Plan — โควต้าและการแจ้งเตือน

**ความต้องการผู้ใช้: ใช้แผนฟรีเป็นค่าเริ่มต้น และแจ้งเตือนเมื่อการใช้งานหรือการเปลี่ยนแปลงที่กำลังทำคาดว่าจะเกินโควต้าฟรี** บันทึกวันที่ **2026-11-07 (Asia/Bangkok)**

กฎนี้ให้ผู้ช่วยแจ้งเตือนระหว่างวางแผน/พัฒนา/ตรวจการใช้งาน ไม่ได้หมายความว่ามีระบบตรวจ Usage และส่งแจ้งเตือนอัตโนมัติในเว็บหรือ Windows Agent แล้ว

### โควต้าที่ใช้อ้างอิง

| ทรัพยากร | โควต้าฟรี ณ วันที่บันทึก |
| --- | --- |
| ขนาดฐานข้อมูล | 500 MB ต่อโครงการ รวมพื้นที่ตารางและ index; เป็นพื้นที่ที่ใช้อยู่ ไม่ใช่โควต้าเขียนต่อเดือน |
| Uncached Egress | 5 GB ต่อรอบบิล ใช้ร่วมกันใน organization รวม Database, Auth, Storage, Realtime และบริการอื่น |
| Cached Egress | 5 GB ต่อรอบบิล แยกจาก Uncached Egress; อย่านำมารวมเป็น 10 GB สำหรับ Database API |
| Realtime Messages | 2,000,000 ข้อความต่อรอบบิล |
| Realtime Peak Connections | 200 การเชื่อมต่อพร้อมกัน; เป็น WebSocket connections ไม่ใช่จำนวน channels |
| Database API requests | ไม่จำกัดจำนวนครั้ง แต่ยังมีข้อจำกัดด้านทรัพยากร อัตราการใช้งาน และ timeout |
| File Storage | 1 GB; แยกจากพื้นที่ฐานข้อมูล |
| Edge Function Invocations | 500,000 ครั้งต่อรอบบิล; Stock ใช้ Database RPC จึงไม่ใช้โควต้าส่วนนี้ |

ก่อนนำตัวเลขไปตัดสินใจในงานครั้งถัดไป ตรวจราคา/เอกสารล่าสุดและแผนจริงของ organization อีกครั้ง รอบบิลต้องอิง Dashboard ไม่สมมติว่าเริ่มวันที่ 1 ของเดือน

### เมื่อใดต้องประเมินและแจ้งเตือน

- ประเมินก่อนเพิ่มความถี่ polling, refresh อัตโนมัติ, query ที่คืนข้อมูลมาก, Realtime subscriptions/publications, ประวัติ snapshot, imports/exports, backups หรือการทดสอบโหลดที่กระทบ Supabase จริง
- รวม usage เดิมของ Stock, Pending และหน้า/บอทอื่น รวมโครงการอื่นใน organization ตามขอบเขตโควต้าของแต่ละทรัพยากร อย่าคำนวณเฉพาะฟีเจอร์ใหม่แล้วสรุปว่ายังเหลือโควต้า
- ใช้ยอดจริงจาก [Supabase Usage](https://supabase.com/dashboard/org/_/usage) เมื่อเข้าถึงได้ พร้อมระบุช่วงเวลาและ scope หากเข้าไม่ได้ให้บอกว่า **ยังยืนยันยอดรวมปัจจุบันไม่ได้** และแยกสมมติฐาน/ค่าประมาณออกจากยอดจริง ห้ามใช้ JSON payload แทนขนาดฐานข้อมูลจริงหรือยอดเรียกเก็บ
- **เกณฑ์ภายในโปรเจกต์ ไม่ใช่เกณฑ์แจ้งเตือนอย่างเป็นทางการของ Supabase:** เตือนล่วงหน้าเมื่อยอดจริงหรือยอดที่คาดว่าจะใช้แตะ **80%** ของโควต้า; หากคาดว่าจะถึงหรือเกิน **100%** ให้แจ้งความเสี่ยงชัดเจนก่อนขั้นตอนที่เพิ่มการใช้งานนั้น
- คาดการณ์ทราฟฟิกสิ้นรอบจาก `ยอดใช้แล้ว + (การใช้งานต่อวันหลังเปลี่ยน × วันที่เหลือในรอบบิล)` ส่วนพื้นที่ฐานข้อมูลให้ประเมินพื้นที่ปัจจุบันบวกข้อมูล/index/ประวัติที่จะเพิ่ม และ connections ให้ประเมิน peak พร้อมกัน
- คำเตือนต้องบอกทรัพยากร, ใช้แล้ว/โควต้า, ส่วนที่จะเพิ่ม, ยอดและเปอร์เซ็นต์ที่คาดการณ์, ช่วงเวลา, สมมติฐาน และทางลดการใช้ เช่น limit/select เฉพาะฟิลด์, debounce, ลด polling, ส่ง Realtime เฉพาะแถวสรุป หรือเขียนเฉพาะ delta
- การเตือนที่ 80% เป็นการให้ข้อมูล ไม่ใช่การบังคับขออนุมัติทุกงาน ดำเนินงานที่ได้รับอนุญาตและวิธีที่อยู่ในโควต้าต่อได้ เลือกแนวทางประหยัดที่ยังให้ผลถูกต้อง ไม่ตัดสินค้า/ประวัติ ProMaxx จนยอดผิดเพื่อให้ผ่านโควต้า
- อย่าเปลี่ยนเป็นแผนเสียเงิน ซื้อ add-on หรือปรับการตั้งค่าให้มีค่าใช้จ่ายอัตโนมัติ ผู้ใช้ต้องเป็นผู้สั่งเรื่องค่าใช้จ่าย
- งาน UI/CSS ที่ไม่เปลี่ยนการอ่าน/เขียน/การเชื่อมต่อ ไม่ต้องตรวจ Usage หรือแจ้งเตือนเรื่องโควต้าซ้ำโดยไม่มีเหตุใหม่

ตัวอย่างรูปแบบคำเตือน: `⚠️ Supabase Free: [ทรัพยากร] ใช้แล้ว […] / โควต้า […] งานนี้เพิ่มประมาณ […] คาดรวม […] ([…]%) ภายใน […] สมมติฐาน […] แนะนำ […]`

### Stock Agent: พฤติกรรมที่ต้องรักษาและตัวอย่างประมาณการ

- ดู `stock-agent.mjs`, `stock-sync-setup.sql`, `useStockSync.ts` และ `StockCheckPage.tsx`: อ่าน ProMaxx เฉพาะมีคำขอ; Agent เช็กคำขอใน Supabase ทุก 30 วินาที เว็บอ่านสถานะทุก 1 นาที และทุก 3 วินาทีระหว่างรอคำตอบของตัวเอง
- Hash เหมือนเดิมส่งเพียง hash/สถานะ; ถ้าข้อมูลเปลี่ยน Agent ส่ง snapshot ครบเข้า RPC แต่ฐานข้อมูลเขียนเฉพาะแถวที่เปลี่ยน/เพิ่ม/หายไปใน transaction เดียว เก็บชุดปัจจุบัน ไม่สะสมเต็มชุดทุกครั้ง
- ข้อมูลอัปโหลดเข้าไม่ตัด Egress ตามขนาด upload; response และข้อมูลที่ Supabase ส่งออกไปยัง Agent/เว็บ/Realtime ยังนับ Egress การอัปโหลดยังใช้ทรัพยากรฐานข้อมูลตามปกติ
- Realtime ส่งเฉพาะ `stock_sync` หนึ่งแถว ไม่ publish สินค้าหลายหมื่นแถว ปกติหนึ่งรอบมีสองเหตุการณ์ (คำขอ + ผลลัพธ์) คูณจำนวนผู้รับ รวม Agent ที่ subscribe ด้วย
- วัดวันที่ 2026-11-07: snapshot มี **19,541 รายการ**; ตัวอย่าง 300 รายการจากคลังสินค้า คืน JSON **44,898 bytes ≈ 44.9 KB**; status ทั้งแถว **327 bytes**; poll เฉพาะ `refresh_requested_at` **61 bytes** ตัวเลขนี้เป็นขนาด JSON ไม่บีบอัด ไม่รวม overhead/ทราฟฟิกทั้งหมด และเปลี่ยนตามข้อมูลได้
- สมมติเปิด Agent 24 ชั่วโมง × 30 วัน: `2 × 60 × 24 × 30 = 86,400` poll requests; response body รวม `61 × 86,400 = 5,270,400 bytes ≈ 5.3 MB` ไม่มีคำขอใหม่ก็ไม่ถาม MSSQL
- โหลดผลค้นหาขนาดตัวอย่างรวมทุกเครื่อง 100 ครั้ง/วัน × 30 วัน: `44,898 × 100 × 30 = 134,694,000 bytes ≈ 134.7 MB` หรือประมาณ **2.7% ของ 5 GB** ต้องรวมการโหลดผลค้นหาซ้ำอัตโนมัติเมื่อข้อมูลเปลี่ยนด้วย
- รีเฟรช 100 รอบ/วัน × 30 วัน โดยมีผู้รับหน้า Stock 10 แท็บและ Stock Agent 1 ตัวตลอดทุกเหตุการณ์: `2 × (10 + 1) × 100 × 30 = 66,000` ข้อความ หรือ **3.3% ของ 2 ล้าน** ไม่รวม Realtime ของฟีเจอร์อื่น/เหตุการณ์เพิ่มเติม
- ตัวอย่างทั้งหมดไม่ใช่ยอด Usage จริงของเดือน และยังใช้ยืนยันพื้นที่ฐานข้อมูลที่เหลือไม่ได้ ดูรายละเอียดประกอบในหัวข้อเดียวกันของ `CLAUDE.md`

### แหล่งอ้างอิง

- [Supabase Pricing](https://supabase.com/pricing)
- [Manage Egress usage](https://supabase.com/docs/guides/platform/manage-your-usage/egress)
- [Manage Realtime Messages usage](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages)
- [Manage Realtime Peak Connections usage](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-peak-connections)
