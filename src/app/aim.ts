// Point-to-aim (REQ-002, DES-008, DEC-004). DOM-free.
import { clampAim, twinStart } from '../sim/sim';
import { BALL_R, LAUNCH_Y, MIRROR_KINDS, type World } from '../sim/types';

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
 * Start point and direction of each twin volley the next shot will fire (one per ready Mirror-family
 * meter: Mirror, Top Mirror, Side Mirror), for the faint twin preview lines (REQ-002, REQ-063).
 */
export function twinAims(w: World, dir: { x: number; y: number }): { start: { x: number; y: number }; dir: { x: number; y: number }; behind: boolean }[] {
  if (w.phase !== 'aiming') return [];
  return w.meters
    .filter((m) => m.ready && MIRROR_KINDS.includes(m.type))
    .map((m) => { const t = twinStart(w, m.type, w.launcherX, dir); return { start: { x: t.x, y: t.y }, dir: t.dir, behind: m.type === 'mirrorBack' && !!w.back }; });
}
