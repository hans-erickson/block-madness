// Stable state hash for determinism tests (REQ-036).
import type { World } from './types';

export function snapshot(w: World): string {
  const { level: _level, rng, ...rest } = w;
  return JSON.stringify({ ...rest, rng: rng.state });
}

/** FNV-1a 32-bit over the snapshot string. */
export function hashWorld(w: World): string {
  const s = snapshot(w);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
