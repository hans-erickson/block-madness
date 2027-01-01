// Level format and loader (DES-007).
import { paddleCells } from './paddles';
import { HEX_COLS } from './hex';
import { BIRD_KINDS, CELL, CHANNEL_DIRS, COLS, CREEP_SPEED, EXPERIMENTAL_MADNESS, MADNESS_ORDER, PAIR_MADNESS, SPIDER_TYPES, VISIBLE_ROWS, PLANE_CH, type BirdSpec, type HalfToken, type Slope, type BlockKind, type GateDir, type MadnessSpec, type Level, type PaddleSpec, type SpiderSpec, type Token, type WallSpec, type WebSpec } from './types';

export interface LevelError {
  path: string;
  message: string;
}

const KIND_BY_PREFIX: Record<string, BlockKind> = {
  b: 'bomb', u: 'push', h: 'harden', s: 'spread', c: 'chain', f: 'fire', i: 'ice', w: 'heavy', m: 'mega', r: 'rotor', l: 'flare', j: 'jar', o: 'moon',
};
const GATE_BY_TOKEN: Record<string, GateDir> = { '^': 'up', v: 'down', '<': 'left', '>': 'right', '↗': 'ne', '↖': 'nw', '↘': 'se', '↙': 'sw' };
/** Angled steel tokens (REQ-084): the solid half, lower-left, lower-right, upper-left, upper-right. */
export const ANGLED = ['◣', '◢', '◤', '◥'];

/** One half (REQ-141): `5◣` breaks, `f5◣` has an effect too; `◣` is steel, and `#f◣`, `#i◣`, `#w◣`, `#l◣`, and `U◣` are steel with an effect. */
const HALF = '([bucfiwml]?[1-9][0-9]{0,3}|#[fiwl]|U|)([◣◢◤◥])';
function halfOf(what: string, corner: string): HalfToken {
  const slope = ANGLED.indexOf(corner) as Slope;
  if (what === '') return { kind: 'steel', hp: 1, slope };
  if (what === 'U') return { kind: 'push', hp: 1, slope, steel: true };
  if (what[0] === '#') return { kind: KIND_BY_PREFIX[what[1]], hp: 1, slope, steel: true };
  return { kind: KIND_BY_PREFIX[what[0]] ?? 'std', hp: Number(what.replace(/^[a-z]/, '')), slope };
}
export const isSteelHalf = (h: { kind: BlockKind; steel?: true }): boolean => h.kind === 'steel' || !!h.steel;

/**
 * One cell token. Switch wiring (REQ-065): `S1` is a switch on channel 1; a `@1` suffix wires a gate
 * (`^@1`), well (`G@1` on, `g@1` off), rotating block (`r6@1`), or portal hub (`Pa@1`) to channel 1;
 * `D@1` / `d@1` is a closed / open door, and `K@1` a bird's cage (REQ-111). `R` is rotating steel (REQ-069), wired as `R@1`. `T` is a tunnel between the planes, and `F` the plane switch
 * (REQ-067).
 */
export function parseToken(tok: string): Token | null {
  const key = /^(.+)!([1-9])$/.exec(tok); // a key block of channel N (REQ-088)
  if (key) {
    const t = parseToken(key[1]);
    return t?.t === 'block' && t.slope === undefined && t.kind !== 'steel' && !t.steel && t.kind !== 'gem' ? { ...t, key: key[2] } : null;
  }
  // Magnets and polarity (REQ-093..REQ-095): `+5` block, `(+)` gate, `[+]` filter, `M+` magnet, `E` electromagnet.
  const pol = /^(?:\(([+-])\)|\[([+-])\]|([+-])([1-9][0-9]{0,3})|M([+-]))$/.exec(tok);
  if (pol) {
    const pole = (pol[1] ?? pol[2] ?? pol[3] ?? pol[5]) === '+' ? 1 as const : -1 as const;
    if (pol[1]) return { t: 'pickup', pole };
    if (pol[2]) return { t: 'door', ch: '', open: false, pole };
    if (pol[3]) return { t: 'block', kind: 'std', hp: Number(pol[4]), hidesSpinner: false, pole };
    return { t: 'well', pole };
  }
  // Switched: `M+@1` on, `m+@1` off, `X+@1` swaps its pole; `E@1` on, `e@1` off.
  const mag = /^([MmX])([+-])@([1-9])$/.exec(tok);
  if (mag) return { t: 'well', pole: mag[2] === '+' ? 1 : -1, ch: mag[3], ...(mag[1] === 'm' ? { off: true } : mag[1] === 'X' ? { swap: true as const } : {}) };
  const em = /^([Ee])@([1-9])$/.exec(tok);
  if (em) return { t: 'emag', ch: em[2], ...(em[1] === 'e' ? { off: true } : {}) };
  if (tok === 'E') return { t: 'emag' };
  // A two-key door (REQ-098): open only while both channels are on.
  const both = /^D@([1-9])&([1-9])$/.exec(tok);
  if (both) return both[1] === both[2] ? null : { t: 'door', ch: both[1], and: both[2], open: false };
  const lamp = /^L@([1-9])$/.exec(tok); // a spotlight on steel (REQ-101)
  if (lamp) return { t: 'block', kind: 'steel', hp: 1, hidesSpinner: false, lamp: lamp[1] };
  if (tok === 'L*') return { t: 'block', kind: 'steel', hp: 1, hidesSpinner: false, beacon: true }; // a beacon on steel (REQ-134)
  const bulb = /^B@([1-9])$/.exec(tok); // a light bulb on steel (REQ-105)
  if (bulb) return { t: 'block', kind: 'steel', hp: 1, hidesSpinner: false, lamp: bulb[1], bulb: true };
  const cage = /^K@([1-9])$/.exec(tok); // a bird's cage (REQ-111)
  if (cage) return { t: 'door', ch: cage[1], open: false, cage: true };
  const at = tok.indexOf('@');
  if (at >= 0) {
    const base = tok.slice(0, at), ch = tok.slice(at + 1);
    if (!/^[1-9]$/.test(ch)) return null;
    if (base === 'D' || base === 'd') return { t: 'door', ch, open: base === 'd' };
    if (base === 'g') return { t: 'well', ch, off: true };
    const t = parseToken(base);
    if (!t) return null;
    if (t.t === 'gate' || t.t === 'well' || t.t === 'portal' || t.t === 'channel') return { ...t, ch };
    if (t.t === 'block' && t.kind === 'rotor') return { ...t, ch };
    return null;
  }
  const sw = /^S([1-9])([tx]?)$/.exec(tok); // `t` flips back after a while, `x` burns out (REQ-089)
  if (sw) return { t: 'switch', ch: sw[1], ...(sw[2] === 't' ? { timer: true as const } : sw[2] === 'x' ? { fuse: true as const } : {}) };
  if (tok === 'T') return { t: 'tunnel' };
  if (tok === '~') return { t: 'fuseLine' }; // REQ-124
  if (tok === 'F') return { t: 'switch', ch: PLANE_CH };
  if (tok === '.') return { t: 'empty' };
  if (tok === '#') return { t: 'block', kind: 'steel', hp: 1, hidesSpinner: false };
  if (tok === '#f') return { t: 'block', kind: 'fire', hp: 1, hidesSpinner: false, steel: true }; // steel fire block (REQ-126)
  if (tok === '#i') return { t: 'block', kind: 'ice', hp: 1, hidesSpinner: false, steel: true }; // steel ice block (REQ-133)
  if (tok === '#w') return { t: 'block', kind: 'heavy', hp: 1, hidesSpinner: false, steel: true }; // steel heavy block (REQ-133)
  if (tok === '#l') return { t: 'block', kind: 'flare', hp: 1, hidesSpinner: false, steel: true }; // steel flare block (REQ-133)
  // Half blocks (REQ-141) and angled steel (REQ-084): one, or two that fill a cell.
  const half = new RegExp(`^${HALF}(?:${HALF})?$`).exec(tok);
  if (half) {
    const a = halfOf(half[1], half[2]);
    if (half[4] === undefined) return { t: 'block', hidesSpinner: false, ...a };
    const b = halfOf(half[3], half[4]);
    if (a.slope + b.slope !== 3) return null; // only opposite halves fit together
    const [host, other] = isSteelHalf(a) && !isSteelHalf(b) ? [b, a] : [a, b]; // a cell with something to break has it in front
    return { t: 'block', hidesSpinner: false, ...host, other };
  }
  if (tok === 'U') return { t: 'block', kind: 'push', hp: 1, hidesSpinner: false, steel: true }; // steel push block (REQ-050)
  if (tok === 'R') return { t: 'block', kind: 'rotor', hp: 1, hidesSpinner: false, steel: true };
  if (tok === '+') return { t: 'pickup' };
  if (tok === 'M') return { t: 'pickup', money: true }; // a bonus coin (REQ-085)
  const gem = /^\*([1-9][0-9]?)$/.exec(tok); // a gem with N HP (REQ-074)
  if (gem) return { t: 'block', kind: 'gem', hp: Number(gem[1]), hidesSpinner: false };
  if (tok === 'L-') return { t: 'laser', dir: 'h' };
  if (tok === 'L|') return { t: 'laser', dir: 'v' };
  if (tok === 'L/') return { t: 'laser', dir: 'ne' }; // hex levels only
  if (tok === 'L\\') return { t: 'laser', dir: 'nw' };
  if (tok === 'O') return { t: 'bumper' };
  if (tok === 'A') return { t: 'accel' };
  if (tok === 'G') return { t: 'well' };
  const chn = /^C(n|ne|e|se|s|sw|w|nw)(?:\/(n|ne|e|se|s|sw|w|nw))?$/.exec(tok); // a channel (REQ-104), or a splitter `Cn/e` (REQ-135)
  if (chn) {
    const dir = (CHANNEL_DIRS as readonly string[]).indexOf(chn[1]), alt = chn[2] ? (CHANNEL_DIRS as readonly string[]).indexOf(chn[2]) : -1;
    if (alt === dir) return null;
    return alt >= 0 ? { t: 'channel', dir, alt } : { t: 'channel', dir };
  }
  if (tok in GATE_BY_TOKEN) return { t: 'gate', dir: GATE_BY_TOKEN[tok] };
  let m = /^P([a-z])$/.exec(tok);
  if (m) return { t: 'portal', pair: m[1] };
  m = /^([1-9][0-9]{0,3})$/.exec(tok);
  if (m) return { t: 'block', kind: 'std', hp: Number(m[1]), hidesSpinner: false };
  m = /^p([1-9][0-9]{0,3})$/.exec(tok);
  if (m) return { t: 'block', kind: 'std', hp: Number(m[1]), hidesSpinner: true };
  m = /^U([1-9][0-9]{0,3})$/.exec(tok); // a push block that leaves a steel one behind (REQ-050)
  if (m) return { t: 'block', kind: 'push', hp: Number(m[1]), hidesSpinner: false, hidesPush: true };
  m = /^k([1-9][0-9]{0,3})$/.exec(tok); // only fast balls hurt it (REQ-090)
  if (m) return { t: 'block', kind: 'std', hp: Number(m[1]), hidesSpinner: false, tough: true };
  m = /^([buhscfiwmrljo])([1-9][0-9]{0,3})$/.exec(tok);
  if (m) return { t: 'block', kind: KIND_BY_PREFIX[m[1]], hp: Number(m[2]), hidesSpinner: false };
  return null;
}

/** One type, 'myriad' ('rotating' and 'cycle' are old names), or two different types (DES-007). */
function parseMadness(v: unknown, err: (p: string, m: string) => void): MadnessSpec {
  if (v === undefined) return 'mitosis';
  if (v === 'myriad' || v === 'rotating' || v === 'cycle') return 'myriad';
  const pair = PAIR_MADNESS as string[];
  if (typeof v === 'string' && ([...MADNESS_ORDER, ...EXPERIMENTAL_MADNESS] as string[]).includes(v)) return v as MadnessSpec;
  if (Array.isArray(v) && v.length === 2 && v[0] !== v[1] && v.every((k) => pair.includes(k)))
    return [v[0], v[1]] as MadnessSpec;
  err('madness', `must be one of ${[...MADNESS_ORDER, ...EXPERIMENTAL_MADNESS].join(', ')}, myriad, or two different of ${pair.join(', ')}`);
  return 'mitosis';
}

/**
 * A madness override from a dev URL parameter (`?level=showcase&madness=mirrorTop`, or two types joined
 * by a comma for multi-madness); null if it isn't a valid level madness.
 */
export function madnessFromParam(s: string): MadnessSpec | null {
  let bad = false;
  const parts = s.split(',').map((x) => x.trim());
  const m = parseMadness(parts.length === 1 ? parts[0] : parts, () => { bad = true; });
  return bad ? null : m;
}

/** What a hex level can't have, and what it can (block-madness/hex-madness REQ-006). */
const NOT_HEX = ['back', 'walls', 'spiders', 'webs', 'birds', 'owls', 'paddles', 'refill', 'refillBack', 'seal', 'locked', 'cross', 'rescue', 'midnight'];
const HEX_MADNESS: string[] = ['mitosis', 'mirror', 'mega'];
const hexPiece = (t: Token): boolean =>
  t.t === 'empty' || (t.t === 'laser' && t.dir !== 'v') || (t.t === 'pickup' && !t.pole && !t.money) ||
  (t.t === 'block' && ['std', 'steel', 'bomb', 'chain', 'harden'].includes(t.kind) && t.slope === undefined &&
    Object.keys(t).every((k) => ['t', 'kind', 'hp'].includes(k) || !(t as unknown as Record<string, unknown>)[k]));

const isInt = (v: unknown, min = -Infinity): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min;

/** A level, or what is wrong with it. */
export function parseLevel(json: unknown): { level: Level; errors: [] } | { level: null; errors: LevelError[] } {
  const r = readLevel(json);
  return r.level && !r.errors.length ? { level: r.level, errors: [] } : { level: null, errors: r.errors };
}

/**
 * What can be read of a level, together with its errors: a cell or object with an error is empty or left out. Only for
 * showing an unfinished level in the level editor; a level to play goes through `parseLevel`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function readLevel(json: any): { level: Level | null; errors: LevelError[] } {
  const errors: LevelError[] = [];
  const err = (path: string, message: string) => errors.push({ path, message });
  if (typeof json !== 'object' || json === null) return { level: null, errors: [{ path: '', message: 'not an object' }] };

  const id = json.id;
  if (!(isInt(id, 0) || typeof id === 'string')) err('id', 'must be an integer or string');
  const name = typeof json.name === 'string' ? json.name : (err('name', 'must be a string'), '');
  const seed = isInt(json.seed, 0) ? json.seed : (err('seed', 'must be a non-negative integer'), 0);
  const volley = isInt(json.volley, 1) ? json.volley : (err('volley', 'must be an integer ≥ 1'), 1);
  if (json.meter !== undefined && !(typeof json.meter === 'number' && json.meter >= 0.05 && json.meter <= 2)) err('meter', 'must be from 0.05 to 2');
  const bombBlast = json.bombBlast === undefined ? 5 : isInt(json.bombBlast, 1) ? json.bombBlast : (err('bombBlast', 'must be an integer ≥ 1'), 5);
  const chainDamage = json.chainDamage === undefined ? 3 : isInt(json.chainDamage, 1) ? json.chainDamage : (err('chainDamage', 'must be an integer ≥ 1'), 3);
  const madness = parseMadness(json.madness, err);
  // Moonlight lights blocks in the dark and does nothing else, so only a Midnight level may have it (REQ-102).
  if ([madness].flat().includes('moonlight') && !json.midnight) err('madness', 'moonlight needs midnight');
  const dark = json.midnight;
  if (dark !== undefined && typeof dark !== 'boolean' && dark !== 'A' && dark !== 'B') err('midnight', 'must be true, "A", or "B"');
  if ((dark === 'A' || dark === 'B') && json.back === undefined) err('midnight', 'one dark board needs two boards');
  const stars = json.stars;
  if (!stars || !isInt(stars.three, 1) || !isInt(stars.two, 1)) err('stars', 'needs integer three and two ≥ 1');
  else if (stars.three > stars.two) err('stars', 'three must be ≤ two');
  const lowestRow = json.lowestRow;
  if (!isInt(lowestRow, 1) || lowestRow >= VISIBLE_ROWS) err('lowestRow', `must be an integer 1..${VISIBLE_ROWS - 1}`);

  const parseRows = (src: unknown, name: string): Token[][] => {
    const out: Token[][] = [];
    if (!Array.isArray(src) || src.length === 0) { err(name, 'must be a non-empty array'); return out; }
    src.forEach((row: unknown, i: number) => {
      if (typeof row !== 'string') return err(`${name}[${i}]`, 'must be a string');
      const toks = row.trim().split(/\s+/);
      if (json.hex) {
        const first = typeof src[0] === 'string' ? src[0].trim().split(/\s+/).length : HEX_COLS, want = (first === HEX_COLS) === (i % 2 === 0) ? HEX_COLS : HEX_COLS - 1;
        if (toks.length !== want) err(`${name}[${i}]`, `must have ${want} tokens (rows of ${HEX_COLS} and ${HEX_COLS - 1} by turns), has ${toks.length}`);
      } else if (toks.length !== COLS) err(`${name}[${i}]`, `must have ${COLS} tokens, has ${toks.length}`);
      const parsed: Token[] = [];
      toks.forEach((tok, j) => {
        const p = parseToken(tok);
        if (!p) err(`${name}[${i}][${j}]`, `unknown token "${tok}"`);
        else if (json.hex ? !hexPiece(p) : p.t === 'laser' && (p.dir === 'ne' || p.dir === 'nw')) err(`${name}[${i}][${j}]`, `"${tok}" is not a piece of a ${json.hex ? 'hex' : 'square'} level`);
        parsed.push(p ?? { t: 'empty' });
      });
      out.push(parsed);
    });
    return out;
  };
  const rows = parseRows(json.rows, 'rows');
  if (json.hex !== undefined && json.hex !== true) err('hex', 'must be true');
  if (json.hex) {
    if (rows.length < 2) err('rows', 'a hex level needs at least two rows');
    for (const k of NOT_HEX) if (json[k] !== undefined) err(k, 'does not work in a hex level');
    for (const m of [madness].flat()) if (!HEX_MADNESS.includes(m)) err('madness', `${m} does not work in a hex level (${HEX_MADNESS.join(', ')} do)`);
  }
  // Two planes (REQ-067): `back` rows line up with `rows`; tunnels and plane switches sit in `rows`, with
  // "." behind them.
  const back = json.back === undefined ? undefined : parseRows(json.back, 'back');
  if ((Array.isArray(madness) ? madness : [madness]).includes('mirrorBack') && !back) err('madness', 'mirrorBack needs a second board');
  const both = (t: Token) => t.t === 'tunnel' || (t.t === 'switch' && t.ch === PLANE_CH);
  if (back) {
    if (back.length !== rows.length) err('back', `must have as many rows as rows (${rows.length})`);
    back.forEach((row, i) => row.forEach((t, j) => {
      if (both(t)) err(`back[${i}][${j}]`, 'tunnels and plane switches go in rows; the back plane gets one at the same cell');
      const f = rows[i]?.[j];
      if (f && both(f) && t.t !== 'empty') err(`back[${i}][${j}]`, 'must be "." behind a tunnel or plane switch');
    }));
  } else if (rows.flat().some(both)) err('rows', 'tunnels and plane switches need a back plane');
  const planesList = back ? [rows, back] : [rows];
  const all = planesList.flatMap((p) => p.flat());

  // Portals in pairs, or a switched trio: one hub with a channel and two plain ends (REQ-065).
  for (const plane of planesList) {
    const portals = new Map<string, Token[]>();
    plane.flat().forEach((t) => t.t === 'portal' && portals.set(t.pair, [...(portals.get(t.pair) ?? []), t]));
    for (const [pair, ts] of portals) {
      const hubs = ts.filter((t) => t.t === 'portal' && t.ch).length;
      if (!(ts.length === 2 && hubs === 0) && !(ts.length === 3 && hubs === 1))
        err('rows', `portal P${pair} appears ${ts.length} times with ${hubs} hubs (needs a pair, or a trio with one P${pair}@N hub)`);
    }
  }
  // Every switch channel needs a target, and every target a switch.
  const chOf = (t: Token) => ('ch' in t && t.ch && t.ch !== PLANE_CH ? t.ch : null);
  const switchChs = new Set(all.filter((t) => t.t === 'switch').map(chOf).filter((c): c is string => c !== null));
  for (const t of all) if (t.t === 'block' && t.key) switchChs.add(t.key); // key blocks act like switches (REQ-088)
  const targetChs = new Set(all.filter((t) => t.t !== 'switch').map(chOf).filter((c): c is string => c !== null));
  for (const t of all) if (t.t === 'door' && t.and) targetChs.add(t.and); // REQ-098
  for (const t of all) if (t.t === 'block' && t.lamp) targetChs.add(t.lamp); // REQ-101
  for (const wl of Array.isArray(json.walls) ? json.walls : []) if (wl && typeof wl.ch === 'string') targetChs.add(wl.ch); // REQ-087
  for (const p of Array.isArray(json.paddles) ? json.paddles : []) if (p && typeof p.ch === 'string') targetChs.add(p.ch); // REQ-097
  for (const c of switchChs) if (!targetChs.has(c)) err('rows', `switch S${c} has no targets`);
  for (const c of targetChs) if (!switchChs.has(c)) err('rows', `channel ${c} has targets but no switch S${c}`);

  if (!all.some((t) => t.t === 'block' && t.kind !== 'steel' && !t.steel)) err('rows', 'needs at least one breakable block');

  // A rotating block needs room to turn: no block above, below, or beside it. Blocks at its corners are out of its reach (REQ-059).
  for (const plane of planesList) plane.forEach((row, i) => row.forEach((t, j) => {
    if (t.t !== 'block' || t.kind !== 'rotor') return;
    for (const [di, dj] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const n = plane[i + di]?.[j + dj];
      if (n && n.t === 'block') err(`rows[${i}][${j}]`, 'a rotating block cannot be next to another block');
    }
  }));

  // Row index helper: rows[i] sits at visible row lowestRow + (rows.length - 1 - i).
  // Board B's rows show the tunnels and plane switches that `rows` has for both.
  const backAll = back?.map((row, i) => row.map((t, j) => { const f = rows[i]?.[j]; return f && both(f) ? f : t; }));
  const rowAt = (r: number, o: any): Token[] | undefined => (o.board === 'B' && backAll ? backAll : rows)[rows.length - 1 - (r - (lowestRow ?? 1))];
  // Walls, paddles, spiders, and webs may be on either board (REQ-144).
  const boardOf = (o: any, p: string): { board?: 'B' } => {
    if (o?.board !== undefined && (!back || (o.board !== 'A' && o.board !== 'B'))) err(p, 'board must be "A" or "B", on a two-board level');
    return o?.board === 'B' ? { board: 'B' } : {};
  };

  const walls: WallSpec[] = [];
  (json.walls ?? []).forEach((w: any, i: number) => {
    const n = walls.length;
    addWall(w, i);
    if (walls.length === n) return;
    Object.assign(walls[n], boardOf(w, `walls[${i}]`));
    if (w.ch === undefined) return;
    // A switched wall (REQ-087): the channel reverses it, or with `fast` trades its speed for that one.
    if (typeof w.ch !== 'string' || !/^[1-9]$/.test(w.ch)) return err(`walls[${i}]`, 'ch must be a channel "1".."9"');
    if (w.fast !== undefined && !(typeof w.fast === 'number' && w.fast >= 0)) return err(`walls[${i}]`, 'fast must be ≥ 0');
    Object.assign(walls[n], { ch: w.ch, ...(w.fast !== undefined ? { alt: w.fast } : {}) });
  });
  function addWall(w: any, i: number): void {
    const p = `walls[${i}]`;
    if (!w || !isInt(w.row, 1) || !isInt(w.col, 0) || !isInt(w.len, 1)) return void err(p, 'needs integer row ≥ 1, col and len ≥ 1');
    if (w.axis !== undefined && w.axis !== 'h' && w.axis !== 'v' && w.axis !== 'creep') return void err(p, 'axis must be "h", "v", or "creep"');
    if (w.axis === 'v') return vWall(w, p);
    if (w.axis === 'creep' && (w.dir === 'left' || w.dir === 'right')) return creepSide(w, p);
    if (w.axis === 'creep') return creepWall(w, p);
    // `range: [min, max]` (left-edge columns); an older `route` list is read as its min..max.
    const src: unknown[] = Array.isArray(w.range) ? w.range : Array.isArray(w.route) ? w.route : [w.col, w.col];
    if (!src.length || !src.every((c) => isInt(c, 0))) return void err(p, 'range must be integer columns');
    const min = Math.min(...(src as number[])), max = Math.max(...(src as number[]));
    if (w.col < min || w.col > max) return void err(p, 'col must lie within range');
    const speed = w.speed === undefined ? CELL : typeof w.speed === 'number' && w.speed >= 0 ? w.speed : (err(p, 'speed must be ≥ 0'), CELL);
    for (const c of [w.col]) { // only the start must be clear; in flight the wall turns at blocks (DES-018)
      if (!isInt(c, 0) || c + w.len > COLS) err(p, `position ${c} with len ${w.len} leaves the grid`);
      else {
        const row = rowAt(w.row, w);
        if (row) for (let k = c; k < c + w.len; k++) if (row[k] && row[k].t !== 'empty') err(p, `overlaps a cell at row ${w.row} col ${k}`);
      }
    }
    walls.push({ axis: 'h', row: w.row, col: w.col, len: w.len, min, max, speed });
  }
  /** A sideways creeping wall (REQ-066): `len` cells tall from bottom row `row` in column `col`, creeping "left" or "right". */
  function creepSide(w: any, p: string): void {
    if (w.col >= COLS) return void err(p, 'col out of range');
    if (w.row + w.len > VISIBLE_ROWS) return void err(p, `rows ${w.row}..${w.row + w.len - 1} leave the grid`);
    const speed = w.speed === undefined ? CREEP_SPEED : typeof w.speed === 'number' && w.speed >= 0 ? w.speed : (err(p, 'speed must be ≥ 0'), CREEP_SPEED);
    for (let r = w.row; r < w.row + w.len; r++) {
      const row = rowAt(r, w);
      if (row && row[w.col] && row[w.col].t !== 'empty') err(p, `overlaps a cell at row ${r} col ${w.col}`);
    }
    walls.push({ axis: 'creepX', row: w.row, col: w.col, len: w.len, min: 0, max: COLS - 1, speed, dir: w.dir === 'right' ? 1 : -1 });
  }
  /** A creeping wall (REQ-062): `len` cells wide from `col` at `row`, creeping `dir` "up" or "down". */
  function creepWall(w: any, p: string): void {
    if (w.dir !== 'up' && w.dir !== 'down') return void err(p, 'a creeping wall needs dir "up", "down", "left", or "right"');
    if (w.col + w.len > COLS) return void err(p, `position ${w.col} with len ${w.len} leaves the grid`);
    if (w.row >= VISIBLE_ROWS) return void err(p, `row must be below ${VISIBLE_ROWS}`);
    const speed = w.speed === undefined ? CREEP_SPEED : typeof w.speed === 'number' && w.speed >= 0 ? w.speed : (err(p, 'speed must be ≥ 0'), CREEP_SPEED);
    const row = rowAt(w.row, w);
    if (row) for (let k = w.col; k < w.col + w.len; k++) if (row[k] && row[k].t !== 'empty') err(p, `overlaps a cell at row ${w.row} col ${k}`);
    walls.push({ axis: 'creep', row: w.row, col: w.col, len: w.len, min: 1, max: VISIBLE_ROWS - 1, speed, dir: w.dir === 'up' ? 1 : -1 });
  }
  /** A vertical wall: `row` is its bottom row, `range` the bottom-row range (REQ-049). */
  function vWall(w: any, p: string): void {
    const src: unknown[] = Array.isArray(w.range) ? w.range : [w.row, w.row];
    if (src.length !== 2 || !src.every((r) => isInt(r, 1))) return void err(p, 'range must be two rows ≥ 1');
    const min = Math.min(...(src as number[])), max = Math.max(...(src as number[]));
    if (w.row < min || w.row > max) return void err(p, 'row must lie within range');
    if (w.col >= COLS) return void err(p, 'col out of range');
    const speed = w.speed === undefined ? CELL : typeof w.speed === 'number' && w.speed >= 0 ? w.speed : (err(p, 'speed must be ≥ 0'), CELL);
    for (let r = w.row; r < w.row + w.len; r++) {
      const row = rowAt(r, w);
      if (row && row[w.col] && row[w.col].t !== 'empty') err(p, `overlaps a cell at row ${r} col ${w.col}`);
    }
    walls.push({ axis: 'v', row: w.row, col: w.col, len: w.len, min, max, speed });
  }

  const birds: BirdSpec[] = [];
  (json.birds ?? []).forEach((b: any, i: number) => {
    const p = `birds[${i}]`;
    if (!b || !isInt(b.row, 2) || b.row >= VISIBLE_ROWS || !isInt(b.col, 0) || b.col >= COLS) return err(p, 'needs a row 2..19 and a col');
    if (b.speed !== undefined && !(typeof b.speed === 'number' && b.speed > 0)) return err(p, 'speed must be > 0');
    if (b.board !== undefined && (!back || (b.board !== 'A' && b.board !== 'B'))) return err(p, 'board must be "A" or "B", on a two-board level');
    if (b.reach !== undefined && !(typeof b.reach === 'number' && b.reach > 0 && b.reach <= 3)) return err(p, 'reach must be above 0 and at most 3 cells');
    if (b.kind !== undefined && !BIRD_KINDS.includes(b.kind)) return err(p, `kind must be one of ${BIRD_KINDS.join(', ')}`);
    if (b.caged !== undefined) {
      const src = b.board === 'B' ? back : rows, t = src?.[src.length - 1 - (b.row - (lowestRow ?? 1))]?.[b.col];
      if (b.caged !== true || t?.t !== 'door' || !t.cage) return err(p, 'a caged bird must start on a cage, K@1 to K@9');
    }
    birds.push({ row: b.row, col: b.col, dir: b.dir === 'left' ? -1 : 1, speed: b.speed ?? 4.5 * CELL, ...(b.board ? { board: b.board } : {}), ...(b.reach ? { reach: b.reach } : {}), ...(b.kind ? { kind: b.kind } : {}), ...(b.caged ? { caged: true as const } : {}) });
  });
  // Paddles (REQ-097): everything they sweep must stay empty.
  const paddles: PaddleSpec[] = [], swept = new Set<number>(), BOARD_B = 10_000;
  const DIRS = ['right', 'down', 'left', 'up'];
  (json.paddles ?? []).forEach((b: any, i: number) => {
    const p = `paddles[${i}]`, from = DIRS.indexOf(b?.from), to = DIRS.indexOf(b?.to);
    if (!b || !isInt(b.row, 1) || !isInt(b.col, 0) || !isInt(b.len, 2)) return err(p, 'needs integer row ≥ 1, col, and len ≥ 2');
    if (from < 0 || to < 0 || (from + to) % 2 === 0) return err(p, 'from and to must be directions a quarter turn apart');
    if (typeof b.ch !== 'string' || !/^[1-9]$/.test(b.ch)) return err(p, 'ch must be a channel "1".."9"');
    const spec: PaddleSpec = { row: b.row, col: b.col, len: b.len, ch: b.ch, from, turn: (from + 1) % 4 === to ? 1 : -1, ...boardOf(b, p) }, on = spec.board ? BOARD_B : 0;
    for (const [r, c] of paddleCells(spec)) {
      if (r < 1 || r >= VISIBLE_ROWS || c < 0 || c >= COLS) return err(p, 'swings off the board');
      const t = rowAt(r, b)?.[c];
      if ((t && t.t !== 'empty') || swept.has(on + r * COLS + c)) return err(p, `would hit something at row ${r} col ${c}`);
    }
    for (const [r, c] of paddleCells(spec)) swept.add(on + r * COLS + c);
    paddles.push(spec);
  });
  // Fixed objects only, so a level can always be cleared (REQ-092).
  const refill = json.refill === undefined ? undefined : parseRows([json.refill], 'refill')[0];
  const refillable = (t: Token) => t.t === 'empty' || t.t === 'bumper' || (t.t === 'gate' && !t.ch) || (t.t === 'block' && t.kind === 'steel');
  if (refill?.some((t) => !refillable(t))) err('refill', 'may hold only steel, bumpers, and gates');
  const refillBack = json.refillBack === undefined ? undefined : parseRows([json.refillBack], 'refillBack')[0];
  if (refillBack && !back) err('refillBack', 'needs a second board');
  if (refillBack?.some((t) => !refillable(t))) err('refillBack', 'may hold only steel, bumpers, and gates');

  const spiders: SpiderSpec[] = [];
  (json.spiders ?? []).forEach((s: any, i: number) => {
    const p = `spiders[${i}]`;
    if (!s || !isInt(s.atShot, 1)) return err(p, 'atShot must be an integer ≥ 1');
    if (!isInt(s.col, 0) || s.col >= COLS) return err(p, 'col out of range');
    const webHp = s.webHp === undefined ? 8 : s.webHp;
    const type = s.type === undefined ? 'standard' : s.type;
    if ('hp' in s || 'capture' in s) return err(p, 'hp and capture come from the spider type');
    if (!(type in SPIDER_TYPES)) return err(p, `unknown spider type ${type}`);
    if (!isInt(webHp, 1)) return err(p, 'webHp must be ≥ 1');
    spiders.push({ atShot: s.atShot, col: s.col, webHp, type, ...boardOf(s, p) });
  });

  // Webs already spun when the level starts (REQ-113). At least one ball is left to shoot.
  const webs: WebSpec[] = [];
  (json.webs ?? []).forEach((s: any, i: number) => {
    const p = `webs[${i}]`, type = s?.type ?? 'standard', webHp = s?.webHp ?? 8, balls = s?.balls ?? 0;
    if (!s || !isInt(s.row, 1) || s.row >= VISIBLE_ROWS || !isInt(s.col, 0) || s.col >= COLS) return err(p, 'needs a row 1..19 and a col');
    if (!(type in SPIDER_TYPES)) return err(p, `unknown spider type ${type}`);
    if (!isInt(webHp, 1)) return err(p, 'webHp must be ≥ 1');
    if (!isInt(balls, 0) || balls > SPIDER_TYPES[type as keyof typeof SPIDER_TYPES].capture) return err(p, `a ${type} spider's web holds at most ${SPIDER_TYPES[type as keyof typeof SPIDER_TYPES].capture} balls`);
    const t = rowAt(s.row, s)?.[s.col], on = boardOf(s, p);
    if ((t && t.t !== 'empty') || webs.some((q) => q.row === s.row && q.col === s.col && q.board === on.board)) return err(p, `overlaps a cell at row ${s.row} col ${s.col}`);
    webs.push({ row: s.row, col: s.col, type, webHp, balls, ...on });
  });
  if (webs.reduce((n, s) => n + s.balls, 0) >= volley && webs.length) err('webs', 'must leave at least one ball to shoot');

  // Design notes for the chapters campaign (REQ-076, DES-035): never shown to the player.
  if (json.idea !== undefined && typeof json.idea !== 'string') err('idea', 'must be a string');
  if (json.intro !== undefined && typeof json.intro !== 'boolean') err('intro', 'must be true or false');
  const waive = json.waive;
  if (waive !== undefined && (typeof waive !== 'object' || waive === null || Object.values(waive).some((v) => typeof v !== 'string' || !v)))
    err('waive', 'must map report flags to reasons');
  if (json.handStars !== undefined && (typeof json.handStars !== 'string' || !json.handStars)) err('handStars', 'must give the reason');

  return {
    level: {
      id, name, seed, volley, bombBlast, chainDamage, madness, stars: { three: stars?.three, two: stars?.two }, ...(json.meter !== undefined && json.meter !== 1 ? { meter: json.meter } : {}),
      rows, ...(json.hex === true ? { hex: true as const } : {}), lowestRow, walls, spiders, hint: typeof json.hint === 'string' ? json.hint : undefined,
      ...(webs.length ? { webs } : {}),
      ...(birds.length ? { birds } : {}), ...(paddles.length ? { paddles } : {}), ...(refill ? { refill } : {}), ...(refillBack ? { refillBack } : {}), ...(json.seal === true ? { seal: true } : {}), ...(json.locked === true ? { locked: true } : {}),
      ...(json.cross === 'side' || json.cross === 'tunnel' || json.cross === 'drop' ? { cross: json.cross } : {}),
      ...(json.rescue === 'birds' || json.rescue === 'starlings' || json.rescue === 'gulls' || json.rescue === 'bats' ? { rescue: json.rescue } : {}),
      ...(json.midnight ? { midnight: json.midnight } : {}),
      ...(json.owls === true ? { owls: true } : {}),
      ...(back ? { back } : {}),
      ...(typeof json.idea === 'string' ? { idea: json.idea } : {}),
      ...(json.intro === true ? { intro: true } : {}),
      ...(typeof json.handStars === 'string' ? { handStars: json.handStars } : {}),
      ...(waive ? { waive: waive as Record<string, string> } : {}),
    },
    errors,
  };
}

/** Parse or throw — for bundled levels that are validated by tests. */
export function loadLevel(json: unknown): Level {
  const r = parseLevel(json);
  if (!r.level) throw new Error('Invalid level: ' + r.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  return r.level;
}

/** A level set's ids must be unique: saves are keyed by them (REQ-073, DES-034). Returns the set. */
export function checkUniqueIds<T extends { id: number | string; name: string }>(levels: T[]): T[] {
  const seen = new Map<string, string>();
  for (const L of levels) {
    const k = String(L.id);
    if (seen.has(k)) throw new Error(`Duplicate level id "${k}": "${seen.get(k)}" and "${L.name}"`);
    seen.set(k, L.name);
  }
  return levels;
}
