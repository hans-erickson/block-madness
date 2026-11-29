import { describe, expect, it } from 'vitest';
import { replay, type Solution } from '../../src/sim/replay';
import { lvl } from './helpers';

const L = lvl(
  [
    'h4 3 b2 . p3 s2 5',
    '. + . 2 . + .',
    'c2 c2 . O . 4 #',
    '2 L- 3 . 3 . 2',
  ],
  { volley: 6, lowestRow: 4, madness: 'instant', spiders: [{ atShot: 2, col: 5, webHp: 4 }] },
);
const sol: Solution = {
  shots: [
    { dir: [0.5, -0.8] },
    { dir: [-0.3, -0.95], instant: { atStep: 200, dir: [0.2, -1] } },
    { dir: [0.9, -0.4] },
    { dir: [-0.7, -0.7] },
    { dir: [0.05, -1] },
  ],
};

describe('determinism (REQ-036)', () => {
  it('same level and aims give identical hashes', () => {
    const a = replay(L, sol);
    const b = replay(L, sol);
    expect(a.hashes.length).toBeGreaterThan(1);
    expect(a.hashes).toEqual(b.hashes);
  });
  it('fast-forward batching gives identical outcomes (REQ-012)', () => {
    const one = replay(L, sol, 1).hashes;
    expect(replay(L, sol, 2).hashes).toEqual(one);
    expect(replay(L, sol, 4).hashes).toEqual(one);
  });
  it('different aims give different hashes', () => {
    const a = replay(L, sol).hashes;
    const b = replay(L, { shots: [{ dir: [0.51, -0.8] }, ...sol.shots.slice(1)] }).hashes;
    expect(a[0]).not.toEqual(b[0]);
  });
});
