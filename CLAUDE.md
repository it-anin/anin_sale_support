# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> 📌 **เอกสารนี้ถูกย่อ (2569-08-18)** — รายละเอียด deep-dive ของบางฟีเจอร์ถูกย้ายออกไปเป็นไฟล์แยก อ่านเมื่อจำเป็นแทนที่จะโหลดทุกเซสชัน: [`docs/database.md`](docs/database.md) (ตาราง/CSV-XLSX format), [`docs/salesupport.md`](docs/salesupport.md) (หน้า Sale Support), [`docs/promotion.md`](docs/promotion.md) (หน้า Promotion — ป้ายราคาโปรโมชั่น), [`docs/return-round.md`](docs/return-round.md) (ตารางจัดสินค้า + รอบรถกลับ — ปฏิทินรอบจัดสินค้า/รอบรถกลับ + ป๊อปอัปแจ้งเตือน), [`druglabel/CLAUDE.md`](druglabel/CLAUDE.md) (หน้าฉลากยา — โหลดอัตโนมัติเมื่อทำงานในโฟลเดอร์นั้น) ไม่มีเนื้อหาใดถูกลบ แค่ย้ายที่เก็บ

## Supabase Free Plan — โควต้าและการแจ้งเตือน

**ผู้ใช้กำหนดวันที่ 2026-11-07 (Asia/Bangkok): ใช้แผนฟรีเป็นค่าเริ่มต้น และแจ้งเตือนเมื่อคาดว่าการใช้งาน/การเปลี่ยนแปลงจะเกินโควต้าฟรี** ให้ใช้กฎฉบับเต็มใน [AGENTS.md](AGENTS.md) ร่วมกับหัวข้อนี้ กฎนี้เป็นแนวทางแจ้งเตือนของผู้ช่วยระหว่างทำงาน ไม่ได้ติดตั้งระบบตรวจ Usage/ส่งแจ้งเตือนอัตโนมัติในเว็บหรือ Agent

| ทรัพยากร | โควต้าฟรี ณ วันที่บันทึก |
| --- | --- |
| พื้นที่ฐานข้อมูล | 500 MB ต่อโครงการ รวมตาราง/index เป็นพื้นที่ที่ใช้อยู่ ไม่ใช่โควต้าเขียนรายเดือน |
| Uncached Egress | 5 GB ต่อรอบบิล ใช้ร่วมกันใน organization รวมทุกบริการ |
| Cached Egress | 5 GB แยกต่อรอบบิล; ห้ามรวมเป็น 10 GB สำหรับ Database API |
| Realtime Messages | 2,000,000 ข้อความต่อรอบบิล |
| Realtime Peak Connections | 200 การเชื่อมต่อพร้อมกัน ไม่ใช่จำนวน channels |
| Database API requests | ไม่จำกัดจำนวนครั้ง แต่ยังมีข้อจำกัดทรัพยากร/อัตราการใช้งาน/timeout |
| File Storage | 1 GB แยกจากฐานข้อมูล |
| Edge Function Invocations | 500,000 ครั้งต่อรอบบิล; Stock ใช้ Database RPC ไม่ใช้ส่วนนี้ |

**หลักประเมิน:** ตรวจราคา/แผนจริงล่าสุดและรอบบิลจาก Dashboard ก่อนตัดสินใจ รวม Stock + Pending + หน้า/บอทอื่นและโครงการอื่นตามขอบเขตโควต้า เมื่อเข้าถึง [Usage](https://supabase.com/dashboard/org/_/usage) ไม่ได้ให้ระบุว่ายังยืนยันยอดรวมปัจจุบันไม่ได้ ห้ามนำค่าประมาณมาอ้างเป็นยอดใช้จริง คาดการณ์สิ้นรอบจาก `ยอดใช้แล้ว + (usage ต่อวันหลังเปลี่ยน × วันที่เหลือ)` ส่วน database ประเมินพื้นที่รวมข้อมูล/index/ประวัติ และ connections ประเมิน peak พร้อมกัน

**เกณฑ์แจ้งเตือนภายในโปรเจกต์:**

- ยอดจริงหรือยอดคาดการณ์ **≥80%**: เตือนล่วงหน้าพร้อมตัวเลขและสมมติฐาน
- ยอดคาดการณ์ **≥100%**: แจ้งชัดเจนก่อนขั้นตอนที่เพิ่มการใช้งาน บอกทรัพยากร โควต้า ยอดใช้แล้ว ส่วนเพิ่ม ยอดรวม/เปอร์เซ็นต์ ช่วงเวลา และแนวทางลด เช่น limit/debounce, ลด polling, แถวสรุป Realtime, delta writes
- เกณฑ์นี้ตั้งในโปรเจกต์ ไม่ใช่เกณฑ์แจ้งเตือนของ Supabase การเตือน 80% ไม่ได้บังคับขออนุมัติทุกงาน ดำเนินงานที่ได้รับอนุญาตและวิธีที่อยู่ในโควต้าต่อได้ อย่าอัปเกรดแผน/ซื้อ add-on/ตั้งค่าให้มีค่าใช้จ่ายเอง
- ประเมินเมื่อเพิ่ม polling/refresh, query ก้อนใหญ่, subscriptions/publications, ประวัติ snapshot, import/export, backup หรือโหลดทดสอบจริง งาน UI/CSS ที่ไม่เพิ่มการรับส่ง/การเชื่อมต่อไม่ต้องเตือนซ้ำโดยไม่มีเหตุใหม่
- คงความถูกต้องของข้อมูล: ห้ามตัดสินค้า/จำกัดประวัติ ProMaxx จนยอดคงเหลือผิดเพื่อประหยัดโควต้า

**Stock Agent — ข้อมูลวัดและสมมติฐานวันที่ 2026-11-07:**

- Stock มี **19,541 รายการ**; ตัวอย่างผลค้นหา 300 รายการจากคลังสินค้า = JSON **44,898 bytes (~44.9 KB)**; status ทั้งแถว **327 bytes**; poll เฉพาะ `refresh_requested_at` **61 bytes** เป็นขนาด JSON ไม่บีบอัด ไม่รวม overhead/ทราฟฟิกทั้งหมด ไม่ใช่ขนาดฐานข้อมูลหรือยอด Usage จริง
- Agent เปิด 24 ชั่วโมง × 30 วัน เช็กคำขอทุก 30 วินาที = **86,400 requests** และ response body รวม **~5.3 MB**; ไม่มีคำขอใหม่ก็ไม่ถาม MSSQL
- โหลดผลค้นหาขนาดตัวอย่างรวมทุกเครื่อง 100 ครั้ง/วัน × 30 วัน = **134.7 MB (~2.7% ของ 5 GB)** ต้องรวมการโหลดผลค้นหาซ้ำเมื่อข้อมูลเปลี่ยนด้วย
- รีเฟรช 100 รอบ/วัน × 30 วัน มีผู้รับหน้า Stock 10 แท็บ + Stock Agent 1 ตัวในทุกเหตุการณ์: `2 × (10 + 1) × 100 × 30` = **66,000 messages (~3.3% ของ 2 ล้าน)** ไม่รวมฟีเจอร์อื่น/เหตุการณ์เพิ่มเติม
- Hash เหมือนเดิมส่งเพียง hash/สถานะ; เปลี่ยนแล้วส่ง snapshot เต็มเข้า RPC แต่ SQL เขียนเฉพาะ delta ใน transaction เดียว เก็บชุดปัจจุบัน ไม่เพิ่มเต็มชุดทุกครั้ง
- Upload เข้าไม่ตัด Egress ตามขนาด upload แต่ response/ผลค้นหา/Realtime ที่ส่งออกยังนับ และการเขียนยังใช้ทรัพยากรฐานข้อมูล; Realtime publish เฉพาะ `stock_sync` ไม่ใช่สินค้าหลายหมื่นแถว ปกติสองเหตุการณ์ต่อรอบ (คำขอ + ผลลัพธ์) คูณจำนวนผู้รับรวม Agent

อ้างอิง: [Pricing](https://supabase.com/pricing), [Egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress), [Realtime Messages](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages), [Realtime Peak Connections](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-peak-connections)

## Commands

```bash
npm run dev       # Start dev server (http://localhost:5200, LAN: http://192.168.x.x:5200)
npm run build     # TypeScript compile + Vite build
npm run preview   # Preview production build
npm run test:edit-price # สูตรเปรียบเทียบ/ส่งออกและปุ่มนำทาง Edit Price
npm run test:price-agent # Price Agent, cache และ SQL/RLS/คิวงานใน PostgreSQL จำลอง
npm run test:promotion # Promotion: SQL/RLS บน PGlite, Agent, ตรรกะหน้า/โหลดรายการ/ป้าย (ไม่เชื่อม MSSQL/Supabase จริง)
npm run test:return-round # ตารางจัดสินค้า + รอบรถกลับ: SQL/RLS ของ return_rounds + picking_rounds บน PGlite, ตรรกะวันที่/ปฏิทิน, ชั้นข้อมูล (รวมโหลดรอบวันนี้ทุกชนิดแบบล้มแยกรายชนิด), ป๊อปอัปแจ้งตามชนิดรอบ (render จริง), สัญญาไฟล์หน้า + ปุ่มที่ 3 บน Hero (ไม่เชื่อม Supabase จริง)
npm run test:customer-agent # Customer History Agent, SQLite R06.158 และ SQL/RLS บน PGlite
npx vercel --prod # Deploy to Vercel (ปกติไม่ต้องรัน — ดูด้านล่าง)
```

**Deploy: Vercel ต่อกับ GitHub ไว้แล้ว auto-deploy ทุกครั้งที่ push ขึ้น `master`** (ยืนยัน 2569-08-18: build เสร็จ ~90 วินาทีหลัง push) เว็บจริงคือ https://anin-label.vercel.app/ — ไม่ต้องรัน `npx vercel --prod` เอง (และเครื่อง BigYa-spare รันไม่ได้อยู่แล้วเพราะไม่มีโฟลเดอร์ `.vercel` CLI จะเด้งถาม login แบบโต้ตอบ)

> ⚠️ **ผู้ใช้ทดสอบงานจากเว็บจริง ไม่ใช่ localhost** — ถ้าผู้ใช้บอกว่า "แก้แล้วยังไม่เห็น" **อย่าเพิ่งไล่แก้โค้ดซ้ำ** ให้เช็คตามลำดับนี้ก่อน:
> 1. `curl -s https://anin-label.vercel.app/ | grep -o 'assets/index-[A-Za-z0-9_-]*\.\(js\|css\)'` → เทียบ hash กับ `dist/assets/` ที่เพิ่ง build
> 2. CSS hash ตรง = deploy แล้ว · **JS hash ไม่ตรงไม่ได้แปลว่ายังไม่ deploy** — JS มีค่าจาก `.env` ฝังอยู่ Vercel ใช้ค่าของตัวเอง hash เลยต่างเสมอ → ให้ `curl` ไฟล์ JS มา grep หาข้อความใหม่ที่เพิ่งเขียนแทน
> 3. ยืนยันแล้วว่า deploy จริง → บอกผู้ใช้กด **Ctrl+Shift+R** (F5 เฉยๆ ได้ไฟล์เก่าจาก cache)

## Architecture

**Price Agent update (2026-11-10):** `price-agent.mjs` reads MSSQL R05.106 **only at 08:00 Asia/Bangkok once daily, or on an explicit Admin badge request** (`request_price_refresh`). `PRICE_POLL_SECONDS` is retired. Startup/navigation/focus/idle status polling never query MSSQL. Daily claims and manual completions persist in `price_sync`; failed attempts do not repeatedly SELECT. `usePriceSync.ts` observes status and provides the Admin badge action; `priceCache.ts` refreshes saved products without losing quantities/locations. Install/re-run `price-agent-setup.sql`, restart the Agent, and follow `วิธีติดตั้ง-agent-ราคา.md`. The shared `swap_products_from_import()` performs an atomic barcode diff and preserves `log_price_changes()`. Stop the legacy R05.106 writer and never re-run its old swap SQL over this version. Historical full-table swap descriptions below are superseded. Stock/Pending keep their existing behavior. Tests: `npm run test:price-agent`.

**แบนเนอร์ "ตรวจราคาล้มเหลว" (2026-11-18):** หน้า Price แสดงแถบแดงใต้ hero เมื่อ `price_sync.last_error` มีค่า (รอบล่าสุดล้ม) หรือ `last_checked_at` เก่ากว่า **25 ชั่วโมง**/ไม่เคยตรวจ — ตรรกะอยู่ `priceSyncHealth.ts` (เทส `npm run test:price-agent`), ต่อที่ `usePriceSync.ts` (`syncProblem`), JSX/CSS `.price-sync-alert` — **ไม่เพิ่มคำขอ Supabase** (ใช้แถวสถานะที่เว็บอ่านอยู่แล้ว + timer ฝั่งเบราว์เซอร์ทุก 60 วินาทีที่ setState เฉพาะตอนสถานะเปลี่ยน) ข้อความบนแถบคงสั้นตามที่ผู้ใช้กำหนด รายละเอียดอยู่ใน `title` ห้ามเอาไปใส่ใน `.tagline-row` (สูงคงที่ + เลื่อนแนวนอนบนมือถือ คำเตือนหลุดจอได้) · CSV ผ่าน Admin ที่สำเร็จล้าง `last_error` และขยับ `last_checked_at` ด้วย แถบจึงหายแม้ Agent ยังพัง (ตั้งใจ — ข้อมูลสดแล้ว) · **เหตุที่ทำ:** 2026-11-18 สิทธิ์ SQL Server ของ `web_readonly` ถูกถอนเมื่อแก้ GRANT ให้โปรเจ็คอื่น → รอบ 08:00 ของ Price ล้ม (`SELECT permission was denied on 'ITEMGROUPL1'`) แล้วไม่มีใครรู้ · **บัญชี `web_readonly` ใช้ร่วม Agent 4 ตัว (Price/Stock/Pending/Promotion) รวม 19 ตาราง — แก้สิทธิ์แล้วต้องรัน query ตรวจ** ดู [`docs/mssql-readonly-grants.md`](docs/mssql-readonly-grants.md)

React app with nine page IDs and eight navigation buttons per profile (the eighth, **Promotion**, was added 2026-12-01 at the user's direct request and is visible to every profile). The purchasing-only `editprice` page replaces the `druglabel` navigation slot. Existing pages share `App.css` and Supabase; Edit Price adds scoped CSS and processes files locally.

`currentPage` state in `App.tsx`: `'pricetag' | 'druglabel' | 'editprice' | 'stockcheck' | 'customerhistory' | 'outbound' | 'salesupport' | 'pendingdocs' | 'promotion'`

**Key files — ป้ายราคา (Price Tag):**
- `App.tsx` — entire price-tag app: types, state, Supabase fetch, search, QR generation, print logic, JSX + page switcher
- `App.css` — all styles for all pages including `@media print` rules
- `price-agent.mjs` — MSSQL R05.106 เวลา 08:00 Asia/Bangkok หรือคำขอจาก Badge Admin; คำสั่ง `--print-sql` / `--help` ใช้ได้ก่อนติดตั้ง dependencies
- `mssql-readonly.mjs` — ค่าเชื่อมต่อ, อ่าน `.env`, และ SELECT-only guard ร่วม; Pending re-export helper เดิมให้ Stock ใช้ต่อ
- `price-agent-setup.sql` — `price_sync`, คิว Admin/claim รายวัน และ incremental `swap_products_from_import()`; รันใน Supabase แล้วรีสตาร์ท Agent
- `usePriceSync.ts` / `priceCache.ts` — รับสถานะข้ามหน้า รีเฟรชเฉพาะเมื่อ version เปลี่ยน และคงจำนวนป้าย/ชั้นวางของสินค้าที่เลือก
- `priceSyncHealth.ts` / `priceSyncHealth.test.mjs` — ตัดสินแบนเนอร์ "ตรวจราคาล้มเหลว" (รอบล่าสุดล้ม หรือไม่ได้ตรวจเกิน 25 ชม.) เป็นฟังก์ชันบริสุทธิ์ ไม่ import อะไร (เทสโหลดผ่าน esbuild → data: URL)
- [`docs/mssql-readonly-grants.md`](docs/mssql-readonly-grants.md) — 19 ตารางที่ Agent Price/Stock/Pending/Promotion ต้องอ่าน + query ตรวจ + สคริปต์ GRANT + บันทึกเหตุการณ์ 2026-11-18
- `run-price-agent.bat` / `วิธีติดตั้ง-agent-ราคา.md` — เปิด Price Agent แยกจาก launcher Stock/Pending; BAT ต้องเป็น CRLF
- `AnimatedLogo.tsx` — `AnimatedLogoText` component: letter-by-letter blur-in logo animation (ใช้ในทุกหน้า)
- `supabase.ts` — shared Supabase client (root dir, not src/)
- `pageAccess.tsx` — `PageId`/`PAGE_NAV` config + `PageVisibilityContext` + `usePageVisibility` + `<PageNavRow>` (ปุ่มนำทางกลาง ใช้ทุกหน้า, รู้สถานะเปิด/ปิดหน้า)
- `page-settings-setup.sql` — SQL สร้างตาราง `app_page_settings` (เปิด/ปิดปุ่มแต่ละหน้า)
- `product-category-setup.sql` — SQL สร้างตาราง `product_category` + view `v_products_by_category` / `v_product_category_counts` (ปุ่ม "เลือกตามหมวด")
- `price-change-setup.sql` — SQL สร้างตาราง `price_change_log` + `price_change_seen` + function `log_price_changes()` (แจ้งเตือนราคาเปลี่ยน — ⚠️ ต้องเพิ่ม `perform public.log_price_changes();` ใน `swap_products_from_import()` ด้วยมือ ดูท้ายไฟล์)
- `vite.config.ts` — Vite config with `host: '0.0.0.0'` + `port: 5200` for LAN access
- `main.tsx` — React entry point
- `index.html` — HTML shell
- `.env` — VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_ADMIN_PASSWORD
> **ทางหลักตั้งแต่ 2026-11-10:** Price Agent อ่าน MSSQL โดยตรงเวลา 08:00 น. หรือ Admin กด **ดึงข้อมูลล่าสุด**; หยุด Task R05.106 ของบอท CSV เดิมเมื่อเปิดใช้ ไม่กระทบ Stock/Pending · ก่อนหน้านี้ย้าย uploader CSV ไป [it-anin/botr05106](https://github.com/it-anin/botr05106) เมื่อ 2026-09-06 ซึ่งเป็นประวัติระบบ ไม่ใช่ตัวเขียนประจำหลังเปิด Agent ใหม่
> ⛔ **เอาอัปโหลด R05.106 CSV ด้วยมือออกแล้ว (2026-12-07)** — เดิมใน modal `⚙️ Admin` มี `📤 Upload R05.106` + `r05106.ts` (เพิ่มเมื่อ 2569-09-25) ถูกเอาออกแล้วเพื่อกัน Human Error (ลืม/อัปผิดไฟล์) · คงข้อห้ามเดิมของ modal `⚙️ Admin`: ปิดได้ทาง ✕ เท่านั้น **ห้ามใส่ onClick ปิดที่ overlay กลับมา** กันลากเมาส์ออกนอกกล่องแล้ว modal หาย · ปุ่มปลดล็อกหน้าใส่รหัสดีไซน์ **3D Tile** แบบที่ 9 จาก `public/r05106-upload-btn-designs.html` + ปุ่มปิด ✕ ทั้ง 2 หน้าดีไซน์ **Mini 3D Tile** แบบที่ 7 จาก `public/admin-close-btn-designs.html` — class `.page-settings-close` ไม่ใช่ `.modal-close` ตัวกลาง · ประวัติ RPC `upload_products_from_web` ดู [`docs/database.md`](docs/database.md) หัวข้อ "อัปโหลดด่วนจากหน้าเว็บ"
> **Admin ปัจจุบัน:** ใส่รหัสเดิมแล้วกดปุ่ม **ดึงข้อมูลล่าสุด** (Price Agent) หรือ **อัปเดตข้อมูลโปรโมชั่น** (Promotion Agent) เพื่อคิว MSSQL ทันที มีสถานะรอ/สำเร็จ/ผิดพลาดและกันกดซ้ำ (ไม่มีปุ่มอัปโหลด CSV แล้ว) · Admin ใช้ client-side gate เดิม ไม่ใช่ Supabase Auth · badge **Last Updated** ใช้ `price_sync.last_success_at` พร้อม fallback `max(products.updated_at)` แสดงเวลาไทย; heartbeat ที่ข้อมูลเท่าเดิมไม่ขยับเวลาข้อมูล

> **การส่งขึ้นระบบ:** branch หลักจริงชื่อ `master` และ Vercel deploy หลัง push/merge การแก้ไฟล์ใน workspace หรือส่ง ZIP ไปเครื่องร้านอย่างเดียวยังไม่ deploy Badge บนเว็บ; SQL ต้องติดตั้งและ Agent ต้องเปิดบนเครื่องร้านด้วย `--print-sql` ที่ผ่านยืนยันเพียงว่าไฟล์/SELECT พร้อม ยังไม่ได้ยืนยันการเชื่อมต่อ MSSQL หรือการซิงค์จริง ดู `AGENTS.md` สำหรับข้อกำหนดและค่าประมาณโควต้า

**Key files — ฉลากยา (Drug Label):**
- `druglabel/DrugLabelPage.tsx` — main page: search, preview, add/edit/delete modals, print, admin unlock
- `druglabel/Label.tsx` — label render component (95×65 mm), supports 6 languages
- `druglabel/ResultList.tsx` — search result list
- `druglabel/SearchBar.tsx` — search bar component
- `druglabel/supabase.ts` — read client (public views) + write client (schema: `label`)
- `druglabel/types.ts` — `Lang`, `LANGS`, `Medicine`, `ShopSettings`, `LabelShopInfo` (= `ShopSettings` + เภสัชกรประจำสาขา) types
- `druglabel/translate.ts` — calls Edge Function `translate-medicine` via Groq API
- `druglabel/format.ts` — `formatBeDate()` Thai Buddhist Era date formatter · ⚠️ **ไม่มีใครเรียกใช้แล้ว** (ตัดวันที่ออกจากฉลาก 2569-10-13 — เก็บไว้เผื่อนำกลับมา)
- `druglabel/fit.ts` — `fitLabelBodySize()` ลดขนาดเนื้อหาฉลาก (เริ่ม 9.5pt ตัวหนา) ให้พอดี 65 มม. — วัดบน Preview แล้วส่งค่าให้ตัวพิมพ์ ดูรายละเอียดใน `druglabel/CLAUDE.md`

> รายละเอียด schema/languages/branches/print/delete/auto-translate/rate-limit เต็มอยู่ใน [`druglabel/CLAUDE.md`](druglabel/CLAUDE.md) (โหลดอัตโนมัติเมื่อทำงานในโฟลเดอร์นี้)

**Key files — เปรียบเทียบและปรับราคา (Edit Price):**
- `editprice/EditPricePage.tsx` — Data Upload / Compare & Analyze / Export, Card ไฟล์ 2 ชื่อ R05.105, Popup ยืนยันข้ามแถวที่ J ว่าง, อ่านชีตแรก, ตารางแสดงหน้าละ 10 รายการ, เลือกเทียบสูงสุด 10 แถว และดาวน์โหลด
- `editprice/EditPricePage.css` — CSS ใต้ `.edit-price-page` รวม layout มือถือและแถบนำทางที่เลื่อนได้
- `editprice/engine.ts` — `PM`/`PR` mapping, `findMissingMasterUnits`, `compareSheets`, `filterRows`, `posExportRows`, `buildPosText`, `reportRows` เป็น logic ที่ไม่ผูกกับ React
- `editprice/engine.test.mjs` / `editprice/navigation.test.mjs` — สูตร/หน่วย/ค่าว่าง/ส่งออกและการแทนช่อง Label เฉพาะจัดซื้อ (`npm run test:edit-price`)
- [`docs/edit-price.md`](docs/edit-price.md) — วิธีใช้ รูปแบบคอลัมน์ สูตร และเงื่อนไขส่งออก รายละเอียดข้อควรระวังดูหัวข้อ Edit Price ด้านล่าง

**Key files — เช็คสต๊อค (Stock Check):**
- `StockCheckPage.tsx` — stock check page: search-first query, branch tabs, table display
- `useStockSync.ts` — ขอ Stock สดเมื่อเปิดหน้า/รีเฟรช/กลับมาแท็บ; ฟัง `stock_sync` แล้วโหลดผลค้นหาใหม่เฉพาะ `last_success_at` เปลี่ยน
- `stock-agent.mjs` — on-demand SELECT ProMaxx ตามสูตร R01.102; ใช้ config/read-only guard/warehouse map จาก Pending; ไม่ถาม MSSQL ตามรอบ
- `stock-sync-setup.sql` — `stock_sync` (`sync_version=2`) + RPC ขอข้อมูล (10 วิ / auto 2 นาที) + atomic delta (service_role เท่านั้น) + unique `(branch,sku)` + realtime เฉพาะ status; `stock-sync-setup.test.mjs` ทดสอบ PostgreSQL จำลองด้วย PGlite (`npm run test:stock-sync`)
- `stock-agent.test.mjs` — mapping/decimal/hash/RPC และ query จริงบน fixture (`npm run test:stock-agent`)
- `run-pending-docs-agent.bat` → `promaxx-agents.mjs` — ใช้ Task Pending เดิมเปิด Pending+Stock และรีสตาร์ทแยกกัน ใช้ `.env` เดียว; `วิธีติดตั้ง-agent-สต๊อค.md` อธิบายการอัปเดต; ต้องหยุด Task Stock CSV เดิมก่อนเริ่ม Agent และไม่รัน Task `run-stock-agent.bat` ซ้ำ
- `upload-stock.mjs` — CSV รุ่นเดิม; ปฏิเสธเขียนเมื่อพบ `stock_sync` เพื่อไม่ทับ snapshot ของ Agent
- `run-upload-stock.bat` — batch wrapper สำหรับ Task Scheduler: แสดง progress บนหน้าจอ ปิดอัตโนมัติเมื่อเสร็จ
- `stock-setup.sql` — SQL สำหรับสร้างตาราง `stock` ใน Supabase
- `วิธีติดตั้ง-task-scheduler.md` — คู่มือตั้งค่า Task Scheduler แบบ step-by-step

**Key files — ประวัติลูกค้า (Customer History):**
- `CustomerHistoryPage.tsx` — customer history page: search by name/phone/product, table display, auto-refresh active search when `dataVersion` advances
- `useCustomerSync.ts` — ขอซิงค์แบบ on-demand ตอนเปิดหน้า/รีเฟรช/กลับมาแท็บ (> 2 นาที); ฟัง Realtime `customer_history_sync` แล้วเพิ่ม `dataVersion` เมื่อ `last_success_at` เปลี่ยน
- `customer-agent.mjs` + `run-customer-agent.bat` (CRLF, แยก Task อิสระจาก Promotion) + `วิธีติดตั้ง-agent-ลูกค้า.md` — SELECT-only ProMaxx (R06.158) แบบ incremental on-demand; `--dry-run` / `--once` / `--print-sql` / `--help`
- `customer-history-sync-setup.sql` — ตารางสถานะแถวเดียว `customer_history_sync` + RPC ขอ/อัปเดตแบบ incremental + realtime เฉพาะ `customer_history_sync`
- `customer-agent.test.mjs` / `customer-sync-setup.test.mjs` — SQLite R06.158, incremental parity, CRLF wrapper และ PostgreSQL จำลองบน PGlite (`npm run test:customer-agent`)
- `upload-customer-history.mjs` — CSV uploader รุ่นเดิม (ทางสำรอง/manual): reads CSV → uploads to Supabase `customer_history` table (ให้หยุด Task เดิมเมื่อเปลี่ยนมาใช้ Agent)
- `run-upload-customer-history.bat` — batch wrapper สำหรับ Task Scheduler รุ่น CSV เดิม
- `customer-history-setup.sql` — SQL สำหรับสร้างตาราง `customer_history` ใน Supabase
- `customer-history-incremental-migration.sql` — migration ตารางเดิม: เพิ่ม/backfill `dedupe_key`, ยุบแถวซ้ำ และสร้าง unique index โดยไม่ drop table
- `customer-history-sync-status.sql` — สร้างตารางเก็บสถิติการรัน uploader CSV รุ่นเดิม
- `upload-customer-history.test.mjs` — unit tests สำหรับ parse วันที่, normalize, dedupe, incremental classification และ sync payload
- `deduplicate-customer.mjs` — script กรองแถวซ้ำระหว่าง 2 ไฟล์ CSV
- `วิธีใช้-deduplicate-customer.md` — คู่มือ deduplicate + delete/truncate + อัพเดทลูกค้าใหม่

**Key files — เบิกด่วน (Quick Outbound):**
- `OutboundPage.tsx` — ตารางแถวเบิกสินค้า: lookup SKU/Barcode จากตาราง `products`, อนุมัติด้วยรหัส admin, persist ลง localStorage

**Key files — ซัพพอร์ต (Sale Support):**
- `SaleSupportPage.tsx` — ศูนย์รวมงานซัพพอร์ตการขาย: sidebar 5 เมนู (Order / Request Item / New Product / Ticket / Products), ฟอร์มเพิ่มข้อมูล, popup รายละเอียด, อัปโหลด Excel (Supplier + Product Master), อัปโหลดรูปเข้า Storage
- `MasterUploadNotice.tsx` — popup "ใช้ไฟล์นามสกุล .xlsx" ที่ขึ้นก่อนเปิดหน้าต่างเลือกไฟล์ Product Master (ไอคอนไฟล์บินจากปุ่มลงกล่อง · 2569-10-29) + ปุ่มกระเบื้องนูน `.ss-tile-btn` ใน `App.css`
- `MasterRejectNotice.tsx` — popup "ไฟล์ถูกดีดกลับ" (ดีไซน์แบบที่ 6 "File Reject" · ไฟล์ Product Master ที่หัวมาตรฐานเปลี่ยน/หาย → อัปโหลดไม่ได้ พร้อมตำแหน่งเซลล์ เช่น J1; คอลัมน์เพิ่มอัปโหลดได้แต่ไม่นำเข้า (2569-11-11)) · `masterColumns.ts` — ตัวเทียบหัวคอลัมน์ของไฟล์กับมาตรฐาน (`MASTER_STANDARD_HEADERS` = หัวจริง 16 คอลัมน์ของ Product_Master_1.xlsx ยืนยันกับไฟล์จริง 2569-10-29 · ห้ามเดาลิสต์จากชื่อช่องในตาราง) + `MASTER_HEADER_MAP` ที่ย้ายมา · เทส `npm run test:master-columns`
  - **มาตรฐาน 16 หัวที่ต้องมีครบ:** `SKU`, `Name`, `BASE_UNIT`, `ABC`, `XYZ`, `ABCXYZ`, `MULTIPLY`, `SUPPLIER`, `Set_Deal`, `PURCHASE_UNIT`, `ทุนซื้อ`, `Buying_deal_normal`, `Buying_deal_free`, `Group`, `Group %`, `BREAK_PACK` · สลับลำดับได้ ไม่สนตัวพิมพ์ใหญ่/เล็ก · `XYZ`, `ABCXYZ`, `BREAK_PACK` ต้องอยู่ในไฟล์แต่ไม่นำเข้า
  - คอลัมน์เพิ่มเติมไม่ต้องจำชื่อและไม่นำเข้า แม้ชื่อคล้ายหัวมาตรฐาน; จับคู่เฉพาะหัวมาตรฐานเพื่อไม่ให้เขียนทับ · หัวมาตรฐานหาย/เปลี่ยนชื่อให้ปฏิเสธก่อนเขียน DB · ค่าในช่องมาตรฐานที่ว่างยังล้างค่าเดิม และ merge ตาม SKU ไม่ลบ SKU ที่ไม่มีในไฟล์
- `MasterUploadProgress.tsx` — การ์ดอัปโหลด Product Master แบบเช็กลิสต์ 3 ขั้น (อ่านไฟล์ → เทียบกับข้อมูลเดิม → บันทึกลงระบบ → "อัปโหลดเสร็จสิ้น" ✓ เขียว · พัง = ✕ ที่ขั้นนั้น + [ลองอีกครั้ง]) ดีไซน์แบบที่ 8 จาก `public/master-upload-done-designs.html` · **แทนหน้าต่าง "📤 สรุปการเปลี่ยนแปลง Product Master" เดิม (เลิกแล้ว 2569-10-29: ไม่มีขั้นยืนยัน/ปุ่มดาวน์โหลด Excel)** · ตัวขับคือ `runMasterUpload` ใน `SaleSupportPage.tsx` · CSS `.ss-mup-*` ใน `App.css`
- `salesupport-setup.sql` — SQL สร้างตาราง `ss_*`, `product_master` + storage bucket `salesupport`

> **อ่าน [`docs/salesupport.md`](docs/salesupport.md) ก่อนแก้ `SaleSupportPage.tsx` เสมอ** — รายละเอียด schema/notification system/hazard ทั้งหมดอยู่ที่นั่น

**Key files — ตรวจสอบเอกสารค้าง (Pending Docs, เพิ่ม 2569-10-27):**
- `PendingDocsPage.tsx` — ใบโอนสินค้าออกที่สาขายังไม่กด "ส่ง" ใน ProMaxx: ตาราง + popup รายการสินค้า, ป้ายสถานะการซิงค์, ปุ่ม 🔄
- `pending-docs-agent.mjs` — **Agent รันค้างในเครื่องที่ร้าน** อ่าน MSSQL ของ ProMaxx (SELECT อย่างเดียว) → Supabase · `--dry-run` / `--once` / `--print-sql`
- `pending-docs-agent.test.mjs` — unit tests (`npm run test:pending-docs`) · `run-pending-docs-agent.bat` — wrapper ของ Task เดิม เรียก `promaxx-agents.mjs` เปิด Pending+Stock (ต้องเป็น CRLF); ทดสอบการเปิด/รีสตาร์ท/ปิด subprocess ด้วย `npm run test:promaxx-agents`
- `pending-docs-setup.sql` — ตาราง `pending_transfers` + `pending_docs_sync` + RPC 3 ตัว + realtime + แถว `app_page_settings` แบบซ่อน
- `วิธีติดตั้ง-agent-เอกสารค้าง.md` — คู่มือติดตั้งทีละขั้น (SSMS → Supabase → `.env` → login อ่านอย่างเดียว → Task Scheduler)

> รายละเอียด/hazard ดูหัวข้อ "Pending Docs — ตรวจสอบเอกสารค้าง" ด้านล่าง

**Key files — โปรโมชั่น (Promotion, เพิ่ม 2026-12-01):** รายละเอียด/สถานะ/ข้อห้ามเต็มที่ [`docs/promotion.md`](docs/promotion.md)
- `PromotionPage.tsx` / `PromotionCards.tsx` / `PromotionPage.css` (scope `.promo-page`) — **แบบที่ 6 "Label Stack" (ผู้ใช้เลือก 2026-12-02)**: ชั้น 1 = การ์ดโปรพร้อมพัดป้ายจริง 3 ใบ → กดเข้าไปชั้น 2 = ไทล์ภาพป้ายให้แตะเลือก + จำนวนป้าย + 🔍/🖨️ · แถบพิมพ์ติดล่าง (ตะกร้าจำข้ามโปร — "พิมพ์ที่เลือก" = ทั้งตะกร้า) · เฉพาะโปรที่อยู่ในช่วงวันนี้ (เวลาไทย) · `PromotionCards.tsx` เป็นส่วนแสดงผลล้วน · เทสสัญญาไฟล์ `promotionPage.test.mjs` · **การ์ดชั้น 1 มีบรรทัด "เงื่อนไข" ใต้ชนิดโปร (2026-12-02)** — `describeCondition()` ใน `promotionRows.ts` แปลงเลขตัวเลือก `PROMOTION.OPTCONDITIONVALUE`/`OPTPRODISCITEM` (Agent อ่านเป็นข้อมูลแสดงผล ห้ามใช้ตัดสินโปรไหนเข้า/ออกใน SQL — ข้อยกเว้นที่ผู้ใช้สั่ง ทำใน JS ไม่ใช่ SQL: ชุด 11/1/1 และ 11/2/1 ใช้ตัดสินว่า "เป็นการ์ดข้อมูล พิมพ์ป้ายไม่ได้" ดูด้านล่าง) เป็นข้อความ **เฉพาะชุดค่าที่ผู้ใช้ยืนยันและขึ้นเว็บ (ตอนนี้ 3 ชุด: 21/3/4 = "ได้ส่วนลดทุกชิ้น" · 11/1/1 และ 11/2/1 ดูต่อไป)** ชุดอื่นไม่แสดง ห้ามเดา/ห้ามแสดงเลขดิบ · ℹ️ **ชุด 11/1/1 "ลดเฉพาะ x บาทแรก" (`200776 MYBACIN` — ยืนยันข้อความจากภาพ ProMaxx 2026-12-02 · สั่งไม่ต้องพิมพ์ป้าย 2026-12-03) และชุด 11/2/1 "ทุกๆ x บาท" → "ซื้อครบ x บาท" (`BMSs 490 free S00159` — สั่ง 2026-12-03) = การ์ดข้อมูลอย่างเดียว กดเข้าไปพิมพ์ป้ายไม่ได้ (`PromotionInfoCard` ห้ามมี onClick/role/tabIndex/ปุ่ม — เทสสัญญาไฟล์กัน · ตัดสินที่ `isInfoOnly` ใน `promotionRows.ts`)** · x = `PROCONDITIONVALUE.VALUEA` (= ช่อง "มูลค่า" ใน ProMaxx) (Agent อ่านด้วยคำสั่งแยก `PROMOTION_CONDITION_SQL` — เฉพาะ 4 คอลัมน์ ห้าม `SELECT *` · **ต้อง `GRANT SELECT ON dbo.PROCONDITIONVALUE TO web_readonly;`** (ผู้ใช้รัน — ยังไม่ได้ GRANT = ข้ามเฉพาะจำนวน ไม่ล้มทั้งรอบ) · ไม่มีจำนวน = ไม่แสดงบรรทัด) · ต้องรัน `promotion-setup.sql` ซ้ำ + อัปเดต Agent (เว็บถอยกลับทีละชั้นเองถ้า view ยังไม่มีคอลัมน์) · **เอาออกตามคำสั่งผู้ใช้ 2026-12-02:** โน้ต "มี N โปรโมชั่นที่ไม่แสดงในหน้านี้" และข้อความ "👆 แตะที่ภาพป้ายเพื่อเลือก · ตัวเลขใต้ป้าย…" (อย่าใส่กลับโดยไม่ถาม) · รายละเอียด: `docs/promotion.md` หัวข้อ "เงื่อนไขของโปร"
- `usePromotionSync.ts` — mount ที่ `App.tsx` **เหนือด่านล็อกอิน**: สถานะซิงค์ + จุดแดงที่ปุ่ม + `today` เวลาไทย + `acknowledge` + `requestRefresh` (Admin)
- `promotionRows.ts` / `promotionData.ts` / `promotionLabel.ts` / `promotionPrint.ts` — ตรรกะบริสุทธิ์ (รวม `free_items` · `formatFreeItemQty` · `matchesFreeItems` · สรุปตะกร้าข้ามโปร/จำนวนแผ่น A4/พัดป้าย) / โหลดรายการ `.range()` (มี fallback ถึงคอลัมน์เก่า `free_items` → `condition_amount` → `opt_*`) / markup+CSS ป้าย 4.5×4 ซม. / พิมพ์ผ่าน popup (เทส `npm run test:promotion`) · การ์ดข้อมูล (`PromotionInfoCard`) และ Popup (`PromotionInfoPopup`) แสดง **สินค้าแถมแบบที่ 5 Pill Chips + Copy SKU** (อ่านจาก `PROFREEITEM` ด้วย `PROMOTION_FREE_ITEMS_SQL` ไม่มี GRANT เพิ่ม · กดชิปใน Popup คัดลอก SKU ได้ · ถ้าโปรของแถมไม่มีข้อมูลใน `PROFREEITEM` ให้แสดง `"สินค้าแถมนอกระบบ"`)
- `promotion-agent.mjs` + `run-promotion-agent.bat` (CRLF) + `วิธีติดตั้ง-agent-โปรโมชั่น.md` — SELECT-only ProMaxx เวลา **08:05 น.** ไทย หรือคำขอ Admin · `promotion-setup.sql` — ตาราง/view/RPC (รันใน Supabase SQL Editor)
- `public/promotion-label-designs.html` — แกลเลอรีป้าย 20 แบบ (ส้ม-น้ำเงิน 01–10 · ส้ม-ขาว 11–20) — **ผู้ใช้เลือกแบบที่ 4 "ขอบฟันปลา" แล้ว (2026-12-02)** ใช้อยู่ใน `promotionLabel.ts` (ใช้หมึกมาก — พื้นสีเต็มใบ · มีเส้นนำตัดสีขาวบางเพิ่มเอง)
- `public/promotion-page-designs.html` — แกลเลอรี **หน้า Promotion แบบ "Card โปรโมชั่นก่อน → กดเข้าไปเลือกรายการ" 10 แบบ** (2026-12-02 · กดเล่นได้ ข้อมูลจำลอง · **ผู้ใช้เลือกแบบที่ 6 แล้วและใส่ในหน้าจริงแล้ว** · อีก 9 แบบเก็บเป็นข้อมูลอ้างอิง) รายละเอียด/ข้อควรระวังดู `docs/promotion.md` หัวข้อ "หน้า Promotion แบบที่ 6"
- 🚨 **ราคาโปร = ระดับราคา 9 ของ R05.105** (ผู้ใช้ยืนยัน 2026-12-01 — `promo_price` มาจาก `ITEMPRICELEVEL` `LEVELNO = 9` ค่าอยู่ที่ `FMLPRICE` ซึ่งเป็น**สูตรราคา** ตัวเลข / `+N` / `-N` / `±N%` จากราคาระดับ 0: `computeLevelPrice()` ใน `promotion-agent.mjs` คำนวณเหมือนช่อง "ราคาขาย" ของรายงาน) · **อ่านเฉพาะระดับ 9 และ 0 — ระดับ 4 = ราคาทุน ห้ามอ่าน/ห้ามส่งขึ้น Supabase** (เทสตรวจเลข `LEVELNO` ใน SQL + รัน SQL จริงบน SQLite ยืนยันว่าทุนไม่หลุด) · แถวที่ไม่มีราคาระดับ 9 หรือสูตรใช้ไม่ได้พิมพ์ไม่ได้ **และเว็บซ่อนไว้ตั้งต้น + มีปุ่มสลับดู** (ผู้ใช้เลือก 2026-12-02: โปรแบบ "ซื้อครบ…" ใน ProMaxx ลิสต์สินค้านับตามเงื่อนไขทั้งชุดแต่ลดจริงแค่บางตัว เช่น `BMSs 490 free S00159` ลดจริงแค่ SKU 500084 — ห้ามเปลี่ยนค่าเริ่มต้นเป็นแสดง) · **โปรแถม = โปรที่มีของแถม (แถวใน `PROFREEITEM`) ไม่ว่ารูปแบบใด ไม่ทำป้าย (ผู้ใช้สั่ง 2026-12-02 หลังตรวจ SSMS: "ซื้อครบมูลค่า แถมสินค้า" และ "ซื้อ 1 แถม 1"): โปรแถมถูก Agent ตัดทั้งโปรก่อนส่งขึ้น Supabase และนับรวมใน `skipped_promotions` — 🏷️ **ข้อยกเว้นให้พิมพ์ป้าย (`SHOWN_GIFT_COMBOS`): ปัจจุบันว่าง** (เดิมเคยมี 11/2/1 และ 11/1/1 — ผู้ใช้สั่งย้ายเป็นการ์ดข้อมูลอย่างเดียวทั้งคู่ 2026-12-03 · โปรแถมชุดอื่น เช่น `BMS 1free1` 21/2/1 ยังตัดทั้งโปร) · ℹ️ **โปรชุด 11/1/1 "ลดเฉพาะ x บาทแรก" (`200776 MYBACIN`) และชุด 11/2/1 "ทุกๆ x บาท" (`BMSs 490 free S00159`) = การ์ดข้อมูลอย่างเดียว กดเข้าไปพิมพ์ป้ายไม่ได้ ไม่ว่ามีของแถมหรือไม่ (ผู้ใช้สั่ง 2026-12-03 ทั้งสองชุด)** — การ์ดขึ้นหน้าแรกพร้อมบรรทัดเงื่อนไข ("ลดเฉพาะ 65 บาทแรก" / "ซื้อครบ 490 บาท") แต่ไม่มีไทล์/ปุ่มพิมพ์ · Agent ยังส่งแถวขึ้น Supabase แต่ **`promo_price`/`promo_text` เป็น NULL** เพื่อให้จุดแดง/ป้าย NEW (นับจากแถวใน Supabase ด้วย SQL) ไม่นับ และไม่เก็บราคาของแถวที่ไม่มีวันพิมพ์ในตารางที่ anon อ่านได้ (`isInfoOnlyPromotion`/`INFO_ONLY_PROMOTION_COMBOS` ใน Agent + `isInfoOnly`/`INFO_ONLY_COMBOS` ใน `promotionRows.ts` — 2 ที่ต้องตรงกัน เทสเทียบ · ทำใน JS ไม่ใช่ SQL · ต้องไม่ซ้ำกับ `SHOWN_GIFT_COMBOS` — เทสกัน · ไม่ต้องรัน SQL/GRANT เพิ่ม · รายละเอียด `docs/promotion.md` หัวข้อ "การ์ดข้อมูลอย่างเดียว")** · เงื่อนไขโปรแถมอยู่ที่ `GIFT_PROMOTION_PREDICATE` ที่เดียว (ไม่ผูกเลขรูปแบบโปร) · `PRORESULTTYPE`/`COUNTINGQUANTITY` เท่ากันทุกโปร ห้ามใช้เป็นตัวแยก · เปลี่ยนขอบเขตเพิ่ม (เช่นให้โปรแถมชุดใดขึ้นแบบพิมพ์ป้าย หรือให้ชุด 11/1/1·11/2/1 กลับมาพิมพ์ป้ายได้) ต้องถามผู้ใช้ + ยืนยันข้อความก่อน ห้ามเดาชุดค่า · คำสั่งตรวจชนิดโปร: `docs/promotion-ssms-queries.md`** · จุดแดง/"(N ใหม่)"/ป้าย NEW นับเฉพาะแถวที่ปริ้นได้ (`promotion_unread_count` ใน SQL ต้องตรงกับ `canPrint()`) · ห้ามเดาตารางราคาหรือเอาราคาปกติ/ราคาทุนมาแทน · `promo_text` ยังไม่มีที่มา (NULL) · `--dry-run`/`--once` กับ MSSQL จริงสำเร็จแล้ว (2026-12-02 รุ่นก่อนการ์ดข้อมูล: 98 แถว / 3 โปร / มีราคา 50 / ข้าม 0 — รุ่น 2026-12-03 ล่าสุดคาดว่ายังเป็น 98 แถว / 3 โปร / ข้าม 0 + การ์ดข้อมูล 2 โปร 60 แถว (305 MYBACIN 9 · 306 BMSs 51 ไม่มีราคา) และราคาคำนวณได้ N/38 ⏳ ยังไม่ได้ `--dry-run`) แต่ ⏳ ยังรอผู้ใช้เทียบ 3 ตัวอย่างกับหน้าจอ R05.105 (รายละเอียดใน `docs/promotion.md`)
- ห้ามแตะโค้ด FROZEN ของป้ายราคา (`.lbl-*`, `.label-print`, `.print-only`, `generateBarcode`) · **`PROMOTION_LABEL_CSS` ห้ามมี `@page`** (ถูก inject เข้าหน้าหลักเพื่อพรีวิว จะไปทับการพิมพ์ของหน้า Price) · ปุ่ม Promotion ไม่มีแถวใน `app_page_settings` (`DEFAULT_VISIBILITY.promotion = true` ทุกรหัส)

**Key files — ตารางจัดสินค้า + รอบรถกลับ (Return Round Calendar, เพิ่ม 2026-12-08 · เพิ่ม "รอบจัดสินค้า" 2026-12-08 · ป๊อปอัปแจ้งตามชนิดรอบ 2026-12-09):** ปฏิทินบันทึกรอบ 2 ชนิดที่ลงวันเดียวกันได้ — **รอบรถกลับ** (ขนส่งภายนอก 1 เที่ยว มาส่งของ+รับของกลับพร้อมกัน — **ไม่ใช่** "รอบส่งสินค้า" ของ BackOrder ดู `CONTEXT.md` · ตาราง `return_rounds`) และ **รอบจัดสินค้า** (ผู้ใช้สั่งเพิ่มภายหลัง ยังไม่ได้นิยามเชิงปฏิบัติการ เก็บแค่วันที่+หมายเหตุ · ตาราง `picking_rounds`) · ชื่อหน้าต่างเดิม "ตารางรอบรถ" · รายละเอียด/ค่าเริ่มต้นที่ตั้งเอง/ข้อห้ามเต็มที่ [`docs/return-round.md`](docs/return-round.md) — **อ่านก่อนแก้ไฟล์กลุ่มนี้**
- **ไม่ใช่หน้าใหม่:** ไม่มี `PageId`/`PAGE_NAV`/แถว `app_page_settings` — เป็น**ปุ่มวงกลมที่ 3** บนราง Hero ซ้ายบน (แถวเดียวกับ 2 ปุ่มลิงก์ฟอร์ม) กดแล้วเปิดหน้าต่างปฏิทิน (native `<dialog>`) ซ้อนบนหน้าเดิม · ทุกหน้าที่มีแถวปุ่มนำทาง ทุกรหัส · **System Admin ไม่ได้ปุ่ม/ป๊อปอัป** (หน้านั้นไม่มีแถวปุ่มนำทาง และ `App.tsx` คืนหน้านั้นก่อนถึง `ReturnRoundHost`) · **รหัสจัดซื้อได้ปุ่ม/ปฏิทิน (ดูอย่างเดียว) แต่ไม่ได้ป๊อปอัปแจ้งเตือน** (ผู้ใช้สั่ง 2026-12-10 — ตัดสินที่ `isNoticeProfile`/`NOTICE_EXCLUDED_PROFILES` ใน `returnRounds.ts` ที่เดียว · ฮุกไม่ยิงคำขอรอบให้รหัสนี้เลย ไม่ใช่แค่ซ่อนป๊อปอัป) · ⚠️ **ชื่อบนปุ่ม (`title`/`aria-label`/ป้ายที่ขยาย) ยังเป็น "ตารางรอบรถ"** — ผู้ใช้สั่งแก้ชื่อเฉพาะหัวหน้าต่างใน `ReturnRoundDialog.tsx`; จะเปลี่ยนปุ่มให้ตรงต้องแก้ `pageAccess.tsx` + `heroLinks.test.mjs` (ถามก่อน)
- `ReturnRoundHost.tsx` — `App.tsx` ครอบ `.app-container` ไว้ครั้งเดียว (`canEdit={authProfile.id === 'WAREHOUSE'}`): ให้ `ReturnRoundContext` (ฟังก์ชันเปิดหน้าต่าง) + render `ReturnRoundDialog` / `ReturnRoundNotice` · `ReturnRoundDialog.tsx` — หน้าต่างปฏิทิน "ตารางจัดสินค้า + รอบรถกลับ" แบบ B1 (ป้าย 2 ชนิดซ้อนในช่องเดียวได้: **รอบจัดสินค้า = พื้นแดงเข้ม+ขอบแดง+ตัวหนังสือขาว** · รอบรถกลับ = น้ำเงินเดิม) + ป๊อปโอเวอร์เพิ่ม/แก้/ลบแบบ C2 ที่หัวมี **`rr-chip` 2 อัน** (ติด `is-on` เมื่อวันนั้นมีรอบชนิดนั้น · กดเลือกชนิดที่ฟอร์มด้านล่างจะแก้) (เฉพาะ `canEdit`; `runWrite` เช็ก `canEdit` ซ้ำเป็นชั้นกันพลาด) · `ReturnRoundNotice.tsx` + `useReturnRoundNotice.ts` — ป๊อปอัปแจ้งเตือน **แยกตามชนิดรอบของวันนี้ (ผู้ใช้สั่ง 2026-12-09)**: มีรอบเดียว = หน้าตาเดิม (ข้อความตามชนิด: รอบรถกลับ "วันนี้มีรอบรถกลับ รบกวนเตรียมสินค้าที่จะส่งกลับคลัง" · รอบจัดสินค้า "วันนี้มีรอบจัดสินค้า" — แก้ถ้อยคำที่ตาราง `WHAT`) · มีทั้งสองชนิด = ป๊อปอัปใบเดียวการ์ด 2 ใบ (รอบจัดสินค้าอยู่บน) · ช่องติ๊ก "ไม่ต้องแจ้งเตือนอีกวันนี้" ติ๊กเดียวปิดทุกชนิด · รหัสจัดซื้อไม่เด้งและไม่ยิงคำขอ (`isNoticeProfile`) · `useModalDialog.ts` — `showModal()` + Esc ทีละชั้น · `ReturnRound.css` — `.rr-*` ทั้งหมด
- `returnRounds.ts` — ตรรกะบริสุทธิ์ (วันที่เวลาไทย UTC+7, ตารางเดือน, ตรวจ input ต่อชนิดรอบ, `RoundKind`/`ROUND_KINDS`/`ROUND_LABELS`, `noticeFromRows` (รับแถวแยกตามชนิด → รายการแจ้งเตือนต่อชนิด), `needsNoticeRefresh`, ช่องติ๊กใน localStorage) · `returnRoundData.ts` — คำสั่ง Supabase (`loadRoundsBetween`/`loadRoundOn`/`addRound`/`updateRound`/`deleteRound` + `classifyPgError` · **ทุกฟังก์ชันรับชนิดรอบเป็นพารามิเตอร์ท้าย ค่าเริ่มต้น `'return'`** เลือกตารางผ่าน `ROUND_TABLES` · **`loadAllRoundsOn` = โหลดรอบของวันเดียวทุกชนิดแบบ `Promise.allSettled` สำหรับป๊อปอัป — ไม่ throw: ชนิดที่ล้มจะอยู่ใน `failures` ส่วนชนิดที่ได้อยู่ใน `rows`**) · `return-round-setup.sql` — ตาราง `return_rounds` + `picking_rounds` (รูปแบบเหมือนกัน แยก 2 ตาราง · รันซ้ำได้ ไม่อยู่ใน Realtime publication) · 🚨 **ใครเคยรันฉบับเก่า (มีแต่ `return_rounds`) ต้องรันไฟล์ฉบับล่าสุดซ้ำเพื่อสร้าง `picking_rounds`** — ก่อนรัน บันทึกรอบจัดสินค้าไม่ได้ (คลังสินค้าเห็นแถบเตือนสีอำพัน) แต่รอบรถกลับใช้ได้ตามปกติ
- `pageAccess.tsx` — `IconReturnRound` + `ReturnRoundContext` + ปุ่มที่ 3 ใน `HeroLinkRail` (`<button class="hero-link">` ไม่ใช่ `<a>`) · 🚨 **ห้าม import dialog/supabase/CSS เข้า `pageAccess.tsx`** — `heroLinks.test.mjs` โหลดไฟล์นี้ผ่าน `ts.transpileModule` เข้า `vm` ที่มีแค่ `require` (มีเทสกัน)
- เทส `npm run test:return-round`: `return-round-setup.test.mjs` · `returnRounds.test.mjs` · `returnRoundData.test.mjs` · `returnRoundPage.test.mjs` (สัญญาไฟล์: ไม่มี polling/Realtime, สิทธิ์ `WAREHOUSE`, ปิดด้วย ✕/Esc เท่านั้น, ขอบเขต CSS, เรขาคณิตมือถือ, ชื่อหน้าต่าง, ป้ายแดงตัวขาว+ค่าความต่างสี, ชิป `is-on`, จุดสลับคำเต็ม/คำสั้น, ไม่มี `aspect-ratio`, ป๊อปอัปแจ้งตามชนิดรอบ + render จริงของ `ReturnRoundNotice.tsx` ทั้ง 3 กรณี: รอบจัดสินค้า/รอบรถกลับ/ทั้งสอง) · `heroLinks.test.mjs` · แกลเลอรีที่ผู้ใช้เลือก (A5·B1·C2·D1): `public/return-round-designs.html`
- 🚨 **ข้อห้ามของรอบจัดสินค้า (2026-12-08):** (1) **ห้ามเปลี่ยนค่าเริ่มต้นชนิดรอบใน `returnRoundData.ts` จาก `'return'`** (ผู้เรียกที่ไม่ส่งชนิดต้องได้ `return_rounds` เหมือนก่อนมีรอบจัดสินค้า — เทสล็อกทั้ง 5 ฟังก์ชัน) · **ป๊อปอัปแจ้งเตือน (ตั้งแต่ 2026-12-09) ไม่พึ่งค่าเริ่มต้น:** ใช้ `loadAllRoundsOn` ที่ระบุทุกชนิดเองด้วย `Promise.allSettled` — **ห้ามเปลี่ยนเป็น `Promise.all`** (ตาราง `picking_rounds` ที่ยังไม่ถูกสร้างต้องไม่ทำให้ป๊อปอัปรอบรถกลับที่ใช้งานอยู่เงียบตาม) และห้ามให้ฮุกกลับไปเรียก `loadRoundOn(supabase, today)` แบบไม่ส่งชนิด (เทสกัน) (2) `loadPickingRounds` ใน `ReturnRoundDialog.tsx` ต้อง degrade เฉพาะ `not-installed`/`forbidden` (คืน `{rows: [], problem}`) — ถ้าตัดออก ตาราง `picking_rounds` ที่ยังไม่ถูกสร้างจะลากรอบรถกลับที่ใช้งานอยู่ให้พังตาม (3) ทุกคำสั่งเขียนจับ `const which = editKind` ตอนกดปุ่ม ห้ามอ่านชนิดจาก state ตอนส่ง (4) **ห้ามใส่ `aspect-ratio` ที่ `.rr-cell`** — ช่องที่มีป้าย 2 อันถูกยืดสูงแล้ว `aspect-ratio` แปลงเป็นความกว้างจนทับช่องข้าง ๆ (วัดจริงแล้ว) ใช้ `min-height` (5) ป้ายแดงตัวขาวต้องคงความต่างสี ≥ 4.5:1 (พื้น `#b71c1c → #c62828`) · จุดสลับคำเต็ม→"จัด"/"รอบ" ที่ `@container (max-width: 700px)` มาจากการวัดป้ายจริง ≈ 71px — เปลี่ยนความกว้างหน้าต่าง (720px)/ข้อความป้ายต้องวัดใหม่ (6) ไม่ผูก `picking_rounds` กับ Realtime/polling/จุดแดง (สเปกเดียวกับรอบรถกลับ) — ป๊อปอัปแจ้งเตือนอ่านทั้งสองตาราง**เฉพาะตอนเข้าเว็บ** (2 คำขอเล็ก ๆ — ผู้ใช้สั่ง 2026-12-09) ไม่ใช่ตามรอบ/Realtime · ติ๊ก "ไม่ต้องแจ้งเตือนอีกวันนี้" แล้วไม่ยิงคำขอเลย · ⚠️ ป๊อปอัปรอทั้งสองคำขอจบก่อนขึ้น และ `supabase-js` ลองซ้ำ GET เองสูงสุด ~7 วิเมื่อเครือข่ายล้ม (404/403/500 ไม่ลองซ้ำ) — รายละเอียด/ทางเลือกใน `docs/return-round.md` หัวข้อ 5
- 🚨 **ข้อห้ามที่เจอจริง:** (1) สิทธิ์เพิ่ม/แก้/ลบ = **คุมที่หน้าจอเท่านั้น** (anon key เขียนได้ทุกคน — ตกลงกับผู้ใช้แล้ว ไม่ใช่ความปลอดภัยจริง) (2) ต้อง `await` ทุกคำสั่ง Supabase แล้วเช็ก `error` และ `.select()` ตรวจแถวที่ได้จริง — update/delete ที่ไม่มีแถวตรงเงื่อนไขไม่คืน error (3) ผลเขียนขึ้นจอ**หลัง DB ยืนยัน**เท่านั้น (4) **ห้ามเพิ่ม `setInterval`/Realtime/จุดแดง/คลิกฉากหลังปิด** (สเปกที่ผู้ใช้ตกลง) (5) `App.css` มี `* { margin: 0 }` ทำให้ `<dialog>` ไม่อยู่กลางจอ — `.rr-dialog`/`.rr-notice` ต้องมี `margin: auto` (6) กด Esc ซ้ำโดยไม่มีการคลิก/พิมพ์คั่น Chromium ปิดทั้งหน้าต่างเอง (กติกากันเว็บขังผู้ใช้ — **ไม่เกี่ยวกับความเร็ว** ทดลองแล้ว · ไม่ใช่บั๊กโค้ด · โค้ดดัก `close` ให้ state ตรงหน้าจอ) และอย่าเขียนเทสเบราว์เซอร์ที่เรียก `page.evaluate` คั่นระหว่าง Esc แล้วอ้างว่าครอบคลุมกรณีนี้ (Playwright ส่ง `userGesture: true` นับเป็น activation จึงไม่เจอ)
- **มือถือ ≤ 480px:** `.app-userbar` (fixed มุมขวาบน) ถูกย่อ (ปุ่มออกจากระบบเหลือไอคอนอย่างเดียว + `max-width: calc(100% - 168px)`) เพื่อไม่ให้ทับปุ่มวงกลมที่ 3 — ขอบเขต CSS เฉพาะ `.app-container > .app-userbar` ใน `@media (max-width: 480px)` เดสก์ท็อปไม่เปลี่ยน (168 = 12 + 148 + 8 มาจากความกว้างราง Hero 3 ปุ่ม — เปลี่ยนจำนวนปุ่มต้องคำนวณใหม่ มีเทสคำนวณกัน)

**Design galleries (public/*.html):** ไฟล์ HTML เลือกดีไซน์ (เปิดผ่าน dev server เช่น `/outbound-btn-designs.html`) — ใช้เทียบแบบก่อนใส่จริง ไม่ได้ import เข้าแอป

## Edit Price — เปรียบเทียบทุนและคำนวณราคาขายใหม่ (เพิ่ม 2569-11-10)

- **สิทธิ์:** เฉพาะ `PURCHASING` เห็น Edit Price แทน Label ในช่องเดิมทุกหน้า รหัสอื่นคง Label และสิทธิ์เดิม `App.tsx` เปิด `effectiveVisibility.editprice` เฉพาะจัดซื้อและตรวจรหัสซ้ำก่อน render; `DEFAULT_VISIBILITY.editprice` เป็น `false` เสมอ รหัสอื่นต้องเปิดหน้านี้ไม่ได้แม้ค่าตั้งค่ากลางเก่าจะมี `editprice: true`
- **Navigation:** `PurchasingNavigationContext` ส่ง callback จาก App ให้ `PageNavRow` แทน `druglabel` ด้วย `EDIT_PRICE_NAV` เฉพาะจัดซื้อ ไม่เพิ่มปุ่มให้ Edit Price (ใช้ช่อง Label เดิม — ปุ่มที่ 8 ของแถบเป็นของ Promotion) ไม่แก้ Label ใน `PAGE_NAV` กลาง และไม่เพิ่ม row ใน `app_page_settings`; `NavHandlers` ยังเป็นเมนูปกติผ่าน `Exclude<PageId, 'editprice'>` เมื่อ logout/login เป็นรหัสอื่นขณะอยู่ Edit Price ต้องกลับไปหน้าที่รหัสใหม่เปิดได้โดยไม่ mount Edit Price ก่อน
- **Workflow (ปรับแหล่ง Master 2026-11-11):** โหลด Product Master จาก Supabase ตาราง `product_master` เดียวกับปุ่มอัปโหลด SaleSupport + เลือกไฟล์ R05.105 → เปรียบเทียบ/กรอง/ตรวจราคา/ส่งออกในหน้าเดียวตามดีไซน์ 14 ไม่เปิดให้อัปโหลด Master แยกใน Edit Price ส่วน R05.105 รองรับ `.xlsx` / `.xls` / `.csv` อ่านเฉพาะชีตแรก แถวแรกเป็นหัวตาราง อ่านด้วย `XLSX.read(buffer, { type: 'array', raw: true })` และแปลงชีตด้วย `sheet_to_json(..., { raw: false })` เพื่อรักษา SKU ที่มีเลขศูนย์นำหน้า ชื่อ state ภายใน `promaxx` และ mapping คงเดิม

| แหล่งข้อมูล | คอลัมน์ที่ใช้ |
| --- | --- |
| Supabase `product_master` | `sku` → SKU, `name` → NAME, `base_unit` → BASE_UNIT, `purchase_unit` → PURCHASE_UNIT, `cost` → ทุนซื้อ |
| R05.105 | B = SKU, E = หน่วย, F = ระดับ 0/1/4/5, G = ราคาเก่าระดับ 0, H = ราคาเก่าระดับ 1/5 หรือทุนเก่าระดับ 4 |

- **Product Master:** `editprice/productMaster.ts` อ่านเฉพาะ 5 คอลัมน์ครบทุกหน้า เรียง SKU ไม่กรอง ABC แล้วแปลงเป็นหัวให้ engine เดิม `resolveMasterColumns` ยังตรวจหัวตอนตรวจหน่วยว่าง/คำนวณ ไม่ fallback ไปตำแหน่งเดิม A/B/C/J/K โหลดเมื่อ mount/กด **โหลดข้อมูลล่าสุด** เท่านั้น ไม่มี polling/Realtime ใหม่ ออกจากหน้ายกเลิกคำขอค้าง ตารางว่าง/อ่านไม่สำเร็จแจ้งให้โหลดใหม่และห้ามเปรียบเทียบจากชุดเก่าหรือชุดที่ได้ไม่ครบ รายละเอียดและประมาณการ Free Plan อยู่ใน `docs/edit-price.md`
- **สูตร:** หน่วย `PURCHASE_UNIT` ใช้ `ทุนซื้อ` โดยตรง หน่วยอื่นใช้ `(ทุนซื้อ / ทุนเก่าระดับ 4 ของหน่วย PURCHASE_UNIT) × ทุนเก่าของหน่วยนั้น` ราคาใหม่ระดับ 0/1/5 ใช้ `(ทุนใหม่ของหน่วย / ทุนเก่าของหน่วย) × ราคาเก่าของระดับ` แล้ว `Math.round` เป็นจำนวนเต็ม ระดับ 4 ใช้ทุนใหม่; ห้ามใช้ `BASE_UNIT` เป็นทุนสำรอง
- **ข้อมูลไม่ครบ:** ค่าว่าง ตัวหารศูนย์ และผลไม่จำกัดเป็น `null` แสดง `-` แต่ราคา `0` เป็นค่าที่ใช้ได้ ถ้า `PURCHASE_UNIT` มีหน่วยแต่ไม่พบหน่วยนั้นใน R05.105 จะเพิ่มแถวนั้นพร้อม `ทุนซื้อ` และไม่เดาทุนของหน่วยอื่น Product Master ต้องมีทุนใหม่หนึ่งแถวต่อ SKU; แถวที่มีหน่วยและ SKU ซ้ำยังแจ้งข้อผิดพลาด
- **คอลัมน์ PURCHASE_UNIT ว่าง:** `findMissingMasterUnits` ตรวจเฉพาะแถวที่มี SKU แล้วเปิด native `<dialog>` ก่อนเริ่มคำนวณ มีปุ่ม **ยกเลิก** (ไม่เริ่มเปรียบเทียบ) และ **เปรียบเทียบราคา** (ข้ามเฉพาะแถวที่ `PURCHASE_UNIT` ว่าง รวมช่องว่างล้วน แล้วเปรียบเทียบแถวที่เหลือ) ไม่เดาหน่วยจาก `BASE_UNIT`/ไฟล์ 2 และไม่ข้ามทั้ง SKU หากยังมีแถวที่มีหน่วยของ SKU นั้น `compareSheets` ยังคงปฏิเสธ `PURCHASE_UNIT` ว่างเป็นค่าเริ่มต้น; ส่ง `skipMissingUnits: true` หลังผู้ใช้ยืนยันเท่านั้น หากไม่มีรายการที่มีหน่วยเหลือ ปุ่มเปรียบเทียบใน Popup ถูกปิดพร้อมคำอธิบาย
- **รายการที่ข้าม:** เก็บใน `ComparisonResult.skippedMissingUnits` และแสดงจำนวน/รายการในผลเปรียบเทียบและแผงส่งออกบนหน้าเดียว ยอดและไฟล์ส่งออกไม่รวมแถวเหล่านี้ Popup และตารางรายการที่ข้ามแสดง 100 รายการแรกพร้อมระบุยอดทั้งหมดเมื่อเกิน 100; Escape ทำงานเหมือนยกเลิกและคืนโฟกัสให้ปุ่มเดิม เปลี่ยนไฟล์ต้องล้าง Popup เดิมด้วย
- **ผลและการเลือก:** ค่าเริ่มต้นกรอง “ไม่ตรง”; สถานะคิดรวมทั้ง SKU จากราคา 0/1/5 ต่างเกิน 0.001 ตัวเลข Matched คือ SKU ที่พบและราคาไม่ต่างกัน ค้นหาด้วย SKU/ชื่อ/หน่วย คลิกแถวหรือกด Enter/Space บนแถวที่มีโฟกัสเพื่อดูเทียบได้สูงสุด 10 แถวและเลือกระดับ 0/1/4/5 ใน Selected Results; ไม่มีคอลัมน์ “ตรวจแล้ว”
- **TXT เฉพาะหน่วยที่เลือก (แก้ไข 2026-11-10):** ช่อง “เลือกหน่วย” เลือกทีละแถว SKU + หน่วย ใช้ state `exportRowIds` และคีย์ `ComparisonRow.id = JSON.stringify([sku, unit])` แยกจาก Selected Results ไม่ติ๊กหน่วยอื่นของ SKU เดียวกันและไม่จำกัด 10 รายการ รายการคงอยู่ระหว่างค้นหา/เปลี่ยนตัวกรอง “เลือกตามตัวกรอง” เพิ่ม ID จากทุกแถวที่กรองได้ รวมแถวทุกหน้า โดยไม่เพิ่มหน่วยที่ไม่ตรงตัวกรอง แผงส่งออกใช้ผลเปรียบเทียบทั้งหมดร่วมกับ `ExportOptions.rowIds` ปุ่มระดับ 0/1/4/5 ส่งออกจากแผงเหนือตาราง โดยขอบเขตเฉพาะหน่วยที่เลือกใช้แถวทั้งหมดร่วมกับ Set เดิม ชื่อไฟล์ `SELECTED_ราคาระดับ X.txt` Set ว่างต้องไม่ส่งออกทุกแถว ปุ่มปิดใช้เมื่อไม่มีรายการเข้าเงื่อนไข
- **ส่งออกปกติ:** ขอบเขตทั้งหมดตามตัวกรอง/เฉพาะหน่วยฐาน/ตามชื่อหน่วย ใช้แถวตามตัวกรองและคำค้น ไม่ใช้แถว Selected Results จำกัดผล **TXT ทุกแบบส่งออกได้ทั้งทุนเพิ่ม ทุนลด และทุนเท่าเดิม (แก้ไข 2026-11-11)** ไม่มีเงื่อนไขเปรียบเทียบทุนหรือบังคับมีทุนเก่าอีกแล้ว ใช้เฉพาะรายการที่มีราคาใหม่ของระดับที่เลือก ระดับ 4 ใช้ทุนใหม่ได้แม้ไม่มีทุนเก่า ราคา 0 ใช้ได้ แต่ค่าว่าง/คำนวณไม่ได้ไม่แทนด้วย 0 แยกได้ตามระดับ 0/1/4/5, หน่วย หรือหน่วยฐานที่ตรงคอลัมน์ `BASE_UNIT`; Excel รวมทุกแถวตามตัวกรอง รวมทุนลดและ SKU ที่ไม่พบ TXT เป็น UTF-8 BOM, CRLF, `SKU<TAB>ราคา<TAB>ระดับ`, มีคอมมาหลักพันและทศนิยม 2 ตำแหน่ง; Excel ชื่อ `Price_Comparison_Report.xlsx` มีชีตเดียว
- **ข้อมูลในเครื่อง:** Product Master ที่โหลด ไฟล์ R05.105 ผลคำนวณ แถวที่ดูเทียบ แถว SKU/หน่วยที่เลือกสำหรับ TXT และ Export Log อยู่ในหน่วยความจำของหน้า เปลี่ยนหน้า/รีเฟรชต้องโหลด Master และเลือก R05.105 ใหม่ ไม่ส่งไฟล์หรือราคาไป Supabase ไม่เพิ่มตาราง/RPC/Storage/polling/Realtime; โหลด Master ใหม่หรือเปลี่ยนไฟล์เมื่อใดต้องล้างผลและแถวที่เลือกเดิมเพื่อกันส่งออกข้อมูลเก่า
- **UI ดีไซน์ 14 · Comparison Matrix (2026-11-11):** รวมแถบต้นทาง สรุป 4 ใบ แผงส่งออก 4 ขอบเขต ตาราง 12 คอลัมน์ และประวัติไว้หน้าเดียว ไม่มีแท็บ Upload/Compare/Export ตารางแสดงหน้าละ 10 รายการ CSS ต้องอยู่ใต้ `.edit-price-page` เพื่อไม่กระทบหน้าอื่น หน้า Edit Price ไม่แสดงแถบ Footer Actions ของการพิมพ์ป้าย แถบนำทางบนมือถือเลื่อนแนวนอนได้ Header ต้องคงสีฟ้าลายคลื่นและการ์ดเมนู 7 ช่องแบบหน้าอื่น (`hero-header`, `AnimatedLogoText`, `PageNavRow`) ตามคำขอ 2026-11-11 ไม่ใช้ Header ขาวของต้นแบบ

**สถานะล่าสุดที่รวมแล้ว (2026-11-11, Asia/Bangkok):**

| งาน | PR / merge commit |
| --- | --- |
| Product Master ร่วมกับ SaleSupport | [#15](https://github.com/it-anin/anin_sale_support/pull/15) · `0432a4f` |
| ดีไซน์ 14 · Comparison Matrix หน้าเดียว | [#16](https://github.com/it-anin/anin_sale_support/pull/16) · `a715f09` |
| Header สีฟ้า ลายคลื่น และเมนูการ์ดเดิม | [#17](https://github.com/it-anin/anin_sale_support/pull/17) · `126a38c` |

ทั้งสามงานรวมเข้า `master` ซึ่งเป็น branch หลักของ repo และเผยแพร่บน [เว็บจริง](https://anin-label.vercel.app/) แล้ว ใช้ `master` เป็นปลายทางของงานต่อไป

**แนวทางคง Header:** ดีไซน์ 14 ใช้กับพื้นที่ทำงานใต้ Header เท่านั้น จำกัด margin/font/cursor/disabled/focus resets ไว้ที่ `.ep-main` และ `.ep-missing-unit-dialog` ด้วย `:where(...)` เพื่อรักษา Header ร่วมและสถานะปุ่มเดิม บนเดสก์ท็อปคง overflow ที่แสดงเงาการ์ดได้ มือถือเลื่อนเมนูแนวนอนพร้อมพื้นที่เผื่อเงา

**ผลตรวจเวอร์ชันล่าสุด:** `npm run test:edit-price` ผ่าน 33 รายการและ production build ผ่าน ดีไซน์ 14 ตรวจเบราว์เซอร์ 9 กลุ่ม และ Header ตรวจเพิ่ม 4 กลุ่ม รวมเทียบสไตล์กับ Stock, ดาวน์โหลด TXT จริง, จอ 320/390/768px, สลับหน้า และสิทธิ์ 6 รหัส ตรวจเว็บจริงได้ HTTP 200, assets ตรงกับ build และโหลด Product Master ครบ 4,194 รายการ ณ วันตรวจ จำนวนสินค้าเปลี่ยนได้ตามข้อมูลใน SaleSupport

**ประวัติการตรวจสอบและเผยแพร่ครั้งแรก:** โค้ดฟีเจอร์ commit `4fd749f` ส่งขึ้น `master` และ Vercel เผยแพร่ที่ https://anin-label.vercel.app/ เมื่อ 2026-11-10 (Asia/Bangkok) ก่อนเผยแพร่ `npm run build` และ `node --test *.test.mjs editprice/*.test.mjs` ผ่าน 123 รายการ; เบราว์เซอร์ในเครื่องผ่าน 15 กลุ่มตรวจ รวม 6 รหัส, การสลับบัญชี, CSV/XLSX/XLS, ไฟล์ดาวน์โหลด, checklist หลังรีเฟรช, ตาราง 1,500 SKU และมือถือ 390px เว็บจริงตรวจ Vercel success, HTTP 200, ข้อความฟีเจอร์ใน JS และ CSS ตรงกับ build แล้ว

**ผลตรวจการส่งออก TXT (2026-11-11):** `npm run test:edit-price` ผ่าน 27 รายการและ `npm run build` ผ่าน Playwright ผ่าน 10 กลุ่ม รวมเลือก 3 รายการตามภาพแล้วดาวน์โหลด TXT ครบ 3 แถวที่ระดับ 0/1/4, ทุนเพิ่ม/ลด/เท่าเดิมทั้งแบบเฉพาะที่เลือก/ปกติ/BASE_UNIT/ตามหน่วย, ระดับ 4 ที่ไม่มีทุนเก่า, ราคา 0 และระดับที่ไม่มีราคาใหม่, การเลือกหน่วยแยกกัน, สะสมข้ามคำค้น/ตัวกรอง/แท็บ, 43 แถวเกิน viewport, ล้างการเลือกเมื่อเปลี่ยนไฟล์หรือเปรียบเทียบใหม่ และมือถือ 390px ทุก API ภายนอกจำลองและไม่มีคำสั่งเขียนฐานข้อมูล ไฟล์ตัวอย่าง `Product Master (3).xlsx` ตรวจในเครื่องได้ 3,744 แถว: 3,737 รายการมีหน่วยและตรวจครบทั้ง 5 ช่องตามชื่อคอลัมน์, 7 แถว `PURCHASE_UNIT` ว่างยังผ่าน Popup ให้เลือกข้ามตามเดิม

**การเผยแพร่การแก้ไข:** branch หลักของ repo คือ `master`; merge PR เข้า branch นี้แล้ว Vercel จะเผยแพร่อัตโนมัติ ตรวจสถานะ Vercel ของ merge commit และ assets บนเว็บจริงให้ตรงกับ build ก่อนยืนยันว่าเผยแพร่แล้ว ตรวจหน้า Edit Price ว่า Header สีฟ้าและเมนูเดิมยังอยู่เหนือเนื้อหาดีไซน์ 14 พร้อมข้อมูลจาก SaleSupport

เมื่อแก้สูตร/อ่านไฟล์/ส่งออกหรือ navigation ให้รัน `npm run test:edit-price` + `npm run build` และตรวจสิทธิ์รหัสอื่นที่เกี่ยวข้อง หากแก้เฉพาะเอกสารให้ตรวจเนื้อหา ลิงก์ภายใน และ `git diff --check` รายละเอียดการใช้งานและชื่อไฟล์ส่งออกอยู่ใน [`docs/edit-price.md`](docs/edit-price.md)

## Login / Auth (ล็อกอินแยกแผนก)

- Gate หน้าแรก: `App.tsx` ถ้ายังไม่ล็อกอิน (`authProfile == null`) → `return <LoginPage />` ก่อนถึง render หลัก (early-return อยู่หลัง hooks ทั้งหมด — อย่าย้ายขึ้นไปก่อน hooks)
- `auth.ts` — เก็บ `PROFILES` (id, label, group, password, icon, **branch**) + helper `loadAuthProfile` / `saveAuthProfile` / `clearAuthProfile` (persist ผ่าน localStorage key `authProfileId`)
- ⚠️ `Profile.branch` ทำ **3 หน้าที่**: (1) ค่าที่เขียนลงคอลัมน์ `branch` ใน DB (`ss_orders` ฯลฯ) และเป็น `actor_code` ของตารางแจ้งเตือน (2) สาขาของปุ่ม "เลือกตามหมวด" ซึ่งใช้ได้เฉพาะค่าที่อยู่ใน `CATEGORY_BRANCHES` (`App.tsx`) + `product_category.branch` ด้วย (3) สาขา+เภสัชกรบนฉลากยา (2569-10-13) จับคู่กับ `BRANCH_PROFILES[].code` ใน `DrugLabelPage.tsx` — `SRC`/`KKL`/`SSS` ผ่านทั้ง 3 · `SALE_ADMIN` ผ่านแค่ (1) ปุ่มหมวดถูกซ่อนและฉลากยาไม่แสดง/พิมพ์ไม่ได้ **โดยตั้งใจ ไม่ error** · **`WAREHOUSE`/`PURCHASING` เป็น `null`** = ไม่ผ่านทั้งหมด
- `STORE_BRANCH_CODES` (ใน `auth.ts`, ย้ายมาจาก `SaleSupportPage.tsx` 2569-10-27) = สาขาหน้าร้าน `SRC/KKL/SSS` **ไม่รวม Sale Admin** — ใช้กับสิทธิ์ที่ผู้ใช้ระบุ "เฉพาะรหัส SRC/KKL/SSS" (ยกเลิก Order, Products ดูอย่างเดียว, หน้าเอกสารค้าง) · คนละลิสต์กับ `BRANCH_PROFILE_CODES` อย่ายุบรวม
- `BRANCH_PROFILE_CODES` (ใน `auth.ts`) = รายชื่อรหัสที่ "ลงข้อมูลเป็นผู้ขอ" ได้ = `SRC/KKL/SSS/SALE_ADMIN` — **import ไปใช้แทน hardcode ทุกที่** (`App.tsx` `notificationSource`+`profileBranch`, `SaleSupportPage.tsx` `isBranchUser`+`NOTIFIED_BRANCHES`) เดิมรายชื่อนี้ถูก hardcode ซ้ำ 5 จุดคนละไฟล์ เพิ่มโปรไฟล์ทีต้องไล่แก้ทุกจุด
- `branchCodeLabel(code)` (ใน `auth.ts`) = แปลงรหัส DB → ชื่อที่ผู้ใช้เห็น (`SALE_ADMIN` → `Sale Admin`) อ่านจาก `PROFILES.label` โดยตรงจึงไม่มี map ซ้ำให้หลุด sync · เรียกที่ `formatCell` (ครอบทุกตาราง+popup ที่มีคอลัมน์ `branch`), option ของ dropdown สาขา, ป้ายสาขาที่ล็อกในฟอร์ม และ `notificationRecipientLabel`
- `LoginPage.tsx` — **Guided Path แบบ 08**: เลือกแผนกขาย/จัดซื้อ/คลังสินค้า → ไอคอนเคลื่อนเข้าแกนกลางสองจังหวะ → ใส่รหัสเดิมของแผนกนั้น · `departmentLogin.ts` จับคู่ `Profile.group` ก่อนเทียบรหัส (ขายรับ SRC/KKL/SSS/Sale Admin ตามเดิม) · `LoginPage.css` คุมสไตล์แยกจากหน้าขาย · เทส `npm run test:department-login`
  - ดีไซน์ที่เลือก: พื้นขาว–ฟ้า ไม่มี Bubble, ไม่มีแถว “เลือกแผนกแล้ว / ใส่รหัส” และไม่มีกรอบการ์ดรหัส · ปุ่มเข้าสู่แผนกพื้นขาว `#ffffff` ตัวหนังสือน้ำเงินอมฟ้า `#247ba9` · keyboard focus ของแผนกอยู่ที่วงกลมไอคอน ส่วนช่องรหัสใช้กรอบโค้งด้านนอก (ไม่ซ้อนกรอบสี่เหลี่ยมใน input) · [ตัวอย่างดีไซน์](https://anin-department-design-studio.evenhatch1.chatgpt.site/guided-path-login) ใช้รหัสทดลองแยกจากแอปจริง · คู่มือ `docs/department-login.md`
- โปรไฟล์ + รหัส (แก้ที่ `auth.ts`): **สาขา** SRC `1234` / KKL `4567` / SSS `9999` · **Sale Admin** `5555` · **คลังสินค้า** `0000` · **จัดซื้อ** `1111`
- **Sale Admin** (เพิ่ม 2569-08-19) — ทำงานเหมือนรหัสสาขาแต่ไม่ใช่สาขาหน้าร้าน: `group: 'สาขา'` **โดยตั้งใจ** (ทุกจุดที่เช็ค `group === 'สาขา'` อยู่แล้วรับเข้าเป็นสาขาอัตโนมัติ ไม่ต้องขยาย union type แล้วไล่แก้ derivation ทีละจุด) · เก็บใน DB เป็น `SALE_ADMIN` แต่แสดงผลเป็น `Sale Admin` ทุกที่ผ่าน `branchCodeLabel`
  - ⚠️ **เก็บเป็น `SALE_ADMIN` ห้ามเป็น `Sale Admin`** — RPC `ss_create_branch_notifications` บังคับ `upper(trim(value))` ทั้ง actor และ recipient ค่าที่มีเว้นวรรคจะกลายเป็น `SALE ADMIN` แล้ว `.eq('branch', userBranch)` ฝั่งเว็บหาไม่เจอ → badge ค้าง 0 แบบไม่มี error
  - **ใช้ได้:** เมนูซัพพอร์ตทุกเมนู — Order / **BackOrder** / Request Item / New Product / Ticket / Products (แจ้งเตือนจัดซื้อ+คลังครบ 2 ทางเหมือนสาขา)
  - **ใช้ไม่ได้ (ตั้งใจ):** หน้า **เบิกด่วน** (`branchNotSupported` ใน `OutboundPage.tsx` แสดงข้อความแทนตาราง) · ปุ่ม **เลือกตามหมวด** หน้าป้ายราคา — เพราะ `outbound_requests.branch` / `product_category.branch` ยังไม่รับค่า `SALE_ADMIN`
  - **ปุ่ม "ยกเลิก" ใน popup Order** (2569-10-12) — ผู้ใช้สั่ง "เฉพาะรหัส SRC,KKL,SSS" จึงใช้ `ORDER_CANCEL_BRANCHES` ไม่ใช่ `BRANCH_PROFILE_CODES` · Sale Admin ยังกดตรา 3 ขั้นของ Order และกดยกเลิก **BackOrder** ได้ตามเดิม — ดู [`docs/salesupport.md`](docs/salesupport.md) หัวข้อ "ยกเลิก Order"
  - **BackOrder เปิดให้ทีหลัง** (2569-08-19 บ่าย — migration `202608190002`) พร้อมกับ**เปิดเมนูนั้นให้จัดซื้อเห็นด้วย** ซึ่งกระทบทุกสาขา ไม่ใช่แค่ Sale Admin: จัดซื้อเริ่มได้รับแจ้งเตือน BackOrder ของ SRC/KKL/SSS และเห็นแถวทุกสาขา (แก้แถวที่มีอยู่ไม่ได้ — ไม่มีปุ่มตรา/ฟอร์ม) — เดิมกันไว้เพราะ BackOrder คือของ `ABC ≠ P` ส่วนจัดซื้อดูแล `ABC = P` · รายละเอียดที่ [`docs/salesupport.md`](docs/salesupport.md)
  - 🚨 **`branchNotSupported` ห้ามเอาออก** — ถ้าไม่กัน `activeBranch` จะ fallback เป็น `'SRC'` → effect เติมแถวร่างสร้างแถวติดสาขา SRC → พิมพ์ปุ๊บ `updateRow` มาร์ค `requested: true` ทันที = **ส่งใบเบิกในนามสาขาอื่นโดยสาขานั้นไม่รู้ตัว**
- แถบผู้ใช้ + ปุ่มออกจากระบบ: `.app-userbar` fixed มุมขวาบน แสดงทุกหน้า (render ใน `App.tsx`)
- ⚠️ รหัสอยู่ฝั่ง client (เหมือน `VITE_ADMIN_PASSWORD`) — เป็น gate ใช้งานภายใน ไม่ใช่ security จริง
- ปุ่มนำทางมีสิทธิ์แยกตามโปรไฟล์แล้ว — ดูตารางในหัวข้อ Page Visibility; ปุ่มที่ใช้ไม่ได้แสดงจางแบบ 01 และใช้ native `disabled`
- **ข้อยกเว้นที่ผูกกับโปรไฟล์จริง มี 3 จุด:** (1) ปุ่ม "เลือกตามหมวด" หน้าป้ายราคา — ล็อกสาขาตาม `Profile.branch` และซ่อนทั้งปุ่มถ้า `branch === null` (2) **หน้าฉลากยา (2569-10-13)** — สาขา/ชื่อร้าน/เบอร์/**เภสัชกรท้ายฉลาก**ตามรหัสที่ล็อกอิน (SRC/KKL/SSS) ไม่มีปุ่มเลือกสาขาแล้ว · รหัสอื่น (Sale Admin / คลังสินค้า / จัดซื้อ) ดู/พิมพ์ฉลากไม่ได้ แต่ยังค้นหา/เพิ่ม/แก้ไขข้อมูลยาได้ — ดู [`druglabel/CLAUDE.md`](druglabel/CLAUDE.md) หัวข้อ "Branches" (3) **หน้าเอกสารค้าง (2569-10-27)** — SRC/KKL/SSS เห็นเฉพาะใบที่ตัวเองเป็นต้นทาง (SRC = คลัง Front Store เท่านั้น ใบของคลัง Warehouse สาขาเดียวกันขึ้นเป็น "คลังสินค้า") · คลังสินค้าเห็นทุกสาขา · **จัดซื้อ/Sale Admin ใช้หน้า Pending ไม่ได้ (แสดงปุ่มแบบ disabled — `effectiveVisibility` ใน `App.tsx` override ต่อโปรไฟล์ ไม่แตะ DB; `canSeeAll` ฝั่งจัดซื้อเลยไม่ถูกใช้แล้ว)**

## Database (Supabase)

> รายละเอียดเต็ม (mark-and-sweep, CSV/XLSX column mapping, สถิติข้อมูลจริง, bug narrative ต่างๆ) อยู่ที่ [`docs/database.md`](docs/database.md) — **อ่านก่อนแก้โค้ด parse/upload หรือ schema ของตารางด้านล่างเสมอ**

| Table | RLS | จุดเสี่ยงสูงสุด |
|---|---|---|
| `products` (barcode, sku, name, unit, price, category, base_multiple, updated_at) | public read + write | **ทุกทางเขียนจบที่ `swap_products_from_import()`** — Price Agent ผ่าน `sync_price_products` (ปุ่มอัปโหลด CSV ด่วนในหน้า Admin ถูกเอาออกแล้ว 2026-12-07 แต่ RPC เดิม `upload_products_from_web` ยังอยู่ใน migration); เทียบ barcode แล้วแก้เฉพาะแถวที่เปลี่ยนใน transaction เดียว คง ID/เวลาแถวเดิมและแจ้งเตือนราคา ห้ามเขียนตรงจากเว็บหรือรัน swap รุ่นเก่าทับ |
| `price_sync` (id=1, data_hash, data_version, row_count, timestamps, request/completion IDs, last_scheduled_date) | **anon read-only** | เว็บคิวงานได้ผ่าน `request_price_refresh()` เท่านั้น; Agent-only RPC ทำ claim/sync/completion คง `data_version` เมื่อข้อมูลไม่เปลี่ยน Publish แถวสรุปนี้สำหรับ Price; ไม่ publish สินค้า |
| `product_category` (sku, branch, category_no, category_name, location, uploaded_at) — PK `(sku, branch)` | public read + write | Upload ใช้ **mark-and-sweep** (upsert ทุกแถวก่อน แล้วค่อย sweep แถวเก่า) — sweep ต้องรันหลัง upsert ครบทุก chunk เสมอ ไม่งั้นข้อมูลหายกลางทาง · `branch` มีแค่ `SRC/KKL/SSS` (ไม่มีคลังสินค้า) |
| `price_change_log` (batch_id, changed_at, barcode, sku, name, unit, old_price, new_price, base_multiple) | **anon read-only** (ต่างจากตาราง `ss_*`) | `log_price_changes()` ทำก่อนแก้/เพิ่ม/ลบ `products` ใน transaction เดียวกับ swap คีย์เทียบคือ **barcode**; ห้ามลบ hook นี้หรือใช้ `updated_at` แทนการเทียบราคา |
| `price_change_seen` (profile_id pk, last_seen_at, last_batch_at) | public read + write | watermark "อ่านถึงไหน" รายโปรไฟล์ — 6 แถว ไม่ fan-out · แจ้งเตือนราคา publish ตารางนี้ ส่วนการรีเฟรชสินค้า publish `price_sync`; ไม่ publish `price_change_log` |
| `stock` (id, branch, sku, name, qty, unit, price, uploaded_at) | read-only (ไม่มี public write) | อัปโหลดผ่าน `upload-stock.mjs` + service_role key เท่านั้น ไม่มีเว็บ UI |
| `outbound_requests` (branch, sku, barcode, name, unit, qty, requested/requested_at, approved/approved_at, out_of_stock, request_date, document_no, location, entered_at) | public read + write | สาขา/คลังสินค้า/จัดซื้อใช้ร่วมกัน (ดูหัวข้อ "Quick Outbound" ด้านล่าง) — `stock_qty` **ไม่เก็บในตาราง** ดึงสดจาก `stock` แบบเดียวกับ BackOrder |
| `customer_history` (id, purchase_date, phone, first_name, last_name, sku, product_name, dedupe_key, uploaded_at) | read-only (ไม่มี public write) | มี PII (เบอร์โทร/ชื่อลูกค้า) · ซิงค์แบบ incremental ผ่าน `customer-agent.mjs` (on-demand จาก R06.158) หรือ `upload-customer-history.mjs` · ไม่ publish Realtime |
| `customer_history_sync` (id=1: sync_version, refresh_requested_at, last_success_at, last_checked_at, data_hash, latest_purchase_date, last_error, last_error_at, row_count) | **anon read-only** | ตัวกลางเว็บ↔Customer Agent · เว็บขอซิงค์ผ่าน `request_customer_history_refresh(p_auto)` (anon, throttle 10 วิ / กลับมาที่แท็บ 2 นาที) · Agent-only RPC: `mark_customer_history_unchanged` / `sync_customer_history_batch` / `complete_customer_history_sync` / `report_customer_history_sync_error` · publish Realtime **ตารางนี้ตารางเดียว** |
| `pending_transfers` (sys_tran_no pk, doc_no, doc_date, from_branch, to_branch, item_count, items jsonb, synced_at) | **anon read-only** | snapshot ใบโอนค้างส่ง — เขียนผ่าน RPC `replace_pending_transfers(p_rows, p_hash)` (**service_role เท่านั้น**, 1 transaction) จาก Agent **เฉพาะตอนข้อมูลเปลี่ยน** · ไม่ publish realtime |
| `pending_docs_sync` (1 แถว `id=1`: refresh_requested_at, last_success_at, last_checked_at, data_hash, last_error, last_error_at, row_count) | **anon read-only** | ตัวกลางเว็บ↔Agent · เว็บขอข้อมูลสดผ่าน RPC `request_pending_docs_refresh(p_auto)` (anon, throttle คนสั่ง 10 วิ / กลับมาที่แท็บ 2 นาที — **ทางเดียวที่ทำให้ Agent ถาม MSSQL**) · ตรวจแล้วเหมือนเดิม Agent เรียก `mark_pending_docs_unchanged(p_hash)` (service_role) แทนการส่งทั้งชุด · publish realtime **ตารางนี้ตารางเดียว** |
| `promotion_sync` (id=1: data_hash, data_version, row_count, promo_count, skipped_promotions, last_success_at, last_checked_at, last_error, request_id/completed_request_id, last_scheduled_date) | **anon read-only** | เว็บเข้าคิวผ่าน `request_promotion_refresh()` เท่านั้น (ค้าง 1 คำขอ, throttle 10 วิ) · Agent-only RPC: `sync_promotion_items`/`mark_promotion_unchanged`/`complete_promotion_refresh`/`claim_promotion_scheduled_run` · publish Realtime |
| `promotion_items` (PK `(sys_promotion_id, sys_item_id, sys_unit_id)`, วันเริ่ม/สิ้นสุด, ราคาโปร/ข้อความโปร, `notify_at`) | **anon read-only** | ไม่เก็บราคาปกติ — เว็บอ่านผ่าน view `v_promotion_items` (join `products` ด้วย SKU+หน่วย, `security_invoker`, ระบุคอลัมน์เอง) · **ไม่ publish Realtime** · ผลซิงค์ว่างได้ (โปรหมดทุกตัวเป็นเรื่องปกติ) |
| `promotion_seen` (profile_id pk CHECK 6 รหัส, last_seen_at) | **anon read-only** | เขียนได้ทาง RPC `mark_promotions_seen` เท่านั้น (ต่างจาก `price_change_seen`) · publish Realtime · CHECK ต้องตรงกับ `PROFILES` ใน `auth.ts` (มีเทสเทียบ) |
| `return_rounds` (round_date date pk, note text ≤200, created_at, updated_at) — **รอบรถกลับ** | public read + write (anon/authenticated) | 1 วัน = 1 รอบ · **สิทธิ์เพิ่ม/แก้/ลบเฉพาะ `WAREHOUSE` คุมที่หน้าจอเท่านั้น** (anon key เขียนได้ทุกคน) · **ไม่ publish Realtime** · เว็บโหลดเฉพาะ "เดือนที่เห็น" (`round_date, note`) ตอนเปิดหน้าต่าง/เปลี่ยนเดือน/กดรีเฟรช + แจ้งเตือนวันนี้ 1 แถวตอนเข้าเว็บ (ป๊อปอัปอ่านตารางนี้ **และ `picking_rounds`** — ชนิดละ 1 คำขอ ล้มแยกรายชนิด · รหัสจัดซื้อไม่ยิงเลย) · สร้างด้วย `return-round-setup.sql` (รันซ้ำได้) · [`docs/return-round.md`](docs/return-round.md) |
| `picking_rounds` (โครงสร้าง/สิทธิ์/นโยบายเหมือน `return_rounds` ทุกประการ) — **รอบจัดสินค้า** (เพิ่ม 2026-12-08) | public read + write (anon/authenticated) | วันเดียวกับรอบรถกลับมีได้ (คนละตาราง — คีย์หลักคือวันที่ จึง 1 วัน = 1 รอบ **ต่อชนิด**) · **ไม่ publish Realtime** · โหลดเดือนที่เห็นพร้อมรอบรถกลับ (คำขอที่ 2 ต่อการโหลด) + **แจ้งเตือนวันนี้ 1 แถวตอนเข้าเว็บ (ป๊อปอัปแจ้งตามชนิดรอบ — ผู้ใช้สั่ง 2026-12-09)** · ตารางใหม่ต้อง**รัน `return-round-setup.sql` ฉบับล่าสุดซ้ำ** ถึงจะมี (ยังไม่รัน = เว็บยังใช้รอบรถกลับได้ทั้งปฏิทินและป๊อปอัป ส่วนรอบจัดสินค้าบันทึกไม่ได้และป๊อปอัปรอบจัดสินค้าไม่ขึ้น) |
| SaleSupport tables (`ss_orders`, `ss_backorders`, `ss_request_items`, `ss_new_products`, `ss_tickets`, `product_master`, `ss_suppliers`) | anon `for all` | ดูรายละเอียดที่ [`docs/salesupport.md`](docs/salesupport.md) |

### 🚨 `void supabase.from(...)` = คำสั่งไม่เคยถูกส่ง (บั๊กจริง 2569-08-18)

query builder ของ supabase-js เป็น **thenable ไม่ใช่ Promise** — HTTP request จะวิ่งก็ต่อเมื่อมีคนเรียก `.then()` (คือตอน `await` หรือต่อ `.then()` เอง) การเขียน `void supabase.from('t').delete().eq('id', x)` เฉย ๆ จึงสร้าง object ทิ้งไว้แล้วจบ **ไม่มี request ออกไปเลย ไม่มี error ไม่มีอะไรเตือน**

- เคยทำให้ปุ่มลบหน้า Outbound "ลบสำเร็จ" บนหน้าจอแต่แถวไม่เคยหายจาก DB — refresh แล้วกลับมาทุกครั้ง (ยืนยันด้วยการทดสอบจริง: `void ...delete()` → แถวยังอยู่ · `await ...delete()` → หายจริง)
- ✅ ใช้ `await supabase...` เสมอสำหรับคำสั่งที่เปลี่ยนข้อมูล และเช็ค `error` ทุกครั้ง
- ✅ `void supabase.removeChannel(ch)` ปลอดภัย (คืน Promise จริง) · `void supabase.from(...)....then(cb)` ปลอดภัย (มี `.then` เรียกให้แล้ว — ดูตัวอย่างที่ `SaleSupportPage.tsx` มาร์ค read_at)
- ⚠️ **ห้ามลบแถวออกจาก state ก่อนที่ DB จะยืนยันสำเร็จ** (optimistic delete) — ถ้าคำสั่งพัง หน้าจอจะโกหกผู้ใช้ กว่าจะรู้ตัวคือตอน refresh

## Customer History — Search Behavior

- Debounce 250ms (0ms เมื่อรีเฟรชผลเดิมจาก `sync.dataVersion` หรือกดค้นหา/Enter) · ค้นหาแบบ search-first (ไม่โหลดตอน mount) · ยกเลิกคำขอก่อนหน้าด้วย `.abortSignal()` และลองใหม่อัตโนมัติ 1 ครั้งเมื่อเกิด timeout/error ชั่วคราว
- `useCustomerSync` ขอซิงค์แบบ on-demand ตอนเปิดหน้า / กลับมาที่แท็บ (> 2 นาที) / กดปุ่มดึงข้อมูลล่าสุด และเมื่อ `last_success_at` เปลี่ยนจะเพิ่ม `dataVersion` → หน้าเว็บรีเฟรชผลค้นหาที่เปิดอยู่อัตโนมัติโดยคงแถวเดิมไว้เฉพาะกรณีมีผลเดิมของคำค้นนั้นแล้ว (มี `searchSeqRef` + `AbortController`)
- 2 คำขึ้นไป → `first_name ILIKE %คำแรก%` **AND** `last_name ILIKE %คำที่สอง%`
- คำเดียว → `.or(first_name / last_name / phone ILIKE %q%)` (เรียก RPC `search_customer_history(p_query)` ที่มี materialized CTE + `pg_trgm` GIN indexes + `phone` pattern index ก่อน และ fallback เป็น query ตรง + retry `phone ILIKE %q%` เมื่อยังไม่ได้รัน SQL เพื่อกัน `statement_timeout` 3 วิ)
- เรียง `purchase_date` จากใหม่ไปเก่า · ดึงดิบสูงสุด `ROW_LIMIT = 1000` แถว
- **ยุบแถวซ้ำฝั่งเว็บ** — key = `phone|first_name|last_name|sku|product_name` เก็บแถวที่ `purchase_date` ล่าสุด
  - ต้องมี phone/ชื่อ ใน key ด้วย ไม่งั้นลูกค้าคนละคนที่ซื้อสินค้าเดียวกันจะถูกยุบรวมกัน
  - ข้อมูลจริง (ก.ค. 2569): 239,200 แถว / ลูกค้า 20,070 คน — ยุบแล้วเหลือ ~67%
  - ลูกค้าที่มีเกิน 1000 แถวมีแค่ `เงินสด` (24,276) กับ `Grab` (1,642) ซึ่งไม่ใช่ลูกค้าจริง → limit 1000 ครบสำหรับลูกค้าจริงทุกคน
- `truncated` state → แสดง "(จากข้อมูล 1,000 แถวล่าสุด)" เมื่อชนเพดาน
- ระหว่างค้นหาแสดง skeleton shimmer (`.ch-skeleton` ใน App.css) — `<thead>` แสดงตลอด สลับแค่ `<tbody>` ความกว้างคอลัมน์เลยไม่กระโดด

## Multi-Machine Sync — ข้อควรระวังเมื่อ pull โค้ดข้ามเครื่อง

โปรเจกต์นี้ใช้งานบน 2 เครื่อง: **Arm** (`C:\Users\Arm\Desktop\SaleSupport`) และ **BigYa-spare** (`c:\Users\BigYa-spare\Desktop\SaleSupport`) sync ผ่าน GitHub repo `it-anin/anin_sale_support`

### 🚨 เครื่อง Agent ที่ร้าน **ใช้ `git pull` ไม่ได้** (ผู้ใช้แจ้ง 2026-12-02 — "จดจำไว้")

เครื่องที่รัน Agent (Pending / Stock / Price / Promotion) อัปเดตด้วยการ **ดาวน์โหลดไฟล์ที่เปลี่ยนแล้ววางทับ** ไม่ใช่ `git pull` — ข้อความใน `วิธีติดตั้ง-agent-*.md` ที่บอกให้ `git pull` / `git status` / ใช้โฟลเดอร์ `git clone` (เช่น "ห้ามก๊อปไฟล์ .mjs ไปวางเดี่ยวๆ") **ล้าสมัยแล้ว** · ทุกครั้งที่ไฟล์ฝั่ง Agent เปลี่ยน ผู้ช่วยต้องบอกผู้ใช้ครบ 4 อย่าง ห้ามสั่ง `git pull` เป็นขั้นตอนที่เครื่อง Agent:
1. **ชื่อไฟล์ที่ต้องวางทับ** — ไล่ด้วย `git diff --name-only <รุ่นที่เครื่องร้านมี>..HEAD` เฉพาะไฟล์ฝั่ง Agent: `*-agent.mjs`, `mssql-readonly.mjs`, `promaxx-agents.mjs`, `*.bat`, `package.json`/`package-lock.json` · **ตรวจก่อนบอกให้วางไฟล์เดี่ยว** ว่าไฟล์ช่วยที่ Agent `import` ไม่เปลี่ยน (ถ้าเปลี่ยนต้องให้วางทุกไฟล์ที่เปลี่ยน — ไม่งั้นรุ่นเพี้ยนกันเอง) · บอกชัดว่า **ต้อง `npm ci` หรือไม่** (เฉพาะรอบที่ `package*.json` เปลี่ยน)
2. **ลิงก์ดาวน์โหลด** (repo เป็น public ไม่ต้องล็อกอิน): หลัง merge ใช้ `https://github.com/it-anin/anin_sale_support/raw/master/<ไฟล์>` · **ก่อน merge ใช้ลิงก์ผูก commit SHA เต็ม** (`…/blob/<SHA>/<ไฟล์>` มีปุ่ม Download raw file · `https://raw.githubusercontent.com/it-anin/anin_sale_support/<SHA>/<ไฟล์>`) เพราะ branch อาจถูกลบหลัง merge แต่ SHA ไม่หาย · เครื่อง Agent อาจออก GitHub ไม่ได้ → ผู้ใช้ดาวน์โหลดจากเครื่องอื่นแล้วนำไปวาง
3. **ค่า SHA-256 ของไฟล์** (`sha256sum <ไฟล์>`) ให้ผู้ใช้ตรวจที่เครื่องร้านด้วย `certutil -hashfile <ไฟล์> SHA256` — ตรงกันเมื่อดาวน์โหลดไฟล์ตรง ๆ · ถ้าคัดลอกข้อความมาวางค่าอาจต่าง (ขึ้นบรรทัด/BOM) ให้ดูผล `--dry-run` แทน
4. **ลำดับและวิธีตรวจ**: End Task → วางทับ → `node <agent>.mjs --dry-run` (บอกว่าต้องเห็นบรรทัดอะไร) → Run Task · SQL ใน Supabase / `GRANT` ใน SSMS ก่อนหรือหลังก็ได้หรือไม่
- ⚠️ ให้ **ดาวน์โหลดไฟล์** ไม่ใช่เปิด Notepad แล้ววางข้อความ — ภาษาไทยในไฟล์เพี้ยนถ้าบันทึกไม่ใช่ UTF-8 (ข้อความที่ Agent เขียนขึ้น Supabase เป็นภาษาไทย) · `.env` ของ Agent ไม่อยู่ใน repo ไม่ถูกทับ · ไฟล์ `.bat` ต้องเป็น CRLF — ไฟล์ดาวน์โหลดตรงจาก raw เป็น LF ต้องแปลงก่อนใช้ (เปิดใน VS Code → เปลี่ยน End of Line เป็น CRLF)

**ขั้นตอนแนะนำเวลา pull โค้ดใหม่ (เฉพาะเครื่องพัฒนา Arm / BigYa-spare — ไม่ใช่เครื่อง Agent ที่ร้าน):**
```bash
git status                  # เช็คของค้าง — ถ้ามี modified files ให้ commit/stash ก่อน
git pull origin master      # ดึงโค้ดใหม่
npm install                 # sync dependencies ให้ตรง package-lock.json ใหม่
```

**ข้อควรระวัง:**
1. **Working changes ค้าง** — ถ้า `git status` มี modified files → `git pull` จะติด conflict
   - ทางเลือก: `git stash` → `git pull` → `git stash pop`
2. **`package-lock.json` ที่ pull มาจะทับของเก่า** — ต้องรัน `npm install` หลัง pull เพื่อ sync `node_modules` ให้ตรง
3. **CSV path ไม่ต้องแก้** — `CSV_CANDIDATES` ใน `upload-customer-history.mjs` รองรับทั้ง 2 เครื่องอยู่แล้ว
4. **`package-lock.json` ต่างเครื่องอาจ diff กัน** จาก node/npm version ต่างกัน — best practice ให้ commit ลง git เสมอ ถ้า conflict ให้ฝั่งที่รัน `npm install` ล่าสุด commit ทับ

## Search Behavior

- Numeric input (digits only): auto-search when ≥ 6 digits; < 6 digits → clear results, wait
- Non-numeric input: debounced 150ms auto-search
- Enter key forces search immediately
- 6-digit exact → `.or('sku.eq.x,barcode.eq.x')` — **ค้นทั้ง 2 คอลัมน์แบบตรงตัว**
- Other queries → `.or('name.ilike.%x%,barcode.ilike.%x%')` (no sku in OR for non-6-digit)
- Limit 30 results
- Empty search → no results shown (shows scannedHistory instead)
- On new search → hiddenKeys reset automatically
- Barcode exact match → auto-add to cart + scannedHistory (scanner workflow)
- ⚠️ **auto-add จะทำงานเฉพาะตอนผลลัพธ์เหลือแถวเดียว** (`filteredProducts.length > 1` → `return`)

### ⚠️ เลข 6 หลักเป็นได้ทั้ง SKU และ barcode

`products.barcode` มีหลายความยาวปนกัน (6/8/12/13/14 หลัก + มีตัวอักษรปน) — เลขที่พิมพ์มา 6 ตัวจึงตัดสินไม่ได้ว่าเป็น SKU หรือ barcode ต้องค้นทั้งคู่ด้วย `.or('sku.eq.x,barcode.eq.x')` เสมอ

> ⚠️ **ห้ามกลับไปใช้ `.eq('sku', …)` อย่างเดียว** — เคยทำให้ barcode 6 หลักที่ไม่ตรงกับ sku ของตัวเอง (159 แถวจากข้อมูลจริง) ค้นไม่เจอทั้งที่มีสินค้าอยู่จริง และทำให้สินค้าหลายหน่วยบางตัวโดน auto-add ผิดจังหวะจนหน่วยอื่นหายจากตาราง — รายละเอียดเต็ม + เคสบั๊กที่เจอจริงอยู่ที่ [`docs/database.md`](docs/database.md) หัวข้อ Products
> ⚠️ การสแกน EAN-13 ไม่กระทบเลย เพราะยาวเกิน 6 หลักจึงไปเข้า branch `.or(name/barcode ilike)` คนละทาง
- Manual search → must press 🛒 to add (no auto-add)
- Press − to qty=0 → row removed from table automatically
- Table always visible (opacity 0.5 during loading, never hidden)
- **`visibleProducts` มี 3 branch ลำดับ `category > search > scan`** — ใช้ helper `strip()` ร่วมกัน (filter `hiddenKeys` ก่อน แล้วค่อย reindex)
- พิมพ์อะไรก็ตามในช่องค้นหา (รวมถึงลบจนว่าง) → ออกจาก category mode · `clearAll` ล้าง category ด้วย
- category mode ใช้ `categoryLoading` **แยกจาก `isLoading`** — search effect เรียก `setIsLoading(false)` ตอน early-return ซึ่งจะยิงตอน `loadCategory` เคลียร์ `searchTerm` แล้วฆ่า spinner กลางคัน

## Category Select — เลือกตามหมวด (หน้าป้ายราคา)

ปุ่ม "เลือกตามหมวด" ที่ `.selected-table-header` → dropdown **tab สาขา + 9 หมวด** → กดแล้วโหลดสินค้าของหมวดนั้นเฉพาะสาขาที่เลือกขึ้นตาราง (ไม่เข้าตะกร้าทันที) ผู้ใช้ตรวจ/ลบก่อน แล้วกด "เลือกทั้งหมด" → พิมพ์

- ⚠️ **สาขาล็อกตามโปรไฟล์ที่ล็อกอิน เลือกเองไม่ได้** (`Profile.branch` ใน `auth.ts`) — ไม่มี tab ให้สลับ แสดงเป็นป้าย `🔒 สาขา X` · เจตนาคือกันปริ้นป้ายผิดสาขา
- **ใช้เฉพาะสาขาหน้าร้าน `SRC`/`KKL`/`SSS`** — โปรไฟล์ `WAREHOUSE`/`PURCHASING` (`branch: null`) ไม่เห็นปุ่มนี้เลย
- ใช้ได้เฉพาะสาขาที่มีไฟล์ Location อัปโหลดแล้ว (ปัจจุบัน: SSS — SRC/KKL ยังไม่มีไฟล์ ปุ่มหมวดของสาขานั้น disabled พร้อมข้อความบอก)
- อัปโหลดไฟล์ Location ใช้ **mark-and-sweep** ไม่ใช่ delete-all/merge ล้วน — เพื่อลบ SKU ที่ย้ายหมวด/เลิกขายออกโดยไม่กระทบสาขาอื่น
- รายละเอียดเต็ม (ลำดับ upsert/sweep, dedupe sku-unit, view filter `base_multiple`, cache, สถิติจำนวนป้ายต่อหมวด) อยู่ที่ [`docs/database.md`](docs/database.md)

## Print System

Two separate print modes:

1. **ป้ายราคา** — uses `@media print` in App.css, renders `.print-only` div, A4 landscape
2. **ป้ายบาร์โค้ด (Thermal/QR)** — opens `window.open()` with self-contained HTML+CSS blob

⚠️ **`generateBarcode` มี module-level cache (`barcodeCache: Map<barcode, dataURL>`) — ห้ามเอาออก**  
`.print-only` render ตลอดเวลา (ซ่อนด้วย CSS `display: none` เท่านั้น) และ `flatMap` ขยายตาม `quantity` → ถ้าไม่ cache จะเรียก `JsBarcode` + `canvas.toDataURL()` ทีละป้าย **ทุกครั้งที่ App re-render** ที่ 1,300 รายการ = แอปค้างทุกครั้งที่พิมพ์ตัวอักษร/hover/กดปุ่ม  
input เดิม → output เดิมทุกพิกเซล **ไม่ขัดกฎ FROZEN** (`width: 3, height: 90` ไม่ถูกแตะ)

## Label Design — FROZEN ⚠️

Do NOT modify without explicit user instruction:

### ป้ายราคา (Price Label)
- **Size: `width: 4.5cm; height: 4cm; border: 1.5mm solid #1e3a6e`** — FROZEN
- Label structure:
  ```
  .lbl-loc (top-left) ·············· BIGYA logo (top-right)
  ┌ .lbl-mid (flex:1, justify-content:center) ──────┐
  │ ชื่อสินค้า | หน่วย                                │
  │ Price / ราคา | [price int, no decimal] | บาท     │
  └─────────────────────────────────────────────────┘
  วันที่ปริ้น + SKU (left) | barcode image (right)
  ```
- **ไม่มีแถว Member / ราคาสมาชิก แล้ว** — ตัดออก 2569-08-06 ตามคำสั่งผู้ใช้
- `.lbl-mid` ห่อชื่อสินค้า+ราคาไว้ด้วยกัน แล้วดันให้อยู่กึ่งกลางแนวตั้งในพื้นที่ที่ว่างจากการตัดแถว Member
- Bottom-left: print date (`toLocaleDateString('th-TH')`) + SKU
- No decimal shown on price

#### `.lbl-name` — ชื่อสินค้า (เปลี่ยน 2569-08-19)
- **4 บรรทัด ฟอนต์ 7.5pt** (`line-height: 1.15`) — เดิม 2 บรรทัดที่ 9pt ชื่อยาวถูกตัดทิ้งกลางคัน เลือกจาก `public/label-name-designs.html` "แบบที่ 2" (แกลเลอรี 10 แบบ ทดสอบกับชื่อสินค้าจริงยาวสุด 83 ตัวอักษร) — แลกฟอนต์เล็กลง 17% กับพื้นที่ชื่อเกือบเท่าตัว
- Preview modal (`.label-preview`, กล่อง 280px ไม่ scale ตาม cm จริง) ใช้ `font-size: 13.3px` แทน (ลดสัดส่วนเดียวกับ print คือ ×0.833 จาก 16px เดิม) ไม่ใช่ 7.5pt ตรงๆ เพราะคนละหน่วยกับ print
- ⚠️ **`.live-preview-panel .lbl-name` ต้องระบุ `-webkit-line-clamp` ตรงๆ ไม่ปล่อย fallthrough จาก base rule** — กันบั๊กแบบเดียวกับที่เคยเกิดกับ `gap` (ดูคำเตือนด้านล่างเรื่อง 3 จุดซิงค์)

#### `.lbl-loc` — ตำแหน่งชั้นวาง มุมซ้ายบน (เพิ่ม 2569-08-11)
- แสดง `product.location` (เช่น `A14` / `1A12`) คู่กับโลโก้ · **มีเฉพาะสินค้าที่โหลดมาจากปุ่ม "เลือกตามหมวด"** เพราะข้อมูลอยู่ใน `product_category` ไม่ได้อยู่ใน `products` · ค้นหาปกติ/สแกนบาร์โค้ด → ไม่มี แสดงว่างไว้
- ⚠️ **ใช้ `margin-right: auto` บน `.lbl-loc` ห้ามเปลี่ยน `.lbl-header` เป็น `space-between`** — ป้ายที่ไม่มี location จะมีลูกเดียว `space-between` จะดันโลโก้ไปซ้าย
- ⚠️ **ห้ามย้ายไปต่อท้ายวันที่แถวล่าง** — วัดแล้วแถวล่างเหลือที่ว่าง **~0.7mm (≈2px)**:
  ป้าย 4.5cm − ขอบ 0.2 − padding 0.24 = **4.06cm** · บาร์โค้ด **3.28cm** (`flex-shrink: 0`) → เหลือ **7.8mm** ให้วันที่/SKU · วันที่ยาวสุด `31/12/2569` ที่ 4pt ≈ **7.1mm**
  เอา location ไปต่อ (+~3mm) จะดันบาร์โค้ดให้แคบลงจนแท่งต่ำกว่า 0.19mm ที่ CODE128 ต้องการ → **สแกนไม่ติด**
- แนวตั้งของ `.lbl-codes` เหลือเยอะ (~5.6mm) ถ้าต้องเพิ่มข้อมูลอีกในอนาคต ให้เพิ่มเป็น**บรรทัด**ใน stack ไม่ใช่ต่อความกว้าง

**3 จุดที่ต้องแก้พร้อมกันเสมอเมื่อเปลี่ยนโครงป้ายราคา** (JSX ซ้ำกัน 3 ชุดใน `App.tsx`):
1. Live Preview panel (`previewPriceProduct`) — scope CSS `.live-preview-panel`
2. Preview modal (`showPreview`) — scope CSS `.label-preview` (ค่าฐาน)
3. `.print-only` (พิมพ์จริง) — scope CSS `@media print .label-print`

> ⚠️ Live Preview ต้อง override ให้ตรงกับ `.label-print` **ทุก property ที่มีผลต่อ layout** ไม่ใช่แค่ `font-size`
> — `gap` ที่ไม่ตรงกันเคยทำให้ชื่อสินค้าตัดขึ้นบรรทัด 2 แล้วโดน `-webkit-line-clamp: 2` ตัดทิ้งเฉพาะใน preview
> — `font-family` ต้องเป็น `'Inter', 'Sarabun'` เหมือนกัน (เดิม preview ใช้ `'DB GILL SIAM X'` ที่ไม่ได้โหลด)

### Barcode บนป้ายราคา — ห้ามลดขนาด ⚠️
- `generateBarcode()` ใน `App.tsx`: CODE128 `width: 3, height: 90` (อัตราส่วน 4:1)
  — `width` คือความละเอียด px ต่อ module ไม่ใช่ขนาดที่พิมพ์ ยิ่งสูงยิ่งคมตอนพิมพ์
  — ถ้าแก้ `width` ต้องแก้ `height` ตามให้อัตราส่วนคง 4:1 ไม่งั้น `object-fit: contain` จะย่อบาร์โค้ดลง
- ขนาดที่พิมพ์จริง: `height: 0.82cm` → บาร์โค้ด 3.28 × 0.82 cm, แท่งแคบสุด **0.273 มม.**
  (CODE128 ต้องการ ≥ 0.19 มม. — ค่าเดิม 0.7cm ให้แค่ 0.233 มม. สแกนไม่ค่อยติด)
- `.lbl-barcode` ต้องเป็น `flex-shrink: 0` — ถ้าเป็น `1` วันที่/SKU ที่ยาว (เช่น `31/12/2569`)
  จะแย่งความกว้างจนบาร์โค้ดถูกบีบ แท่งแคบลง แล้วสแกนไม่ติด
- ที่ว่างในแถวล่างเหลือ ~2px เท่านั้น — จะขยายกว่านี้ต้องย้ายวันที่/SKU ไปที่อื่นก่อน

### ป้ายบาร์โค้ด (Thermal/QR Sticker)
- handlePrintThermal / handlePrintQr code — FROZEN (alignment confirmed correct)
- Sticker shows: QR image | ชื่อสินค้า / SKU / หน่วย (no barcode number)
- Font: Sarabun (Google Fonts loaded in blob HTML)
- Sheet/grid: HARDCODED via `FIXED_THERMAL` constant (do NOT expose settings modal)

## FIXED_THERMAL (hardcoded, do not change without explicit instruction)

```ts
const FIXED_THERMAL = { sheetW: 90, sheetH: 62, cols: 4, rows: 5, gapX: 2, gapY: 2, offsetTop: 0, offsetLeft: 1 };
```
Only `qrSize`, `fontSize`, `skuSize` are user-adjustable (via Live Preview sliders, persisted to localStorage).

**Default values (current):** `qrSize: 7mm`, `fontSize: 3.5pt`, `skuSize: 3.5pt`

**Version-based reset:** `THERMAL_SETTINGS_VERSION = 2` — ถ้า localStorage มี version เก่ากว่า จะ reset เป็น default ใหม่อัตโนมัติ  
ต้องการ force reset ทุกเครื่องอีกรอบ → เพิ่ม `THERMAL_SETTINGS_VERSION` เป็น 3 (แล้วอัพเดท default ด้วย)

## localStorage Persistence

Cart and scan history survive browser close / power loss — no need to re-scan after reopening.

| Key | Type | Content |
|---|---|---|
| `cartItems` | `[string, SelectedProduct][]` | รายการที่เลือก (🛒) พร้อม quantity |
| `scannedHistory` | `[string, Product][]` | ประวัติสินค้าที่สแกนบาร์โค้ด |
| `thermalSettings` | object | qrSize / fontSize / skuSize |
| `qrSettings` | object | QR sheet settings |
| `price-compare-row-checklist` | `string[]` | ID ของแถว Edit Price ที่ตรวจแล้ว (`JSON.stringify([sku, unit])`); ไม่เก็บไฟล์ ราคา แถวที่เลือก หรือ Export Log |

> ⚠️ **`outboundItems` เลิกใช้แล้ว** (2569-08-18) — หน้าเบิกด่วนย้ายไปเก็บ Supabase ตาราง `outbound_requests` แทน (ดูหัวข้อ "Quick Outbound" ด้านล่าง) เพราะ localStorage ผูกกับเบราว์เซอร์เดียว ทำให้คลังสินค้า/จัดซื้อไม่เห็นข้อมูลที่สาขาลง

- **Load:** `loadCartFromStorage()` / `loadHistoryFromStorage()` (ผ่าน `priceCartStorage.ts`) — called as `useState` initializer (runs once on mount) และ normalize คีย์เป็น `${sku}-${unit}` เสมอ
- **Save:** `useLayoutEffect` on each state change → `writeStoredProductMap(...)` (ลบคีย์ออกเมื่อว่าง ไม่ทิ้ง `'[]'` และครอบ `try/catch`) + ซิงค์ข้ามแท็บด้วย `window.addEventListener('storage', ...)`
- **Clear:** `removeProduct` ลบทั้ง `cartItems` และ `scannedHistory`; `clearCart` removes `cartItems`; `clearAll` removes both `cartItems` + `scannedHistory`.
- **Serialize:** Map ↔ `Array.from(map.entries())` / `new Map(entries)` — JSON cannot stringify Map directly.

> `cartItems` อาจโตถึง ~1,300 entries (~160 KB) หลังใช้ "เลือกตามหมวด" + "เลือกทั้งหมด" — ยังต่ำกว่า quota แต่ `JSON.stringify` รันทุกครั้งที่ตะกร้าเปลี่ยน (~5-15 ms)

## Scanner Workflow

- `scannedHistory: Map<string, Product>` — accumulates barcode-scanned products across searches, **persisted to localStorage**
- `lastAutoAddedBarcode: useRef<string>` — prevents double auto-add
- `visibleProducts` = merge of scannedHistory + filteredProducts (deduplicated by sku-unit key)
- `removeProduct` removes the item from both `selectedProducts` and `scannedHistory` (preventing deleted items from reappearing after F5 refresh); `clearAll` resets both and removes their localStorage entries

## Quick Outbound (หน้าเบิกด่วน)

เก็บลง Supabase ตาราง **`outbound_requests`** (ไม่ใช่ localStorage แล้ว — แก้บั๊ก 2569-08-18 ที่คลังสินค้า/จัดซื้อไม่เห็นข้อมูลที่สาขาลง เพราะของเดิมเก็บแค่ในเบราว์เซอร์ของสาขาเอง) sync ข้ามโปรไฟล์ด้วย Supabase Realtime (`postgres_changes`) + fallback polling ทุก 30 วิ + refetch ตอน window focus/visible — pattern เดียวกับที่ระบบแจ้งเตือน Sale Support ใช้

**3 โปรไฟล์ 3 สิทธิ์ต่างกัน** (`isWarehouse` / `isPurchasing` / `userBranch`):

| | สาขา | คลังสินค้า | จัดซื้อ |
|---|---|---|---|
| เห็นข้อมูล | เฉพาะสาขาตัวเอง (`.eq('branch', userBranch)`) | ทุกสาขา (สลับแท็บ) **แต่เฉพาะที่กด "บันทึกรายการ" แล้ว** (`.eq('requested', true)`) | ทุกสาขา (สลับแท็บ) — เห็นแม้ยังไม่กดส่ง |
| แก้ไข/เพิ่มแถว | ✓ (เฉพาะแถวตัวเอง) | ✓ | **✕ — ดูอย่างเดียวทั้งหมด** |
| **ลบแถว** | ✓ **เฉพาะแถวที่ยังไม่กด "บันทึกรายการ"** (`!row.requested`) | ✓ | ✕ |
| **ล้างหมด (ลบทั้งสาขา)** | ✕ — กันเบิกซ้ำ (ดูด้านล่าง) | ✓ | ✕ |
| กดปุ่ม บันทึกรายการ (ส่งขออนุมัติ) | ✓ | — | ✕ |
| กดอนุมัติ / แจ้งของหมด / ลบทิ้งถาวร / Export | — | ✓ | ✕ |

- 🚨 **สาขาลบแถวได้เฉพาะก่อนกด "บันทึกรายการ" เท่านั้น** (`ob-col-del` เช็ค `!isWarehouse && !isPurchasing && !row.requested`, แก้ 2569-08-19 — เดิมห้ามลบเด็ดขาดทุกแถวตั้งแต่ 2569-08-18) — เจตนายังเป็น**กันเบิกซ้ำ**เหมือนเดิม: แถวที่ยังไม่กดส่งคือแถวที่คลังยังไม่เคยเห็น จึงไม่มีทางเป็นแถวที่คลังจ่ายของไปแล้ว ลบได้อย่างปลอดภัย (ไม่ต้องรหัส — เรียก `removeRow` ตรงๆ เหมือนเดิมก่อนบั๊ก) ส่วนแถวที่กดส่งแล้วปุ่มลบหายไปทันที เหลือแค่**แก้ค่าในแถวเดิม** (ช่องยังแก้ได้ตราบใดที่ยังไม่อนุมัติ) หรือแจ้งคลังให้ลบให้
  - ⚠️ ปุ่ม "ล้างหมด" (ลบทั้งสาขารวดเดียว) ยังปิดสำหรับสาขาเหมือนเดิม ไม่เกี่ยวกับข้อนี้ — เพราะล้างทั้งสาขารวมแถวที่ส่งไปแล้วด้วย ตัดสินใจแยกจากปุ่มลบรายแถวไม่ได้
  - สาขายังกด "เพิ่มแถว" ได้ตามปกติ (แถวว่างที่ไม่กรอกอะไรไม่ถูกบันทึกลง DB อยู่แล้ว — ดูหัวข้อแถวร่างด้านล่าง)
- 🚨 **คลังสินค้าเห็นเฉพาะแถว `requested=true`** (`fetchRows` เพิ่ม `.eq('requested', true)` เมื่อ `isWarehouse`, 2569-08-19) — กันพนักงานคลังเห็นข้อมูลที่สาขายังพิมพ์/แก้ไขอยู่ (ผ่าน realtime) แล้วเดินไปหยิบของจากชั้นวางล่วงหน้าก่อนสาขาตัดสินใจส่งจริง (ความเสี่ยงนี้อยู่นอกแอป ปุ่มซ่อนในแอปอย่างเดียวกันไม่ได้) ไม่กรอง `isPurchasing` เพราะจัดซื้อดูอย่างเดียวไม่มีการกระทำทางกายภาพ
  - ⚠️ **คลังต้องไม่มีแถวร่าง (local-only, `persisted:false`) ในเครื่องเลยสักแถว ไม่ว่าทางไหน** — ไม่งั้นแถวว่างที่**คลังพิมพ์ได้จริง** (ช่อง SKU/Barcode/Qty เป็น `<input>` ไม่ใช่ text) จะไปโผล่ในตารางและไปบวกในตัวเลขบนแท็บสาขา (`rows.filter(row => row.branch === branch).length` ไม่แยก persisted/requested) ทำให้ดูเหมือนสาขาส่งมาทั้งที่ยังไม่ได้กด — เจอมาแล้ว 4 จุดที่ต้องกันพร้อมกัน ตกจุดไหนจุดหนึ่งบั๊กกลับมาทันที:
    1. effect เติมแถวร่างว่างเมื่อแท็บไม่มีแถวเลย — gate `isWarehouse || isPurchasing`
    2. ปุ่ม "เพิ่มแถว" ที่หัวตาราง — เดิมกันแค่ `isPurchasing` ทำให้คลังกดได้ด้วย ต้อง `!isWarehouse && !isPurchasing`
    3. ปุ่ม "ล้างหมด" (`clearAll`, เห็นเฉพาะคลัง) — เดิมลบแล้วเติมแถวร่างกลับให้ `activeBranch` เสมอ ต้องลบแล้วปล่อยว่างจริงๆ
    4. `dropRowLocally` (ใช้ตอนลบแถว) — fallback เดิม "ถ้าลบแล้วไม่เหลือแถวเลยทั้งระบบ ให้เติมร่างว่าง" ต้องข้ามการเติมนี้เมื่อ `isWarehouse`
- ⚠️ **จัดซื้อ (`isPurchasing`) ดูอย่างเดียวล้วนๆ** — ไม่มีปุ่มเพิ่มแถว/ล้างหมด/Export/อนุมัติ/ของหมด/ลบแถวเลย และช่อง SKU/Barcode/Qty/วันที่เบิกเป็นข้อความอ่านอย่างเดียว ไม่ใช่ input — ตัดสินใจร่วมกับผู้ใช้ไว้แบบนี้เพราะจัดซื้อแค่ต้องการเห็นข้อมูล ไม่ได้ทำงานฟิสิคัลกับของในคลัง (คนละ role กับสาขา/คลังสินค้า)
- พิมพ์ SKU/Barcode แล้ว blur หรือกด Enter → `lookupProduct()` query ตาราง `products` (`.or('sku.eq.x,barcode.eq.x')`) เติมชื่อ/หน่วยอัตโนมัติ ไม่เจอ → แสดง "ไม่พบสินค้า" — ค่า `notFound` ถูก **persist ลงตาราง** (ไม่ใช่แค่ state ชั่วคราว) เพื่อให้คนอื่นที่มาดูทีหลังเห็นสถานะเดิม
- **`stock_qty` (คงเหลือคลัง) ไม่เก็บในตาราง** — ดึงสดแบบ batch (`.in('sku', […])`) หลังโหลดแถวทุกครั้ง เหมือน `loadWarehouseStock()` ของเมนู BackOrder หน้า Sale Support (docs/salesupport.md) เพราะคนที่มาดูอาจไม่ใช่คนพิมพ์ SKU เอง จะไม่มีเลขคงเหลือให้เห็นถ้าไม่ดึงใหม่
- ⚠️ **SKU/Barcode/Qty เป็น uncontrolled input** (`defaultValue` + `key` ผูกกับค่าปัจจุบัน คอมมิตตอน `onBlur`/Enter) — กัน 2 ปัญหาพร้อมกัน: (1) ไม่ยิง Supabase ทุกตัวอักษรเหมือนที่เคยแก้ไว้กับ MOQ/SKU ของ Request Item (2) กัน realtime refetch จากคนอื่นมาทับค่าที่กำลังพิมพ์อยู่กลางคัน (React ไม่ remount input จนกว่า `key` จะเปลี่ยนคือคอมมิตสำเร็จแล้วเท่านั้น)
- **แถวใหม่เป็น local-only (`persisted: false`) จนกว่าจะมีการกรอกจริงครั้งแรก** ถึงจะ insert ลง Supabase (กันแถวว่างเปล่าค้างฐานข้อมูลทุกครั้งที่กดเพิ่มแถวเฉยๆ) — insert สำเร็จแล้วสลับ `id` จาก client-generated เป็นของ DB
- ปุ่ม **Outbound** ต่อแถว (สาขากด) = ส่งขออนุมัติ: ต้องมี sku+name และ qty > 0 → คลังสินค้ากด "อนุมัติ" ใส่รหัส login คลังสินค้า (`WAREHOUSE_PASSWORD` อ่านจาก `auth.ts`, ครั้งแรกครั้งเดียว — unlock ทั้ง session 🔓) → แถวเปลี่ยนเป็น ✅ อนุมัติแล้ว + timestamp พื้นเขียว แก้ไขไม่ได้ · badge หัวหน้า `.updated-badge` ขึ้น "เบิกสินค้าด่วน 🔓" ต่อท้ายเมื่อปลดล็อกแล้ว **ตอนยังล็อกไม่มีไอคอน** (เอา 🔐 ออก 2569-10-13 ตามคำสั่งผู้ใช้ — 🔐 ที่หัว modal ใส่รหัสผ่านยังอยู่)
- ⚠️ ตารางนี้เป็น `table-layout: fixed` — เพิ่มปุ่ม/ข้อความในเซลล์ไหนต้องขยาย `width` คอลัมน์นั้นด้วยเสมอ **อ่านหัวข้อ "UI — Table Layout" ก่อนแตะโครงตาราง** (ปุ่มถังขยะเคยหายไปทั้งที่โค้ดถูกเพราะข้อนี้)
- **แยกปุ่มตาม "ประเภทของการกระทำ" ไม่ใช่ตามความสะดวก** (แก้ 2569-08-18 เพราะพนักงานสับสน):
  - คอลัมน์ **Outbound** = *ตัดสินใจต่อคำขอของสาขา* → คลังสินค้าเห็นปุ่ม **[อนุมัติ]** กับ **[ของหมด]** วางคู่กัน (`.outbound-action-group`) ทรงตราประทับขอบประเหมือนกันแต่คนละสี (ฟ้า/แดง) · แจ้งของหมดแล้วขึ้นตราประทับ + ลิงก์เล็ก "ยกเลิกสถานะนี้"
  - คอลัมน์ **ท้ายแถว** = *จัดการแถว* → มีปุ่มเดียวคือ **ถังขยะ = ลบ** เหมือนกันทั้งสาขาและคลังสินค้า
  - 🚨 **ห้ามเอา `✕` กลับมาสื่อความหมายอื่นนอกจาก "ลบ" อีก** — ของเดิมสาขา `✕` = ลบแถว แต่คลังสินค้า `✕` = ของหมด (สัญลักษณ์เดียวกันคนละความหมายแล้วแต่ว่าใครล็อกอิน) พอวางติดกับถังขยะยิ่งแยกไม่ออกว่าอันไหนลบจริง
- ปุ่มลบ (ฝั่งคลังสินค้า) **ต้องใส่รหัสคลังสินค้าทุกครั้ง ไม่ใช้ shortcut `unlocked` ของ session เหมือนปุ่มอนุมัติ** เพราะลบแล้วกู้คืนไม่ได้ · **ลบได้แม้แถวจะ `approved` แล้ว** (2569-08-18 — เดิมห้ามลบแถวอนุมัติแล้ว ผู้ใช้ขอกลับกฎ ด่านกันพลาดที่เหลือคือรหัสผ่านทุกครั้ง ไม่มี guard สถานะแถวอีก) · `pwAction` state เป็นตัวบอก modal ว่าจะ approve หรือ delete — **ต้อง set ก่อน `setPwRowId` เสมอทั้ง 2 จุดเรียก** ไม่งั้นค่าค้างจากการกดครั้งก่อนจะทำผิด action
- `clearAll` มี `window.confirm` ก่อนล้าง — **ล้างเฉพาะแถวของสาขาที่กำลังดูอยู่ (`activeBranch`) เท่านั้น** ⚠️ ห้ามล้างทุกสาขาทีเดียว (คลังสินค้าเห็นได้หลายสาขาผ่านแท็บ ถ้าล้างแบบเดิมที่ล้างทั้ง state จะลบของสาขาอื่นที่ไม่ได้กำลังดูไปด้วย — คนละพฤติกรรมกับตอนเก็บ localStorage ที่แต่ละเบราว์เซอร์เห็นแค่สาขาตัวเองอยู่แล้ว)
- ปุ่ม เพิ่มแถว / ล้างทั้งหมด (`.outbound-3d-btn`) และ Outbound (`.outbound-approve-btn`) ใช้สไตล์ **Luxe Double Border** โทนฟ้า: พื้นขาว ขอบ `#4891db` 2 ชั้น (border + outline) → hover พื้น `#2d6cad` ตัวอักษรขาว
- สร้างตารางด้วย `outbound-setup.sql` — ต้องรันก่อน deploy เสมอ ไม่งั้น insert/select พังทันที (ตารางไม่มีอยู่จริง)

## UI — Theme

- **โทนสีหลักเปลี่ยนจากทองเป็นฟ้าแล้ว**: hero header พื้น `#4891db` + คลื่น SVG ด้านล่าง, น้ำเงินเข้ม `#2d6cad`, ฟ้าอ่อน `#eaf3fc`
- โลโก้ทุกหน้าใช้ `<AnimatedLogoText text="..." />` (font Lilita One) — ตัวอักษรทยอย blur-in ทีละตัว
- ปุ่มนำทางระหว่างหน้า: `.page-nav-card` การ์ดโปร่งขาว 72×66px มีไอคอน+ป้ายชื่อ อยู่ใน hero ของทุกหน้า (8 ปุ่ม: ป้ายราคา / ฉลากยา / สต๊อค / ประวัติ / เบิกด่วน / ซัพพอร์ต / เอกสารค้าง / โปรโมชั่น) — หน้าปัจจุบันใส่ `.page-nav-card--active`
- **ไอคอนปุ่มนำทางเป็น inline SVG แบบเส้น ไม่ใช่ emoji แล้ว** (2026-07-28, ดีไซน์ "Line Regular" จาก `public/nav-icon-designs.html`) — `PAGE_NAV[].icon` เป็น `ReactNode` (JSX `<svg>`) ไม่ใช่ string · สไตล์คุมจาก `.page-nav-icon svg` ใน App.css: `stroke: currentColor` + `stroke-width: 1.75` + 21×21px → **ไอคอนเปลี่ยนสีตามปุ่มเอง** (ขาวบนพื้นฟ้า → `#2d6cad` ตอน hover/active) ไม่ต้องเขียน CSS แยกต่อสถานะ
- 🛒 **ข้อยกเว้นเดียว: ปุ่ม Promotion ใช้ไอคอนฟอนต์ Material Symbols Outlined `add_shopping_cart` ไม่ใช่ SVG** (ผู้ใช้เลือกเอง 2026-12-03 แทนรูปเหรียญ %) — `IconPromotion` ใน `pageAccess.tsx` = `<span className="material-symbols-outlined" aria-hidden="true">add_shopping_cart</span>` · ต้องมี 3 ชิ้นพร้อมกัน ขาดชิ้นไหนไอคอนพัง: (1) `<link>` ฟอนต์ใน `index.html` (2) ชื่อ `add_shopping_cart` ใน `icon_names` ของ link นั้น — ฟอนต์นี้เป็น **subset มีแค่กลิฟที่ระบุ** จะเปลี่ยน/เพิ่มไอคอนต้องเพิ่มชื่อใน `icon_names` (คั่นคอมมา เรียงตามตัวอักษร) ไม่งั้นกลิฟนั้นแสดงเป็นข้อความดิบ (3) class `.material-symbols-outlined` ใน `App.css` — Google ส่งมาเฉพาะ `@font-face` class ต้องเขียนเอง และ `font-feature-settings: 'liga'` คือตัวแปลงข้อความเป็นรูป ห้ามเอาออก · `.page-nav-icon .material-symbols-outlined` ล็อกกรอบ 21×21 + `overflow: hidden` กันเลย์เอาต์พังเมื่อฟอนต์โหลดไม่ได้ (เห็นข้อความดิบ) · สีใช้ `currentColor` เปลี่ยนตามสถานะปุ่มเหมือน SVG · เทส `heroLinks.test.mjs` เทียบ markup ที่ render จริงว่าไอคอน 8 ปุ่มไม่ซ้ำ (span ผ่านได้) · `promotionPrint.ts` คัดลอก `<link>` Google Fonts ทั้งหมดไปหน้าต่างพิมพ์ จึงรวม link นี้ไปด้วย (ไม่มีผล: ฟอนต์ไม่ถูกดาวน์โหลดถ้าหน้าต่างพิมพ์ไม่ได้ใช้กลิฟ)
- ~~ไอคอนชุดเดียวกันถูกใช้ซ้ำใน modal ตั้งค่าเปิด/ปิดหน้า (`.page-toggle-icon svg`)~~ — modal นั้นถูกถอดออก 2569-09-25 ไอคอน `PAGE_NAV[].icon` เหลือใช้ที่ปุ่มนำทางจุดเดียว
- เปลี่ยนหน้า → panel เล่นอนิเมชั่น fadeIn
- **สีทองถูกยกเลิกทั้งหมดแล้ว** (2026-07-28) — ไม่มี `#d4af37` / `#f2d98d` เหลือใน `App.css` แล้ว ปุ่มหลักหน้าป้ายราคา (`.btn-premium`, `.btn-outline`, `.btn-cart-toggle`) เปลี่ยนจาก Neon Gold เป็น **Neon Blue**: `linear-gradient(135deg, #2d6cad, #4891db)` ขอบ `#a9d0f5` ตัวอักษรขาว hover เรืองแสง `rgba(72,145,219,...)`
- พาเลตต์มาตรฐาน: ฟ้าหลัก `#4891db` · น้ำเงินเข้ม `#2d6cad` · ฟ้าอ่อน (พื้นแถวที่เลือก/badge) `#eaf3fc` · ขอบอ่อน `#b8d3ee` / `#cfe0f2` · ขอบสว่างบนพื้นเข้ม `#a9d0f5`
- ⚠️ ไฟล์ที่ยัง**มีสีทองอยู่โดยตั้งใจ** (ไม่ได้ import เข้าแอป ไม่ต้องแก้): `App.backup.20260507_110405.css`, `design-template.css`, `animation-preview.html`, `README.md`, `QUICKSTART.md`

## UI — Live Preview Cards

Two separate `.live-preview-panel` blocks, each rendered **conditionally**:
1. **ป้ายราคา** — shows only when `previewPriceProduct != null` (click 🔍 in ปริ้นป้ายราคา column)
2. **ป้ายบาร์โค้ด** — shows only when `previewBarcodeProduct != null` (click 🔍 in ปริ้นป้ายบาร์โค้ด column)

Each panel has a close (✕) button and includes product name in subheader.

## UI — Table Layout ⚠️ (บทเรียนจากบั๊กจริง 2569-08-18)

**ตารางหลัก 4 หน้าเป็น `table-layout: fixed`** — ป้ายราคา / เช็คสต๊อค / ประวัติลูกค้า / เบิกด่วน ทั้งหมดใช้ class `.product-table` ซึ่งตั้ง `table-layout: fixed` ไว้ที่ [App.css](App.css) (`.stock-table` ตั้งซ้ำอีกชั้น) · **ยกเว้น `.ss-table` ของหน้า Sale Support ที่เป็น auto ปกติ**

ผลที่ตามมา — `width: %` ที่ประกาศต่อคอลัมน์เป็น **ค่าบังคับ ไม่ขยายตามเนื้อหา**:
- เพิ่มปุ่ม/ข้อความในเซลล์ไหน **ต้องขยาย `width` ของคอลัมน์นั้นด้วยเสมอ** แล้วหั่นจากคอลัมน์อื่นให้ผลรวมเท่าเดิม
- เนื้อหาที่ล้นจะถูก `overflow: auto` ของ wrapper ตัดหาย **ทั้งที่ element อยู่ใน DOM ครบและ CSS ถูกต้องทุกบรรทัด** → เปิด DevTools เห็น element แต่ตาไม่เห็น
- `white-space: nowrap` **ไม่ช่วย** ให้คอลัมน์ขยาย (ต่างจาก auto layout ที่ browser จะเผื่อ min-content ให้)

> 🚨 **กับดักที่เคยพลาดจริง — ห้ามอนุมานซ้ำ:** ผลรวม `%` ของคอลัมน์ที่ประกาศไว้ **เกิน 100% (เช่น `.outbound-table` รวมได้ 109%) ไม่ได้แปลว่าตารางเป็น auto layout** — มันแค่เขียนไว้เกินแล้ว browser normalize ให้เอง · เคยอนุมานจากตรงนี้ว่า "ไม่ต้องแก้ความกว้างคอลัมน์" แล้วปุ่มถังขยะหน้า Outbound หายไปเลย (คอลัมน์ 3% ≈ 36px แต่ปุ่ม 2 อันต้องใช้ ~54px) เสียเวลาไล่หา 3 รอบเพราะทุกอย่างที่เช็ค "ผ่าน" หมด — JS มี, CSS มี, deploy แล้ว, ข้อมูลลง DB จริง
>
> **วิธีที่ถูก: `grep -n "table-layout" App.css` แล้วไล่ดูว่า base class ของตารางนั้นตั้งอะไรไว้ ก่อนสรุปพฤติกรรม layout ทุกครั้ง**

## Price Change Notification — แจ้งเตือนราคาเปลี่ยน (หน้าป้ายราคา)

ปุ่ม **💰 ราคาเปลี่ยน N** ใน `.tagline-row` ข้าง badge Last Updated → กดเปิด drawer เห็นรายการ SKU ที่ราคาเปลี่ยน (เดิม → ใหม่) · **ทุกโปรไฟล์เห็นชุดเดียวกัน** สถานะอ่าน/ยังไม่อ่านแยกรายโปรไฟล์

- **ปุ่มแสดงตลอดเวลา** (แก้ 2569-09-15 ตามคำขอผู้ใช้ — เดิมซ่อนเมื่อ count = 0 ทำให้กดดูประวัติย้อนหลังไม่ได้เลยหลังอ่านครั้งแรก) · เลขแดง + `.price-change-badge--has-new` ขึ้นเฉพาะตอนมีของใหม่ · drawer ดึง log ทั้งหมดไม่กรองด้วย watermark ประวัติจึงแสดงครบแม้อ่านหมดแล้ว

- **ใช้ watermark ไม่ใช่ fan-out** — ต่างจาก `ss_branch_notification_events` โดยตั้งใจ: "ราคาเปลี่ยน" คือข้อเท็จจริง global ตัวเดียว ผู้รับ 6 โปรไฟล์เหมือนกันหมด · fan-out จะเขียน `แถวที่เปลี่ยน × 6` ต่อการอัปโหลด 1 ครั้ง (เปลี่ยน 500 SKU = 3,000 แถว) · watermark เขียน 500 แถว + `price_change_seen` 6 แถวตลอดกาล · unread = `count(*) where changed_at > last_seen_at`
- 🚨 **เคลียร์สถานะด้วยปุ่ม "✓ รับทราบ" ใน drawer เท่านั้น — เปิดดูเฉย ๆ ไม่เคลียร์** (แก้ 2569-09-15 ตามคำขอผู้ใช้) · **ต่างจาก `openNotificationHistory` ของ SaleSupport ที่ mark-read ตอนเปิด drawer เลย** เพราะปลายทางที่นี่คือ "ปริ้นป้ายใหม่" ไม่ใช่ "รับรู้ข่าว" — เปิดดูแล้วยังไม่ได้ปริ้น สถานะต้องค้างเตือนต่อ ไม่งั้นพนักงานเผลอเปิดทีเดียวแล้วลืมปริ้นทั้งรอบ
- ⚠️ **ไม่เคลียร์แจ้งเตือนเมื่อกดพิมพ์** — ผู้ใช้อาจพิมพ์แค่บางรายการ/บางรอบ หรือยกเลิกหน้าต่างพิมพ์ · ให้คนยืนยันเองผ่าน `window.confirm`
- การ์ดแต่ละรอบมี **🖨️ พิมพ์ SKU ทั้งหมด** → พิมพ์ป้ายราคาเดิม รายการละ 1 ป้าย โดยไม่แก้ตะกร้า · `priceChangePrint.ts` โหลด batch ที่เลือกใหม่แบบแบ่งหน้าให้ครบ (ไม่ใช้ชุดประวัติที่มีเพดาน 2,000 แถว) แล้วดึง **ราคาปัจจุบัน** จาก `products` ด้วย **barcode** เพื่อไม่ยุบหน่วยต่างกันของ SKU เดียวกัน และไม่พิมพ์ราคาเก่าเมื่อเลือกประวัติย้อนหลัง · ถ้าโหลดไม่ครบ/ไม่พบสินค้าปัจจุบัน/ราคาไม่ถูกต้อง จะแจ้งข้อผิดพลาดแทนการพิมพ์บางส่วน · เทส `npm run test:price-change-print`
- realtime subscribe **`price_change_seen` (ตารางสรุป) ไม่ใช่ `price_change_log`** — log มีได้ทีละหลายร้อยแถว จะกลายเป็น realtime หลายร้อยข้อความรวด (บทเรียนเดียวกับปุ่ม 🔔 อัพเดท ของคลัง)
- `PageNotificationContext` มี `pricetag` แล้ว → ปุ่มนำทาง Price มีจุดแดงอัตโนมัติ (ซ่อนเองตอนอยู่หน้านั้นเพราะ `p.id !== current` ใน `pageAccess.tsx`)
- drawer reuse CSS ชุด `.ss-notification-*` ทั้งหมด (global อยู่แล้ว) · ของใหม่มีแค่ `.price-change-badge` / `.price-change-rows` / `.price-change-arrow`
- ⚠️ **ปุ่มต้องอยู่ใน `.tagline-row` ห้ามย้ายไป toolbar ของ `.selected-table-header`** — toolbar นั้นถูกครอบด้วย `{profileBranch && ...}` จัดซื้อกับคลังสินค้า (2 ใน 6 ผู้รับ) จะไม่เห็นเลย
- ⚠️ **ห้ามใช้ `.ss-notification-history-btn` ตรงนี้** — พื้นขาว/ตัวอักษรน้ำเงิน ออกแบบมาสำหรับแผง SaleSupport พื้นอ่อน แต่ `.tagline-row` อยู่บน hero น้ำเงิน ต้องต่อยอดจาก `.updated-badge`
- 🚨 **ฝั่ง DB ต้องเพิ่ม `perform public.log_price_changes();` ใน `swap_products_from_import()` ด้วยมือ** ก่อน `delete from products` — วางหลัง delete = log ว่างตลอดกาลแบบไม่มี error · re-run `products-import-swap.sql` จาก repo บอทจะลบบรรทัดนี้ทิ้ง · รายละเอียดที่ [`docs/database.md`](docs/database.md)

## UI — Misc

- Last Updated badge อ่าน `max(updated_at)` จากตาราง `products` (no version badge) — **Admin panel + ปุ่ม 💻 ถูกตัดออกแล้ว 2569-09-06** · อัปโหลด R05.106 CSV ด่วนใน modal ⚙️ Admin ถูกเอาออกแล้วเช่นกัน (2026-12-07) เพื่อกัน Human Error (ให้ Price Agent อ่าน MSSQL เท่านั้น)
- หัวตารางป้ายราคามี 4 ปุ่ม เรียงซ้าย→ขวา: `เลือกตามหมวด │ รายการที่เลือก │ เลือกทั้งหมด │ ลบทั้งหมด` — 2 dropdown (หมวด / ตะกร้า) เปิดพร้อมกันไม่ได้
- **จุดอัปโหลดในหน้า Price เหลือ 1 จุด**: เมนูเลือกตามหมวด → `📁 อัปโหลด Location → <สาขา>` (XLSX, upsert + sweep, `locationStatus`, ไม่ต้องใส่รหัส) · ปุ่มบอกชื่อไฟล์ที่ต้องเลือกบนตัวปุ่ม เพราะรับไฟล์ชื่ออะไรก็ได้ ตัวตัดสินคือหัวคอลัมน์ (ส่วน `⚙️ Admin → 📤 Upload R05.106` เอาออกแล้ว 2026-12-07)
- ชุดกันพลาดของอัปโหลด Location: **เช็คหัวคอลัมน์ก่อนแตะ DB → confirm บอก `เดิม N → ใหม่ M` → เตือน 🚨 ถ้าไฟล์หดเกิน 20% → reset input ใน `finally`**
- กล่อง `locationStatus` ต้องมี `whiteSpace: 'pre-line'` — ข้อความ error หัวคอลัมน์เป็นหลายบรรทัด

## Sale Support (หน้าซัพพอร์ต)

ศูนย์รวมงานซัพพอร์ตการขาย — sidebar 6 เมนู (Order / BackOrder / Request Item / New Product / Ticket / Products) + panel ขวา (toolbar + ตาราง) ขับเคลื่อนด้วย config `MENUS` แต่ละเมนูกำหนด table/columns/roles ของตัวเอง

**ช่องค้นหา Order / BackOrder (2569-11-10):** ทุกโปรไฟล์ใช้ช่อง `🔍 ค้นหา SKU หรือชื่อสินค้า...` ใน toolbar แบบเดียวกับ Products · ค้น `sku` แบบขึ้นต้น / `product_name` แบบมีคำอยู่ส่วนใดก็ได้ ไม่สนตัวพิมพ์ใหญ่/เล็ก หน่วง 250ms และกรองที่ server ก่อน `limit 500` · `orderSearch` / `orderQuery` เก็บคำค้นแยกสองเมนูและแยกจาก Products · quote ค่าใน `.or()` เพื่อรองรับ comma/วงเล็บ/เครื่องหมายคำพูด · ใช้ร่วมกับตัวกรองสถานะ Order ได้ ตัวนับงานค้างไม่เปลี่ยนตามคำค้น · เปิดรายการจากประวัติแจ้งเตือนต้องล้างคำค้นของเมนูปลายทางทันที · คงขอบเขต `visibleBranches`: SRC/Sale Admin เห็นร่วมกัน KKL/SSS เห็นเฉพาะสาขาตัวเอง จัดซื้อกรองผู้รับ Order `PURCHASING`/`BOTH` คลังเห็นทุกใบ · รายละเอียดอยู่ใน [`docs/salesupport.md`](docs/salesupport.md)

**พฤติกรรมแยกตามโปรไฟล์** (`isPurchasing` / `isWarehouse` / `userBranch` → ยุบเป็น `currentRole`): SRC/Sale Admin เห็น Order/BackOrder ของกันและกัน · KKL/SSS เห็นเฉพาะสาขาตัวเอง · **เมนู Products สาขา (รวม Sale Admin) เห็นทุนซื้อเฉพาะสินค้า ABC = P** (2569-10-12 — ตาราง/popup/ฟอร์มแก้ไข/ข้อความแจ้งเตือน ดู `canSeeMasterCost`) · **ปุ่ม "อัปโหลด Product Master" เห็นเฉพาะจัดซื้อ** (2569-10-12 กันอัปซ้ำ — gate `isPurchasing` เดียวกับปุ่มอัปโหลด Supplier · 2569-10-29 เปลี่ยนเป็นปุ่มกระเบื้องนูนไอคอน SVG และกดแล้วขึ้น popup แจ้งนามสกุล .xlsx ก่อน → [เลือกไฟล์] ค่อยเปิดหน้าต่างเลือกไฟล์ — `onPick` ต้องเรียก `input.click()` แบบ sync · รับเฉพาะ `.xlsx`: `accept=".xlsx"` + เช็คนามสกุลใน `handleMasterFile` ก่อนอ่านไฟล์ ดู [`docs/salesupport.md`](docs/salesupport.md)) · **ตรวจหัวคอลัมน์ก่อนอ่านแถว: หัวมาตรฐานเปลี่ยน/หาย = popup ดีดไฟล์กลับ ไม่แตะ DB; มีคอลัมน์เพิ่มได้แต่ไม่นำเข้าคอลัมน์นั้น (2569-11-11)** (2569-10-29 — ดูหัวข้อ "ตรวจโครงคอลัมน์ของไฟล์" ใน docs/salesupport.md) · **ผ่านแล้วอัปโหลดต่อเนื่องในการ์ดเช็กลิสต์ `MasterUploadProgress` ใบเดียว — ไม่มีหน้าต่างสรุป/ขั้นยืนยัน/ปุ่มดาวน์โหลด Excel แล้ว (ผู้ใช้สั่งเอาออก 2569-10-29 เลือกแบบที่ 8) · ⚠️ ช่องที่ไฟล์เว้นว่างล้างค่าเดิมทันที การ์ดบอกจำนวนหลังเสร็จ · ปุ่ม [ลองอีกครั้ง] ต้องใช้ผลเทียบเดิม ห้ามเทียบใหม่ (ดู docs/salesupport.md)** · **เมนู Products ไม่มีปุ่ม ➕ New Product และไม่มีคอลัมน์ "ลบ" ทุกโปรไฟล์** (2569-10-29 ผู้ใช้สั่ง — `showDeleteCol = activeMenu !== 'products'` · แถวใหม่เข้า Product Master ได้ทางเดียวคืออัปโหลดไฟล์ Excel (จัดซื้อ) · ลบแถว Product Master จากหน้าเว็บไม่ได้อีก · ปุ่ม New Product **ซ่อนอย่างเดียว** โค้ดฟอร์ม `saveMaster`/modal ยังอยู่แต่ไม่มีใครเรียก (ผู้ใช้เลือกเก็บไว้ เปิดคืน = ใส่ปุ่มกลับ) · ไม่เกี่ยวกับเมนู New Product ใน sidebar ซึ่งยังอยู่ครบ — ดู docs/salesupport.md) · **SRC/KKL/SSS ดูอย่างเดียว — ไม่มีปุ่ม ✏️ แก้ไขใน popup Products** (2569-10-12 — `STORE_BRANCH_CODES` ไม่รวม Sale Admin · `canEditDetail`) · คลังสินค้าเห็นทุกสาขาและ popup Order เป็นฟอร์มกรอกแทนตราประทับ 3 ขั้น · จัดซื้อดูแลเฉพาะ SKU ที่ ABC=P แต่**เห็นเมนู BackOrder แล้ว** (2569-08-19 — ทุกเมนูไม่มี `roles` เหลือแล้ว) โดยแก้แถวที่มีอยู่ไม่ได้ (ไม่มีปุ่มตรา/ฟอร์ม) **ยกเว้นคอลัมน์ "เลขที่ PO" ที่จัดซื้อกรอกได้คนเดียว** (2569-09-18 — ช่องพิมพ์ในตาราง แบบเดียวกับ `sku`/`moq` ของ Request Item)

มีระบบแจ้งเตือนสองทิศทาง (แผนก↔สาขา) ผ่านตารางเหตุการณ์ `ss_branch_notification_events`, ระบบตราประทับ 3 ขั้นพร้อม toast/confirm dialog, และดีไซน์ตาราง Order แบบ Two-line Row

> **อ่าน [`docs/salesupport.md`](docs/salesupport.md) ก่อนแก้ `SaleSupportPage.tsx` เสมอ** — มี schema ตาราง SaleSupport ทั้งหมด, รายละเอียดระบบแจ้งเตือน, ดีไซน์ตาราง Order, และ hazard ที่บันทึกไว้จากบั๊กจริงที่เคยเกิด (ห้ามข้าม — มีจุดที่พังซ้ำได้ง่ายถ้าไม่รู้ guard ที่มีอยู่)

## Pending Docs — ตรวจสอบเอกสารค้าง (เพิ่ม 2569-10-27)

ใบโอนสินค้าออกระหว่างสาขาที่สาขายังไม่กด **"ส่ง"** ใน ProMaxx = รายงาน R16.150 (`d_16150_h20190121` ของ SeniorSoft) ตรงแถวที่ `CF_SYSREFERENCETRANNO` (ใบแจ้งโอน) ยังว่าง · ทุกสาขาใช้ MSSQL กลางตัวเดียว (SQL Server **Express**) สาขากดส่งปุ๊บข้อมูลเปลี่ยนทันที

**ทางเดินข้อมูล:** เปิดหน้า / กด 🔄 / กลับมาที่แท็บ → RPC `request_pending_docs_refresh` → Agent ในร้านได้ยินทาง realtime (`pending_docs_sync`) → SELECT MSSQL → เทียบลายนิ้วมือ (`snapshotHash`) กับ `data_hash` บน Supabase → **เปลี่ยน:** RPC `replace_pending_transfers` → เว็บได้ realtime แล้วโหลดตารางใหม่ (~2-3 วิ) · **เหมือนเดิม:** RPC `mark_pending_docs_unchanged` ขยับแค่ `last_checked_at` เว็บไม่โหลดตารางซ้ำ

- ปุ่มนำทาง **Pending** มีจุดแดง `.page-nav-notification-dot` เมื่อ snapshot ล่าสุดยังมีใบค้างส่ง: SRC/KKL/SSS นับเฉพาะ `from_branch` ของตัวเอง · คลังสินค้านับทุกสาขา · จัดซื้อ/Sale Admin เห็นปุ่มแบบ disabled · `App.tsx` อ่านเฉพาะจำนวนจาก `pending_transfers` (HEAD) และส่งผ่าน `PageNotificationContext.pendingdocs` ให้แถบนำทางทุกหน้า · อัปเดตเมื่อ `pending_docs_sync` เปลี่ยน/ต่อ realtime ใหม่/กลับมาที่แท็บ และอ่านซ้ำทุก 1 นาทีขณะแท็บเปิด · **ไม่เรียก RPC ขอข้อมูลสดจาก Agent** · จุดหายเมื่อจำนวนเป็นศูนย์ ไม่ใช่เมื่อเปิดอ่าน (ซ่อนจุดขณะอยู่หน้า Pending เหมือนปุ่มอื่น)

🚨 **ถาม MSSQL เฉพาะตอนมีคนเข้าหน้า Pending — ไม่มีรอบถามเอง ทั้งฝั่ง Agent และหน้าเว็บ** (ผู้ใช้สั่ง 2569-10-27: "ไม่เข้าหน้านี้ก็ไม่ต้องโหลด บางวันไม่ได้โอนเอกสารเลย") · ไม่มีใครเปิดหน้าทั้งวัน = 0 query · ประวัติ: เดิมหน้าที่เปิดค้างขอข้อมูลสดทุก 1 นาที (ป้ายหมุน+โหลดตารางทุกนาที) → รอบแรกของวันเดียวกันเปลี่ยนเป็น Agent ตรวจเองทุก 5 นาที → ผู้ใช้ขอให้ตัดรอบทิ้งทั้งหมด · **ห้ามใส่ `setInterval` ที่ทำให้ Agent ถาม MSSQL กลับมา** ไม่ว่าฝั่งไหน
- Agent เริ่มทำงาน/ต่อ realtime ติด → ไม่ถาม MSSQL เว้นแต่มีคำขอค้าง (`unansweredRequestMs` — คนเปิดหน้าตอน Agent ปิด/รีสตาร์ท) · log `💤 ยังไม่มีคำขอ` = ปกติ
- Agent อ่านแถวสถานะใน Supabase ทุก 30 วิ (`REQUEST_POLL_MS` — ไม่แตะ MSSQL) เก็บตกคำขอที่ realtime ไม่ส่งมา: หลุดชั่วคราว / firewall ร้านบล็อก websocket / `pending_docs_sync` ไม่อยู่ใน publication (SUBSCRIBED แต่ไม่มี event เลย) · อ่านไม่ได้ = **ไม่ถาม MSSQL เผื่อไว้** (ไม่งั้น Supabase ล่ม = ถาม MSSQL ทุก 30 วิ) log เฉพาะตอนสถานะเปลี่ยน
- คำขอที่จบด้วย error ไม่ถูกลองซ้ำทุก 30 วิ (`lastRequestMs` จำไว้แล้ว) — ลองใหม่เมื่อมีคนขอใหม่ หรือ Agent รีสตาร์ท (`unansweredRequestMs` ไม่นับ `last_error_at`)

- 🚨 **MSSQL ของ ProMaxx: SELECT เท่านั้น ห้ามเพิ่ม/แก้ไข/สร้างอะไรเด็ดขาด** (ผู้ใช้สั่ง — ข้อมูลต้องเปลี่ยนผ่าน ProMaxx ที่เป็น POS หลักเท่านั้น) · ไม่สร้าง view/index/procedure/ตารางพักใน MSSQL · ทุกอย่างที่ต้อง "เก็บ" อยู่ฝั่ง Supabase · `assertReadOnlySql()` ปฏิเสธ SQL ที่ไม่ใช่ SELECT คำสั่งเดียว · ตอนรันจริงใช้ login `web_readonly` (GRANT SELECT 7 ตาราง — 6 ตารางของ R16.150 + `WAREHOUSE`) — ทดสอบสิทธิ์ด้วย `fn_my_permissions` **ห้ามลองเขียนจริง** · ⚠️ **login นี้ใช้ร่วมกับ Agent Stock, Price และ Promotion ด้วย (รวม 19 ตาราง ไม่ใช่ 7)** แก้ GRANT แล้วต้องรัน query ตรวจ — [`docs/mssql-readonly-grants.md`](docs/mssql-readonly-grants.md)
- 🚨 **ห้ามให้เบราว์เซอร์ต่อ MSSQL / เปิดพอร์ต 1433 ออกอินเทอร์เน็ต / ทำ API ในร้านแล้วเปิด tunnel** — ผู้ใช้เลือกแบบ Agent ต่อออกอย่างเดียว (ไม่มีช่องเข้าร้าน) แล้ว · MSSQL แจ้งตอนข้อมูลเปลี่ยนเองไม่ได้ถ้าไม่เปิด Change Tracking/Trigger ซึ่งผิดกฎข้อบน จึงใช้วิธี "ไปถาม"
- ⚠️ **Express ใช้ทรัพยากรร่วมกับ POS ทุกสาขา** (CPU ≤ 4 core, RAM cache ~1.4 GB) — throttle ใน `request_pending_docs_refresh` คือด่านจริงด่านเดียว (anon key สาธารณะ ใครก็เรียกได้): คนสั่ง (เปิดหน้า/🔄) 10 วิ · อัตโนมัติ (`p_auto` = กลับมาที่แท็บ) ผ่านเฉพาะตอน `greatest(คำขอ, success, checked)` เก่ากว่า **2 นาที** → ไปกด "ส่ง" ใน ProMaxx แล้วกลับมาเห็นผลเอง แต่สลับหน้าต่างไปมาถี่ๆ ไม่ถามซ้ำ (มีเทสกันลดต่ำกว่า 1 นาที · ไม่นับ `last_error_at` — Agent เขียนด้วยนาฬิกาเครื่องตัวเอง) · SQL จำกัด `PENDING_TRANSFER_DAYS` (90) และกรองใน SQL เอง — รายงาน R16.150 ตัวจริงดึงใบโอนทุกใบตั้งแต่เริ่มระบบแล้วค่อยกรองใน ProMaxx ห้ามลอกไปตรงๆ
  - ⚠️ ถามแต่ละครั้งยังรัน `TRANSFER_SQL` เต็มชุด — query "ลายนิ้วมือ" ใน MSSQL แทบไม่ประหยัด เพราะส่วนที่หนักคือหาใบ TB ใน 90 วัน + `NOT EXISTS` ซึ่งต้องทำเหมือนกัน และจะเป็น SQL อีกชุดที่ผู้ใช้ต้องตรวจกับ R16.150 ใหม่ · ส่วนที่เบาลงคือจำนวนครั้ง (0 เมื่อไม่มีคนเปิด) + ฝั่ง Supabase/เว็บ (ไม่แทนที่ตาราง ไม่โหลดซ้ำ)
  - ผู้ใช้ถามเรื่องให้ MSSQL แจ้งเอง (Trigger / Change Tracking / Service Broker) แล้ว — ตอบไปว่าทุกทางต้องเขียน/ตั้งค่าในฐานข้อมูล ProMaxx (ผิดกฎ SELECT อย่างเดียว) และก็ยังต้องไปถามอยู่ดี · CDC ใช้ไม่ได้บน Express (ไม่มี SQL Server Agent)
- 🚨 **`last_success_at` = ข้อมูลเปลี่ยนล่าสุด (เว็บโหลดตารางใหม่เมื่อค่านี้ขยับ) · `last_checked_at` = ตรวจล่าสุด (= "ข้อมูล ณ")** — `mark_pending_docs_unchanged` ห้ามแตะ `last_success_at` ไม่งั้นทุกเครื่องโหลดตารางซ้ำทุกรอบเหมือนเดิม · ทั้ง 2 ค่าต้องมาจาก `now()` ของ DB ผ่าน RPC **ห้าม Agent ส่งเวลาเครื่องตัวเอง** — เว็บเทียบกับ `refresh_requested_at` (เวลา DB) นาฬิกาเครื่อง Agent ช้าไม่กี่วิ = คำขอดูเหมือนไม่เคยได้คำตอบ ป้ายค้าง "เครื่องในร้านไม่ตอบ"
- ⚠️ เทียบ hash กับ `data_hash` ใน DB ไม่ใช่ในหน่วยความจำของ Agent — รีสตาร์ท Agent ไม่ส่งชุดเดิมซ้ำ · ชุดจาก Agent รุ่นก่อน (`data_hash` null) → `mark` ตอบ false → ส่งชุดใหม่เอง · `--once` = บังคับส่งทั้งชุดเสมอ · `snapshotHash` เรียงตาม `sys_tran_no` ก่อน (ลำดับจาก SQL สลับเองได้ถ้าวันที่+เลขใบซ้ำ) · เพิ่มช่องที่หน้าเว็บแสดงใน `groupTransferRows` = อยู่ใน hash อัตโนมัติ (มีเทสไล่ทุกช่อง)
- ⚠️ **ลำดับอัปเดตที่ร้าน: รัน `pending-docs-setup.sql` ก่อน แล้วค่อยวางไฟล์ Agent ใหม่ทับที่เครื่อง Agent (ใช้ `git pull` ไม่ได้ — ดู Multi-Machine Sync)** — Agent รุ่นนี้เช็คคอลัมน์ `data_hash` ตอนเริ่ม ไม่มี = ออกพร้อมข้อความ "ยังเป็นรุ่นเก่า — รัน pending-docs-setup.sql" (.bat เปิดใหม่ทุก 10 วิ รัน SQL เสร็จทำงานต่อเอง) · SQL ใหม่ใช้กับ Agent รุ่นก่อนได้ (`p_hash` มีค่าเริ่มต้น + ลบ `replace_pending_transfers(jsonb)` ตัวเดิมทิ้ง ไม่งั้นมี 2 ตัวชื่อซ้ำ PostgREST เลือกไม่ได้) · เว็บ deploy ก่อนทั้งคู่เสมอ → อ่าน `pending_docs_sync` ด้วย `select('*')` **ห้ามเปลี่ยนเป็นรายชื่อคอลัมน์** (คอลัมน์ที่ยังไม่มี = PostgREST ปฏิเสธทั้งคำขอ ป้ายค้าง Loading)
- ⚠️ realtime publish **เฉพาะ `pending_docs_sync`** (1 แถว) ไม่ใช่ `pending_transfers` — replace ทีละหลายร้อยแถว = realtime หลายร้อยข้อความ (บทเรียนเดียวกับ `price_change_seen`)
- ⚠️ `replace_pending_transfers` แทนที่ทั้งชุดใน 1 transaction (ไม่ใช่ delete-all แล้ว insert ทีละก้อนแบบ `upload-stock.mjs`) · grant **service_role เท่านั้น** (Supabase แจก execute ให้ anon อัตโนมัติ ต้อง revoke เอง) · ชุดว่าง = ไม่มีใบค้างจริง ไม่มี guard ปฏิเสธโดยตั้งใจ (ใบที่ส่งแล้วแต่ยังโชว์ว่าค้าง หลอกผู้ใช้ร้ายกว่า)
- ⚠️ `pending_docs_sync.last_error` อ่านได้ด้วย anon (สาธารณะ) — Agent เขียนแค่ข้อความสั้นจาก `publicErrorMessage()` **ห้ามใส่ข้อความดิบของ driver** (มีชื่อเครื่อง/IP ใน LAN) รายละเอียดเต็มอยู่ใน `pending-docs-agent.log` ที่เครื่อง Agent
- ⚠️ วันที่จาก MSSQL ส่งเป็นข้อความ `CONVERT(char(10), …, 23)` — ถ้าส่งเป็น datetime ตรงๆ driver จะตีความเป็น UTC แล้ววันเลื่อน 7 ชม.
- สาขา/คลัง: `WAREHOUSE_MAP` จับคู่ด้วย**คลังต้นทาง** `SYSBRANCHID:SYSWAREHOUSEID` (ตาราง `WAREHOUSE`) = `0:0 Warehouse → คลังสินค้า` · `0:1 Front Store → SRC` · `4:0 Main KKL → KKL` · `5:0 Main SSS → SSS` · ยืนยันกับผู้ใช้ 2569-10-27
  - สาขาแยกชากค้อ (`SYSBRANCHID` 0) มี **2 คลังที่ต่างคนต่างกด "ส่ง"** → ล็อกอิน SRC เห็นเฉพาะใบที่ออกจาก Front Store · ใบของ Warehouse ขึ้นแท็บ "คลังสินค้า" · R16.150 แยก 2 คลังนี้ไม่ได้ (ดึงแค่ระดับสาขา) จึงเพิ่ม `TRANS.SYSWAREHOUSEID` / `TRANEXTRAINFO.REFTRANFERSYSWAREHOUSE` เข้า SQL เอง · คลังอยู่ที่หัวใบ (`TRANDETAILITEM` ไม่มีคอลัมน์คลัง) = 1 ใบ 1 คลัง
  - **ข้อมูลจริง 90 วัน (ตรวจ 2569-10-27): ใบโอนออกของสาขา 0 ทั้ง 645 ใบออกจาก Warehouse ไม่มีใบจาก Front Store เลย** + ผู้ใช้ยืนยัน "คลังทำทั้งหมด" → **ล็อกอิน SRC เห็นหน้านี้ว่างเป็นเรื่องปกติ ไม่ใช่บั๊ก** (แท็บ SRC ของคลัง/จัดซื้อก็เป็น 0) · เส้นทางที่มีจริงมีแค่ KKL/SSS → Warehouse กับ Warehouse → KKL/SSS · คง `0:1 → SRC` ไว้เผื่อวันหน้า Front Store โอนออกเอง · ตรวจซ้ำด้วย query เส้นทางในคู่มือขั้น 1.2
  - 🚨 **`SYSWAREHOUSEID` ซ้ำข้ามสาขา** (ทุกสาขามีคลังเลข 0) — คีย์ใน map และ `JOIN WAREHOUSE` ต้องใช้ `SYSBRANCHID` คู่กันเสมอ · JOIN ด้วยเลขคลังอย่างเดียว = แถวคูณ 6 เท่า + ได้ชื่อคลังผิด (มีเทสกันไว้) · ต้องเป็น `LEFT JOIN` ไม่งั้นใบที่ไม่มีคลังหาย จำนวนแถวไม่เท่า R16.150
  - ปลายทาง: คลังปลายทางตรง map ก่อน → ใบไม่ระบุคลังใช้ `DEST_BRANCH_FALLBACK` (สาขา 0 = คลังสินค้า ตามกฎผู้ใช้ "KKL/SSS โอนเข้า Warehouse เท่านั้น") → นอกนั้นแสดงชื่อสาขาดิบ · ใบที่โอนผิดกฎ (เช่น KKL → SSS) **แสดงตามจริง ไม่มีป้ายเตือน — ผู้ใช้เลือกเอง**
  - ชื่อคลังชุดนี้ = ชื่อในคอลัมน์ D ของไฟล์สต๊อค (`upload-stock.mjs`) · ส่วนชื่อในตาราง BRANCH เป็นภาษาไทย (`อนิน สาขาแยกชากค้อ` ฯลฯ) — เคยเดาเอาชื่อคลังไปจับกับตาราง BRANCH แล้วไม่ตรงเลยสักสาขา
  - คลังต้นทางนอก map (สาขา 1-3: Main ONN / Main WRD / Main KTK ไม่มีโปรไฟล์ในเว็บ) + สาขา 0 ที่ไม่มีเลขคลัง = **ข้ามทั้งใบ** · log ✅ บอกจำนวนที่ข้าม · กรองฝั่ง Agent ไม่ใช่ใน SQL โดยตั้งใจ — SQL ต้องเหมือนชุดที่ผู้ใช้ตรวจกับ R16.150 ใน SSMS แล้ว
  - ค่าใน map ต้องตรงกับ `Profile.branch` / `TAB_ORDER` ใน `PendingDocsPage.tsx` เป๊ะ ไม่งั้นได้ 0 แถวเงียบๆ · คลัง/สาขาใหม่ = เพิ่มใน map + `auth.ts` แล้ววางไฟล์ Agent ใหม่ทับที่เครื่อง Agent (ใช้ `git pull` ไม่ได้ — ห้ามแก้ไฟล์ในเครื่อง Agent ตรงๆ รอบหน้าที่วางไฟล์ทับจะหาย)
- ⚠️ ค่าใน `.env` ของ Agent (`MSSQL_*`, `SUPABASE_SERVICE_KEY`) **ห้ามขึ้นต้น `VITE_`** — Vite ฝังลง JS สาธารณะ · Task Scheduler ต้อง**เอาติ๊ก "Stop the task if it runs longer than 3 days" ออก** · ตั้ง Task เครื่องเดียวพอ
- ⚠️ `.bat` ใช้ `ping` หน่วงเวลา ไม่ใช้ `timeout` (ใช้ไม่ได้ตอนไม่มีหน้าจอ แล้ววนเปิดใหม่รัวๆ) และต้องเป็น CRLF (label/goto ในไฟล์ LF พังได้)
- ⚠️ `npm audit` แจ้ง high ใน `@azure/msal-node` ผ่าน `tedious` — ใช้เฉพาะล็อกอินแบบ Azure AD ซึ่ง Agent ไม่ได้ใช้ · **ห้าม `npm audit fix --force`** (อัปเกรด vite ข้าม major และไม่ได้แก้ข้อนี้)
- หน้าเว็บ: ป้าย `กำลังดึงข้อมูลล่าสุด…` **เฉพาะคำขอที่หน้านั้นทำให้เกิดจริง** (`userRequestMs` — เปิดหน้า / 🔄 / กลับมาที่แท็บแล้ว Supabase ปล่อยผ่าน) คำขอของเครื่องอื่นไม่ทำให้ป้ายกระพริบ → `ข้อมูล ณ …` (= `max(last_success_at, last_checked_at)` · ไม่มีใครเปิดหน้านานๆ เวลานี้จะเก่า = ปกติ เข้าหน้าแล้วได้ใหม่เอง · tooltip บอกเวลาที่รายการเปลี่ยนล่าสุด) · ระหว่างรอคำตอบอ่านสถานะทุก 3 วิ (`WAITING_POLL_MS` ไม่เกิน 15 วิ — เน็ตสาขาบล็อก websocket ก็ยังเห็นผลทันที) · เปิดค้างไว้เฉยๆ อ่านแค่แถวสถานะทุก 1 นาที (`STATUS_POLL_MS` — Supabase ไม่ใช่ ProMaxx · คนอื่นเปิดหน้าแล้วข้อมูลเปลี่ยน หน้านี้ก็ได้ชุดใหม่ตาม) · คำขอค้างเกิน 15 วิ (นับด้วยนาฬิกาเครื่องเอง ไม่นับใหม่ตอนคำขอซ้ำระหว่างรอ) → `⚠️ เครื่องในร้านไม่ตอบ` — รู้ได้เฉพาะตอนมีคำขอ (ไม่มีตัวจับเครื่องดับตามรอบแล้ว เพราะต้องถาม MSSQL ตามรอบ) · ค้าง ≥ 1 วันสีส้ม ≥ 3 วันสีแดง (`WARN_DAYS`/`ALERT_DAYS`) · popup ปิดด้วย ✕/Esc เท่านั้น · ตาราง `table-layout: fixed` ผลรวม `.pd-col-*` = 100%
- ยังไม่มีคอลัมน์ "หน่วย" ใน popup — R16.150 ไม่มี ต้องหาจาก `INFORMATION_SCHEMA.COLUMNS` ก่อน (คู่มือขั้นที่ 1.3)

## Stock Check — Search Behavior

- ซิงค์แบบ Pending: อ่าน MSSQL เฉพาะเมื่อเปิดหน้า/กดรีเฟรช/กลับมาแท็บที่ข้อมูลเก่ากว่า 2 นาที; เปิดค้างไม่ถามตามรอบ ใช้สูตร R01.102 ทุกประวัติ ไม่จำกัดวัน; หน่วย/ราคาใช้หน่วยฐานและ CF_PRICE ของรายงาน; เก็บยอดศูนย์/ติดลบ
- เวลา query จำกัด 60 วิ; ป้ายเว็บรอ 75 วิ ถ้าล้ม/ชุดว่างเก็บ snapshot เดิม; เหมือนเดิมขยับแค่ `last_checked_at`; เปลี่ยนใช้ RPC เดิม `replace_stock_snapshot` เทียบและเขียนเฉพาะ delta+สถานะใน transaction เดียว (ห้ามกลับไป delete-all/insert-all: เคย timeout ที่ 19,541 แถว); แถวเดิมที่ไม่เปลี่ยนรักษา id/uploaded_at; `last_error_at` ใช้เวลา DB ผ่าน RPC
- Stock Agent มี lock แบบ named pipe/abstract socket กันเปิดซ้ำในเครื่องเดียวกันข้ามโฟลเดอร์ (ไม่มี TCP/API) และ log ใส่ PID; ก่อนอัปเดตต้อง End Task/ปิด Agent รุ่นเก่าทุกตัวแล้วรัน SQL ตั้ง sync_version=2 ก่อนเปิดใหม่; ตัวใหม่ไม่เริ่ม MSSQL หาก schema ยังเป็นรุ่นเก่า
- ก่อนติดตั้ง `stock-sync-setup.sql` หน้าเว็บอ่าน Stock CSV เดิมต่อได้; Supabase mode ใหม่ต้องหยุด uploader เก่าที่เครื่องจริงด้วย (แค่แก้ repo ไม่หยุด Task รุ่นเก่าที่กำลังรัน)
- Search-first: ไม่โหลดข้อมูลทั้งหมดตอน mount — query Supabase เมื่อพิมพ์เท่านั้น
- Numeric input → `sku ILIKE 'term%'` (prefix match — ขึ้นต้นด้วย)
- Text input → `name ILIKE '%term%'` (contains)
- Filter by branch ผ่าน `.eq('branch', activeTab)`
- Limit 300 รายการต่อการค้นหา
- Tabs (คลังสินค้า / SRC / KKL / SSS) ซ่อนก่อนค้นหา แสดงหลังจาก `searched = true`
- จำนวน/ราคา แสดงโดยตัด decimal: `Math.floor(Number(value))`
- ราคาต่อหน่วยใช้ `.toLocaleString()` เพิ่ม comma

## Page Navigation

- ปุ่มนำทางทุกหน้าใช้ component กลาง `<PageNavRow current=... handlers=... />` จาก `pageAccess.tsx` (เดิม hardcode 6 ปุ่ม `.page-nav-card` ซ้ำทุกไฟล์ — ย้ายมารวมที่ `PAGE_NAV` config)
- หน้าเดิมรับ props ครบชุด: `onGoPriceTag`, `onGoDrugLabel`, `onGoStockCheck`, `onGoCustomerHistory`, `onGoOutbound`, `onGoSaleSupport`, `onGoPendingDocs`, `onGoPromotion` → ประกอบเป็น object `handlers` ส่งให้ `PageNavRow`; `EditPricePage` รับ `handlers: NavHandlers` จาก App โดยตรง
- `PageId` union + `currentPage` type import จาก `pageAccess.tsx` (ไม่ inline ใน App.tsx แล้ว)
- เพิ่มหน้าทั่วไป: เพิ่มใน `PageId` union + `PAGE_NAV` array (`pageAccess.tsx` — `icon` ต้องเป็น JSX `<svg>` ห่อด้วย `<Svg>` helper ไม่ใช่ emoji — ข้อยกเว้นเดียวคือ Promotion ที่ใช้ฟอนต์ไอคอน ดูหัวข้อ UI — Theme), เพิ่ม prop `onGoXxx` + ส่งใน `handlers` ทุกหน้า, เพิ่ม row ใน `app_page_settings` (SQL), และเพิ่มการ render หน้าใน `App.tsx`
- **ปุ่มลิงก์ฟอร์มภายนอกบน Hero (เพิ่ม 2569-11-23):** 2 ปุ่มกลมมุมซ้ายบนของ Hero ทุกหน้า (**ตั้งแต่ 2026-12-08 มีปุ่มที่ 3 "ตารางรอบรถ" ในราง/แถวเดียวกัน** — เป็น `<button>` เปิดหน้าต่างปฏิทิน ไม่ใช่ลิงก์ภายนอก ใช้ class `hero-link` เดียวกัน · ดู "Key files — ตารางจัดสินค้า + รอบรถกลับ" และ [`docs/return-round.md`](docs/return-round.md) · `heroLinks.test.mjs` ยังนับ `<a>` ได้ 2 ตัวพอดี) — **แบบฟอร์มขอคืนเงิน** ([Refund_Request_Form](https://it-anin.github.io/Refund_Request_Form/)) และ **แบบฟอร์มขออนุมัติขนส่ง** ([transport_request_form](https://it-anin.github.io/transport_request_form/)) · ดีไซน์ "Expanding Rail" แบบที่ 9 จาก `public/hero-link-btn-designs.html` (ปกติวงกลมไอคอน 40px ชี้เมาส์/โฟกัสคีย์บอร์ดแล้วขยายโชว์ชื่อ) · **แก้ชื่อ/URL/เพิ่มลิงก์ที่ `EXTERNAL_LINKS` ใน `pageAccess.tsx` ที่เดียว** · ทุกโปรไฟล์เห็นเหมือนกัน ไม่ผูกกับ `PAGE_NAV`/`app_page_settings`/`effectiveVisibility` · เทส `npm run test:hero-links`
  - 🚨 **ตัวปุ่มถูกส่งไปวางเป็นลูกตรงของ `.hero-header` ด้วย portal จาก `PageNavRow`** (callback ref + `closest('.hero-header')`) ไม่ได้อยู่ใน `.hero-content` — เพราะ `.hero-content` กว้างแค่ 900px และเป็น `position: relative` ถ้าวาง `absolute` ตรงนั้นปุ่มจะไปอยู่มุมกล่อง 900px กลางจอ (จอ 1920 ปุ่มจะห่างมุมจอเกือบ 500px) · **ห้ามย้ายกลับเข้าไปใน `.hero-content` และห้ามเปลี่ยนเป็น `position: fixed`** (จะลอยทับตารางตอนเลื่อนหน้า) · ใช้ callback ref ไม่ใช่ `useLayoutEffect` เพื่อไม่กระพริบและไม่เตือนตอน SSR
  - ⚠️ ความกว้างตอนขยายไม่ fix เป็น px — ใช้ grid `0fr → 1fr` ให้พอดีข้อความเอง (ชื่อไทยกว้างต่างกันตามฟอนต์ของแต่ละเครื่อง) · `.hero-link` ต้องมี `min-width: 40px` ไม่งั้นจอ DPR 1 ปัดขอบ 1.5px เป็น 1px แล้วปุ่มเป็นวงรี 39×40 · มือถือ (≤768px) เรียงแนวนอนและไม่ขยายชื่อ (ไม่มี hover) ชื่อเต็มอยู่ใน `title`/`aria-label` · ใช้ `<a target="_blank" rel="noopener noreferrer">` ห้ามเอา `rel` ออก
  - ตรวจจริงด้วย Chromium ทุกหน้า (7 หน้า + Edit Price ของจัดซื้อ) ที่จอ 1920/1280/768/390px: ปุ่มเดียวต่อหน้า ไม่ค้างซ้อนตอนสลับหน้า ไม่ชนแถบผู้ใช้ · ที่ 390px หน้าเลื่อนแนวนอนได้ซึ่ง**มีอยู่ก่อนแล้ว** (แถวเมนู 7 ปุ่มกว้างเกินจอ) ไม่ใช่จากปุ่มนี้
  - ⚠️ **เมื่อเพิ่มปุ่มที่ 3 (2026-12-08):** `button.hero-link` ต้องมีกฎรีเซ็ต (margin/padding 0, `font: inherit`, `appearance: none`) เพราะ `<button>` มีสไตล์ UA ที่ `<a>` ไม่มี · ที่มือถือ ≤ 480px แถบผู้ใช้ `.app-userbar` (fixed) เคยทับปุ่มที่ 3 (วัดด้วย Chromium จำลอง — รหัส WAREHOUSE ที่จอ ≤ 375px และ Sale Admin ที่จอ ≤ 390px ทับกันอยู่ก่อนแล้วแม้ยังไม่มีปุ่มที่ 3 · ยังไม่ได้ตรวจบนมือถือจริง) จึงเพิ่มกฎย่อแถบผู้ใช้ใน `App.css` ภายใต้ `@media (max-width: 480px)` — ปุ่ม "ออกจากระบบ" เหลือไอคอนอย่างเดียว (ยังมี `aria-label`/ชื่อที่เข้าถึงได้ "ออกจากระบบ") · **เพิ่ม/ลบปุ่มบนราง Hero ต้องคำนวณตัวเลข `168px` ใหม่** (12 + ความกว้างราง 148 + 8) ไม่งั้นแถบผู้ใช้ทับปุ่มอีก
- **Edit Price เป็นข้อยกเว้น:** มี `PageId = 'editprice'` แต่ไม่เพิ่มใน `PAGE_NAV` หรือ `app_page_settings` ใช้ `PurchasingNavigationContext` แทนช่อง Label เฉพาะจัดซื้อ `NavHandlers` ไม่รวม `editprice`; อย่าเพิ่ม prop `onGoEditPrice` ให้ทุกหน้าหรือเพิ่มปุ่มซ้ำ

## Page Visibility — สิทธิ์ปุ่มนำทางและค่าตั้งค่ากลาง

สิทธิ์ที่ผู้ใช้กำหนดเฉพาะรหัส (ใช้แทนค่ากลางเดิมสำหรับ 5 รหัสนี้):

| รหัส | ปุ่มที่เปิดใช้งาน | ปุ่มที่แสดงแบบ disabled 01 |
|---|---|---|
| SRC / KKL / SSS | Price / Label / Stock / Customer / Outbound / Support / Pending / Promotion | ไม่มี |
| WAREHOUSE (คลังสินค้า) | Price / Stock / Outbound / Support / Pending / Promotion | Label / Customer |
| PURCHASING (จัดซื้อ) | Price / Edit Price / Stock / Support / Promotion | Customer / Pending / Outbound |

เพิ่ม 2569-11-10: `PURCHASING` เห็น **Edit Price** แทน Label ในช่องเดิม เปิดหน้า `editprice` ได้โดยเฉพาะรหัสนี้ผ่าน `PurchasingNavigationContext` + `effectiveVisibility` รหัสอื่นคงปุ่มและสิทธิ์ Label เดิม ไม่เพิ่มแถวใน `app_page_settings` เพราะเป็นสิทธิ์เฉพาะรหัสและประมวลผลไฟล์บนเครื่อง รายละเอียด: [`docs/edit-price.md`](docs/edit-price.md)

- `effectiveVisibility` ใน `App.tsx` เป็นเงื่อนไขกลางสำหรับทั้งปุ่มและหน้าที่ render · หากสลับโปรไฟล์แล้วหน้าที่ค้างอยู่ไม่อนุญาต จะใช้หน้าแรกที่เปิดได้ทันที โดยไม่ mount หน้าที่ถูกปิดก่อน
- **Sale Admin คงเงื่อนไขเดิม:** Pending ปิด และเมนูอื่นอิง `app_page_settings` เพราะผู้ใช้ยังไม่ได้ขอเปลี่ยนสิทธิ์รหัสนี้

- 🔧 **หน้าจอสลับเปิด/ปิดถูกถอดออกแล้ว (2569-09-25 ตามคำขอผู้ใช้)** และเอาส่วน `📤 Upload R05.106` CSV ด้วยมือออกแล้ว (2026-12-07) — ปัจจุบัน modal ปุ่มเฟือง ⚙️ เหลือเฉพาะปุ่มดึงข้อมูลผ่าน Agent ("ดึงข้อมูลล่าสุด" ของ Price และ "อัปเดตข้อมูลโปรโมชั่น" ของ Promotion) · ตอนถอด ทั้ง 6 หน้าเป็น `visible=true` (เช็คจาก DB แล้ว) · หน้าที่ 7 `pendingdocs` (2569-10-27) เริ่มแบบ `visible=false` จาก `pending-docs-setup.sql` — เปิดหลัง Agent ในร้านใช้ได้จริง · ระบบ**ยังอ่าน**ค่าจากตารางตามเดิม เปลี่ยนค่าต้องใช้ SQL เช่น `update app_page_settings set visible = false, updated_at = now() where page_id = 'outbound';` · โค้ดหน้าจอเดิม (`togglePageVisible` + CSS `.page-toggle-*`) ดูได้จาก git history
- เก็บสถานะใน Supabase ตาราง **`app_page_settings`** (`page_id` pk, `visible` bool) — ซิงค์ทุกเครื่อง · สร้างด้วย `page-settings-setup.sql`
- `App.tsx`: fetch ตอน mount → `pageVisibility` state เป็นค่าพื้นฐานของรหัสที่ยังไม่ได้กำหนดสิทธิ์เฉพาะ → รวมสิทธิ์ใน `effectiveVisibility` → `PageVisibilityContext.Provider` ครอบทั้งแอป (เว็บอ่านอย่างเดียว ไม่มีจุดเขียนตารางนี้แล้ว)
- `PageNavRow` อ่าน `usePageVisibility()` → **แสดงปุ่มครบทุกเมนู** · หน้าที่ `visible=false` ใช้ native `disabled` + `.page-nav-card--disabled` แบบ **01 จางแบบเรียบ** จาก `public/nav-disabled-designs.html` (`opacity: .34`) กด/โฟกัสไม่ได้ และไม่เปลี่ยนสีหรือยกตัวเมื่อ hover · ไม่แสดงจุดแจ้งเตือนบนปุ่ม disabled
- หน้าปัจจุบันถูกปิดตอนโหลด → เด้งไปหน้าแรกที่เปิดอยู่
- **fail-safe**: โหลดจาก Supabase ไม่ได้ → ใช้ `DEFAULT_VISIBILITY` เป็นค่าพื้นฐาน โดยยังบังคับสิทธิ์เฉพาะของโปรไฟล์ตามตารางข้างบน
- ⚠️ ต้องรัน `page-settings-setup.sql` เพื่อใช้ค่าตั้งค่ากลางใน Supabase · การอ่านค่ากลางไม่สำเร็จไม่ทำให้ Label/Customer ของคลังสินค้า หรือ Label/Customer/Pending/Outbound ของจัดซื้อเปิดกลับมา

## Backup Files

- `App.backup.20260507_110405.tsx` and `App.backup.20260507_110405.css` — `tsconfig.json` ตั้ง `exclude: ["*.backup.*"]` ไว้ ไฟล์พวกนี้จึงไม่ถูก compile (⚠️ ตัวสำรองยัง `import Papa from 'papaparse'` อยู่ ทั้งที่ dependency ถูกถอดออกแล้ว 2569-09-06 — ถ้าจะกู้ไฟล์นี้กลับมาใช้ต้อง `npm i papaparse` ก่อน)
