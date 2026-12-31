// World construction and grid helpers (DES-003, DES-005 retry).
import { HEX_COLS } from './hex';
import { paddleAt } from './paddles';
import { Rng } from './rng';
import {
  BALL_R, CELL, COLS, LAUNCH_Y, meterCap, SPIDER_HANG_Y, SPIDER_TYPES, VISIBLE_ROWS, W, cellX, cellY, vWallTop, wallRect, typeWebHp, PLANE_CH,
  type MadnessKind, type Meter, type SpiderType,
  type Ball, type Block, type Cell, type GameEvent, type Level, type Portal, type Spider, type World, breakableHp, breakablesIn, isBreakable,
} from './types';

/** One meter per madness type of the level (DES-011). */
export function makeMeters(level: Level): Meter[] {
  const src: (MadnessKind | 'myriad')[] = Array.isArray(level.madness) ? level.madness : [level.madness];
  return src.map((source) => {
    const type = source === 'myriad' ? 'mitosis' : source;
    return { source, type, value: 0, cap: meterCap(type, level.meter), ready: false };
  });
}

export function newId(w: World): number {
  return w.nextId++;
}

export function tokenToCell(w: World, tok: Level['rows'][number][number]): Cell | null {
  switch (tok.t) {
    case 'empty': return null;
    case 'block': {
      const b: Block = { t: 'block', id: newId(w), kind: tok.kind, hp: tok.hp, maxHp: tok.hp, hidesSpinner: tok.hidesSpinner, webId: null, frozen: 0, burn: 0 };
      if (tok.kind === 'rotor') b.turn = 0;
      if (tok.ch) b.ch = tok.ch;
      if (tok.steel) b.steel = true;
      if (tok.hidesPush) b.hidesPush = true;
      if (tok.slope !== undefined) b.slope = tok.slope;
      if (tok.other) b.other = { t: 'block', id: newId(w), kind: tok.other.kind, hp: tok.other.hp, maxHp: tok.other.hp, hidesSpinner: false, webId: null, frozen: 0, burn: 0, slope: tok.other.slope, ...(tok.other.steel ? { steel: true as const } : {}) };
      if (tok.key) b.key = tok.key;
      if (tok.lamp) b.lamp = tok.lamp;
      if (tok.beacon) b.beacon = true;
      if (tok.bulb) b.bulb = true;
      if (tok.tough) b.tough = true;
      if (tok.pole) b.pole = tok.pole;
      return b;
    }
    case 'pickup': return tok.pole ? { t: 'pickup', id: newId(w), pole: tok.pole } : tok.money ? { t: 'pickup', id: newId(w), money: true } : { t: 'pickup', id: newId(w) };
    case 'laser': return { t: 'laser', id: newId(w), dir: tok.dir, touched: false };
    case 'bumper': return { t: 'bumper', id: newId(w) };
    case 'portal': return tok.ch ? { t: 'portal', id: newId(w), pair: tok.pair, ch: tok.ch, hub: true } : { t: 'portal', id: newId(w), pair: tok.pair };
    case 'accel': return { t: 'accel', id: newId(w) };
    case 'emag': return { t: 'emag', id: newId(w), ...(tok.ch ? { ch: tok.ch, off: !!tok.off } : {}) };
    case 'well': return tok.pole ? { t: 'well', id: newId(w), pole: tok.pole, ...(tok.ch ? { ch: tok.ch, off: !!tok.off } : {}), ...(tok.swap ? { swap: true as const } : {}) } : tok.ch ? { t: 'well', id: newId(w), ch: tok.ch, off: !!tok.off } : { t: 'well', id: newId(w) };
    case 'fuseLine': return { t: 'fuseLine', id: newId(w) };
    case 'channel': return { t: 'channel', id: newId(w), dir: tok.dir, ...(tok.alt !== undefined ? { alt: tok.alt } : {}), ...(tok.ch ? { ch: tok.ch } : {}) };
    case 'gate': return tok.ch ? { t: 'gate', id: newId(w), dir: tok.dir, ch: tok.ch } : { t: 'gate', id: newId(w), dir: tok.dir };
    case 'switch': return { t: 'switch', id: newId(w), ch: tok.ch, lastShot: 0, ...(tok.timer ? { timer: true as const } : {}), ...(tok.fuse ? { fuse: true as const } : {}) };
    case 'door': return { t: 'door', id: newId(w), ch: tok.ch, open: tok.open, ...(tok.pole ? { pole: tok.pole } : {}), ...(tok.and ? { and: tok.and } : {}), ...(tok.cage ? { cage: true as const } : {}) };
    case 'tunnel': return { t: 'tunnel', id: newId(w), lastShot: 0 };
  }
}

/** A switched portal trio's two plain portals become its ends 0 and 1, in reading order (REQ-065). */
function wireTrios(grid: (Cell | null)[][]): void {
  const hubs = new Map<string, string>();
  const ends = new Map<string, Portal[]>();
  for (let r = grid.length - 1; r >= 0; r--) for (const cell of grid[r]) {
    if (!cell || cell.t !== 'portal') continue;
    if (cell.hub) hubs.set(cell.pair, cell.ch!);
    else ends.set(cell.pair, [...(ends.get(cell.pair) ?? []), cell]);
  }
  for (const [pair, ch] of hubs) (ends.get(pair) ?? []).forEach((p, i) => { p.ch = ch; p.end = i as 0 | 1; });
}

export const emptyRow = (): (Cell | null)[] => Array.from({ length: COLS }, () => null);

/** Build a fresh world from level data. Retry = call this again (REQ-011). */
export function createWorld(level: Level): World {
  const totalRows = Math.max(VISIBLE_ROWS, level.lowestRow + level.rows.length);
  const w: World = {
    level,
    rng: new Rng(level.seed),
    nextId: 1,
    time: 0,
    shot: 1,
    shotStart: 0,
    volley: level.volley,
    captured: 0,
    grid: Array.from({ length: totalRows }, emptyRow),
    walls: [],
    spiders: [],
    webs: [],
    balls: [],
    launcherX: W / 2,
    firstReturnX: null,
    phase: 'aiming',
    meters: makeMeters(level),
    combo: { len: 0, lastBreak: -Infinity },
    mutual: { held: false, firedThisShot: false },
    madness: [],
    madnessVolleys: 0,
    shotsUsed: 0,
    canRecall: false,
    allClear: false,
    haltAt: null,
    lastDir: null,
  };
  const fill = (grid: (Cell | null)[][], rows: Level['rows']) => rows.forEach((row, i) => {
    const r = level.lowestRow + (level.rows.length - 1 - i);
    row.forEach((tok, c) => (grid[r][c] = tokenToCell(w, tok)));
  });
  fill(w.grid, level.rows);
  if (level.hex) w.hexOdd = ((level.lowestRow + level.rows.length - 1 - level.rows.findIndex((row) => row.length === HEX_COLS - 1)) & 1) as 0 | 1;
  wireTrios(w.grid);
  if (level.back) {
    // The back plane (REQ-067): its own grid, with a tunnel and a plane switch behind each one in front.
    const grid = Array.from({ length: totalRows }, emptyRow);
    fill(grid, level.back);
    w.grid.forEach((row, r) => row.forEach((cell, c) => {
      if (cell?.t === 'tunnel') grid[r][c] = { t: 'tunnel', id: newId(w), lastShot: 0 };
      if (cell?.t === 'switch' && cell.ch === PLANE_CH) grid[r][c] = { t: 'switch', id: newId(w), ch: PLANE_CH, lastShot: 0 };
    }));
    wireTrios(grid);
    w.back = { grid, walls: [], spiders: [], webs: [] };
    w.flipped = false;
    w.active = 0;
  }
  if (level.rows.concat(level.back ?? []).some((row) => row.some((t) => t.t === 'switch' || (t.t === 'block' && t.key)))) w.channels = {};
  for (const s of level.walls) onPlane(w, planeOf(s), () => {
    w.walls.push({
      id: newId(w), axis: s.axis, row: s.row, col: s.col, x: cellX(s.col), y: s.axis === 'creep' ? cellY(s.row) : vWallTop(s.row, s.len),
      len: s.len, min: s.min, max: s.max, speed: s.speed, dir: s.dir ?? 1,
      ...(s.ch ? { ch: s.ch } : {}), ...(s.alt !== undefined ? { alt: s.alt } : {}),
    });
  });
  if (level.paddles) {
    w.paddles = [];
    if (w.back) w.back.paddles = [];
    for (const { board, ...p } of level.paddles) (planeOf({ board }) ? w.back! : w).paddles!.push({ ...p, id: newId(w), on: false, k: 0 });
  }
  if (level.birds) w.birds = level.birds.map((b, i) => ({ id: newId(w), x: cellX(b.col) + CELL / 2, y: cellY(b.row) + CELL / 2, y0: cellY(b.row) + CELL / 2, phase: i * 330, dir: b.dir, speed: b.speed, ball: null, ...(b.reach ? { reach: b.reach * CELL } : {}), ...(b.kind ? { kind: b.kind } : {}), ...(level.back ? { plane: b.board === 'B' ? 1 as const : 0 as const, home: b.board === 'B' ? 1 as const : 0 as const } : {}), t: 240 }));
  level.birds?.forEach((b, i) => {
    if (!b.caged) return;
    onPlane(w, b.board === 'B' ? 1 : 0, () => { w.birds![i].cage = w.grid[b.row][b.col]!.id; });
  });
  for (const s of level.webs ?? []) onPlane(w, planeOf(s), () => addWeb(w, s.row, s.col, s.type, typeWebHp(s.type, s.webHp), s.balls));
  if ([...level.rows, ...(level.back ?? [])].some((row) => row.some((t) => t.t === 'fuseLine'))) w.fuses = true;
  spawnSpiders(w, []);
  return w;
}

/** A web block at (r, c) with its spider in it, holding `held` of the player's balls (REQ-018, REQ-113). Returns the web's id. */
export function addWeb(w: World, r: number, c: number, type: SpiderType, hp: number, held: number): number {
  const webId = newId(w), spiderId = newId(w), t = SPIDER_TYPES[type];
  w.grid[r][c] = { t: 'block', id: newId(w), kind: 'web', hp, maxHp: hp, hidesSpinner: false, webId, frozen: 0, burn: 0 };
  w.webs.push({ id: webId, hp, maxHp: hp, capture: t.capture, balls: Array.from({ length: held }, () => ({ ...makeBall(w, 0), state: 'captured' as const })), spiderId });
  w.spiders.push({ id: spiderId, type, col: c, x: cellX(c) + CELL / 2, y: cellY(r) + CELL / 2, state: 'webbing', webHp: hp, capture: t.capture, webId, lane: r + 1, dir: 1, hp: t.hp, curl: 0 });
  w.captured += held;
  return webId;
}

/** The plane of something the level puts on a board (REQ-144). */
const planeOf = (o: { board?: 'A' | 'B' }): 0 | 1 => (o.board === 'B' ? 1 : 0);

/** Spawn spiders scheduled for the current shot (DES-012). A board that is clear gets no more of them (REQ-144). */
export function spawnSpiders(w: World, events: GameEvent[]): void {
  for (const s of w.level.spiders) onPlane(w, planeOf(s), () => {
    if (s.atShot !== w.shot || w.boardsClear?.includes(s.board ?? 'A')) return;
    const t = SPIDER_TYPES[s.type];
    // Spiders that come down the same column together hang one below the other, so each can be seen (REQ-017).
    const above = w.spiders.filter((q) => q.state === 'hanging' && q.col === s.col).length;
    const sp: Spider = {
      id: newId(w), type: s.type, col: s.col, x: s.col * CELL + CELL / 2, y: SPIDER_HANG_Y + above * 36, state: 'hanging',
      webHp: typeWebHp(s.type, s.webHp), capture: t.capture, webId: null, lane: -1, dir: 1, hp: t.hp, curl: 0,
    };
    w.spiders.push(sp);
    events.push({ type: 'spiderSpawn', id: sp.id, ...(w.back && planeOf(s) !== frontPlane(w) ? { plane: 1 as const } : {}) });
  });
}

/** Every cell with something in it; where two half blocks share one (REQ-141), each half in turn. */
export function forEachCell(w: World, fn: (cell: Cell, r: number, c: number) => void): void {
  for (let r = 0; r < w.grid.length; r++) {
    const row = w.grid[r];
    for (let c = 0; c < COLS; c++) {
      const cell = row[c];
      if (!cell) continue;
      const other = cell.t === 'block' ? cell.other : undefined;
      fn(cell, r, c);
      if (other) fn(other, r, c);
    }
  }
}

export function findCell(w: World, id: number): { cell: Cell; r: number; c: number } | null {
  for (let r = 0; r < w.grid.length; r++)
    for (let c = 0; c < COLS; c++) {
      const cell = w.grid[r][c];
      if (cell && cell.id === id) return { cell, r, c };
    }
  return null;
}

export const getCell = (w: World, r: number, c: number): Cell | null =>
  r >= 0 && r < w.grid.length && c >= 0 && c < COLS ? w.grid[r][c] : null;

/** Breakable blocks left on both planes (a level clears when both are empty, REQ-067). */
export function breakableCount(w: World): number {
  let n = 0;
  forEachCell(w, (cell) => { if (isBreakable(cell)) n++; });
  for (const row of w.back?.grid ?? []) for (const cell of row) n += breakablesIn(cell);
  return n;
}

/** Breakable blocks left on one board (REQ-067): 'A' is plane 0, wherever it is drawn. */
export function boardBreakables(w: World, board: 'A' | 'B'): number {
  const plane0 = !w.active; // swapPlanes may have the back rows in `grid` for a moment
  const grid = (board === 'A') === plane0 ? w.grid : w.back?.grid ?? [];
  let n = 0;
  for (const row of grid) for (const cell of row) n += breakablesIn(cell);
  return n;
}

export function totalBreakableHp(w: World): number {
  let n = 0;
  forEachCell(w, (cell) => { if (isBreakable(cell)) n += cell.hp; });
  for (const row of w.back?.grid ?? []) for (const cell of row) n += breakableHp(cell);
  return n;
}

/** Swap the active plane with the back plane (REQ-067, DES-030): all rules only ever see the active one. */
export function swapPlanes(w: World): void {
  const b = w.back;
  if (!b) return;
  w.back = { grid: w.grid, walls: w.walls, spiders: w.spiders, webs: w.webs, ...(w.paddles ? { paddles: w.paddles } : {}) };
  if (b.paddles) w.paddles = b.paddles;
  w.grid = b.grid; w.walls = b.walls; w.spiders = b.spiders; w.webs = b.webs;
  w.active = w.active ? 0 : 1;
}

/** Run fn with plane `p` (0 = the level's rows, 1 = its back rows) in `grid`, then put things back. */
export function onPlane<T>(w: World, p: 0 | 1 | undefined, fn: () => T): T {
  if (!w.back || (p ?? 0) === (w.active ?? 0)) return fn();
  swapPlanes(w);
  try { return fn(); } finally { swapPlanes(w); }
}

/** The ball plays on the plane that is in `grid` right now. */
export const onActive = (w: World, b: Ball): boolean => (b.plane ?? 0) === (w.active ?? 0);

/** `onPlane`, and marks the events of `fn` when that plane is the one behind, so that they show there (REQ-067). */
export function onPlaneTagged(w: World, p: 0 | 1 | undefined, ev: GameEvent[], fn: () => void): void {
  const n0 = ev.length;
  onPlane(w, p, fn);
  if (w.back && (p ?? 0) !== frontPlane(w)) for (let k = n0; k < ev.length; k++) ev[k].plane = 1;
}

/** The plane in front (REQ-067): new shots launch onto it. */
export const frontPlane = (w: World): 0 | 1 => (w.back && w.flipped ? 1 : 0);

export function wallOccupies(w: World, r: number, c: number): boolean {
  if (paddleAt(w, r, c)) return true; // a paddle's sweep stays clear (REQ-097)
  const x0 = cellX(c), y0 = cellY(r), e = 1e-6;
  return w.walls.some((m) => {
    const q = wallRect(m);
    return x0 < q.x1 - e && x0 + CELL > q.x0 + e && y0 < q.y1 - e && y0 + CELL > q.y0 + e;
  });
}

export function blockAt(w: World, r: number, c: number): Block | null {
  const cell = getCell(w, r, c);
  return cell && cell.t === 'block' ? cell : null;
}

/** The block with this id at (r, c), when it is still there: with half blocks (REQ-141), either half of the cell. */
export function blockWithId(w: World, r: number, c: number, id: number): Block | null {
  const b = blockAt(w, r, c);
  return b?.id === id ? b : b?.other?.id === id ? b.other : null;
}

export function makeBall(w: World, fireAt: number): Ball {
  return {
    id: newId(w), x: w.launcherX, y: LAUNCH_Y - BALL_R - 0.5, vx: 0, vy: 0, state: 'queued', fireAt,
    split: false, extra: false, charged: false, mutation: null, pierce: 0, r: BALL_R, mad: [], meteor: 0, contacts: [], passing: [], portalLock: null,
    passes: 0, lastPair: null, boost: 1, twin: false, mutual: false, accel: 1,
    ...(w.back ? { plane: frontPlane(w) } : {}),
  };
}

/** Number of balls the next primary shot will fire (at least 1 so the game can't soft-lock). */
export const availableBalls = (w: World): number => Math.max(1, w.volley - w.captured);
