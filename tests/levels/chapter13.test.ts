// Chapter 13, Two Worlds (REQ-072, DES-039): the levels came from the concept set, with their tests.
import { describe, expect, it } from 'vitest';
import { hasGem } from '../../src/app/game';
import { CAMPAIGN_LEVELS, CAMPAIGN_SOLUTIONS } from '../../src/levels/campaign';
import { cloneWorld } from '../../src/sim/clone';
import { playShot } from '../../src/sim/replay';
import { isRescue } from '../../src/sim/flock';
import { fire, step } from '../../src/sim/sim';
import { CELL, cellX, cellY, type GameEvent, type Level, type Token, type World } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { gemInSight } from '../../tools/report';

const CH13 = CAMPAIGN_LEVELS.slice(120, 130);

describe('chapter 13 mechanisms (REQ-072, DES-039)', () => {
  const named = (name: string): Level => CH13.find((l) => l.name === name)!;
  const toward = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
  /** How many first-shot aims (10° to 170° by 2°) pass `test`; `before` plays a fixed first shot, and the sweep is of the second. */
  const sweep = (L: Level, test: (ev: GameEvent[]) => boolean, prep?: (w: World) => void, before?: number) => {
    let n = 0;
    for (let deg = 10; deg <= 170; deg += 2) {
      const w = createWorld(L);
      prep?.(w);
      if (before !== undefined) playShot(w, { dir: toward(before) }, 1, 240 * 15, true);
      const all: GameEvent[] = [];
      playShot(w, { dir: toward(deg) }, 1, 240 * 15, true, undefined, (ev) => all.push(...ev));
      if (test(all)) n++;
    }
    return n;
  };
  const has = (rows: Token[][], test: (t: Token) => boolean) => rows.flat().some(test);

  it('is in the agreed order, with its gem in Launch Codes', () => {
    expect(CH13.map((l) => l.name)).toEqual(['Two-Man Job', 'Smugglers', 'Cold Storage', 'Skeletons in the Attic', 'Trash Compactor', 'Northern Lights', 'Night Watchman', 'Charge Account', 'Launch Codes', 'Worlds Collide']);
    expect(CH13.filter(hasGem).map((l) => l.name)).toEqual(['Launch Codes']);
  });
  it('every level has two boards; all but the first have a tunnel, all but the second a plane switch, and only three a dark board', () => {
    for (const L of CH13) expect(L.back, L.name).toBeDefined();
    expect(CH13.filter((L) => !has(L.rows, (t) => t.t === 'tunnel')).map((L) => L.name)).toEqual(['Two-Man Job']);
    expect(CH13.filter((L) => !has(L.rows, (t) => t.t === 'switch' && t.ch === 'F')).map((L) => L.name)).toEqual(['Smugglers']);
    expect(CH13.filter((L) => L.midnight).map((L) => [L.name, L.midnight])).toEqual([['Skeletons in the Attic', 'B'], ['Northern Lights', 'B'], ['Night Watchman', 'B']]);
  });
  it("Two-Man Job: each board holds the other's key, and only a Mirror World shot works on both keys at once", () => {
    const L = named('Two-Man Job');
    for (const [own, other, ch] of [[L.rows, L.back!, '2'], [L.back!, L.rows, '1']] as const) {
      expect(has(own, (t) => t.t === 'block' && t.key === ch), `key ${ch}`).toBe(true);
      expect(has(own, (t) => t.t === 'door' && t.ch === ch), `door ${ch} is on the other board`).toBe(false);
      expect(has(other, (t) => t.t === 'door' && t.ch === ch), `door ${ch}`).toBe(true);
    }
    const both = (mirror: boolean) => {
      let n = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
        const w = createWorld(L), keys = [w.grid, w.back!.grid].map((g) => new Set(g.flat().flatMap((c) => (c?.t === 'block' && c.key ? [c.id] : []))));
        for (const m of w.meters) { m.ready = mirror; m.value = mirror ? m.cap : 0; }
        const hit = [false, false];
        playShot(w, { dir: toward(deg) }, 1, 240 * 15, true, undefined, (ev) => { for (const e of ev) if (e.type === 'hit') keys.forEach((k, i) => { hit[i] ||= k.has(e.id); }); });
        if (hit[0] && hit[1]) n++;
      }
      return n;
    };
    expect(both(false)).toBe(0);
    expect(both(true)).toBeGreaterThanOrEqual(8); // of 81 aims
  }, 60_000);
  it('Smugglers: only the birds get balls into the vault (REQ-107)', () => {
    const L = named('Smugglers');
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
  it('Smugglers: birds can still hit the last vault blocks once the floor has scrolled off, since the tunnel is above them all and no spinner is in the way', () => {
    const L = named('Smugglers'), vault = (t: Token) => t.t === 'block' && t.kind !== 'steel';
    // A bird can't throw flatter than about 10°, so blocks in the tunnel's own row are out of its aim.
    expect(L.rows.findIndex((row) => row.some((t) => t.t === 'tunnel'))).toBeLessThan(L.back!.findIndex((row) => row.some(vault)));
    const steel = L.back!.map((row) => row.filter((t) => t.t === 'block' && t.kind === 'steel').length), floor = steel.lastIndexOf(Math.max(...steel));
    const ends = L.back!.flatMap((row, r) => [2, 12].filter((c) => vault(row[c])).map((c) => [r, c]));
    expect(ends).toHaveLength(8);
    for (const [r, c] of ends) {
      // Only this block is left, and the spinners that the others hid are out. Two ways to spend the shots before, since where the
      // birds then are matters a lot.
      let aims = 0;
      for (const start of [20, 50]) {
        const w = createWorld(L);
        let last = -1;
        for (const [g, back] of [[w.grid, false], [w.back!.grid, true]] as const) g.forEach((row, k) => row.forEach((x, m) => {
          if (x?.t !== 'block' || x.kind === 'steel') return;
          if (back && k === L.lowestRow + L.back!.length - 1 - r && m === c) { x.hp = x.maxHp = 999; last = x.id; }
          else row[m] = x.hidesSpinner ? { t: 'spinner', id: x.id, spin: 0, angle: 0 } : null;
        }));
        for (let shot = L.lowestRow + L.back!.length - 1 - floor; shot > 0; shot--) playShot(w, { dir: toward(start) }, 1, undefined, true);
        expect(w.phase).toBe('aiming');
        for (let deg = 30; deg <= 150; deg += 10) {
          let hit = false, rescue = false;
          playShot(cloneWorld(w), { dir: toward(deg) }, 1, 240 * 14, true, undefined, (ev) => { for (const e of ev) { rescue ||= isRescue(e); hit ||= !rescue && e.type === 'hit' && e.id === last; } });
          if (hit) aims++;
        }
      }
      expect(aims, `row ${r}, column ${c}`).toBeGreaterThanOrEqual(13); // of 26
    }
  }, 60_000);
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
  it('Skeletons in the Attic: only the tunnels bring balls up to the dark board, and its light switch is there', () => {
    const L = named('Skeletons in the Attic');
    expect(has(L.rows, (t) => t.t === 'switch' && t.ch === '1')).toBe(false);
    expect(has(L.back!, (t) => t.t === 'switch' && t.ch === '1')).toBe(true);
    expect(L.rows.flat().filter((t) => t.t === 'switch' && t.ch === 'F'), 'one plane switch, so a shot can avoid it').toHaveLength(1);
    const upstairs = (level: Level) => {
      let n = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
        const w = createWorld(level), boxes = new Set(w.back!.grid.flat().flatMap((c) => (c?.t === 'block' && c.kind !== 'steel' ? [c.id] : [])));
        let hit = false;
        playShot(w, { dir: toward(deg) }, 1, 240 * 15, true, undefined, (ev) => { hit ||= ev.some((e) => e.type === 'hit' && boxes.has(e.id)); });
        if (hit) n++;
      }
      return n;
    };
    expect(upstairs(L)).toBeGreaterThanOrEqual(10); // of 81 aims
    expect(upstairs({ ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'tunnel' ? { t: 'empty' as const } : t))) })).toBe(0);
  }, 60_000);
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
  it('Charge Account: from anywhere, plenty of aims charge balls and get them into a vault once the magnets pull, and fewer while they push', () => {
    const L = named('Charge Account');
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
        for (let i = 0; i < 240 * 8 && w.phase === 'flying' && !w.tornado && !w.flock; i++) { // balls a rescuer drops don't count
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
    for (const s of CAMPAIGN_SOLUTIONS['130'].shots) playShot(w, s, 1, undefined, true, undefined, (ev) => { for (const e of ev) if (e.type === 'keyDone') order.push(e.ch); });
    expect(order).toEqual(['1', '2', '3', '4']);
  }, 30_000);
  it('Two-Man Job, Night Watchman, and Worlds Collide: no first shot gets into a vault or room while its key or switch is steel', () => {
    const STEEL: Token = { t: 'block', kind: 'steel', hp: 1, hidesSpinner: false };
    for (const name of ['Two-Man Job', 'Night Watchman', 'Worlds Collide']) {
      const L = named(name), lock = (t: Token): Token => ((t.t === 'switch' && t.ch !== 'F') || (t.t === 'block' && t.key) ? STEEL : t);
      const shut = { ...L, rows: L.rows.map((row) => row.map(lock)), back: L.back!.map((row) => row.map(lock)) };
      const start = createWorld(shut), inside = new Set<number>();
      // A block is inside when doors or steel close the first cell with anything in it below the block.
      for (const g of [start.grid, start.back!.grid]) g.forEach((row, r) => row.forEach((c, i) => {
        if (c?.t !== 'block' || c.kind === 'steel') return;
        for (let k = r - 1; k >= 0; k--) { const d = g[k][i]; if (d?.t === 'door') { inside.add(c.id); return; } }
      }));
      expect(inside.size, name).toBeGreaterThan(5);
      for (const flipped of [false, true]) for (let deg = 10; deg <= 170; deg += 4) {
        const w = createWorld(shut);
        w.flipped = flipped;
        let rescue = false, got = false; // a rescuer drops balls anywhere
        playShot(w, { dir: toward(deg) }, 1, 240 * 10, true, undefined, (ev) => { for (const e of ev) { rescue ||= isRescue(e); if (!rescue && e.type === 'hit' && inside.has(e.id)) got = true; } });
        expect(got, `${name} at ${deg}° from board ${flipped ? 'B' : 'A'}`).toBe(false);
      }
    }
  }, 90_000);
});
