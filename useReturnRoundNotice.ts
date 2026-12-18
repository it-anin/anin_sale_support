import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { loadAllRoundsOn } from './returnRoundData';
import {
  ROUND_LABELS, bangkokToday, isNoticeOff, isNoticeProfile, needsNoticeRefresh, noticeFromRows, setNoticeOff, type DateKey, type RoundKind, type TodayNotice,
} from './returnRounds';

// ป๊อปอัปแจ้งเตือน "วันนี้มีรอบจัดสินค้า / รอบรถกลับ" — ทุกรหัสที่ล็อกอินเห็น ยกเว้นรหัสจัดซื้อ
// (2026-12-09: เดิมแจ้งเฉพาะรอบรถกลับ → ผู้ใช้สั่งให้แจ้งแยกตามชนิดรอบ: มีชนิดไหนวันนี้ก็แจ้งชนิดนั้น · มีทั้งสองชนิดก็แจ้งทั้งคู่ในป๊อปอัปเดียว)
// (2026-12-10: ผู้ใช้สั่งไม่ต้องแจ้งเตือนให้รหัสจัดซื้อ — รายชื่อรหัสที่ยกเว้นอยู่ที่ NOTICE_EXCLUDED_PROFILES ใน returnRounds.ts)
//
// เมื่อไรถึงเช็ก (และเด้ง):
//  - ทุกครั้งที่เข้า/รีเฟรชเว็บ และทุกครั้งที่ล็อกอินใหม่ (Host ถูก mount หลังผ่านหน้าล็อกอิน — สลับหน้าในแอปไม่ทำให้เด้งซ้ำ)
//  - แท็บที่เปิดค้างข้ามคืนแล้วกลับมาดูในวันใหม่ ก็เช็กใหม่ 1 ครั้ง (visibilitychange) — วันเดิมสลับแท็บไปมาไม่เช็กซ้ำ
//    → ต่อแท็บมีคำขอไม่เกินวันละ 1 รอบ (รอบละ 2 คำขอเล็ก ๆ ชนิดละ 1) ไม่มี polling/Realtime ไม่กินโควต้า Supabase Free เพิ่มอย่างมีนัย
//  - ติ๊ก "ไม่ต้องแจ้งเตือนอีกวันนี้" แล้ว = ไม่ยิงคำขอเลยทั้งวัน (ประหยัดทั้งคำขอและการรบกวนผู้ใช้) · ติ๊กเดียวปิดทุกชนิดรอบของวันนั้น
//  - รหัสที่ไม่ต้องแจ้งเตือน (จัดซื้อ) = ไม่เช็กเลย: ไม่ยิงคำขอ ไม่ฟัง visibilitychange ไม่เด้ง (ไม่ใช่แค่ซ่อนป๊อปอัป — ไม่เสียคำขอเปล่า)
//
// ความล้มเหลวทุกแบบ (ยังไม่ได้รัน return-round-setup.sql / เน็ตหลุด / สิทธิ์ถูกปฏิเสธ) = ข้ามเงียบ ๆ ไม่ขึ้นข้อความผิดพลาด
// เพราะการแจ้งเตือนเป็นส่วนเสริม ห้ามไปขัดการใช้งานหลักของหน้า — รายละเอียดสาเหตุอยู่ใน console (warn)
// ⚠️ ล้มเหลว "แยกรายชนิด": ตารางของชนิดหนึ่งใช้ไม่ได้ (เช่น picking_rounds ที่ยังไม่ถูกสร้าง) ต้องไม่ทำให้อีกชนิดที่ใช้ได้เงียบไปด้วย
//    — จัดการที่ loadAllRoundsOn (allSettled) · ที่นี่แค่บันทึก warn ต่อชนิดที่ล้ม แล้วแจ้งชนิดที่เหลือตามปกติ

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
    // รหัสที่ไม่ต้องแจ้งเตือน (จัดซื้อ — ผู้ใช้สั่ง 2026-12-10) → ไม่ถามข้อมูล ไม่ฟัง visibilitychange ไม่เด้ง · ไม่มีอะไรต้องถอดตอนออกจากหน้า
    if (!isNoticeProfile(profileId)) return;

    let alive = true; // ออกจากหน้า/สลับรหัสระหว่างรอคำตอบ → ทิ้งผล (ไม่เด้งให้คนผิดรหัส)

    const evaluate = async () => {
      const today = bangkokToday();
      // จดวันที่ "ตั้งใจเช็กแล้ว" ตั้งแต่ต้น แม้คำขอล้ม — กันยิงซ้ำทุกครั้งที่สลับแท็บเมื่อตารางยังไม่ถูกติดตั้ง (ต่อแท็บ ≤ 1 รอบคำขอ/วัน)
      evaluatedOn.current = today;
      // ป๊อปอัปของเมื่อวานที่ยังเปิดค้าง (ปล่อยแท็บทิ้งข้ามคืน) ห้ามค้างข้อความ "วันนี้" ผิดวัน
      setNotice(prev => (prev && prev.date !== today ? null : prev));
      if (isNoticeOff(browserStorage(), profileId, today)) return;
      try {
        const { rows, failures } = await loadAllRoundsOn(supabase, today);
        if (!alive) return;
        for (const kind of Object.keys(failures) as RoundKind[]) {
          console.warn(`[return-rounds] ตรวจ${ROUND_LABELS[kind]}ของวันนี้ไม่สำเร็จ — ข้ามการแจ้งเตือนชนิดนี้`, failures[kind]);
        }
        const found = noticeFromRows(rows, today);
        if (found) setNotice(found);
      } catch (error) {
        // ตาข่ายกันตก: loadAllRoundsOn ไม่ throw ตามปกติ — กันไว้เผื่อมีใครแก้ให้ throw แล้วกลายเป็น unhandled rejection
        console.warn('[return-rounds] ตรวจรอบของวันนี้ไม่สำเร็จ — ข้ามการแจ้งเตือน', error);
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

  // กันซ้ำที่ทางออก: รหัสที่ไม่ได้รับแจ้งต้องไม่มีวันเห็นป๊อปอัป แม้ state จะค้างมาจากรหัสก่อนหน้า (ถ้าวันหน้ามีทางสลับรหัสโดยไม่ผ่านหน้าล็อกอิน)
  return { notice: isNoticeProfile(profileId) ? notice : null, setOff, dismiss };
}
