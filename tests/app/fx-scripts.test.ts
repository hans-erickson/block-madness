import { describe, expect, it } from 'vitest';
import { VIEWER, speedAt, speedLabel, uncoveredEffects } from '../../src/app/fx-scripts';
import { step } from '../../src/sim/sim';

describe('effects viewer list (REQ-053)', () => {
  it('the fuse-line entry burns its whole line and opens the doors (REQ-124)', () => {
    const w = VIEWER.find((v) => v.id === 'fuseLine')!.stage().world;
    let lit = 0;
    for (let i = 0; i < 240 * 6; i++) lit += step(w).filter((e) => e.type === 'fuseLit').length;
    expect(lit).toBe(10);
    expect(w.channels?.['1']).toBe(true);
  });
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
  it('the new-mechanic and spider-hit entries really produce their events (REQ-056..REQ-060, REQ-065, REQ-067, REQ-017)', async () => {
    const { step } = await import('../../src/sim/sim');
    for (const id of ['accel', 'grow', 'rotor', 'gate', 'spiderHit', 'switch', 'planeFlip', 'tunnel', 'melt']) {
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
  it('the speed slider runs from 1/8 at the left to 1 at the right (REQ-053)', () => {
    expect(speedAt(-3)).toBe(0.125);
    expect(speedAt(-1)).toBe(0.5);
    expect(speedAt(0)).toBe(1);
    expect(speedAt(-9)).toBe(0.125);
    expect(speedAt(2)).toBe(1);
    expect([-3, -2.5, -2, -1.5, -1, -0.5, 0].map((v) => speedLabel(speedAt(v))))
      .toEqual(['×0.125', '×0.177', '×0.25', '×0.35', '×0.5', '×0.71', '×1']);
  });
  it('each madness-in-action entry shows the type acting on blocks (REQ-024, REQ-063)', async () => {
    const { step, canFireMutual, fireMutual } = await import('../../src/sim/sim');
    const ids = VIEWER.map((v) => v.id);
    for (const k of ['mitosis', 'mirror', 'mega', 'meteor', 'magma', 'mutual', 'mirrorTop', 'mirrorSide', 'mirrorBack', 'magnet', 'moonlight']) {
      expect(ids, k).toContain(`madnessAction-${k}`);
      const s = VIEWER.find((v) => v.id === `madnessAction-${k}`)!.stage();
      const w = s.world;
      const seen = new Set<string>(s.events.map((e) => e.type));
      let twins = w.balls.filter((b) => b.twin).length;
      for (let i = 0; i < s.simulate * 240; i++) {
        for (const e of step(w)) seen.add(e.type);
        if (s.mutualAt !== undefined && i === Math.round(s.mutualAt * 240) && canFireMutual(w)) for (const e of fireMutual(w, { x: 0.5, y: -0.866 })) seen.add(e.type);
        twins = Math.max(twins, w.balls.filter((b) => b.twin).length);
      }
      expect(seen.has('hit') || seen.has('break'), k).toBe(true);
      if (k === 'mitosis') expect(seen.has('split'), k).toBe(true);
      if (k === 'magma') expect(seen.has('ignite'), k).toBe(true);
      if (k === 'mutual') expect(seen.has('mutualFire'), k).toBe(true);
      if (k.startsWith('mirror')) expect(twins, k).toBeGreaterThan(0);
    }
  });
  it('the lid opens when the last key block in the vault breaks, and balls get out over the top (REQ-088, REQ-097)', async () => {
    const { step } = await import('../../src/sim/sim');
    const { cellY } = await import('../../src/sim/types');
    const s = VIEWER.find((v) => v.id === 'lid')!.stage(), w = s.world;
    const keys = () => w.grid.flat().filter((c) => c?.t === 'block' && c.key === '1').length;
    let out = false;
    for (let i = 0; i < s.simulate * 240; i++) {
      step(w);
      const over = w.balls.some((b) => b.state === 'flying' && b.y < cellY(13));
      if (keys()) { expect(over).toBe(false); expect(w.paddles!.every((p) => !p.on)).toBe(true); }
      else if (over) out = true;
    }
    expect(keys()).toBe(0);
    expect(out).toBe(true);
  });
});
