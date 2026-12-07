# Agent: โครงสร้างและการทำงาน (รูปแบบอ้างอิงสำหรับโปรเจ็กต์อื่น)

> **ปรับปรุงล่าสุด:** 2026-12-07 (ค.ศ.) · อ้างอิงโค้ดของโปรเจ็กต์ `anin_sale_support` ณ วันที่นี้
> **ควรรู้ก่อนใช้:** โค้ดในเอกสารเป็นส่วนที่ตัดมาจากไฟล์จริง · SQL ในภาคผนวก ก ทดสอบแล้วบน PGlite (Postgres จำลองในเครื่อง) แต่ **ยังไม่ได้ทดสอบบน Supabase จริง** · ก่อนนำไปใช้ในโปรเจ็กต์อื่นต้องตรวจสิทธิ์และทดสอบในสภาพแวดล้อมของตัวเอง
> **ถ้าจะให้ AI สร้าง Agent ใหม่:** อ่านหัวข้อ 1, 4, 5, 6, 7, 9, 11, 15 และ 16 ก่อน หัวข้ออื่นเป็นเหตุผลและทางเลือก

## สารบัญ

1. Agent คืออะไร
2. ทำไมต้องออกแบบแบบนี้
3. ส่วนประกอบและแผนผังไฟล์
4. รูปแบบการเรียกใช้ 3 แบบ
5. ลำดับการทำงานหนึ่งรอบ
6. โครงสร้างภายในไฟล์ Agent
7. ฝั่ง Supabase: ตาราง คำขอ และสิทธิ์
8. โหมดคำสั่ง (CLI)
9. ความปลอดภัย
10. ทางเลือกการออกแบบ (ข้อดี-ข้อเสีย)
11. บทเรียนจากบั๊กจริง
12. ติดตั้งและอัปเดตที่เครื่องหน้าร้าน (Windows)
13. การทดสอบ
14. ข้อจำกัดและช่องว่างที่ยังค้าง
15. Checklist สร้าง Agent ตัวใหม่
16. Prompt ตัวอย่างสำหรับให้ AI
17. ศัพท์เทคนิค
- ภาคผนวก ก: SQL โครงร่างฝั่ง Supabase
- ภาคผนวก ข: สิ่งที่ทดสอบแล้ว

---

## 1. Agent คืออะไร

**Agent** ในเอกสารนี้คือโปรแกรม Node.js (ไฟล์ `.mjs`) ที่รัน **ค้างไว้ตลอดบนเครื่องที่เข้าถึงระบบเก่าได้** เช่น เครื่องในร้านที่ต่อกับฐานข้อมูลของโปรแกรมขาย หน้าที่ของมันคือเป็น "สะพาน" นำข้อมูลจากระบบเก่าขึ้นไปเก็บบน Cloud (Supabase) เพื่อให้เว็บอ่านได้

```text
ระบบเก่า (MSSQL)  --SELECT อย่างเดียว-->  Agent (เครื่องในร้าน)  --RPC ด้วย service key-->  Supabase  --อ่าน/Realtime-->  เว็บ
                                              ^                                                  |
                                              +---- ได้ยินคำขอ (Realtime + ตรวจซ้ำทุก 30 วินาที) --+
```

ทำไมต้องมีตัวกลาง:

- เว็บอยู่บนอินเทอร์เน็ต เข้าเครื่องในร้าน (เครือข่ายภายใน หรือ LAN) ไม่ได้
- ระบบเก่าไม่ควรเปิดให้คนภายนอกเข้าถึง
- ระบบเก่าเป็นระบบขาย (POS) ข้อมูลต้องอ่านอย่างเดียว ห้ามเขียน

รูปแบบนี้ยึดหลัก 4 ข้อ:

1. **ต่อออกอย่างเดียว** (outbound only): Agent เป็นฝ่ายเริ่มต่อไปหา Supabase ไม่ต้องเปิดพอร์ตให้อินเทอร์เน็ตเข้ามาที่ร้าน
2. **อ่านอย่างเดียว**: ระบบต้นทางให้ `SELECT` ได้เท่านั้น ทั้งจากสิทธิ์ของบัญชีและด่านในโค้ด
3. **ถามเมื่อมีคนต้องการ**: ไม่ถามระบบต้นทางตามเวลาถ้าไม่มีใครใช้ข้อมูล เพื่อลดภาระ
4. **ส่งเฉพาะที่เปลี่ยน**: เทียบ "ลายนิ้วมือ" (hash) ของข้อมูลก่อนเขียน

## 2. ทำไมต้องออกแบบแบบนี้

| ข้อจำกัด | การตัดสินใจ | เหตุผล |
|---|---|---|
| ฐานข้อมูลต้นทางเป็น SQL Server รุ่นฟรี (Express) ที่ใช้ร่วมกับระบบขายทุกเครื่อง | ถามเฉพาะตอนมีคนขอ และมี throttle (จำกัดความถี่) | Query ถี่ ๆ ทำให้ระบบขายช้า |
| ฐานต้นทางไม่แจ้งเองว่าข้อมูลเปลี่ยน | Agent ถามแล้วเทียบ hash | ให้ฐานแจ้งเองต้องแก้ฐานต้นทาง ซึ่งผิดกฎอ่านอย่างเดียว |
| เว็บเข้าเครื่องในร้านไม่ได้ | Agent ต่อออก + Supabase Realtime | ไม่ต้องเปิดพอร์ตหรือตั้ง VPN |
| โควตาของ Supabase (Realtime messages, Egress) | Publish Realtime เฉพาะตารางสถานะ (แถวเดียว) และส่งเฉพาะที่เปลี่ยน | ถ้า publish ตารางข้อมูลหลายพันแถว ทุกการเขียนจะสร้างข้อความ Realtime หลายพันข้อความ |
| Agent รันบนเครื่องที่ไม่มีคนนั่งดู (Task Scheduler) | เขียน log ลงไฟล์ และมี loop/supervisor เปิดใหม่เมื่อล้ม | ดูหน้าจอไม่ได้ |
| service key มีสิทธิ์เขียนทุกตาราง | ใส่ไว้ใน `.env` ของ Agent เท่านั้น ห้ามใช้ prefix `VITE_` | ค่าที่ขึ้นต้น `VITE_` ถูกฝังในไฟล์ JS ของเว็บ ใครก็เปิดอ่านได้ |

ทางเลือกที่ไม่ได้ใช้: **ให้ Supabase (หรือ Edge Function) ต่อ MSSQL ตรง ๆ** ใช้ไม่ได้เพราะ MSSQL อยู่ในวงแลนของร้าน ถ้าเปิดให้เข้าได้ก็เสี่ยงมาก

## 3. ส่วนประกอบและแผนผังไฟล์

| ส่วนประกอบ | ไฟล์ตัวอย่าง (โปรเจ็กต์นี้) | หน้าที่ |
|---|---|---|
| ค่าเชื่อมต่อและด่านอ่านอย่างเดียว (ใช้ร่วมกัน) | `mssql-readonly.mjs` | อ่าน `.env` สร้าง config และตรวจ SQL ด้วย `assertReadOnlySql()` |
| Agent แต่ละตัว | `pending-docs-agent.mjs`, `stock-agent.mjs`, `price-agent.mjs`, `promotion-agent.mjs`, `customer-agent.mjs` | มี SQL ของตัวเอง normalize hash ส่ง RPC และฟังคำขอ |
| Supervisor (รันหลายตัวในเครื่องเดียว) | `promaxx-agents.mjs` | เปิด Agent ลูกเป็น child process และเปิดใหม่ถ้าล้ม |
| Launcher ที่ Task Scheduler เรียก | `run-*.bat` | วนลูปรัน `node ...` และพัก 10 วินาทีเมื่อโปรแกรมจบ |
| SQL ฝั่ง Supabase | `*-setup.sql` | ตาราง, RLS, RPC, publication |
| เทส | `*.test.mjs` | `node --test` + PGlite (Postgres จำลอง) + SQLite |
| คู่มือเครื่องหน้าร้าน | `วิธีติดตั้ง-agent-*.md` | ขั้นตอนติดตั้ง อัปเดต และแก้ปัญหา |
| ค่าลับ | `.env` (ไม่อยู่ใน git) | URL, service key, ข้อมูลเชื่อมต่อฐานต้นทาง |

ไฟล์ที่ไม่ควรอยู่ใน git: `.env` และไฟล์ `*.log`

## 4. รูปแบบการเรียกใช้ 3 แบบ

| แบบ | ตัวอย่างในโปรเจ็กต์ | ถามระบบต้นทางเมื่อ | ใครเริ่มงาน |
|---|---|---|---|
| **ตามเวลา** (scheduled) | Price (08:00), Promotion (08:05) | ถึงเวลาที่กำหนด วันละครั้ง | Agent ตรวจนาฬิกาเอง แล้วจองรอบของวันนั้นใน Supabase |
| **ตามคำขอ** (on-demand) | Stock, Pending, Customer | มีคนเปิดหน้า กดรีเฟรช หรือกลับมาที่แท็บ | เว็บเรียก RPC `request_*_refresh` |
| **กดจาก Admin** | Price, Promotion | Admin กดปุ่มในหน้าเว็บ | เว็บเรียก RPC แบบเดียวกับแบบตามคำขอ |

กฎที่ต้องยึด:

- **การเปิดหน้าหรือสลับหน้า ต้องไม่ทำให้ Agent ถามระบบต้นทาง** (โค้ดของ Price เขียนไว้ชัดว่า "Navigation never requests a query")
- **timer ที่วนทุกไม่กี่วินาที ทำได้แค่ดูนาฬิกาและอ่านแถวสถานะใน Supabase** ห้ามเปลี่ยนเป็นการถามระบบต้นทาง
- **ถ้าไม่มีคนขอ ระบบต้องเงียบ:** ไม่มีคนเปิดหน้า = 0 query

ตัวอย่างการกันรันซ้ำของงานรายวัน (ย่อจาก `claim_price_scheduled_run` ใน `price-agent-setup.sql`): การเรียกครั้งแรกของวันนั้นได้ `true` และได้สิทธิ์รัน การเรียกครั้งต่อไปของวันเดียวกันได้ `false` ส่วนวันที่ที่ไม่ใช่ "วันนี้" ตามเวลาไทยก็ได้ `false` เช่นกัน

```sql
update public.price_sync set last_scheduled_date = p_run_date
 where id = 1
   and p_run_date = (clock_timestamp() at time zone 'Asia/Bangkok')::date  -- ต้องเป็นวันนี้ตามเวลาไทย
   and last_scheduled_date is distinct from p_run_date;                    -- ยังไม่มีใครจองวันนี้
return found;  -- true = ได้สิทธิ์รัน · false = ไม่ได้สิทธิ์
```

## 5. ลำดับการทำงานหนึ่งรอบ (แบบตามคำขอ)

ตัวอย่าง: ผู้ใช้เปิดหน้า "เอกสารค้าง" บนเว็บ

1. **เว็บเรียก RPC** `request_..._refresh(p_auto)` ด้วย anon key (เรียกได้จากเบราว์เซอร์)
2. **DB ตรวจ throttle** คำขอจากคน (`p_auto = false`) ต้องห่างจากคำขอก่อนหน้าอย่างน้อย 10 วินาที คำขออัตโนมัติ (`p_auto = true` เช่น กลับมาที่แท็บ) ต้องให้ข้อมูลเก่ากว่า 2 นาที ถ้าผ่าน DB จะตั้ง `refresh_requested_at = now()` แล้วคืนเวลานั้น ถ้าไม่ผ่านคืน `null` (เว็บรอผลของรอบเดิมได้)
3. **Supabase Realtime** ส่งเหตุการณ์ `UPDATE` ของแถวสถานะไปยัง Agent (ถ้า Realtime หลุด Agent จะตรวจแถวนี้เองทุก 30 วินาที ดูหัวข้อ 10.3)
4. **Agent เทียบเวลาคำขอ** กับเวลาคำขอที่เคยเห็น ถ้าใหม่กว่าจึงเริ่มรอบ คำขอซ้ำจะไม่ทำให้รอบเดิมถูกเริ่มใหม่
5. **Agent อ่านระบบต้นทาง** ด้วย SELECT ผ่านบัญชีอ่านอย่างเดียว มี timeout กันค้าง
6. **Normalize** ตัดช่องว่างท้ายของ `char` แปลงวันที่เป็นข้อความ `YYYY-MM-DD` แปลงตัวเลขเป็นข้อความ (ไม่ผ่าน float) และตรวจ key ซ้ำ
7. **คำนวณ hash** (`sha256`) ของชุดข้อมูลที่เรียงลำดับแล้ว ชุดเดิมได้ hash เดิมเสมอ
8. **ถาม DB ว่าเหมือนเดิมไหม** เรียก `mark_..._unchanged(p_hash)` โดย DB เทียบกับ `data_hash` ที่เก็บไว้ในตารางสถานะ (ไม่ได้เทียบในความจำของ Agent จึงไม่ส่งซ้ำแม้รีสตาร์ท)
   - ถ้าเหมือนเดิม **จบตรงนี้** บันทึกแค่เวลาที่ตรวจ หน้าเว็บไม่ต้องโหลดตารางใหม่
9. **ถ้าต่างจากเดิม** เรียก `replace_...(p_rows, p_hash)` DB เขียนเฉพาะส่วนต่างใน transaction เดียว แล้วอัปเดตสถานะ
10. **เว็บได้รับ Realtime** ของแถวสถานะ ถ้า `last_success_at` เปลี่ยน เว็บจะโหลดตารางข้อมูลใหม่
11. **ถ้าพังที่ขั้นใดก็ตาม** Agent เขียน log ละเอียดลงไฟล์ในเครื่อง และเรียก RPC รายงานข้อความสั้น ๆ ไปที่ `last_error` เพื่อให้เว็บแสดง

## 6. โครงสร้างภายในไฟล์ Agent

โครงของ Agent แต่ละตัวคล้ายกัน (อ้างอิง `pending-docs-agent.mjs`):

| ส่วน | ทำอะไร | ตัวอย่างในโค้ด |
|---|---|---|
| 1. CONFIG | URL, timeout, ช่วงตรวจคำขอ, ไฟล์ log | `REQUEST_POLL_MS`, `QUERY_TIMEOUT_MS`, `LOG_FILE` |
| 2. SQL | SELECT ของระบบต้นทาง เก็บเป็นค่าคงที่ | `TRANSFER_SQL` |
| 3. ค่าจาก `.env` | อ่านจาก environment ก่อน ถ้าไม่มีค่อยอ่านไฟล์ `.env` | `loadConfig()` |
| 4. Normalize | แปลงข้อมูลดิบให้อยู่ในรูปแบบคงที่ | `cleanText`, `normalizeDate`, `groupTransferRows` |
| 5. Hash | ลายนิ้วมือของชุดข้อมูล (เรียงก่อน) | `snapshotHash()` |
| 6. Push | ตัดสินว่าจะส่งหรือไม่ แล้วเรียก RPC | `pushSnapshot()` |
| 7. Runner | ทำทีละรอบ ยุบคำขอซ้ำ | `createSyncRunner()` |
| 8. Log | เขียนทั้งจอและไฟล์ หมุนไฟล์เมื่อใหญ่ | `log()` |
| 9. ข้อความ error สาธารณะ | แยกข้อความที่เว็บเห็นออกจาก log ละเอียด | `publicErrorMessage()` |
| 10. main | อ่าน flag, เชื่อมต่อ, ฟัง Realtime, poll, watchdog, ปิดอย่างสุภาพ | `main()` |
| 11. จุดเริ่มทำงาน | รัน `main()` เฉพาะตอนเรียกไฟล์นี้โดยตรง (ทำให้ import ไปเทสได้โดยไม่รัน) | `isDirectRun` |

ตัวอย่างโค้ดจริงที่ควรลอกรูปแบบ:

**ก) ด่านอ่านอย่างเดียว** (`mssql-readonly.mjs` ตัดมาบางส่วน)

```js
export function assertReadOnlySql(text) {
  const code = String(text ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')      // ตัดคอมเมนต์ /* */
    .replace(/--[^\r\n]*/g, ' ');           // ตัดคอมเมนต์ --
  if (!/^\s*SELECT\b/i.test(code)) throw new Error('ส่งได้เฉพาะคำสั่ง SELECT');
  if (code.includes(';')) throw new Error('ห้ามมีหลายคำสั่งใน SQL เดียว');
  const found = code.match(WRITE_KEYWORDS);  // INSERT | UPDATE | DELETE | MERGE | DROP | ... | INTO
  if (found) throw new Error(`พบคำสั่ง ${found[1].toUpperCase()} — ห้ามเขียน`);
  return text;
}
```

ด่านนี้เป็น **ชั้นที่สอง** ชั้นหลักคือ **สิทธิ์ของบัญชีฐานข้อมูล** (ดูหัวข้อ 9)

**ข) ทำทีละรอบ (single-flight)** (`pending-docs-agent.mjs` ตัดมาบางส่วน)

```js
export function createSyncRunner(syncOnce) {
  let running = null;
  let again = false;
  return {
    request(reason) {
      if (running) { again = true; return running; }   // มีคำขอระหว่างรอบ → ทำซ้ำอีก 1 รอบหลังจบ
      running = (async () => {
        let why = reason;
        do {
          again = false;
          await syncOnce(why);
          why = 'มีคำขอเข้ามาระหว่างรอบก่อน';
        } while (again);
      })().finally(() => { running = null; });
      return running;
    },
  };
}
```

ผลคือ ถึงคนหลายคนกดพร้อมกัน ก็ไม่มี query ซ้อนกันบนระบบต้นทาง

**ค) ลายนิ้วมือของชุดข้อมูล** (`pending-docs-agent.mjs`)

```js
export function snapshotHash(docs) {
  const key = doc => String(doc.sys_tran_no);
  const sorted = [...docs].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
}
```

ต้องเรียงก่อน เพราะลำดับแถวจาก SQL อาจสลับกันได้เอง ทั้งที่ข้อมูลจริงไม่ได้เปลี่ยน

## 7. ฝั่ง Supabase: ตาราง คำขอ และสิทธิ์

### 7.1 แยกตารางเป็น 2 ชนิด

| ตาราง | จำนวนแถว | ใครเขียน | ใครอ่าน |
|---|---|---|---|
| **ตารางข้อมูล** (`items`) | หลายแถว | Agent ผ่าน RPC เท่านั้น | เว็บอ่านได้ (anon, select) |
| **ตารางสถานะ** (`items_sync`) | แถวเดียว (`id = 1`) | RPC เท่านั้น | เว็บอ่านได้ และ**ฟังการเปลี่ยนแปลงผ่าน Realtime** |

เหตุผลที่แยก: Realtime ส่งเฉพาะการเปลี่ยนแปลงของตารางที่ publish ถ้า publish ตารางข้อมูล ทุกแถวที่เขียนจะกลายเป็นข้อความ Realtime

### 7.2 คอลัมน์ของตารางสถานะ

| คอลัมน์ | ความหมาย | ใครประทับเวลา |
|---|---|---|
| `refresh_requested_at` | เวลาที่เว็บขอข้อมูลสด | DB (`now()` ใน RPC ของเว็บ) |
| `last_success_at` | เวลาที่**ข้อมูลเปลี่ยน**ล่าสุด เว็บจะโหลดตารางใหม่เมื่อค่านี้ขยับ | DB (ใน RPC replace) |
| `last_checked_at` | เวลาที่**ตรวจล่าสุด** ใช้แสดงว่า "ข้อมูล ณ เวลาใด" | DB (ใน RPC mark/replace) |
| `data_hash` | hash ของชุดข้อมูลที่อยู่บน Supabase ตอนนี้ | RPC replace |
| `row_count` | จำนวนแถวของชุดล่าสุด | RPC replace |
| `last_error`, `last_error_at` | ข้อความผิดพลาดสั้น ๆ | RPC report |

กฎ: RPC `mark_..._unchanged` **ห้ามแตะ `last_success_at`** ไม่เช่นนั้นทุกเครื่องจะโหลดตารางซ้ำทุกรอบ

### 7.3 สิทธิ์ที่ต้องจำ (ผิดแล้วข้อมูลรั่วหรือระบบพัง)

- **anon key อยู่ในเว็บ** ใครเปิดเว็บก็ใช้ได้ → RPC ที่ anon เรียกได้ต้อง throttle ที่ DB ไม่ใช่แค่ในเว็บ
- **Supabase ให้สิทธิ์ `execute` แก่ anon และ authenticated กับฟังก์ชันใหม่โดยอัตโนมัติ** → ต้องเขียน `revoke all ... from public, anon, authenticated` แล้ว `grant execute ... to service_role` เอง
- **เปิด RLS ทุกตารางที่ anon เข้าถึงได้** และมี policy `for select` อย่างเดียว ไม่มี policy เขียนสำหรับ anon
- **ในโครงร่างนี้ทุกฟังก์ชันใช้ `security definer` + `set search_path = public`** (ฟังก์ชันรันด้วยสิทธิ์ของเจ้าของ และล็อกว่าค้นหาตารางจาก schema ไหน กันคนสร้างตารางปลอมมาบัง) ฟังก์ชันของโปรเจ็กต์จริงบางตัวใช้ `security invoker` ได้ แต่ต้องตั้ง `search_path` เสมอ
- **Realtime publish เฉพาะตารางสถานะ** ด้วย `alter publication supabase_realtime add table ...`

ภาคผนวก ก มี SQL โครงร่างที่ทำตามกฎทั้งหมดนี้

## 8. โหมดคำสั่ง (CLI)

| คำสั่ง | ต่อระบบต้นทาง | เขียน Supabase | ใช้ทำอะไร |
|---|---|---|---|
| `node <agent>.mjs --print-sql` | ไม่ต่อ (ไม่ต้องมี `.env`) | ไม่ | พิมพ์ SQL ออกมาเพื่อเอาไปรันใน SSMS เทียบกับรายงานเดิม |
| `--dry-run` | ต่อ อ่านอย่างเดียว | ไม่ | ทดสอบว่าอ่านได้และจำนวนสมเหตุสมผล |
| `--once` | ต่อ | ซิงค์รอบเดียวนอกเวลา Pending และ Stock บังคับส่งทั้งชุดไม่เทียบ hash · Price ยังเทียบ hash ก่อน | รันด้วยมือ 1 รอบ |
| ไม่ใส่ flag | ต่อตามคำขอหรือเวลา | ส่งเฉพาะที่เปลี่ยน | รันจริงแบบค้างไว้ |
| `--help` | ไม่ต่อ | ไม่ | ดูวิธีใช้ (มีใน Price, Promotion, Customer) |

ลำดับการทดสอบเมื่อเปิดตัวใหม่: `--print-sql` → `--dry-run` → `--once` → รันจริง

## 9. ความปลอดภัย (ตรวจทุกข้อเมื่อสร้าง Agent ใหม่)

1. **บัญชีต้นทางต้องอ่านอย่างเดียวจริง** ให้ `GRANT SELECT` เฉพาะตารางที่ใช้ แล้วตรวจสิทธิ์ด้วยฟังก์ชันตรวจสิทธิ์ของฐานข้อมูล (ของ SQL Server คือ `fn_my_permissions`) **ห้ามลองเขียนเพื่อทดสอบ** ถ้าใช้บัญชีร่วมกันหลาย Agent ให้จดว่าแต่ละตัวใช้ตารางไหน (ในโปรเจ็กต์นี้ดู `docs/mssql-readonly-grants.md`)
2. **ด่านในโค้ดเป็นชั้นที่สอง** มันตรวจข้อความ SQL ไม่ใช่การรับประกันความปลอดภัย ชั้นหลักคือสิทธิ์ของบัญชี
3. **service key อยู่ฝั่ง Agent เท่านั้น** `.env` ห้ามมี prefix `VITE_` ห้าม commit และห้ามพิมพ์ลง log
4. **RPC ที่เขียนข้อมูลเรียกได้เฉพาะ `service_role`** (ดูหัวข้อ 7.3)
5. **ข้อความ error ที่เว็บแสดงต้องสั้นและไม่มีข้อมูลเครื่อง** ข้อความดิบของไดรเวอร์มักมีชื่อเครื่องหรือ IP ใน LAN และตารางสถานะอ่านได้ด้วย anon key จึงเท่ากับเผยแพร่ให้คนทั่วไปเห็น
6. **ข้อมูลส่วนบุคคล (PII)** เช่น เบอร์โทรหรือชื่อลูกค้า ห้าม publish ผ่าน Realtime และควรจำกัดสิทธิ์การอ่าน
7. **ห้ามเปิดพอร์ตฐานต้นทางออกอินเทอร์เน็ต** และห้ามทำ tunnel ออกแบบให้ Agent ต่อออกอย่างเดียว

## 10. ทางเลือกการออกแบบ (ข้อดี-ข้อเสีย)

### 10.1 จะรู้ได้อย่างไรว่าข้อมูลต้นทางเปลี่ยน

| วิธี | ข้อดี | ข้อเสีย | ที่ใช้ |
|---|---|---|---|
| ถามตามเวลา (polling) ทุก N นาที | ง่ายที่สุด ไม่ต้องแก้ต้นทาง | ถามทั้งที่ไม่มีใครใช้ กินทรัพยากรต้นทาง | ไม่ใช้ (ยกเว้นงานรายวัน) |
| **ถามเมื่อมีคำขอ + เทียบ hash** | ไม่มีคำขอ = 0 query ส่งเฉพาะที่เปลี่ยน | ข้อมูลจะสดก็ต่อเมื่อมีคนขอ | ✅ ใช้ |
| ให้ฐานต้นทางแจ้งเอง (Trigger, Change Tracking, CDC) | แจ้งเกือบทันที | ต้องแก้ฐานต้นทาง (ผิดกฎอ่านอย่างเดียว) CDC ต้องใช้ SQL Server Agent ซึ่ง Express ไม่มี | ❌ |

### 10.2 จะส่งอะไรขึ้นไป

| วิธี | ข้อดี | ข้อเสีย |
|---|---|---|
| ส่งทั้งชุดทุกครั้ง (ลบทั้งหมดแล้วใส่ใหม่) | โค้ดง่าย | ช้าและหนัก โปรเจ็กต์นี้เคย timeout เมื่อมีประมาณ 19,500 แถว จึงเปลี่ยนเป็นแบบส่วนต่าง |
| **ส่งเฉพาะส่วนต่าง (delta) ใน DB** | เขียนเฉพาะแถวที่เปลี่ยน แถวที่เหมือนเดิมไม่ถูกแตะ | SQL ซับซ้อนกว่า ต้องทดสอบดี |
| คัดลอกทีละแถวจากฝั่งเครื่อง (client) | ควบคุมได้ละเอียด | ต้องเช็ค error ทุกแถว และถ้าล้มกลางทางจะได้ข้อมูลครึ่งเดียว |

### 10.3 รับคำขอจากเว็บอย่างไร

| วิธี | ข้อดี | ข้อเสีย |
|---|---|---|
| Realtime อย่างเดียว | เร็ว ไม่ต้อง poll | Realtime หลุดได้ (เช่น firewall บล็อก websocket) คำขอที่มาช่วงนั้นจะหาย |
| **Realtime + ตรวจแถวสถานะทุก 30 วินาที** | ถ้า Realtime หลุดก็ยังได้คำขอ | อ่าน Supabase ถี่ขึ้นเล็กน้อย (ไม่แตะระบบต้นทาง) |
| Polling อย่างเดียว | ทนทานและง่าย | ช้าสุด 30 วินาที |

### 10.4 รันบน Windows อย่างไร

| วิธี | ข้อดี | ข้อเสีย | ที่ใช้ |
|---|---|---|---|
| **Task Scheduler + `.bat` วนลูป** | ตั้งง่าย ไม่ต้องลงซอฟต์แวร์เพิ่ม | ต้องตั้ง Task ไม่ให้หยุดเอง และ `.bat` ต้องเป็น CRLF | ✅ ใช้ |
| Windows Service (เช่น ผ่าน NSSM) | เป็นบริการจริง รีสตาร์ทได้ | ติดตั้งและถอนยุ่งกว่า ต้องมีเครื่องมือเพิ่ม | ❌ |

### 10.5 กันเปิด Agent ซ้ำบนเครื่องเดียว

| วิธี | ข้อดี | ข้อเสีย | ที่ใช้ |
|---|---|---|---|
| **Named pipe (Windows) / abstract socket (Linux)** | OS คืน lock เองเมื่อโปรเซสจบ แม้จะ crash | ต้องรู้ความต่างของแต่ละระบบปฏิบัติการ | ✅ Stock, Customer |
| ไฟล์ PID (`.lock`) | เข้าใจง่าย | ถ้าเครื่องดับกะทันหัน ไฟล์จะค้าง ต้องเช็คเองว่า PID ยังมีอยู่ไหม | ❌ |
| พอร์ต TCP | เขียนง่าย | เปิดพอร์ตให้เครือข่ายเห็น และอาจชนกับโปรแกรมอื่น | ❌ |

## 11. บทเรียนจากบั๊กจริง (อาการ → สาเหตุ → วิธีแก้)

**1. กดลบแล้วบอกสำเร็จ แต่รีเฟรชแล้วข้อมูลกลับมา**
- สาเหตุ: query builder ของ `supabase-js` เป็น *thenable* คือมีเมธอด `.then` แต่ไม่ใช่ Promise จริง คำสั่งจะถูกส่งเมื่อมีคนใช้ `await` หรือเรียก `.then()` เท่านั้น การเขียน `void supabase.from(...).delete()...` จึงสร้างคำสั่งแล้วทิ้ง ไม่มี request ออกไป และไม่มี error ให้เห็น
- วิธีแก้: ใช้ `await` เสมอ และเช็ค `error` ทุกครั้ง (โปรเจ็กต์นี้มีฟังก์ชัน `checkResult()` ใน Price และ Stock ทำหน้าที่นี้)

**2. Agent ล้มเงียบ ๆ เพราะสิทธิ์ถูกถอน**
- สาเหตุ: วันที่ 2026-11-18 มีการแก้ GRANT ของบัญชีอ่านอย่างเดียวเพื่อโปรเจ็กต์อื่น ทำให้สิทธิ์อ่านตารางหนึ่งหายไป รอบ 08:00 ของ Price ล้มทันที แต่ error ไปอยู่ใน log ที่เครื่องร้าน ไม่มีใครเห็น
- วิธีแก้: เว็บแสดงแบนเนอร์เตือนเมื่อ `last_error` มีค่า หรือเมื่อ `last_checked_at` เก่ากว่าเกณฑ์ (โปรเจ็กต์นี้ใช้ 25 ชั่วโมงสำหรับ Price) และหลังแก้ GRANT ให้ตรวจสิทธิ์ทุกตัวที่ใช้บัญชีนั้น

**3. วันที่บางรายการเลื่อนไปอีกวัน**
- สาเหตุ: เมื่อส่งค่า `datetime` ตรง ๆ ไดรเวอร์ตีความเป็น UTC แล้วแปลงกลับเป็นเวลาไทย (+7 ชั่วโมง) ทำให้วันเลื่อนได้
- วิธีแก้: แปลงเป็นข้อความตั้งแต่ใน SQL เช่น `CONVERT(char(10), วันที่, 23)` แล้วค่อย normalize

**4. ทศนิยมของราคาหรือจำนวนเพี้ยน**
- สาเหตุ: แปลงตัวเลขผ่าน floating point ของ JavaScript ทำให้ความละเอียดหายไป
- วิธีแก้: ส่งเป็นข้อความจาก SQL (เช่น `CONVERT(varchar, ...)`) แล้ว normalize โดยเก็บทศนิยมเดิม (ดูฟังก์ชัน `decimalText()` ใน `stock-agent.mjs`)

**5. จำนวนแถวหลัง JOIN คูณหลายเท่า**
- สาเหตุ: เลขคลัง (`SYSWAREHOUSEID`) ซ้ำกันข้ามสาขา (ทุกสาขามีคลังเลข 0) การ JOIN ด้วยเลขคลังอย่างเดียวจึงจับคู่ได้หลายคลัง
- วิธีแก้: JOIN ด้วยคีย์คู่ (สาขา + คลัง) เสมอ และถ้าไม่อยากให้แถวหาย ใช้ `LEFT JOIN`

**6. Agent ล้มทุกรอบหลังอัปเดตไฟล์**
- สาเหตุ: ตารางใน Supabase ยังไม่มีคอลัมน์ใหม่ที่ Agent รุ่นใหม่ต้องใช้ (วางไฟล์ Agent ก่อนรัน SQL)
- วิธีแก้: Agent ตรวจคอลัมน์ตอนเริ่มทำงาน และบอกข้อความชัดเจนว่า "ให้รัน SQL ก่อน" (โปรเจ็กต์นี้เช็ค `Object.hasOwn(row, 'data_hash')`) และกำหนดลำดับอัปเดตเป็น **SQL ก่อน แล้วค่อยวางไฟล์ Agent**

**7. เว็บขึ้นว่าเครื่องในร้าน "ไม่ตอบ" ทั้งที่ Agent ตอบแล้ว**
- สาเหตุ: เว็บเทียบเวลาคำขอ (นาฬิกาของ DB) กับเวลาตอบ (นาฬิกาเครื่อง Agent) นาฬิกาเครื่องที่เพี้ยนไม่กี่วินาทีก็ทำให้เทียบผิด
- วิธีแก้: ให้ DB ประทับเวลาทุกค่าเองผ่าน `now()` ใน RPC อย่าให้ Agent ส่งเวลาของตัวเองไป

**8. ยิงคำขอถี่เกินเมื่อสลับแท็บไปมา**
- สาเหตุ: ถ้าจำกัดความถี่แค่ในเว็บ คนที่เรียก RPC ตรงจากที่อื่นก็ข้ามไปได้ และ anon key เป็นของสาธารณะ
- วิธีแก้: throttle ที่ DB (ดูหัวข้อ 5 ข้อ 2) และทดสอบด้วยการยิงซ้ำ (ภาคผนวก ข ข้อ 2)

**9. โควตา Realtime หมดเร็วผิดปกติ**
- สาเหตุ: publish ตารางข้อมูลที่มีหลายพันแถว ทำให้ทุกการเขียนกลายเป็นข้อความ Realtime
- วิธีแก้: publish เฉพาะตารางสถานะ (แถวเดียว)

**10. Agent หยุดทำงานหลังผ่านไปไม่กี่วัน**
- สาเหตุ: Task Scheduler มีตัวเลือก "Stop the task if it runs longer than 3 days" ติ๊กไว้
- วิธีแก้: ยกเลิกการติ๊กตัวเลือกนั้นในหน้าตั้งค่า Task

**11. `.bat` เปิดวนรัวเมื่อไม่มีหน้าจอ**
- สาเหตุ: คำสั่ง `timeout` ต้องมีคอนโซลแบบโต้ตอบ เมื่อ Task Scheduler รันโดยไม่มีหน้าจอ คำสั่งจะล้มทันที แล้ว loop ก็วนเปิดซ้ำถี่มาก
- วิธีแก้: หน่วงเวลาด้วย `ping -n 11 127.0.0.1 > nul` และบันทึกไฟล์ `.bat` เป็น CRLF (ถ้าเป็น LF ป้ายกำกับ `:label` กับ `goto` จะทำงานผิด)

**12. ไฟล์ log โตจนเต็มดิสก์**
- สาเหตุ: Agent รันค้างเป็นสัปดาห์ แต่เช็คขนาดไฟล์ตอนเริ่มโปรแกรมเท่านั้น ไฟล์จึงโตไม่หยุด
- วิธีแก้: เช็คขนาดระหว่างรันด้วย (โปรเจ็กต์นี้เช็คทุก 200 บรรทัด) แล้วย้ายไฟล์เก่าเมื่อเกินขนาดที่กำหนด

## 12. ติดตั้งและอัปเดตที่เครื่องหน้าร้าน (Windows)

### 12.1 ติดตั้งครั้งแรก (ทำตามลำดับ)

1. **ฝั่ง Supabase:** รัน SQL โครงร่าง (ภาคผนวก ก) ใน SQL Editor รันซ้ำได้ แล้วตรวจว่ามีแถวสถานะ `id = 1` และตารางสถานะอยู่ใน publication
2. **ฝั่งระบบต้นทาง:** สร้างบัญชีอ่านอย่างเดียว ให้ `GRANT SELECT` เฉพาะตารางที่ใช้ แล้วตรวจสิทธิ์ด้วยฟังก์ชันตรวจสิทธิ์ (ห้ามทดสอบด้วยการเขียนจริง)
3. **เครื่องหน้าร้าน:** ติดตั้ง Node.js LTS คัดลอกไฟล์ Agent ทั้งชุดมาไว้ในโฟลเดอร์เดียว แล้วรัน `npm ci` (ติดตั้ง dependency ตาม lock file)
4. **สร้างไฟล์ `.env`** ในโฟลเดอร์ Agent ใส่ URL, service key และข้อมูลเชื่อมต่อฐานต้นทาง ไฟล์นี้ไม่ commit และไม่ส่งต่อทางแชต
5. **`--print-sql`:** คัดลอก SQL ไปรันใน SSMS แล้วเทียบผลกับรายงานเดิมที่ผู้ใช้เชื่อถือ
6. **`--dry-run`:** ดูว่าอ่านได้และจำนวนสมเหตุสมผล (ไม่เขียน Supabase)
7. **`--once`:** ส่งรอบแรก แล้วตรวจบนเว็บทั้งข้อมูลและเวลา
8. **ตั้ง Task Scheduler** ให้เรียก launcher `.bat` (ไฟล์ `.bat` ของโปรเจ็กต์นี้เปลี่ยนไปยังโฟลเดอร์ของตัวเองด้วย `cd /d "%~dp0"` จึงไม่ต้องตั้ง "Start in") และยกเลิกการติ๊ก "Stop the task if it runs longer than 3 days"
9. **ดู log** ที่ไฟล์ `*.log` ข้างสคริปต์ และยืนยันว่า log แสดงว่าเชื่อม Realtime แล้ว

### 12.2 อัปเดตเวอร์ชัน

- โปรเจ็กต์นี้ **ไม่ใช้ `git pull` บนเครื่องหน้าร้าน** (ตามที่กำหนดไว้ใน `CLAUDE.md`) ใช้การดาวน์โหลดไฟล์ที่เปลี่ยนแล้ววางทับแทน
- ทุกการอัปเดตต้องมีรายการ **ชื่อไฟล์ที่ต้องวางทับ** ค่า **SHA-256** ของแต่ละไฟล์ และบอกว่า **ต้องรัน `npm ci` หรือไม่**
- ตรวจไฟล์หลังดาวน์โหลดด้วย `certutil -hashfile <ชื่อไฟล์> SHA256` ให้ตรงกับค่าที่ให้มา ถ้าคัดลอกข้อความมาวางอาจต่างเพราะ BOM หรือการขึ้นบรรทัด ให้ดาวน์โหลดไฟล์แทน
- ลำดับ: **หยุด Task → วางทับทุกไฟล์ที่เปลี่ยน → `--dry-run` → เปิด Task**
- ถ้าเปลี่ยน SQL ให้รัน SQL ใน Supabase ก่อนวางไฟล์ Agent
- อย่าวางทับไฟล์ `.env`
- ต้องวางไฟล์ที่เปลี่ยนให้ครบในรอบเดียวกัน ถ้าไฟล์ที่ Agent `import` ยังเป็นรุ่นเก่า จะเกิดข้อผิดพลาดที่อ่านยาก

## 13. การทดสอบ

โปรเจ็กต์นี้ใช้ 4 ชั้น:

| ชั้น | ทดสอบอะไร | เครื่องมือ | จุดอ่อน |
|---|---|---|---|
| 1. Unit test | normalize, hash, throttle, การกำหนดเวลา | `node --test` | ไม่แตะฐานข้อมูลจริง |
| 2. SQL ฝั่ง Supabase | RLS, สิทธิ์ role, throttle, publication, การ rollback | PGlite (Postgres จำลองในหน่วยความจำ) | ไม่ใช่ Supabase จริง (role และค่าเริ่มต้นอาจต่างกัน) |
| 3. SQL ฝั่งระบบต้นทาง | logic การ JOIN และการกรอง ทดสอบกับตารางจำลอง | SQLite (`node:sqlite` ใน Node 22+ ยังเป็นฟีเจอร์ทดลอง) | **ไม่ใช่ T-SQL** ตรวจไวยากรณ์และสิทธิ์ไม่ได้ |
| 4. เครื่องจริง | ไวยากรณ์ สิทธิ์ และผลลัพธ์จริง | `--print-sql`, `--dry-run`, `--once` | ทำได้เฉพาะที่หน้าร้าน |

ถ้าแก้ไฟล์ที่ใช้ร่วมกัน (เช่น ไฟล์ค่าเชื่อมต่อ) ให้รันเทสของทุก Agent ที่ import ไฟล์นั้น

## 14. ข้อจำกัดและช่องว่างที่ยังค้าง

- **ไม่มี catch-up ของงานรายวัน:** งาน 08:00 ตรวจเฉพาะนาทีนั้น ถ้าเครื่องปิดหรือยังไม่ได้รันตอนนั้น รอบของวันนั้นจะหายไป ทางรับมือในโปรเจ็กต์นี้คือแบนเนอร์เตือนที่เว็บ และปุ่มให้ Admin ขอรอบทันที
- **การตอบคำขอมีความหน่วง:** ถ้า Realtime ทำงานปกติจะตอบภายในไม่กี่วินาที ถ้า Realtime หลุด จะช้าสุดราว 30 วินาทีบวกเวลาดึงข้อมูล
- **ไม่ใช่ทุกตัวมี lock กันเปิดซ้ำ:** Stock และ Customer มี lock แต่ Price, Promotion และ Pending ยังไม่มี ตอนนี้ป้องกันด้วยการตั้ง Task ให้มีตัวเดียว งานใหม่ควรมี lock ตั้งแต่ต้น
- **รูปแบบเวลาของข้อผิดพลาดไม่เหมือนกัน:** Pending เขียน `last_error_at` ด้วยนาฬิกาเครื่อง Agent และอัปเดตตารางโดยตรง ไม่ผ่าน RPC ส่วนตัวอื่นใช้ RPC และเวลาของ DB รูปแบบที่แนะนำคือแบบหลัง
- **URL ของ Supabase ฝังอยู่ในโค้ด:** Pending และ Stock ใส่ URL เป็นค่าคงที่ในโค้ด ส่วน Price, Promotion และ Customer อ่านจาก `.env` ก่อนแล้วจึงใช้ค่าสำรองที่ฝังในโค้ด งานใหม่ควรอ่านจาก `.env` อย่างเดียว (URL ไม่ใช่ความลับ จึงอ่านจาก `VITE_` ได้ แต่ service key ห้ามเด็ดขาด)
- **ด่าน regex อาจปฏิเสธ SQL ที่ปลอดภัย:** เช่น ข้อความในเครื่องหมายคำพูดที่มีคำว่าคำสั่งเขียน ถือว่ายอมรับได้เพราะเป็นการปฏิเสธที่ปลอดภัยไว้ก่อน
- **เวอร์ชันไดรเวอร์:** เมื่อเปลี่ยนเวอร์ชันของ `mssql` หรือ `supabase-js` ต้องทดสอบการเชื่อมต่อบนเครื่องจริงอีกครั้ง

## 15. Checklist สร้าง Agent ตัวใหม่

**ก่อนเขียนโค้ด**
- [ ] ระบบต้นทางคืออะไร เวอร์ชันเท่าไร ใช้ร่วมกับใครบ้าง ช่วงเวลาไหนหนัก
- [ ] มีบัญชีอ่านอย่างเดียวหรือไม่ ต้องอ่านตารางอะไรบ้าง (จดไว้)
- [ ] ผู้ใช้ต้องการความสดแค่ไหน แล้วเลือก trigger ตามหัวข้อ 4
- [ ] มีข้อมูลส่วนบุคคลหรือไม่ และตารางไหนจะ publish Realtime (ควรเป็นตารางสถานะเท่านั้น)
- [ ] ประมาณปริมาณข้อมูลและความถี่ของการเรียก

**ฝั่ง Supabase**
- [ ] ตารางข้อมูล (เปิด RLS, anon อ่านได้อย่างเดียว)
- [ ] ตารางสถานะแถวเดียว มีคอลัมน์ครบตามหัวข้อ 7.2
- [ ] RPC: request (throttle ที่ DB), mark_unchanged, replace (transaction), report_error
- [ ] ทุกฟังก์ชันมี `revoke` และ `grant` ครบ และตั้ง `search_path` ให้ชัดเจน (ถ้าใช้ `security definer` ต้องตั้งเสมอ)
- [ ] publication มีเฉพาะตารางสถานะ
- [ ] รันซ้ำได้ และเทสด้วย PGlite ผ่าน

**ฝั่ง Agent**
- [ ] SQL ต้นทางผ่าน `assertReadOnlySql` และ `--print-sql` ทำงานได้โดยไม่ต้องมี `.env`
- [ ] `loadConfig()` แจ้งชัดว่าขาดค่าอะไร และไม่มีค่าลับอยู่ในโค้ด
- [ ] normalize ครบ (ตัดช่องว่าง วันที่เป็นข้อความ ตัวเลขเป็นข้อความ กัน key ซ้ำ)
- [ ] hash เรียงลำดับก่อน และไม่ใส่ค่าที่เปลี่ยนทุกครั้ง (เช่น เวลาปัจจุบัน หรือค่าสุ่ม) ลงในข้อมูลที่ hash
- [ ] ทุกการเรียก Supabase ใช้ `await` และเช็ค `error`
- [ ] single-flight runner และยุบคำขอซ้ำ
- [ ] งานตามคำขอ: Realtime + ตรวจแถวสถานะทุก 30 วินาที / งานตามเวลา: timer ที่ดูนาฬิกาอย่างเดียว
- [ ] watchdog ให้ออกจากโปรแกรมเมื่อ Realtime หลุดนาน (ให้ launcher เปิดใหม่)
- [ ] log ลงไฟล์ หมุนไฟล์ระหว่างรันยาว และไม่มีค่าลับ
- [ ] ข้อความ error ที่เว็บเห็นแยกจาก log ละเอียด
- [ ] จัดการ SIGINT/SIGTERM ให้ปิดช่องทางและ connection pool อย่างสุภาพ
- [ ] มี lock กันเปิดซ้ำ (ถ้ามีโอกาสเปิดซ้ำ)
- [ ] รองรับ `--dry-run`, `--once`, `--print-sql`, `--help`

**ทดสอบและส่งมอบ**
- [ ] เทส unit และ SQL ผ่านทั้งหมด
- [ ] `--print-sql` เทียบกับรายงานเดิมใน SSMS
- [ ] `--dry-run` และ `--once` บนเครื่องจริง แล้วตรวจบนเว็บ
- [ ] คู่มือติดตั้งสำหรับคนหน้าร้าน: ขั้นตอนทีละข้อ วิธีดู log และวิธีแก้เบื้องต้น
- [ ] Task Scheduler ไม่หยุดเอง และเปิดใหม่เมื่อล้ม
- [ ] บันทึกในเอกสารของโปรเจ็กต์: ตารางที่อ่าน RPC ที่ใช้ และค่า throttle

## 16. Prompt ตัวอย่างสำหรับให้ AI ในโปรเจ็กต์อื่น

คัดลอกไปใช้ได้เลย แล้วแก้ช่องที่อยู่ในวงเล็บ `[...]`

```text
ช่วยสร้าง Agent สำหรับซิงค์ข้อมูลจาก [ระบบต้นทาง เช่น SQL Server ของโปรแกรมขาย] ขึ้น Supabase เพื่อให้เว็บ [ชื่อโปรเจ็กต์] อ่านได้

ก่อนเริ่มเขียนโค้ด ให้อ่าน docs/agent-architecture.md หัวข้อ 1, 4, 5, 6, 7, 9, 11 และ 15 แล้วทำตามนี้:

1. ความถี่ในการดึงข้อมูล: [เช่น เมื่อมีคนเปิดหน้า / วันละครั้งเวลา 08:00 / ทั้งสองแบบ]
2. ตารางและคอลัมน์ที่ต้องอ่านจากระบบต้นทาง: [ระบุ หรือบอกว่ายังไม่รู้]
3. Agent ต้องอ่านอย่างเดียว ห้ามเขียนหรือสร้างอะไรในระบบต้นทางเด็ดขาด
4. ฝั่ง Supabase ใช้ตารางข้อมูล 1 ตาราง + ตารางสถานะแถวเดียว 1 ตาราง + RPC ตามรูปแบบในเอกสาร
   - RPC ที่ anon เรียกได้ ต้อง throttle ที่ DB
   - RPC ที่เขียนข้อมูล ต้อง revoke จาก anon และ authenticated แล้ว grant เฉพาะ service_role
   - Realtime publish เฉพาะตารางสถานะ
5. Agent ต้องมี --print-sql, --dry-run, --once และ --help
6. ค่าลับอยู่ใน .env ห้ามใช้ prefix VITE_ กับ service key และห้าม commit
7. เขียนเทสสำหรับ normalize, hash, throttle และ SQL (ใช้ PGlite ถ้าเป็น Postgres)
8. ห้ามเดาชื่อตาราง กฎธุรกิจ หรือสิทธิ์ที่ยังไม่ได้ยืนยัน ให้ถามฉันก่อน
9. อธิบายทุกขั้นเป็นภาษาไทยแบบทีละขั้นตอน และถ้ามีหลายทางเลือกให้บอกข้อดี-ข้อเสียสั้น ๆ
```

## 17. ศัพท์เทคนิค

| คำ | ความหมายแบบเข้าใจง่าย |
|---|---|
| Agent | โปรแกรมที่รันค้างบนเครื่องหนึ่ง ทำหน้าที่ส่งข้อมูลจากระบบเก่าขึ้น Cloud |
| MSSQL / SQL Server Express | ฐานข้อมูลของ Microsoft · Express คือรุ่นฟรีที่มีข้อจำกัดด้านทรัพยากร |
| SELECT | คำสั่งอ่านข้อมูล ไม่เปลี่ยนแปลงข้อมูล |
| read-only | บัญชีที่มีสิทธิ์อ่านอย่างเดียว |
| Supabase | บริการ Postgres บน Cloud ที่มี API และ Realtime ในตัว |
| RPC | เรียกฟังก์ชันที่เขียนไว้ในฐานข้อมูลจากโค้ดภายนอก |
| RLS (Row Level Security) | กฎว่าใครอ่านหรือเขียนแถวไหนได้ |
| anon key | กุญแจสาธารณะที่อยู่ในเว็บ ทำได้เท่าที่กฎอนุญาต |
| service_role key | กุญแจสิทธิ์สูงสุด ห้ามอยู่ในเว็บ |
| Realtime / publication | ระบบส่งการเปลี่ยนแปลงของตารางที่ถูก publish ไปให้ผู้ที่ฟังอยู่ |
| hash (SHA-256) | ค่าสั้น ๆ ที่แทนข้อมูลทั้งชุด ถ้าข้อมูลต่างแม้นิดเดียว ค่าจะต่างไป |
| normalize | จัดรูปแบบข้อมูลให้เหมือนกันทุกครั้ง เช่น ตัดช่องว่าง เรียงลำดับ |
| transaction | ชุดคำสั่งที่สำเร็จทั้งหมด หรือไม่เกิดอะไรขึ้นเลย |
| idempotent | ทำซ้ำกี่ครั้งผลก็เหมือนเดิม |
| throttle | จำกัดความถี่ของคำขอ |
| single-flight | ให้งานทำทีละงาน งานที่ขอเข้ามาระหว่างนั้นรวมเป็นรอบถัดไปรอบเดียว |
| delta | เฉพาะส่วนที่ต่างจากเดิม |
| watermark | จุดบอกว่าอ่านถึงไหนแล้ว เช่น วันที่ล่าสุด |
| watchdog | ตัวเฝ้าดู ถ้าผิดปกตินานเกินกำหนดให้ออกจากโปรแกรม |
| supervisor | โปรแกรมที่เปิดโปรแกรมลูกและเปิดใหม่เมื่อล้ม |
| Task Scheduler | ตัวตั้งเวลาและเริ่มโปรแกรมของ Windows |
| named pipe | ช่องสื่อสารภายในเครื่อง ใช้ทำ lock กันเปิดซ้ำ |
| thenable | อ็อบเจกต์ที่มี `.then` เหมือน Promise แต่ไม่ได้ทำงานทันที (ดูหัวข้อ 11 ข้อ 1) |
| dry-run | ทดลองทำโดยไม่เขียนผลจริง |
| PGlite | Postgres ที่รันอยู่ในหน่วยความจำของ Node ใช้ทดสอบ SQL |
| CRLF / LF | รูปแบบการขึ้นบรรทัดของไฟล์ (`.bat` ต้องใช้ CRLF) |
| BOM | อักขระซ่อนที่บางโปรแกรมใส่ไว้หัวไฟล์ ทำให้ hash ของไฟล์ต่างจากเดิม |
| Egress | ปริมาณข้อมูลที่ส่งออกจาก Supabase ซึ่งมีโควตา |

## ภาคผนวก ก: SQL โครงร่างฝั่ง Supabase

ชื่อทั้งหมดเป็นตัวอย่าง (`items`, `items_sync`) เปลี่ยนตามงานจริงได้ ไฟล์นี้รันซ้ำได้ และผ่านการทดสอบ 10 ข้อในภาคผนวก ข

```sql
-- ===== โครงร่าง Supabase ฝั่งที่ Agent ใช้ (ย่อจากรูปแบบในโปรเจ็กต์ anin_sale_support) =====
-- ชื่อทั้งหมดเป็นตัวอย่าง: items / items_sync (เปลี่ยนตามงานจริงได้) · รันซ้ำได้ (idempotent)

-- 1) ตารางข้อมูล: Agent เขียนผ่าน RPC เท่านั้น · เว็บอ่านได้อย่างเดียว
create table if not exists public.items (
  key  text primary key,
  name text not null default '',
  qty  numeric not null default 0
);
alter table public.items enable row level security;
drop policy if exists "public read items" on public.items;
create policy "public read items" on public.items for select using (true);
grant select on public.items to anon, authenticated;

-- 2) ตารางสถานะ (แถวเดียว id = 1): เว็บฟังการเปลี่ยนแปลงของตารางนี้ผ่าน Realtime
create table if not exists public.items_sync (
  id                   int primary key default 1 check (id = 1),
  refresh_requested_at timestamptz,
  last_success_at      timestamptz,
  last_checked_at      timestamptz,
  data_hash            text,
  row_count            int not null default 0,
  last_error           text,
  last_error_at        timestamptz
);
insert into public.items_sync (id) values (1) on conflict (id) do nothing;
alter table public.items_sync enable row level security;
drop policy if exists "public read items_sync" on public.items_sync;
create policy "public read items_sync" on public.items_sync for select using (true);
grant select on public.items_sync to anon, authenticated;

-- 3) เว็บขอข้อมูลสด — anon เรียกได้ (anon key อยู่ในเว็บ) จึงต้อง throttle ที่ DB
create or replace function public.request_items_refresh(p_auto boolean default false)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  requested timestamptz;
begin
  update public.items_sync
     set refresh_requested_at = now()
   where id = 1
     and case
           when p_auto then coalesce(greatest(refresh_requested_at, last_success_at, last_checked_at), '-infinity')
                            < now() - interval '2 minutes'
           else coalesce(refresh_requested_at, '-infinity') < now() - interval '10 seconds'
         end
  returning refresh_requested_at into requested;
  return requested; -- null = ยังไม่ถึงเวลา ไม่ได้ตั้งคำขอใหม่
end;
$$;
revoke all on function public.request_items_refresh(boolean) from public;
grant execute on function public.request_items_refresh(boolean) to anon, authenticated;

-- 4) Agent: ชุดข้อมูลเหมือนเดิม → บันทึกแค่เวลาที่ตรวจ (หน้าเว็บไม่ต้องโหลดตารางใหม่)
create or replace function public.mark_items_unchanged(p_hash text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.items_sync
     set last_checked_at = now(), last_error = null, last_error_at = null
   where id = 1
     and data_hash is not distinct from p_hash;
  return found;
end;
$$;
revoke all on function public.mark_items_unchanged(text) from public, anon, authenticated;
grant execute on function public.mark_items_unchanged(text) to service_role;

-- 5) Agent: ชุดข้อมูลเปลี่ยน → เขียนเฉพาะส่วนต่าง + อัปเดตสถานะ
--    ฟังก์ชันใน Postgres ทำงานทั้งตัวใน transaction เดียว: ถ้าพังกลางทาง ทุกอย่างที่ทำไปแล้วจะ rollback
create or replace function public.replace_items(p_rows jsonb, p_hash text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- 5.1 เพิ่มหรือแก้เฉพาะแถวที่ค่าเปลี่ยนจริง (แถวที่เหมือนเดิมไม่ถูกเขียนทับ)
  with incoming as (
    select r->>'key' as key,
           coalesce(r->>'name', '') as name,
           coalesce((r->>'qty')::numeric, 0) as qty
      from jsonb_array_elements(p_rows) as r
  )
  insert into public.items (key, name, qty)
  select key, name, qty from incoming
  on conflict (key) do update
     set name = excluded.name, qty = excluded.qty
   where items.name is distinct from excluded.name
      or items.qty  is distinct from excluded.qty;

  -- 5.2 ลบแถวที่ไม่อยู่ในชุดใหม่แล้ว
  delete from public.items i
   where not exists (
     select 1 from jsonb_array_elements(p_rows) as r where r->>'key' = i.key
   );

  -- 5.3 บันทึกสถานะ (เวลาทั้งหมดใช้ now() ของ DB ไม่ใช่เวลาเครื่อง Agent)
  update public.items_sync
     set data_hash = p_hash,
         row_count = jsonb_array_length(p_rows),
         last_success_at = now(),
         last_checked_at = now(),
         last_error = null,
         last_error_at = null
   where id = 1;
end;
$$;
revoke all on function public.replace_items(jsonb, text) from public, anon, authenticated;
grant execute on function public.replace_items(jsonb, text) to service_role;

-- 6) Agent รายงานว่าพัง — ข้อความต้องสั้นและไม่มีรายละเอียดเครื่อง เพราะ anon อ่านตารางนี้ได้
create or replace function public.report_items_error(p_message text)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  at timestamptz := now();
begin
  update public.items_sync
     set last_error = left(p_message, 200), last_error_at = at
   where id = 1;
  return at;
end;
$$;
revoke all on function public.report_items_error(text) from public, anon, authenticated;
grant execute on function public.report_items_error(text) to service_role;

-- 7) Realtime: publish เฉพาะตารางสถานะ (แถวเดียว) — ไม่ publish ตารางข้อมูล
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'items_sync'
  ) then
    alter publication supabase_realtime add table public.items_sync;
  end if;
end $$;
```

## ภาคผนวก ข: สิ่งที่ทดสอบแล้ว

ทดสอบบน PGlite 0.3.14 (เวอร์ชันเดียวกับที่โปรเจ็กต์นี้ใช้) โดยสร้าง role `anon`, `authenticated`, `service_role` และ publication `supabase_realtime` ให้คล้าย Supabase แล้วรันสคริปต์ 2 ครั้ง ผลเป็นดังนี้

1. Realtime publish เฉพาะตารางสถานะ
2. throttle: คำขอแบบคนครั้งที่สองภายใน 10 วินาทีได้ `null` และคำขอแบบอัตโนมัติภายใน 2 นาทีได้ `null`
3. anon เรียก `replace_*`, `insert` และ `update` ไม่ได้ (permission denied)
4. service_role เขียนชุดแรกได้ และบันทึก hash, จำนวนแถว และเวลาสำเร็จ
5. ชุดเดิม: `mark_*_unchanged` ได้ `true` และไม่แตะ `last_success_at` · hash ต่างได้ `false`
6. ชุดเปลี่ยน: แก้แถวที่ค่าเปลี่ยน ลบแถวที่หายไป และเพิ่มแถวใหม่ได้ถูกต้อง
7. ข้อมูลผิดรูปแบบกลางชุด: ฟังก์ชันพัง และข้อมูลเดิมไม่ถูกแก้
8. key ซ้ำในชุดเดียวกัน ถูกปฏิเสธ (Agent ต้องกันก่อนส่ง)
9. anon อ่านตารางข้อมูลได้ตามนโยบาย
10. `report_*_error` บันทึกข้อความสั้นและเวลาได้

**ยังไม่ได้ทดสอบ:** การทำงานบน Supabase จริง (รวม Realtime จริง โควตา และค่าเริ่มต้นของสิทธิ์) และ T-SQL ของฐานต้นทาง
