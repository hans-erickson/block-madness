import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../src/levels';
import { hashWorld } from '../../src/sim/hash';
import { fire, step } from '../../src/sim/sim';
import { captureSnapshot, isSnapshot, restoreSnapshot, type SnapshotInput } from '../../src/sim/snapshot';
import type { Level, World } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';

const meta = { set: 'Campaign', levelNo: 1, levelId: 1 };
const up = { x: 0.3, y: -0.95 };

/** Play like the game does: record each input at its step. */
function play(L: Level, plan: (w: World, inputs: SnapshotInput[]) => void): { w: World; inputs: SnapshotInput[] } {
  const w = createWorld(L);
  const inputs: SnapshotInput[] = [];
  plan(w, inputs);
  return { w, inputs };
}
const doFire = (w: World, inputs: SnapshotInput[], dir: { x: number; y: number }) => {
  inputs.push({ t: w.time, kind: 'fire', dir });
  fire(w, dir);
};
const steps = (w: World, n: number) => { for (let i = 0; i < n && w.phase === 'flying'; i++) step(w); };

describe('snapshots (REQ-078)', () => {
  it('rebuild a mid-shot state exactly after a JSON round trip', () => {
    const { w, inputs } = play(LEVELS[0], (w, inp) => {
      doFire(w, inp, up);
      while (w.phase === 'flying') step(w);
      doFire(w, inp, { x: -0.5, y: -0.86 });
      steps(w, 700);
    });
    expect(w.phase).toBe('flying');
    const snap = JSON.parse(JSON.stringify(captureSnapshot(w, inputs, meta)));
    expect(isSnapshot(snap)).toBe(true);
    const r = restoreSnapshot(snap);
    expect(r.exact).toBe(true);
    expect(hashWorld(r.world)).toBe(hashWorld(w));
    // and it keeps going the same way
    steps(w, 500); steps(r.world, 500);
    expect(hashWorld(r.world)).toBe(hashWorld(w));
  });

  it('reports a state that no longer matches, and rejects an impossible input', () => {
    const { w, inputs } = play(LEVELS[0], (w, inp) => { doFire(w, inp, up); steps(w, 300); });
    const snap = captureSnapshot(w, inputs, meta);
    expect(restoreSnapshot({ ...snap, hash: '00000000' }).exact).toBe(false);
    expect(() => restoreSnapshot({ ...snap, inputs: [...snap.inputs, { t: snap.inputs[0].t, kind: 'fire', dir: up }] })).toThrow(/no effect|past step/);
  });
});
