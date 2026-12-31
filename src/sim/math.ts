// Deterministic vector math (DES-002, DEC-002).
// Only + - * / and Math.sqrt are used: IEEE-754 rounds these identically on every engine.
// Never use Math.sin/cos/atan2/hypot/pow/random or ** anywhere under src/sim: engines round them differently (tests/sim/math.test.ts checks).

export interface Vec {
  x: number;
  y: number;
}

/** x², rounded the same everywhere (`**` need not be). */
export const sq = (x: number): number => x * x;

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

// Deterministic sine and cosine (DEC-018): range reduction to [−π/4, π/4] plus a quadrant,
// then fixed Taylor polynomials evaluated in a fixed order with only + − ×.
export const PI = 3.141592653589793;
const HALF_PI = 1.5707963267948966;

function sinPoly(x: number): number {
  const x2 = x * x;
  return x * (1 + x2 * (-1 / 6 + x2 * (1 / 120 + x2 * (-1 / 5040 + x2 * (1 / 362880 + x2 * (-1 / 39916800))))));
}
function cosPoly(x: number): number {
  const x2 = x * x;
  return 1 + x2 * (-1 / 2 + x2 * (1 / 24 + x2 * (-1 / 720 + x2 * (1 / 40320 + x2 * (-1 / 3628800 + x2 * (1 / 479001600))))));
}

/** Unit vector at angle θ (radians, from +x toward +y), bit-identical on every engine. */
export function dir(theta: number): Vec {
  const q = Math.round(theta / HALF_PI);
  const r = theta - q * HALF_PI;
  const s = sinPoly(r), c = cosPoly(r);
  switch (((q % 4) + 4) % 4) {
    case 0: return { x: c, y: s };
    case 1: return { x: -s, y: c };
    case 2: return { x: -c, y: -s };
    default: return { x: s, y: -c };
  }
}

/** n evenly spaced unit vectors starting at angle θ0. */
export function evenDirs(n: number, theta0: number): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < n; i++) out.push(dir(theta0 + (i * 2 * PI) / n));
  return out;
}
