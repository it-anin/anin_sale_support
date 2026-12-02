# คำสั่ง SSMS ตรวจชนิดของโปรโมชั่น (โปรแถม / โปรลดราคา)

ใช้เมื่อสงสัยว่าโปรไหนเป็น **โปรแถม** (มีของแถม เช่น "ซื้อครบมูลค่า แถมสินค้า", "ซื้อ 1 แถม 1" — ไม่ทำป้าย) หรือโปรไหนควรมีป้ายแต่ไม่ขึ้นหน้า Promotion · ผลที่เคยตรวจและกฎที่ใช้: [promotion.md หัวข้อ "โปรแถม"](promotion.md#โปรแถม--ไม่ทำป้าย)

- 🚨 ทุกคำสั่งเป็น `SELECT` อย่างเดียว — MSSQL ของ ProMaxx **ห้ามเพิ่ม/แก้/สร้างอะไรเด็ดขาด** (ข้อ 5 สร้างข้อความคำสั่ง SELECT ออกมาให้ก๊อปไปรัน ไม่ได้รันอะไรเอง)
- รันใน SSMS: New Query → เลือกฐานข้อมูล ProMaxx (ค่าเดียวกับ `MSSQL_DATABASE` ใน `.env`) → รัน **ทีละคำสั่ง** (คลุมเฉพาะคำสั่งนั้นแล้วกด F5) → คลิกขวาที่ตารางผล → **Copy with Headers**
- ข้อ 1–4 ใช้ล็อกอิน `web_readonly` ได้ (ตารางโปรทั้ง 4 + `ITEMS` ให้สิทธิ์ไว้แล้ว) · **ข้อ 5 ต้องใช้ admin** (ไม่งั้นมองไม่เห็นตารางที่ไม่ได้ `GRANT`)
- ผู้ใช้รันครบทั้ง 5 ชุดบน SQL Server จริงสำเร็จเมื่อ 2026-12-02 (รวมข้อ 3 ที่ใช้ `FOR XML`) · ผลที่ได้บันทึกไว้ใน [promotion.md](promotion.md#โปรแถม--ไม่ทำป้าย)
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

## อ่านผลอย่างไร

เลขรูปแบบโปร (`PROWIZARDID`): 11 = ครบมูลค่า · 12 = ครบมูลค่าตามช่วง · 13 = ครบมูลค่าตาม Item · 21 = หลายชิ้นครบจำนวนรวม · 22 = หลายชิ้นตามช่วง · 23 = ครบจำนวนตาม Item

| ถ้าเห็น | แปลว่า |
| --- | --- |
| `free_item_rows` > 0 (รูปแบบโปรใดก็ได้ — ครบมูลค่า 11–13 หรือ "ซื้อ 1 แถม 1" 21–23) | **โปรแถม** — Agent ตัดโปรนี้ (ไม่ทำป้าย) ผู้ใช้สั่ง 2026-12-02 |
| `free_item_rows` = 0 | ไม่ใช่โปรแถม — Agent ส่งขึ้นหน้า Promotion ตามปกติ (ถ้ามีราคาระดับ 9) |
| `PRORESULTTYPE`, `COUNTINGQUANTITY` | เท่ากันทุกโปร (`P`, `1`) ใช้แยกอะไรไม่ได้ |
| `OPTCONDITIONVALUE`, `OPTPRODISCITEM`, `FNOTJOINTOTHERPROMOTION` ต่างกันระหว่างโปร | ยังไม่ทราบความหมาย อย่าเดา · ใช้เป็นข้อมูลประกอบเท่านั้น |
| ข้อ 2 ว่างทั้งที่โปรเป็นโปรแถมใน ProMaxx | ของแถมอาจเก็บที่อื่น → ใช้ข้อ 5 หาตาราง |
