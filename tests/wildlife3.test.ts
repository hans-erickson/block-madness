// Concept levels 52 to 54, the last drafts of chapter 14 (IDEA-058, T-311), and who rescues trapped balls in the chapter.
import { describe, expect, it } from 'vitest';
import { PREVIEW_LEVELS } from '../src/levels/preview';
import { toggleChannel } from '../src/sim/rules';
import { breakableHp, type Level, type World } from '../src/sim/types';
import { createWorld } from '../src/sim/world';
import { hits, ids, named, play } from './wildlife-lib';

const hp = (w: World) => w.grid.reduce((s, row) => s + row.reduce((t, c) => t + breakableHp(c), 0), 0);
/** Mean HP taken off by a sweep of first shots, with some cages or doors open. */
const damage = (L: Level, open: string[] = []) => {
  let n = 0, sum = 0;
  for (let deg = 12; deg <= 168; deg += 6) {
    const w = createWorld(L);
    for (const ch of open) toggleChannel(w, ch, []);
    const before = hp(w);
    play(w, deg);
    sum += before - (w.phase === 'cleared' ? 0 : hp(w)); n++;
  }
  return sum / n;
};

describe('Turnstile Justice (52)', () => {
  const L = named('Turnstile Justice');
  it('has twenty turnstiles, eight of them steel', () => {
    const turnstiles = L.rows.flat().filter((t) => t.t === 'block' && t.kind === 'rotor');
    expect([turnstiles.length, turnstiles.filter((t) => t.t === 'block' && t.steel).length]).toEqual([20, 8]);
  });
  it('the cells are shut until their key breaks, and then balls get in', () => {
    for (const [ch, from] of [['1', 1], ['2', 11]] as const) {
      const n = { shut: 0, open: 0 };
      for (let deg = 12; deg <= 168; deg += 6) for (const k of ['shut', 'open'] as const) {
        const w = createWorld(L), cell = ids(w, L, (row, col) => row <= 1 && col >= from && col <= from + 2);
        expect(cell.size).toBe(6);
        const key = ids(w, L, (row, col) => row === 6 && col === (ch === '1' ? 10 : 4));
        if (k === 'open') toggleChannel(w, ch, []);
        const ev = play(w, deg);
        if (k === 'shut' && ![...key].every((id) => w.grid.some((row) => row.some((c) => c?.id === id)))) continue;
        n[k] += hits(ev, cell);
      }
      expect(n.shut, ch).toBe(0);
      expect(n.open, ch).toBeGreaterThan(15);
    }
  }, 60_000);
});

describe('Creatures of the Night (53)', () => {
  const L = named('Creatures of the Night');
  it('is the only dark one, with owls that make shots count for more', () => {
    expect(L.midnight).toBe(true); // so its birds are drawn as owls
    expect(damage(L)).toBeGreaterThan(1.1 * damage({ ...L, birds: [] }));
  }, 60_000);
});

describe('Feeding Frenzy (54)', () => {
  const L = named('Feeding Frenzy');
  it('some first shots open each of the first two cages, and birds that are out do much of the work', () => {
    const out = new Set<string>();
    for (let deg = 12; deg <= 168; deg += 3) for (const e of play(createWorld(L), deg)) if (e.type === 'uncage') out.add(e.kind ?? '');
    expect([...out]).toEqual(expect.arrayContaining(['hawk', 'crow']));
    expect(damage(L, ['1', '2', '3'])).toBeGreaterThan(1.25 * damage({ ...L, birds: [] }));
  }, 60_000);
});

it('chapter 14: birds come for trapped balls, and bats in the dark (REQ-143)', () => {
  const drafts = PREVIEW_LEVELS.filter((l) => /^p(4[6-9]|5[0-4])$/.test(String(l.id)));
  expect(drafts).toHaveLength(9);
  for (const l of drafts) expect(l.rescue, l.name).toBe(l.midnight ? 'bats' : 'birds');
});
