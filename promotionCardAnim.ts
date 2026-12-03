/**
 * อนิเมชั่นตอนกดเข้าการ์ดโปรโมชั่นที่พิมพ์ป้ายได้ (แบบที่ 13 — ผู้ใช้ยืนยัน 2026-12-03):
 *   1) ป้ายบนการ์ด (สูงสุด 3 ใบ) ลอยขึ้นเหนือขอบบนการ์ด (0 → 160ms)
 *   2) หุบซ้อนรวมกันเป็น 1 ป้ายเดียว (160 → 360ms) แล้วค้างสั้น ๆ 0.1 วิ (360 → 460ms)
 *   3) ป้ายย่อยแต่ละใบทยอยดีดออกจากตำแหน่ง 1 ป้ายนั้น พร้อมพลิกแผ่น 3 มิติ (rotateY) + แสงกวาดผิวป้าย ลงช่องทีละใบ
 *
 * ใช้ Web Animations API (element.animate) ทั้งหมด — ไม่มี setTimeout/setInterval
 * เคารพ prefers-reduced-motion และจำกัดการแอนิเมตเฉพาะไทล์ที่อยู่ในระยะมองเห็น (60fps แม้มี 38+ ป้าย)
 *
 * ⚠️ ไฟล์นี้ต้องไม่ import อะไร: เทสต์โหลดผ่าน esbuild เป็น data: URL (เหมือน promotionRows.ts)
 */

export const CARD_OPEN_TIMING = {
  liftMs: 160,
  stackMs: 360,
  holdMs: 100,
  launchMs: 460, // stackMs + holdMs (0.1 วิ)
  ghostFadeMs: 200,
  tileFlipMs: 520,
  tileStaggerMs: 46,
  maxStaggerMs: 460,
  sheenMs: 320,
  metaRevealMs: 240,
  maxAnimatedTiles: 20,
} as const;

export type FanSlotKind = 'left' | 'mid' | 'right';

export interface FanLabelOrigin {
  slot: FanSlotKind;
  cx: number;
  cy: number;
  width: number;
  startTransform: string;
}

export interface SiblingCardGhost {
  left: number;
  top: number;
  width: number;
  height: number;
  clone: HTMLElement;
}

export interface CardOpenOrigin {
  cardLeft: number;
  cardTop: number;
  cardWidth: number;
  cardHeight: number;
  fanCx: number;
  fanCy: number;
  fanLabels: FanLabelOrigin[];
  cardClone: HTMLElement;
  siblings: SiblingCardGhost[];
}

/** คำนวณดีเลย์แบบทยอยทีละใบ โดยคุมเวลาหน่วงรวมไม่ให้เกิน maxTotal เมื่อมีป้ายหลายสิบใบ */
export function staggerDelay(
  index: number,
  total: number,
  baseStep: number = CARD_OPEN_TIMING.tileStaggerMs,
  maxTotal: number = CARD_OPEN_TIMING.maxStaggerMs,
): number {
  if (total <= 1 || index <= 0) return 0;
  const clampedIndex = Math.min(index, total - 1);
  const full = (total - 1) * baseStep;
  return full <= maxTotal ? clampedIndex * baseStep : (clampedIndex / (total - 1)) * maxTotal;
}

/** ระยะยกรวมซ้อนเป็น 1 ป้ายของแต่ละสล็อต (left/right มี CSS top 34px ต่ำกว่า mid 24px อยู่ 10px → ยกเพิ่มให้ซ้อนแนบสนิท) */
export function stackPoseForSlot(slot: FanSlotKind): {
  xLift: number;
  rLift: number;
  yLift: number;
  yStack: number;
  sStack: number;
} {
  if (slot === 'left') return { xLift: -92, rLift: -11, yLift: -40, yStack: -61.5, sStack: 1.07 };
  if (slot === 'right') return { xLift: 92, rLift: 11, yLift: -40, yStack: -63, sStack: 1.085 };
  return { xLift: 0, rLift: 0, yLift: -54, yStack: -54, sStack: 1.1 };
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function slotKindOf(el: Element): FanSlotKind {
  if (el.classList.contains('promo-fan-l--left')) return 'left';
  if (el.classList.contains('promo-fan-l--right')) return 'right';
  return 'mid';
}

/** ล้างแอตทริบิวต์โต้ตอบออกจากโคลน Ghost เพื่อไม่ให้ชนกับโฟกัส/ตัวอ่านหน้าจอ/การค้นหา [data-promo-card] */
function sanitizeGhostCard(source: HTMLElement, isPrimary: boolean): HTMLElement {
  const clone = source.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.removeAttribute('role');
  clone.removeAttribute('tabindex');
  clone.removeAttribute('data-promo-card');
  clone.removeAttribute('aria-label');
  clone.setAttribute('aria-hidden', 'true');
  clone.classList.add('promo-card--ghost');

  // ล็อกขนาดและทิศทาง flex จากค่าจริงตอนก่อนคลิก กันกฎ :only-child เปลี่ยนรูปทรงการ์ดเมื่ออยู่ใน fx-layer
  const cs = getComputedStyle(source);
  clone.style.flexDirection = cs.flexDirection;

  const srcFan = source.querySelector<HTMLElement>('.promo-card-fan');
  const dstFan = clone.querySelector<HTMLElement>('.promo-card-fan');
  if (srcFan && dstFan) {
    const fs = getComputedStyle(srcFan);
    dstFan.style.flex = fs.flex;
    dstFan.style.width = fs.width;
    dstFan.style.height = fs.height;
    dstFan.style.minHeight = fs.minHeight;
    if (isPrimary) dstFan.style.borderRadius = cs.flexDirection === 'row' ? '20px 0 0 20px' : '20px 20px 0 0';
  }

  const srcBody = source.querySelector<HTMLElement>('.promo-card-body');
  const dstBody = clone.querySelector<HTMLElement>('.promo-card-body');
  if (srcBody && dstBody) {
    const bs = getComputedStyle(srcBody);
    dstBody.style.flex = bs.flex;
    dstBody.style.padding = bs.padding;
    dstBody.style.justifyContent = bs.justifyContent;
  }

  const srcName = source.querySelector<HTMLElement>('.promo-card-name');
  const dstName = clone.querySelector<HTMLElement>('.promo-card-name');
  if (srcName && dstName) {
    dstName.style.fontSize = getComputedStyle(srcName).fontSize;
  }

  return clone;
}

/**
 * จับภาพพิกัดของการ์ดที่เพิ่งกดก่อน React สลับไปหน้า Detail — คืน null ถ้าไม่ควรเล่นอนิเมชั่น
 * (ลดการเคลื่อนไหว / ไม่มี WAAPI / เป็นการ์ดข้อมูล / การ์ดไม่มีป้ายบนพัด)
 */
export function capturePromotionCardOrigin(container: HTMLElement, promoId: number): CardOpenOrigin | null {
  if (typeof window === 'undefined' || typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') {
    return null;
  }
  if (prefersReducedMotion()) return null;

  const card = container.querySelector<HTMLElement>(`[data-promo-card="${promoId}"]`);
  if (!card || card.classList.contains('promo-card--info')) return null;

  const fanEl = card.querySelector<HTMLElement>('.promo-card-fan');
  const fanNodes = fanEl ? Array.from(fanEl.querySelectorAll<HTMLElement>('.promo-fan-l')) : [];
  if (!fanEl || fanNodes.length === 0) return null;

  const containerRect = container.getBoundingClientRect();
  const cardRect = card.getBoundingClientRect();
  const fanRect = fanEl.getBoundingClientRect();

  const fanLabels: FanLabelOrigin[] = fanNodes.map(el => {
    const r = el.getBoundingClientRect();
    const rawTransform = getComputedStyle(el).transform;
    return {
      slot: slotKindOf(el),
      cx: r.left - containerRect.left + r.width / 2,
      cy: r.top - containerRect.top + r.height / 2,
      width: r.width,
      startTransform: !rawTransform || rawTransform === 'none' ? 'translateX(0px)' : rawTransform,
    };
  });

  const siblings: SiblingCardGhost[] = [];
  for (const other of Array.from(container.querySelectorAll<HTMLElement>('[data-promo-card]'))) {
    if (other === card) continue;
    const r = other.getBoundingClientRect();
    // เก็บเฉพาะการ์ดข้างเคียงที่อยู่ในกรอบมองเห็นตอนกด
    if (r.bottom < -40 || r.top > window.innerHeight + 40) continue;
    siblings.push({
      left: r.left - containerRect.left,
      top: r.top - containerRect.top,
      width: r.width,
      height: r.height,
      clone: sanitizeGhostCard(other, false),
    });
  }

  return {
    cardLeft: cardRect.left - containerRect.left,
    cardTop: cardRect.top - containerRect.top,
    cardWidth: cardRect.width,
    cardHeight: cardRect.height,
    fanCx: fanRect.left - containerRect.left + fanRect.width / 2,
    fanCy: fanRect.top - containerRect.top + fanRect.height / 2,
    fanLabels,
    cardClone: sanitizeGhostCard(card, true),
    siblings,
  };
}

/**
 * เล่นอนิเมชั่นแบบที่ 13 หลัง React แสดงหน้า Detail แล้ว — คืนฟังก์ชัน cleanup เพื่อยกเลิกกลางทางได้ทันที
 */
export function playPromotionCardOpen(
  container: HTMLElement,
  fxLayer: HTMLElement,
  detailRoot: HTMLElement,
  origin: CardOpenOrigin,
): () => void {
  const animations: Animation[] = [];
  const flyingTiles: HTMLElement[] = [];
  let cleaned = false;

  const track = (anim: Animation | null | undefined): Animation | null => {
    if (anim) animations.push(anim);
    return anim ?? null;
  };

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    for (const anim of animations) {
      try { anim.cancel(); } catch { /* ignore */ }
    }
    animations.length = 0;
    for (const tile of flyingTiles) {
      tile.classList.remove('is-flying');
      tile.style.zIndex = '';
    }
    flyingTiles.length = 0;
    fxLayer.replaceChildren();
  };

  const T = CARD_OPEN_TIMING;
  const containerRect = container.getBoundingClientRect();

  // ถ้าบนมือถือผู้ใช้เลื่อนลงมาไกลแล้วกดการ์ดใบล่าง พอหน้าเลื่อนกลับ top: 0 ให้ดึง Ghost เข้ามาอยู่ในระยะสายตา
  // ส่วนกรณีการ์ดอยู่ในกรอบจออยู่แล้ว (เช่น เดสก์ท็อปที่ hero-header ยังอยู่บนจอ) คง yAdjust = 0 ไม่ให้การ์ดกระโดด
  const cardViewportTop = containerRect.top + origin.cardTop;
  const maxVisibleViewportTop = Math.max(260, window.innerHeight * 0.68);
  const clampedCardTop = cardViewportTop > maxVisibleViewportTop ? Math.min(origin.cardTop, 90) : origin.cardTop;
  const yAdjust = clampedCardTop - origin.cardTop;

  // 1) การ์ดข้างเคียงค่อย ๆ จางลงระหว่างช่วง 0 → launchMs เพื่อให้โฟกัสอยู่ที่การ์ดที่กด
  for (const sib of origin.siblings) {
    Object.assign(sib.clone.style, {
      left: `${sib.left}px`,
      top: `${sib.top + yAdjust}px`,
      width: `${sib.width}px`,
      height: `${sib.height}px`,
    });
    fxLayer.appendChild(sib.clone);
    track(sib.clone.animate([
      { opacity: 1 },
      { opacity: 0.45, offset: 0.35 },
      { opacity: 0.45, offset: 0.72 },
      { opacity: 0 },
    ], { duration: T.launchMs + 180, easing: 'ease-out', fill: 'forwards' }));
  }

  // 2) Ghost ของการ์ดที่กด
  const ghostCard = origin.cardClone;
  Object.assign(ghostCard.style, {
    left: `${origin.cardLeft}px`,
    top: `${clampedCardTop}px`,
    width: `${origin.cardWidth}px`,
    height: `${origin.cardHeight}px`,
  });
  fxLayer.appendChild(ghostCard);

  track(ghostCard.animate([
    { transform: 'scale(1)', boxShadow: '0 4px 16px rgba(45, 108, 173, .09)' },
    { transform: 'scale(0.96)', boxShadow: '0 2px 8px rgba(45, 108, 173, .14)', offset: 0.35 },
    { transform: 'scale(1)', boxShadow: '0 16px 34px rgba(72, 145, 219, .28)' },
  ], { duration: 200, easing: 'cubic-bezier(0.34, 1.4, 0.64, 1)', fill: 'forwards' }));

  track(ghostCard.animate([
    { opacity: 1, transform: 'scale(1)' },
    { opacity: 0, transform: 'scale(0.94)' },
  ], { duration: 220, delay: T.launchMs, easing: 'ease-out', fill: 'forwards' }));

  // 3) ป้ายบนการ์ด (1–3 ใบ): ลอยขึ้นเหนือขอบการ์ด (0→160ms) → ซ้อนรวมเป็น 1 ป้าย (160→360ms) → ค้าง 0.1 วิ (360→460ms) → จางส่งไม้ต่อ
  const ghostFanNodes = Array.from(ghostCard.querySelectorAll<HTMLElement>('.promo-fan-l'));
  const totalGhostMs = T.launchMs + T.ghostFadeMs;
  const tLift = T.liftMs / totalGhostMs;
  const tStack = T.stackMs / totalGhostMs;
  const tLaunch = T.launchMs / totalGhostMs;

  ghostFanNodes.forEach((fl, index) => {
    const meta = origin.fanLabels[index];
    const slot = meta ? meta.slot : slotKindOf(fl);
    const pose = stackPoseForSlot(slot);
    const startTransform = meta ? meta.startTransform : 'translateX(0px)';

    track(fl.animate([
      { transform: startTransform, filter: 'drop-shadow(0 8px 10px rgba(15, 37, 71, .32))', opacity: 1, offset: 0 },
      { transform: `translateX(${pose.xLift}px) translateY(${pose.yLift}px) rotate(${pose.rLift}deg) scale(1.05)`, filter: 'drop-shadow(0 18px 22px rgba(15, 37, 71, .36))', opacity: 1, offset: tLift },
      { transform: `translateX(0px) translateY(${pose.yStack - 2}px) rotate(0deg) scale(${(pose.sStack + 0.03).toFixed(3)})`, filter: 'drop-shadow(0 22px 26px rgba(15, 37, 71, .42))', opacity: 1, offset: tStack },
      { transform: `translateX(0px) translateY(${pose.yStack}px) rotate(0deg) scale(${pose.sStack})`, filter: 'drop-shadow(0 18px 22px rgba(15, 37, 71, .36))', opacity: 1, offset: tLaunch },
      { transform: `translateX(0px) translateY(${pose.yStack + 6}px) rotate(0deg) scale(0.92)`, filter: 'drop-shadow(0 8px 12px rgba(15, 37, 71, .2))', opacity: 0, offset: 1 },
    ], { duration: totalGhostMs, easing: 'ease-out', fill: 'forwards' }));
  });

  // 4) ส่วนหัวของหน้าโปรและแถบพิมพ์ติดล่างค่อย ๆ ปรากฏตอนครบ 0.1 วิ
  const fadeChrome = (selector: string, delay: number, dy: number) => {
    const el = detailRoot.querySelector<HTMLElement>(selector) ?? container.querySelector<HTMLElement>(selector);
    if (!el) return;
    track(el.animate([
      { opacity: 0, transform: `translateY(${dy}px)` },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 260, delay: T.launchMs + delay, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' }));
  };
  fadeChrome('.promo-crumb', 60, -8);
  fadeChrome('.promo-detail-head', 80, -12);
  fadeChrome('.promo-detail-tools', 120, -8);
  fadeChrome('.promo-printbar', 200, 14);

  // 5) พิกัดจุดปล่อยของ "1 ป้ายเดียว" เหนือการ์ด (อิงป้ายกลางถ้ามี ไม่งั้นใช้ศูนย์กลางพัด)
  const midOrigin = origin.fanLabels.find(item => item.slot === 'mid') ?? origin.fanLabels[0];
  const stackCx = midOrigin ? midOrigin.cx : origin.fanCx;
  const stackCy = (midOrigin ? midOrigin.cy : origin.fanCy) - 54 + yAdjust;
  const stackRefWidth = midOrigin ? midOrigin.width : 146;
  const stackScaleFactor = 1.1;

  // 6) แอนิเมตไทล์ป้ายย่อยที่อยู่ในระยะมองเห็น (ไทล์ที่พ้นจอล่างไกล ๆ แสดงพร้อมใช้เลยเพื่อคง 60fps เมื่อมี 38+ ป้าย)
  const allTiles = Array.from(detailRoot.querySelectorAll<HTMLElement>('.promo-tile'));
  const viewportBottom = window.innerHeight + 280;
  const visibleTargets: Array<{
    tile: HTMLElement;
    pick: HTMLElement;
    meta: HTMLElement | null;
    sheen: HTMLElement | null;
    destCx: number;
    destCy: number;
    pickW: number;
  }> = [];

  for (const tile of allTiles) {
    if (visibleTargets.length >= T.maxAnimatedTiles) break;
    const tileRect = tile.getBoundingClientRect();
    if (tileRect.top > viewportBottom) continue;
    const pick = tile.querySelector<HTMLElement>('.promo-tile-pick, .promo-tile-ph');
    if (!pick) continue;
    const pr = pick.getBoundingClientRect();
    visibleTargets.push({
      tile,
      pick,
      meta: tile.querySelector<HTMLElement>('.promo-tile-meta'),
      sheen: tile.querySelector<HTMLElement>('.promo-tile-sheen'),
      destCx: pr.left - containerRect.left + pr.width / 2,
      destCy: pr.top - containerRect.top + pr.height / 2,
      pickW: pr.width,
    });
  }

  const totalAnimated = visibleTargets.length;
  visibleTargets.forEach((target, idx) => {
    const sdx = stackCx - target.destCx;
    const sdy = stackCy - target.destCy;
    const sScale = (stackRefWidth / (target.pickW || stackRefWidth)) * stackScaleFactor;
    const delay = T.launchMs + staggerDelay(idx, totalAnimated, T.tileStaggerMs, T.maxStaggerMs);
    const tiltZ = idx % 2 === 0 ? -7 : 7;

    target.tile.classList.add('is-flying');
    target.tile.style.zIndex = String(35 - Math.min(idx, 30));
    flyingTiles.push(target.tile);

    const labelAnim = track(target.pick.animate([
      { transform: `translate(${sdx}px, ${sdy}px) perspective(850px) rotateY(0deg) rotateZ(0deg) scale(${sScale.toFixed(3)})`, opacity: 0, offset: 0 },
      { transform: `translate(${sdx}px, ${sdy}px) perspective(850px) rotateY(0deg) rotateZ(0deg) scale(${sScale.toFixed(3)})`, opacity: 1, offset: 0.02 },
      { transform: `translate(${(sdx * 0.48).toFixed(1)}px, ${(sdy * 0.48 - 18).toFixed(1)}px) perspective(850px) rotateY(-82deg) rotateZ(${tiltZ}deg) scale(${((sScale + 0.96) / 2).toFixed(3)})`, opacity: 1, offset: 0.46 },
      { transform: 'translate(0px, 0px) perspective(850px) rotateY(8deg) rotateZ(0deg) scale(1.03)', opacity: 1, offset: 0.82 },
      { transform: 'translate(0px, 0px) perspective(850px) rotateY(0deg) rotateZ(0deg) scale(1)', opacity: 1, offset: 1 },
    ], { duration: T.tileFlipMs, delay, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' }));

    if (target.sheen) {
      track(target.sheen.animate([
        { opacity: 0, transform: 'translateX(-85%)' },
        { opacity: 0.9, transform: 'translateX(0%)', offset: 0.45 },
        { opacity: 0, transform: 'translateX(95%)' },
      ], { duration: T.sheenMs, delay: delay + T.tileFlipMs * 0.54, easing: 'ease-out', fill: 'none' }));
    }

    const metaDelay = delay + T.tileFlipMs * 0.62;
    const settleAnims: Promise<unknown>[] = [];
    if (labelAnim) settleAnims.push(labelAnim.finished);

    if (target.meta) {
      const metaAnim = track(target.meta.animate([
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ], { duration: T.metaRevealMs, delay: metaDelay, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' }));
      if (metaAnim) settleAnims.push(metaAnim.finished);
    }

    const isSelected = target.tile.classList.contains('promo-tile--sel');
    const bgAnim = track(target.tile.animate([
      { backgroundColor: 'rgba(255, 255, 255, 0)', borderColor: 'rgba(227, 237, 248, 0)' },
      { backgroundColor: isSelected ? '#fff6ec' : '#ffffff', borderColor: isSelected ? '#ff7a00' : '#e3edf8' },
    ], { duration: T.metaRevealMs, delay: Math.max(0, metaDelay - 20), easing: 'ease-out', fill: 'backwards' }));
    if (bgAnim) settleAnims.push(bgAnim.finished);

    void Promise.allSettled(settleAnims).then(() => {
      target.tile.classList.remove('is-flying');
      target.tile.style.zIndex = '';
    });
  });

  void Promise.allSettled(animations.map(a => a.finished)).then(() => {
    if (!cleaned) fxLayer.replaceChildren();
  });

  return cleanup;
}

// ═══════════════════════════════════════════════════════════════════════════
// อนิเมชั่นการ์ดข้อมูลโปรโมชั่น (แบบที่ 32 · Right-Stub Peel Down — ผู้ใช้เลือก 2026-12-03):
//   1) คูปองใบจริง (.promo-info-ticket) ลอยขึ้นจากตำแหน่งการ์ดที่กดไปกลางจอ (0 → 250ms)
//   2) ซีกขวา (+ FREE) ฉีกโค้งร่วงลงล่างเหมือนฉีกหางตั๋ว (left top origin · rotate 12°→32° · y +130px)
//      ขณะที่ซีกซ้ายยกขึ้นเบา ๆ แล้วจางออก (250 → 630ms)
//   3) Popup แสดงรายการสินค้าที่ร่วมรายการคลี่ลงมาทับพอดีช่วงปลายการฉีก (ที่ 460ms)
// ใช้ Web Animations API ล้วน (ไม่มี setTimeout/setInterval) และเคารพ prefers-reduced-motion
// ═══════════════════════════════════════════════════════════════════════════

export const INFO_TEAR_TIMING = {
  liftMs: 250,
  peelMs: 500,
  revealOffsetMs: 210,
  popupEnterMs: 340,
  popupExitMs: 210,
  rowStaggerMs: 22,
  maxRowStagger: 13,
  backdropMs: 220,
} as const;

export interface InfoTicketOrigin {
  rect: { left: number; top: number; width: number; height: number };
  rightWidth: number;
  leftClone: HTMLElement;
  rightClone: HTMLElement;
  sourceTicket: HTMLElement;
}

function canUseWaapi(): boolean {
  return typeof window !== 'undefined' && typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
}

/** จับพิกัดและโคลนสองซีกของคูปองบนการ์ดข้อมูลก่อนเล่นอนิเมชั่นฉีก (คืน null เมื่อลดการเคลื่อนไหวหรือไม่มี WAAPI) */
export function captureInfoTicketOrigin(container: HTMLElement, promoId: number): InfoTicketOrigin | null {
  if (!canUseWaapi() || prefersReducedMotion()) return null;
  if (!container || typeof container.querySelector !== 'function') return null;

  const card = container.querySelector<HTMLElement>(`[data-promo-card="${promoId}"]`);
  if (!card || !card.classList.contains('promo-card--info')) return null;

  const ticket = card.querySelector<HTMLElement>('.promo-info-ticket');
  const leftSrc = ticket?.querySelector<HTMLElement>('.promo-info-left');
  const rightSrc = ticket?.querySelector<HTMLElement>('.promo-info-right');
  if (!ticket || !leftSrc || !rightSrc) return null;

  const r = ticket.getBoundingClientRect();
  const rr = rightSrc.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;

  const leftClone = leftSrc.cloneNode(true) as HTMLElement;
  const rightClone = rightSrc.cloneNode(true) as HTMLElement;
  leftClone.classList.add('promo-tear-half-l');
  rightClone.classList.add('promo-tear-half-r');
  rightClone.style.width = `${Math.round(rr.width || 112)}px`;

  return {
    rect: { left: r.left, top: r.top, width: r.width, height: r.height },
    rightWidth: Math.round(rr.width || 112),
    leftClone,
    rightClone,
    sourceTicket: ticket,
  };
}

/** เล่นอนิเมชั่นลอยคูปอง + ฉีกหางขวาโค้งร่วงลงล่าง (แบบที่ 32) แล้วเรียก onReveal เพื่อเปิด Popup */
export function playInfoTicketTear(
  stage: HTMLElement,
  origin: InfoTicketOrigin,
  onReveal: () => void,
): () => void {
  const animations: Animation[] = [];
  let cancelled = false;
  let revealed = false;

  const track = (anim: Animation | undefined | null): Animation | null => {
    if (anim) animations.push(anim);
    return anim ?? null;
  };

  const revealOnce = () => {
    if (cancelled || revealed) return;
    revealed = true;
    onReveal();
  };

  const cleanup = () => {
    if (cancelled) return;
    cancelled = true;
    for (const anim of animations) {
      try { anim.cancel(); } catch { /* ignore */ }
    }
    stage.replaceChildren();
    if (!revealed) {
      origin.sourceTicket.classList.remove('is-lifted');
    }
  };

  stage.replaceChildren();
  origin.sourceTicket.classList.add('is-lifted');

  const backdrop = document.createElement('div');
  backdrop.className = 'promo-tear-backdrop';

  const rig = document.createElement('div');
  rig.className = 'promo-tear-rig';
  rig.style.left = `${origin.rect.left}px`;
  rig.style.top = `${origin.rect.top}px`;
  rig.style.width = `${origin.rect.width}px`;
  rig.style.height = `${origin.rect.height}px`;
  rig.appendChild(origin.leftClone);
  rig.appendChild(origin.rightClone);

  stage.appendChild(backdrop);
  stage.appendChild(rig);

  const curCx = origin.rect.left + origin.rect.width / 2;
  const curCy = origin.rect.top + origin.rect.height / 2;
  const liftDx = Math.round(window.innerWidth / 2 - curCx);
  const liftDy = Math.round(window.innerHeight / 2 - curCy);
  const liftScale = window.innerWidth > 640 ? 1.08 : 1.02;

  track(backdrop.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: INFO_TEAR_TIMING.backdropMs,
    easing: 'ease-out',
    fill: 'forwards',
  }));

  const liftAnim = track(rig.animate([
    { transform: 'translate(0px, 0px) scale(1)' },
    { transform: `translate(${liftDx}px, ${liftDy}px) scale(${liftScale})` },
  ], {
    duration: INFO_TEAR_TIMING.liftMs,
    easing: 'cubic-bezier(0.2, 1.08, 0.32, 1)',
    fill: 'forwards',
  }));

  if (!liftAnim) {
    cleanup();
    onReveal();
    return () => {};
  }

  void liftAnim.finished.then(() => {
    if (cancelled) return;
    origin.rightClone.style.transformOrigin = 'left top';

    const leftPeel = track(origin.leftClone.animate([
      { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
      { transform: 'translate(0px, -14px) scale(1.03)', opacity: 1, offset: 0.5 },
      { transform: 'translate(0px, -30px) scale(0.96)', opacity: 0 },
    ], {
      duration: INFO_TEAR_TIMING.peelMs,
      easing: 'ease-out',
      fill: 'forwards',
    }));

    const rightPeel = track(origin.rightClone.animate([
      { transform: 'translate(0px, 0px) rotate(0deg)', opacity: 1 },
      { transform: 'translate(18px, 26px) rotate(12deg)', opacity: 1, offset: 0.42 },
      { transform: 'translate(48px, 130px) rotate(32deg)', opacity: 0 },
    ], {
      duration: INFO_TEAR_TIMING.peelMs,
      easing: 'cubic-bezier(0.32, 0.08, 0.6, 1)',
      fill: 'forwards',
    }));

    // เปิด Popup ช่วงปลายการฉีกโดยใช้ WAAPI ล้วน (ไม่ใช้ setTimeout)
    const triggerAnim = track(stage.animate([{ opacity: 1 }, { opacity: 1 }], {
      duration: INFO_TEAR_TIMING.revealOffsetMs,
    }));
    if (triggerAnim) {
      void triggerAnim.finished.then(() => revealOnce()).catch(() => {});
    } else {
      revealOnce();
    }

    const doneList = [leftPeel?.finished, rightPeel?.finished].filter(Boolean) as Promise<unknown>[];
    void Promise.allSettled(doneList).then(() => {
      if (cancelled) return;
      revealOnce();
      stage.replaceChildren();
    });
  }).catch(() => {});

  return cleanup;
}

/** อนิเมชั่นเปิด Popup รายการสินค้าร่วมรายการ (แบบที่ 32: คลี่ลงจากด้านบน + ทยอยลอยแถวแรก ๆ) */
export function playInfoPopupEnter(overlay: HTMLElement, box: HTMLElement, fromTear: boolean): () => void {
  if (!canUseWaapi() || prefersReducedMotion()) return () => {};
  const animations: Animation[] = [];
  const track = (anim: Animation | undefined | null) => { if (anim) animations.push(anim); };

  if (!fromTear) {
    track(overlay.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: INFO_TEAR_TIMING.backdropMs,
      easing: 'ease-out',
    }));
  }

  box.style.transformOrigin = 'top center';
  track(box.animate([
    { opacity: 0, transform: 'translateY(-20px) scaleY(0.84)' },
    { opacity: 1, transform: 'translateY(0px) scaleY(1)' },
  ], {
    duration: INFO_TEAR_TIMING.popupEnterMs,
    easing: 'cubic-bezier(0.22, 0.95, 0.36, 1)',
  }));

  const rows = box.querySelectorAll<HTMLElement>('.promo-info-pop-row');
  const limit = Math.min(rows.length, INFO_TEAR_TIMING.maxRowStagger);
  for (let i = 0; i < limit; i++) {
    track(rows[i].animate([
      { opacity: 0, transform: 'translateY(9px)' },
      { opacity: 1, transform: 'translateY(0px)' },
    ], {
      duration: 280,
      delay: 60 + i * INFO_TEAR_TIMING.rowStaggerMs,
      easing: 'cubic-bezier(0.22, 0.9, 0.36, 1)',
      fill: 'backwards',
    }));
  }

  return () => {
    for (const anim of animations) {
      try { anim.cancel(); } catch { /* ignore */ }
    }
  };
}

/** อนิเมชั่นปิด Popup รายการสินค้าร่วมรายการ แล้วเรียก onDone เมื่อจบ */
export function playInfoPopupExit(overlay: HTMLElement, box: HTMLElement, onDone: () => void): () => void {
  if (!canUseWaapi() || prefersReducedMotion()) {
    onDone();
    return () => {};
  }

  let finished = false;
  const finishOnce = () => {
    if (finished) return;
    finished = true;
    onDone();
  };

  const ovAnim = overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: INFO_TEAR_TIMING.popupExitMs,
    easing: 'ease-in',
    fill: 'forwards',
  });
  const boxAnim = box.animate([
    { opacity: 1, transform: 'scale(1) translateY(0px)' },
    { opacity: 0, transform: 'scale(0.94) translateY(10px)' },
  ], {
    duration: INFO_TEAR_TIMING.popupExitMs,
    easing: 'ease-in',
    fill: 'forwards',
  });

  void Promise.allSettled([ovAnim.finished, boxAnim.finished]).then(() => finishOnce());

  return () => {
    try { ovAnim.cancel(); } catch { /* ignore */ }
    try { boxAnim.cancel(); } catch { /* ignore */ }
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// อนิเมชั่นตอนกดปุ่ม "← กลับ" หน้าโปร → หน้าการ์ด (แบบที่ 1 · Slide Right & Reveal — ผู้ใช้เลือก 2026-12-03):
//   1) ปุ่ม "← กลับ" ยุบเบา ๆ (scale 0.95) + ลูกศร ← สไลด์ซ้าย (-5px) (0 → 190ms)
//   2) หน้าโปร (ชั้น 2) เลื่อนขวา (+44px) พร้อมจางออก (50 → 225ms) แล้วสลับกลับหน้าการ์ด
//   3) หน้าการ์ด (ชั้น 1) สไลด์เข้าจากซ้าย (-28px → 0) พร้อมจางชัด (240ms) + ขอบการ์ดเดิมเรืองฟ้าสั้น ๆ
// ใช้ Web Animations API ล้วน (ไม่มี setTimeout/setInterval) และเคารพ prefers-reduced-motion
// ═══════════════════════════════════════════════════════════════════════════

export const DETAIL_BACK_TIMING = {
  btnMs: 190,
  exitDelayMs: 50,
  exitMs: 175,
  enterMs: 240,
  highlightDelayMs: 120,
  highlightMs: 420,
} as const;

/** เล่นอนิเมชั่นปุ่ม "← กลับ" และหน้าโปรเลื่อนขวาจางออก แล้วเรียก onDone เมื่อจบ */
export function playDetailBackExit(
  detailRoot: HTMLElement | null,
  backBtn: HTMLElement | null,
  onDone: () => void,
): () => void {
  if (!detailRoot || !canUseWaapi() || prefersReducedMotion()) {
    onDone();
    return () => {};
  }

  const T = DETAIL_BACK_TIMING;
  const animations: Animation[] = [];
  let cancelled = false;
  let done = false;

  const track = (anim: Animation | undefined | null): Animation | null => {
    if (anim) animations.push(anim);
    return anim ?? null;
  };

  const finishOnce = () => {
    if (cancelled || done) return;
    done = true;
    onDone();
  };

  const cleanup = () => {
    if (cancelled) return;
    cancelled = true;
    for (const anim of animations) {
      try { anim.cancel(); } catch { /* ignore */ }
    }
    animations.length = 0;
  };

  if (backBtn) {
    track(backBtn.animate([
      { transform: 'scale(1)' },
      { transform: 'scale(0.95)', backgroundColor: '#eaf3fc', borderColor: '#4891db', offset: 0.45 },
      { transform: 'scale(1)' },
    ], {
      duration: T.btnMs,
      easing: 'cubic-bezier(0.22, 0.9, 0.36, 1)',
    }));

    const arrow = backBtn.querySelector<HTMLElement>('.promo-ic');
    if (arrow) {
      track(arrow.animate([
        { transform: 'translateX(0px)' },
        { transform: 'translateX(-5px)', offset: 0.5 },
        { transform: 'translateX(0px)' },
      ], {
        duration: T.btnMs,
        easing: 'cubic-bezier(0.22, 0.9, 0.36, 1)',
      }));
    }
  }

  const exitAnim = track(detailRoot.animate([
    { opacity: 1, transform: 'translateX(0px)' },
    { opacity: 0, transform: 'translateX(44px)' },
  ], {
    duration: T.exitMs,
    delay: T.exitDelayMs,
    easing: 'cubic-bezier(0.4, 0, 1, 1)',
    fill: 'forwards',
  }));

  if (!exitAnim) {
    finishOnce();
    return cleanup;
  }

  void exitAnim.finished.then(() => finishOnce()).catch(() => {});

  return cleanup;
}

/** เล่นอนิเมชั่นหน้าการ์ดเลื่อนเข้าจากซ้าย + ขอบการ์ดเดิมเรืองฟ้าสั้น ๆ หลังกลับจากหน้าโปร */
export function playOverviewBackEnter(
  overviewRoot: HTMLElement | null,
  targetCard: HTMLElement | null,
): () => void {
  if (!overviewRoot || !canUseWaapi() || prefersReducedMotion()) return () => {};

  const T = DETAIL_BACK_TIMING;
  const animations: Animation[] = [];
  const track = (anim: Animation | undefined | null) => { if (anim) animations.push(anim); };

  track(overviewRoot.animate([
    { opacity: 0, transform: 'translateX(-28px)' },
    { opacity: 1, transform: 'translateX(0px)' },
  ], {
    duration: T.enterMs,
    easing: 'cubic-bezier(0.22, 0.9, 0.36, 1)',
  }));

  if (targetCard) {
    track(targetCard.animate([
      { boxShadow: '0 0 0 0 rgba(72, 145, 219, 0)', borderColor: '#cfe0f2' },
      { boxShadow: '0 0 0 4px rgba(72, 145, 219, 0.28)', borderColor: '#4891db', offset: 0.45 },
      { boxShadow: '0 4px 16px rgba(45, 108, 173, 0.08)', borderColor: '#cfe0f2' },
    ], {
      duration: T.highlightMs,
      delay: T.highlightDelayMs,
      easing: 'ease-out',
    }));
  }

  return () => {
    for (const anim of animations) {
      try { anim.cancel(); } catch { /* ignore */ }
    }
    animations.length = 0;
  };
}
