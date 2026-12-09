import { useId, useRef, useState } from 'react';
import { IconReturnRound } from './pageAccess';
import { useModalDialog } from './useModalDialog';
import { ROUND_LABELS, formatLongDate, type RoundKind, type TodayNotice } from './returnRounds';
import './ReturnRound.css';

// ป๊อปอัปแจ้งเตือน "วันนี้มีรอบจัดสินค้า / รอบรถกลับ" — เด้งเมื่อเข้าเว็บ (เงื่อนไขอยู่ใน useReturnRoundNotice)
// แจ้งแยกตามชนิดรอบที่วันนี้มี (ผู้ใช้สั่ง 2026-12-09): มีชนิดเดียว = ข้อความของชนิดนั้น · มีทั้งสองชนิด = การ์ด 2 ใบในป๊อปอัปเดียว (จัดสินค้าก่อน รถกลับหลัง)
// ⚠️ วันนี้มีรอบเดียว = หน้าตาเดิมของป๊อปอัปทุกประการ (หัวข้อ → ข้อความ → วันที่ → หมายเหตุ · markup/คลาสเดิม) — ผู้ใช้ไม่ได้สั่งให้เปลี่ยนหน้าตา
//    เฉพาะวันที่มีทั้งสองรอบเท่านั้นที่ใช้เลย์เอาต์การ์ด (วันที่ขึ้นครั้งเดียวใต้หัวข้อ ไม่ซ้ำทุกการ์ด)
// ปิดได้ด้วย ✕ / Esc / [รับทราบ] เท่านั้น (ไม่ปิดเมื่อคลิกฉากหลัง — ตรงกับ modal อื่นของโปรเจกต์)
// ช่องติ๊ก "ไม่ต้องแจ้งเตือนอีกวันนี้" บันทึกทันทีที่ติ๊ก (ไม่ต้องกดปุ่มอื่นเพื่อยืนยัน) และเอาติ๊กออกได้ — จำไว้ต่อรหัส+วัน ในเบราว์เซอร์เครื่องนี้
// ติ๊กเดียวปิดทุกชนิดรอบของวันนั้น (ไม่แยกช่องติ๊กต่อชนิด — ผู้ใช้ไม่ได้สั่ง และป๊อปอัปเล็กจะรก)

/**
 * ข้อความแจ้งเตือนของแต่ละชนิดรอบ — จุดเดียวที่แก้ถ้อยคำได้ (หัวข้อ "แจ้งเตือนสาขา!" อยู่ใน JSX ด้านล่าง)
 * Record<RoundKind, …> บังคับให้ทุกชนิดรอบมีข้อความ (เพิ่มชนิดใหม่แล้วลืมใส่ = tsc ไม่ผ่าน)
 *  รอบรถกลับ  = ถ้อยคำที่ผู้ใช้แก้เองบน GitHub (c448811) — คงไว้ตามเดิมทุกตัวอักษร
 *  รอบจัดสินค้า = ผู้ใช้ยังไม่ได้นิยามว่าสาขาต้องทำอะไรในวันนั้น จึงบอกแค่ว่า "วันนี้มี" ไม่เดาคำสั่งเอง (ถ้าอยากให้บอกให้เตรียมอะไร แก้ที่บรรทัดนี้)
 */
const WHAT: Record<RoundKind, string> = {
  picking: 'วันนี้มีรอบจัดสินค้า',
  return: 'วันนี้มีรอบรถกลับ รบกวนเตรียมสินค้าที่จะส่งกลับคลัง',
};

/** ชนิดรอบที่ติดสีแดง (is-pick) = รอบจัดสินค้า — เหมือนป้ายในปฏิทิน */
const pickClass = (kind: RoundKind): string => (kind === 'picking' ? ' is-pick' : '');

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

  // วันนี้มีรอบเดียว → หน้าตาเดิม (ข้อความล้วน ไม่มีป้าย/การ์ด) · มีทั้งสองชนิด → การ์ดคนละใบพร้อมป้ายชนิด (สีเดียวกับป้ายในปฏิทิน: จัดสินค้า = แดง · รถกลับ = น้ำเงิน)
  const single = notice.items.length === 1 ? notice.items[0] : null;
  const dateText = formatLongDate(notice.date);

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
        {single ? (
          <>
            <div className="rr-notice-what" id={descId}>{WHAT[single.kind]}</div>
            <div className="rr-notice-date">{dateText}</div>
            {single.note && <div className="rr-notice-note"><b>หมายเหตุ:</b> {single.note}</div>}
          </>
        ) : (
          <>
            {/* วันที่ขึ้นครั้งเดียวใต้หัวข้อ — การ์ดสองใบจะได้ไม่ต้องซ้ำวันที่ */}
            <div className="rr-notice-date">{dateText}</div>
            <ul className="rr-notice-rounds" id={descId}>
              {notice.items.map(item => (
                <li key={item.kind} className={`rr-notice-round${pickClass(item.kind)}`}>
                  <span className={`rr-pill rr-notice-tag${pickClass(item.kind)}`}>{ROUND_LABELS[item.kind]}</span>
                  <div className="rr-notice-what">{WHAT[item.kind]}</div>
                  {item.note && <div className="rr-notice-note"><b>หมายเหตุ:</b> {item.note}</div>}
                </li>
              ))}
            </ul>
          </>
        )}

        <label className="rr-notice-check">
          <input type="checkbox" checked={off} onChange={event => toggle(event.target.checked)} />
          ไม่ต้องแจ้งเตือนอีกวันนี้
        </label>
        <div className={`rr-notice-hint${saveFailed ? ' is-warn' : ''}`} role="status" aria-live="polite">
          {saveFailed
            ? 'เบราว์เซอร์นี้เก็บค่าไม่ได้ (อาจปิดการเก็บข้อมูลไว้) — เข้าเว็บครั้งหน้าจะยังแจ้งเตือนอีก'
            : off
              ? 'จำไว้แล้ว — วันนี้จะไม่แจ้งเตือนอีกในเบราว์เซอร์เครื่องนี้ (วันอื่นที่มีรอบจัดสินค้าหรือรอบรถกลับจะแจ้งตามปกติ)'
              : 'ถ้าไม่ติ๊ก จะแจ้งเตือนอีกทุกครั้งที่เข้าเว็บในวันนี้'}
        </div>

        <div className="rr-notice-actions">
          <button type="button" className="rr-pb" onClick={onClose} data-autofocus>รับทราบ</button>
        </div>
      </div>
    </dialog>
  );
}
