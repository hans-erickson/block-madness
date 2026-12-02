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
});
