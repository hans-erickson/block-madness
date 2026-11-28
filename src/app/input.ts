// Pointer input for aiming (REQ-002, REQ-037, DES-008).
import { aimFromDrag, type Aim } from './aim';

export interface AimHandlers {
  canAim(): boolean;
  onAim(a: Aim | null): void; // null = gesture ended / cleared
  onRelease(a: Aim): void;
}

export function attachAimInput(canvas: HTMLCanvasElement, h: AimHandlers): void {
  let start: { x: number; y: number } | null = null;
  let id: number | null = null;
  let last: Aim | null = null;

  canvas.addEventListener('pointerdown', (e) => {
    if (id !== null || !h.canAim()) return;
    e.preventDefault();
    id = e.pointerId;
    start = { x: e.clientX, y: e.clientY };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers can't be captured; dragging still works */
    }
    last = { dir: null, power: 0 };
    h.onAim(last);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id || !start) return;
    e.preventDefault();
    if (!h.canAim()) return cancel();
    last = aimFromDrag(start, { x: e.clientX, y: e.clientY });
    h.onAim(last);
  });
  const end = (e: PointerEvent, fire: boolean) => {
    if (e.pointerId !== id) return;
    e.preventDefault();
    const a = start ? aimFromDrag(start, { x: e.clientX, y: e.clientY }) : last;
    if (fire && a && a.dir && h.canAim()) h.onRelease(a);
    cancel();
  };
  const cancel = () => {
    id = null;
    start = null;
    last = null;
    h.onAim(null);
  };
  canvas.addEventListener('pointerup', (e) => end(e, true));
  canvas.addEventListener('pointercancel', (e) => end(e, false));
}
