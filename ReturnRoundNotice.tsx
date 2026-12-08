import { useId, useRef, useState } from 'react';
import { IconReturnRound } from './pageAccess';
import { useModalDialog } from './useModalDialog';
import { formatLongDate, type TodayNotice } from './returnRounds';
import './ReturnRound.css';

// ป๊อปอัปแจ้งเตือน "วันนี้มีรอบรถกลับ" — เด้งเมื่อเข้าเว็บ (เงื่อนไขอยู่ใน useReturnRoundNotice)
// ปิดได้ด้วย ✕ / Esc / [รับทราบ] เท่านั้น (ไม่ปิดเมื่อคลิกฉากหลัง — ตรงกับ modal อื่นของโปรเจกต์)
// ช่องติ๊ก "ไม่ต้องแจ้งเตือนอีกวันนี้" บันทึกทันทีที่ติ๊ก (ไม่ต้องกดปุ่มอื่นเพื่อยืนยัน) และเอาติ๊กออกได้ — จำไว้ต่อรหัส+วัน ในเบราว์เซอร์เครื่องนี้

export interface ReturnRoundNoticeProps {
  notice: TodayNotice;
  /** บันทึก/ลบการปิดแจ้งเตือนของวันนี้ — คืน false เมื่อเบราว์เซอร์เก็บค่าไม่ได้ */
  onSetOff: (off: boolean) => boolean;
  onClose: () => void;
}

export default function ReturnRoundNotice({ notice, onSetOff, onClose }: ReturnRoundNoticeProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  // เริ่มเป็นไม่ติ๊กเสมอ: ถ้าวันนี้ติ๊กไว้แล้ว ป๊อปอัปนี้จะไม่ถูกแสดงตั้งแต่ต้น
  const [off, setOff] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  useModalDialog(dialogRef);

  const toggle = (next: boolean) => {
    setOff(next);
    setSaveFailed(!onSetOff(next));
  };

  return (
    <dialog
      ref={dialogRef}
      className="rr-notice"
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
      // Esc: ห้ามให้เบราว์เซอร์ปิดเอง — เรียกปิดผ่านสถานะของแอปให้ตรงกับ [รับทราบ]
      onCancel={event => { event.preventDefault(); onClose(); }}
      // เบราว์เซอร์บางตัวปิด dialog เองได้แม้เรา preventDefault (Esc ซ้ำเร็ว ๆ) → ถอด component ตามจริง
      // ⚠️ ต้องเช็ก open: ตอน StrictMode (dev) effect รันซ้ำ แล้ว event close ที่ค้างคิวจะมาตอนที่เปิดกลับมาแล้ว — ห้ามปิดตาม
      onClose={event => { if (!event.currentTarget.open) onClose(); }}
    >
      <button type="button" className="rr-x" onClick={onClose} aria-label="ปิดการแจ้งเตือน" title="ปิด">✕</button>
      <div className="rr-notice-body">
        <div className="rr-notice-icon" aria-hidden="true">{IconReturnRound}</div>
        <h2 className="rr-notice-big" id={titleId}>แจ้งเตือนสาขา!</h2>
        <div className="rr-notice-what" id={descId}>วันนี้มีรอบรถกลับ รบกวนเตรียมสินค้าที่จะส่งกลับคลัง</div>
        <div className="rr-notice-date">{formatLongDate(notice.date)}</div>
        {notice.note && <div className="rr-notice-note"><b>หมายเหตุ:</b> {notice.note}</div>}

        <label className="rr-notice-check">
          <input type="checkbox" checked={off} onChange={event => toggle(event.target.checked)} />
          ไม่ต้องแจ้งเตือนอีกวันนี้
        </label>
        <div className={`rr-notice-hint${saveFailed ? ' is-warn' : ''}`} role="status" aria-live="polite">
          {saveFailed
            ? 'เบราว์เซอร์นี้เก็บค่าไม่ได้ (อาจปิดการเก็บข้อมูลไว้) — เข้าเว็บครั้งหน้าจะยังแจ้งเตือนอีก'
            : off
              ? 'จำไว้แล้ว — วันนี้จะไม่แจ้งเตือนอีกในเบราว์เซอร์เครื่องนี้ (วันอื่นที่มีรอบรถกลับจะแจ้งตามปกติ)'
              : 'ถ้าไม่ติ๊ก จะแจ้งเตือนอีกทุกครั้งที่เข้าเว็บในวันนี้'}
        </div>

        <div className="rr-notice-actions">
          <button type="button" className="rr-pb" onClick={onClose} data-autofocus>รับทราบ</button>
        </div>
      </div>
    </dialog>
  );
}
