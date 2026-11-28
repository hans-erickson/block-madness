import { describe, expect, it } from 'vitest';
import { aimFromDrag } from '../../src/app/aim';

describe('aim (REQ-002)', () => {
  it('aims opposite to the drag', () => {
    const a = aimFromDrag({ x: 300, y: 300 }, { x: 250, y: 380 }); // drag down-left
    expect(a.dir!.x).toBeGreaterThan(0); // up-right
    expect(a.dir!.y).toBeLessThan(0);
  });
  it('clamps to ≥ 8° above horizontal', () => {
    const a = aimFromDrag({ x: 300, y: 300 }, { x: 100, y: 301 });
    expect(-a.dir!.y).toBeCloseTo(Math.sin((8 * Math.PI) / 180), 9);
  });
  it('cancels short drags', () => {
    expect(aimFromDrag({ x: 0, y: 0 }, { x: 10, y: 20 }).dir).toBeNull();
  });
  it('cancels upward drags (would aim down)', () => {
    expect(aimFromDrag({ x: 0, y: 200 }, { x: 0, y: 50 }).dir).toBeNull();
  });
});
