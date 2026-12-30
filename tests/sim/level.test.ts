import { describe, expect, it } from 'vitest';
import { parseLevel, parseToken } from '../../src/sim/level';
import { COLS, VISIBLE_ROWS, W } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { lvl } from './helpers';

const base = { id: 1, name: 'x', seed: 1, volley: 1, stars: { three: 3, two: 5 }, lowestRow: 3, rows: ['1 . . . . . . . . . . . . . .'] };
const errs = (patch: Record<string, unknown>) => {
  const r = parseLevel({ ...base, ...patch });
  return r.errors.map((e) => `${e.path}: ${e.message}`).join('\n');
};

describe('level tokens', () => {
  it('parses every token', () => {
    expect(parseToken('.')).toEqual({ t: 'empty' });
    expect(parseToken('7')).toEqual({ t: 'block', kind: 'std', hp: 7, hidesSpinner: false });
    expect(parseToken('p4')).toEqual({ t: 'block', kind: 'std', hp: 4, hidesSpinner: true });
    expect(parseToken('#')).toMatchObject({ kind: 'steel' });
    const kinds = { b: 'bomb', u: 'push', h: 'harden', s: 'spread', c: 'chain', f: 'fire', i: 'ice', w: 'heavy' };
    for (const [p, k] of Object.entries(kinds)) expect(parseToken(`${p}3`)).toMatchObject({ kind: k, hp: 3 });
    expect(parseToken('+')).toEqual({ t: 'pickup' });
    expect(parseToken('M')).toEqual({ t: 'pickup', money: true });
    expect(parseToken('L-')).toEqual({ t: 'laser', dir: 'h' });
    expect(parseToken('L|')).toEqual({ t: 'laser', dir: 'v' });
    expect(parseToken('O')).toEqual({ t: 'bumper' });
    expect(parseToken('Pq')).toEqual({ t: 'portal', pair: 'q' });
    expect(parseToken('x9')).toBeNull();
    expect(parseToken('0')).toBeNull();
  });
});

describe('level validation', () => {
  it('accepts a valid level', () => expect(parseLevel(base).errors).toEqual([]));
  it('rejects wrong token counts', () => expect(errs({ rows: ['1 1 1'] })).toMatch(/15 tokens/));
  it('rejects unknown tokens', () => expect(errs({ rows: ['1 . . . . . . . . . . . . . zz'] })).toMatch(/unknown token/));
  it('rejects unpaired portals', () => expect(errs({ rows: ['1 Pa . . . . . . . . . . . . .'] })).toMatch(/portal Pa/));
  it('rejects levels without breakables', () => expect(errs({ rows: ['# . . . . . . . . . . . . . .'] })).toMatch(/breakable/));
  it('rejects bad stars', () => expect(errs({ stars: { three: 6, two: 5 } })).toMatch(/three must be/));
  it('rejects bad lowestRow', () => expect(errs({ lowestRow: 0 })).toMatch(/lowestRow/));
  it('rejects walls leaving the grid', () =>
    expect(errs({ walls: [{ row: 1, col: 13, len: 3, route: [13] }] })).toMatch(/leaves the grid/));
  it('rejects walls overlapping cells', () =>
    expect(errs({ walls: [{ row: 3, col: 0, len: 1, range: [0, 4] }] })).toMatch(/overlaps/));
  it('rejects bad spiders', () => expect(errs({ spiders: [{ atShot: 0, col: 1 }] })).toMatch(/atShot/));
  it('rejects per-spider hp and capture', () => {
    expect(errs({ spiders: [{ atShot: 1, col: 1, hp: 2 }] })).toMatch(/spider type/);
    expect(errs({ spiders: [{ atShot: 1, col: 1, capture: 2 }] })).toMatch(/spider type/);
  });
  it('rejects an unknown spider type', () => expect(errs({ spiders: [{ atShot: 1, col: 1, type: 'huge' }] })).toMatch(/spider type/));
  it('rejects an unknown madness type', () => expect(errs({ madness: 'chaos' })).toMatch(/madness/));
  it('rejects a bad chainDamage', () => expect(errs({ chainDamage: 0 })).toMatch(/chainDamage/));
  it('rejects a wall starting outside its range', () =>
    expect(errs({ walls: [{ row: 1, col: 5, len: 2, range: [0, 3] }] })).toMatch(/within range/));
});

describe('new level fields (DES-007)', () => {
  const ok = (patch: Record<string, unknown>) => {
    const r = parseLevel({ ...base, ...patch });
    if (!r.level) throw new Error(JSON.stringify(r.errors));
    return r.level;
  };
  it('defaults madness to mitosis, chainDamage to 3, and spiders to standard with web HP 8', () => {
    const L = ok({ spiders: [{ atShot: 1, col: 1 }] });
    expect(L.madness).toBe('mitosis');
    expect(L.chainDamage).toBe(3);
    expect(L.spiders[0]).toMatchObject({ type: 'standard', webHp: 8 });
  });
  it('reads madness types, myriad (and its old names rotating and cycle), and multi-madness pairs', () => {
    for (const m of ['mitosis', 'mirror', 'mega', 'meteor', 'magma', 'mutual', 'myriad']) expect(ok({ madness: m }).madness).toBe(m);
    expect(ok({ madness: 'cycle' }).madness).toBe('myriad');
    expect(ok({ madness: 'rotating' }).madness).toBe('myriad');
    expect(ok({ madness: ['mega', 'meteor'] }).madness).toEqual(['mega', 'meteor']);
    expect(ok({ madness: ['mirrorTop', 'mutual'] }).madness).toEqual(['mirrorTop', 'mutual']);
  });
  it('rejects bad multi-madness pairs and trigger tokens', () => {
    expect(errs({ madness: ['mega', 'mega'] })).toMatch(/madness/);
    expect(errs({ madness: ['mutual', 'mutual'] })).toMatch(/madness/);
    expect(errs({ madness: ['mutual', 'myriad'] })).toMatch(/madness/);
    expect(errs({ madness: ['mega'] })).toMatch(/madness/);
  });
  it('reads a wall range and speed, and converts an old route to its range', () => {
    expect(ok({ walls: [{ row: 1, col: 2, len: 2, range: [1, 6], speed: 30 }] }).walls[0]).toEqual({ axis: 'h', row: 1, col: 2, len: 2, min: 1, max: 6, speed: 30 });
    expect(ok({ walls: [{ row: 1, col: 4, len: 2, route: [4, 2, 8] }] }).walls[0]).toMatchObject({ min: 2, max: 8, speed: 48 });
  });
});

describe('createWorld (REQ-001)', () => {
  it('places rows at lowestRow and above, 15 columns wide with 20 visible rows', () => {
    const w = createWorld(lvl(['1 . . . . . .', '. . . . . . 2'], { lowestRow: 2 }));
    expect(W).toBe(720);
    expect(VISIBLE_ROWS).toBe(20);
    expect(COLS).toBe(15);
    expect(w.grid[0].length).toBe(COLS);
    expect(w.grid.length).toBeGreaterThanOrEqual(VISIBLE_ROWS);
    expect(w.grid[2][6]).toMatchObject({ kind: 'std', hp: 2 });
    expect(w.grid[2][14]).toBeNull();
    expect(w.grid[3][0]).toMatchObject({ kind: 'std', hp: 1 });
  });
  it('supports rows above the visible area', () => {
    const rows = Array.from({ length: 20 }, () => '1 . . . . . .');
    const w = createWorld(lvl(rows, { lowestRow: 5 }));
    expect(w.grid.length).toBe(25);
    expect(w.grid[24][0]).toMatchObject({ hp: 1 });
  });
  it('retry builds an identical fresh world (REQ-011)', () => {
    const L = lvl(['3 3 3 . . . .']);
    expect(JSON.stringify(createWorld(L).grid)).toBe(JSON.stringify(createWorld(L).grid));
  });
});
