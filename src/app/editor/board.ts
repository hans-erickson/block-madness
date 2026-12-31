// The board in the editor (DES-007 of block-madness/level-editor): the game's own drawing of the level, and over it the row
// and column numbers, the spiders by column and shot, the selection, links, problems, and whatever the pointer is doing.
import { readLevel } from '../../sim/level';
import { CELL, COLS, LAUNCH_Y, VISIBLE_ROWS, W, cellX, cellY, channelColor, type Level, type World } from '../../sim/types';
import { createWorld } from '../../sim/world';
import { Renderer } from '../render/renderer';
import { el } from '../ui/screens';
import { linksOf, type Target } from './links';
import { boardOf, getTok, objAt, objsOf, toJson, type Board, type Draft, type ObjRef, type Selection } from './model';
import { defOf, objById, pathOf, sweepOf, type CellRC } from './objects';
import { flipToken } from './pieces';
import { STILL, pieceImage } from './pictures';
import type { Problem } from './problems';

/** Where the pointer is: a cell, or the spiders' strip over the board. */
export interface Spot { r: number; c: number; strip: boolean; /** The spider under the pointer, in the strip. */ spider: number | null }
export interface BoardState {
  draft: Draft; board: Board; sel: Selection; problems: Problem[]; mirror: boolean; dark: boolean; scroll: number;
  /** What the pointer would put down: a token, an object, or nothing. */
  ghost: { tok: string } | { obj: string } | null;
  /** The rectangle being dragged. */
  rect: { r0: number; c0: number; r1: number; c1: number; fill: boolean } | null;
}
export interface BoardEvents {
  down: (s: Spot, e: PointerEvent) => void;
  /** Every spot the pointer crossed since the last event, in order. */
  move: (path: Spot[], e: PointerEvent) => void;
  up: () => void;
  wheel: (rows: number) => void;
}

/** Room for the row numbers, and for the column numbers and the spiders' strip, in the game's units. */
const LEFT = 36, NUMBERS = 24, STRIP = 46, ACCENT = '#ffcf5a', BAD = '#ff5a6e';
const TOP = NUMBERS + STRIP;
const SPIDER_FILL: Record<string, string> = { small: '#5fa8a0', standard: '#8a6fc2', large: '#5a2b90' };

export class BoardView {
  root = el('div', { class: 'ed-stage' });
  private holder = el('div', { class: 'ed-holder' });
  private canvas = el('canvas');
  private over = el('canvas', { class: 'ed-over-canvas', 'data-testid': 'board', tabindex: '-1', 'aria-label': 'The board' });
  private renderer: Renderer;
  private world: World | null = null;
  private s: BoardState | null = null;
  private k = 1;
  private hover: Spot | null = null;
  private last: Spot | null = null;
  private stale = true;
  private lastT = 0;

  constructor(private on: BoardEvents) {
    this.holder.append(el('div', { class: 'ed-game' }, this.canvas), this.over);
    this.root.append(this.holder);
    this.renderer = new Renderer(this.canvas);
    new ResizeObserver(() => this.fit()).observe(this.root);
    const o = this.over;
    o.addEventListener('contextmenu', (e) => e.preventDefault());
    o.addEventListener('pointerdown', (e) => {
      if (e.button === 1) return;
      e.preventDefault();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); // a field being typed in is finished
      o.setPointerCapture(e.pointerId);
      this.last = this.hover = this.spot(e);
      this.on.down(this.last, e);
      this.stale = true;
    });
    o.addEventListener('pointermove', (e) => {
      const s = this.spot(e), from = this.last;
      this.hover = s; this.stale = true;
      if (!from) return;
      if (s.r === from.r && s.c === from.c && s.strip === from.strip) return;
      this.last = s;
      this.on.move(line(from, s), e);
    });
    const up = () => { if (this.last) { this.last = null; this.on.up(); this.stale = true; } };
    o.addEventListener('pointerup', up);
    o.addEventListener('pointercancel', up);
    o.addEventListener('pointerleave', () => { if (!this.last) { this.hover = null; this.stale = true; } });
    o.addEventListener('wheel', (e) => { if (e.deltaY && !e.ctrlKey) this.on.wheel(e.deltaY < 0 ? 1 : -1); }, { passive: true });
    const frame = (t: number) => {
      const dt = Math.min(0.05, (t - this.lastT) / 1000);
      this.lastT = t;
      if (this.world) this.renderer.draw(this.world, STILL, dt);
      if (this.stale) { this.stale = false; this.overlay(); }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /** The cell under the pointer, for pasting there. */
  get at(): CellRC | null { return this.hover && !this.hover.strip && this.hover.r >= 1 ? [this.hover.r, this.hover.c] : null; }

  show(s: BoardState, rebuild: boolean): void {
    this.s = s;
    if (rebuild) {
      this.world = worldOf(s);
      if (this.world) this.renderer.setLevel(this.world);
    }
    this.stale = true;
  }

  private fit(): void {
    const w = this.root.clientWidth, h = this.root.clientHeight;
    if (!w || !h) return;
    this.k = Math.min(w / (W + LEFT + 6), h / (LAUNCH_Y + TOP));
    const px = (n: number) => `${Math.floor(n * this.k)}px`, dpr = Math.min(window.devicePixelRatio || 1, 3);
    Object.assign(this.holder.style, { width: px(W + LEFT), height: px(LAUNCH_Y + TOP) });
    Object.assign((this.canvas.parentElement as HTMLElement).style, { left: px(LEFT), top: px(TOP), width: px(W), height: px(LAUNCH_Y) });
    this.renderer.resize();
    this.over.width = Math.floor((W + LEFT) * this.k * dpr);
    this.over.height = Math.floor((LAUNCH_Y + TOP) * this.k * dpr);
    this.stale = true;
  }

  private spot(e: PointerEvent): Spot {
    const b = this.over.getBoundingClientRect(), x = (e.clientX - b.left) / this.k - LEFT, y = (e.clientY - b.top) / this.k - TOP;
    const c = Math.max(0, Math.min(COLS - 1, Math.floor(x / CELL))), strip = y < 0, scroll = this.s?.scroll ?? 0;
    const r = strip ? VISIBLE_ROWS - 1 + scroll : VISIBLE_ROWS - 1 - Math.floor(y / CELL) + scroll;
    let spider: number | null = null;
    if (strip && this.s && y >= -TOP && y < -NUMBERS) {
      const here = this.spidersAt(c);
      if (here.length) spider = here[Math.min(here.length - 1, Math.floor(((x - c * CELL) / CELL) * here.length))].i;
    }
    return { r, c, strip, spider };
  }
  private spidersAt(c: number): { i: number; shot: number }[] {
    return objsOf(this.s!.draft, 'spiders').map((o, i) => ({ i, shot: o.atShot as number, col: o.col as number, board: boardOf(o) })).filter((o) => o.col === c && o.board === this.s!.board).sort((a, b) => a.shot - b.shot);
  }

  // The overlay ---------------------------------------------------------------------------------------------------------
  private overlay(): void {
    const s = this.s, g = this.over.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.over.width, this.over.height);
    if (!s) return;
    const dpr = this.over.width / ((W + LEFT) * this.k), z = this.k * dpr, d = s.draft, hv = this.hover;
    g.setTransform(z, 0, 0, z, LEFT * z, TOP * z);
    const y = (r: number) => cellY(r - s.scroll), seen = (r: number) => r - s.scroll >= 0 && r - s.scroll < VISIBLE_ROWS;
    const box = (r: number, c: number, color: string, width = 3, pad = 1.5) => { if (!seen(r)) return; g.strokeStyle = color; g.lineWidth = width; g.strokeRect(cellX(c) + pad, y(r) + pad, CELL - 2 * pad, CELL - 2 * pad); };
    const shade = (r: number, c: number, color: string) => { if (seen(r)) { g.fillStyle = color; g.fillRect(cellX(c), y(r), CELL, CELL); } };
    /** One outline around cells that lie together. */
    const outline = (cells: CellRC[], color: string, width = 3.5) => {
      const has = new Set(cells.map(([r, c]) => `${r},${c}`));
      g.strokeStyle = color; g.lineWidth = width; g.beginPath();
      for (const [r, c] of cells) {
        if (!seen(r)) continue;
        const x0 = cellX(c), y0 = y(r), x1 = x0 + CELL, y1 = y0 + CELL;
        if (!has.has(`${r + 1},${c}`)) { g.moveTo(x0, y0); g.lineTo(x1, y0); }
        if (!has.has(`${r - 1},${c}`)) { g.moveTo(x0, y1); g.lineTo(x1, y1); }
        if (!has.has(`${r},${c - 1}`)) { g.moveTo(x0, y0); g.lineTo(x0, y1); }
        if (!has.has(`${r},${c + 1}`)) { g.moveTo(x1, y0); g.lineTo(x1, y1); }
      }
      g.stroke();
    };

    // Row and column numbers; the pointer's are bright.
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let c = 0; c < COLS; c++) { g.fillStyle = hv?.c === c ? ACCENT : '#8a90b5'; g.font = `600 17px system-ui, sans-serif`; g.fillText(String(c), cellX(c) + CELL / 2, -NUMBERS / 2); }
    g.textAlign = 'right';
    for (let i = 0; i < VISIBLE_ROWS; i++) {
      const r = i + s.scroll;
      g.fillStyle = hv && !hv.strip && hv.r === r ? ACCENT : r < 1 ? '#7a3548' : '#8a90b5';
      g.fillText(String(r), -8, y(r) + CELL / 2 + 1);
    }
    if (s.scroll) {
      g.fillStyle = 'rgba(255,207,90,.8)'; g.fillRect(0, y(VISIBLE_ROWS - 1) - 2, W, 3);
      // The game draws the red line and the launcher at the bottom of any view.
      g.fillStyle = '#10142a'; g.fillRect(0, cellY(-1), W, 2 * CELL);
      g.fillStyle = '#c9cdea'; g.textAlign = 'center'; g.font = '500 20px system-ui, sans-serif'; g.fillText(`Scrolled up by ${s.scroll}. The red line is really ${s.scroll} row${s.scroll === 1 ? '' : 's'} lower.`, W / 2, cellY(-2) + 4);
    }
    if (s.mirror) { g.strokeStyle = 'rgba(107,200,255,.55)'; g.lineWidth = 2; g.setLineDash([8, 8]); g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, cellY(0)); g.stroke(); g.setLineDash([]); }

    // The spiders' strip.
    if (!d.b) {
      g.fillStyle = 'rgba(255,255,255,.045)'; g.fillRect(0, -TOP, W, STRIP);
      for (let c = 0; c < COLS; c++) {
        const here = this.spidersAt(c), w = CELL / Math.max(1, here.length);
        here.forEach(({ i, shot }, n) => {
          const o = objsOf(d, 'spiders')[i], x = cellX(c) + w * (n + 0.5), yy = -TOP + STRIP / 2, on = s.sel.objs.some((q) => q.list === 'spiders' && q.i === i);
          const size = o.type === 'small' ? 10 : o.type === 'large' ? 16 : 13, rad = Math.min(w / 2 - 1, size);
          if (here.length === 1) {
            g.strokeStyle = '#cbb8ee'; g.lineWidth = 2; g.beginPath();
            for (const a of [-0.7, -0.25, 0.25, 0.7]) for (const side of [-1, 1]) { g.moveTo(x, yy); g.lineTo(x + side * Math.cos(a) * (rad + 6), yy + Math.sin(a) * (rad + 8)); }
            g.stroke();
          }
          g.fillStyle = SPIDER_FILL[o.type ?? 'standard'] ?? '#8a6fc2'; g.beginPath(); g.arc(x, yy, rad, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = `700 ${here.length > 1 ? 13 : 15}px system-ui, sans-serif`; g.fillText(String(shot), x, yy + 1);
          if (on) { g.strokeStyle = ACCENT; g.lineWidth = 3; g.strokeRect(cellX(c) + w * n + 1, -TOP + 1.5, w - 2, STRIP - 3); }
          if (s.problems.some((p) => 'obj' in p.at && p.at.obj.list === 'spiders' && p.at.obj.i === i)) { g.strokeStyle = BAD; g.lineWidth = 2; g.strokeRect(cellX(c) + w * n + 3, -TOP + 4, w - 6, STRIP - 8); }
        });
      }
      g.textAlign = 'right'; g.fillStyle = '#8a90b5'; g.font = '600 13px system-ui, sans-serif'; g.fillText('Shot', -4, -TOP + STRIP / 2);
    }

    const objCells = (ref: ObjRef): CellRC[] => { const o = objAt(d, ref); return o && (!d.b || boardOf(o) === s.board) ? defOf(ref.list, o).cells(o) : []; };
    // Problems: a red frame and a mark. An object the game won't show (since it is in the way of something) still has its frame.
    for (const p of s.problems) {
      const cells = 'cell' in p.at ? (p.at.cell.board === s.board ? [[p.at.cell.r, p.at.cell.c] as CellRC] : []) : 'obj' in p.at ? objCells(p.at.obj) : [];
      if (!cells.length) continue;
      g.setLineDash([7, 5]); outline(cells, BAD); g.setLineDash([]);
      const [r, c] = cells[0];
      if (seen(r)) { g.fillStyle = BAD; g.beginPath(); g.arc(cellX(c) + 9, y(r) + 9, 9, 0, Math.PI * 2); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '800 14px system-ui, sans-serif'; g.fillText('!', cellX(c) + 9, y(r) + 10); }
    }

    // The selection: its links, the path of a wall, the sweep of a paddle, and its outline.
    const { cells, objs } = s.sel;
    if (cells.length + objs.length === 1) {
      const at: Target = cells.length ? { cell: { board: s.board, r: cells[0][0], c: cells[0][1] } } : { obj: objs[0] };
      const mid = (list: CellRC[]): [number, number] => [list.reduce((n, x) => n + cellX(x[1]) + CELL / 2, 0) / list.length, list.reduce((n, x) => n + y(x[0]) + CELL / 2, 0) / list.length];
      const me = mid(cells.length ? cells : objCells(objs[0]).length ? objCells(objs[0]) : [[VISIBLE_ROWS - 1, 0]]);
      for (const l of linksOf(d, at)) for (const u of l.uses) {
        const to = 'cell' in u.at ? (u.at.cell.board === s.board ? [[u.at.cell.r, u.at.cell.c] as CellRC] : []) : 'obj' in u.at ? objCells(u.at.obj) : [];
        if (!to.length || !to.some(([r]) => seen(r))) continue;
        const color = l.color ? channelColor(l.color) : '#8fe3ff', [x1, y1] = mid(to);
        g.globalAlpha = 0.5; g.strokeStyle = color; g.lineWidth = 2.5; g.setLineDash([4, 7]); g.beginPath(); g.moveTo(...me); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
        outline(to, color, 3);
      }
      const o = objs.length ? objAt(d, objs[0]) : null;
      if (o && objs[0].list === 'walls') { for (const [r, c] of pathOf(o)) shade(r, c, 'rgba(255,207,90,.13)'); g.setLineDash([6, 6]); outline(pathOf(o), 'rgba(255,207,90,.6)', 2); g.setLineDash([]); }
      if (o && objs[0].list === 'paddles') for (const [r, c] of sweepOf(o)) shade(r, c, 'rgba(255,207,90,.13)');
    }
    for (const [r, c] of cells) shade(r, c, 'rgba(255,207,90,.12)');
    outline(cells, ACCENT);
    for (const ref of objs) outline(objCells(ref), ACCENT);

    if (s.rect) {
      const { r0, c0, r1, c1, fill } = s.rect, x0 = cellX(Math.min(c0, c1)), top = y(Math.max(r0, r1)), w = (Math.abs(c1 - c0) + 1) * CELL, h = (Math.abs(r1 - r0) + 1) * CELL;
      g.fillStyle = fill ? 'rgba(107,200,255,.25)' : 'rgba(255,207,90,.12)'; g.fillRect(x0, top, w, h);
      g.strokeStyle = fill ? '#6bc8ff' : ACCENT; g.lineWidth = 2; g.setLineDash([6, 4]); g.strokeRect(x0, top, w, h); g.setLineDash([]);
    } else if (hv && (hv.strip ? s.ghost && 'obj' in s.ghost && s.ghost.obj === 'spider' : hv.r >= 1)) {
      // What a click would put down, and its mirror image.
      const ghost = (r: number, c: number, tok: string) => { if (seen(r) && tok !== '.') { g.globalAlpha = 0.55; g.drawImage(pieceImage(tok), cellX(c), y(r), CELL, CELL); g.globalAlpha = 1; } };
      if (s.ghost && 'tok' in s.ghost && !this.last) {
        ghost(hv.r, hv.c, s.ghost.tok);
        if (s.mirror && hv.c !== COLS - 1 - hv.c) { ghost(hv.r, COLS - 1 - hv.c, flipToken(s.ghost.tok)); box(hv.r, COLS - 1 - hv.c, 'rgba(107,200,255,.8)', 2); }
      }
      if (s.ghost && 'obj' in s.ghost) {
        const def = objById(s.ghost.obj), put = def.cells(def.create(hv.r, hv.c, '1'));
        if (put.length) outline(put, '#6bc8ff', 3); else { g.fillStyle = 'rgba(107,200,255,.18)'; g.fillRect(cellX(hv.c), -TOP, CELL, STRIP + NUMBERS + CELL); }
      } else box(hv.r, hv.c, 'rgba(255,255,255,.7)', 2);
    }
    this.over.style.cursor = s.ghost ? 'crosshair' : 'default';
    // Tokens the game doesn't know aren't drawn by it.
    for (let r = 1 + s.scroll; r < VISIBLE_ROWS + s.scroll; r++) for (let c = 0; c < COLS; c++) {
      const tok = getTok(d, s.board, r, c);
      if (s.problems.some((p) => 'cell' in p.at && p.at.cell.r === r && p.at.cell.c === c) && /know/.test(s.problems.find((p) => 'cell' in p.at && p.at.cell.r === r && p.at.cell.c === c)!.text)) { shade(r, c, '#5a1420'); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '800 26px system-ui, sans-serif'; g.fillText('?', cellX(c) + CELL / 2, y(r) + CELL / 2); g.font = '600 9px system-ui'; g.fillText(tok, cellX(c) + CELL / 2, y(r) + CELL - 6); }
    }
  }
}

/** The spots on a straight line from one to another, without the first. */
function line(a: Spot, b: Spot): Spot[] {
  const n = Math.max(Math.abs(b.r - a.r), Math.abs(b.c - a.c));
  if (!n) return [b];
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? b : { r: Math.round(a.r + ((b.r - a.r) * (i + 1)) / n), c: Math.round(a.c + ((b.c - a.c) * (i + 1)) / n), strip: false, spider: null }));
}

/** The level as the game would set it up, as far as it can be read; spiders are left to the strip. */
function worldOf(s: BoardState): World | null {
  try {
    let { level } = readLevel(toJson(s.draft));
    if (!level) return null;
    level = { ...level, spiders: [], ...(s.dark ? {} : { midnight: false }) };
    if (s.scroll) level = shifted(level, s.scroll);
    const w = createWorld(level);
    if (w.back) w.flipped = s.board === 'B';
    // Cells keep their ID while other pieces come and go, so that turning pieces don't swing around on every edit.
    const ids = new Map<number, number>();
    [w.grid, w.back?.grid ?? []].forEach((grid, p) => grid.forEach((row, r) => row.forEach((cell, c) => { if (cell) { const id = 10000 * (p + 1) + r * COLS + c; ids.set(cell.id, id); cell.id = id; } })));
    for (const b of w.birds ?? []) if (b.cage !== undefined) b.cage = ids.get(b.cage);
    return w;
  } catch { return null; }
}
/** The level `k` rows lower, to look at the rows waiting above the board. */
function shifted(L: Level, k: number): Level {
  const down = <T extends { row: number }>(list: T[] | undefined): T[] => (list ?? []).map((o) => ({ ...o, row: o.row - k })), inside = (o: { row: number }) => o.row >= 0;
  const low = L.lowestRow - k, drop = Math.max(0, -low), cut = <T>(rows: T[]) => rows.slice(0, Math.max(0, rows.length - drop));
  return {
    ...L, lowestRow: Math.max(0, low), rows: cut(L.rows), ...(L.back ? { back: cut(L.back) } : {}),
    walls: down(L.walls), webs: down(L.webs).filter(inside), birds: down(L.birds).filter(inside), paddles: down(L.paddles).filter(inside),
  };
}
