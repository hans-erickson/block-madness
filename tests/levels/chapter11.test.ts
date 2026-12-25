// Chapter 11, Crossovers (REQ-072, DES-039): the levels came from the concept set (DEC-047), with their tests.
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_LEVELS } from '../../src/levels/campaign';
import { playShot } from '../../src/sim/replay';
import type { GameEvent, Level, World } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';

const CH11 = CAMPAIGN_LEVELS.slice(100, 110);

describe('chapter 11 mechanisms (REQ-072, DES-039)', () => {
  const named = (name: string): Level => CH11.find((l) => l.name === name)!;
  /** How many first-shot aims (10° to 170° by 2°) pass `test`; `before` plays a fixed first shot, and the sweep is of the second. */
  const sweep = (L: Level, test: (ev: GameEvent[]) => boolean, prep?: (w: World) => void, before?: number) => {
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
  it('has its ten levels in order, each with two madness types except Hourglass (Mutual cannot pair)', () => {
    expect(CH11.map((l) => l.id)).toEqual(['web-breaker', 'positive-thinking', 'geode', 'sorting-office', 'crusher', 'hourglass', 'lighthouse', 'honeycomb', 'combination-lock', 'volcano']);
    for (const l of CH11) expect([l.madness].flat(), l.name).toHaveLength(l.id === 'hourglass' ? 1 : 2);
  });
  it('Web Breaker: balls turned heavy in the notches tear the webs in the peaks of the roof (REQ-123)', () => {
    const L = named('Web Breaker');
    expect(L.webs?.map((x) => x.col)).toEqual([2, 7, 12]);
    const tearAims = (level: typeof L) => {
      let n = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
        const a = (deg * Math.PI) / 180, w = createWorld(level);
        let torn = false;
        playShot(w, { dir: [Math.cos(a), -Math.sin(a)] }, 1, 240 * 12, true, undefined, (ev) => { torn ||= ev.some((e) => e.type === 'webTear'); });
        if (torn) n++;
      }
      return n;
    };
    expect(tearAims(L)).toBeGreaterThanOrEqual(6);
    const plain = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'block' && t.kind === 'heavy' ? { ...t, kind: t.steel ? 'steel' as const : 'std' as const, steel: undefined } : t))) };
    expect(tearAims(plain)).toBe(0);
  }, 30_000);
  it('Positive Thinking: the only way into the left chamber is through the right one and the pipe, and no row is closed across the board (REQ-130)', () => {
    const L = named('Positive Thinking');
    const left = (level: typeof L) => {
      const w0 = createWorld(level), ids = new Set<number>();
      for (let r = 15; r <= 18; r++) for (let c = 0; c <= 3; c++) { const x = w0.grid[r][c]; if (x) ids.add(x.id); }
      return sweep(level, (ev) => ev.some((e) => e.type === 'hit' && ids.has(e.id)));
    };
    expect(left(L)).toBeGreaterThanOrEqual(5);
    // Steel where the plus pieces are seals the gap at the top of the right chamber, and then nothing gets in.
    const sealed = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'pickup' && t.pole === 1 ? { t: 'block' as const, kind: 'steel' as const, hp: 1, hidesSpinner: false } : t))) };
    expect(left(sealed)).toBe(0);
    // The old car closed a row with doors and steel and could leave no way up once the rows came down. (The top row is the
    // chambers' roof, with nothing above it.)
    for (const row of L.rows.slice(1)) expect(row.some((t) => !(t.t === 'door' || (t.t === 'block' && (t.kind === 'steel' || t.steel))))).toBe(true);
  }, 90_000);
  it('Lighthouse: a beacon turns over a dark board, and the cove\'s coin can be reached (REQ-131)', () => {
    const L = named('Lighthouse');
    expect(L.midnight).toBeTruthy();
    expect(L.rows.flat().filter((t) => t.t === 'block' && t.beacon)).toHaveLength(1);
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'bonusCoin'))).toBeGreaterThanOrEqual(4);
  }, 60_000);
  it('Lighthouse: a spider prowls its reef until a ball knocks it down or breaks the floor under it (REQ-131)', () => {
    const L = named('Lighthouse');
    const webs = (ev: GameEvent[]) => ev.some((e) => e.type === 'web');
    expect(sweep(L, webs)).toBeGreaterThanOrEqual(4);
    // At campaign HP it takes a second shot to knock one down.
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'spiderFall' && !!e.pays), undefined, 60)).toBeGreaterThanOrEqual(1);
    // With floors that can't break, no first shot gives it a hole to web, so the raised ends do hold it.
    const floor = L.rows.length - 9;
    const solid = { ...L, rows: L.rows.map((row, i) => (i === floor ? row.map((t) => (t.t === 'block' && t.kind === 'std' ? { ...t, kind: 'steel' as const, hp: 1 } : t)) : row)) };
    expect(sweep(solid, webs)).toBe(0);
  }, 120_000);
  it('Crusher: the first spider webs over a steel piston, and second shots press it into the ceiling and crush it (REQ-132)', () => {
    const L = named('Crusher');
    // The first spider webs in a gap of the steel gallery floor during the first shot.
    const w = createWorld(L);
    playShot(w, { dir: [0, -1] }, 1, 240 * 15, true);
    const web = w.spiders.find((s) => s.state === 'webbing')!;
    expect(web).toBeDefined();
    const c = web.col, r = w.grid.findIndex((row) => row[c]?.t === 'block' && row[c]?.kind === 'web');
    expect(w.grid[r][c]).toMatchObject({ kind: 'web' });
    expect(w.grid[r - 1][c]).toMatchObject({ kind: 'steel' });
    expect(w.grid[r + 2][c]).toMatchObject({ kind: 'steel' });
    // Second shots crush it, breaking the web.
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'spiderFall' && e.crushed) && ev.some((e) => e.type === 'webBreak'), undefined, 90)).toBeGreaterThanOrEqual(8);
  }, 90_000);
  it('Crusher: a Mirror volley drives pistons on both sides at once (REQ-132)', () => {
    const L = named('Crusher');
    const both = (mirror: boolean) => {
      let n = 0;
      for (let deg = 20; deg <= 160; deg += 4) {
        const w = createWorld(L), a = (deg * Math.PI) / 180, cols = new Set<string>();
        const m = w.meters.find((x) => x.type === 'mirror')!;
        if (mirror) { m.value = m.cap; m.ready = true; }
        playShot(w, { dir: [Math.cos(a), -Math.sin(a)] }, 1, 240 * 4, true, undefined, (ev) => { for (const e of ev) if (e.type === 'push') cols.add(e.c < 7 ? 'left' : 'right'); });
        if (cols.size === 2) n++;
      }
      return n;
    };
    expect(both(true)).toBeGreaterThan(both(false));
  }, 60_000);
  it('Geode: balls iced by the steel heart freeze the armored crystals, which nothing else freezes (DES-039, REQ-133)', () => {
    const L = named('Geode');
    const noIce = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'block' && t.steel && t.kind === 'ice' ? { t: 'block' as const, kind: 'steel' as const, hp: 1, hidesSpinner: false } : t))) };
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    // Over first shots: how many aims leave armored crystals frozen.
    const freezing = (level: typeof L) => {
      let aims = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
        const w = createWorld(level);
        playShot(w, { dir: dir(deg) }, 1, 240 * 60, true);
        if (w.grid.some((row) => row.some((c) => c?.t === 'block' && c.kind === 'harden' && c.frozen > 0))) aims++;
      }
      return aims;
    };
    expect(freezing(L)).toBeGreaterThanOrEqual(5);
    expect(freezing(noIce)).toBe(0);
  }, 90_000);
  it('Sorting Office: each slot has its own stamp, only the right one breaks plated parcels, and no aim traps balls (DES-039, REQ-135)', () => {
    const L = named('Sorting Office');
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    const aims: Record<string, number> = {};
    let longest = 0;
    for (let deg = 10; deg <= 170; deg += 2) {
      const w = createWorld(L), seen = new Set<string>();
      playShot(w, { dir: dir(deg) }, 1, 240 * 120, true, undefined, (ev) => { for (const e of ev) seen.add(e.type); });
      expect(w.phase, `first shot at ${deg}°`).toBe('aiming'); // no single shot clears it
      longest = Math.max(longest, w.time - w.shotStart);
      for (const k of seen) aims[k] = (aims[k] ?? 0) + 1;
    }
    // Fire and ice meet as thermal shock; heavy balls crumble blocks and tear webs; the speed stamp is an accelerator.
    for (const k of ['ignite', 'thermalShock', 'crumble', 'webTear', 'accel']) expect(aims[k] ?? 0, k).toBeGreaterThanOrEqual(5);
    expect(longest / 240, 'longest first shot, s').toBeLessThan(40);
    // Without the speed stamp the plated parcels never break, whatever the aim.
    const noAccel = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'accel' ? { t: 'empty' as const } : t))) };
    const plated = (w: ReturnType<typeof createWorld>) => w.grid.flat().filter((c) => c?.t === 'block' && c.tough).length;
    const all = plated(createWorld(L));
    for (let deg = 10; deg <= 170; deg += 4) {
      const w = createWorld(noAccel);
      playShot(w, { dir: dir(deg) }, 1, 240 * 120, true);
      expect(plated(w), `plated left at ${deg}°`).toBe(all);
    }
  }, 120_000);
  it('Sorting Office: the same outer slot every shot never clears it, and the wall stops in different places (DES-039, REQ-029)', () => {
    const L = named('Sorting Office');
    const always = (col: number) => {
      const w = createWorld(L), stops = new Set<number>();
      while (w.phase === 'aiming') {
        if (w.walls[0]) stops.add(Math.round(w.walls[0].x / 48));
        const dx = (col + 0.5) * 48 - w.launcherX, dy = (19 - Math.max(1, L.lowestRow - w.shotsUsed)) * 48 + 24 - 1056, n = Math.hypot(dx, dy);
        playShot(w, { dir: [dx / n, dy / n] }, 1, 240 * 120, true);
      }
      return { phase: w.phase, stops: stops.size };
    };
    for (const col of [1, 13]) {
      const g = always(col);
      expect(g.phase, `always column ${col}`).toBe('failed');
      expect(g.stops, 'places the wall stopped').toBeGreaterThanOrEqual(3);
    }
  }, 60_000);
  it('Hourglass: balls go in at the top, the keys open the neck, and rotating blocks line the sides (DES-039)', () => {
    const L = named('Hourglass');
    const noAccel = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'accel' ? { t: 'empty' as const } : t))) };
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    const first = (level: typeof L) => {
      let top = 0, neck = 0, rotor = 0, plated = 0, longest = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
        const w = createWorld(level), tough = new Set<number>(), seen = new Set<string>();
        for (const row of w.grid) for (const c of row) if (c?.t === 'block' && c.tough) tough.add(c.id);
        playShot(w, { dir: dir(deg) }, 1, 240 * 120, true, undefined, (ev) => {
          for (const e of ev) { seen.add(e.type); if (e.type === 'break' && tough.has(e.id)) plated++; }
        });
        if (seen.has('channel')) top++;
        if (seen.has('keyDone')) neck++;
        if (seen.has('rotor')) rotor++;
        longest = Math.max(longest, (w.time - w.shotStart) / 240);
      }
      return { top, neck, rotor, plated, longest };
    };
    const f = first(L);
    expect(f.top).toBeGreaterThanOrEqual(15);
    expect(f.neck).toBeGreaterThanOrEqual(15); // a ball in the sealed bulb stays until the keys are gone
    expect(f.rotor).toBeGreaterThanOrEqual(30);
    expect(f.plated).toBeGreaterThan(first(noAccel).plated);
    expect(f.longest, 'longest first shot, s').toBeLessThan(40);
  }, 120_000);
  it('Honeycomb: only balls that change sign get into the hive, and emptying the lower left cell swaps the magnet (DES-039, REQ-093, REQ-094)', () => {
    const L = named('Honeycomb');
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    const first = (level: typeof L) => {
      const reached = new Set<string>();
      let inside = 0, keys = 0, cleared = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
        const w = createWorld(level), at = new Map<number, string>();
        w.grid.forEach((row, r) => row.forEach((c, k) => { if (c?.t === 'block') at.set(c.id, `${19 - r},${k}`); }));
        let hive = false;
        playShot(w, { dir: dir(deg) }, 1, 240 * 120, true, undefined, (ev) => {
          for (const e of ev) {
            if (e.type === 'keyDone') keys++;
            // File row 10 is under the hive; everything else that breaks is in a cell or in the bowl on top.
            if (e.type !== 'hit' && e.type !== 'break') continue;
            const q = at.get(e.id);
            if (q) reached.add(q);
            if (e.type === 'break' && !q!.startsWith('10,')) hive = true;
          }
        });
        if (hive) inside++;
        if (w.phase === 'cleared') cleared++;
      }
      return { inside, keys, cleared, reached };
    };
    const f = first(L);
    expect(f.inside).toBeGreaterThanOrEqual(15);
    expect(f.keys).toBeGreaterThanOrEqual(3);
    expect(f.cleared).toBe(0);
    for (const cell of ['7,0', '7,14', '5,5', '3,1', '3,13', '1,7']) expect(f.reached.has(cell), `the block at ${cell} is hit`).toBe(true);
    // Without the gates that give balls a sign, no door opens.
    const noGates = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'pickup' && t.pole ? { t: 'empty' as const } : t))) };
    expect(first(noGates).inside).toBe(0);
  }, 120_000);
  it('Combination Lock: the dial sends balls to the room it points at, and each room lets them out (DES-039, REQ-104)', () => {
    const L = named('Combination Lock');
    // The dial fixed at one setting, with no switches: in which rooms the feed hits blocks, and whether a tornado has to come.
    const feed = (dial: number) => {
      const rows = L.rows.map((row) => row.map((t) => (t.t === 'switch' ? { t: 'empty' as const } : t.t === 'channel' && t.ch ? { t: 'channel' as const, dir: dial } : t)));
      const w = createWorld({ ...L, rows }), at = new Map<number, string>(), rooms = new Set<string>();
      w.grid.forEach((row, r) => row.forEach((c, k) => { if (c?.t === 'block' && c.kind !== 'steel') at.set(c.id, 19 - r < 4 ? 'top' : k < 5 ? 'left' : 'right'); }));
      const dx = 5.5 * 48 - w.launcherX, dy = 10.5 * 48 - 1056, n = Math.hypot(dx, dy);
      let tornado = false;
      playShot(w, { dir: [dx / n, dy / n] }, 1, 240 * 120, true, undefined, (ev) => {
        for (const e of ev) { if (e.type === 'hit') { const q = at.get(e.id); if (q) rooms.add(q); } if (e.type === 'tornado') tornado = true; }
      });
      return { rooms, tornado };
    };
    // Directions run clockwise from up: 0 n, 1 ne, 2 e, 3 se, 4 s, 5 sw, 6 w, 7 nw.
    for (const [dial, room] of [[6, 'left'], [7, 'top'], [0, 'top'], [1, 'right'], [2, 'right']] as const) expect(feed(dial).rooms.has(room), `dial ${dial} reaches the ${room} room`).toBe(true);
    for (const dial of [5, 6, 7]) expect(feed(dial).rooms.has('right'), `dial ${dial} misses the right room`).toBe(false);
    for (let dial = 0; dial < 8; dial++) expect(feed(dial).tornado, `dial ${dial} needs a tornado`).toBe(false);
  }, 60_000);
  it('Combination Lock: the feed is easy to find, but the same shot never opens the safe (DES-039)', () => {
    const L = named('Combination Lock');
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    let fed = 0, turned = 0;
    for (let deg = 10; deg <= 170; deg += 2) {
      const w = createWorld(L), seen = new Set<string>();
      playShot(w, { dir: dir(deg) }, 1, 240 * 120, true, undefined, (ev) => { for (const e of ev) seen.add(e.type); });
      if (seen.has('channel')) fed++;
      if (seen.has('switch')) turned++;
      expect(w.phase, `first shot at ${deg}°`).toBe('aiming');
    }
    expect(fed).toBeGreaterThanOrEqual(15);
    expect(turned).toBeGreaterThanOrEqual(15);
    // Falling balls must not turn the dial for the player: the switches have steel over them.
    for (const x of [5.2, 5.5, 5.8, 6.2]) {
      const w = createWorld(L);
      while (w.phase === 'aiming' && w.shotsUsed < 20) {
        const dx = x * 48 - w.launcherX, dy = (19 - Math.max(1, L.lowestRow - w.shotsUsed)) * 48 + 24 - 1056, n = Math.hypot(dx, dy);
        playShot(w, { dir: [dx / n, dy / n] }, 1, 240 * 120, true);
      }
      expect(w.phase, `always column ${x}`).not.toBe('cleared');
    }
  }, 60_000);
  it('Volcano: only sped-up balls crack the plug, and nothing gets into the flanks before that (DES-039, REQ-089, REQ-090)', () => {
    const L = named('Volcano');
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    // First shots up the throat: how many of the seven burn the fuse, with the chamber's accelerators and without.
    const blows = (l: typeof L) => [84, 86, 88, 90, 92, 94, 96].filter((deg) => {
      let fuse = false;
      playShot(createWorld(l), { dir: dir(deg) }, 1, 240 * 60, true, undefined, (ev) => { fuse ||= ev.some((e) => e.type === 'fuse'); });
      return fuse;
    }).length;
    expect(blows(L)).toBeGreaterThanOrEqual(6);
    expect(blows({ ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'accel' ? { t: 'empty' as const } : t))) })).toBe(0);
    // With a steel plug the mountain never blows, and the blocks in the flanks keep all their HP whatever the aim.
    const steel = L.rows.map((row) => row.map((t) => (t.t === 'block' && t.tough ? { t: 'block' as const, kind: 'steel' as const, hp: 1, hidesSpinner: false } : t)));
    const flanks = (w: ReturnType<typeof createWorld>) => { let hp = 0; for (let r = L.lowestRow; r < L.lowestRow + 4; r++) for (const c of [3, 4, 10, 11]) { const b = w.grid[r - w.shotsUsed]?.[c]; if (b?.t === 'block' && b.kind !== 'steel') hp += b.hp; } return hp; };
    const full = flanks(createWorld({ ...L, rows: steel }));
    expect(full).toBeGreaterThan(50);
    for (let deg = 12; deg <= 168; deg += 6) {
      const w = createWorld({ ...L, rows: steel });
      playShot(w, { dir: dir(deg) }, 1, 240 * 20, true);
      expect(flanks(w), `${deg}°`).toBe(full);
    }
  }, 120_000);
  it('Volcano: the same shot every time never clears it, since the throat turns around when it blows (DES-039)', () => {
    const L = named('Volcano');
    for (const col of [1, 6, 7, 8, 13]) {
      const w = createWorld(L);
      while (w.phase === 'aiming' && w.shotsUsed < 7) {
        const dx = (col + 0.5) * 48 - w.launcherX, dy = (19 - Math.max(1, L.lowestRow - w.shotsUsed)) * 48 + 24 - 1056, n = Math.hypot(dx, dy);
        playShot(w, { dir: [dx / n, dy / n] }, 1, 240 * 120, true);
      }
      expect(w.phase, `always column ${col}`).not.toBe('cleared');
    }
  }, 120_000);
});
