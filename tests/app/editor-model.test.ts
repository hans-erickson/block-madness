// The level editor's model (REQ-136, DES-073).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PALETTE, check, fromJson, lookOf, newDraft, setRowCount, toJson } from '../../src/app/editor-model';
import { parseToken } from '../../src/sim/level';
import { COLS } from '../../src/sim/types';

describe('level editor model (REQ-136)', () => {
  it('every palette button paints a token the game knows', () => {
    for (const g of PALETTE) for (const it of g.items) expect(parseToken(it.token({ hp: 5, ch: 2, pair: 'b' })), it.label).not.toBeNull();
  });
  it('a level file goes through the editor unchanged, keeping what the editor does not edit', () => {
    for (const n of ['22', '23', '25']) {
      const j = JSON.parse(readFileSync(`src/levels/preview/${n}.json`, 'utf8'));
      const back = toJson(fromJson(j));
      expect(back.rows).toEqual(j.rows.map((r: string) => r.split(/\s+/).join(' ')));
      for (const k of ['volley', 'lowestRow', 'paddles', 'spiders', 'stars', 'seed']) expect(back[k]).toEqual(j[k]);
      expect(check(fromJson(j))).toEqual([]);
    }
  });
  it('a new draft is empty and lists the problem; one block makes it playable', () => {
    const d = newDraft();
    expect(d.grid.every((r) => r.length === COLS && r.every((t) => t === '.'))).toBe(true);
    expect(check(d).length).toBeGreaterThan(0);
    d.grid[0][0] = '5';
    expect(check(d)).toEqual([]);
  });
  it('rows are added at the top while there is room, then at the bottom, and painted cells keep their board row', () => {
    const d = newDraft(4); // rows 16..19
    d.grid[3][0] = '5'; // row 16
    const rowOf = () => { const i = d.grid.findIndex((r) => r[0] === '5'); return d.lowestRow + d.grid.length - 1 - i; };
    setRowCount(d, 6);
    expect(d.grid).toHaveLength(6);
    expect([d.lowestRow, rowOf()]).toEqual([14, 16]);
    d.lowestRow = 10; setRowCount(d, 8); // room at the top again
    expect([d.lowestRow, d.lowestRow + d.grid.length - 1]).toEqual([10, 17]);
    setRowCount(d, 99);
    expect([d.lowestRow, d.grid.length]).toEqual([1, 19]);
  });
  it('colors cells by what they are', () => {
    expect(['.', '5', '*3', 'f4', '#', '#i', 'D@1', 'S1', 'Pa', 'zz'].map(lookOf)).toEqual(['empty', 'block', 'gem', 'element', 'steel', 'steel', 'door', 'switch', 'field', 'bad']);
  });
});
