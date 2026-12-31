// The inspector (DES-009 of block-madness/level-editor): one panel for whatever is being edited, with that thing's own
// properties and nothing else. It is built from the catalogs; it has no code for a particular piece.
import { channelColor } from '../../sim/types';
import { el } from '../ui/screens';
import { control, type Control } from './fields';
import { linksOf, pairOptions, switchOptions, type Target, type Use } from './links';
import { boardOf, getTok, isCage, isEmptySel, objAt, setTok, type Board, type Draft, type Selection } from './model';
import { defOf, objById } from './objects';
import { GROUPS, PIECES, convert, describe, pieceById, pieceFits, setTokProp, visibleFields, withProp, type Ctx, type Field, type Option, type Props, type Value } from './pieces';
import { picture } from './pictures';
import { placeText } from './problems';
import { REFILL_TOKENS, getSetting, keptFields, refillRow, sections, setRefill, setSetting, type RefillKey } from './settings';

export type Brush = { piece: string; props: Props } | { object: string };
export type Tool = 'select' | 'paint' | 'erase';
/** What the inspector needs from the editor. */
export interface Host {
  draft: Draft; board: Board; sel: Selection; tool: Tool; brush: Brush;
  edit: (tag: string, fn: (d: Draft) => void) => void;
  /** The current field is finished: the next change is a new step to undo. */
  seal: () => void;
  setBrush: (b: Brush) => void;
  select: (t: Target) => void;
  act: (what: 'flip' | 'duplicate' | 'copy' | 'delete' | 'brush') => void;
  toggleBoards: () => void;
}
/** One thing with properties: a brush, a cell, or an object. */
interface Item { name: string; fields: Field[]; get: (key: string) => Value; set: (d: Draft, key: string, v: Value) => void }

const btn = (label: string, id: string, fn: () => void, title = '') => { const b = el('button', { type: 'button', class: 'ed-btn', 'data-testid': id, 'data-key': id, ...(title ? { title } : {}) }, label); b.addEventListener('click', fn); return b; };

export class Inspector {
  root = el('section', { class: 'ed-inspector', 'data-testid': 'inspector', 'aria-label': 'Properties' });
  private sig = '';
  private controls = new Map<string, Control>();
  private open = new Set<string>();
  private refillTok = '#';
  constructor(private host: Host) {}

  render(): void {
    const h = this.host, items = this.items();
    if (h.tool !== 'select') { if (h.tool === 'erase') this.erase(); else this.brush(items); } else if (isEmptySel(h.sel)) this.level(); else this.selection(items);
  }

  /** Rebuilds the panel only when what it shows has changed; otherwise the values are brought up to date, and typing goes on undisturbed. */
  private show(sig: string, values: Map<string, Value | undefined>, build: () => (Node | string)[]): void {
    if (sig !== this.sig) {
      this.sig = sig;
      const key = this.root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined;
      this.controls.clear();
      this.root.replaceChildren(...build());
      if (key) this.root.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
    }
    for (const [k, c] of this.controls) c.sync(values.get(k));
  }

  private ctx(onCage = false): Ctx { const d = this.host.draft; return { twoBoards: !!d.b, midnight: !!d.rest.midnight, onCage }; }
  private options(f: Field, value: Value | undefined, not?: Value): Option[] {
    if (f.type === 'switch') return switchOptions(this.host.draft).filter((o) => o.value !== not);
    if (f.type === 'pair') return pairOptions(this.host.draft, value === undefined ? undefined : String(value));
    return f.options ?? [];
  }

  private items(): Item[] {
    const h = this.host, d = h.draft;
    if (h.tool === 'erase') return [];
    if (h.tool === 'paint') {
      if ('object' in h.brush) return [];
      const { piece, props } = h.brush, p = pieceById(piece);
      return [{ name: p.name, fields: visibleFields(p.fields, props, this.ctx()), get: (k) => props[k], set: (_d, k, v) => h.setBrush({ piece, props: withProp(p, props, k, v) }) }];
    }
    const cells = h.sel.cells.map(([r, c]): Item => {
      const x = describe(getTok(d, h.board, r, c));
      if (!x) return { name: 'Unknown piece', fields: [], get: () => '', set: () => {} };
      return {
        name: x.piece.name, fields: visibleFields(x.piece.fields, x.props, this.ctx()), get: (k) => x.props[k],
        set: (nd, k, v) => setTok(nd, h.board, r, c, setTokProp(getTok(nd, h.board, r, c), k, v)),
      };
    });
    const objs = h.sel.objs.flatMap((ref): Item[] => {
      const o = objAt(d, ref);
      if (!o) return [];
      const def = defOf(ref.list, o), props = def.get(o);
      return [{ name: def.name, fields: visibleFields(def.fields(o), props, this.ctx(ref.list === 'birds' && isCage(d, o))), get: (k) => props[k], set: (nd, k, v) => def.set(objAt(nd, ref)!, k, v) }];
    });
    return [...cells, ...objs];
  }

  /** The fields of one or more items. Items that have the same field (name, type, and choices) share one control. */
  private fields(items: Item[], subject: string): { sig: string; values: Map<string, Value | undefined>; build: () => HTMLElement } {
    const shared = new Map<string, { f: Field; id: string; of: Item[] }>();
    for (const it of items) for (const f of it.fields) {
      const id = items.length === 1 ? f.key : `${f.key}|${f.type}|${f.label}|${f.options?.map((o) => o.value).join()}`;
      const had = shared.get(id);
      if (had) had.of.push(it); else shared.set(id, { f, id, of: [it] });
    }
    const values = new Map<string, Value | undefined>(), lists = new Map<string, Option[]>();
    for (const { f, id, of } of shared.values()) {
      const vs = of.map((it) => it.get(f.key));
      values.set(id, vs.every((v) => v === vs[0]) ? vs[0] : undefined);
      lists.set(id, this.options(f, values.get(id), f.not && of.length === 1 ? of[0].get(f.not) : undefined));
    }
    const sig = JSON.stringify([...shared.values()].map(({ f, id, of }) => [id, f.label, f.hint, f.unit, f.min, f.max, lists.get(id), of.length]));
    return { sig, values, build: () => el('div', { class: 'ed-fields' }, ...[...shared.values()].map(({ f, id, of }) => {
      const g = items.length > 1 && of.length < items.length ? { ...f, hint: `For the ${of.length} of ${items.length} that have it.` } : f;
      const c = control(g, lists.get(id)!, values.get(id), (v) => this.set(`${subject}:${id}`, f, id, v), () => this.host.seal());
      this.controls.set(id, c);
      return c.row;
    })) };
  }
  /** Finds the items again by their field: the panel may be older than the level. */
  private set(tag: string, f: Field, id: string, v: Value): void {
    const items = this.items(), of = items.filter((it) => it.fields.some((g) => (items.length === 1 ? g.key : `${g.key}|${g.type}|${g.label}|${g.options?.map((o) => o.value).join()}`) === id));
    if (this.host.tool === 'paint') of[0]?.set(this.host.draft, f.key, v);
    else this.host.edit(tag, (d) => { for (const it of of) it.set(d, f.key, v); });
  }

  private head(pic: HTMLElement | null, over: string, name: string, about: string): HTMLElement {
    return el('header', { class: 'ed-head' }, ...(pic ? [pic] : []), el('div', {}, el('small', { class: 'ed-over' }, over), el('h2', { 'data-testid': 'subject' }, name)), el('p', { class: 'ed-about' }, about));
  }

  private erase(): void {
    this.show('erase', new Map(), () => [this.head(null, 'Erase', 'Eraser', 'Click or drag to erase pieces. A click on a wall, bird, or other object removes it. With any tool, right-click erases too.')]);
  }

  private brush(items: Item[]): void {
    const b = this.host.brush;
    if ('object' in b) {
      const def = objById(b.object);
      const where = def.list === 'spiders' ? 'Click the column it comes down in, or the strip above the board.' : 'Click the board to place it. Its properties show here then.';
      this.show(`place ${b.object}`, new Map(), () => [this.head(picture({ obj: def.id }, 44), 'Placing', def.name, def.about), el('p', { class: 'ed-tip' }, where)]);
      return;
    }
    const p = pieceById(b.piece), fields = this.fields(items, 'brush'), tok = p.write(b.props);
    this.show(`brush ${b.piece} ${fields.sig}`, fields.values, () => [this.head(el('span', { class: 'ed-picbox' }), 'Painting', p.name, p.about), fields.build(),
      el('p', { class: 'ed-tip' }, p.id === 'portal' ? 'After the second portal of a pair, the next letter is chosen by itself.' : 'Click or drag on the board. Shift-drag fills a rectangle.')]);
    this.repaint(tok);
  }
  private repaint(tok: string): void {
    const box = this.root.querySelector<HTMLElement>('.ed-picbox');
    if (box && box.dataset.tok !== tok) { box.dataset.tok = tok; box.replaceChildren(picture({ tok }, 44)); }
  }

  private selection(items: Item[]): void {
    const h = this.host, d = h.draft, { cells, objs } = h.sel, one = items.length === 1;
    const subject = JSON.stringify(h.sel), fields = this.fields(items, subject);
    const kinds = this.kindList(cells.length);
    const actions = () => el('div', { class: 'ed-actions' },
      ...(one && cells.length ? [btn('Paint more', 'act-brush', () => h.act('brush'), 'Paint with this piece and its properties (Alt-click on the board)')] : []),
      btn('Duplicate', 'act-duplicate', () => h.act('duplicate'), 'Ctrl+D'), btn('Flip', 'act-flip', () => h.act('flip'), 'Swap left and right (F)'), btn('Copy', 'act-copy', () => h.act('copy'), 'Ctrl+C'), btn('Delete', 'act-delete', () => h.act('delete'), 'Delete'));

    if (!one) {
      const n = new Map<string, number>();
      for (const it of items) n.set(it.name, (n.get(it.name) ?? 0) + 1);
      const list = [...n].map(([name, k]) => `${k} × ${name}`).join(' · ');
      this.show(`many ${subject} ${list} ${fields.sig} ${!!d.b}`, fields.values, () => [this.head(null, 'Selected', `${items.length} things`, list), fields.build(), ...(kinds ? [kinds()] : []), actions()]);
      return;
    }
    const at: Target = cells.length ? { cell: { board: h.board, r: cells[0][0], c: cells[0][1] } } : { obj: objs[0] };
    const o = objs.length ? objAt(d, objs[0])! : null, def = o ? defOf(objs[0].list, o) : null, x = cells.length ? describe(getTok(d, h.board, ...cells[0])) : null;
    const tok = cells.length ? getTok(d, h.board, ...cells[0]) : '';
    const place = def?.list === 'spiders' ? `column ${o!.col}` : def?.id === 'paddle' ? `hinge at ${placeText(o!.row, o!.col)}` : placeText(...(cells[0] ?? def!.cells(o!)[0]));
    const where = `${place[0].toUpperCase()}${place.slice(1)}${d.b ? `, board ${h.board}` : ''}`;
    const links = linksOf(d, at), kindNow = x?.piece.id ?? '';
    this.show(`one ${subject} ${def?.id ?? kindNow} ${where} ${fields.sig} ${JSON.stringify(links)} ${!!d.b}`, fields.values, () => [
      this.head(def ? picture({ obj: def.id }, 44) : el('span', { class: 'ed-picbox' }), where, def?.name ?? x?.piece.name ?? 'Unknown piece', def?.about ?? x?.piece.about ?? 'The game doesn’t know this piece. Change it to another, or delete it.'),
      fields.build(), ...links.map((l) => this.links(l)), ...(kinds ? [kinds(kindNow)] : []), actions(),
    ]);
    if (tok) this.repaint(x ? tok : '.');
  }

  private links({ title, color, uses }: { title: string; color: string; uses: Use[] }): HTMLElement {
    const dot = el('i', { class: 'ed-dot' });
    if (color) dot.style.background = channelColor(color);
    const where = (u: Use): string => {
      if ('cell' in u.at) return `${placeText(u.at.cell.r, u.at.cell.c)}${this.host.draft.b ? `, board ${u.at.cell.board}` : ''}`;
      if ('obj' in u.at) { const o = objAt(this.host.draft, u.at.obj), c = o && defOf(u.at.obj.list, o).cells(o)[0]; return c ? `${placeText(...c)}${this.host.draft.b ? `, board ${boardOf(o)}` : ''}` : ''; }
      return '';
    };
    return el('div', { class: 'ed-links', 'data-testid': 'links' }, el('h3', {}, ...(color ? [dot] : []), title),
      ...(uses.length ? uses.map((u) => { const b = el('button', { type: 'button', class: 'ed-link' }, el('b', {}, u.name), where(u) ? ` · ${where(u)}` : ''); b.addEventListener('click', () => this.host.select(u.at)); return b; })
        : [el('p', { class: 'ed-tip' }, 'Nothing else yet.')]));
  }

  /** "Change to": another piece in the same place, keeping the properties both have. */
  private kindList(n: number): ((now?: string) => HTMLElement) | null {
    const h = this.host;
    if (!n) return null;
    return (now = '') => {
      const sel = el('select', { 'data-testid': 'change-to', id: 'ed-change', 'data-key': 'change-to' }, ...(now ? [] : [el('option', { value: '' }, 'Choose a piece')]),
        ...GROUPS.map((g) => ({ g, ps: PIECES.filter((p) => p.group === g.id && pieceFits(p, !!h.draft.b)) })).filter(({ ps }) => ps.length)
          .map(({ g, ps }) => el('optgroup', { label: g.name }, ...ps.map((p) => el('option', { value: p.id }, p.name)))));
      sel.value = now;
      sel.addEventListener('change', () => { if (sel.value) h.edit('', (d) => h.sel.cells.forEach(([r, c]) => setTok(d, h.board, r, c, convert(getTok(d, h.board, r, c), sel.value)))); });
      return el('div', { class: 'ed-field' }, el('label', { class: 'ed-label', for: 'ed-change' }, n > 1 ? 'Change all to' : 'Change to'), el('div', { class: 'ed-control' }, sel));
    };
  }

  private level(): void {
    const h = this.host, d = h.draft, secs = sections(d), kept = keptFields(d), refills = { refill: refillRow(d, 'refill'), refillBack: refillRow(d, 'refillBack') };
    const values = new Map(secs.flatMap((s) => s.fields.map((f) => [f.key, getSetting(d, f.key)] as const)));
    this.show(`level ${JSON.stringify([secs, kept, !!d.b, refills, this.refillTok])}`, values, () => [
      this.head(null, 'Nothing selected', 'Level settings', 'Click a piece or object on the board to edit it, or choose one on the left to add it.'),
      ...secs.map((s) => {
        const body = [...(s.about ? [el('p', { class: 'ed-tip' }, s.about)] : []), el('div', { class: 'ed-fields' }, ...s.fields.map((f) => {
          const c = control(f, f.options ?? [], values.get(f.key), (v) => h.edit(`level:${f.key}`, (nd) => setSetting(nd, f.key, v)), () => h.seal());
          this.controls.set(f.key, c);
          return c.row;
        })), ...(s.id === 'refill' || s.id === 'refillBack' ? [this.refill(s.id, refills[s.id])] : [])];
        if (!s.folded) return el('section', { class: 'ed-section', 'data-testid': `sec-${s.id}` }, el('h3', {}, s.title), ...body);
        const det = el('details', { class: 'ed-section', 'data-testid': `sec-${s.id}` }, el('summary', {}, s.title), ...body);
        det.open = this.open.has(s.id);
        det.addEventListener('toggle', () => { if (det.open) this.open.add(s.id); else this.open.delete(s.id); });
        return det;
      }),
      el('section', { class: 'ed-section' }, el('h3', {}, 'Boards'), el('p', { class: 'ed-tip' }, d.b ? 'Two boards, joined by tunnels. The tabs over the board switch between them.' : 'A second board lies behind the first. Tunnels take balls from one to the other.'),
        btn(d.b ? 'Remove board B' : 'Add a second board', 'boards', () => h.toggleBoards())),
      ...(kept.length ? [el('p', { class: 'ed-tip', 'data-testid': 'kept' }, `Kept as it is in the file: ${kept.join(', ')}.`)] : []),
    ]);
  }

  private refill(key: RefillKey, row: string[]): HTMLElement {
    const name = (t: string) => (t === '.' ? 'Empty' : describe(t)!.piece.id === 'angled' ? `Angled steel ${t}` : describe(t)!.piece.id === 'gate' ? `One-way gate ${t}` : describe(t)!.piece.id === 'angledGate' ? `Angled one-way gate ${t}` : describe(t)!.piece.name);
    const pics = (t: string, size: number) => (t === '.' ? el('span', { class: 'ed-none' }) : picture({ tok: t }, size));
    return el('div', { class: 'ed-refill' },
      el('div', { class: 'ed-buttons', role: 'group', 'aria-label': 'What to put in the refill row' }, ...REFILL_TOKENS.map((t) => {
        const b = el('button', { type: 'button', title: name(t), 'aria-label': name(t), 'aria-pressed': String(t === this.refillTok), 'data-key': `${key}-${t}` }, pics(t, 20));
        b.addEventListener('click', () => { this.refillTok = t; this.render(); });
        return b;
      })),
      el('div', { class: 'ed-refill-row', 'data-testid': key === 'refill' ? 'refill-row' : 'refill-row-b' }, ...row.map((t, c) => {
        const b = el('button', { type: 'button', title: `Column ${c}: ${name(t)}`, 'aria-label': `Column ${c}: ${name(t)}`, 'data-key': `${key}-c${c}` }, pics(t, 18));
        b.addEventListener('click', () => this.host.edit('', (d) => setRefill(d, key, c, t === this.refillTok ? '.' : this.refillTok)));
        return b;
      })));
  }
}
