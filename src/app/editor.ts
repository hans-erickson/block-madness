// The level editor (REQ-136, DES-073), from `./run.sh edit`: paint a level on the grid, try it, and save it as a
// draft in snapshots/levels/. Only the edit mode loads this module, so it is not part of the production build.
import { parseToken } from '../sim/level';
import { COLS, VISIBLE_ROWS } from '../sim/types';
import {
  MADNESS_CHOICES, PALETTE, check, fromJson, lookOf, newDraft, setRowCount, toJson, type Draft, type Knobs, type PaletteItem,
} from './editor-model';
import { el } from './ui/screens';

/** Where the draft lives between the editor and a play-through (and across reloads). */
export const DRAFT_KEY = 'block-madness.editor.draft';

const previewFiles = import.meta.glob<{ default: Record<string, unknown> }>('../levels/preview/[0-9][0-9].json', { eager: true });

export class Editor {
  private draft: Draft;
  private knobs: Knobs = { hp: 5, ch: 1, pair: 'a' };
  private token = '5';
  private history: string[][][] = [];
  private painting: 'paint' | 'erase' | null = null;
  private gridEl = el('div', { class: 'ed-grid', 'data-testid': 'ed-grid' });
  private errorsEl = el('div', { class: 'ed-errors', 'data-testid': 'ed-errors' });
  private keptEl = el('div', { class: 'ed-kept' });
  private toastEl = el('div', { class: 'ed-toast', 'data-testid': 'ed-toast' });
  private currentEl = el('span', { class: 'ed-current', 'data-testid': 'ed-current' });
  private paletteEl = el('div', { class: 'ed-palette' });
  private fields: Record<string, HTMLInputElement | HTMLSelectElement> = {};
  private noteEl = el('textarea', { class: 'ed-note', rows: '3', placeholder: 'A note to save with the draft (optional)', 'data-testid': 'ed-note' });
  private loadEl = el('select', { 'data-testid': 'ed-load' });

  constructor(root: HTMLElement) {
    let saved: Draft | null = null;
    try { const s = localStorage.getItem(DRAFT_KEY); if (s) saved = fromJson(JSON.parse(s)); } catch { /* none */ }
    this.draft = saved ?? newDraft();
    root.append(this.build());
    window.addEventListener('pointerup', () => { this.painting = null; });
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); this.undo(); }
    });
    this.refresh();
    void this.listDrafts();
  }

  private build(): HTMLElement {
    const f = this.fields;
    f.name = el('input', { type: 'text', 'data-testid': 'ed-name' });
    f.volley = el('input', { type: 'number', min: '1', max: '99', 'data-testid': 'ed-volley' });
    f.madness = el('select', { 'data-testid': 'ed-madness' }, ...MADNESS_CHOICES.map((m) => el('option', { value: m }, m)));
    f.midnight = el('input', { type: 'checkbox', 'data-testid': 'ed-midnight' });
    f.rows = el('input', { type: 'number', min: '1', max: String(VISIBLE_ROWS - 1), 'data-testid': 'ed-rows' });
    f.lowestRow = el('input', { type: 'number', min: '1', max: String(VISIBLE_ROWS - 1), 'data-testid': 'ed-lowest' });
    f.hp = el('input', { type: 'number', min: '1', max: '999', value: String(this.knobs.hp), 'data-testid': 'ed-hp' });
    f.ch = el('input', { type: 'number', min: '1', max: '9', value: String(this.knobs.ch), 'data-testid': 'ed-ch' });
    f.pair = el('input', { type: 'text', maxlength: '1', value: this.knobs.pair, size: '2', 'data-testid': 'ed-pair' });
    const custom = el('input', { type: 'text', placeholder: 'any token, e.g. Cn/e', size: '10', 'data-testid': 'ed-custom' });

    f.name.addEventListener('input', () => { this.draft.name = f.name.value; this.changed(); });
    f.volley.addEventListener('input', () => { this.draft.volley = Number(f.volley.value) || 1; this.changed(); });
    f.madness.addEventListener('change', () => { this.draft.madness = f.madness.value; this.changed(); });
    f.midnight.addEventListener('change', () => { this.draft.midnight = (f.midnight as HTMLInputElement).checked; this.changed(); });
    f.rows.addEventListener('change', () => { this.remember(); setRowCount(this.draft, Number(f.rows.value) || 1); this.changed(); });
    f.lowestRow.addEventListener('change', () => {
      const v = Math.max(1, Math.min(VISIBLE_ROWS - this.draft.grid.length, Number(f.lowestRow.value) || 1));
      this.draft.lowestRow = v; this.changed();
    });
    for (const k of ['hp', 'ch', 'pair'] as const) f[k].addEventListener('input', () => {
      this.knobs = { hp: Math.max(1, Number(f.hp.value) || 1), ch: Math.max(1, Math.min(9, Number(f.ch.value) || 1)), pair: (f.pair.value || 'a').toLowerCase().replace(/[^a-z]/g, '') || 'a' };
      this.drawPalette();
    });
    custom.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.useCustom(custom.value.trim()); });

    this.loadEl.addEventListener('change', () => void this.load(this.loadEl.value));
    const btn = (label: string, id: string, fn: () => void) => { const b = el('button', { class: 'ed-btn', 'data-testid': id }, label); b.addEventListener('click', fn); return b; };
    const row = (label: string, ...kids: (Node | string)[]) => el('label', { class: 'ed-field' }, el('span', {}, label), ...kids);

    this.drawPalette();
    const panel = el('div', { class: 'ed-panel' },
      el('h1', {}, 'Level editor'),
      el('div', { class: 'ed-row' }, this.loadEl, btn('Play', 'ed-play', () => this.play()), btn('Save', 'ed-save', () => void this.save()), btn('Undo', 'ed-undo', () => this.undo())),
      row('Name', f.name), row('Volley', f.volley), row('Madness', f.madness), row('Midnight', f.midnight),
      row('Rows', f.rows), row('Lowest row', f.lowestRow),
      this.keptEl,
      el('div', { class: 'ed-row' }, el('span', {}, 'Painting: '), this.currentEl),
      el('div', { class: 'ed-row ed-knobs' }, row('HP', f.hp), row('Channel', f.ch), row('Portal pair', f.pair)),
      el('div', { class: 'ed-row' }, row('Token', custom), btn('Use', 'ed-use', () => this.useCustom(custom.value.trim()))),
      this.paletteEl,
      el('p', { class: 'ed-help' }, 'Click or drag to paint. Right-click to erase. Shift-click picks up a cell\'s token. Ctrl+Z undoes.'),
      this.noteEl,
      this.errorsEl,
    );
    return el('div', { class: 'editor' }, el('div', { class: 'ed-board' }, this.gridEl), panel, this.toastEl);
  }

  private drawPalette(): void {
    this.paletteEl.replaceChildren();
    const mk = (label: string, tok: string, title: string) => {
      const b = el('button', { class: `ed-swatch ed-${lookOf(tok)}`, title, 'data-token': tok }, el('b', {}, tok), el('small', {}, label));
      if (tok === this.token) b.classList.add('on');
      b.addEventListener('click', () => this.pick(tok));
      return b;
    };
    this.paletteEl.append(el('div', { class: 'ed-group' }, mk('Empty', '.', 'Empty cell')));
    for (const g of PALETTE) {
      const items = g.items.map((it: PaletteItem) => ({ it, tok: it.token(this.knobs) })).filter(({ tok }) => parseToken(tok));
      this.paletteEl.append(el('h2', {}, g.name), el('div', { class: 'ed-group' }, ...items.map(({ it, tok }) => mk(it.label, tok, it.label))));
    }
  }

  private pick(tok: string): void {
    this.token = tok;
    this.currentEl.textContent = tok === '.' ? '. (empty)' : tok;
    for (const b of this.paletteEl.querySelectorAll<HTMLElement>('.ed-swatch')) b.classList.toggle('on', b.dataset.token === tok);
  }

  private useCustom(tok: string): void {
    if (!tok) return;
    if (tok !== '.' && !parseToken(tok)) { this.toast(`"${tok}" isn't a token the game knows`); return; }
    this.pick(tok);
  }

  private drawGrid(): void {
    const d = this.draft;
    this.gridEl.replaceChildren();
    this.gridEl.style.gridTemplateColumns = `2.2em repeat(${COLS}, var(--ed-cell))`;
    d.grid.forEach((cells, i) => {
      const world = d.lowestRow + d.grid.length - 1 - i;
      this.gridEl.append(el('div', { class: 'ed-rowno' }, String(world)));
      cells.forEach((tok, c) => {
        const cell = el('div', { class: `ed-cell ed-${lookOf(tok)}`, title: `row ${world}, column ${c}: ${tok}`, 'data-r': String(i), 'data-c': String(c) }, tok === '.' ? '' : tok);
        cell.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          if (e.shiftKey) { this.pick(this.draft.grid[i][c]); return; }
          this.remember();
          this.painting = e.button === 2 ? 'erase' : 'paint';
          this.paint(i, c);
        });
        cell.addEventListener('pointerenter', () => { if (this.painting) this.paint(i, c); });
        cell.addEventListener('contextmenu', (e) => e.preventDefault());
        this.gridEl.append(cell);
      });
    });
    // Rows below the level, down to the launcher, for scale.
    for (let r = d.lowestRow - 1; r >= 0; r--) {
      this.gridEl.append(el('div', { class: 'ed-rowno ed-below' }, String(r)));
      for (let c = 0; c < COLS; c++) this.gridEl.append(el('div', { class: 'ed-cell ed-below' }));
    }
  }

  private paint(i: number, c: number): void {
    const tok = this.painting === 'erase' ? '.' : this.token;
    if (this.draft.grid[i][c] === tok) return;
    this.draft.grid[i][c] = tok;
    const cell = this.gridEl.querySelector<HTMLElement>(`[data-r="${i}"][data-c="${c}"]`);
    if (cell) { cell.className = `ed-cell ed-${lookOf(tok)}`; cell.textContent = tok === '.' ? '' : tok; }
    this.changed(false);
  }

  private remember(): void {
    this.history.push(this.draft.grid.map((r) => [...r]));
    if (this.history.length > 200) this.history.shift();
  }

  private undo(): void {
    const g = this.history.pop();
    if (!g) return;
    this.draft.grid = g;
    this.changed();
  }

  /** After any change: keep the draft, show its problems, and redraw (the grid only when its shape may have changed). */
  private changed(redraw = true): void {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(toJson(this.draft)));
    if (redraw) this.refresh(); else this.showErrors();
  }

  private refresh(): void {
    const d = this.draft, f = this.fields;
    (f.name as HTMLInputElement).value = d.name;
    f.volley.value = String(d.volley);
    if (!MADNESS_CHOICES.includes(d.madness)) f.madness.append(el('option', { value: d.madness }, d.madness));
    f.madness.value = d.madness;
    (f.midnight as HTMLInputElement).checked = d.midnight;
    f.rows.value = String(d.grid.length);
    f.lowestRow.value = String(d.lowestRow);
    const kept = Object.keys(d.extra).filter((k) => !['seed', 'stars', 'idea', 'hint'].includes(k));
    this.keptEl.textContent = kept.length ? `Kept as loaded (not editable here): ${kept.join(', ')}` : '';
    this.pick(this.token);
    this.drawGrid();
    this.showErrors();
  }

  private showErrors(): void {
    const errs = check(this.draft);
    this.errorsEl.replaceChildren(...(errs.length ? errs.map((e) => el('div', {}, `${e.path}: ${e.message}`)) : [el('div', { class: 'ok' }, 'Ready to play.')]));
  }

  private async listDrafts(): Promise<void> {
    const opts: HTMLOptionElement[] = [el('option', { value: '' }, 'Load…'), el('option', { value: 'new' }, 'New level')];
    for (const k of Object.keys(previewFiles).sort()) {
      const j = previewFiles[k].default, n = k.match(/(\d\d)\.json/)![1];
      opts.push(el('option', { value: `preview:${k}` }, `Concept ${n}: ${String(j.name)}`));
    }
    try {
      const r = await fetch('/__level');
      if (r.ok) for (const f of ((await r.json()) as { drafts: string[] }).drafts) opts.push(el('option', { value: `draft:${f}` }, `Draft ${f}`));
    } catch { /* no dev server */ }
    this.loadEl.replaceChildren(...opts);
  }

  private async load(v: string): Promise<void> {
    this.loadEl.value = '';
    if (!v) return;
    this.remember();
    if (v === 'new') this.draft = newDraft();
    else if (v.startsWith('preview:')) this.draft = fromJson(previewFiles[v.slice(8)].default);
    else if (v.startsWith('draft:')) {
      const r = await fetch(`/__level/${encodeURIComponent(v.slice(6))}`);
      if (!r.ok) { this.toast('Could not load that draft'); return; }
      const j = (await r.json()) as Record<string, unknown>;
      this.draft = fromJson(j);
      this.noteEl.value = typeof j.note === 'string' ? j.note : '';
    }
    this.changed();
  }

  private play(): void {
    if (check(this.draft).length) { this.toast('Fix the problems listed first'); return; }
    localStorage.setItem(DRAFT_KEY, JSON.stringify(toJson(this.draft)));
    location.search = '?play';
  }

  private async save(): Promise<void> {
    const body = { ...toJson(this.draft), ...(this.noteEl.value.trim() ? { note: this.noteEl.value.trim() } : {}) };
    try {
      const r = await fetch('/__level', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(String(r.status));
      const { name } = (await r.json()) as { name: string };
      this.toast(`Saved snapshots/levels/${name}`);
      void this.listDrafts();
    } catch { this.toast('Saving needs the dev server (./run.sh edit)'); }
  }

  private toast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout((this as unknown as { t?: number }).t);
    (this as unknown as { t?: number }).t = window.setTimeout(() => this.toastEl.classList.remove('show'), 3000);
  }
}
