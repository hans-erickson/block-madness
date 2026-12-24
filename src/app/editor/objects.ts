// The catalog of objects (DES-002 of block-madness/level-editor): moving walls, paddles, birds, spiders, and webs. An object
// stays the raw JSON it was loaded as; `get` and `set` speak in cells, cells a second, and shots, and `set` keeps the other
// properties legal. DOM-free.
import { paddleCells } from '../../sim/paddles';
import { CELL, COLS, CREEP_SPEED, SPIDER_TYPES, VISIBLE_ROWS, typeWebHp, type SpiderType } from '../../sim/types';
import type { Field, Option, Props, Value } from './pieces';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Obj = Record<string, any>;
export type ListId = 'walls' | 'paddles' | 'birds' | 'spiders' | 'webs';
export const LISTS: ListId[] = ['walls', 'paddles', 'birds', 'spiders', 'webs'];
export type CellRC = [row: number, col: number];

export interface ObjDef {
  id: string;
  name: string;
  list: ListId;
  about: string;
  fields: (o: Obj) => Field[];
  is: (o: Obj) => boolean;
  /** A new one at a cell; `ch` is the switch number to use when it needs one. */
  create: (row: number, col: number, ch: string, board: 'A' | 'B' | null) => Obj;
  get: (o: Obj) => Props;
  set: (o: Obj, key: string, v: Value) => void;
  /** The cells it covers at the start; a spider has none, since it comes from above. */
  cells: (o: Obj) => CellRC[];
  move: (o: Obj, dr: number, dc: number) => void;
  flip: (o: Obj) => void;
  /** Allowed on a two-board level. */
  twoBoards: boolean;
}

const TOP = VISIBLE_ROWS - 1;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), v));
const round = (v: number, step = 0.01) => Number((Math.round(v / step) * step).toFixed(4));
const put = (o: Obj, key: string, v: unknown) => { if (v === undefined || v === '') delete o[key]; else o[key] = v; };

const SPEED: Field = { key: 'speed', label: 'Speed', type: 'number', min: 0, max: 40, step: 0.25, unit: 'cells a second' };
const WALL_SWITCH: Field[] = [
  { key: 'ch', label: 'Worked by switch', type: 'switch', none: 'No switch' },
  { key: 'effect', label: 'The switch', type: 'buttons', options: [{ value: 'reverse', label: 'Turns it around' }, { value: 'speed', label: 'Changes its speed' }], when: (p) => !!p.ch },
  { key: 'fast', label: 'Other speed', type: 'number', min: 0, max: 40, step: 0.25, unit: 'cells a second', hint: '0 stops the wall until the switch flips again.', when: (p) => !!p.ch && p.effect === 'speed' },
];
const wallSwitch = (o: Obj): Props => ({ ch: o.ch ?? '', effect: o.fast === undefined ? 'reverse' : 'speed', fast: round((o.fast ?? 0) / CELL) });
/** The properties every wall has; false when `key` is another one. */
function setWall(o: Obj, key: string, v: Value): boolean {
  if (key === 'speed') o.speed = Number(v) * CELL;
  else if (key === 'ch') { put(o, 'ch', v); if (!v) delete o.fast; }
  else if (key === 'effect') { if (v === 'speed') o.fast = o.fast ?? 0; else delete o.fast; }
  else if (key === 'fast') o.fast = Number(v) * CELL;
  else return false;
  return true;
}
const run = (row: number, col: number, len: number, across: boolean): CellRC[] =>
  Array.from({ length: len }, (_, i) => (across ? [row, col + i] : [row + i, col]) as CellRC);

// Sliding walls -----------------------------------------------------------------------------------------------------------
const upright = (o: Obj) => o.axis === 'v';
/** The first cells the wall can start on, as `[least, most]` columns (or bottom rows); an old file's `route` means the same. */
function rangeOf(o: Obj): [number, number] {
  const at = upright(o) ? o.row : o.col, src: number[] = Array.isArray(o.range) ? o.range : !upright(o) && Array.isArray(o.route) ? o.route : [at, at];
  return [Math.min(...src), Math.max(...src)];
}
function setRange(o: Obj, lo: number, hi: number): void {
  const v = upright(o), least = v ? 1 : 0, most = (v ? VISIBLE_ROWS : COLS) - o.len, key = v ? 'row' : 'col';
  o[key] = clamp(o[key], least, most);
  delete o.route;
  o.range = [clamp(Math.min(lo, o[key]), least, most), clamp(Math.max(hi, o[key]), least, most)];
}
const sliding: ObjDef = {
  id: 'slidingWall', name: 'Sliding wall', list: 'walls', twoBoards: true,
  about: 'Slides back and forth while balls fly, and turns around where something is in its way.',
  is: (o) => o.axis !== 'creep',
  fields: (o) => {
    const v = upright(o), [, hi] = rangeOf(o), at = v ? o.row : o.col, [lo] = rangeOf(o);
    return [
      { key: 'way', label: 'Slides', type: 'buttons', options: [{ value: 'h', label: '↔ Sideways' }, { value: 'v', label: '↕ Up and down' }] },
      { key: 'len', label: v ? 'Height' : 'Width', type: 'number', min: 1, max: v ? TOP : COLS, unit: 'cells' },
      { key: 'from', label: v ? 'Goes down to row' : 'Goes left to column', type: 'number', min: v ? 1 : 0, max: at, hint: lo === hi ? 'It has no room to move: widen its path to make it slide.' : undefined },
      { key: 'to', label: v ? 'Goes up to row' : 'Goes right to column', type: 'number', min: at + o.len - 1, max: v ? TOP : COLS - 1 },
      SPEED, ...WALL_SWITCH,
    ];
  },
  create: (row, col) => { const len = 3, c = clamp(col - 1, 0, COLS - len); return { axis: 'h', row: clamp(row, 1, TOP), col: c, len, range: [clamp(c - 3, 0, COLS - len), clamp(c + 3, 0, COLS - len)] }; },
  get: (o) => { const [lo, hi] = rangeOf(o); return { way: upright(o) ? 'v' : 'h', len: o.len, from: lo, to: hi + o.len - 1, speed: round((o.speed ?? CELL) / CELL), ...wallSwitch(o) }; },
  set: (o, key, v) => {
    if (setWall(o, key, v)) return;
    const [lo, hi] = rangeOf(o);
    if (key === 'from') setRange(o, Number(v), hi);
    else if (key === 'to') setRange(o, lo, Number(v) - o.len + 1);
    else if (key === 'len') {
      const full = hi + o.len - 1; // the far end of its path stays where it is
      o.len = clamp(Number(v), 1, upright(o) ? TOP : COLS);
      setRange(o, lo, full - o.len + 1);
    } else if (key === 'way' && v !== (upright(o) ? 'v' : 'h')) {
      o.axis = v;
      o.len = Math.min(o.len, v === 'v' ? TOP : COLS);
      const at = v === 'v' ? o.row : o.col;
      setRange(o, at - 3, at + 3);
      if (v === 'v') o.col = clamp(o.col, 0, COLS - 1); else o.row = clamp(o.row, 1, TOP);
    }
  },
  cells: (o) => run(o.row, o.col, o.len, !upright(o)),
  move: (o, dr, dc) => {
    const [lo, hi] = rangeOf(o), had = o.range || o.route;
    if (upright(o)) { o.row = clamp(o.row + dr, 1, VISIBLE_ROWS - o.len); o.col = clamp(o.col + dc, 0, COLS - 1); }
    else { o.row = Math.max(1, o.row + dr); o.col = clamp(o.col + dc, 0, COLS - o.len); }
    // Its path stays, and grows when the wall is put outside it; a wall that stands still goes on standing still.
    if (lo === hi) { delete o.route; const at = upright(o) ? o.row : o.col; if (had) o.range = [at, at]; } else setRange(o, lo, hi);
  },
  flip: (o) => {
    if (upright(o)) { o.col = COLS - 1 - o.col; return; }
    const [lo, hi] = rangeOf(o), had = o.range || o.route;
    o.col = COLS - o.len - o.col; delete o.route;
    if (had) o.range = [COLS - o.len - hi, COLS - o.len - lo];
  },
};

// Creeping walls ----------------------------------------------------------------------------------------------------------
const sideways = (o: Obj) => o.dir === 'left' || o.dir === 'right';
function keepCreeper(o: Obj): void {
  if (sideways(o)) { o.len = clamp(o.len, 1, TOP); o.row = clamp(o.row, 1, VISIBLE_ROWS - o.len); o.col = clamp(o.col, 0, COLS - 1); }
  else { o.len = clamp(o.len, 1, COLS); o.col = clamp(o.col, 0, COLS - o.len); o.row = clamp(o.row, 1, TOP); }
}
const creeping: ObjDef = {
  id: 'creepingWall', name: 'Creeping wall', list: 'walls', twoBoards: true,
  about: 'Waits against the blocks ahead of it, and creeps into the space once they are gone.',
  is: (o) => o.axis === 'creep',
  fields: (o) => [
    { key: 'dir', label: 'Creeps', type: 'buttons', options: [{ value: 'up', label: '↑', hint: 'Up' }, { value: 'down', label: '↓', hint: 'Down' }, { value: 'left', label: '←', hint: 'Left' }, { value: 'right', label: '→', hint: 'Right' }] },
    { key: 'len', label: sideways(o) ? 'Height' : 'Width', type: 'number', min: 1, max: sideways(o) ? TOP : COLS, unit: 'cells' },
    SPEED, ...WALL_SWITCH,
  ],
  create: (row, col) => { const o = { axis: 'creep', row, col: col - 1, len: 3, dir: 'up' }; keepCreeper(o); return o; },
  get: (o) => ({ dir: o.dir, len: o.len, speed: round((o.speed ?? CREEP_SPEED) / CELL), ...wallSwitch(o) }),
  set: (o, key, v) => { if (setWall(o, key, v)) return; o[key] = v; keepCreeper(o); },
  cells: (o) => run(o.row, o.col, o.len, !sideways(o)),
  move: (o, dr, dc) => { o.row += dr; o.col += dc; keepCreeper(o); },
  flip: (o) => { if (sideways(o)) { o.col = COLS - 1 - o.col; o.dir = o.dir === 'left' ? 'right' : 'left'; } else o.col = COLS - o.len - o.col; },
};

// Paddles -----------------------------------------------------------------------------------------------------------------
const TURN = ['right', 'down', 'left', 'up'];
const ARROW: Record<string, string> = { right: '→ Right', down: '↓ Down', left: '← Left', up: '↑ Up' };
const swingOf = (o: Obj): 1 | -1 => ((TURN.indexOf(o.from) + 1) % 4 === TURN.indexOf(o.to) ? 1 : -1);
const paddleSpec = (o: Obj) => ({ row: o.row as number, col: o.col as number, len: o.len as number, from: TURN.indexOf(o.from), turn: swingOf(o) });
/** Every cell a paddle sweeps, for showing it. */
export const sweepOf = (o: Obj): CellRC[] => paddleCells(paddleSpec(o));
const sweepFits = (o: Obj) => sweepOf(o).every(([r, c]) => r >= 1 && r <= TOP && c >= 0 && c < COLS);
const paddle: ObjDef = {
  id: 'paddle', name: 'Paddle', list: 'paddles', twoBoards: false,
  about: 'A bar on a hinge that blocks balls like steel. Its switch swings it a quarter turn, and back. The cells it sweeps must be empty.',
  is: () => true,
  fields: (o) => {
    const i = TURN.indexOf(o.from);
    return [
      { key: 'ch', label: 'Worked by switch', type: 'switch' },
      { key: 'len', label: 'Length', type: 'number', min: 2, max: 14, unit: 'cells' },
      { key: 'from', label: 'Rests pointing', type: 'choice', options: ['up', 'down', 'left', 'right'].map((d) => ({ value: d, label: ARROW[d] })) },
      { key: 'to', label: 'Swings to', type: 'buttons', options: [TURN[(i + 3) % 4], TURN[(i + 1) % 4]].map((d) => ({ value: d, label: ARROW[d] })) },
    ];
  },
  create: (row, col, ch) => {
    const side = col < COLS / 2 ? 'right' : 'left';
    const tries = [3, 2].flatMap((len) => ['down', 'up'].map((to) => ({ row, col, len, from: side, to, ch })));
    return tries.find(sweepFits) ?? tries[0];
  },
  get: (o) => ({ ch: o.ch, len: o.len, from: o.from, to: o.to }),
  set: (o, key, v) => {
    if (key === 'from') { const t = swingOf(o); o.from = v; o.to = TURN[(TURN.indexOf(String(v)) + t + 4) % 4]; } else o[key] = v;
  },
  cells: (o) => { const d = TURN.indexOf(o.from), [a, b] = [[0, 1], [-1, 0], [0, -1], [1, 0]][d]; return Array.from({ length: o.len }, (_, i) => [o.row + a * i, o.col + b * i] as CellRC); },
  move: (o, dr, dc) => { o.row = clamp(o.row + dr, 1, TOP); o.col = clamp(o.col + dc, 0, COLS - 1); },
  flip: (o) => { const f = (d: string) => (d === 'left' ? 'right' : d === 'right' ? 'left' : d); o.col = COLS - 1 - o.col; o.from = f(o.from); o.to = f(o.to); },
};

// Birds -------------------------------------------------------------------------------------------------------------------
const BIRDS: Option[] = [
  { value: '', label: 'Plain', hint: 'Catches balls that touch it, and throws them at blocks.' }, { value: 'hawk', label: 'Hawk', hint: 'Leaves its lane to chase balls.' },
  { value: 'crow', label: 'Crow', hint: 'Flings its ball in any direction, without aim.' }, { value: 'dove', label: 'Dove', hint: 'Keeps away from balls, and catches one a shot at most.' },
  { value: 'shrike', label: 'Shrike', hint: 'Hunts spiders and tears webs. Leaves balls alone.' }, { value: 'magpie', label: 'Magpie', hint: 'Pecks the nearest switch once a shot. Leaves balls alone.' },
];
const bird: ObjDef = {
  id: 'bird', name: 'Bird', list: 'birds', twoBoards: true,
  about: 'Flies left and right at its height. What it does with balls depends on its kind.',
  is: () => true,
  fields: () => [
    { key: 'kind', label: 'Kind', type: 'choice', options: BIRDS },
    { key: 'dir', label: 'Starts flying', type: 'buttons', options: [{ value: 'left', label: '← Left' }, { value: 'right', label: '→ Right' }] },
    { key: 'speed', label: 'Speed', type: 'number', min: 0.25, max: 40, step: 0.25, unit: 'cells a second' },
    { key: 'reach', label: 'Reach', type: 'number', min: 0, max: 3, step: 0.1, unit: 'cells', hint: 'How near a ball must come to be snatched. 0 is the usual for its kind.', when: (p) => p.kind !== 'shrike' && p.kind !== 'magpie' },
    { key: 'caged', label: 'Starts in the cage', type: 'toggle', hint: 'It leaves when the cage’s switch opens it.', when: (p, c) => c.onCage || !!p.caged },
  ],
  create: (row, col, _ch, board) => ({ row: clamp(row, 2, TOP), col, dir: 'right', ...(board ? { board } : {}) }),
  get: (o) => ({ kind: o.kind ?? '', dir: o.dir === 'left' ? 'left' : 'right', speed: round((o.speed ?? 4.5 * CELL) / CELL), reach: o.reach ?? 0, caged: o.caged === true }),
  set: (o, key, v) => {
    if (key === 'speed') o.speed = Number(v) * CELL;
    else if (key === 'reach') put(o, 'reach', Number(v) > 0 ? v : undefined);
    else if (key === 'caged') put(o, 'caged', v ? true : undefined);
    else put(o, key, v);
    if (o.kind === 'shrike' || o.kind === 'magpie') delete o.reach;
  },
  cells: (o) => [[o.row, o.col]],
  move: (o, dr, dc) => { o.row = clamp(o.row + dr, 2, TOP); o.col = clamp(o.col + dc, 0, COLS - 1); },
  flip: (o) => { o.col = COLS - 1 - o.col; o.dir = o.dir === 'left' ? 'right' : 'left'; },
};

// Spiders and webs --------------------------------------------------------------------------------------------------------
const TYPES = Object.keys(SPIDER_TYPES) as SpiderType[];
const typeOf = (o: Obj): SpiderType => (TYPES.includes(o.type) ? o.type : 'standard');
const spiderType: Field = {
  key: 'type', label: 'Spider', type: 'choice',
  options: TYPES.map((t) => { const s = SPIDER_TYPES[t]; return { value: t, label: `${t[0].toUpperCase()}${t.slice(1)}`, hint: `${s.hp} hit points. Its web holds up to ${s.capture} balls.` }; }),
};
const webField = (o: Obj): Field => {
  const base = o.webHp ?? 8, real = typeWebHp(typeOf(o), base);
  return { key: 'webHp', label: 'Web strength', type: 'number', min: 1, max: 999, hint: real === base ? 'The web’s hit points.' : `A ${typeOf(o)} spider’s web then has ${real} hit points.` };
};
const setSpider = (o: Obj, key: string, v: Value) => {
  o[key] = v;
  if (o.balls !== undefined) o.balls = Math.min(o.balls, SPIDER_TYPES[typeOf(o)].capture);
};
const spider: ObjDef = {
  id: 'spider', name: 'Spider', list: 'spiders', twoBoards: false,
  about: 'Comes down on a thread at the start of its shot, crawls over the blocks, and spins a web that catches balls.',
  is: () => true,
  fields: (o) => [
    { key: 'atShot', label: 'Comes at shot', type: 'number', min: 1, max: 99, hint: 'Shot 1 is the first one.' }, spiderType, webField(o),
  ],
  create: (_row, col) => ({ atShot: 1, col, type: 'standard', webHp: 8 }),
  get: (o) => ({ atShot: o.atShot, type: typeOf(o), webHp: o.webHp ?? 8 }), set: setSpider,
  cells: () => [],
  move: (o, _dr, dc) => { o.col = clamp(o.col + dc, 0, COLS - 1); },
  flip: (o) => { o.col = COLS - 1 - o.col; },
};
const web: ObjDef = {
  id: 'web', name: 'Web', list: 'webs', twoBoards: false,
  about: 'A web that is there from the start, with its spider in it. It can already hold some of the player’s balls; breaking it frees them.',
  is: () => true,
  fields: (o) => [spiderType, webField(o), { key: 'balls', label: 'Balls caught in it', type: 'number', min: 0, max: SPIDER_TYPES[typeOf(o)].capture, hint: 'They come out of the level’s balls. At least one ball must be left to shoot.' }],
  create: (row, col) => ({ row: clamp(row, 1, TOP), col, webHp: 8, balls: 0 }),
  get: (o) => ({ type: typeOf(o), webHp: o.webHp ?? 8, balls: o.balls ?? 0 }), set: setSpider,
  cells: (o) => [[o.row, o.col]],
  move: (o, dr, dc) => { o.row = clamp(o.row + dr, 1, TOP); o.col = clamp(o.col + dc, 0, COLS - 1); },
  flip: (o) => { o.col = COLS - 1 - o.col; },
};

export const OBJECTS: ObjDef[] = [sliding, creeping, paddle, bird, spider, web];
export const objById = (id: string): ObjDef => OBJECTS.find((d) => d.id === id)!;
export const defOf = (list: ListId, o: Obj): ObjDef => OBJECTS.find((d) => d.list === list && d.is(o))!;
/** The cells a sliding wall's path covers, for showing it; empty for one that stands still. */
export function pathOf(o: Obj): CellRC[] {
  if (o.axis === 'creep') return [];
  const [lo, hi] = rangeOf(o);
  return lo === hi ? [] : upright(o) ? run(lo, o.col, hi - lo + o.len, false) : run(o.row, lo, hi - lo + o.len, true);
}
