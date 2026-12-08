import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { loadRoundOn } from './returnRoundData';
import {
  bangkokToday, isNoticeOff, needsNoticeRefresh, noticeFromRows, setNoticeOff, type DateKey, type TodayNotice,
} from './returnRounds';

// ป๊อปอัปแจ้งเตือน "วันนี้มีรอบรถกลับ" — ทุกรหัสที่ล็อกอินเห็น
//
// เมื่อไรถึงเช็ก (และเด้ง):
//  - ทุกครั้งที่เข้า/รีเฟรชเว็บ และทุกครั้งที่ล็อกอินใหม่ (Host ถูก mount หลังผ่านหน้าล็อกอิน — สลับหน้าในแอปไม่ทำให้เด้งซ้ำ)
//  - แท็บที่เปิดค้างข้ามคืนแล้วกลับมาดูในวันใหม่ ก็เช็กใหม่ 1 ครั้ง (visibilitychange) — วันเดิมสลับแท็บไปมาไม่เช็กซ้ำ
//    → ต่อแท็บมีคำขอไม่เกินวันละ 1 ครั้ง ไม่มี polling/Realtime ไม่กินโควต้า Supabase Free เพิ่มอย่างมีนัย
//  - ติ๊ก "ไม่ต้องแจ้งเตือนอีกวันนี้" แล้ว = ไม่ยิงคำขอเลยทั้งวัน (ประหยัดทั้งคำขอและการรบกวนผู้ใช้)
//
// ความล้มเหลวทุกแบบ (ยังไม่ได้รัน return-round-setup.sql / เน็ตหลุด / สิทธิ์ถูกปฏิเสธ) = ข้ามเงียบ ๆ ไม่ขึ้นข้อความผิดพลาด
// เพราะการแจ้งเตือนเป็นส่วนเสริม ห้ามไปขัดการใช้งานหลักของหน้า — รายละเอียดสาเหตุอยู่ใน console (warn)

export interface ReturnRoundNoticeState {
  /** ข้อมูลที่ต้องแสดง · null = ไม่มีอะไรต้องเด้ง (ไม่มีรอบวันนี้/ปิดไว้แล้ว/ปิดป๊อปอัปไปแล้ว) */
  notice: TodayNotice | null;
  /** ติ๊ก / เอาติ๊กออกช่อง "ไม่ต้องแจ้งเตือนอีกวันนี้" (บันทึกทันที) — คืน false เมื่อเบราว์เซอร์เก็บค่าไม่ได้ */
  setOff: (off: boolean) => boolean;
  /** ปิดป๊อปอัปรอบนี้ — ไม่ได้จำว่าปิดทั้งวัน (เข้าเว็บครั้งหน้ายังเด้งอีก ยกเว้นติ๊กช่องข้างบน) */
  dismiss: () => void;
}

/** localStorage อาจ throw แค่ตอน "เข้าถึง" (บล็อกคุกกี้/โหมดส่วนตัวบางแบบ) จึงห่อไว้ที่เดียว */
function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function useReturnRoundNotice(profileId: string): ReturnRoundNoticeState {
  const [notice, setNotice] = useState<TodayNotice | null>(null);
  const evaluatedOn = useRef<DateKey | null>(null);
  const noticeDate = useRef<DateKey | null>(null);
  noticeDate.current = notice?.date ?? null;

  useEffect(() => {
    let alive = true; // ออกจากหน้า/สลับรหัสระหว่างรอคำตอบ → ทิ้งผล (ไม่เด้งให้คนผิดรหัส)

    const evaluate = async () => {
      const today = bangkokToday();
      // จดวันที่ "ตั้งใจเช็กแล้ว" ตั้งแต่ต้น แม้คำขอล้ม — กันยิงซ้ำทุกครั้งที่สลับแท็บเมื่อตารางยังไม่ถูกติดตั้ง (ต่อแท็บ ≤ 1 คำขอ/วัน)
      evaluatedOn.current = today;
      // ป๊อปอัปของเมื่อวานที่ยังเปิดค้าง (ปล่อยแท็บทิ้งข้ามคืน) ห้ามค้างข้อความ "วันนี้" ผิดวัน
      setNotice(prev => (prev && prev.date !== today ? null : prev));
      if (isNoticeOff(browserStorage(), profileId, today)) return;
      try {
        const row = await loadRoundOn(supabase, today);
        if (!alive) return;
        const found = noticeFromRows(row ? [row] : [], today);
        if (found) setNotice(found);
      } catch (error) {
        console.warn('[return-rounds] ตรวจรอบรถกลับของวันนี้ไม่สำเร็จ — ข้ามการแจ้งเตือน', error);
      }
    };

    void evaluate();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && needsNoticeRefresh(evaluatedOn.current, bangkokToday())) void evaluate();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [profileId]);

  const setOff = useCallback((off: boolean): boolean => {
    const date = noticeDate.current;
    return date ? setNoticeOff(browserStorage(), profileId, date, off) : false;
  }, [profileId]);
  const dismiss = useCallback(() => setNotice(null), []);

  return { notice, setOff, dismiss };
}
