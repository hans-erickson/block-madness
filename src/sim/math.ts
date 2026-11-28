// Deterministic vector math (DES-002, DEC-002).
// Only + - * / and Math.sqrt are used: IEEE-754 rounds these identically on every engine.
// Never use Math.sin/cos/atan2/random anywhere under src/sim.

export interface Vec {
  x: number;
  y: number;
}

export const vec = (x: number, y: number): Vec => ({ x, y });
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec, s: number): Vec => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y;
export const len = (a: Vec): number => Math.sqrt(a.x * a.x + a.y * a.y);

export function normalize(a: Vec): Vec {
  const l = len(a);
  return l === 0 ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
}

/** Reflect v about a unit normal n. */
export function reflect(v: Vec, n: Vec): Vec {
  const d = 2 * dot(v, n);
  return { x: v.x - d * n.x, y: v.y - d * n.y };
}

/**
 * Rotate v by angle θ given as t = tan(θ/2) (rational parametrisation).
 * Positive t rotates from +x toward +y (clockwise on screen, since y is down).
 */
export function rotate(v: Vec, t: number): Vec {
  const t2 = t * t;
  const c = (1 - t2) / (1 + t2);
  const s = (2 * t) / (1 + t2);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

// Precomputed tan(θ/2) constants.
export const T_15DEG = 0.13165249758739583; // tan(7.5°)
export const T_40DEG = 0.36397023426620234; // tan(20°)
// sin/cos constants.
export const SIN_8DEG = 0.13917310096006544;
export const COS_8DEG = 0.9902680687415704;
export const SIN_5DEG = 0.08715574274765817;
