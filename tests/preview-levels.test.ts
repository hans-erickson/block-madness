// Concept preview levels (REQ-064, DEC-031): a separate set, each level clearable, none in the campaign.
import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../src/levels';
import { CAMPAIGN_LEVELS } from '../src/levels/campaign';
import { PREVIEW_LEVELS, PREVIEW_NUMBERS, PREVIEW_SET, PREVIEW_SOLUTIONS } from '../src/levels/preview';
import { isRescue } from '../src/sim/flock';
import { PATIENT, playShot, replay } from '../src/sim/replay';
import { CELL, cellY, type GameEvent, type World } from '../src/sim/types';
import { toggleChannel } from '../src/sim/rules';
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
  /** The ids of the breakable blocks in a box: simulation rows r0 to r1, columns c0 to c1. */
  const idsIn = (w: World, r0: number, r1: number, c0: number, c1: number) => new Set(w.grid.slice(r0, r1 + 1).flatMap((row) => row.slice(c0, c1 + 1)).flatMap((c) => (c?.t === 'block' && c.kind !== 'steel' && !c.steel ? [c.id] : [])));
  /** Play one shot at a fixed angle and look at the world after every step. */
  const watch = (w: World, deg: number, each: (ev: GameEvent[]) => void) => playShot(w, { dir: [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)] }, 1, 240 * 20, true, undefined, each);
  it('Moving Day: each elevator rides past all three doorways, and covers one at a time (REQ-146)', () => {
    const L = named('Moving Day'), doors = [2, 5, 8].map((r) => L.lowestRow + r);
    const w = createWorld(L), seen = w.walls.map(() => new Set<number>());
    const steel = (r: number, c: number) => { const t = w.grid[r][c]; return t?.t === 'block' && t.kind === 'steel'; };
    for (const c of [4, 10]) for (let r = doors[0]; r <= doors[2] + 1; r++) expect(steel(r, c), `row ${r}, column ${c}`).toBe(!doors.includes(r)); // the only ways in at the sides
    let most = 0;
    for (const deg of [60, 120, 75]) {
      if (w.phase !== 'aiming') break;
      const shot = w.shot;
      watch(w, deg, () => w.walls.forEach((m, k) => {
        const at = doors.filter((r) => { const y = cellY(r - (shot - 1)); return m.y < y + CELL / 2 && m.y + m.len * CELL > y + CELL / 2; });
        most = Math.max(most, at.length);
        at.forEach((r) => seen[k].add(r));
      }));
    }
    expect(most).toBe(1);
    for (const s of seen) expect(s.size).toBe(3);
  });
  it('Scrapyard: nothing touches the heap until the magnet lifts the lid (REQ-147)', () => {
    const L = named('Scrapyard');
    let heap = new Set<number>();
    const prep = (w: World) => { heap = idsIn(w, L.lowestRow + 3, L.lowestRow + 5, 6, 13); };
    const before = (ev: GameEvent[]) => { const k = ev.findIndex((e) => e.type === 'switch' || isRescue(e)); return k < 0 ? ev : ev.slice(0, k); };
    const touches = (ev: GameEvent[]) => ev.some((e) => e.type === 'hit' && heap.has(e.id));
    expect(sweep(L, (ev) => touches(before(ev)), prep)).toBe(0);
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'switch'))).toBeGreaterThanOrEqual(8); // of 81
    // The lid rises slowly, so it is the next shot that gets in.
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    const first = Array.from({ length: 81 }, (_, k) => 10 + 2 * k).find((deg) => { const w = createWorld(L); let n = 0; playShot(w, { dir: dir(deg) }, 1, 240 * 15, true, undefined, (ev) => { n += ev.filter((e) => e.type === 'switch').length; }); return n === 1; })!;
    expect(sweep(L, touches, prep, first)).toBeGreaterThanOrEqual(5);
  }, 60_000);
  it('Powder Keg: many aims set off a bomb, and some light a fuse, on the first shot (REQ-148)', () => {
    const L = named('Powder Keg');
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'break'))).toBeGreaterThanOrEqual(25); // of 81
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'fuseLit'))).toBeGreaterThanOrEqual(4);
    expect(sweep(L, (ev) => ev.filter((e) => e.type === 'break').length >= 8)).toBeGreaterThanOrEqual(5);
  }, 60_000);
  it('Haunted House: a side door stays shut until the block that holds it breaks, then creeps off its doorway (REQ-149)', () => {
    const L = named('Haunted House'), r = L.lowestRow + 4;
    const col = (w: World, k: number) => (w.walls[k].x + CELL / 2) / CELL - 0.5;
    const ride = (free: boolean) => { const w = createWorld(L); if (free) { w.grid[r][5] = null; w.grid[r][9] = null; w.grid[r][10] = null; } watch(w, 20, () => {}); return [col(w, 0), col(w, 1)]; };
    expect(ride(false)).toEqual([4, 11]);
    const [a, b] = ride(true);
    expect(a).toBeGreaterThanOrEqual(5);
    expect(b).toBeLessThanOrEqual(10);
  });
  it('Rube Goldberg: a first shot never skips a step, and a lucky one runs the whole machine (REQ-152)', () => {
    const L = named('Rube Goldberg'), steps = ['paddle', 'push', 'fuseLit', 'keyDone'];
    const order = (ev: GameEvent[]) => [...new Set(ev.map((e) => e.type as string).filter((t) => steps.includes(t)))];
    let whole = 0;
    sweep(L, (ev) => { const o = order(ev); expect(o).toEqual(steps.slice(0, o.length)); if (o.length === 4) whole++; return false; });
    for (let deg = 151; deg < 170; deg += 1) { const got: GameEvent[] = []; watch(createWorld(L), deg, (ev) => got.push(...ev)); if (order(got).length === 4) whole++; }
    expect(whole).toBeGreaterThanOrEqual(2);
    // An aim that shoves the plug is worth repeating: at least half of them go on to light the fuse within five shots.
    let plug = 0, lit = 0;
    for (let deg = 10; deg <= 170; deg += 4) {
      const w = createWorld(L), got: GameEvent[] = [];
      for (let n = 0; n < 5 && w.phase === 'aiming'; n++) watch(w, deg, (ev) => got.push(...ev));
      const o = order(got);
      if (o.includes('push')) plug++;
      if (o.includes('fuseLit')) lit++;
    }
    expect(plug).toBeGreaterThanOrEqual(6); // of 41
    expect(lit / plug).toBeGreaterThanOrEqual(0.5);
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'paddle'))).toBeGreaterThanOrEqual(25); // of 81
  }, 90_000);
  it('Crown Jewels: only the timer opens the last door, and only once both other locks are open (REQ-153)', () => {
    const L = named('Crown Jewels');
    const tries = (...open: string[]) => {
      let gem = -1, early = 0;
      const n = sweep(L, (ev) => {
        const hit = ev.findIndex((e) => e.type === 'hit' && e.id === gem), timer = ev.findIndex((e) => e.type === 'switch' && e.ch === '3');
        if (hit >= 0 && (timer < 0 || timer > hit)) early++;
        return hit >= 0;
      }, (w) => {
        gem = w.grid.flat().flatMap((c) => (c?.t === 'block' && c.kind === 'gem' ? [c.id] : []))[0];
        for (const ch of open) { for (const row of w.grid) row.forEach((c, k) => { if (c?.t === 'block' && c.key === ch) row[k] = null; }); toggleChannel(w, ch, []); }
      });
      return [n, early];
    };
    expect(tries('1')).toEqual([0, 0]);
    expect(tries('2')).toEqual([0, 0]);
    const [n, early] = tries('1', '2');
    expect(n).toBeGreaterThanOrEqual(4); // of 81, on a full board
    expect(early).toBe(0);
  }, 90_000);
});
