// DOM screens and HUD (REQ-035, DES-014).
import type { Level } from '../../sim/types';
import { matches, whenText, type SnapshotItem } from '../snapshot-list';
import { COIN_GOLD, COIN_INK, COIN_RIM, COIN_SPIRAL } from '../coin';
import { moneyText } from '../money';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) e.append(k);
  return e;
}

export function button(label: string, onClick: () => void, cls = '', testId = ''): HTMLButtonElement {
  const b = el('button', cls ? { class: cls } : {}, label);
  if (testId) b.dataset.testid = testId;
  b.addEventListener('click', (ev) => { ev.stopPropagation(); onClick(); });
  return b;
}

/**
 * An amount of mad money: the spiral coin and the number (REQ-082, DES-043). `label` names the coin for
 * screen readers; leave it out where the words "mad money" stand next to the amount.
 */
function moneyParts(n: number, label = ''): (Node | string)[] {
  const t = document.createElement('template');
  const pts = COIN_SPIRAL.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' ');
  t.innerHTML = `<svg class="coin" viewBox="-1 -1 2 2" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>`
    + `<circle r="0.94" fill="${COIN_GOLD}" stroke="${COIN_RIM}" stroke-width="0.1"/>`
    + `<polyline points="${pts}" fill="none" stroke="${COIN_INK}" stroke-width="0.17" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return [t.content.firstChild!, moneyText(n)];
}

const starStr = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

/** Fill `row` with "Best" and the stars already earned on a level (REQ-083); hidden until it is cleared once. */
function fillBest(row: HTMLElement, n: number): HTMLElement {
  row.hidden = n <= 0;
  row.replaceChildren('Best ', ...[1, 2, 3].map((k) => el('i', { class: k <= n ? 'on' : '' }, '★')));
  row.setAttribute('aria-label', `Best: ${n} star${n === 1 ? '' : 's'}`);
  return row;
}

/** `label`: the meter's madness, written in the meter on every level (REQ-047; on Myriad, the coming one). */
export interface HudMeter { fill: number; ready: boolean; color: string; label?: string }

/** Star meter (REQ-051, DES-021): a draining bar with three star marks above it. */
export class StarMeter {
  root = el('span', { class: 'starmeter', 'data-testid': 'starmeter' });
  private fill = el('i');
  private marks: HTMLElement[] = [];
  private lit = -1; // unset until the first update
  private bestRow = el('span', { class: 'best', 'data-testid': 'best', hidden: '' });
  constructor() {
    const marks = el('span', { class: 'starmarks' });
    for (let k = 1; k <= 3; k++) {
      const m = el('i', { class: 'on', 'data-testid': `star-${k}` }, '★');
      m.style.left = `${(k / 3) * 100}%`;
      this.marks.push(m);
      marks.append(m);
    }
    this.root.append(this.bestRow, marks, el('b', {}, this.fill));
  }
  /** The stars already earned on this level, above the meter (REQ-083); hidden until it is cleared once. */
  setBest(n: number): void {
    fillBest(this.bestRow, n);
  }
  set(fill: number, lit: number): void {
    this.fill.style.width = `${(fill * 100).toFixed(1)}%`;
    if (lit === this.lit) return;
    this.marks.forEach((m, i) => {
      const on = i < lit;
      if (!on && m.classList.contains('on')) { m.classList.add('lost'); setTimeout(() => m.classList.remove('lost'), 600); }
      m.classList.toggle('on', on);
    });
    this.lit = lit;
    const t = `${lit} star${lit === 1 ? '' : 's'} still possible`;
    this.root.title = t;
    this.root.setAttribute('aria-label', t);
  }
}

export class Hud {
  root: HTMLDivElement;
  private name = el('b');
  private info = el('span');
  stars = new StarMeter();
  private meterBox = el('div', { class: 'meters' });
  private meters: HTMLDivElement[] = [];
  private mutualBadge = el('span', { class: 'mutual-badge', 'data-testid': 'mutual' }, 'MUTUAL');
  ffBtn: HTMLButtonElement;
  recallBtn: HTMLButtonElement;
  pauseBtn: HTMLButtonElement;

  /**
   * The HUD (DES-014): a bar above the board with the madness meters in a strip under it, or a panel
   * beside the board in landscape windows (CSS decides). Mute lives on the title and pause screens.
   */
  constructor(h: { pause(): void; ff(): void; recall(): void }) {
    this.pauseBtn = button('⏸', h.pause, '', 'pause');
    this.ffBtn = button('×1', h.ff, '', 'ff');
    this.recallBtn = button('⤓', h.recall, '', 'recall');
    this.recallBtn.title = 'Recall balls';
    this.recallBtn.hidden = true;
    this.root = el('div', { class: 'hud' }, this.pauseBtn, el('div', { class: 'title' }, this.name, el('div', { class: 'line2' }, this.info, this.stars.root)), this.recallBtn, this.ffBtn, this.meterBox);
  }
  /** One bar per madness meter (two on multi-madness levels), and the mutual reserve badge. */
  set(levelNo: number, name: string, shot: number, balls: number, meters: HudMeter[], mutual: boolean): void {
    this.name.textContent = `${levelNo}. ${name}`;
    this.info.textContent = `Shot ${shot} · ● ${balls}`;
    while (this.meters.length < meters.length) {
      const m = el('div', { class: 'meter', title: 'Madness meter', 'data-testid': 'meter' }, el('i'), el('span', { class: 'meter-label' }));
      this.meters.push(m);
      this.meterBox.append(m);
    }
    while (this.meters.length > meters.length) this.meters.pop()!.remove();
    meters.forEach((m, i) => {
      const d = this.meters[i];
      (d.firstChild as HTMLElement).style.width = `${Math.round(m.fill * 100)}%`;
      d.style.setProperty('--mad', m.color);
      d.classList.toggle('ready', m.ready);
      d.classList.toggle('labeled', !!m.label);
      (d.lastChild as HTMLElement).textContent = m.label ?? '';
    });
    if (mutual !== this.mutualBadge.isConnected) {
      if (mutual) this.meterBox.append(this.mutualBadge);
      else this.mutualBadge.remove();
    }
  }
  /** "MADNESS!" floats up from a meter and fades (REQ-041). */
  madnessBurst(color: string, index = 0): void {
    const b = el('div', { class: 'mad-burst', 'data-testid': 'mad-burst' }, 'MADNESS!');
    b.style.color = color;
    if (this.meters.length > 1) b.style.fontSize = '22px'; // two bursts side by side
    const anchor = this.meters[index] ?? this.meterBox;
    const r = anchor.getBoundingClientRect(), p = this.root.getBoundingClientRect();
    b.style.left = `${r.left - p.left + r.width / 2}px`;
    b.style.top = `${r.top - p.top + r.height}px`;
    this.root.append(b);
    setTimeout(() => b.remove(), 1600);
  }
  setSpeed(s: number): void { this.ffBtn.textContent = `×${s}`; }
}

export class Overlay {
  root = el('div', { class: 'overlay' });
  show(...content: Node[]): void {
    this.root.replaceChildren(el('div', { class: 'card' }, ...content));
    this.root.classList.remove('note');
    this.root.hidden = false;
  }
  hide(): void { this.root.hidden = true; this.root.replaceChildren(); this.root.classList.remove('note'); }
  get visible(): boolean { return !this.root.hidden; }
}

export interface Nav {
  play(levelNo: number): void;
  levels(): void;
  title(): void;
  resume(): void;
  retry(): void;
  toggleMute(): void;
  /** Save a snapshot of the game state (REQ-078); only with the development tools on (REQ-081). */
  snapshot?(): void;
  /** Write a play-test note saved with a snapshot (REQ-080); only with the development tools on. */
  note?(): void;
  /** Browse the saved snapshots, to watch one or resume it (REQ-119, REQ-121); only with the development tools on. */
  browse?(): void;
}

/** The development tool buttons a screen shows: none unless `nav` has the actions (REQ-081). */
function devButtons(nav: Nav): HTMLElement[] {
  return [
    ...(nav.snapshot ? [button('Save snapshot', nav.snapshot, '', 'snapshot')] : []),
    ...(nav.note ? [button('Note', nav.note, '', 'note')] : []),
    ...(nav.browse ? [button('Snapshots', nav.browse, '', 'browse')] : []),
  ];
}

export function titleScreen(o: Overlay, nav: Nav, muted: boolean, tag?: string, money = 0): void {
  o.show(
    el('h1', {}, 'Block ', el('em', {}, 'Madness')),
    ...(tag ? [el('p', { class: 'tag', 'data-testid': 'set-tag' }, tag)] : []),
    ...(money > 0 ? [el('p', { class: 'money', 'data-testid': 'money' }, 'Mad money ', ...moneyParts(money))] : []),
    el('p', {}, 'Aim, let fly, and break every block before it crosses the red line.'),
    el('div', { class: 'row' },
      button('Play', nav.levels, 'primary', 'play'),
      button(muted ? 'Sound: off' : 'Sound: on', nav.toggleMute, '', 'sound')),
  );
}

/**
 * Level select: every level in sections (two, or one per chapter of 10, REQ-072), scrolled to the
 * highest unlocked level (DES-014).
 */
/** Gems in the level select (REQ-075, DES-037): which levels have one, which are collected, and the lock. */
export interface GemView {
  has(n: number): boolean;
  got(n: number): boolean;
  collected: number;
  /** Gems needed to unlock the roguelike. */
  needed: number;
  roguelike(): void;
}

export const GEMS_NEEDED = 15;

export function levelSelect(o: Overlay, nav: Nav, levels: Level[], unlocked: (n: number) => boolean, best: (n: number) => number | undefined, firstTitle = 'Basics', chapters?: { name: string }[], gems?: GemView, money = 0, num: (n: number) => number = (n) => n): void {
  const scroll = el('div', { class: 'levels-scroll', 'data-testid': 'levels-scroll' });
  const sections: [string, number, number][] = [];
  if (chapters) chapters.forEach((ch, k) => { if (10 * k < levels.length) sections.push([`${k + 1} · ${ch.name}`, 10 * k + 1, Math.min(10 * k + 10, levels.length)]); });
  else {
    sections.push([firstTitle, 1, Math.min(20, levels.length)]);
    if (levels.length > 20) sections.push(['Advanced', 21, levels.length]);
  }
  let last: HTMLButtonElement | null = null;
  for (const [title, from, to] of sections) {
    const grid = el('div', { class: 'levels' });
    for (let n = from; n <= to; n++) {
      const L = levels[n - 1];
      const b = button('', () => nav.play(n), '', `level-${num(n)}`);
      b.append(el('span', {}, unlocked(n) ? String(num(n)) : '🔒'), el('small', {}, unlocked(n) ? starStr(best(n) ?? 0) : ''));
      if (gems?.has(n)) b.append(el('i', { class: gems.got(n) ? 'gem got' : 'gem', 'data-testid': `gem-${n}`, 'aria-label': gems.got(n) ? 'gem collected' : 'gem not collected' }, gems.got(n) ? '◆' : '◇'));
      b.title = L.name;
      b.disabled = !unlocked(n);
      if (unlocked(n)) last = b;
      grid.append(b);
    }
    scroll.append(el('h3', {}, title), grid);
  }
  if (gems) {
    // The roguelike stays locked until every gem is collected (REQ-075).
    const left = Math.max(0, gems.needed - gems.collected);
    const r = button(left ? `🔒 Roguelike · needs ${left} more gem${left === 1 ? '' : 's'}` : 'Roguelike', gems.roguelike, left ? '' : 'primary', 'roguelike');
    r.disabled = left > 0;
    scroll.append(el('h3', {}, 'Roguelike'), el('div', { class: 'row' }, r));
  }
  o.show(el('h2', {}, 'Levels'),
    ...(gems || money > 0 ? [el('p', { class: 'gem-count' },
      ...(gems ? [el('span', { 'data-testid': 'gem-count' }, `◆ Gems ${gems.collected}/${gems.needed}`)] : []),
      ...(money > 0 ? [el('span', { class: 'money', 'data-testid': 'money' }, ...moneyParts(money, 'Mad money'))] : []))] : []),
    scroll, el('div', { class: 'row' }, button('Back', nav.title)));
  if (last) {
    const target = last;
    requestAnimationFrame(() => { scroll.scrollTop = Math.max(0, target.offsetTop - scroll.offsetTop - scroll.clientHeight / 2); });
  }
}

export function pauseScreen(o: Overlay, nav: Nav, muted: boolean): void {
  o.show(
    el('h2', {}, 'Paused'),
    el('div', { class: 'row' },
      button('Resume', nav.resume, 'primary', 'resume'),
      button('Retry', nav.retry, '', 'retry'),
      button('Levels', nav.levels, '', 'levels')),
    el('div', { class: 'row' }, button(muted ? 'Sound: off' : 'Sound: on', nav.toggleMute, '', 'sound'), ...devButtons(nav)),
    ...(nav.snapshot ? [el('p', { class: 'hint' }, 'Press S any time to save the exact game state, or N to write a note with it.')] : []),
  );
}

/**
 * The snapshot browser (REQ-119, REQ-121, DES-066): saved snapshots, newest first, with a filter; each can be watched or resumed. `items` is null while they load,
 * or a message when they can't be listed. Keys typed in the filter never reach the game.
 */
export function snapshotScreen(o: Overlay, items: SnapshotItem[] | string | null, open: (name: string, how: 'watch' | 'resume') => void, back: () => void): void {
  const list = el('div', { class: 'snap-list', 'data-testid': 'snap-list' });
  const filter = el('input', { class: 'snap-filter', type: 'search', placeholder: 'Filter: level, note, done…', 'data-testid': 'snap-filter' });
  const fill = () => {
    list.replaceChildren();
    if (items === null) { list.append(el('p', { class: 'hint' }, 'Loading…')); return; }
    if (typeof items === 'string') { list.append(el('p', { class: 'hint', 'data-testid': 'snap-error' }, items)); return; }
    const shown = items.filter((it) => matches(it, filter.value));
    if (!shown.length) list.append(el('p', { class: 'hint' }, items.length ? 'No snapshot matches.' : 'No snapshots saved yet.'));
    for (const it of shown) {
      const info = el('div', { class: 'snap-info' },
        el('span', { class: 'snap-head' }, `${it.levelNo ? `${it.levelNo}. ` : ''}${it.level}`, el('small', {}, ` · ${it.set} · shot ${it.shot} · ${it.phase}`)),
        el('span', { class: 'snap-when' }, `${whenText(it.created)}${it.done ? ' · done' : ''}`),
        ...(it.note ? [el('span', { class: 'snap-note' }, it.note)] : []),
      );
      const card = el('div', { class: it.done ? 'snap done' : 'snap', 'data-testid': `snap-item-${it.name}` }, info,
        el('div', { class: 'snap-actions' },
          button('Watch', () => open(it.name, 'watch'), 'primary', `snap-watch-${it.name}`),
          button('Resume', () => open(it.name, 'resume'), '', `snap-${it.name}`)));
      card.title = it.name;
      list.append(card);
    }
  };
  filter.addEventListener('input', fill);
  filter.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); back(); } });
  filter.addEventListener('keyup', (e) => e.stopPropagation());
  fill();
  o.show(el('h2', {}, 'Snapshots'), filter, list, el('div', { class: 'row' }, button('Back', back, '', 'snap-back')));
  if (typeof items !== 'string' && items?.length) requestAnimationFrame(() => filter.focus());
}

/**
 * The play-test note box (REQ-080, DES-042). Keys typed in it never reach the game; Ctrl/Cmd+Enter is
 * Done and Escape is Cancel. The overlay is lighter so the board stays visible.
 */
export function noteScreen(o: Overlay, about: string, done: (text: string) => void, cancel: () => void,
  saved = 'Saved with a snapshot of this moment.'): void {
  const ta = el('textarea', { class: 'note-text', rows: '6', 'data-testid': 'note-text', placeholder: 'What should change here?' });
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); done(ta.value); }
  });
  ta.addEventListener('keyup', (e) => e.stopPropagation());
  o.show(
    el('h2', {}, 'Note'),
    el('p', { class: 'hint' }, about),
    ta,
    el('div', { class: 'row' },
      button('Done', () => done(ta.value), 'primary', 'note-done'),
      button('Cancel', cancel, '', 'note-cancel')),
    el('p', { class: 'hint' }, `${saved} Ctrl+Enter: Done · Esc: Cancel`),
  );
  o.root.classList.add('note');
  requestAnimationFrame(() => ta.focus());
}

/** The roguelike isn't built yet (REQ-075): unlocking it shows this. */
export function comingSoon(o: Overlay, nav: Nav): void {
  o.show(el('h2', {}, 'Roguelike'), el('p', { 'data-testid': 'coming-soon' }, 'All ten gems! The roguelike is coming soon.'),
    el('div', { class: 'row' }, button('Levels', nav.levels, 'primary', 'levels')));
}

export function resultScreen(o: Overlay, nav: Nav, r: { cleared: boolean; levelNo: number; shots: number; stars: number; hasNext: boolean; gem?: 'gem' | 'coin' | 'missed' | undefined; earned?: number; best?: number }): void {
  const best = fillBest(el('p', { class: 'best-result', 'data-testid': 'best-result' }), r.best ?? 0);
  const earned = r.earned ? [el('p', { class: 'money', 'data-testid': 'earned' }, '+', ...moneyParts(r.earned), ' mad money')] : [];
  if (r.cleared) {
    o.show(
      el('h2', {}, 'Level cleared!'),
      el('div', { class: 'stars', 'data-testid': 'stars' }, starStr(r.stars)),
      best,
      el('p', {}, `${r.shots} shot${r.shots === 1 ? '' : 's'}`),
      ...(r.gem ? [el('p', { class: r.gem === 'missed' ? 'gem-result' : `gem-result got${r.gem === 'coin' ? ' coin' : ''}`, 'data-testid': 'gem-result' },
        { gem: '◆ Gem collected!', coin: 'Coin collected!', missed: '◇ Gem missed' }[r.gem])] : []),
      ...earned,
      el('div', { class: 'row' },
        ...(r.hasNext ? [button('Next', () => nav.play(r.levelNo + 1), 'primary', 'next')] : []),
        button('Replay', nav.retry, '', 'replay'),
        button('Levels', nav.levels, '', 'levels')),
      ...(nav.snapshot ? [el('div', { class: 'row' }, ...devButtons(nav))] : []),
    );
  } else {
    o.show(
      el('h2', {}, 'Level failed'),
      el('p', {}, 'A block reached the bottom.'),
      best,
      ...earned,
      el('div', { class: 'row' },
        button('Retry', nav.retry, 'primary', 'retry'),
        button('Levels', nav.levels, '', 'levels')),
      ...(nav.snapshot ? [el('div', { class: 'row' }, ...devButtons(nav))] : []),
    );
  }
}

/** Controls while a snapshot is watched (REQ-121, DES-068). */
export interface WatchControls {
  playPause(): void;
  restart(): void;
  prev(): void;
  next(): void;
  /** The slider's stop, −7..7 (see `watchRate`). */
  speed(stop: number): void;
  takeOver(): void;
  exit(): void;
}

/** The bar under the board while a snapshot is watched (REQ-121, DES-068). */
export class WatchBar {
  readonly root: HTMLElement;
  private play: HTMLButtonElement;
  private status = el('div', { class: 'watch-status', 'data-testid': 'watch-status' });
  private note = el('div', { class: 'watch-note', 'data-testid': 'watch-note' });
  /** 15 stops: ×−1 at the left, ×0 (still) in the middle, ×1 at the right (REQ-121). */
  readonly speedInput = el('input', { type: 'range', min: '-7', max: '7', step: '1', value: '7', class: 'fx-speed', title: 'Playback speed: left of the middle plays backward', 'aria-label': 'Playback speed', 'data-testid': 'watch-speed' }) as HTMLInputElement;
  private speedText = el('span', { class: 'fx-speed-text', 'data-testid': 'watch-speed-text' });

  constructor(c: WatchControls) {
    const b = (label: string, tip: string, id: string, f: () => void) => {
      const x = button(label, f, 'watch-btn', id);
      x.title = tip;
      return x;
    };
    this.play = b('Pause', 'Play or pause (Space)', 'watch-play', c.playPause);
    this.speedInput.addEventListener('input', () => c.speed(Number(this.speedInput.value)));
    this.speedInput.addEventListener('keydown', (e) => e.stopPropagation());
    this.root = el('div', { class: 'watch-bar', 'data-testid': 'watch-bar' },
      el('div', { class: 'watch-row' }, this.status),
      el('div', { class: 'watch-row' },
        this.play,
        b('⟲', 'Restart from shot 1', 'watch-restart', c.restart),
        b('◀', 'Previous shot (←)', 'watch-prev', c.prev),
        b('▶', 'Next shot (→)', 'watch-next', c.next),
        el('label', { class: 'fx-speed-box' }, this.speedInput, this.speedText)),
      el('div', { class: 'watch-row' }, b('Take over', 'Play on from here yourself', 'watch-takeover', c.takeOver), b('Exit', 'Back to the snapshots', 'watch-exit', c.exit)),
      this.note);
    this.root.hidden = true;
  }

  set(status: string, playing: boolean, note: string): void {
    this.status.textContent = status;
    this.play.textContent = playing ? 'Pause' : 'Play';
    this.note.textContent = note;
    this.note.hidden = !note;
  }

  setSpeed(stop: number, label: string): void {
    this.speedInput.value = String(stop);
    this.speedText.textContent = label;
  }
}

/** The watching speed at a slider stop (REQ-121): ×1 at ±7, halving every two stops toward 0, negative backward. */
export const watchRate = (stop: number): number => (stop === 0 ? 0 : Math.sign(stop) * 2 ** ((Math.min(7, Math.abs(stop)) - 7) / 2));
/** "×1", "×0.71", "×−0.5", "×0". */
export const watchRateLabel = (v: number): string => {
  const a = Math.abs(v);
  return `×${v < 0 ? '−' : ''}${a === 1 || a === 0 ? a : Number(a.toFixed(a < 0.2 ? 3 : 2))}`;
};
