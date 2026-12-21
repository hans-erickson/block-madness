// The level editor's model (REQ-136, DES-073): the palette, the draft being edited, and level JSON in and out.
// DOM-free, so it can be tested; editor.ts draws it.
import { parseLevel, parseToken, type LevelError } from '../sim/level';
import { COLS, EXPERIMENTAL_MADNESS, MADNESS_ORDER, VISIBLE_ROWS } from '../sim/types';

/** What the palette's buttons need to build a token: a block's HP, a switch channel, and a portal pair. */
export interface Knobs { hp: number; ch: number; pair: string }

export interface PaletteItem {
  label: string;
  /** The token this button paints, from the knobs. */
  token: (k: Knobs) => string;
  /** Which knob changes the token: shown on the button. */
  uses?: 'hp' | 'ch' | 'pair';
}
export interface PaletteGroup { name: string; items: PaletteItem[] }

const hp = (prefix: string) => (k: Knobs) => `${prefix}${k.hp}`;
const ch = (f: (n: number) => string) => (k: Knobs) => f(k.ch);
const fixed = (t: string) => () => t;

export const PALETTE: PaletteGroup[] = [
  { name: 'Blocks', items: [
    { label: 'Block', token: hp(''), uses: 'hp' }, { label: 'Gem', token: hp('*'), uses: 'hp' }, { label: 'Fire', token: hp('f'), uses: 'hp' },
    { label: 'Ice', token: hp('i'), uses: 'hp' }, { label: 'Heavy', token: hp('w'), uses: 'hp' }, { label: 'Bomb', token: hp('b'), uses: 'hp' },
    { label: 'Spread', token: hp('s'), uses: 'hp' }, { label: 'Chain', token: hp('c'), uses: 'hp' }, { label: 'Mega', token: hp('m'), uses: 'hp' },
    { label: 'Flare', token: hp('l'), uses: 'hp' }, { label: 'Push', token: hp('u'), uses: 'hp' }, { label: 'Push, leaves steel', token: hp('U'), uses: 'hp' },
    { label: 'Harden', token: hp('h'), uses: 'hp' }, { label: 'Rotating', token: hp('r'), uses: 'hp' }, { label: 'Jar', token: hp('j'), uses: 'hp' },
    { label: 'Moon', token: hp('o'), uses: 'hp' }, { label: 'Tough', token: hp('k'), uses: 'hp' }, { label: 'Hides a spinner', token: hp('p'), uses: 'hp' },
    { label: 'Key block', token: (k) => `${k.hp}!${k.ch}`, uses: 'ch' },
  ] },
  { name: 'Steel', items: [
    { label: 'Steel', token: fixed('#') }, { label: 'Angled ◣', token: fixed('◣') }, { label: 'Angled ◢', token: fixed('◢') },
    { label: 'Angled ◤', token: fixed('◤') }, { label: 'Angled ◥', token: fixed('◥') }, { label: 'Steel fire', token: fixed('#f') },
    { label: 'Steel ice', token: fixed('#i') }, { label: 'Steel heavy', token: fixed('#w') }, { label: 'Steel flare', token: fixed('#l') },
    { label: 'Steel push', token: fixed('U') }, { label: 'Rotating steel', token: fixed('R') }, { label: 'Beacon', token: fixed('L*') },
    { label: 'Spotlight', token: ch((n) => `L@${n}`), uses: 'ch' }, { label: 'Light bulb', token: ch((n) => `B@${n}`), uses: 'ch' },
  ] },
  { name: 'Switches and doors', items: [
    { label: 'Switch', token: ch((n) => `S${n}`), uses: 'ch' }, { label: 'Timer switch', token: ch((n) => `S${n}t`), uses: 'ch' },
    { label: 'Fuse switch', token: ch((n) => `S${n}x`), uses: 'ch' }, { label: 'Door, shut', token: ch((n) => `D@${n}`), uses: 'ch' },
    { label: 'Door, open', token: ch((n) => `d@${n}`), uses: 'ch' }, { label: 'Fuse line', token: fixed('~') },
    { label: 'Gate ^', token: fixed('^') }, { label: 'Gate v', token: fixed('v') }, { label: 'Gate <', token: fixed('<') }, { label: 'Gate >', token: fixed('>') },
    { label: 'Plus doorway', token: fixed('[+]') }, { label: 'Minus doorway', token: fixed('[-]') },
  ] },
  { name: 'Field', items: [
    { label: 'Portal', token: (k) => `P${k.pair}`, uses: 'pair' }, { label: 'Plus sign', token: fixed('(+)') }, { label: 'Minus sign', token: fixed('(-)') },
    { label: 'Extra ball', token: fixed('+') }, { label: 'Coin', token: fixed('M') }, { label: 'Bumper', token: fixed('O') },
    { label: 'Accelerator', token: fixed('A') }, { label: 'Gravity well', token: fixed('G') }, { label: 'Laser —', token: fixed('L-') },
    { label: 'Laser |', token: fixed('L|') }, { label: 'Tunnel', token: fixed('T') },
    ...(['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const).map((d) => ({ label: `Channel ${d}`, token: fixed(`C${d}`) })),
  ] },
];

/** A rough kind for coloring a cell in the editor's grid. */
export type CellLook = 'empty' | 'block' | 'gem' | 'element' | 'steel' | 'door' | 'switch' | 'field' | 'bad';

export function lookOf(tok: string): CellLook {
  if (tok === '.') return 'empty';
  const t = parseToken(tok);
  if (!t) return 'bad';
  if (t.t === 'block') {
    if (t.kind === 'steel' || t.steel) return 'steel';
    if (t.kind === 'gem') return 'gem';
    return t.kind === 'std' ? 'block' : 'element';
  }
  if (t.t === 'door' || t.t === 'gate' || t.t === 'fuseLine') return 'door';
  if (t.t === 'switch') return 'switch';
  return 'field';
}

/** Everything the editor edits; `extra` keeps the fields it doesn't (paddles, walls, spiders, birds, the back board...) as they were loaded. */
export interface Draft {
  name: string;
  volley: number;
  madness: string;
  midnight: boolean;
  lowestRow: number;
  /** Top row first, as in level files; each row has COLS tokens. */
  grid: string[][];
  extra: Record<string, unknown>;
}

export const MADNESS_CHOICES: string[] = [...MADNESS_ORDER, ...EXPERIMENTAL_MADNESS, 'myriad'];

export const emptyRow = (): string[] => Array.from({ length: COLS }, () => '.');

export function newDraft(rows = 14): Draft {
  return { name: 'Untitled', volley: 12, madness: 'mitosis', midnight: false, lowestRow: VISIBLE_ROWS - rows, grid: Array.from({ length: rows }, emptyRow), extra: {} };
}

/** A level file (or a saved draft) as a draft; a row shorter than COLS is filled with empty cells. */
export function fromJson(j: Record<string, unknown>): Draft {
  const { name, volley, madness, midnight, lowestRow, rows, ...rest } = j;
  delete rest.id; delete rest.note;
  const grid = (Array.isArray(rows) ? rows : []).map((r) => {
    const t = String(r).trim().split(/\s+/).filter(Boolean);
    while (t.length < COLS) t.push('.');
    return t.slice(0, COLS);
  });
  return {
    name: typeof name === 'string' ? name : 'Untitled',
    volley: typeof volley === 'number' ? volley : 12,
    madness: typeof madness === 'string' ? madness : Array.isArray(madness) ? madness.join(',') : 'mitosis',
    midnight: midnight === true,
    lowestRow: typeof lowestRow === 'number' ? lowestRow : VISIBLE_ROWS - grid.length,
    grid: grid.length ? grid : newDraft().grid,
    extra: rest,
  };
}

/** The draft as level JSON. Stars and a seed are filled in when the draft has none, so it can be played. */
export function toJson(d: Draft): Record<string, unknown> {
  const madness = d.madness.includes(',') ? d.madness.split(',') : d.madness;
  return {
    id: 'draft', name: d.name, seed: 1, stars: { three: 6, two: 9 }, ...d.extra,
    volley: d.volley, madness, ...(d.midnight ? { midnight: true } : {}), lowestRow: d.lowestRow,
    rows: d.grid.map((r) => r.join(' ')),
  };
}

/** The level's problems, as the game would report them; empty when it can be played. */
export function check(d: Draft): LevelError[] {
  const r = parseLevel(toJson(d));
  return r.level ? [] : r.errors;
}

/**
 * Rows are added at the top while there is room under the top of the board, then at the bottom (down to row 1), and
 * removed from the top. Every painted cell keeps its board row.
 */
export function setRowCount(d: Draft, n: number): void {
  n = Math.max(1, Math.min(VISIBLE_ROWS - 1, n));
  while (d.grid.length < n) {
    if (d.lowestRow + d.grid.length < VISIBLE_ROWS) d.grid.unshift(emptyRow());
    else { d.grid.push(emptyRow()); d.lowestRow -= 1; }
  }
  while (d.grid.length > n) d.grid.shift();
}
