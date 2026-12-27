// The main barrier and the star limits (REQ-140).
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_LEVELS } from '../../src/levels/campaign';
import { PREVIEW_LEVELS } from '../../src/levels/preview';
import { playShot } from '../../src/sim/replay';
import { createWorld } from '../../src/sim/world';
import { barrierRow } from '../../tools/barrier';
import { twoStars } from '../../tools/sturdy';

// 37's board is as the user wants it; its 2-star limit waits for their word.
const WAITING: (string | number)[] = ['p37'];

describe('stars and the main barrier (REQ-140)', () => {
  it('no level gives more than one star once its barrier has scrolled off', () => {
    const late = [...CAMPAIGN_LEVELS, ...PREVIEW_LEVELS].filter((L) => { const b = barrierRow(L); return b !== null && L.stars.two > b; }).map((L) => L.id);
    expect(late.filter((id) => !WAITING.includes(id))).toEqual([]);
  });
  it("Revolving Doors: the barrier is its gate row, there on shot 11 and gone on shot 12", () => {
    const L = PREVIEW_LEVELS.find((l) => l.name === 'Revolving Doors')!;
    expect(barrierRow(L)).toBe(11);
    // Only the gates and the top blocks stay, so straight shots bounce off a gate and nothing reaches the red line first.
    const w = createWorld({ ...L, rows: L.rows.map((row, i) => (i <= 1 ? row : row.map((t) => (t.t === 'gate' ? t : { t: 'empty' as const })))) });
    const gates = () => w.grid.flat().filter((c) => c?.t === 'gate' && c.dir === 'up').length;
    for (let shot = 1; shot <= 10; shot++) playShot(w, { dir: [0, -1] });
    expect([w.phase, w.shotsUsed, gates()]).toEqual(['aiming', 10, 2]);
    playShot(w, { dir: [0, -1] });
    expect([w.phase, w.shotsUsed, gates()]).toEqual(['aiming', 11, 0]);
  });
  it('the 2-star limit stops at the barrier, but never drops below the 3-star limit', () => {
    expect([twoStars(5), twoStars(5, 11), twoStars(8, 11), twoStars(12, 11)]).toEqual([8, 8, 11, 12]);
  });
});
