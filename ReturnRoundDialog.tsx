import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { supabase } from './supabase';
import { IconReturnRound } from './pageAccess';
import { useModalDialog } from './useModalDialog';
import {
  MAX_YEAR, MIN_YEAR, NOTE_MAX, ROUND_KINDS, ROUND_LABELS, THAI_WEEKDAYS_SHORT, bangkokToday, buildMonthCells, cleanNote,
  formatLongDate, formatShortDate, hasRound, indexRounds, monthRange, monthShift, monthTitle, parseDateKey, validateAdd,
  validateMove, validateNote, type DateKey, type RoundKind,
} from './returnRounds';
import { ReturnRoundError, addRound, deleteRound, loadRoundsBetween, updateRound, type RoundRow } from './returnRoundData';
import './ReturnRound.css';

// หน้าต่าง "ตารางจัดสินค้า + รอบรถกลับ" — ปฏิทินรายเดือนบันทึกวันที่มี "รอบจัดสินค้า" และ/หรือ "รอบรถกลับ"
// (รอบรถกลับ = ขนส่งภายนอกมาส่งของ + รับของกลับในเที่ยวเดียว) · ชื่อเดิมคือ "ตารางรอบรถ" (เปลี่ยนชื่อตามผู้ใช้สั่ง 2026-12-08)
// ดีไซน์ที่ผู้ใช้เลือก 2026-12-08: B1 (ช่องเต็ม + ป้ายในช่อง) + C2 (ป๊อปโอเวอร์ที่ช่องวันสำหรับคลังสินค้า)
//
// กติกาที่ตกลงไว้ (ดู docs/return-round.md):
//  - รอบมี 2 ชนิดคนละตาราง (รอบจัดสินค้า = picking_rounds · รอบรถกลับ = return_rounds) วันเดียวกันมีได้ทั้งสองชนิด
//    แต่ละชนิดมีได้วันละ 1 รอบ (คีย์หลักคือวันที่) + หมายเหตุไม่บังคับ ≤ 200 ตัวอักษร · แก้ = แก้หมายเหตุ หรือย้ายไปวันอื่น (วันปลายทางต้องว่างในชนิดเดียวกัน)
//  - ทุกรหัสดูได้ · เพิ่ม/แก้/ลบ ได้เฉพาะคลังสินค้า (canEdit) — คุมที่หน้าจอเท่านั้น ไม่ใช่ความปลอดภัยจริง (anon key เขียนได้ เหมือนทั้งโปรเจกต์)
//  - โหลดเฉพาะเดือนที่เห็น ตอนเปิด / เปลี่ยนเดือน / กดรีเฟรช เท่านั้น — ไม่มี polling ไม่มี Realtime (กันกินโควต้า Supabase Free)
//  - ปิดได้ด้วย ✕ หรือ Esc เท่านั้น (ไม่ปิดเมื่อคลิกฉากหลัง) · ลบต้องยืนยันก่อนเสมอ
//  - ตารางรอบจัดสินค้ายังไม่ถูกติดตั้ง (ยังไม่ได้รัน return-round-setup.sql ฉบับล่าสุด) ต้องไม่ทำให้รอบรถกลับพัง → ปฏิทินยังทำงาน
//    แสดงเฉพาะรอบรถกลับ + แถบเตือนให้คลังสินค้า (loadPickingRounds)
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
/** แผนที่ วันที่ → หมายเหตุ ของรอบชนิดหนึ่ง (มีกุญแจ = วันนั้นมีรอบ แม้หมายเหตุว่าง) */
type RoundMap = Record<DateKey, string>;
interface LoadProblem { kind: string; message: string }

const CONNECTION_HINT = 'ตรวจอินเทอร์เน็ตแล้วลองใหม่';

/**
 * โหลดรอบจัดสินค้าของเดือน — แยกจากรอบรถกลับโดยตั้งใจ: ถ้าตารางนี้ยังไม่ถูกติดตั้ง/ไม่มีสิทธิ์ (ยังไม่ได้รัน return-round-setup.sql ฉบับล่าสุด)
 * ต้องไม่ลากรอบรถกลับที่ใช้งานอยู่ให้พังตามไปด้วย → คืนข้อความบอกสาเหตุแทนการ throw · ความล้มเหลวอย่างอื่น (เน็ตหลุด ฯลฯ) throw ต่อ
 * เพื่อให้ทั้งปฏิทินขึ้นแผง "โหลดไม่สำเร็จ + ลองใหม่" (ไม่โชว์ปฏิทินที่อาจขาดรอบจัดสินค้าแบบเงียบ ๆ แล้วทำให้คนเข้าใจว่าไม่มีรอบ)
 */
async function loadPickingRounds(from: DateKey, to: DateKey): Promise<{ rows: RoundRow[]; problem: string }> {
  try {
    return { rows: await loadRoundsBetween(supabase, from, to, 'picking'), problem: '' };
  } catch (error) {
    if (error instanceof ReturnRoundError && (error.kind === 'not-installed' || error.kind === 'forbidden')) {
      console.warn('[return-rounds] ใช้ตารางรอบจัดสินค้าไม่ได้ — ปฏิทินยังแสดงรอบรถกลับตามปกติ', error);
      return { rows: [], problem: error.message };
    }
    throw error;
  }
}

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
  const [rounds, setRounds] = useState<RoundMap>({}); // รอบรถกลับของเดือนที่เห็น
  const [picks, setPicks] = useState<RoundMap>({}); // รอบจัดสินค้าของเดือนที่เห็น
  // ไม่ว่าง = ใช้รอบจัดสินค้าไม่ได้ (ตารางยังไม่ถูกติดตั้ง/ไม่มีสิทธิ์) — ค่าคือข้อความบอกผู้ดูแล
  const [pickingProblem, setPickingProblem] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadProblem, setLoadProblem] = useState<LoadProblem | null>(null);
  // คลังสินค้า: เริ่มโดยไม่เลือกวัน (ไม่เด้งป๊อปโอเวอร์เอง) · รหัสที่ดูอย่างเดียว: เลือกวันนี้ไว้ให้เห็นรายละเอียดทันที
  const [selected, setSelected] = useState<DateKey | null>(canEdit ? null : today);
  // ชนิดรอบที่แผงแก้ไขกำลังแก้ (จำไว้ข้ามวัน — คนที่ไล่ลงรอบจัดสินค้าหลายวันไม่ต้องกดสลับทุกวัน) · ค่าที่ใช้จริงคือ editKind ด้านล่าง
  const [kind, setKind] = useState<RoundKind>('picking');
  const [mode, setMode] = useState<EditMode>('view');
  // หมายเหตุที่กำลังพิมพ์ · null = ยังไม่ได้พิมพ์ → ช่องกรอกแสดงหมายเหตุที่บันทึกไว้ของรอบนั้น (ไม่ต้องคัดลอกค่าไปเก็บ จึงไม่มีทางที่ "ค่าร่าง"
  // กับ "ค่าที่บันทึก" ไม่ตรงกันเมื่อข้อมูลมาถึงทีหลังหรือสลับชนิดรอบ แล้วกดบันทึกทับหมายเหตุเดิมเป็นค่าว่างโดยไม่รู้ตัว)
  const [draftNote, setDraftNote] = useState<string | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');

  /**
   * โหลดรอบของเดือนหนึ่ง (ทั้งรอบรถกลับและรอบจัดสินค้า ยิงพร้อมกัน) — คำขอเก่าที่ตอบช้ากว่าคำขอใหม่ถูกทิ้ง
   * (กดเดือนถัดไปรัว ๆ แล้วข้อมูลเดือนเก่าไม่ทับเดือนใหม่) · ระหว่างโหลดคงข้อมูลเดิมไว้แค่จางลง ไม่ล้างเป็นว่าง (ไม่กระพริบ)
   */
  const load = useCallback(async (year: number, month: number) => {
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const { from, to } = monthRange(year, month);
      const [returnRows, picking] = await Promise.all([
        loadRoundsBetween(supabase, from, to, 'return'),
        loadPickingRounds(from, to),
      ]);
      if (seq !== loadSeq.current) return;
      setRounds(indexRounds(returnRows));
      setPicks(indexRounds(picking.rows));
      setPickingProblem(picking.problem);
      setLoadProblem(null);
    } catch (error) {
      if (seq !== loadSeq.current) return;
      console.error('[return-rounds] โหลดตารางจัดสินค้า + รอบรถกลับไม่สำเร็จ', error);
      setLoadProblem(error instanceof ReturnRoundError
        ? { kind: error.kind, message: error.message }
        : { kind: 'failed', message: `โหลดตารางจัดสินค้า + รอบรถกลับไม่สำเร็จ — ${CONNECTION_HINT}` });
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
  // ตารางรอบจัดสินค้าใช้ไม่ได้ → บังคับแก้ได้เฉพาะรอบรถกลับ (ชิปรอบจัดสินค้าถูกปิดไว้)
  const editKind: RoundKind = pickingProblem ? 'return' : kind;
  const mapOf = (which: RoundKind): RoundMap => (which === 'picking' ? picks : rounds);
  const has: Record<RoundKind, boolean> = {
    picking: selected !== null && hasRound(picks, selected),
    return: selected !== null && hasRound(rounds, selected),
  };
  const exists = has[editKind];
  const storedNote = exists && selected ? mapOf(editKind)[selected] : '';
  const note = draftNote ?? storedNote;
  const locked = busy || loading;

  const resetEditor = useCallback(() => { setMode('view'); setMoveTo(''); setFormError(''); }, []);
  const closeEditor = useCallback(() => { setSelected(null); setDraftNote(null); resetEditor(); }, [resetEditor]);

  const changeMonth = (delta: number) => {
    setView(v => monthShift(v.year, v.month, delta));
    closeEditor();
  };
  const goToday = () => {
    const t = parseDateKey(today);
    setView(v => (v.year === t.year && v.month === t.month ? v : { year: t.year, month: t.month }));
    setSelected(canEdit ? null : today);
    setDraftNote(null);
    resetEditor();
  };
  const selectDay = (key: DateKey) => {
    if (canEdit && key === selected) { closeEditor(); return; } // แตะวันที่เลือกอยู่ซ้ำ = ปิดป๊อปโอเวอร์
    // วันที่มีรอบเพียงชนิดเดียว → เปิดแก้ชนิดนั้นเลย (แตะวันที่เห็นป้ายสีไหน ก็คาดว่าจะแก้อันนั้น) · ไม่มีรอบ/มีทั้งสองชนิด → คงชนิดที่ใช้อยู่
    const onPick = hasRound(picks, key);
    const onReturn = hasRound(rounds, key);
    if (onPick !== onReturn) setKind(onPick ? 'picking' : 'return');
    setSelected(key);
    setDraftNote(null); // เปลี่ยนวัน = ทิ้งร่างหมายเหตุที่ยังไม่บันทึกของวันเดิม
    resetEditor();
  };
  const changeMode = (next: EditMode) => { setMode(next); setMoveTo(''); setFormError(''); };
  /** สลับชนิดรอบที่แผงแก้ไข (ชิปหัวแผง) — ทิ้งร่างหมายเหตุของชนิดเดิม เหมือนตอนเปลี่ยนวัน */
  const changeKind = (next: RoundKind) => {
    if (next === editKind) return;
    setKind(next);
    setDraftNote(null);
    resetEditor();
  };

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

  // ทุกคำสั่งเขียนเก็บชนิดรอบไว้ในตัวแปร `which` ตั้งแต่ตอนกดปุ่ม (ไม่อ่าน editKind ตอนส่ง) → ต่อให้ state เปลี่ยนระหว่างรอ ก็เขียนผิดชนิดไม่ได้
  const submitAdd = () => {
    if (!selected) return;
    const which = editKind;
    const text = cleanNote(note);
    const problem = validateNote(text) ?? validateAdd(selected, mapOf(which), which);
    if (problem) { setFormError(problem); return; }
    void runWrite(async () => {
      await addRound(supabase, selected, text, which);
      return { message: `เพิ่ม${ROUND_LABELS[which]} ${formatShortDate(selected)} แล้ว` };
    });
  };
  const submitSave = () => {
    if (!selected) return;
    const which = editKind;
    const text = cleanNote(note);
    const problem = validateNote(text);
    if (problem) { setFormError(problem); return; }
    void runWrite(async () => {
      await updateRound(supabase, selected, { date: selected, note: text }, which);
      return { message: `บันทึกหมายเหตุ${ROUND_LABELS[which]}แล้ว` };
    });
  };
  const submitMove = () => {
    if (!selected) return;
    const which = editKind;
    const text = cleanNote(note);
    const problem = validateNote(text) ?? validateMove(selected, moveTo, mapOf(which), which);
    if (problem) { setFormError(problem); return; }
    void runWrite(async () => {
      await updateRound(supabase, selected, { date: moveTo, note: text }, which);
      return { message: `ย้าย${ROUND_LABELS[which]}ไป ${formatShortDate(moveTo)} แล้ว`, jumpTo: moveTo };
    });
  };
  const submitDelete = () => {
    if (!selected) return;
    const which = editKind;
    void runWrite(async () => {
      await deleteRound(supabase, selected, which);
      return { message: `ลบ${ROUND_LABELS[which]}แล้ว` };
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
  // ข้อมูลของทั้งสองชนิดอยู่ในรายการ dependency: ช่องที่มีป้ายสองอันสูงกว่าช่องปกติ (ตำแหน่ง/ความสูงของช่องเปลี่ยน) และแผงสูงต่างกันตามชนิด/โหมด
  useLayoutEffect(() => { placePopover(); }, [placePopover, selected, mode, formError, rounds, picks, editKind, pickingProblem, view, loadProblem, canEdit]);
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
        <h2 className="rr-title" id={titleId}>{IconReturnRound}ตารางจัดสินค้า + รอบรถกลับ</h2>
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

        {/* ตารางรอบจัดสินค้ายังไม่พร้อม: เตือนเฉพาะคลังสินค้า (คนที่จะลงข้อมูลได้) — รหัสอื่นไม่มีอะไรให้ทำ และตารางที่ยังไม่มี = ยังไม่มีรอบจัดสินค้าจริง ๆ */}
        {canEdit && pickingProblem && !loadProblem && (
          <div className="rr-warn" role="status">{pickingProblem} — รอบรถกลับยังใช้งานได้ตามปกติ</div>
        )}

        {loadProblem ? (
          <div className="rr-panel" role="alert">
            <b>{loadProblem.kind === 'not-installed' || loadProblem.kind === 'forbidden' ? 'ตารางนี้ยังใช้งานไม่ได้' : 'โหลดตารางไม่สำเร็จ'}</b>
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
                const onReturn = hasRound(rounds, key);
                const onPick = hasRound(picks, key);
                // is-on = มีรอบรถกลับ (พื้น/ขอบน้ำเงินอ่อน เหมือนเดิม) · is-pick = มีรอบจัดสินค้า (ขอบแดง) · is-two = มีทั้งสองอย่าง ช่องสูงขึ้นให้ป้ายซ้อนกันได้
                const classes = ['rr-cell', onReturn && 'is-on', onPick && 'is-pick', onReturn && onPick && 'is-two', key === today && 'is-today', key === selected && 'is-selected', key < today && 'is-past'];
                return (
                  <button
                    key={key}
                    type="button"
                    className={classes.filter(Boolean).join(' ')}
                    aria-label={`${formatLongDate(key)}${key === today ? ' (วันนี้)' : ''}${onPick ? ` มี${ROUND_LABELS.picking}` : ''}${onReturn ? ` มี${ROUND_LABELS.return}` : ''}`}
                    aria-pressed={key === selected}
                    onClick={() => selectDay(key)}
                  >
                    <span className="rr-n">{parseDateKey(key).day}</span>
                    {(onPick || onReturn) && (
                      <span className="rr-pills">
                        {/* ป้ายรอบจัดสินค้า: ขอบแดง ตัวหนังสือขาว (สีอยู่ใน ReturnRound.css → .rr-pill.is-pick) · จอแคบใช้คำสั้น "จัด" */}
                        {onPick && <span className="rr-pill is-pick"><span className="rr-pill-full">{ROUND_LABELS.picking}</span><span className="rr-pill-short">จัด</span></span>}
                        {onReturn && <span className="rr-pill"><span className="rr-pill-full">{ROUND_LABELS.return}</span><span className="rr-pill-short">รอบ</span></span>}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {canEdit && selected && (
              <EditorPopover
                popRef={popRef}
                date={selected}
                today={today}
                kind={editKind}
                onKind={changeKind}
                has={has}
                pickingProblem={pickingProblem}
                storedNote={storedNote}
                note={note}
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

        {!canEdit && !loadProblem && <DayDetail date={selected} today={today} rounds={rounds} picks={picks} />}
        {canEdit && !selected && !loadProblem && <div className="rr-hint">แตะวันที่เพื่อเพิ่ม / แก้ไขรอบจัดสินค้าและรอบรถกลับ</div>}

        <div className="rr-legend">
          <span><i className="rr-sw is-pick" />มีรอบจัดสินค้า</span>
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
  /** ชนิดรอบที่กำลังแก้ (ฟอร์มด้านล่างชิปเป็นของชนิดนี้) */
  kind: RoundKind;
  onKind: (kind: RoundKind) => void;
  /** วันนี้มีรอบชนิดไหนบ้าง — ชิปหัวแผงบอกครบทั้งสองชนิด (is-on = มีรอบ) */
  has: Record<RoundKind, boolean>;
  /** ไม่ว่าง = ใช้รอบจัดสินค้าไม่ได้ (ยังไม่ติดตั้งตาราง) → ชิปนั้นถูกปิด */
  pickingProblem: string;
  /** หมายเหตุที่บันทึกไว้ของรอบชนิดที่กำลังแก้ (ว่าง = ยังไม่มีรอบ/ไม่มีหมายเหตุ) */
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
  const label = ROUND_LABELS[p.kind];
  const exists = p.has[p.kind];
  return (
    <div className="rr-pop" ref={p.popRef} role="group" aria-label={`แก้ไขรอบจัดสินค้าและรอบรถกลับ ${formatLongDate(p.date)}`} tabIndex={-1}>
      <div className="rr-ed">
        <div className="rr-ed-h">
          <span>{formatShortDate(p.date)}</span>
          {p.date === p.today && <span className="rr-tag">วันนี้</span>}
          <button type="button" className="rr-x2" onClick={p.onClose} aria-label="ปิดแผงแก้ไข">✕</button>
        </div>

        {/* ชิปบอกว่าวันนี้มีรอบชนิดไหนบ้าง (rr-chip is-on = มีรอบ) และเป็นปุ่มเลือกชนิดที่จะแก้ด้วย (is-active = ชนิดที่ฟอร์มด้านล่างเป็นของมัน) */}
        <div className="rr-kinds" role="group" aria-label="เลือกรอบที่จะแก้ไข">
          {ROUND_KINDS.map(which => {
            const on = p.has[which];
            const unavailable = which === 'picking' && p.pickingProblem !== '';
            return (
              <button
                key={which}
                type="button"
                className={`rr-chip${which === 'picking' ? ' is-pick' : ''}${on ? ' is-on' : ''}${which === p.kind ? ' is-active' : ''}`}
                aria-pressed={which === p.kind}
                disabled={p.busy || unavailable}
                title={unavailable ? p.pickingProblem : `แก้ไข${ROUND_LABELS[which]}`}
                onClick={() => p.onKind(which)}
              >
                {on ? `มี${ROUND_LABELS[which]}` : `ยังไม่มี${ROUND_LABELS[which]}`}
              </button>
            );
          })}
        </div>

        <label className="rr-fl">
          หมายเหตุ{label} <small>(ไม่บังคับ)</small>
          <textarea
            value={p.note}
            maxLength={NOTE_MAX}
            rows={2}
            placeholder={p.kind === 'picking' ? 'เช่น จัดของส่งสาขา SSS' : 'เช่น ของคืนจาก KKL ~5 กล่อง'}
            disabled={p.busy || p.mode === 'delete'}
            onChange={event => p.onNote(event.target.value)}
          />
        </label>
        <div className="rr-cnt">{p.note.length}/{NOTE_MAX}</div>
        {p.error && <div className="rr-err" role="alert">{p.error}</div>}

        {!exists ? (
          <div className="rr-row">
            <button type="button" className="rr-pb" disabled={p.locked} onClick={p.onAdd}>➕ เพิ่ม{label}</button>
          </div>
        ) : p.mode === 'move' ? (
          <>
            <label className="rr-fl">
              ย้าย{label}ไปวันที่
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
            <b>ลบ{label} {formatShortDate(p.date)} ?</b>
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

/** รายละเอียดของวันที่เลือก (รหัสที่ดูอย่างเดียว) — บอกครบทั้งรอบจัดสินค้าและรอบรถกลับ */
function DayDetail({ date, today, rounds, picks }: { date: DateKey | null; today: DateKey; rounds: RoundMap; picks: RoundMap }) {
  if (!date) return <div className="rr-det is-empty">แตะวันที่เพื่อดูรายละเอียด</div>;
  const maps: Record<RoundKind, RoundMap> = { picking: picks, return: rounds };
  // is-on = มีรอบรถกลับ (กรอบฟ้า) · is-pick = มีรอบจัดสินค้า (กรอบอมแดง) · ทั้งสองอย่าง = กรอบกลาง ๆ (CSS จัดการ) — ชื่อคลาสตรงกับช่องวันในปฏิทิน
  const onReturn = hasRound(maps.return, date);
  const onPick = hasRound(maps.picking, date);
  return (
    <div className={`rr-det${onReturn ? ' is-on' : ''}${onPick ? ' is-pick' : ''}`} aria-live="polite">
      <div className="rr-det-d">{formatLongDate(date)}{date === today && <> <span className="rr-tag">วันนี้</span></>}</div>
      {ROUND_KINDS.map(which => {
        const on = hasRound(maps[which], date);
        const text = on ? maps[which][date] : '';
        return (
          <div key={which} className="rr-det-k">
            <div className={`rr-det-s${which === 'picking' ? ' is-pick' : ''}${on ? ' is-on' : ''}`}><i className="rr-dot" />{on ? `มี${ROUND_LABELS[which]}` : `ไม่มี${ROUND_LABELS[which]}`}</div>
            {on && <div className="rr-det-n">{text || <span className="rr-mut">ไม่มีหมายเหตุ</span>}</div>}
          </div>
        );
      })}
    </div>
  );
}
