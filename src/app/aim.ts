// Point-to-aim (REQ-002, DES-008, DEC-004). DOM-free.
import { canFireMutual, clampAim, mutualOrigin, twinStart } from '../sim/sim';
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
 * Start point and direction of each twin volley that firing now would send (one per Mirror-family madness), for the
 * faint twin preview lines (REQ-002, REQ-063): the ready meters' for a shot, and the current shot's for a Mutual volley (REQ-048).
 */
export function twinAims(w: World, dir: { x: number; y: number }): { start: { x: number; y: number }; dir: { x: number; y: number }; behind: boolean }[] {
  const second = canFireMutual(w);
  if (w.phase !== 'aiming' && !second) return [];
  const kinds = second ? w.madness : w.meters.filter((m) => m.ready).map((m) => m.type);
  return kinds
    .filter((k) => MIRROR_KINDS.includes(k))
    .map((k) => { const t = twinStart(w, k, second ? mutualOrigin(w) : w.launcherX, dir); return { start: { x: t.x, y: t.y }, dir: t.dir, behind: k === 'mirrorBack' && !!w.back }; });
}
