// Pointer input for point-to-aim (REQ-002, REQ-037, DES-008).
import { aimAt, type Aim } from './aim';

export interface AimHandlers {
  canAim(): boolean;
  /** Launch origin in simulation units (launcher, or the secondary volley's launch point). */
  origin(): { x: number; y: number };
  /** Convert client (CSS px) coordinates to simulation units. */
  toSim(clientX: number, clientY: number): { x: number; y: number };
  onAim(a: Aim | null): void; // null = gesture ended
  onRelease(a: Aim): void;
}

export function attachAimInput(canvas: HTMLCanvasElement, h: AimHandlers): void {
  let id: number | null = null;
  const aimFor = (e: PointerEvent) => aimAt(h.origin(), h.toSim(e.clientX, e.clientY));

  canvas.addEventListener('pointerdown', (e) => {
    if (id !== null || !h.canAim()) return;
    e.preventDefault();
    id = e.pointerId;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers can't be captured; aiming still works */
    }
    h.onAim(aimFor(e));
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    e.preventDefault();
    if (!h.canAim()) return end();
    h.onAim(aimFor(e));
  });
  const end = () => {
    id = null;
    h.onAim(null);
  };
  canvas.addEventListener('pointerup', (e) => {
    if (e.pointerId !== id) return;
    e.preventDefault();
    const a = aimFor(e);
    if (a.dir && h.canAim()) h.onRelease(a);
    end();
  });
  canvas.addEventListener('pointercancel', (e) => {
    if (e.pointerId === id) end();
  });
}
