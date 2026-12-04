import { describe, expect, it } from 'vitest';
import { VIEWER, uncoveredEffects } from '../../src/app/fx-scripts';

describe('effects viewer list (REQ-053)', () => {
  it('shows every registry effect', () => expect(uncoveredEffects()).toEqual([]));
  it('stages every entry', () => {
    for (const v of VIEWER) {
      const s = v.stage();
      expect(s.world, v.id).toBeTruthy();
      expect(s.events.length + s.simulate, v.id).toBeGreaterThan(0);
    }
  });
  it('includes every madness announcement and a combined one', () => {
    const ids = VIEWER.map((v) => v.id);
    for (const k of ['mitosis', 'mirror', 'mega', 'meteor', 'magma', 'mutual']) expect(ids).toContain(`madnessReady-${k}`);
    expect(ids).toContain('madnessReady-multi');
  });
  it('the Overload entry really overloads', async () => {
    const { step } = await import('../../src/sim/sim');
    const s = VIEWER.find((v) => v.id === 'overload')!.stage();
    let seen = false;
    for (let i = 0; i < s.simulate * 240 && !seen; i++) seen = step(s.world).some((e) => e.type === 'overload');
    expect(seen).toBe(true);
  });
  it('the new-mechanic and spider-hit entries really produce their events (REQ-056..REQ-060, REQ-017)', async () => {
    const { step } = await import('../../src/sim/sim');
    for (const id of ['accel', 'grow', 'rotor', 'gate', 'spiderHit']) {
      const s = VIEWER.find((v) => v.id === id)!.stage();
      let seen = s.events.some((e) => e.type === id);
      for (let i = 0; i < s.simulate * 240 && !seen; i++) seen = step(s.world).some((e) => e.type === id);
      expect(seen, id).toBe(true);
    }
  });
  it('the gravity-well entry visibly bends every ball toward the well (REQ-057)', async () => {
    const { step } = await import('../../src/sim/sim');
    const w = VIEWER.find((v) => v.id === 'well')!.stage().world;
    const wellX = 7 * 48 + 24;
    const side = new Map(w.balls.map((b) => [b.id, Math.sign(wellX - b.x)]));
    // Until level with the well, each ball turns toward the well's side.
    for (let i = 0; i < 40; i++) step(w);
    for (const b of w.balls) expect(Math.sign(b.vx), `ball ${b.id}`).toBe(side.get(b.id));
    // Past the well, every ball is at least 10° off vertical.
    for (let i = 0; i < 40; i++) step(w);
    for (const b of w.balls.filter((x) => x.state === 'flying')) expect(Math.abs(b.vx) / Math.hypot(b.vx, b.vy)).toBeGreaterThan(0.17);
  });
});
