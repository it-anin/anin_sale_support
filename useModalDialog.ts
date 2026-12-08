import { useLayoutEffect, type RefObject } from 'react';

/**
 * เปิด <dialog> แบบ modal ตอน mount และปิดตอน unmount — ใช้ showModal() ของเบราว์เซอร์
 * ได้ครบโดยไม่ต้องเขียนเอง: ดักโฟกัสไว้ในหน้าต่าง, ทำให้หน้าหลังเป็น inert (กดไม่ได้), ปุ่ม Esc, และคืนโฟกัสให้ปุ่มที่กดเปิด
 * และ "ไม่ปิดเมื่อคลิกฉากหลัง" (ตรงกับกติกาของโปรเจกต์: ปิดได้ด้วย ✕/Esc เท่านั้น — ดู Edit Price / Admin modal)
 *
 * ⚠️ ต้องเป็น useLayoutEffect: cleanup ของ layout effect รันก่อน React ถอด <dialog> ออกจาก DOM จึงเรียก close() ทัน
 *    (useEffect ช้าเกินไป — dialog ถูกถอดไปแล้วเบราว์เซอร์ไม่คืนโฟกัสให้ปุ่มเดิม)
 * ⚠️ `if (!dialog.open)`: StrictMode (dev) รัน effect ซ้ำ และ showModal() บน dialog ที่เปิดอยู่จะ throw InvalidStateError
 * data-autofocus: ใส่ที่ element ภายในเพื่อบอกว่าให้โฟกัสตัวนี้ตอนเปิด (ไม่ใส่ = เบราว์เซอร์เลือกตัวแรกที่โฟกัสได้ให้)
 *    ไม่ใช้ attribute autofocus ของ HTML เพราะ React ไม่ได้เขียนมันลง DOM ตอน render ฝั่งไคลเอนต์
 */
export function useModalDialog(ref: RefObject<HTMLDialogElement>): void {
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [ref]);
}
