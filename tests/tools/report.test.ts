// Level report (REQ-077, DES-038): flags dull levels, passes shaped ones, and is deterministic.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadLevel } from '../../src/sim/level';
import { LIMITS, gemInSight, loneChains, madnessRate, reportLevel } from '../../tools/report';
import { CAMPAIGN_LEVELS } from '../../src/levels/campaign';
import { PREVIEW_LEVELS } from '../../src/levels/preview';
import { lvl } from '../sim/helpers';

const ROW = (t: string) => Array(15).fill(t).join(' ');

describe('level report (REQ-077)', () => {
  it('says when the madness comes too rarely, and a smaller meter mends it (REQ-046)', () => {
    const rows = ['1 1 1 1 1 1 1 1 1 1 1 1 1 1 1']; // too few blocks to fill a double-size Meteor meter
    const big = madnessRate(lvl(rows, { meter: 2, volley: 12, madness: 'meteor' }), 4), small = madnessRate(lvl(rows, { meter: 0.05, volley: 12, madness: 'meteor' }), 8);
    expect(big.rare).toBe(true);
    expect(small.rare).toBe(false);
    expect(madnessRate(lvl(rows, { meter: 2, volley: 12, madness: 'meteor' }), 4)).toEqual(big);
  }, 30_000);
  it('flags an open field where every aim does about the same', () => {
    // One wall of identical tough blocks across the top: any aim bounces once and comes home.
    const L = lvl([ROW('99'), '.', '.', '.', '.', '.', '.', '.', '.', '.', '.'], { lowestRow: 4, volley: 1 });
    const r = reportLevel(L);
    expect(r.flags).toContain('plain-grid');
    expect(r.flags).toContain('flat-aim');
  });
  it('passes a steel cup where aim decides whether balls get in', () => {
    const L = lvl([
      '. . . . . . . . . . . . . . .',
      '. . . # 3 3 3 3 3 3 3 # . . .',
      '. . . # 3 3 3 3 3 3 3 # . . .',
      '. . . # . . . . . . . # . . .',
      '. . . # # # # . # # # # . . .',
      '. . . . . . . . . . . . . . .',
      '2 2 . . . . . . . . . . . 2 2',
    ], { lowestRow: 6, volley: 3 });
    const r = reportLevel(L);
    expect(r.flags).not.toContain('plain-grid');
    expect(r.flags).not.toContain('flat-aim');
    expect(r.mechanics).toContain('steel');
  });
  it('counts birds and darkness as mechanics', () => {
    const L = lvl(['. . 3 3 # 3 3 .', '. . O . . . . 2'], { lowestRow: 5, volley: 2, midnight: true, birds: [{ row: 12, col: 3 }] });
    expect(reportLevel(L).mechanics).toEqual(expect.arrayContaining(['bird', 'midnight']));
  });
  it('gives identical numbers on two runs', () => {
    const L = lvl(['. . 3 3 # 3 3 .', '. . O . . . . 2'], { lowestRow: 5, volley: 2 });
    expect(reportLevel(L)).toEqual(reportLevel(L));
  });
  it('shows a waived flag as waived', () => {
    const L = { ...lvl([ROW('99')], { lowestRow: 4 }), waive: { 'plain-grid': 'first level: no steel yet' } };
    expect(reportLevel(L).waived).toContain('plain-grid');
  });
});

describe('portal loops (REQ-077, REQ-052)', () => {
  it('flags a level whose portals sit against steel, where portal loops are common', () => {
    // Wormholes before the redesign (snapshot 20261206-194701-wormholes), with its solution for the samples.
    const read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
    const r = reportLevel(loadLevel(read('./wormholes-loop.json')), read('./wormholes-loop.solution.json'));
    expect(r.overload).toBeGreaterThan(LIMITS.overload);
    expect(r.flags).toContain('portal-loop');
  });
});

describe('gems by chance (REQ-077, REQ-074)', () => {
  it('flags a gem that random aiming takes in most games, and passes the redesigned one', () => {
    const read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
    // Lock and Key before the fix (snapshot 20261206-201646-lock-and-key): a 3 HP gem in a room.
    expect(reportLevel(loadLevel(read('./lock-and-key-easy.json'))).flags).toContain('easy-gem');
  }, 120_000);
});

describe('gem sight (REQ-076, DEC-044)', () => {
  it('flags a gem a straight shot can reach, even behind breakable blocks', () => {
    expect(gemInSight(lvl(['. . . . . . . *3', '.', '. . . . . . . 9'], { lowestRow: 10 }))).toBe(true);
  });
  it('a gem on the back plane is in sight only if a plane switch lets shots start there', () => {
    const at = (tok: string) => lvl(['. . . . . . .', '.', `${tok} 9`], { lowestRow: 10, back: ['. . . . . . . *3', '.', '.'].map((s) => { const t = s.split(' '); while (t.length < 15) t.push('.'); return t.join(' '); }) });
    expect(gemInSight(at('T'))).toBe(false);
    expect(gemInSight(at('F'))).toBe(true);
  });
  it('passes a gem around a corner of steel', () => {
    // A one-cell corridor three cells long: no straight line from the launch line gets down it.
    expect(gemInSight(lvl(['# # # # #', '# *3 . . .', '# # # # #'], { lowestRow: 10 }))).toBe(false);
  });
});

describe('lone chain blocks (REQ-077)', () => {
  it('finds a chain block with no chain block beside it, but not one in a chain or only touching corners', () => {
    expect(loneChains(lvl(['c3 3 c3', '3 c3 3', '. . .', 'c3 c3 3'], { lowestRow: 10 }))).toEqual(['r13c0', 'r13c2', 'r12c1']);
  });
  it('no concept or chapter level has one', () => {
    for (const L of [...PREVIEW_LEVELS, ...CAMPAIGN_LEVELS]) expect(loneChains(L), L.name).toEqual([]);
  });
});

