// Player model meter rate (DES-035, DES-039): the share of games in which the madness meter fills.
import { describe, expect, it } from 'vitest';
import { clearRate } from '../../tools/human';
import { lvl } from '../sim/helpers';

const ROW = (t: string) => Array(15).fill(t).join(' ');

describe('player model meter rate', () => {
  it('is near 100% on a dense field of 1-HP blocks under Mitosis madness', () => {
    const L = lvl([ROW('1'), ROW('1'), ROW('1'), ROW('1'), ROW('2'), ROW('2')], { lowestRow: 10, volley: 6 });
    expect(clearRate(L, { trials: 5 }).meter).toBeGreaterThanOrEqual(0.8);
  }, 60_000);
  it('is 0% when no combo of three breaks can happen', () => {
    const L = lvl(['. . . . . . . 9 . . . . . . .'], { lowestRow: 10, volley: 3 });
    expect(clearRate(L, { trials: 5 }).meter).toBe(0);
  }, 60_000);
});
