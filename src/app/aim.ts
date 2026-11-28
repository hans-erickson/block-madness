// Point-to-aim (REQ-002, DES-008, DEC-004). DOM-free.
import { clampAim } from '../sim/sim';
import { BALL_R, LAUNCH_Y } from '../sim/types';

export interface Aim {
  /** Unit launch direction (sim coords), or null when releasing now would cancel. */
  dir: { x: number; y: number } | null;
}

/** Aim from `origin` (the launcher) toward point `p`, both in simulation units. */
export function aimAt(origin: { x: number; y: number }, p: { x: number; y: number }): Aim {
  if (p.y >= LAUNCH_Y - BALL_R) return { dir: null };
  return { dir: clampAim({ x: p.x - origin.x, y: p.y - origin.y }) };
}
