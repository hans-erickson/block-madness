// Point-to-aim (REQ-002, DES-008, DEC-004). DOM-free.
import { clampAim } from '../sim/sim';
import { BALL_R, LAUNCH_Y, type World } from '../sim/types';

export interface Aim {
  /** Unit launch direction (sim coords), or null when releasing now would cancel. */
  dir: { x: number; y: number } | null;
}

/** Aim from `origin` (the launcher) toward point `p`, both in simulation units. */
export function aimAt(origin: { x: number; y: number }, p: { x: number; y: number }): Aim {
  if (p.y >= LAUNCH_Y - BALL_R) return { dir: null };
  return { dir: clampAim({ x: p.x - origin.x, y: p.y - origin.y }) };
}

/**
 * The mirrored aim when the next shot has Mirror madness (a ready mirror meter, alone or combined),
 * reflected about the vertical through the launcher (REQ-002, DES-008); otherwise null.
 */
export function mirrorDir(w: World, dir: { x: number; y: number }): { x: number; y: number } | null {
  if (w.phase !== 'aiming' || !w.meters.some((m) => m.ready && m.type === 'mirror')) return null;
  return { x: -dir.x, y: dir.y };
}
