import { describe, expect, it } from 'vitest';
import { aimAt } from '../../src/app/aim';
import { LAUNCH_Y, W } from '../../src/sim/types';

const O = { x: W / 2, y: LAUNCH_Y - 8 };
const deg = (d: { x: number; y: number }) => (Math.atan2(-d.y, d.x) * 180) / Math.PI;

describe('point-to-aim (REQ-002)', () => {
  it('aims from the launcher toward the pointer', () => {
    const a = aimAt(O, { x: O.x + 100, y: O.y - 100 });
    expect(deg(a.dir!)).toBeCloseTo(45, 6);
    const b = aimAt(O, { x: O.x - 300, y: 100 });
    expect(b.dir!.x).toBeLessThan(0);
    expect(b.dir!.y).toBeLessThan(0);
  });
  it('stays valid anywhere above the launch line, including the very top', () => {
    for (const x of [0, 100, W / 2, W - 1]) expect(aimAt(O, { x, y: 1 }).dir).not.toBeNull();
    expect(aimAt(O, { x: W / 2, y: -500 }).dir).not.toBeNull(); // dragged above the canvas
  });
  it('clamps to ≥ 8° above horizontal', () => {
    const a = aimAt(O, { x: O.x + 500, y: O.y - 1 });
    expect(deg(a.dir!)).toBeCloseTo(8, 6);
  });
  it('cancels at or below the launch line', () => {
    expect(aimAt(O, { x: 100, y: LAUNCH_Y }).dir).toBeNull();
    expect(aimAt(O, { x: 100, y: LAUNCH_Y + 50 }).dir).toBeNull();
  });
  it('changes by < 0.5° per CSS pixel at ≥ 200 CSS px from the launcher', () => {
    // Worst case: the smallest CSS scale we lay out at (phone, 320 px wide playfield).
    const cssPerUnit = 320 / W;
    const unit = 1 / cssPerUnit; // 1 CSS px in sim units
    const r = 200 * unit;
    for (const a of [10, 30, 60, 90, 120, 150, 170]) {
      const t = (a * Math.PI) / 180;
      const p = { x: O.x + Math.cos(t) * r, y: O.y - Math.sin(t) * r };
      const q = { x: p.x + unit * Math.sin(t), y: p.y + unit * Math.cos(t) }; // 1 px tangential
      const d = Math.abs(deg(aimAt(O, p).dir!) - deg(aimAt(O, q).dir!));
      expect(d).toBeLessThan(0.5);
    }
  });
  it('gives a shallow angle from a low point near a side wall, inside the playfield', () => {
    const a = aimAt(O, { x: 10, y: LAUNCH_Y - 80 });
    expect(deg(a.dir!)).toBeGreaterThan(165); // ≤ 15° above horizontal, to the left
  });
});
