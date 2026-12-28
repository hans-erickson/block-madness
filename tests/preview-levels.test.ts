// Concept preview levels (REQ-064, DEC-031): a separate set, each level clearable, none in the campaign.
import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../src/levels';
import { PREVIEW_LEVELS, PREVIEW_NUMBERS, PREVIEW_SET, PREVIEW_SOLUTIONS } from '../src/levels/preview';
import { PATIENT, playShot, replay } from '../src/sim/replay';
import { fire, step } from '../src/sim/sim';
import { CELL, cellX, cellY, type GameEvent, type World } from '../src/sim/types';
import { cloneWorld } from '../src/sim/clone';
import { createWorld } from '../src/sim/world';
import { gemInSight } from '../tools/report';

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
    expect(PREVIEW_LEVELS[PREVIEW_NUMBERS.indexOf(17)].name).toBe('Jailbreak');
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
  it('Smugglers: only the birds get balls into the vault (REQ-107)', () => {
    const L = PREVIEW_LEVELS.find((l) => l.name === 'Smugglers')!;
    const into = (birds: typeof L.birds) => {
      let n = 0;
      for (let deg = 12; deg <= 168; deg += 6) {
        const a = (deg * Math.PI) / 180;
        playShot(createWorld({ ...L, birds }), { dir: [Math.cos(a), -Math.sin(a)] }, 1, undefined, true, undefined, (ev) => { n += ev.filter((e) => e.type === 'tunnel' && e.to === 1).length; });
      }
      return n;
    };
    expect(into(undefined)).toBe(0); // not even off the ceiling: the gate on the cup lets balls out, not in
    expect(into(L.birds)).toBeGreaterThan(20);
  }, 20_000);
  it('the player model can let a shot play out instead of recalling it (DES-017)', () => {
    const L = PREVIEW_LEVELS.find((l) => l.name === 'Smugglers')!;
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
  const toward = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
  it('Cold Storage: balls that come back through the freezer break more than without its ice or its tunnels', () => {
    const L = named('Cold Storage');
    const breaks = (level: typeof L) => {
      let n = 0;
      for (let deg = 12; deg <= 168; deg += 4) playShot(createWorld(level), { dir: toward(deg) }, 1, 240 * 30, true, undefined, (ev) => { n += ev.filter((e) => e.type === 'break').length; });
      return n;
    };
    const plain = { ...L, back: L.back!.map((row) => row.map((t) => (t.t === 'block' && t.steel && t.kind === 'ice' ? { t: 'block' as const, kind: 'steel' as const, hp: 1, hidesSpinner: false } : t))) };
    const shut = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'tunnel' ? { t: 'empty' as const } : t))) };
    const cold = breaks(L);
    expect(cold).toBeGreaterThan(breaks(plain));
    expect(cold).toBeGreaterThan(breaks(shut));
  }, 30_000);
  it('Trash Compactor: the switch behind lifts the press, and more shots then reach the trash', () => {
    const L = named('Trash Compactor');
    expect(L.rows.flat().some((t) => t.t === 'switch' && t.ch === '1')).toBe(false);
    expect(L.back!.flat().some((t) => t.t === 'switch' && t.ch === '1')).toBe(true);
    // The trash room is on the board with the one-way gates, wherever the first shot left it.
    const trash = (w: World) => {
      const g = [w.grid, w.back!.grid].find((x) => x.some((row) => row.some((c) => c?.t === 'gate')))!;
      return g.reduce((s, row) => s + row.slice(4, 11).reduce((k, c) => k + (c?.t === 'block' && c.kind !== 'steel' ? c.hp : 0), 0), 0);
    };
    const reached = (lifted: boolean) => {
      let aims = 0;
      for (let deg = 10; deg <= 170; deg += 4) {
        const w = createWorld(L);
        playShot(w, { dir: toward(60) }, 1, 240 * 30, true);
        const press = w.walls[0] ?? w.back!.walls[0];
        if (lifted) { press.dir = 1; press.y -= (18 - press.row) * 48; press.row = 18; } // as the switch leaves it, one row down
        const before = trash(w);
        playShot(w, { dir: toward(deg) }, 1, 240 * 30, true);
        if (trash(w) < before) aims++;
      }
      return aims;
    };
    expect(reached(true)).toBeGreaterThan(2 * reached(false));
  }, 30_000);
  it('Launch Codes: from almost anywhere, a Mirror World shot opens the door more often than a plain one, and the gem is never open to the field', () => {
    const L = named('Launch Codes');
    const later = createWorld(L);
    playShot(later, { dir: toward(90) }, 1, 240 * 30, true); // the meter can't be full on the first shot
    const opens = (mirror: boolean) => {
      const spots = new Set<number>();
      let aims = 0;
      for (const x of [4, 6, 7.5, 9, 11]) for (let deg = 20; deg <= 160; deg += 5) {
        const w = cloneWorld(later), on = new Set<string>();
        let open = false;
        w.launcherX = x * 48; // wherever the last shot's first ball came down
        for (const m of w.meters) { m.ready = mirror; m.value = 0; }
        playShot(w, { dir: toward(deg) }, 1, 240 * 8, true, undefined, (ev) => {
          for (const e of ev) if (e.type === 'switch' && e.ch !== 'F') { if (e.on) on.add(e.ch); else on.delete(e.ch); if (on.size === 2) open = true; }
        });
        if (open) { aims++; spots.add(x); }
      }
      return { aims, spots: spots.size };
    };
    const mirror = opens(true), plain = opens(false);
    expect(mirror.spots).toBe(5);
    expect(mirror.aims).toBeGreaterThan(2 * plain.aims);
    // Every block sits below the vault, so the level is over before the vault's floor scrolls away (gem sight, REQ-076).
    expect(gemInSight(L)).toBe(false);
    const gemRow = L.rows.findIndex((row) => row.some((t) => t.t === 'block' && t.kind === 'gem'));
    for (const rows of [L.rows, L.back!]) rows.forEach((row, r) => row.forEach((t) => {
      if (t.t === 'block' && t.kind !== 'steel' && t.kind !== 'gem') expect(r).toBeGreaterThan(gemRow + 1);
    }));
  }, 30_000);
  it('Northern Lights: only the tunnels bring balls to the dark board on the first shot, and many aims light its flares', () => {
    const L = named('Northern Lights');
    expect(L.midnight).toBe('B');
    expect(L.rows.flat().some((t) => t.t === 'block' && t.kind === 'flare')).toBe(false);
    const lights = (ev: GameEvent[]) => ev.some((e) => e.type === 'flare');
    const shut = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'tunnel' ? { t: 'empty' as const } : t))) };
    expect(sweep(L, lights)).toBeGreaterThan(27); // of 81 aims
    expect(sweep(shut, lights)).toBe(0);
  }, 30_000);
  it('Night Watchman: each switch opens one dark room and lights its bulb, and Mirror hits both side switches at once', () => {
    const L = named('Night Watchman');
    expect(L.midnight).toBe('B');
    for (const ch of ['1', '2', '3']) {
      expect(L.rows.flat().filter((t) => t.t === 'switch' && t.ch === ch), ch).toEqual([expect.objectContaining({ fuse: true })]); // one use: a room can't be shut again
      expect(L.back!.flat().filter((t) => t.t === 'block' && t.bulb && t.lamp === ch), ch).toHaveLength(1);
      expect(L.back!.flat().some((t) => t.t === 'door' && t.ch === ch), ch).toBe(true);
    }
    const sides = (ev: GameEvent[]) => ['1', '3'].every((ch) => ev.some((e) => e.type === 'switch' && e.ch === ch));
    const ready = (w: World) => { for (const m of w.meters) { m.value = m.cap; m.ready = true; } };
    expect(sweep(L, sides, ready)).toBeGreaterThan(2 * sweep(L, sides));
  }, 30_000);
  it('Animal Magnetism: from anywhere, plenty of aims charge balls and get them into a vault once the magnets pull, and fewer while they push', () => {
    const L = named('Animal Magnetism');
    const aims = (turned: boolean, behind = false) => [90, 225, 360, 495, 630].map((x) => {
      let good = 0;
      for (let deg = 16; deg <= 164; deg += 4) {
        const w = createWorld(L), filters: { r: number; c: number }[] = [], inside = new Set<number>();
        w.launcherX = x;
        if (behind) w.flipped = true;
        w.back!.grid.forEach((row, r) => row.forEach((c, i) => {
          if (c?.t === 'well' && c.pole && turned) c.pole = c.pole === 1 ? -1 : 1;
          if (c?.t === 'door' && c.pole) filters.push({ r, c: i });
        }));
        for (const c of w.grid.flat()) if (c?.t === 'switch' && c.ch === '1') c.lastShot = w.shot; // the magnets stay as they are
        fire(w, { x: toward(deg)[0], y: toward(deg)[1] });
        for (let i = 0; i < 240 * 8 && w.phase === 'flying' && !w.tornado; i++) { // balls a tornado drops don't count
          step(w);
          for (const b of w.balls) if (b.plane === 1 && b.state === 'flying' && filters.some((f) => b.x >= cellX(f.c) && b.x < cellX(f.c) + CELL && b.y >= cellY(f.r) && b.y < cellY(f.r) + CELL)) inside.add(b.id);
        }
        if (inside.size >= 3) good++;
      }
      return good;
    });
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0), pulled = aims(true);
    expect(Math.min(...pulled), pulled.join(' ')).toBeGreaterThanOrEqual(2); // from every launcher spot
    expect(sum(pulled)).toBeGreaterThan(25); // of 190
    expect(sum(pulled)).toBeGreaterThan(1.3 * sum(aims(false)));
    expect(sum(aims(true, true)), 'from board B').toBeGreaterThan(8);
    expect(L.back![0].every((c) => c.t === 'block' && c.kind === 'steel'), 'a cap keeps balls off the roofs').toBe(true);
    // The circles are level with the vaults, so they are there for as long as the vaults are.
    const lowest = (rows: typeof L.rows, test: (t: (typeof L.rows)[number][number]) => boolean) => rows.reduce((n, row, r) => (row.some(test) ? r : n), -1);
    expect(lowest(L.rows, (t) => t.t === 'pickup' && !!t.pole)).toBeLessThanOrEqual(lowest(L.back!, (t) => t.t === 'door' && !t.pole));
  }, 40_000);
  it('Worlds Collide: the keys hop between the boards four times, and each opens a hatch on the other board', () => {
    const L = named('Worlds Collide');
    const boards = [L.rows, L.back!];
    ['1', '2', '3', '4'].forEach((ch, i) => {
      const has = (b: number, test: (t: (typeof L.rows)[number][number]) => boolean) => boards[b].flat().some(test);
      expect([0, 1].map((b) => has(b, (t) => t.t === 'block' && t.key === ch)), `key ${ch}`).toEqual(i % 2 ? [false, true] : [true, false]);
      expect([0, 1].map((b) => has(b, (t) => t.t === 'door' && t.ch === ch)), `hatch ${ch}`).toEqual(i % 2 ? [true, false] : [false, true]);
    });
    // The recorded solution opens them in order.
    const w = createWorld(L), order: string[] = [];
    for (const s of PREVIEW_SOLUTIONS['44'].shots) playShot(w, s, 1, undefined, true, undefined, (ev) => { for (const e of ev) if (e.type === 'keyDone') order.push(e.ch); });
    expect(order).toEqual(['1', '2', '3', '4']);
  }, 30_000);
  it('keeps its own save key', () => {
    expect(PREVIEW_SET.storeKey).not.toBe('block-madness.v1');
  });
});
