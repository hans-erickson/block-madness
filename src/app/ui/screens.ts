// DOM screens and HUD (REQ-035, DES-014).
import type { Level } from '../../sim/types';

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

const starStr = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

export class Hud {
  root: HTMLDivElement;
  private name = el('b');
  private info = el('span');
  private meterBar = el('i');
  private meter = el('div', { class: 'meter', title: 'Madness meter' }, this.meterBar);
  ffBtn: HTMLButtonElement;
  recallBtn: HTMLButtonElement;
  muteBtn: HTMLButtonElement;
  pauseBtn: HTMLButtonElement;

  constructor(h: { pause(): void; ff(): void; recall(): void; mute(): void }) {
    this.pauseBtn = button('⏸', h.pause, '', 'pause');
    this.ffBtn = button('×1', h.ff, '', 'ff');
    this.recallBtn = button('⤓', h.recall, '', 'recall');
    this.recallBtn.title = 'Recall balls';
    this.recallBtn.hidden = true;
    this.muteBtn = button('🔊', h.mute, '', 'mute');
    this.root = el('div', { class: 'hud' }, this.pauseBtn, el('div', { class: 'title' }, this.name, this.info), this.meter, this.recallBtn, this.ffBtn, this.muteBtn);
  }
  set(levelNo: number, name: string, shot: number, balls: number, meter: number, ready: boolean, color: string): void {
    this.name.textContent = `${levelNo}. ${name}`;
    this.info.textContent = `Shot ${shot} · ● ${balls}`;
    this.meterBar.style.width = `${Math.round(meter * 100)}%`;
    this.meter.style.setProperty('--mad', color);
    this.meter.classList.toggle('ready', ready);
  }
  /** "MADNESS!" floats up from the meter and fades (REQ-041). */
  madnessBurst(color: string): void {
    const b = el('div', { class: 'mad-burst', 'data-testid': 'mad-burst' }, 'MADNESS!');
    b.style.color = color;
    const r = this.meter.getBoundingClientRect(), p = this.root.getBoundingClientRect();
    b.style.left = `${r.left - p.left + r.width / 2}px`;
    b.style.top = `${r.top - p.top + r.height}px`;
    this.root.append(b);
    setTimeout(() => b.remove(), 1600);
  }
  setSpeed(s: number): void { this.ffBtn.textContent = `×${s}`; }
  setMuted(m: boolean): void { this.muteBtn.textContent = m ? '🔇' : '🔊'; }
}

export class Overlay {
  root = el('div', { class: 'overlay' });
  show(...content: Node[]): void {
    this.root.replaceChildren(el('div', { class: 'card' }, ...content));
    this.root.hidden = false;
  }
  hide(): void { this.root.hidden = true; this.root.replaceChildren(); }
  get visible(): boolean { return !this.root.hidden; }
}

export interface Nav {
  play(levelNo: number): void;
  levels(): void;
  title(): void;
  resume(): void;
  retry(): void;
  toggleMute(): void;
}

export function titleScreen(o: Overlay, nav: Nav, muted: boolean): void {
  o.show(
    el('h1', {}, 'Block ', el('em', {}, 'Madness')),
    el('p', {}, 'Aim, let fly, and break every block before it crosses the red line.'),
    el('div', { class: 'row' },
      button('Play', nav.levels, 'primary', 'play'),
      button(muted ? 'Sound: off' : 'Sound: on', nav.toggleMute, '', 'sound')),
  );
}

export function levelSelect(o: Overlay, nav: Nav, levels: Level[], unlocked: (n: number) => boolean, best: (n: number) => number | undefined): void {
  const grid = el('div', { class: 'levels' });
  levels.forEach((L, i) => {
    const n = i + 1;
    const b = button('', () => nav.play(n), '', `level-${n}`);
    b.append(el('span', {}, unlocked(n) ? String(n) : '🔒'), el('small', {}, unlocked(n) ? starStr(best(n) ?? 0) : ''));
    b.title = L.name;
    b.disabled = !unlocked(n);
    grid.append(b);
  });
  o.show(el('h2', {}, 'Levels'), grid, el('div', { class: 'row' }, button('Back', nav.title)));
}

export function pauseScreen(o: Overlay, nav: Nav): void {
  o.show(
    el('h2', {}, 'Paused'),
    el('div', { class: 'row' },
      button('Resume', nav.resume, 'primary', 'resume'),
      button('Retry', nav.retry, '', 'retry'),
      button('Levels', nav.levels, '', 'levels')),
  );
}

export function resultScreen(o: Overlay, nav: Nav, r: { cleared: boolean; levelNo: number; shots: number; stars: number; hasNext: boolean }): void {
  if (r.cleared) {
    o.show(
      el('h2', {}, 'Level cleared!'),
      el('div', { class: 'stars', 'data-testid': 'stars' }, starStr(r.stars)),
      el('p', {}, `${r.shots} shot${r.shots === 1 ? '' : 's'}`),
      el('div', { class: 'row' },
        ...(r.hasNext ? [button('Next', () => nav.play(r.levelNo + 1), 'primary', 'next')] : []),
        button('Replay', nav.retry, '', 'replay'),
        button('Levels', nav.levels, '', 'levels')),
    );
  } else {
    o.show(
      el('h2', {}, 'Level failed'),
      el('p', {}, 'A block reached the bottom.'),
      el('div', { class: 'row' },
        button('Retry', nav.retry, 'primary', 'retry'),
        button('Levels', nav.levels, '', 'levels')),
    );
  }
}
