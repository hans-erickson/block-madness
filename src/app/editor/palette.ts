// The palette (DES-008 of block-madness/level-editor): every piece and object the level can have, by picture and name.
import { el } from '../ui/screens';
import { OBJECTS } from './objects';
import { GROUPS, PIECES, pieceFits } from './pieces';
import { picture } from './pictures';

interface Entry { key: string; b: HTMLElement; text: string; twoBoards?: true; oneBoard: boolean; onB: boolean }

export class Palette {
  root = el('nav', { class: 'ed-palette', 'aria-label': 'Pieces' });
  private find = el('input', { type: 'search', class: 'ed-find', placeholder: 'Find a piece', 'aria-label': 'Find a piece', 'data-testid': 'find' });
  private entries: Entry[] = [];
  private groups: { box: HTMLElement; entries: Entry[] }[] = [];
  private none = el('p', { class: 'ed-tip', hidden: '' }, 'No piece matches.');
  private two = false;
  private board = 'A';

  constructor(pick: (what: { piece: string } | { object: string }) => void) {
    const list = el('div', { class: 'ed-groups' });
    const add = (name: string, note: string | undefined, items: { key: string; name: string; about: string; pic: HTMLElement; pick: () => void; flags: Pick<Entry, 'twoBoards' | 'oneBoard' | 'onB'> }[]) => {
      const entries = items.map((it): Entry => {
        const b = el('button', { type: 'button', class: 'ed-piece', title: `${it.name}: ${it.about}`, 'data-testid': `add-${it.key}`, 'aria-pressed': 'false' }, it.pic, el('span', {}, it.name));
        b.addEventListener('click', it.pick);
        return { key: it.key, b, text: `${it.name} ${it.about}`.toLowerCase(), ...it.flags };
      });
      const box = el('section', {}, el('h3', {}, name), ...(note ? [el('p', { class: 'ed-tip' }, note)] : []), el('div', { class: 'ed-pieces' }, ...entries.map((e) => e.b)));
      this.entries.push(...entries); this.groups.push({ box, entries }); list.append(box);
    };
    for (const g of GROUPS) add(g.name, g.note, PIECES.filter((p) => p.group === g.id).map((p) => ({ key: p.id, name: p.name, about: p.about, pic: picture({ tok: p.write(p.defaults) }, 32), pick: () => pick({ piece: p.id }), flags: { twoBoards: p.twoBoards, oneBoard: false, onB: true } })));
    // Objects go near the top: after the blocks and steel, they are what a level is made of.
    add('Moving things', undefined, OBJECTS.map((o) => ({ key: o.id, name: o.name, about: o.about, pic: picture({ obj: o.id }, 32), pick: () => pick({ object: o.id }), flags: { oneBoard: !o.twoBoards, onB: o.list === 'birds' } })));
    list.insertBefore(list.lastElementChild!, list.children[4]);
    this.find.addEventListener('input', () => this.filter());
    this.find.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { this.find.value = ''; this.filter(); this.find.blur(); }
      if (e.key === 'Enter') { e.preventDefault(); this.find.blur(); this.entries.find((x) => !x.b.hidden)?.b.click(); }
    });
    this.root.append(this.find, list, this.none);
  }

  /** Marks the piece in use, and hides what this level or board can't have. */
  show(key: string | null, twoBoards: boolean, board: string): void {
    for (const e of this.entries) e.b.setAttribute('aria-pressed', String(e.key === key));
    if (twoBoards !== this.two || board !== this.board) { this.two = twoBoards; this.board = board; this.filter(); }
  }
  focus(): void { this.find.focus(); this.find.select(); }

  private filter = (): void => {
    const words = this.find.value.toLowerCase().split(/\s+/).filter(Boolean);
    for (const e of this.entries) {
      const fits = pieceFits({ twoBoards: e.twoBoards } as Parameters<typeof pieceFits>[0], this.two) && !(this.two && e.oneBoard) && (this.board === 'A' || e.onB);
      e.b.hidden = !fits || !words.every((w) => e.text.includes(w));
    }
    for (const g of this.groups) g.box.hidden = g.entries.every((e) => e.b.hidden);
    this.none.hidden = this.entries.some((e) => !e.b.hidden);
  };
  /** Call once, after the page is up. */
  start(): void { this.filter(); }
}
