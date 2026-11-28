// Drag-anywhere slingshot aiming (REQ-002, DES-008, DEC-004). DOM-free.
import { clampAim } from '../sim/sim';

export const MIN_DRAG_PX = 40;

export interface Aim {
  /** Unit launch direction (sim coords), or null when the gesture would cancel. */
  dir: { x: number; y: number } | null;
  /** Pull strength 0..1 for visuals. */
  power: number;
}

/** Aim from a drag in CSS pixels: launch opposite to the drag vector. */
export function aimFromDrag(start: { x: number; y: number }, cur: { x: number; y: number }, minDrag = MIN_DRAG_PX): Aim {
  const dx = cur.x - start.x, dy = cur.y - start.y;
  const l = Math.sqrt(dx * dx + dy * dy);
  if (l < minDrag) return { dir: null, power: 0 };
  // Pulling up (aiming down) cancels.
  if (-dy >= 0) return { dir: null, power: 0 };
  return { dir: clampAim({ x: -dx, y: -dy }), power: Math.min(1, l / 200) };
}
