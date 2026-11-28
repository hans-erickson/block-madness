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
    const kinds = { b: 'bomb', t: 'trigger', h: 'harden', s: 'spread', c: 'chain', f: 'fire', i: 'ice', w: 'heavy' };
    for (const [p, k] of Object.entries(kinds)) expect(parseToken(`${p}3`)).toMatchObject({ kind: k, hp: 3 });
    expect(parseToken('+')).toEqual({ t: 'pickup' });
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
    expect(errs({ walls: [{ row: 3, col: 0, len: 1, route: [0] }] })).toMatch(/overlaps/));
  it('rejects bad spiders', () => expect(errs({ spiders: [{ atShot: 0, col: 1 }] })).toMatch(/atShot/));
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
