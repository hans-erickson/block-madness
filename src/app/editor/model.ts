// The level being edited (DES-003 of block-madness/level-editor): cells by board row, every other field of the file as it
// was loaded, and the operations on selections. DOM-free.
import { COLS, VISIBLE_ROWS } from '../../sim/types';
import { LISTS, defOf, type CellRC, type ListId, type Obj } from './objects';
import { describe, flipToken } from './pieces';

export type Board = 'A' | 'B';
/** One board's cells: board row (0 at the bottom, as in the game) → COLS tokens. */
export type Cells = Record<number, string[]>;
export interface Draft {
  a: Cells;
  /** The second board, when the level has two. */
  b: Cells | null;
  /** The rows the file had; `toJson` keeps them even when they are empty. High < low: none yet. */
  low: number;
  high: number;
  /** Everything else in the file. */
  rest: Obj;
}
export interface ObjRef { list: ListId; i: number }
export interface Selection { cells: CellRC[]; objs: ObjRef[] }
export const NOTHING: Selection = { cells: [], objs: [] };
export const isEmptySel = (s: Selection) => !s.cells.length && !s.objs.length;

/** The highest row that can hold a piece: rows above the board come down as the game goes on. */
export const MAX_ROW = 60;
const blank = (): string[] => Array.from({ length: COLS }, () => '.');
const isBlank = (row: string[] | undefined) => !row || row.every((t) => t === '.');

export function newDraft(): Draft {
  return { a: {}, b: null, low: 1, high: 0, rest: { name: 'Untitled', seed: 1, volley: 12, madness: 'mitosis', stars: { three: 6, two: 9 } } };
}

export function fromJson(json: Obj): Draft {
  const { rows, back, lowestRow, ...rest } = structuredClone(json);
  delete rest.id;
  const n = Array.isArray(rows) ? rows.length : 0, low = Number.isInteger(lowestRow) ? lowestRow : Math.max(1, VISIBLE_ROWS - n);
  const read = (src: unknown): Cells => {
    const out: Cells = {};
    if (Array.isArray(src)) src.forEach((line, i) => {
      const t = String(line).trim().split(/\s+/).filter(Boolean).slice(0, COLS);
      while (t.length < COLS) t.push('.');
      out[low + src.length - 1 - i] = t;
    });
    return out;
  };
  return { a: read(rows), b: back === undefined ? null : read(back), low, high: low + n - 1, rest };
}

/** The first and last rows of the file: what it had, and whatever is painted outside that. */
export function extent(d: Draft): { low: number; high: number } {
  let { low, high } = d;
  if (high < low) { low = Infinity; high = -Infinity; }
  for (const cells of [d.a, d.b ?? {}]) for (const k of Object.keys(cells)) {
    if (isBlank(cells[+k])) continue;
    low = Math.min(low, +k); high = Math.max(high, +k);
  }
  return high < low ? { low: VISIBLE_ROWS - 1, high: VISIBLE_ROWS - 1 } : { low, high };
}

/** The draft as a level file, playable when it has no problems. */
export function toJson(d: Draft): Obj {
  const { low, high } = extent(d);
  const lines = (cells: Cells) => { const out: string[] = []; for (let r = high; r >= low; r--) out.push((cells[r] ?? blank()).join(' ')); return out; };
  return { id: 'draft', ...structuredClone(d.rest), lowestRow: low, rows: lines(d.a), ...(d.b ? { back: lines(d.b) } : {}) };
}

// Cells -------------------------------------------------------------------------------------------------------------------
const cellsOf = (d: Draft, board: Board): Cells => (board === 'B' && d.b ? d.b : d.a);
/** Tunnels and board switches sit on both boards; the file keeps them on the first. */
const onBoth = (tok: string) => !!describe(tok)?.piece.twoBoards;

export function getTok(d: Draft, board: Board, r: number, c: number): string {
  const front = d.a[r]?.[c] ?? '.';
  return board === 'B' && d.b && !onBoth(front) ? d.b[r]?.[c] ?? '.' : front;
}
export function setTok(d: Draft, board: Board, r: number, c: number, tok: string): void {
  if (r < 1 || r > MAX_ROW || c < 0 || c >= COLS) return;
  const write = (cells: Cells, t: string) => { if (t !== '.' || cells[r]) (cells[r] ??= blank())[c] = t; };
  if (d.b && onBoth(d.a[r]?.[c] ?? '.')) write(d.a, '.'); // it leaves both boards
  if (d.b && onBoth(tok)) { write(d.a, tok); write(d.b, '.'); } else write(cellsOf(d, board), tok);
}
export function eachCell(d: Draft, fn: (tok: string, r: number, c: number, board: Board) => void): void {
  for (const board of ['A', 'B'] as const) {
    if (board === 'B' && !d.b) continue;
    const cells = cellsOf(d, board);
    for (const k of Object.keys(cells).sort((x, y) => +y - +x)) cells[+k].forEach((tok, c) => { if (tok !== '.') fn(tok, +k, c, board); });
  }
}

// Objects -----------------------------------------------------------------------------------------------------------------
export const objsOf = (d: Draft, list: ListId): Obj[] => (Array.isArray(d.rest[list]) ? d.rest[list] : []);
export const objAt = (d: Draft, ref: ObjRef): Obj | undefined => objsOf(d, ref.list)[ref.i];
export function addObj(d: Draft, list: ListId, o: Obj): ObjRef {
  if (!Array.isArray(d.rest[list])) d.rest[list] = [];
  d.rest[list].push(o);
  return { list, i: d.rest[list].length - 1 };
}
export function removeObjs(d: Draft, refs: ObjRef[]): void {
  for (const list of LISTS) {
    const gone = new Set(refs.filter((x) => x.list === list).map((x) => x.i));
    if (!gone.size) continue;
    d.rest[list] = objsOf(d, list).filter((_, i) => !gone.has(i));
    if (!d.rest[list].length) delete d.rest[list];
  }
}
/** Birds live on one board; walls and the rest on the first. */
export const boardOf = (list: ListId, o: Obj): Board => (list === 'birds' && o.board === 'B' ? 'B' : 'A');
export function eachObj(d: Draft, fn: (o: Obj, ref: ObjRef, board: Board) => void): void {
  for (const list of LISTS) objsOf(d, list).forEach((o, i) => fn(o, { list, i }, boardOf(list, o)));
}
/** The objects over a cell, the ones drawn on top first. */
export function objsOver(d: Draft, board: Board, r: number, c: number): ObjRef[] {
  const out: ObjRef[] = [];
  eachObj(d, (o, ref, b) => { if (b === board && defOf(ref.list, o).cells(o).some(([y, x]) => y === r && x === c)) out.push(ref); });
  const z: ListId[] = ['birds', 'paddles', 'webs', 'walls', 'spiders'];
  return out.sort((p, q) => z.indexOf(p.list) - z.indexOf(q.list));
}
export const isCage = (d: Draft, o: Obj): boolean => describe(getTok(d, boardOf('birds', o), o.row, o.col))?.piece.id === 'cage';
/** A bird that is no longer on a cage isn't in it. Called after every change. */
export function tidy(d: Draft): void {
  for (const o of objsOf(d, 'birds')) if (o.caged && !isCage(d, o)) delete o.caged;
}

// Selections --------------------------------------------------------------------------------------------------------------
/** Everything in a rectangle: its pieces, and the objects wholly inside. */
export function inRect(d: Draft, board: Board, r0: number, c0: number, r1: number, c1: number): Selection {
  const [lo, hi] = [Math.min(r0, r1), Math.max(r0, r1)], [left, right] = [Math.min(c0, c1), Math.max(c0, c1)], sel: Selection = { cells: [], objs: [] };
  for (let r = hi; r >= lo; r--) for (let c = left; c <= right; c++) if (getTok(d, board, r, c) !== '.') sel.cells.push([r, c]);
  eachObj(d, (o, ref, b) => {
    const cells = defOf(ref.list, o).cells(o);
    if (b === board && cells.length && cells.every(([r, c]) => r >= lo && r <= hi && c >= left && c <= right)) sel.objs.push(ref);
  });
  return sel;
}
export interface Box { low: number; high: number; left: number; right: number }
export function boundsOf(d: Draft, sel: Selection): Box | null {
  const all = [...sel.cells, ...sel.objs.flatMap((ref) => {
    const o = objAt(d, ref);
    if (!o) return [];
    const cells = defOf(ref.list, o).cells(o);
    return cells.length ? cells : [[VISIBLE_ROWS - 1, o.col] as CellRC]; // a spider: its column
  })];
  if (!all.length) return null;
  const rows = all.map((x) => x[0]), cols = all.map((x) => x[1]);
  return { low: Math.min(...rows), high: Math.max(...rows), left: Math.min(...cols), right: Math.max(...cols) };
}
export function eraseSel(d: Draft, board: Board, sel: Selection): void {
  for (const [r, c] of sel.cells) setTok(d, board, r, c, '.');
  removeObjs(d, sel.objs);
}
/** Moves a selection, as far as the board lets it; returns it in its new place. */
export function moveSel(d: Draft, board: Board, sel: Selection, dr: number, dc: number): Selection {
  const box = boundsOf(d, sel);
  if (!box) return sel;
  dr = Math.max(1 - box.low, Math.min(MAX_ROW - box.high, dr));
  dc = Math.max(-box.left, Math.min(COLS - 1 - box.right, dc));
  if (!dr && !dc) return sel;
  const lifted = sel.cells.map(([r, c]) => [r, c, getTok(d, board, r, c)] as const);
  for (const [r, c] of lifted) setTok(d, board, r, c, '.');
  for (const [r, c, tok] of lifted) setTok(d, board, r + dr, c + dc, tok);
  for (const ref of sel.objs) { const o = objAt(d, ref); if (o) defOf(ref.list, o).move(o, dr, dc); }
  return { cells: lifted.map(([r, c]) => [r + dr, c + dc]), objs: sel.objs };
}
/** Swaps the left and right of a selection, in its own width. */
export function flipSel(d: Draft, board: Board, sel: Selection): Selection {
  const box = boundsOf(d, sel);
  if (!box) return sel;
  const over = (c: number) => box.left + box.right - c;
  const lifted = sel.cells.map(([r, c]) => [r, c, getTok(d, board, r, c)] as const);
  for (const [r, c] of lifted) setTok(d, board, r, c, '.');
  for (const [r, c, tok] of lifted) setTok(d, board, r, over(c), flipToken(tok));
  // An object flips over the board's middle; then it moves to the selection's.
  for (const ref of sel.objs) { const o = objAt(d, ref); if (o) { const def = defOf(ref.list, o); def.flip(o); def.move(o, 0, box.left + box.right - (COLS - 1)); } }
  return { cells: lifted.map(([r, c]) => [r, over(c)]), objs: sel.objs };
}

export interface Clip { box: Box; cells: { r: number; c: number; tok: string }[]; objs: { list: ListId; o: Obj }[] }
export function copySel(d: Draft, board: Board, sel: Selection): Clip | null {
  const box = boundsOf(d, sel);
  return box && { box, cells: sel.cells.map(([r, c]) => ({ r, c, tok: getTok(d, board, r, c) })), objs: sel.objs.flatMap((ref) => { const o = objAt(d, ref); return o ? [{ list: ref.list, o: structuredClone(o) }] : []; }) };
}
/** Puts a copy down with its upper-left corner at a cell, or where it was copied; returns it selected. What the level can't have is left out. */
export function paste(d: Draft, board: Board, clip: Clip, to?: { r: number; c: number }): Selection {
  const { box } = clip;
  let dr = to ? to.r - box.high : 0, dc = to ? to.c - box.left : 0;
  dr = Math.max(1 - box.low, Math.min(MAX_ROW - box.high, dr));
  dc = Math.max(-box.left, Math.min(COLS - 1 - box.right, dc));
  const sel: Selection = { cells: [], objs: [] };
  for (const { r, c, tok } of clip.cells) {
    if (onBoth(tok) && !d.b) continue;
    setTok(d, board, r + dr, c + dc, tok); sel.cells.push([r + dr, c + dc]);
  }
  for (const { list, o } of clip.objs) {
    const def = defOf(list, o), copy = structuredClone(o);
    if ((d.b && !def.twoBoards) || (board === 'B' && list !== 'birds')) continue;
    if (list === 'birds') { if (d.b) copy.board = board; else delete copy.board; }
    def.move(copy, dr, dc);
    sel.objs.push(addObj(d, list, copy));
  }
  return sel;
}
/** Where a copy of the selection fits beside it without covering anything: right, left, below, or above. */
export function besideSel(d: Draft, board: Board, sel: Selection): { r: number; c: number } | null {
  const box = boundsOf(d, sel);
  if (!box) return null;
  const w = box.right - box.left + 1, h = box.high - box.low + 1;
  for (const [r, c] of [[box.high, box.right + 1], [box.high, box.left - w], [box.low - 1, box.left], [box.high + h, box.left]]) {
    if (c < 0 || c + w > COLS || r - h + 1 < 1 || r > MAX_ROW) continue;
    const there = inRect(d, board, r, c, r - h + 1, c + w - 1);
    if (isEmptySel(there)) return { r, c };
  }
  return null;
}

// Two boards --------------------------------------------------------------------------------------------------------------
/** Why the level can't have a second board; null when it can. */
export function whyOneBoard(d: Draft): string | null {
  const has = (['spiders', 'webs', 'paddles'] as const).filter((l) => objsOf(d, l).length);
  return has.length ? `A level with two boards can’t have spiders, webs, or paddles. Remove the ${has.join(' and the ')} first.` : null;
}
export function addBoard(d: Draft): void { d.b = {}; for (const o of objsOf(d, 'birds')) o.board = 'A'; }
export function removeBoard(d: Draft): void {
  d.b = null;
  for (const cells of [d.a]) for (const row of Object.values(cells)) row.forEach((t, c) => { if (onBoth(t)) row[c] = '.'; });
  removeObjs(d, objsOf(d, 'birds').flatMap((o, i) => (o.board === 'B' ? [{ list: 'birds' as const, i }] : [])));
  for (const o of objsOf(d, 'birds')) delete o.board;
  delete d.rest.cross;
  if (d.rest.midnight === 'A' || d.rest.midnight === 'B') d.rest.midnight = true;
  const m = d.rest.madness;
  if (m === 'mirrorBack') d.rest.madness = 'mirror';
  else if (Array.isArray(m) && m.includes('mirrorBack')) d.rest.madness = m.find((k) => k !== 'mirrorBack');
}

// Undo --------------------------------------------------------------------------------------------------------------------
/** Whole drafts as text. Changes with the same tag, one after another, are one step. */
export class History {
  private past: string[] = [];
  private future: string[] = [];
  private tag = '';
  /** What could be redone before the last step, in case that step changes nothing. */
  private spare: string[] = [];
  constructor(private max = 300) {}
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
  /** Call before a change, with the draft as it is. */
  before(d: Draft, tag = ''): void {
    if (tag && tag === this.tag) return;
    this.past.push(JSON.stringify(d));
    if (this.past.length > this.max) this.past.shift();
    this.spare = this.future;
    this.future = [];
    this.tag = tag;
  }
  /** The next change starts a new step, whatever its tag. */
  seal(): void { this.tag = ''; }
  /** Forgets the step just made when it changed nothing. */
  settle(d: Draft): void {
    if (!this.past.length || this.past[this.past.length - 1] !== JSON.stringify(d)) return;
    this.past.pop();
    if (!this.future.length) this.future = this.spare;
    this.tag = '';
  }
  /** The same at the end of a drag, which is then a step of its own. */
  dropIfSame(d: Draft): void { this.settle(d); this.seal(); }
  /** The last `n` steps, to keep over a reload. */
  dump(n: number): { past: string[]; future: string[] } { return { past: this.past.slice(-n), future: this.future.slice(-n) }; }
  load(h: { past: string[]; future: string[] }): void { this.past = h.past; this.future = h.future; }
  undo(d: Draft): Draft | null { return this.step(d, this.past, this.future); }
  redo(d: Draft): Draft | null { return this.step(d, this.future, this.past); }
  private step(d: Draft, from: string[], to: string[]): Draft | null {
    const s = from.pop();
    if (s === undefined) return null;
    to.push(JSON.stringify(d));
    this.spare = [];
    this.tag = '';
    return JSON.parse(s) as Draft;
  }
}
