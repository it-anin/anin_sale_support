# คำสั่ง SSMS ตรวจชนิดของโปรโมชั่น (โปรแถม / โปรลดราคา / ข้อความเงื่อนไข)

ใช้เมื่อสงสัยว่าโปรไหนเป็น **โปรแถม** (มีของแถม เช่น "ซื้อครบมูลค่า แถมสินค้า", "ซื้อ 1 แถม 1" — ไม่ทำป้าย) หรือโปรไหนควรมีป้ายแต่ไม่ขึ้นหน้า Promotion · ผลที่เคยตรวจและกฎที่ใช้: [promotion.md หัวข้อ "โปรแถม"](promotion.md#โปรแถม--ไม่ทำป้าย)

- 🚨 ทุกคำสั่งเป็น `SELECT` อย่างเดียว — MSSQL ของ ProMaxx **ห้ามเพิ่ม/แก้/สร้างอะไรเด็ดขาด** (ข้อ 5 สร้างข้อความคำสั่ง SELECT ออกมาให้ก๊อปไปรัน ไม่ได้รันอะไรเอง)
- รันใน SSMS: New Query → เลือกฐานข้อมูล ProMaxx (ค่าเดียวกับ `MSSQL_DATABASE` ใน `.env`) → รัน **ทีละคำสั่ง** (คลุมเฉพาะคำสั่งนั้นแล้วกด F5) → คลิกขวาที่ตารางผล → **Copy with Headers**
- ข้อ 1–4 ใช้ล็อกอิน `web_readonly` ได้ (ตารางโปรทั้ง 4 + `ITEMS` ให้สิทธิ์ไว้แล้ว) · **ข้อ 5 ต้องใช้ admin** (ไม่งั้นมองไม่เห็นตารางที่ไม่ได้ `GRANT`)
- ผู้ใช้รันครบทั้ง 5 ชุดบน SQL Server จริงสำเร็จเมื่อ 2026-12-02 (รวมข้อ 3 ที่ใช้ `FOR XML`) · ผลที่ได้บันทึกไว้ใน [promotion.md](promotion.md#โปรแถม--ไม่ทำป้าย)
- **ข้อ 6 (หาข้อความ "เงื่อนไข" ของโปร) เพิ่มทีหลัง 2026-12-02** — ข้อ 6.1 และคำสั่งดูแถวตัวอย่างใน 6.2 **ผู้ใช้รันสำเร็จแล้ว 2026-12-02** (ผลบันทึกใน [promotion.md](promotion.md#เงื่อนไขของโปร--บรรทัดใต้ชนิดโปรบนการ์ด)) · ข้อ 6.3–6.5 ผู้ใช้รันสำเร็จแล้วเช่นกัน (2026-12-02 — ผลสรุปใน promotion.md) · **ข้อ 6.6 ผู้ใช้รันสำเร็จแล้วเช่นกัน (2026-12-02 · admin) — เจอว่า x ของ "ทุกๆ x บาท" = `PROCONDITIONVALUE.VALUEA`** (ผลเต็มใน promotion.md) ผู้เขียนเข้า SQL Server ของร้านไม่ได้ จึงเขียนจากชื่อตาราง/คอลัมน์ที่เคยเห็นในผลเท่านั้น ถ้ารัน error ให้ส่งข้อความ error มา (อย่าแก้ฐานข้อมูล)
- ตารางโปรเล็กมาก (ไม่กี่สิบแถว) แต่ ProMaxx เป็น SQL Server Express ที่ POS ทุกสาขาใช้ร่วมกัน — ใส่คำสั่งนี้ก่อน (ติดล็อกเกิน 3 วินาทีให้ยกเลิกเอง ไม่แย่งคิวกับ POS):

```sql
SET LOCK_TIMEOUT 3000;
```

## 1. สรุปต่อโปร (โปรที่ใช้งานอยู่)

ตารางเดียวที่เทียบทุกโปรข้างกัน: รูปแบบ (`PROWIZARDID`), ชนิดผลลัพธ์, จำนวน, จำนวนแถวของแถม (`free_item_rows`) และจำนวนสินค้าที่เข้าร่วมแยกตามประเภท (`sel_I` สินค้าเดี่ยว · `sel_L` รายการ · `sel_G` กลุ่มสินค้า · `list_items` สินค้าในรายการ)

```sql
SELECT P.SYSPROMOTIONID,
       P.PROMOTIONID,
       P.PROMOTIONNAME,
       P.PROWIZARDID,
       P.PRORESULTTYPE,
       P.COUNTINGQUANTITY,
       P.LIMITSAMEITEM,
       P.PRIORITYNO,
       P.FALLITEM,
       CONVERT(char(10), P.BEGDATE, 23) AS beg_date,
       CONVERT(char(10), P.ENDDATE, 23) AS end_date,
       (SELECT COUNT(*) FROM dbo.PROFREEITEM F
         WHERE F.SYSPROMOTIONID = P.SYSPROMOTIONID) AS free_item_rows,
       (SELECT COUNT(*) FROM dbo.PROSELECTITEM S
         WHERE S.SYSPROMOTIONID = P.SYSPROMOTIONID AND S.SELECTITEMTYPE = 'I') AS sel_I,
       (SELECT COUNT(*) FROM dbo.PROSELECTITEM S
         WHERE S.SYSPROMOTIONID = P.SYSPROMOTIONID AND S.SELECTITEMTYPE = 'L') AS sel_L,
       (SELECT COUNT(*) FROM dbo.PROSELECTITEM S
         WHERE S.SYSPROMOTIONID = P.SYSPROMOTIONID AND S.SELECTITEMTYPE = 'G') AS sel_G,
       (SELECT COUNT(*) FROM dbo.PROSELECTITEMLIST L
         WHERE L.SYSPROMOTIONID = P.SYSPROMOTIONID) AS list_items
FROM dbo.PROMOTION AS P
WHERE P.FACTIVE = 1
  AND P.ENDDATE >= CAST(GETDATE() AS date)
ORDER BY P.SYSPROMOTIONID;
```

## 2. ของแถมของแต่ละโปร (`PROFREEITEM`)

โปรไหนมีแถวในนี้ = โปรนั้นมีของแถม · `free_sku`/`free_name` = สินค้าที่แถม

```sql
SELECT P.SYSPROMOTIONID,
       P.PROMOTIONNAME,
       F.*,
       I.ITEMID   AS free_sku,
       I.ITEMNAME AS free_name
FROM dbo.PROMOTION AS P
JOIN dbo.PROFREEITEM AS F ON F.SYSPROMOTIONID = P.SYSPROMOTIONID
LEFT JOIN dbo.ITEMS AS I ON I.SYSITEMID = F.SYSITEMID
WHERE P.FACTIVE = 1
  AND P.ENDDATE >= CAST(GETDATE() AS date)
ORDER BY P.SYSPROMOTIONID, I.ITEMID;
```

## 3. เทียบทุกคอลัมน์ของ `PROMOTION` — แสดงเฉพาะคอลัมน์ที่ค่าต่างกัน

คลี่ทุกคอลัมน์เป็นแถวแล้วคัดเฉพาะที่ค่าไม่เหมือนกันระหว่างโปรที่ใช้งานอยู่ (ไม่ต้องไล่ดูทีละช่อง) · โปรที่ไม่มีค่าในคอลัมน์นั้นขึ้น `NULL` · ใช้ `FOR XML` เพื่อคลี่คอลัมน์โดยไม่ต้องรู้ชื่อคอลัมน์ล่วงหน้า

```sql
;WITH kv AS (
    SELECT P.SYSPROMOTIONID,
           N.c.value('local-name(.)', 'nvarchar(128)') AS col_name,
           N.c.value('.', 'nvarchar(4000)')            AS col_value
    FROM dbo.PROMOTION AS P
    CROSS APPLY (
        SELECT P2.*
        FROM dbo.PROMOTION AS P2
        WHERE P2.SYSPROMOTIONID = P.SYSPROMOTIONID
        FOR XML PATH(''), TYPE
    ) AS R(x)
    CROSS APPLY R.x.nodes('/*') AS N(c)
    WHERE P.FACTIVE = 1
      AND P.ENDDATE >= CAST(GETDATE() AS date)
),
act AS (
    SELECT SYSPROMOTIONID, PROMOTIONNAME
    FROM dbo.PROMOTION
    WHERE FACTIVE = 1
      AND ENDDATE >= CAST(GETDATE() AS date)
),
diff AS (
    SELECT d.col_name
    FROM kv AS d
    WHERE d.col_name NOT IN ('SYSPROMOTIONID', 'PROMOTIONID', 'PROMOTIONNAME')
    GROUP BY d.col_name
    HAVING COUNT(DISTINCT d.col_value) > 1
        OR COUNT(*) < (SELECT COUNT(*) FROM act)
)
SELECT df.col_name,
       a.SYSPROMOTIONID,
       a.PROMOTIONNAME,
       kv.col_value
FROM diff AS df
CROSS JOIN act AS a
LEFT JOIN kv ON kv.col_name = df.col_name
            AND kv.SYSPROMOTIONID = a.SYSPROMOTIONID
ORDER BY df.col_name, a.SYSPROMOTIONID;
```

ถ้าข้อ 3 error ให้ใช้แบบนี้แทน แล้วเทียบแถวด้วยตา:

```sql
SELECT *
FROM dbo.PROMOTION
WHERE FACTIVE = 1
  AND ENDDATE >= CAST(GETDATE() AS date)
ORDER BY SYSPROMOTIONID;
```

## 4. โปรย้อนหลังทั้งหมด (รวมที่หมดอายุ/ปิดใช้งาน) แยกตาม รูปแบบ × ผลลัพธ์ × มีของแถมไหม

ใช้ตรวจว่ากฎที่เลือกเชื่อถือได้จริง ไม่ใช่บังเอิญเพราะตอนนี้มีโปรไม่กี่ตัว · `has_free_item = 1` คือมีแถวใน `PROFREEITEM`

```sql
SELECT X.PROWIZARDID,
       X.PRORESULTTYPE,
       X.has_free_item,
       COUNT(*)                              AS promos,
       MIN(X.PROMOTIONNAME)                  AS example_name_a,
       MAX(X.PROMOTIONNAME)                  AS example_name_b,
       MAX(CONVERT(char(10), X.ENDDATE, 23)) AS latest_end_date
FROM (
    SELECT P.PROWIZARDID,
           P.PRORESULTTYPE,
           P.PROMOTIONNAME,
           P.ENDDATE,
           CASE WHEN EXISTS (SELECT 1 FROM dbo.PROFREEITEM F
                              WHERE F.SYSPROMOTIONID = P.SYSPROMOTIONID)
                THEN 1 ELSE 0 END AS has_free_item
    FROM dbo.PROMOTION AS P
) AS X
GROUP BY X.PROWIZARDID, X.PRORESULTTYPE, X.has_free_item
ORDER BY X.PROWIZARDID, X.PRORESULTTYPE, X.has_free_item;
```

## 5. หาตารางลูกอื่นของโปร (ต้องใช้ admin)

คำสั่งนี้ **สร้างข้อความคำสั่ง SELECT** ออกมาหนึ่งแถวต่อตารางที่มีคอลัมน์ `SYSPROMOTIONID` ก๊อปทั้งคอลัมน์ `run_me` ไปวางในหน้าต่างใหม่แล้วรันทีเดียว จะได้ข้อมูลของโปรที่ใช้งานอยู่ทีละตาราง (ใช้หาว่ายอด 490 ฯลฯ เก็บไว้ที่ไหน) · ผลที่เคยได้: `PROFREEITEM`, `PROSELECTITEM`, `PROSELECTITEMLIST`

```sql
SELECT 'SELECT ''' + c.TABLE_NAME + ''' AS tbl, * FROM '
     + QUOTENAME(c.TABLE_SCHEMA) + '.' + QUOTENAME(c.TABLE_NAME)
     + ' WHERE SYSPROMOTIONID IN (SELECT SYSPROMOTIONID FROM dbo.PROMOTION'
     + ' WHERE FACTIVE = 1 AND ENDDATE >= CAST(GETDATE() AS date));' AS run_me
FROM INFORMATION_SCHEMA.COLUMNS AS c
JOIN INFORMATION_SCHEMA.TABLES AS t
  ON t.TABLE_SCHEMA = c.TABLE_SCHEMA
 AND t.TABLE_NAME   = c.TABLE_NAME
 AND t.TABLE_TYPE   = 'BASE TABLE'
WHERE c.COLUMN_NAME = 'SYSPROMOTIONID'
  AND c.TABLE_NAME <> 'PROMOTION'
ORDER BY c.TABLE_NAME;
```

## 6. หาข้อความ "เงื่อนไข" ของโปร (บรรทัดใต้ชนิดโปรบนการ์ดหน้า Promotion)

ผู้ใช้ขอให้การ์ดโปรบอกเงื่อนไขเหมือนที่ ProMaxx แสดง (เช่น `1-31 DEC 2026` = "ได้ส่วนลดทุกชิ้น", `BMSs 490 free S00159` = "ทุกๆ x บาท") แต่ฐานข้อมูลเก็บเป็น **เลขตัวเลือก** (`OPTCONDITIONVALUE`, `OPTPRODISCITEM` ในตาราง `PROMOTION`) ยังไม่เคยเห็นข้อความเงื่อนไขเป็นตัวอักษรในตารางใดเลย — ข้อความที่ขึ้นหน้าเว็บอยู่ตอนนี้มี 3 ชุด (21/3/4 "ได้ส่วนลดทุกชิ้น" · 11/1/1 "ลดเฉพาะ x บาทแรก" และ 11/2/1 "ซื้อครบ x บาท" — ProMaxx เรียกชุด 11/2/1 ว่า "ทุกๆ x บาท") โดย **ชุด 11/1/1 และ 11/2/1 เป็นการ์ดข้อมูลอย่างเดียว กดเข้าไปพิมพ์ป้ายไม่ได้** ตามคำสั่งผู้ใช้ (2026-12-03) · วิธีที่ง่ายที่สุดคือ **เทียบทีละ "ชุดค่า"** กับหน้าจอ ProMaxx:

### 6.1 ชุดค่าตัวเลือกที่มีในร้านทั้งหมด (ใช้ `web_readonly` ได้ · เบามาก ตาราง `PROMOTION` มีไม่กี่สิบแถว)

```sql
SET LOCK_TIMEOUT 3000;
SELECT P.PROWIZARDID,
       P.OPTCONDITIONVALUE,
       P.OPTPRODISCITEM,
       COUNT(*)                              AS promos,
       MIN(P.PROMOTIONNAME)                  AS example_name_a,
       MAX(P.PROMOTIONNAME)                  AS example_name_b,
       MAX(CONVERT(char(10), P.ENDDATE, 23)) AS latest_end_date
FROM dbo.PROMOTION AS P
GROUP BY P.PROWIZARDID, P.OPTCONDITIONVALUE, P.OPTPRODISCITEM
ORDER BY P.PROWIZARDID, P.OPTCONDITIONVALUE, P.OPTPRODISCITEM;
```

แต่ละแถว = 1 ชุดค่า · **ขั้นต่อไป:** เปิดโปรตัวอย่าง (`example_name_a`) ของแต่ละชุดใน ProMaxx แล้วจดข้อความ "เงื่อนไข" ที่หน้าจอแสดง (หรือแคปภาพ) → ส่ง "ชุดค่า → ข้อความ" มา ผู้พัฒนาจะเพิ่มในตาราง `CONDITION_RULES` (`promotionRows.ts`) — เว็บ deploy เองไม่ต้องไปแก้ Agent ที่ร้าน · ชุดที่ถูกยืนยันแล้วดูตารางใน [promotion.md](promotion.md#เงื่อนไขของโปร--บรรทัดใต้ชนิดโปรบนการ์ด)

### 6.2 หาที่เก็บ "จำนวนเงิน x" ของข้อความอย่าง "ทุกๆ x บาท"

เลข 490 ของโปร `BMSs 490 free S00159` ไม่อยู่ในตาราง `PROMOTION` (ข้อ 3 เทียบทุกคอลัมน์แล้ว) — ต้องอยู่ในตารางลูก · **ก่อนอื่นดูแถวตัวอย่างของตารางลูกที่ Agent อ่านอยู่แล้ว** (ใช้ `web_readonly` ได้ · `TOP` จำกัดจำนวนแถว) แล้วหาคอลัมน์ที่มีเลข 490:

```sql
SET LOCK_TIMEOUT 3000;
SELECT TOP 5 'PROSELECTITEM' AS tbl, * FROM dbo.PROSELECTITEM WHERE SYSPROMOTIONID = 306 ORDER BY SELECTITEMNO;
SELECT TOP 5 'PROSELECTITEM' AS tbl, * FROM dbo.PROSELECTITEM WHERE SYSPROMOTIONID = 307 ORDER BY SELECTITEMNO;
SELECT 'PROFREEITEM' AS tbl, * FROM dbo.PROFREEITEM WHERE SYSPROMOTIONID IN (305, 306);
```

(รันทีละคำสั่ง — คลุมเฉพาะบรรทัดนั้นแล้วกด F5 · เลข 305/306/307 = `SYSPROMOTIONID` ของ `200776 MYBACIN` / `BMSs 490 free S00159` / `1-31 DEC 2026` ตามผลข้อ 1)

**ผลที่ได้ (2026-12-02):** เลข 490 **ไม่อยู่** ใน 5 แถวแรกของ `PROSELECTITEM` (คอลัมน์ `CONVALUE` = 0.0000 ทุกแถว) หรือ `PROFREEITEM` (มีแต่จำนวนของแถม 1) → ต้องอยู่ในตารางอื่นที่ล็อกอิน `web_readonly` อาจมองไม่เห็น (`INFORMATION_SCHEMA` แสดงเฉพาะวัตถุที่ล็อกอินนั้นมีสิทธิ์) — ดูข้อ 6.3

### 6.3 หาตารางอื่นของโปรที่ล็อกอิน `web_readonly` มองไม่เห็น (**ต้องใช้ admin** · ✅ รันแล้ว 2026-12-02 ได้ 28 ตาราง)

`PROFREEITEM` มีคอลัมน์ `SYSRESULTSETNO` ซึ่งบอกว่ามี "ชุดผลลัพธ์/เงื่อนไข" ผูกด้วยเลขชุดนี้ — คำสั่งนี้หาทุกตารางที่มีคอลัมน์ `SYSRESULTSETNO` หรือ `SYSPROMOTIONID` (อ่านแค่รายชื่อใน catalog ไม่แตะข้อมูลจริง):

```sql
SELECT DISTINCT c.TABLE_NAME
FROM INFORMATION_SCHEMA.COLUMNS AS c
JOIN INFORMATION_SCHEMA.TABLES AS t
  ON t.TABLE_SCHEMA = c.TABLE_SCHEMA
 AND t.TABLE_NAME   = c.TABLE_NAME
 AND t.TABLE_TYPE   = 'BASE TABLE'
WHERE c.COLUMN_NAME IN ('SYSRESULTSETNO', 'SYSPROMOTIONID')
ORDER BY c.TABLE_NAME;
```

ส่งรายชื่อกลับมา — ตารางที่ไม่ใช่ `PROMOTION` / `PROSELECTITEM` / `PROSELECTITEMLIST` / `PROFREEITEM` คือผู้ต้องสงสัย (ชื่อแนว "ผลลัพธ์/เงื่อนไข") แล้วค่อยดูแถวของโปร 306 ในตารางนั้นด้วย `SELECT TOP 5 * FROM dbo.<ชื่อตาราง> WHERE SYSPROMOTIONID = 306;` · ตารางใหม่ที่ Agent จะอ่านต้อง `GRANT SELECT` ให้ `web_readonly` และบันทึกใน [mssql-readonly-grants.md](mssql-readonly-grants.md) ก่อนเสมอ (เทสเทียบตารางใน SQL กับเอกสารนั้นให้ครบ)

### 6.4 `CONVALUE` ของ `PROSELECTITEM` มีโปรไหนใช้บ้าง (ใช้ `web_readonly` ได้ · เบา · ✅ รันแล้ว — ทุกโปร 0.0000)

ข้อ 6.2 ดูได้แค่ 5 แถวแรกของโปร 306 — คำสั่งนี้สรุปทุกโปรว่ามีแถวไหนที่ `CONVALUE` ไม่ใช่ 0 ไหม (ถ้ามี อาจเป็นจำนวนเงิน/จำนวนชิ้นของโปรแบบ "ตาม Item"):

```sql
SET LOCK_TIMEOUT 3000;
SELECT SYSPROMOTIONID, COUNT(*) AS items, MIN(CONVALUE) AS min_conv, MAX(CONVALUE) AS max_conv
FROM dbo.PROSELECTITEM
GROUP BY SYSPROMOTIONID
ORDER BY SYSPROMOTIONID;
```

### 6.5 รายชื่อโปรทั้ง 15 โปร พร้อมชุดค่า วันสิ้นสุด และเป็นโปรแถมหรือไม่ (ใช้ `web_readonly` ได้ · 15 แถว · ✅ รันแล้ว — ผลอยู่ใน promotion.md)

ใช้เลือกว่าจะเปิดโปรไหนใน ProMaxx เพื่ออ่านข้อความ "เงื่อนไข" ของแต่ละชุดค่า และใช้ `SYSPROMOTIONID` ที่ได้ไปถามตารางในข้อ 6.3:

```sql
SET LOCK_TIMEOUT 3000;
SELECT P.SYSPROMOTIONID, P.PROMOTIONNAME, P.PROWIZARDID, P.OPTCONDITIONVALUE, P.OPTPRODISCITEM,
       CONVERT(char(10), P.ENDDATE, 23) AS end_date,
       CASE WHEN EXISTS (SELECT 1 FROM dbo.PROFREEITEM F WHERE F.SYSPROMOTIONID = P.SYSPROMOTIONID)
            THEN 1 ELSE 0 END AS has_free_item
FROM dbo.PROMOTION AS P
ORDER BY P.PROWIZARDID, P.OPTCONDITIONVALUE, P.OPTPRODISCITEM, P.SYSPROMOTIONID;
```

### 6.6 ดูข้อมูลของตาราง `PROCONDITIONVALUE` และ `PRORESULTSET` (**ต้องใช้ admin** — `web_readonly` ยังไม่มีสิทธิ์ตารางเหล่านี้ · ✅ รันแล้ว 2026-12-02)

ผล 6.3 เจอสองตารางนี้ที่ชื่อบอกว่าน่าจะเก็บ "ค่าเงื่อนไข" (จำนวนเงิน/จำนวนชิ้น) และ "ชุดผลลัพธ์" ของโปร — **ยังไม่เคยเห็นคอลัมน์หรือข้อมูลจริง** คำสั่งนี้ดึงแถวล่าสุด 60 แถวเรียงจากเลขโปรมากไปน้อย (จึงมีโปร 307, 306 … อยู่ด้านบน) `*` แสดงทุกคอลัมน์ให้เห็นชื่อ · `, 'ชื่อตาราง' AS tbl` ต่อท้ายไว้ให้ปะผลแล้วรู้ว่าเป็นตารางไหน · รันทีละคำสั่ง (คลุมเฉพาะบรรทัดนั้นแล้วกด F5):

```sql
SET LOCK_TIMEOUT 3000;
SELECT TOP 60 *, 'PROCONDITIONVALUE' AS tbl FROM dbo.PROCONDITIONVALUE ORDER BY 1 DESC;
```

```sql
SET LOCK_TIMEOUT 3000;
SELECT TOP 60 *, 'PRORESULTSET' AS tbl FROM dbo.PRORESULTSET ORDER BY 1 DESC;
```

สิ่งที่มองหา: แถวของโปร 306 (`BMSs 490 free S00159` — ควรเห็นเลข 490 ตรงไหนสักคอลัมน์) · แถวของโปร 307 (`1-31 DEC 2026` — เงื่อนไขของโปรลดราคารายเดือนหน้าตาเป็นอย่างไร) · แถวของโปร 296 (`VISTRA AUG2026` — โปรที่ไม่ใช่โปรแถมในชุดเดียวกับ 306) · หน่วยของตัวเลข (บาท/ชิ้น) อยู่คอลัมน์ไหนหรือกำหนดจากรูปแบบโปร · ถ้าจะให้ Agent อ่านตารางนี้ต้อง `GRANT SELECT` ให้ `web_readonly` และบันทึกใน [mssql-readonly-grants.md](mssql-readonly-grants.md) ก่อน (ผู้ใช้เป็นคนรัน GRANT — Agent/ผู้เขียนห้ามแตะฐานข้อมูล)

**ผลที่ได้ (2026-12-02):** `PROCONDITIONVALUE` มี 1 แถวต่อโปร — `VALUEA` ของโปร 306 = **490**, 294 = 890, 285 = 1490, 296 = 999, 305 = 65 (ตรงกับตัวเลขในชื่อโปรทุกตัว) · `OPERATOR` = `>=` ทุกแถว · โปรหลายชิ้น/รายเดือน `VALUEA` = 1 · `PRORESULTSET` ทุกแถวเหมือนกัน ไม่มีข้อมูลที่ใช้ · **Agent อ่านเฉพาะ `SYSPROMOTIONID`, `SYSCONDITIONNO`, `VALUEA`, `OPERATOR` ของ `PROCONDITIONVALUE`** (`PROMOTION_CONDITION_SQL`) — ต้อง `GRANT SELECT ON dbo.PROCONDITIONVALUE TO web_readonly;` ก่อน (สคริปต์และ query ตรวจสิทธิ์ใน [mssql-readonly-grants.md](mssql-readonly-grants.md))

> ทางลัดที่ไม่ต้องแตะ SQL Server เลย: แคปภาพหน้าจอ ProMaxx ที่แสดงเงื่อนไขของโปรตัวอย่างแต่ละชุดค่า (โดยเฉพาะ `BMSs 490 free S00159` ที่เห็นคำว่า "ทุกๆ … บาท" และตำแหน่งที่กรอกเลข 490) ส่งมา — ได้ข้อความตรงตัวทันที และเห็นว่าหน้าจอเก็บตัวเลขไว้ที่ส่วนไหนของโปร

## ทางลัดฝั่ง Supabase (ไม่แตะ MSSQL ของ POS)

Agent ซิงค์โปรที่ใช้งานอยู่ขึ้น Supabase ไว้แล้ว — รันใน Supabase → SQL Editor จะเห็นรูปแบบโปร จำนวนที่ต้องซื้อ และจำนวนแถวที่มีราคาโปรต่อโปร โดยไม่ต้องใช้ SSMS · ⚠️ `free_qty_max` ตรงนี้ผูกกับ "ของแถมเป็นสินค้าตัวเดียวกับที่เข้าร่วมโปร" จึงไม่เห็นของแถมต่างตัวอย่าง `S00159` (ใช้ข้อ 2 แทน) · หลังเปิดใช้กฎโปรแถม โปรแถมจะไม่อยู่ในตารางนี้อีก

```sql
select sys_promotion_id,
       promo_code,
       promo_name,
       wizard_id,
       result_type,
       priority_no,
       count(*)           as total_rows,
       count(promo_price) as rows_with_price,
       min(buy_qty)       as buy_qty_min,
       max(buy_qty)       as buy_qty_max,
       max(free_qty)      as free_qty_max,
       max(limit_qty)     as limit_qty_max,
       min(beg_date)      as beg_date,
       max(end_date)      as end_date
from public.promotion_items
group by sys_promotion_id, promo_code, promo_name, wizard_id, result_type, priority_no
order by sys_promotion_id;
```

และดูชุดค่าตัวเลือกของโปรที่ใช้งานอยู่ (หลัง Agent รุ่นเงื่อนไขซิงค์แล้ว · ไม่รวมโปรแถมที่ถูกตัด) — เทียบกับข้อความ "เงื่อนไข" ใน ProMaxx ได้โดยไม่ต้องใช้ SSMS:

```sql
select wizard_id, opt_condition_value, opt_discount_item,
       count(*) as total_rows, min(promo_name) as example_promo
from public.promotion_items
group by wizard_id, opt_condition_value, opt_discount_item
order by wizard_id, opt_condition_value, opt_discount_item;
```

## อ่านผลอย่างไร

เลขรูปแบบโปร (`PROWIZARDID`): 11 = ครบมูลค่า · 12 = ครบมูลค่าตามช่วง · 13 = ครบมูลค่าตาม Item · 21 = หลายชิ้นครบจำนวนรวม · 22 = หลายชิ้นตามช่วง · 23 = ครบจำนวนตาม Item

| ถ้าเห็น | แปลว่า |
| --- | --- |
| `free_item_rows` > 0 (รูปแบบโปรใดก็ได้ — ครบมูลค่า 11–13 หรือ "ซื้อ 1 แถม 1" 21–23) | **โปรแถม** — Agent ตัดโปรนี้ (ไม่ทำป้าย) ผู้ใช้สั่ง 2026-12-02 |
| `free_item_rows` = 0 | ไม่ใช่โปรแถม — Agent ส่งขึ้นหน้า Promotion ตามปกติ (ถ้ามีราคาระดับ 9) |
| `PRORESULTTYPE`, `COUNTINGQUANTITY` | เท่ากันทุกโปร (`P`, `1`) ใช้แยกอะไรไม่ได้ |
| `OPTCONDITIONVALUE`, `OPTPRODISCITEM`, `FNOTJOINTOTHERPROMOTION` ต่างกันระหว่างโปร | ยังไม่ทราบความหมายของเลขแต่ละตัว อย่าเดา · **ห้ามใช้ตัดสินโปรแถม/ตัดโปร** · `OPTCONDITIONVALUE` + `OPTPRODISCITEM` ใช้แสดงบรรทัดเงื่อนไขบนการ์ดผ่านชุดค่าที่ผู้ใช้ยืนยันข้อความแล้วเท่านั้น (ข้อ 6) |
| ข้อ 2 ว่างทั้งที่โปรเป็นโปรแถมใน ProMaxx | ของแถมอาจเก็บที่อื่น → ใช้ข้อ 5 หาตาราง |
