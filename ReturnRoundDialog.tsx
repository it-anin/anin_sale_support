import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { supabase } from './supabase';
import { IconReturnRound } from './pageAccess';
import { useModalDialog } from './useModalDialog';
import {
  MAX_YEAR, MIN_YEAR, NOTE_MAX, THAI_WEEKDAYS_SHORT, bangkokToday, buildMonthCells, cleanNote, formatLongDate,
  formatShortDate, hasRound, indexRounds, monthRange, monthShift, monthTitle, parseDateKey, validateAdd, validateMove,
  validateNote, type DateKey,
} from './returnRounds';
import { ReturnRoundError, addRound, deleteRound, loadRoundsBetween, updateRound } from './returnRoundData';
import './ReturnRound.css';

// หน้าต่าง "ตารางรอบรถ" — ปฏิทินรายเดือนบันทึกวันที่มีรอบรถกลับ (ขนส่งภายนอกมาส่งของ + รับของกลับในเที่ยวเดียว)
// ดีไซน์ที่ผู้ใช้เลือก 2026-12-08: B1 (ช่องเต็ม + ป้ายในช่อง) + C2 (ป๊อปโอเวอร์ที่ช่องวันสำหรับคลังสินค้า)
//
// กติกาที่ตกลงไว้ (ดู docs/return-round.md):
//  - 1 วัน = 1 รอบ (คีย์หลักคือวันที่) + หมายเหตุไม่บังคับ ≤ 200 ตัวอักษร · แก้ = แก้หมายเหตุ หรือย้ายไปวันอื่น (วันปลายทางต้องว่าง)
//  - ทุกรหัสดูได้ · เพิ่ม/แก้/ลบ ได้เฉพาะคลังสินค้า (canEdit) — คุมที่หน้าจอเท่านั้น ไม่ใช่ความปลอดภัยจริง (anon key เขียนได้ เหมือนทั้งโปรเจกต์)
//  - โหลดเฉพาะเดือนที่เห็น ตอนเปิด / เปลี่ยนเดือน / กดรีเฟรช เท่านั้น — ไม่มี polling ไม่มี Realtime (กันกินโควต้า Supabase Free)
//  - ปิดได้ด้วย ✕ หรือ Esc เท่านั้น (ไม่ปิดเมื่อคลิกฉากหลัง) · ลบต้องยืนยันก่อนเสมอ
//
// ⚠️ ไฟล์นี้ถูก import แบบ static (ไม่ lazy) โดยตั้งใจ: แท็บที่เปิดค้างข้ามการ deploy จะหาไฟล์ชิ้นส่วนเดิมไม่เจอ (404) ถ้าโหลดแบบ lazy
//    แล้วปุ่ม/ป๊อปอัปจะพังเงียบ ๆ จนกว่าจะรีเฟรช — ขนาดที่เพิ่มราว 20 KB ไม่คุ้มกับความเสี่ยงนั้น

export interface ReturnRoundDialogProps {
  /** true = คลังสินค้า (เพิ่ม/แก้/ลบได้) · false = ดูอย่างเดียว */
  canEdit: boolean;
  /** ผู้เรียกถอด component นี้ออกเมื่อถูกเรียก */
  onClose: () => void;
}

type EditMode = 'view' | 'move' | 'delete';
interface LoadProblem { kind: string; message: string }

const CONNECTION_HINT = 'ตรวจอินเทอร์เน็ตแล้วลองใหม่';

export default function ReturnRoundDialog({ canEdit, onClose }: ReturnRoundDialogProps) {
  const today = bangkokToday();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const loadSeq = useRef(0);
  const writing = useRef(false);
  const titleId = useId();
  useModalDialog(dialogRef);

  const [view, setView] = useState(() => {
    const t = parseDateKey(bangkokToday());
    return { year: t.year, month: t.month };
  });
  const [rounds, setRounds] = useState<Record<DateKey, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadProblem, setLoadProblem] = useState<LoadProblem | null>(null);
  // คลังสินค้า: เริ่มโดยไม่เลือกวัน (ไม่เด้งป๊อปโอเวอร์เอง) · รหัสที่ดูอย่างเดียว: เลือกวันนี้ไว้ให้เห็นรายละเอียดทันที
  const [selected, setSelected] = useState<DateKey | null>(canEdit ? null : today);
  const [mode, setMode] = useState<EditMode>('view');
  const [draftNote, setDraftNote] = useState('');
  const [moveTo, setMoveTo] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');

  /**
   * โหลดรอบของเดือนหนึ่ง — คำขอเก่าที่ตอบช้ากว่าคำขอใหม่ถูกทิ้ง (กดเดือนถัดไปรัว ๆ แล้วข้อมูลเดือนเก่าไม่ทับเดือนใหม่)
   * ระหว่างโหลดคงข้อมูลเดิมไว้แค่จางลง ไม่ล้างเป็นว่าง (ไม่กระพริบ)
   */
  const load = useCallback(async (year: number, month: number) => {
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const { from, to } = monthRange(year, month);
      const rows = await loadRoundsBetween(supabase, from, to);
      if (seq !== loadSeq.current) return;
      setRounds(indexRounds(rows));
      setLoadProblem(null);
    } catch (error) {
      if (seq !== loadSeq.current) return;
      console.error('[return-rounds] โหลดตารางรอบรถไม่สำเร็จ', error);
      setLoadProblem(error instanceof ReturnRoundError
        ? { kind: error.kind, message: error.message }
        : { kind: 'failed', message: `โหลดตารางรอบรถไม่สำเร็จ — ${CONNECTION_HINT}` });
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(view.year, view.month);
    // เปลี่ยนเดือน/ปิดหน้าต่างขณะคำขอค้าง → ทำให้ผลของคำขอนั้นล้าสมัย (ถูกทิ้งด้านบน)
    return () => { loadSeq.current += 1; };
  }, [load, view]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(''), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  const cells = useMemo(() => buildMonthCells(view.year, view.month), [view]);
  const atMin = view.year <= MIN_YEAR && view.month === 0;
  const atMax = view.year >= MAX_YEAR && view.month === 11;
  const exists = selected !== null && hasRound(rounds, selected);
  const storedNote = exists && selected ? rounds[selected] : '';
  const locked = busy || loading;

  const resetEditor = useCallback(() => { setMode('view'); setMoveTo(''); setFormError(''); }, []);
  const closeEditor = useCallback(() => { setSelected(null); resetEditor(); }, [resetEditor]);

  const changeMonth = (delta: number) => {
    setView(v => monthShift(v.year, v.month, delta));
    closeEditor();
  };
  const goToday = () => {
    const t = parseDateKey(today);
    setView(v => (v.year === t.year && v.month === t.month ? v : { year: t.year, month: t.month }));
    setSelected(canEdit ? null : today);
    resetEditor();
  };
  const selectDay = (key: DateKey) => {
    if (canEdit && key === selected) { closeEditor(); return; } // แตะวันที่เลือกอยู่ซ้ำ = ปิดป๊อปโอเวอร์
    setSelected(key);
    resetEditor();
    setDraftNote(hasRound(rounds, key) ? rounds[key] : ''); // เปลี่ยนวัน = ทิ้งร่างหมายเหตุที่ยังไม่บันทึกของวันเดิม
  };
  const changeMode = (next: EditMode) => { setMode(next); setMoveTo(''); setFormError(''); };

  /**
   * ครอบการเขียนทุกแบบ: กันกดซ้ำ (ref กันกดรัวบนจอสัมผัสก่อน state จะ re-render), แสดงผลสำเร็จ/ผิดพลาด, แล้วโหลดเดือนใหม่
   * ข้อมูลบนหน้าจอเปลี่ยนหลัง DB ยืนยันแล้วเท่านั้น (โหลดเดือนใหม่จริง ไม่เดาผลเอง)
   */
  const runWrite = async (work: () => Promise<{ message: string; jumpTo?: DateKey }>) => {
    // ด่านที่สอง (ซ้ำกับการไม่วาดแผงแก้ไขให้รหัสอื่น): ต่อให้วันหน้ามีใครแก้ JSX จนปุ่มเขียนหลุดไปถึงรหัสที่ดูได้อย่างเดียว ก็ไม่ยิงคำสั่งเขียน
    // ⚠️ ยังเป็นการคุมที่หน้าจอ ไม่ใช่ความปลอดภัยจริง — anon key เขียนตารางได้ (เหมือนทั้งโปรเจกต์) · เทส returnRoundPage.test.mjs ล็อกไว้
    if (!canEdit) return;
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setFormError('');
    try {
      const { message, jumpTo } = await work();
      setToast(message);
      closeEditor();
      if (jumpTo) {
        const target = parseDateKey(jumpTo);
        setView({ year: target.year, month: target.month }); // ย้ายข้ามเดือน → ไปดูเดือนปลายทาง (effect โหลดให้เอง)
      } else {
        await load(view.year, view.month);
      }
    } catch (error) {
      // ซ้ำ/ไม่พบ/ข้อมูลผิดรูป = เหตุการณ์ปกติของการใช้หลายเครื่องพร้อมกัน (ผู้ใช้เห็นข้อความแล้ว) → warn · อย่างอื่นคือความผิดปกติจริง → error
      const expected = error instanceof ReturnRoundError && (error.kind === 'duplicate' || error.kind === 'not-found' || error.kind === 'invalid');
      (expected ? console.warn : console.error)('[return-rounds] บันทึกไม่สำเร็จ', error);
      if (error instanceof ReturnRoundError) {
        setFormError(error.message);
        // ซ้ำ/ไม่พบ = ข้อมูลบนจอเก่าไปแล้ว (มีคนแก้จากเครื่องอื่น) → โหลดใหม่ให้เห็นของจริง
        if (error.kind === 'duplicate' || error.kind === 'not-found') void load(view.year, view.month);
        // ไม่พบแถวที่จะลบ/ย้าย = แถวนั้นหายไปแล้ว ต้องออกจากกล่องยืนยันลบ/ย้าย กลับหน้าปกติ
        // (ไม่งั้นป๊อปโอเวอร์ที่กลายเป็นของ "วันว่าง" จะค้างโหมดลบ แล้วช่องหมายเหตุถูกปิดแก้ไขไม่ได้)
        // ส่วน "ซ้ำ" ตอนย้ายให้อยู่ในโหมดย้ายต่อ เพื่อให้เลือกวันอื่นได้เลย
        if (error.kind === 'not-found') { setMode('view'); setMoveTo(''); }
      } else {
        setFormError(`บันทึกไม่สำเร็จ — ${CONNECTION_HINT}`);
      }
    } finally {
      writing.current = false;
      setBusy(false);
    }
  };

  const submitAdd = () => {
    if (!selected) return;
    const note = cleanNote(draftNote);
    const problem = validateNote(note) ?? validateAdd(selected, rounds);
    if (problem) { setFormError(problem); return; }
    void runWrite(async () => {
      await addRound(supabase, selected, note);
      return { message: `เพิ่มรอบรถกลับ ${formatShortDate(selected)} แล้ว` };
    });
  };
  const submitSave = () => {
    if (!selected) return;
    const note = cleanNote(draftNote);
    const problem = validateNote(note);
    if (problem) { setFormError(problem); return; }
    void runWrite(async () => {
      await updateRound(supabase, selected, { date: selected, note });
      return { message: 'บันทึกหมายเหตุแล้ว' };
    });
  };
  const submitMove = () => {
    if (!selected) return;
    const note = cleanNote(draftNote);
    const problem = validateNote(note) ?? validateMove(selected, moveTo, rounds);
    if (problem) { setFormError(problem); return; }
    void runWrite(async () => {
      await updateRound(supabase, selected, { date: moveTo, note });
      return { message: `ย้ายไป ${formatShortDate(moveTo)} แล้ว`, jumpTo: moveTo };
    });
  };
  const submitDelete = () => {
    if (!selected) return;
    void runWrite(async () => {
      await deleteRound(supabase, selected);
      return { message: 'ลบรอบรถกลับแล้ว' };
    });
  };

  /** Esc ปิดทีละชั้น: ยืนยันลบ/ย้าย → ป๊อปโอเวอร์ → หน้าต่าง (ตามกติกา "ปิดได้ด้วย ✕ หรือ Esc เท่านั้น") */
  const handleEscape = () => {
    if (mode !== 'view') { changeMode('view'); return; }
    if (canEdit && selected) { closeEditor(); return; }
    onClose();
  };

  /** วางป๊อปโอเวอร์ให้อยู่ใต้ช่องวันที่เลือก (พลิกขึ้นข้างบนถ้าล่างไม่พอ ไม่ก็ขยายพื้นที่ให้) — เขียน style ตรง ๆ ก่อนวาดภาพ จึงไม่กระพริบ */
  const placePopover = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    wrap.style.minHeight = ''; // ค่าที่ขยายไว้รอบก่อนต้องล้างทุกครั้ง ไม่งั้นปิดป๊อปโอเวอร์แล้วพื้นที่ว่างค้าง
    const pop = popRef.current;
    const cell = wrap.querySelector<HTMLElement>('.rr-cell.is-selected');
    if (!pop || !cell) return;
    const popWidth = pop.offsetWidth;
    const popHeight = pop.offsetHeight;
    const centerX = cell.offsetLeft + cell.offsetWidth / 2;
    const left = Math.max(0, Math.min(centerX - popWidth / 2, wrap.clientWidth - popWidth));
    const below = cell.offsetTop + cell.offsetHeight + 8;
    const above = cell.offsetTop - popHeight - 8;
    const flip = below + popHeight > wrap.clientHeight + 10 && above >= 0;
    pop.style.left = `${left}px`;
    pop.style.top = `${flip ? above : below}px`;
    pop.style.setProperty('--rr-ax', `${Math.max(14, Math.min(centerX - left, popWidth - 14))}px`);
    pop.classList.toggle('is-up', flip);
    if (!flip && below + popHeight > wrap.clientHeight) wrap.style.minHeight = `${below + popHeight}px`;
  }, []);
  useLayoutEffect(() => { placePopover(); }, [placePopover, selected, mode, formError, rounds, view, loadProblem, canEdit]);
  // ความกว้างเปลี่ยน (หมุนจอ/แถบเลื่อนโผล่) → ช่องวันขยับ ต้องวางป๊อปโอเวอร์ใหม่ · ดูเฉพาะความกว้าง ไม่งั้นการปรับ minHeight ของเราเองวนเรียกกันเอง
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || typeof ResizeObserver === 'undefined') return undefined;
    let lastWidth = wrap.clientWidth;
    const observer = new ResizeObserver(() => {
      if (wrap.clientWidth !== lastWidth) { lastWidth = wrap.clientWidth; placePopover(); }
    });
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [placePopover, loadProblem]);
  // เปิดป๊อปโอเวอร์แล้วย้ายโฟกัสเข้าไป (คีย์บอร์ด/โปรแกรมอ่านหน้าจอไปต่อที่ฟอร์มได้เลย ไม่ต้องไล่ผ่านช่องวันที่เหลือ) และเลื่อนให้เห็นครบ
  // โฟกัสที่กล่อง (tabIndex -1) ไม่ใช่ช่องกรอก — บนมือถือจะไม่เด้งคีย์บอร์ดมาบังปฏิทิน
  useEffect(() => {
    if (!canEdit || !selected) return;
    popRef.current?.focus({ preventScroll: true });
    popRef.current?.scrollIntoView({ block: 'nearest' });
  }, [canEdit, selected]);

  const monthLabel = monthTitle(view.year, view.month);

  return (
    <dialog
      ref={dialogRef}
      className="rr-dialog"
      aria-labelledby={titleId}
      // Esc: ยกเลิกการปิดของเบราว์เซอร์ แล้วปิดทีละชั้นเองตาม handleEscape
      onCancel={event => { event.preventDefault(); handleEscape(); }}
      // ปิดด้วยวิธีอื่นที่เราดักไม่ได้ (เช่น กด Esc ซ้ำเร็ว ๆ เบราว์เซอร์ปิดเอง) → ถอด component ตามจริง ไม่ให้ state ค้างว่า "เปิดอยู่"
      // ⚠️ ต้องเช็ก open: ตอน StrictMode (dev) รัน effect ซ้ำ close() แล้ว showModal() ใหม่ event close ที่ค้างคิวจะมาทีหลัง — ตอนนั้นเปิดอยู่แล้ว ต้องไม่ปิดตาม
      onClose={event => { if (!event.currentTarget.open) onClose(); }}
    >
      <div className="rr-head">
        <h2 className="rr-title" id={titleId}>{IconReturnRound}ตารางรอบรถ</h2>
        <button type="button" className="rr-x" onClick={onClose} aria-label="ปิด" title="ปิดได้ด้วย ✕ หรือ Esc เท่านั้น">✕</button>
      </div>

      <div className={`rr-body${loading ? ' is-loading' : ''}`}>
        {/* รหัสที่ไม่ใช่คลังสินค้าแค่ไม่เห็นปุ่มเพิ่ม/แก้ไข/ลบ — ไม่มีแถบข้อความบอกว่าดูอย่างเดียว (ผู้ใช้สั่งเอาออก 2026-12-08 อย่าใส่กลับโดยไม่ถาม) */}
        <div className="rr-nav">
          <button type="button" className="rr-ib" onClick={() => changeMonth(-1)} disabled={atMin} aria-label="เดือนก่อนหน้า">‹</button>
          <h3 className="rr-month" aria-live="polite">{monthLabel}</h3>
          <button type="button" className="rr-ib" onClick={() => changeMonth(1)} disabled={atMax} aria-label="เดือนถัดไป">›</button>
          <span className="rr-sp" />
          <button type="button" className="rr-tb" onClick={goToday}>วันนี้</button>
          <button type="button" className="rr-tb" onClick={() => void load(view.year, view.month)} disabled={loading} title="โหลดข้อมูลเดือนนี้ใหม่">
            <span className="rr-rfi" aria-hidden="true">↻</span><span className="rr-rft"> รีเฟรช</span>
          </button>
        </div>

        {loadProblem ? (
          <div className="rr-panel" role="alert">
            <b>{loadProblem.kind === 'not-installed' || loadProblem.kind === 'forbidden' ? 'ตารางรอบรถยังใช้งานไม่ได้' : 'โหลดตารางรอบรถไม่สำเร็จ'}</b>
            <div>{loadProblem.message}</div>
            <div className="rr-row">
              <button type="button" className="rr-tb" onClick={() => void load(view.year, view.month)} disabled={loading}>ลองใหม่</button>
            </div>
          </div>
        ) : (
          <div className="rr-cal-wrap" ref={wrapRef}>
            <div className="rr-dow" aria-hidden="true">
              {THAI_WEEKDAYS_SHORT.map((name, index) => <span key={name} className={index === 0 ? 'rr-sun' : undefined}>{name}</span>)}
            </div>
            <div className="rr-grid" role="group" aria-label={`วันที่ของเดือน ${monthLabel}`} aria-busy={loading}>
              {cells.map((key, index) => {
                if (!key) return <span key={`empty-${index}`} className="rr-empty" aria-hidden="true" />;
                const on = hasRound(rounds, key);
                const classes = ['rr-cell', on && 'is-on', key === today && 'is-today', key === selected && 'is-selected', key < today && 'is-past'];
                return (
                  <button
                    key={key}
                    type="button"
                    className={classes.filter(Boolean).join(' ')}
                    aria-label={`${formatLongDate(key)}${key === today ? ' (วันนี้)' : ''}${on ? ' มีรอบรถกลับ' : ''}`}
                    aria-pressed={key === selected}
                    onClick={() => selectDay(key)}
                  >
                    <span className="rr-n">{parseDateKey(key).day}</span>
                    {on && <span className="rr-pill"><span className="rr-pill-full">รอบรถกลับ</span><span className="rr-pill-short">รอบ</span></span>}
                  </button>
                );
              })}
            </div>
            {canEdit && selected && (
              <EditorPopover
                popRef={popRef}
                date={selected}
                today={today}
                exists={exists}
                storedNote={storedNote}
                note={draftNote}
                onNote={setDraftNote}
                mode={mode}
                onMode={changeMode}
                moveTo={moveTo}
                onMoveTo={setMoveTo}
                busy={busy}
                locked={locked}
                error={formError}
                onAdd={submitAdd}
                onSave={submitSave}
                onMove={submitMove}
                onDelete={submitDelete}
                onClose={closeEditor}
              />
            )}
          </div>
        )}

        {!canEdit && !loadProblem && <DayDetail date={selected} today={today} rounds={rounds} />}
        {canEdit && !selected && !loadProblem && <div className="rr-hint">แตะวันที่เพื่อเพิ่ม / แก้ไขรอบรถกลับ</div>}

        <div className="rr-legend">
          <span><i className="rr-sw is-on" />มีรอบรถกลับ</span>
          <span><i className="rr-sw is-today" />วันนี้</span>
        </div>
      </div>

      {/* พื้นที่ประกาศผลสำหรับโปรแกรมอ่านหน้าจอ (ต้องมีใน DOM ตั้งแต่แรก ข้อความที่เปลี่ยนถึงจะถูกอ่านออกเสียง) */}
      <div className="rr-toast-wrap" role="status" aria-live="polite">
        {toast && <div className="rr-toast">{toast}</div>}
      </div>
    </dialog>
  );
}

interface EditorPopoverProps {
  popRef: RefObject<HTMLDivElement>;
  date: DateKey;
  today: DateKey;
  exists: boolean;
  storedNote: string;
  note: string;
  onNote: (value: string) => void;
  mode: EditMode;
  onMode: (mode: EditMode) => void;
  moveTo: string;
  onMoveTo: (value: string) => void;
  busy: boolean;
  /** กำลังเขียนหรือกำลังโหลดเดือน — ข้อมูลที่เห็นอาจยังไม่ล่าสุด ห้ามกดแก้ */
  locked: boolean;
  error: string;
  onAdd: () => void;
  onSave: () => void;
  onMove: () => void;
  onDelete: () => void;
  onClose: () => void;
}

/** ป๊อปโอเวอร์เพิ่ม/แก้/ย้าย/ลบ ของวันที่เลือก (C2) — คลังสินค้าเท่านั้น (ผู้เรียกไม่ render ให้รหัสอื่น) */
function EditorPopover(p: EditorPopoverProps) {
  return (
    <div className="rr-pop" ref={p.popRef} role="group" aria-label={`แก้ไขรอบรถกลับ ${formatLongDate(p.date)}`} tabIndex={-1}>
      <div className="rr-ed">
        <div className="rr-ed-h">
          <span>{formatShortDate(p.date)}</span>
          {p.date === p.today && <span className="rr-tag">วันนี้</span>}
          <span className={`rr-chip${p.exists ? ' is-on' : ''}`}>{p.exists ? 'มีรอบรถกลับ' : 'ยังไม่มีรอบ'}</span>
          <button type="button" className="rr-x2" onClick={p.onClose} aria-label="ปิดแผงแก้ไข">✕</button>
        </div>

        <label className="rr-fl">
          หมายเหตุ <small>(ไม่บังคับ)</small>
          <textarea
            value={p.note}
            maxLength={NOTE_MAX}
            rows={2}
            placeholder="เช่น ของคืนจาก KKL ~5 กล่อง"
            disabled={p.busy || p.mode === 'delete'}
            onChange={event => p.onNote(event.target.value)}
          />
        </label>
        <div className="rr-cnt">{p.note.length}/{NOTE_MAX}</div>
        {p.error && <div className="rr-err" role="alert">{p.error}</div>}

        {!p.exists ? (
          <div className="rr-row">
            <button type="button" className="rr-pb" disabled={p.locked} onClick={p.onAdd}>➕ เพิ่มรอบรถกลับ</button>
          </div>
        ) : p.mode === 'move' ? (
          <>
            <label className="rr-fl">
              ย้ายไปวันที่
              <input
                type="date"
                value={p.moveTo}
                min={`${MIN_YEAR}-01-01`}
                max={`${MAX_YEAR}-12-31`}
                disabled={p.busy}
                onChange={event => p.onMoveTo(event.target.value)}
              />
            </label>
            <div className="rr-row">
              <button type="button" className="rr-pb" disabled={p.locked} onClick={p.onMove}>ย้าย</button>
              <button type="button" className="rr-tb" disabled={p.busy} onClick={() => p.onMode('view')}>ยกเลิก</button>
            </div>
          </>
        ) : p.mode === 'delete' ? (
          <div className="rr-cf" role="group" aria-label="ยืนยันการลบ">
            <b>ลบรอบรถกลับ {formatShortDate(p.date)} ?</b>
            <span>ลบแล้วกู้คืนไม่ได้ (ต้องเพิ่มใหม่เอง)</span>
            <div className="rr-row">
              <button type="button" className="rr-pb is-danger" disabled={p.locked} onClick={p.onDelete}>ลบ</button>
              <button type="button" className="rr-tb" disabled={p.busy} onClick={() => p.onMode('view')}>ยกเลิก</button>
            </div>
          </div>
        ) : (
          <div className="rr-row">
            <button type="button" className="rr-pb" disabled={p.locked || cleanNote(p.note) === p.storedNote} onClick={p.onSave}>บันทึก</button>
            <button type="button" className="rr-tb" disabled={p.locked} onClick={() => p.onMode('move')}>ย้ายไปวันอื่น…</button>
            <button type="button" className="rr-tb is-danger" disabled={p.locked} onClick={() => p.onMode('delete')}>🗑 ลบ…</button>
          </div>
        )}
      </div>
    </div>
  );
}

/** รายละเอียดของวันที่เลือก (รหัสที่ดูอย่างเดียว) */
function DayDetail({ date, today, rounds }: { date: DateKey | null; today: DateKey; rounds: Record<DateKey, string> }) {
  if (!date) return <div className="rr-det is-empty">แตะวันที่เพื่อดูรายละเอียด</div>;
  const on = hasRound(rounds, date);
  const note = on ? rounds[date] : '';
  return (
    <div className={`rr-det${on ? ' is-on' : ''}`} aria-live="polite">
      <div className="rr-det-d">{formatLongDate(date)}{date === today && <> <span className="rr-tag">วันนี้</span></>}</div>
      <div className={`rr-det-s${on ? ' is-on' : ''}`}><i className="rr-dot" />{on ? 'มีรอบรถกลับ' : 'ไม่มีรอบรถกลับ'}</div>
      {on && <div className="rr-det-n">{note || <span className="rr-mut">ไม่มีหมายเหตุ</span>}</div>}
    </div>
  );
}
