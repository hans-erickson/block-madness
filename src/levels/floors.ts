// HP floors for the chapters campaign (REQ-076, DES-046, DEC-043): block HP rises through the campaign
// so effects have something to work on. Shared by the tuning tool and the campaign test.
import type { BlockKind, Level, Token } from '../sim/types';

/** Element and mega blocks: their effect is wasted if one hit breaks them. */
const SPECIAL: BlockKind[] = ['fire', 'ice', 'heavy', 'mega'];

export const chapterOf = (n: number): number => Math.ceil(n / 10);
/** Mean HP of the counted blocks for level n (1-based); it stops rising at 9, near level 97 (DEC-045). */
export const meanFloor = (n: number): number => Math.min(9, 1 + (n - 1) / 12);
/** Largest share of counted blocks with 1 HP. */
export const oneShareMax = (n: number): number => (n < 4 ? 1 : chapterOf(n) < 3 ? 0.5 : 0.25);
/** Least HP of an element or mega block in chapter ch. */
export const specialMin = (ch: number): number => Math.min(9, Math.max(3, ch));

/**
 * The blocks the floors count: breakable blocks with HP, except bombs (they act by exploding and keep
 * their HP, DEC-013). Gems, steel, and rotating steel are not breakable.
 */
const counted = (t: Token): t is Extract<Token, { t: 'block' }> =>
  t.t === 'block' && t.kind !== 'steel' && !t.steel && t.kind !== 'gem' && t.kind !== 'bomb';

export interface FloorStats { mean: number; oneShare: number; lowSpecial: number }

export function floorStats(L: Pick<Level, 'rows' | 'back'>, n: number): FloorStats {
  const blocks = [...L.rows, ...(L.back ?? [])].flat().filter(counted);
  const ch = chapterOf(n);
  return {
    mean: blocks.length ? blocks.reduce((s, b) => s + b.hp, 0) / blocks.length : 0,
    oneShare: blocks.length ? blocks.filter((b) => b.hp === 1).length / blocks.length : 0,
    lowSpecial: blocks.filter((b) => SPECIAL.includes(b.kind) && b.hp < specialMin(ch)).length,
  };
}

/** What a level misses of its floors (empty = it meets them). Level 1 is exempt. */
export function floorProblems(L: Pick<Level, 'rows' | 'back'>, n: number): string[] {
  if (n === 1) return [];
  const s = floorStats(L, n);
  const out: string[] = [];
  if (s.mean < meanFloor(n) - 1e-9) out.push(`mean HP ${s.mean.toFixed(2)} < ${meanFloor(n).toFixed(2)}`);
  if (s.oneShare > oneShareMax(n) + 1e-9) out.push(`${Math.round(s.oneShare * 100)}% of blocks have 1 HP (max ${Math.round(oneShareMax(n) * 100)}%)`);
  if (s.lowSpecial) out.push(`${s.lowSpecial} element or mega block(s) under ${specialMin(chapterOf(n))} HP`);
  return out;
}

/** Raise element and mega tokens in a level file's rows to the chapter minimum (tuning, DES-046). */
export function raiseSpecials(rows: string[], n: number): string[] {
  const min = specialMin(chapterOf(n));
  return rows.map((r) => r.split(/\s+/).map((tok) => {
    const m = /^([fiwm])(\d+)(![1-9])?$/.exec(tok);
    return m && Number(m[2]) < min ? `${m[1]}${min}${m[3] ?? ''}` : tok;
  }).join(' '));
}
