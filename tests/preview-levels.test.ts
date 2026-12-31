// Concept preview levels (REQ-064, DEC-031): a separate set, each level clearable, none in the campaign.
import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../src/levels';
import { CAMPAIGN_LEVELS } from '../src/levels/campaign';
import { PREVIEW_LEVELS, PREVIEW_NUMBERS, PREVIEW_SET, PREVIEW_SOLUTIONS } from '../src/levels/preview';
import { isRescue } from '../src/sim/flock';
import { PATIENT, playShot, replay } from '../src/sim/replay';
import { type GameEvent, type World } from '../src/sim/types';
import { createWorld } from '../src/sim/world';

describe('concept preview levels (REQ-064)', () => {
  it('has a few levels, each with a solution that clears it', () => {
    expect(PREVIEW_LEVELS.length).toBeGreaterThanOrEqual(3);
    expect(PREVIEW_LEVELS.length).toBeLessThanOrEqual(32);
    PREVIEW_LEVELS.forEach((L, i) => {
      const sol = PREVIEW_SOLUTIONS[String(PREVIEW_NUMBERS[i]).padStart(2, '0')];
      expect(sol, `preview ${L.name} has a solution`).toBeDefined();
      expect(replay(L, sol).outcome, `preview ${L.name}`).toBe('cleared');
    });
  }, 20_000); // replays every level: about 1.5 s alone, but over 5 s while the full suite loads the machine
  it('keeps each level\'s number when others are deleted', () => {
    expect(PREVIEW_NUMBERS).toHaveLength(PREVIEW_LEVELS.length);
    PREVIEW_LEVELS.forEach((L, i) => expect(L.id).toBe(`p${PREVIEW_NUMBERS[i]}`));
    expect(PREVIEW_LEVELS[PREVIEW_NUMBERS.indexOf(22)].name).toBe('Ice Shelf');
  });
  it('uses the experimental mechanics, and stays out of the campaign', () => {
    const toks = PREVIEW_LEVELS.flatMap((L) => L.rows.flat());
    for (const t of ['accel', 'well', 'gate']) expect(toks.some((x) => x.t === t), t).toBe(true);
    for (const k of ['mega', 'rotor']) expect(toks.some((x) => x.t === 'block' && x.kind === k), k).toBe(true);
    // Switches, doors, and two planes with a plane switch (REQ-065..REQ-067).
    for (const t of ['switch', 'door', 'tunnel']) expect(toks.some((x) => x.t === t), t).toBe(true);
    expect(toks.some((x) => x.t === 'portal' && x.ch), 'portal trio').toBe(true);
    expect(PREVIEW_LEVELS.some((L) => L.back && L.rows.flat().some((t) => t.t === 'switch' && t.ch === 'F')), 'plane switch').toBe(true);
    const names = new Set(LEVELS.map((L) => L.name));
    for (const L of PREVIEW_LEVELS) expect(names.has(L.name)).toBe(false);
    expect(LEVELS.length).toBe(50);
    expect(readdirSync(join(__dirname, '../src/levels')).filter((f) => /^\d\d\.json$/.test(f))).toHaveLength(50);
  });
  /** How many first-shot aims (10° to 170° by 2°) pass `test`; `before` plays a fixed first shot, and the sweep is of the second. */
  const sweep = (L: (typeof PREVIEW_LEVELS)[number], test: (ev: GameEvent[]) => boolean, prep?: (w: World) => void, before?: number) => {
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    let n = 0;
    for (let deg = 10; deg <= 170; deg += 2) {
      const w = createWorld(L);
      prep?.(w);
      if (before !== undefined) playShot(w, { dir: dir(before) }, 1, 240 * 15, true);
      const all: GameEvent[] = [];
      playShot(w, { dir: dir(deg) }, 1, 240 * 15, true, undefined, (ev) => all.push(...ev));
      if (test(all)) n++;
    }
    return n;
  };
  const named = (name: string) => PREVIEW_LEVELS.find((l) => l.name === name)!;
  it('Ice Shelf: the switch swings the trap doors, and the steel ice makes shut-in balls break more (REQ-129)', () => {
    const L = named('Ice Shelf');
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'switch'))).toBeGreaterThanOrEqual(10);
    const noIce = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'block' && t.steel && t.kind === 'ice' ? { t: 'block' as const, kind: 'steel' as const, hp: 1, hidesSpinner: false } : t))) };
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    // Over first shots that hit the switch: total breaks, with the steel ice and with it made plain steel.
    const breaks = (level: typeof L) => {
      let total = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
        const w = createWorld(level);
        let n = 0, sw = false;
        playShot(w, { dir: dir(deg) }, 1, 240 * 120, true, undefined, (ev) => { for (const e of ev) { if (e.type === 'break') n++; if (e.type === 'switch') sw = true; } });
        if (sw) total += n;
      }
      return total;
    };
    expect(breaks(L)).toBeGreaterThan(breaks(noIce));
  }, 90_000);
  it('the player model can let a shot play out instead of recalling it (DES-017)', () => {
    const L = CAMPAIGN_LEVELS.find((l) => l.name === 'Smugglers')!;
    const longest = (recallAfter?: number) => {
      let most = 0;
      for (let deg = 12; deg <= 168; deg += 6) {
        const a = (deg * Math.PI) / 180, w = createWorld(L);
        playShot(w, { dir: [Math.cos(a), -Math.sin(a)] }, 1, undefined, true, undefined, undefined, recallAfter);
        most = Math.max(most, w.time / 240);
      }
      return most;
    };
    expect(longest()).toBeLessThan(18); // recalled as soon as it is offered, at 15 s
    expect(longest(PATIENT)).toBeGreaterThan(20);
  }, 20_000);
  it('keeps its own save key', () => {
    expect(PREVIEW_SET.storeKey).not.toBe('block-madness.v1');
  });
  it('Cellar Door: no ball gets into the cellar behind while its trap doors are shut, and spiders web it from the first shot (REQ-144)', () => {
    const L = named('Cellar Door');
    /** Aims that hit a cellar block before any door moves or anyone rescues balls, with board B in front. */
    const into = (open: boolean) => {
      let cellar = new Set<number>();
      return sweep(L, (ev) => { const stop = ev.findIndex((e) => e.type === 'paddle' || isRescue(e)); return (stop < 0 ? ev : ev.slice(0, stop)).some((e) => e.type === 'hit' && cellar.has(e.id)); }, (w) => {
        w.flipped = true;
        cellar = new Set(w.back!.grid.flat().flatMap((c) => (c?.t === 'block' && c.kind !== 'steel' ? [c.id] : [])));
        for (const p of w.back!.paddles!) { p.on = open; p.k = open ? 1 : 0; }
      });
    };
    expect(into(false)).toBe(0);
    expect(into(true)).toBeGreaterThanOrEqual(20); // of 81
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'paddle'))).toBeGreaterThanOrEqual(40);
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'web'))).toBe(81);
  }, 60_000);
});
