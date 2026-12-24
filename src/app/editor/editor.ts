// The level editor (block-madness/level-editor, DES-010), from `./run.sh edit`: the state, the tools, the keys, and the
// dialogs. What can be edited, and how, comes from the catalogs in pieces.ts and objects.ts. Only the edit mode loads this
// module, so none of it is in the production build.
import './editor.css';
import { COLS, VISIBLE_ROWS } from '../../sim/types';
import { el } from '../ui/screens';
import { BoardView, type Spot } from './board';
import { Inspector, type Brush, type Host, type Tool } from './inspector';
import { likelySwitch, nextPair, portalUses, type Target } from './links';
import {
  History, MAX_ROW, NOTHING, addBoard, addObj, besideSel, boardOf, copySel, eraseSel, extent, flipSel, fromJson, getTok, inRect, isEmptySel, moveSel, newDraft, objAt,
  objsOver, paste, removeBoard, removeObjs, setTok, tidy, toJson, whyOneBoard, type Board, type Clip, type Draft, type ObjRef, type Selection,
} from './model';
import { objById, type CellRC, type Obj } from './objects';
import { Palette } from './palette';
import { describe, flipToken, pieceById, tokenOf, type Props } from './pieces';
import { problems, type Problem } from './problems';

/** Where the level lives between the editor and a play-through (and across reloads), as a level file. */
export const DRAFT_KEY = 'block-madness.editor.draft';
/** Undo steps, kept over a play-through in the same tab. */
const HISTORY_KEY = 'block-madness.editor.history';
/** Where the level came from, and what it was then. */
const ORIGIN_KEY = 'block-madness.editor.origin';

const conceptFiles = import.meta.glob<{ default: Obj }>('../../levels/preview/[0-9][0-9].json', { eager: true });
const campaignFiles = import.meta.glob<{ default: Obj }>('../../levels/campaign/[0-9][0-9][0-9].json', { eager: true });
const firstFiles = import.meta.glob<{ default: Obj }>('../../levels/[0-9][0-9].json', { eager: true });
interface OpenItem { group: string; label: string; load: () => Promise<Obj> }

/** What a drag on the board is doing. */
type Drag =
  | { kind: 'paint' | 'erase' }
  | { kind: 'rect'; r0: number; c0: number; fill: boolean }
  | { kind: 'move'; from: Spot; base: string; sel: Selection; moved: boolean; again: Selection | null }
  | null;

const KEYS: [string, string][] = [
  ['V', 'Select'], ['B', 'Paint'], ['E', 'Erase'], ['M', 'Mirror on or off'], ['/', 'Find a piece'], ['Ctrl+Z', 'Undo'], ['Ctrl+Shift+Z or Ctrl+Y', 'Redo'],
  ['Ctrl+C, Ctrl+X, Ctrl+V', 'Copy, cut, and paste (at the pointer)'], ['Ctrl+D', 'Duplicate'], ['Ctrl+A', 'Select everything'], ['F', 'Flip the selection left to right'],
  ['Arrows', 'Move the selection'], ['Delete', 'Delete the selection'], ['Escape', 'Select nothing: shows the level settings'], ['Ctrl+S', 'Save'], ['Ctrl+Enter', 'Play'], ['?', 'This help'],
];
const MOUSE: [string, string][] = [
  ['Click or drag', 'Use the tool: select, paint, or erase'], ['Drag from an empty cell', 'Select a rectangle (with Select)'], ['Shift-click', 'Add to the selection, or take from it (with Select)'],
  ['Shift-drag', 'Fill or erase a rectangle (with Paint or Erase)'], ['Right-click', 'Erase'], ['Alt-click', 'Pick up a piece and paint with it'], ['Click again', 'Reach what lies under a bird or wall'],
  ['Wheel', 'Look at the rows above the board, when there are any'],
];

export class Editor {
  private draft: Draft;
  private history = new History();
  private board: Board = 'A';
  private sel: Selection = NOTHING;
  private tool: Tool = 'select';
  private brush: Brush = { piece: 'block', props: { ...pieceById('block').defaults } };
  /** Each piece's properties as last painted. */
  private brushes = new Map<string, Props>();
  private mirror = false;
  private dark = false;
  private scroll = 0;
  private clip: Clip | null = null;
  private drag: Drag = null;
  private issues: Problem[] = [];
  private origin: { name: string; json: string } = { name: '', json: '' };
  private note = '';
  private edits = 0;

  private view: BoardView;
  private palette: Palette;
  private inspector: Inspector;
  private toolBtns = new Map<Tool, HTMLButtonElement>();
  private tabs = el('div', { class: 'ed-tabs', role: 'group', 'aria-label': 'Board' });
  private rowsBox = el('div', { class: 'ed-rows' });
  private titleEl = el('div', { class: 'ed-title', 'data-testid': 'title' });
  private issuesEl = el('section', { class: 'ed-issues', 'data-testid': 'problems', 'aria-label': 'Problems', 'aria-live': 'polite' });
  private toastEl = el('div', { class: 'ed-toast', 'data-testid': 'ed-toast', role: 'status' });
  private undoBtn: HTMLButtonElement;
  private redoBtn: HTMLButtonElement;
  private mirrorBtn: HTMLButtonElement;
  private darkBtn: HTMLButtonElement;
  private toastTimer = 0;

  constructor(root: HTMLElement) {
    this.draft = this.restore();
    const bar = (label: string, id: string, title: string, fn: () => void, cls = '') => {
      const b = el('button', { type: 'button', class: `ed-btn ${cls}`, 'data-testid': id, title }, label);
      b.addEventListener('click', fn);
      return b;
    };
    this.undoBtn = bar('Undo', 'undo', 'Undo (Ctrl+Z)', () => this.undo());
    this.redoBtn = bar('Redo', 'redo', 'Redo (Ctrl+Shift+Z)', () => this.redo());
    this.mirrorBtn = bar('Mirror', 'mirror', 'Paint and erase both halves at once (M)', () => { this.mirror = !this.mirror; this.refresh(false); });
    this.darkBtn = bar('Show dark', 'dark', 'Show the darkness as the player sees it', () => { this.dark = !this.dark; this.refresh(true); });
    const tool = (t: Tool, label: string, title: string) => { const b = bar(label, `tool-${t}`, title, () => this.setTool(t)); this.toolBtns.set(t, b); return b; };
    this.view = new BoardView({ down: (s, e) => this.down(s, e), move: (p) => this.move(p), up: () => this.up(), wheel: (n) => { if (this.scroll || extent(this.draft).high > VISIBLE_ROWS - 1) this.scrollBy(n); } });
    this.palette = new Palette((w) => this.choose(w));
    this.inspector = new Inspector(this.host());

    root.append(el('div', { class: 'editor' },
      el('header', { class: 'ed-bar' }, this.titleEl,
        el('div', { class: 'ed-set' }, bar('New', 'new', 'Start an empty level', () => this.open(newDraft(), '')), bar('Open…', 'open', 'Open a concept level, a campaign level, or a saved draft', () => void this.openDialog()),
          bar('Save…', 'save', 'Save a draft in snapshots/levels/ (Ctrl+S)', () => this.saveDialog()), bar('JSON…', 'json', 'The level as a file: copy it, or paste another', () => this.jsonDialog())),
        el('div', { class: 'ed-set' }, this.undoBtn, this.redoBtn),
        el('div', { class: 'ed-set' }, bar('Help', 'help', 'Keys and mouse (?)', () => this.helpDialog()), bar('▶ Play', 'play', 'Try the level (Ctrl+Enter)', () => this.play(), 'ed-primary'))),
      this.palette.root,
      el('main', { class: 'ed-main' },
        el('div', { class: 'ed-tools' }, el('div', { class: 'ed-set', role: 'group', 'aria-label': 'Tools' }, tool('select', 'Select', 'Select, move, and edit what is on the board (V)'), tool('paint', 'Paint', 'Paint with the piece chosen on the left (B)'), tool('erase', 'Erase', 'Erase pieces and objects (E)')),
          this.mirrorBtn, this.darkBtn, this.tabs, this.rowsBox),
        this.view.root),
      el('aside', { class: 'ed-side' }, this.inspector.root, this.issuesEl),
      this.toastEl));
    window.addEventListener('keydown', (e) => this.key(e));
    this.palette.start();
    this.refresh(true);
  }

  // State -----------------------------------------------------------------------------------------------------------------
  private restore(): Draft {
    let d = newDraft();
    try {
      const s = localStorage.getItem(DRAFT_KEY);
      if (s) d = fromJson(JSON.parse(s));
      const o = localStorage.getItem(ORIGIN_KEY);
      if (o) this.origin = JSON.parse(o);
      const h = sessionStorage.getItem(HISTORY_KEY);
      if (h) this.history.load(JSON.parse(h));
      sessionStorage.removeItem(HISTORY_KEY);
    } catch { /* nothing kept, or not readable: an empty level */ }
    return d;
  }
  /** The inspector's window on the editor. */
  private host(): Host {
    const e = this;
    return {
      get draft() { return e.draft; }, get board() { return e.board; }, get sel() { return e.sel; }, get tool() { return e.tool; }, get brush() { return e.brush; },
      edit: (tag, fn) => e.edit(fn, tag), seal: () => e.history.seal(), setBrush: (b) => { e.brush = b; if ('piece' in b) e.brushes.set(b.piece, b.props); e.refresh(false); },
      select: (t) => e.select(t), act: (what) => e.act(what), toggleBoards: () => e.toggleBoards(),
    };
  }

  /** Every change to the level goes through here: one step to undo, unless `tag` joins it to the step before. */
  private edit(fn: (d: Draft) => void, tag = ''): void {
    this.history.before(this.draft, tag);
    fn(this.draft);
    tidy(this.draft);
    this.history.settle(this.draft);
    this.changed();
  }
  private changed(): void {
    tidy(this.draft);
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(toJson(this.draft))); } catch { /* storage full or off: the level is still here */ }
    this.refresh(true);
  }

  private refresh(rebuild: boolean): void {
    const d = this.draft;
    if (!d.b) this.board = 'A';
    // A selection may outlive what it held (after an undo).
    this.sel = { cells: this.sel.cells.filter(([r, c]) => getTok(d, this.board, r, c) !== '.'), objs: this.sel.objs.filter((ref) => objAt(d, ref)) };
    if ('piece' in this.brush && pieceById(this.brush.piece).twoBoards && !d.b) this.brush = { piece: 'block', props: this.propsFor('block') };
    if (rebuild) this.issues = problems(d);
    const painting = this.tool === 'paint', b = this.brush;
    this.view.show({
      draft: d, board: this.board, sel: this.tool === 'select' ? this.sel : NOTHING, problems: this.issues, mirror: this.mirror && this.tool !== 'select', dark: this.dark && !!d.rest.midnight, scroll: this.scroll,
      ghost: !painting ? null : 'piece' in b ? { tok: tokenOf(b.piece, b.props) } : { obj: b.object }, rect: this.rect,
    }, rebuild);
    this.palette.show(painting ? ('piece' in b ? b.piece : b.object) : null, !!d.b, this.board);
    this.inspector.render();
    for (const [t, btn] of this.toolBtns) btn.setAttribute('aria-pressed', String(t === this.tool));
    this.mirrorBtn.setAttribute('aria-pressed', String(this.mirror));
    this.darkBtn.hidden = !d.rest.midnight;
    this.darkBtn.setAttribute('aria-pressed', String(this.dark));
    this.undoBtn.disabled = !this.history.canUndo;
    this.redoBtn.disabled = !this.history.canRedo;
    this.drawTitle();
    if (rebuild) this.drawIssues();
    this.drawTabs();
  }
  private rect: { r0: number; c0: number; r1: number; c1: number; fill: boolean } | null = null;

  private drawTitle(): void {
    const { name, json } = this.origin, same = JSON.stringify(toJson(this.draft)) === json;
    this.titleEl.replaceChildren(el('b', {}, String(this.draft.rest.name || 'Untitled')), el('small', { 'data-testid': 'saved' }, name ? `${same ? 'As in' : 'Changed since'} ${name}` : 'Not saved yet'));
  }
  private drawIssues(): void {
    const n = this.issues.length;
    this.issuesEl.classList.toggle('ok', !n);
    this.issuesEl.replaceChildren(el('h3', {}, n ? `${n} problem${n === 1 ? '' : 's'} to fix before playing` : 'Ready to play'), ...this.issues.map((p) => {
      if ('level' in p.at) return el('p', {}, p.text);
      const b = el('button', { type: 'button', class: 'ed-link', title: 'Show it on the board' }, p.text);
      b.addEventListener('click', () => this.select(p.at));
      return b;
    }));
  }
  private drawTabs(): void {
    const d = this.draft, { high } = extent(d), above = high - (VISIBLE_ROWS - 1);
    this.tabs.hidden = !d.b;
    this.tabs.replaceChildren(...(['A', 'B'] as const).map((b) => {
      const t = el('button', { type: 'button', class: 'ed-btn', 'data-testid': `board-${b}`, 'aria-pressed': String(this.board === b) }, `Board ${b}`);
      t.addEventListener('click', () => { this.board = b; this.sel = NOTHING; if ('object' in this.brush && this.brush.object !== 'bird' && b === 'B') this.setTool('select'); this.refresh(true); });
      return t;
    }));
    const step = (label: string, id: string, title: string, n: number, off: boolean) => { const b = el('button', { type: 'button', class: 'ed-btn', 'data-testid': id, title, 'aria-label': title }, label); b.disabled = off; b.addEventListener('click', () => this.scrollBy(n)); return b; };
    this.rowsBox.replaceChildren(el('span', {}, `Rows ${this.scroll || 1} to ${this.scroll + VISIBLE_ROWS - 1}${above > this.scroll ? `, ${above - this.scroll} more above` : ''}`),
      step('▲', 'rows-up', 'Look at the rows above the board, which come down as the game goes on', 1, this.scroll >= MAX_ROW - VISIBLE_ROWS + 1), step('▼', 'rows-down', 'Back down', -1, !this.scroll));
  }
  private scrollBy(n: number): void {
    const to = Math.max(0, Math.min(MAX_ROW - VISIBLE_ROWS + 1, this.scroll + n));
    if (to !== this.scroll) { this.scroll = to; this.refresh(true); }
  }

  // Tools -----------------------------------------------------------------------------------------------------------------
  private setTool(t: Tool): void { this.tool = t; if (t !== 'select') this.sel = NOTHING; this.history.seal(); this.refresh(false); }
  private propsFor(id: string): Props {
    const p = pieceById(id), had = this.brushes.get(id), props = { ...(had ?? p.defaults) };
    if (id === 'portal') props.pair = nextPair(this.draft, this.board);
    // Something that needs a switch starts on one that has something to work it.
    else if (!had && id !== 'switch' && p.fields.some((f) => f.key === 'ch' && f.none === undefined)) props.ch = likelySwitch(this.draft);
    return props;
  }
  private choose(w: { piece: string } | { object: string }): void {
    this.brush = 'piece' in w ? { piece: w.piece, props: this.propsFor(w.piece) } : w;
    this.setTool('paint');
  }
  private pickUp(r: number, c: number): void {
    const x = describe(getTok(this.draft, this.board, r, c));
    if (!x) { this.toast('Nothing to pick up there.'); return; }
    this.brushes.set(x.piece.id, x.props);
    this.brush = { piece: x.piece.id, props: x.props };
    this.setTool('paint');
  }
  private select(t: Target): void {
    this.tool = 'select';
    if ('cell' in t) {
      const { board, r, c } = t.cell;
      this.board = board; this.sel = { cells: [[r, c]], objs: [] };
      if (r < 1 + this.scroll || r > this.scroll + VISIBLE_ROWS - 1) this.scroll = Math.max(0, r - VISIBLE_ROWS + 1);
    } else if ('obj' in t) {
      const o = objAt(this.draft, t.obj);
      if (o) this.board = boardOf(t.obj.list, o);
      this.sel = { cells: [], objs: [t.obj] };
    } else this.sel = NOTHING;
    this.history.seal();
    this.refresh(true);
  }

  // The pointer -----------------------------------------------------------------------------------------------------------
  private down(s: Spot, e: PointerEvent): void {
    this.history.seal();
    if (e.button === 2) { this.stroke('erase', [s]); return; }
    if (e.altKey && !s.strip) { this.pickUp(s.r, s.c); return; }
    if (this.tool === 'select') { this.grab(s, e.shiftKey); return; }
    if (this.tool === 'paint' && 'object' in this.brush) { this.place(s); return; }
    if (s.strip) { if (this.tool === 'erase' && s.spider !== null) this.edit((d) => removeObjs(d, [{ list: 'spiders', i: s.spider! }])); return; }
    if (e.shiftKey) { this.drag = { kind: 'rect', r0: s.r, c0: s.c, fill: true }; this.rect = { r0: s.r, c0: s.c, r1: s.r, c1: s.c, fill: true }; this.refresh(false); return; }
    this.stroke(this.tool, [s]);
  }
  private move(path: Spot[]): void {
    const g = this.drag, to = path[path.length - 1];
    if (!g) return;
    if (g.kind === 'rect') { if (this.rect) { Object.assign(this.rect, { r1: Math.max(1, to.r), c1: to.c }); this.refresh(false); } return; }
    if (g.kind !== 'move') { this.stroke(g.kind, path); return; }
    if (!g.moved) this.history.before(this.draft);
    g.moved = true;
    this.draft = JSON.parse(g.base) as Draft;
    this.sel = moveSel(this.draft, this.board, g.sel, to.r - g.from.r, to.c - g.from.c);
    this.changed();
  }
  private up(): void {
    const g = this.drag, rect = this.rect;
    this.drag = null; this.rect = null;
    if (!g) return;
    if (g.kind === 'move') {
      if (g.moved) this.history.dropIfSame(this.draft); else if (g.again) this.sel = g.again;
    } else if (g.kind === 'rect' && rect) {
      const { r0, c0, r1, c1 } = rect;
      if (!g.fill) this.sel = inRect(this.draft, this.board, r0, c0, r1, c1);
      else {
        const cells: Spot[] = [];
        for (let r = Math.min(r0, r1); r <= Math.max(r0, r1); r++) for (let c = Math.min(c0, c1); c <= Math.max(c0, c1); c++) cells.push({ r, c, strip: false, spider: null });
        this.stroke(this.tool === 'erase' ? 'erase' : 'paint', cells);
        this.drag = null;
        this.history.dropIfSame(this.draft);
      }
    } else this.history.dropIfSame(this.draft);
    // Painting the second portal of a pair moves on to the next letter.
    if (g.kind !== 'move' && 'piece' in this.brush && this.brush.piece === 'portal' && !this.brush.props.ch && (portalUses(this.draft)[String(this.brush.props.pair)]?.length ?? 0) > 1) this.brush = { piece: 'portal', props: this.propsFor('portal') };
    this.refresh(false);
  }

  /** Paints or erases the cells, and their mirror images. A click with the eraser takes an object first. */
  private stroke(kind: 'paint' | 'erase', cells: Spot[]): void {
    const first = !this.drag, over = first && kind === 'erase' && cells.length === 1 ? this.hit(cells[0]) : null;
    if (over && 'list' in over) { this.edit((d) => removeObjs(d, [over])); return; }
    this.drag = { kind };
    const tok = kind === 'paint' && 'piece' in this.brush ? tokenOf(this.brush.piece, this.brush.props) : '.';
    this.edit((d) => {
      for (const { r, c, strip } of cells) {
        if (strip) continue;
        setTok(d, this.board, r, c, tok);
        if (this.mirror && c !== COLS - 1 - c) setTok(d, this.board, r, COLS - 1 - c, flipToken(tok));
      }
    }, `stroke${first ? ++this.edits : this.edits}`);
  }
  private place(s: Spot): void {
    if (!('object' in this.brush)) return;
    const def = objById(this.brush.object);
    if ((s.r < 1 || s.strip) && def.list !== 'spiders') return;
    let ref: ObjRef | null = null;
    this.edit((d) => { ref = addObj(d, def.list, def.create(s.r, s.c, likelySwitch(d), d.b ? this.board : null)); });
    if (ref) this.select({ obj: ref });
  }
  /** What is under the pointer: a spider in the strip, the topmost object, or a piece. */
  private hit(s: Spot): ObjRef | { cell: CellRC } | null {
    if (s.strip) return s.spider === null ? null : { list: 'spiders', i: s.spider };
    const obj = objsOver(this.draft, this.board, s.r, s.c)[0];
    return obj ?? (getTok(this.draft, this.board, s.r, s.c) !== '.' ? { cell: [s.r, s.c] } : null);
  }
  private grab(s: Spot, add: boolean): void {
    const h = this.hit(s), one = (x: NonNullable<typeof h>): Selection => ('cell' in x ? { cells: [x.cell], objs: [] } : { cells: [], objs: [x] });
    if (!h) {
      if (!add) this.sel = NOTHING;
      if (!s.strip) { this.drag = { kind: 'rect', r0: Math.max(1, s.r), c0: s.c, fill: false }; this.rect = { r0: Math.max(1, s.r), c0: s.c, r1: Math.max(1, s.r), c1: s.c, fill: false }; }
      this.refresh(false);
      return;
    }
    const has = 'cell' in h ? this.sel.cells.some(([r, c]) => r === h.cell[0] && c === h.cell[1]) : this.sel.objs.some((o) => o.list === h.list && o.i === h.i);
    if (add) {
      const { cells, objs } = this.sel, x = one(h);
      this.sel = has ? { cells: cells.filter(([r, c]) => !('cell' in h && r === h.cell[0] && c === h.cell[1])), objs: objs.filter((o) => 'cell' in h || o.list !== h.list || o.i !== h.i) } : { cells: [...cells, ...x.cells], objs: [...objs, ...x.objs] };
      this.refresh(false);
      return;
    }
    // A second click on a selected object reaches the piece under it, and one on a selected thing among several selects it alone.
    const alone = this.sel.cells.length + this.sel.objs.length === 1, under = !s.strip && !('cell' in h) && getTok(this.draft, this.board, s.r, s.c) !== '.';
    const cellSel = !s.strip && this.sel.cells.some(([r, c]) => r === s.r && c === s.c);
    const again: Selection | null = has && alone && under ? { cells: [[s.r, s.c]], objs: [] } : has && !alone ? one(h) : cellSel && !('cell' in h) ? one(h) : null;
    if (!has && !(cellSel && alone)) this.sel = one(h);
    this.drag = { kind: 'move', from: s, base: JSON.stringify(this.draft), sel: this.sel, moved: false, again };
    this.refresh(false);
  }

  // Commands --------------------------------------------------------------------------------------------------------------
  private act(what: 'flip' | 'duplicate' | 'copy' | 'cut' | 'delete' | 'brush'): void {
    const { board, sel } = this;
    if (isEmptySel(sel)) return;
    this.history.seal();
    if (what === 'copy' || what === 'cut') { this.clip = copySel(this.draft, board, sel); if (what === 'copy') this.toast('Copied. Paste with Ctrl+V.'); }
    if (what === 'cut' || what === 'delete') { this.sel = NOTHING; this.edit((d) => eraseSel(d, board, sel)); }
    if (what === 'flip') this.edit((d) => { this.sel = flipSel(d, board, sel); });
    if (what === 'brush') this.pickUp(...sel.cells[0]);
    if (what === 'duplicate') {
      const clip = copySel(this.draft, board, sel), to = besideSel(this.draft, board, sel);
      // Spiders may share a column, so a copy of only spiders stays in its place.
      if (!clip || (!to && sel.cells.length + sel.objs.filter((o) => o.list !== 'spiders').length)) { this.toast('No room beside it. Copy it, and paste it where you want it.'); return; }
      this.edit((d) => { this.sel = paste(d, board, clip, to ?? undefined); });
    }
  }
  private pasteClip(): void {
    const clip = this.clip, at = this.view.at;
    if (!clip) { this.toast('Nothing copied yet.'); return; }
    this.tool = 'select';
    this.edit((d) => { this.sel = paste(d, this.board, clip, at ? { r: at[0], c: at[1] } : undefined); });
    if (isEmptySel(this.sel)) this.toast('This board can’t have what was copied.');
  }
  private nudge(dr: number, dc: number): void {
    if (isEmptySel(this.sel)) return;
    this.edit((d) => { this.sel = moveSel(d, this.board, this.sel, dr, dc); }, 'nudge');
  }
  private undo(): void { const d = this.history.undo(this.draft); if (d) { this.draft = d; this.changed(); } }
  private redo(): void { const d = this.history.redo(this.draft); if (d) { this.draft = d; this.changed(); } }
  private toggleBoards(): void {
    if (this.draft.b) { this.edit(removeBoard); this.toast('Board B is gone. Undo brings it back.'); return; }
    const why = whyOneBoard(this.draft);
    if (why) { this.toast(why); return; }
    this.edit(addBoard);
  }

  private key(e: KeyboardEvent): void {
    const t = e.target as HTMLElement | null, mod = e.ctrlKey || e.metaKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (document.querySelector('dialog[open]')) return;
    const typing = !!t && (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'checkbox' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
    const run = (fn: () => void) => { e.preventDefault(); fn(); };
    if (mod && k === 's') return run(() => this.saveDialog());
    if (mod && k === 'Enter') return run(() => this.play());
    if (typing) { if (k === 'Escape') t!.blur(); return; }
    if (mod) {
      if (k === 'z') return run(() => (e.shiftKey ? this.redo() : this.undo()));
      if (k === 'y') return run(() => this.redo());
      if (k === 'c') return run(() => this.act('copy'));
      if (k === 'x') return run(() => this.act('cut'));
      if (k === 'v') return run(() => this.pasteClip());
      if (k === 'd') return run(() => this.act('duplicate'));
      if (k === 'a') return run(() => { this.tool = 'select'; this.sel = inRect(this.draft, this.board, 1, 0, MAX_ROW, COLS - 1); this.refresh(false); });
      return;
    }
    if (e.altKey) return;
    const MOVES: Record<string, [number, number]> = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (MOVES[k]) return isEmptySel(this.sel) ? undefined : run(() => this.nudge(...MOVES[k]));
    if (k === 'Delete' || k === 'Backspace') return run(() => this.act('delete'));
    if (k === 'Escape') return run(() => { if (this.tool === 'select') { this.sel = NOTHING; this.refresh(false); } else this.setTool('select'); });
    if (k === 'v') return this.setTool('select');
    if (k === 'b') return this.setTool('paint');
    if (k === 'e') return this.setTool('erase');
    if (k === 'm') return this.mirrorBtn.click();
    if (k === 'f') return this.act('flip');
    if (k === '/') return run(() => this.palette.focus());
    if (k === '?') return run(() => this.helpDialog());
  }

  // Files -----------------------------------------------------------------------------------------------------------------
  private open(d: Draft, name: string, note = ''): void {
    this.history.seal();
    this.sel = NOTHING; this.scroll = 0; this.board = 'A'; this.tool = 'select';
    this.history.before(this.draft);
    this.draft = d; this.note = note;
    this.setOrigin(name);
    this.changed();
    this.toast(`${name ? `Opened ${name}` : 'Started a new level'}. Undo brings the last one back.`);
  }
  private setOrigin(name: string): void {
    this.origin = { name, json: JSON.stringify(toJson(this.draft)) };
    try { localStorage.setItem(ORIGIN_KEY, JSON.stringify(this.origin)); } catch { /* only the title line needs it */ }
  }
  private play(): void {
    if (this.issues.length) { this.toast(`Fix this first: ${this.issues[0].text}`); if (!('level' in this.issues[0].at)) this.select(this.issues[0].at); return; }
    try { sessionStorage.setItem(HISTORY_KEY, JSON.stringify(this.history.dump(60))); } catch { /* too big: undo starts over */ }
    location.search = '?play';
  }

  /** A dialog over the page; `Escape` and Close leave it. */
  private dialog(title: string, id: string, ...body: Node[]): HTMLDialogElement {
    const close = el('button', { type: 'button', class: 'ed-btn', 'data-testid': 'close' }, 'Close'), d = el('dialog', { class: 'ed-dialog', 'data-testid': id, 'aria-label': title }, el('header', {}, el('h2', {}, title), close), ...body);
    close.addEventListener('click', () => d.close());
    d.addEventListener('close', () => d.remove());
    d.addEventListener('pointerdown', (e) => { if (e.target === d) d.close(); });
    document.body.append(d);
    d.showModal();
    return d;
  }
  private async openDialog(): Promise<void> {
    const items: OpenItem[] = [];
    const add = (group: string, files: Record<string, { default: Obj }>, prefix: string) => { for (const k of Object.keys(files).sort()) { const j = files[k].default; items.push({ group, label: `${prefix} ${/(\d+)\.json$/.exec(k)![1]} · ${String(j.name)}`, load: () => Promise.resolve(j) }); } };
    let names: string[] = [];
    try { const r = await fetch('/__level'); if (r.ok) names = ((await r.json()) as { drafts: string[] }).drafts; } catch { /* no dev server: no drafts */ }
    for (const f of names) {
      const m = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)-(.*)\.json$/.exec(f);
      const when = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '';
      items.push({ group: 'Saved drafts', label: m ? `Draft ${m[7]} · ${when}` : f, load: async () => { const r = await fetch(`/__level/${encodeURIComponent(f)}`); if (!r.ok) throw new Error(f); return (await r.json()) as Obj; } });
    }
    add('Concept levels', conceptFiles, 'Concept'); add('Campaign', campaignFiles, 'Level'); add('First release', firstFiles, 'First release');
    const find = el('input', { type: 'search', class: 'ed-find', placeholder: 'Find a level', 'aria-label': 'Find a level', 'data-testid': 'open-find' }), list = el('div', { class: 'ed-list' });
    const dlg = this.dialog('Open a level', 'open-dialog', find, list);
    const draw = () => {
      const words = find.value.toLowerCase().split(/\s+/).filter(Boolean), shown = items.filter((i) => words.every((w) => i.label.toLowerCase().includes(w)));
      list.replaceChildren(...['Saved drafts', 'Concept levels', 'Campaign', 'First release'].flatMap((g) => {
        const of = shown.filter((i) => i.group === g);
        return of.length ? [el('h3', {}, g), ...of.map((i) => {
          const b = el('button', { type: 'button', class: 'ed-link' }, i.label);
          b.addEventListener('click', () => void i.load().then((j) => { const { note, ...level } = j; dlg.close(); this.open(fromJson(level), i.label, typeof note === 'string' ? note : ''); }, () => this.toast('That level couldn’t be read.')));
          return b;
        })] : [];
      }), ...(shown.length ? [] : [el('p', { class: 'ed-tip' }, 'No level matches.')]));
    };
    find.addEventListener('input', draw);
    find.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); list.querySelector('button')?.click(); } });
    draw();
    find.focus();
  }
  private saveDialog(): void {
    const note = el('textarea', { rows: '4', placeholder: 'What to look at, or what is still missing (optional)', 'data-testid': 'note', id: 'ed-note' });
    note.value = this.note;
    const ok = el('button', { type: 'button', class: 'ed-btn ed-primary', 'data-testid': 'save-ok' }, 'Save draft');
    const dlg = this.dialog(`Save “${String(this.draft.rest.name || 'Untitled')}”`, 'save-dialog', el('p', { class: 'ed-tip' }, `A new file in snapshots/levels/. The level it came from isn’t changed.${this.issues.length ? ' It has problems still, which is fine for a draft.' : ''}`), el('label', { for: 'ed-note' }, 'Note'), note, ok);
    const save = async () => {
      this.note = note.value.trim();
      try {
        const r = await fetch('/__level', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...toJson(this.draft), ...(this.note ? { note: this.note } : {}) }) });
        if (!r.ok) throw new Error(String(r.status));
        const { name } = (await r.json()) as { name: string };
        dlg.close();
        this.setOrigin(name);
        this.refresh(false);
        this.toast(`Saved snapshots/levels/${name}`);
      } catch { this.toast('It wasn’t saved: that needs the server that ./run.sh edit starts.'); }
    };
    ok.addEventListener('click', () => void save());
    note.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save(); } });
    note.focus();
  }
  private jsonDialog(): void {
    const text = el('textarea', { rows: '22', spellcheck: 'false', class: 'ed-code', 'data-testid': 'json-text', 'aria-label': 'The level as JSON' }), msg = el('p', { class: 'ed-tip', 'data-testid': 'json-msg', role: 'status' }, 'Copy it, or put another level here and open it.');
    text.value = JSON.stringify(toJson(this.draft), null, 2);
    const copy = el('button', { type: 'button', class: 'ed-btn' }, 'Copy'), ok = el('button', { type: 'button', class: 'ed-btn ed-primary', 'data-testid': 'json-open' }, 'Open this text');
    const dlg = this.dialog('Level file', 'json-dialog', msg, text, el('div', { class: 'ed-set' }, copy, ok));
    copy.addEventListener('click', () => {
      text.select();
      // Without https (another computer on the network) there is only the old way.
      const done = () => { msg.textContent = 'Copied.'; };
      if (navigator.clipboard) void navigator.clipboard.writeText(text.value).then(done, () => { document.execCommand('copy'); done(); }); else { document.execCommand('copy'); done(); }
    });
    ok.addEventListener('click', () => {
      try {
        const j: unknown = JSON.parse(text.value);
        if (typeof j !== 'object' || j === null || !Array.isArray((j as Obj).rows)) throw new Error('it has no rows');
        const { note, ...level } = j as Obj, d = fromJson(level);
        problems(d);
        dlg.close();
        this.open(d, 'the pasted text', typeof note === 'string' ? note : '');
      } catch (e) { msg.textContent = `That isn’t a level: ${(e as Error).message}`; msg.classList.add('bad'); }
    });
  }
  private helpDialog(): void {
    const table = (rows: [string, string][]) => el('dl', {}, ...rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
    this.dialog('Keys and mouse', 'help-dialog', el('div', { class: 'ed-help' }, el('div', {}, el('h3', {}, 'Mouse'), table(MOUSE), el('p', { class: 'ed-tip' }, 'Spiders wait in the strip above the board, each with the number of the shot it comes at.')), el('div', {}, el('h3', {}, 'Keys'), table(KEYS))));
  }
  private toast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), 4500);
  }
}
