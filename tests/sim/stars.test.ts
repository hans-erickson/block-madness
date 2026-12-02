import { describe, expect, it } from 'vitest';
import { starFill, starShot, stars } from '../../src/sim/stars';

const L = { three: 6, two: 9 };

describe('star meter (REQ-051)', () => {
  it('lights the stars still possible for the shot being aimed', () => {
    const lit = (aiming: number) => stars(starShot({ phase: 'aiming', shotsUsed: aiming - 1 }), L);
    expect(lit(6)).toBe(3);
    expect(lit(7)).toBe(2);
    expect(lit(10)).toBe(1);
  });
  it('rates the shot in flight while flying', () => {
    expect(starShot({ phase: 'flying', shotsUsed: 7 })).toBe(7);
  });
  it('drains steadily, crossing 2/3 and 1/3 exactly when a star is lost', () => {
    expect(starFill(1, L)).toBe(1);
    for (let n = 1; n <= 6; n++) expect(starFill(n, L)).toBeGreaterThan(2 / 3);
    expect(starFill(7, L)).toBeCloseTo(2 / 3, 12);
    for (let n = 8; n <= 9; n++) { expect(starFill(n, L)).toBeLessThan(2 / 3); expect(starFill(n, L)).toBeGreaterThan(1 / 3); }
    expect(starFill(10, L)).toBeCloseTo(1 / 3, 12);
    expect(starFill(30, L)).toBeCloseTo(1 / 3, 12);
    for (let n = 1; n < 12; n++) expect(starFill(n + 1, L)).toBeLessThanOrEqual(starFill(n, L));
  });
  it('handles equal 3- and 2-star limits', () => {
    expect(starFill(5, { three: 4, two: 4 })).toBeCloseTo(2 / 3, 12);
    expect(starFill(6, { three: 4, two: 4 })).toBeCloseTo(1 / 3, 12);
  });
});
