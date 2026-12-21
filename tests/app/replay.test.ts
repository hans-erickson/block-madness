// Watching a snapshot (REQ-121, DES-068).
import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../src/levels';
import { AIM_HOLD, KEEP, Replay } from '../../src/app/replay';
import { hashWorld } from '../../src/sim/hash';
import { fire, step } from '../../src/sim/sim';
import { captureSnapshot, restoreSnapshot, type Snapshot, type SnapshotInput } from '../../src/sim/snapshot';
import { createWorld } from '../../src/sim/world';

/** Play three shots of level 1 and snapshot the moment halfway through the third. */
function record(): { snap: Snapshot; atShot: string[] } {
  const w = createWorld(LEVELS[0]);
  const inputs: SnapshotInput[] = [];
  const atShot: string[] = [];
  const dirs = [{ x: -0.5, y: -0.86 }, { x: 0.3, y: -0.95 }, { x: 0.7, y: -0.7 }];
  dirs.forEach((dir, k) => {
    atShot.push(hashWorld(w));
    inputs.push({ t: w.time, kind: 'fire', dir });
    fire(w, dir);
    const half = k === 2 ? w.time + 300 : Infinity;
    while (w.phase === 'flying' && w.time < half) step(w);
  });
  return { snap: captureSnapshot(w, inputs, { set: 'Campaign', levelNo: 1, levelId: LEVELS[0].id }), atShot };
}

describe('watching a snapshot (REQ-121)', () => {
  it('plays the level from shot 1 to the saved moment, ending on the same state', () => {
    const { snap } = record();
    expect(restoreSnapshot(snap).exact).toBe(true);
    const r = new Replay(snap);
    let ticks = 0;
    while (!r.done && ticks < 240 * 120) { r.tick(); ticks++; }
    expect(r.diverged).toBeNull();
    expect(r.world.time).toBe(snap.time);
    expect(hashWorld(r.world)).toBe(snap.hash);
  });

  it('shows each aim for a moment before the shot fires', () => {
    const { snap } = record();
    const r = new Replay(snap);
    for (let i = 0; i < AIM_HOLD; i++) r.tick();
    expect(r.world.phase).toBe('aiming');
    expect(r.aim).toEqual(snap.inputs[0].dir);
    expect(r.shot).toBe(1);
    r.tick();
    expect(r.world.phase).toBe('flying');
    expect(r.aim).toBeNull();
  });

  it('jumps to just before any shot, with the earlier shots played', () => {
    const { snap, atShot } = record();
    const r = new Replay(snap);
    r.seek(2);
    expect(r.world.phase).toBe('aiming');
    expect(hashWorld(r.world)).toBe(atShot[1]);
    expect(r.shot).toBe(2);
    expect(r.played()).toEqual(snap.inputs.slice(0, 1));
    r.seek(1);
    expect(hashWorld(r.world)).toBe(atShot[0]);
    r.seek(99); // past the last shot: the saved moment
    expect(r.done).toBe(true);
    expect(hashWorld(r.world)).toBe(snap.hash);
    expect(r.played()).toEqual(snap.inputs);
  });

  it('stops and says why when the recording no longer fits the game', () => {
    const { snap } = record();
    const bad = { ...snap, inputs: snap.inputs.map((i, k) => (k === 1 ? { ...i, t: i.t + 7 } : i)) };
    const r = new Replay(bad);
    r.seek(99);
    expect(r.done).toBe(true);
    expect(r.diverged).toMatch(/step/);
  });

  it('plays backward through the same states it passed forward, to the level\'s start', () => {
    const { snap } = record();
    const r = new Replay(snap);
    const seen = new Map<number, string>();
    while (!r.done) { r.tick(true); if (r.pos % 37 === 0) seen.set(r.pos, hashWorld(r.world)); }
    const end = r.pos;
    expect(end).toBeGreaterThan(3 * KEEP);
    let checked = 0, guard = 0;
    while (r.back() && guard++ < 100_000) {
      const h = seen.get(r.pos);
      if (h) { expect(hashWorld(r.world)).toBe(h); checked++; }
    }
    expect(r.pos).toBe(0);
    expect(checked).toBe(seen.size);
    expect(r.back()).toBe(false);
    expect(r.world.phase).toBe('aiming');
    expect(r.shot).toBe(1);
    // Forward again from the start reaches the same end.
    while (!r.done) r.tick(true);
    expect(r.pos).toBe(end);
    expect(hashWorld(r.world)).toBe(snap.hash);
  });
});
