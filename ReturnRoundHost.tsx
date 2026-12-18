import { useCallback, useState, type ReactNode } from 'react';
import { ReturnRoundContext } from './pageAccess';
import ReturnRoundDialog from './ReturnRoundDialog';
import ReturnRoundNotice from './ReturnRoundNotice';
import { useReturnRoundNotice } from './useReturnRoundNotice';

// ตัวครอบเดียวของฟีเจอร์ "ตารางรอบรถ" — App.tsx ครอบไว้ครั้งเดียวหลังผ่านหน้าล็อกอิน (ถึงรหัสไหนล็อกอินอยู่ก็ได้ครบทุกหน้า)
//  1) ส่งฟังก์ชัน "เปิดหน้าต่างปฏิทิน" ผ่าน ReturnRoundContext ให้ปุ่มวงกลมที่ 3 บน Hero (pageAccess.tsx → HeroLinkRail)
//  2) วาดหน้าต่างปฏิทินเมื่อถูกเปิด · 3) วาดป๊อปอัปแจ้งเตือนเมื่อวันนี้มีรอบจัดสินค้า และ/หรือ รอบรถกลับ (แจ้งแยกตามชนิดรอบ — ตัดสินที่ useReturnRoundNotice)
//     ⚠️ ปุ่มกับหน้าต่างปฏิทินมีให้ทุกรหัส (รวมจัดซื้อ) แต่ป๊อปอัปแจ้งเตือนไม่เด้งให้รหัสจัดซื้อ (ผู้ใช้สั่ง 2026-12-10) — ตัดสินที่ useReturnRoundNotice ไม่ใช่ที่นี่
//
// ทำไมต้องส่งผ่าน context: pageAccess.tsx ห้าม import หน้าต่างนี้ (heroLinks.test.mjs โหลดไฟล์นั้นใน vm ที่ไม่มี .tsx/Supabase)
// ทำไม import แบบ static ไม่ lazy: แท็บที่เปิดค้างข้ามการ deploy จะหาไฟล์ชิ้นส่วนเดิมไม่เจอ (404) แล้วปุ่ม/ป๊อปอัปพังเงียบ ๆ
//   — โปรเจกต์ไม่มี ErrorBoundary รองรับ จึงยอมรับขนาดที่เพิ่ม (~20 KB) แลกกับความไม่พังตอนมี deploy ใหม่
//
// สิทธิ์: canEdit = รหัสคลังสินค้าเท่านั้น — เป็นการคุมที่หน้าจอ ไม่ใช่ความปลอดภัยจริง (anon key เขียนตารางได้ เหมือนทั้งโปรเจกต์)

export interface ReturnRoundHostProps {
  /** รหัสที่ล็อกอินอยู่ (ใช้เป็นกุญแจ "ไม่ต้องแจ้งเตือนอีกวันนี้" ต่อรหัส) */
  profileId: string;
  /** true = เพิ่ม/แก้/ลบรอบได้ (คลังสินค้าเท่านั้น) */
  canEdit: boolean;
  children: ReactNode;
}

export default function ReturnRoundHost({ profileId, canEdit, children }: ReturnRoundHostProps) {
  const [open, setOpen] = useState(false);
  const openDialog = useCallback(() => setOpen(true), []);
  const closeDialog = useCallback(() => setOpen(false), []);
  const { notice, setOff, dismiss } = useReturnRoundNotice(profileId);

  return (
    <ReturnRoundContext.Provider value={openDialog}>
      {children}
      {open && <ReturnRoundDialog canEdit={canEdit} onClose={closeDialog} />}
      {notice && <ReturnRoundNotice notice={notice} onSetOff={setOff} onClose={dismiss} />}
    </ReturnRoundContext.Provider>
  );
}
