// Effects viewer (REQ-053, DES-022, DEC-020): plays one effect at a time, with its sound, on a
// small staged board. Opened only from the dev server started with `./run.sh fx` (VITE_FX=1);
// the production build leaves this module out.
import { canFireMutual, fire, fireMutual, step } from '../sim/sim';
import { DT, type GameEvent, type World } from '../sim/types';
import { AudioFx } from './audio';
import { playEffects } from './fx';
import { SPEED_MIN_LOG2, VIEWER, labelOf, statusOf, speedAt, speedLabel, type Staged } from './fx-scripts';
import { MADNESS_COLOR, Renderer } from './render/renderer';
import { MADNESS_NAME } from './madness';
import { fxNoteText, type FxNote } from './note-text';
import { Hud, Overlay, el, noteScreen } from './ui/screens';

const ICON = {
  prev: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',
  replay: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 5V1L7 6l5 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>',
  // A dotted curve ending in a ball.
  // A 2 × 2 grid of tiles: the list of every effect.
  list: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>',
  // A pencil: write a note.
  note: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M3 17.25V21h3.75L17.8 9.94l-3.75-3.75zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75z"/></svg>',
  paths: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="2 3" stroke-linecap="round" d="M3 21C5 11 12 7 16 7"/><circle cx="19" cy="7" r="3" fill="currentColor"/></svg>',
};

const SPEED_KEY = 'block-madness.fx-speed';

function iconButton(icon: string, tip: string, testId: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', { class: 'fx-btn', title: tip, 'aria-label': tip, 'data-testid': testId });
  b.innerHTML = icon;
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return b;
}

export class FxViewer {
  private renderer: Renderer;
  private audio = new AudioFx();
  private hud = new Hud({ pause() {}, ff() {}, recall() {} });
  private label = el('div', { class: 'fx-label', 'data-testid': 'fx-label' });
  private toast = el('div', { class: 'toast' });
  private index = 0;
  private staged: Staged | null = null;
  private simLeft = 0;
  private simT = 0;
  private acc = 0;
  private lastT = 0;
  /** Playback speed: the simulation, and every animation, run at this fraction of real time. */
  private speed = 1;
  private speedInput = el('input', {
    type: 'range', min: String(SPEED_MIN_LOG2), max: '0', step: '0.5', value: '0', class: 'fx-speed',
    title: 'Playback speed', 'aria-label': 'Playback speed', 'data-testid': 'fx-speed',
  }) as HTMLInputElement;
  /** Ball paths (off by default): one polyline per ball segment, split where a ball jumps (portals). */
  private showPaths = false;
  private traces = new Map<number, { x: number; y: number }[][]>();
  private pathsBtn = iconButton(ICON.paths, 'Show ball paths', 'fx-paths', () => this.togglePaths());
  private speedText = el('span', { class: 'fx-speed-text', 'data-testid': 'fx-speed-text' });
  /** Random access (the list panel): a filter box and one card per entry, with a thumbnail. */
  private listPanel = el('div', { class: 'fx-list', 'data-testid': 'fx-list-panel', role: 'dialog', 'aria-label': 'All effects' });
  private filter = el('input', { type: 'search', class: 'fx-filter', placeholder: 'Filter effects', 'aria-label': 'Filter effects', 'data-testid': 'fx-filter' }) as HTMLInputElement;
  private cards: HTMLButtonElement[] = [];
  private thumbs: HTMLImageElement[] = [];
  private thumbNext = -1;
  /** The play-test note box (REQ-080): while it is open, playback holds still and the viewer's keys wait. */
  private overlay = new Overlay();
  private noteOpen = false;
  private toastTimer = 0;

  constructor(root: HTMLElement) {
    const canvas = el('canvas');
    const stageBox = el('div', { class: 'stage' }, canvas);
    const bar = el('div', { class: 'fx-bar' },
      iconButton(ICON.prev, 'Previous effect', 'fx-prev', () => this.go(-1)),
      iconButton(ICON.replay, 'Replay effect', 'fx-replay', () => this.go(0)),
      iconButton(ICON.next, 'Next effect', 'fx-next', () => this.go(1)),
      iconButton(ICON.list, 'All effects (L)', 'fx-list', () => this.toggleList()),
      this.pathsBtn,
      iconButton(ICON.note, 'Write a note (N)', 'fx-note', () => this.openNote()),
      el('label', { class: 'fx-speed-box' }, this.speedInput, this.speedText));
    this.pathsBtn.setAttribute('aria-pressed', 'false');
    this.speedInput.addEventListener('input', () => this.setSpeed(Number(this.speedInput.value)));
    this.speedInput.addEventListener('pointerdown', (e) => e.stopPropagation());
    let saved = 0;
    try { saved = Number(localStorage.getItem(SPEED_KEY) ?? '0') || 0; } catch { /* storage unavailable */ }
    this.setSpeed(saved);
    this.hud.root.classList.add('fx-hud');
    this.toast.hidden = true;
    this.toast.dataset.testid = 'fx-toast';
    this.buildList();
    root.append(el('div', { class: 'game fx' }, this.label, this.hud.root, stageBox, this.toast, bar, this.listPanel, this.overlay.root));
    this.overlay.hide();
    this.renderer = new Renderer(canvas);
    const onResize = () => this.renderer.resize();
    window.addEventListener('resize', onResize);
    new ResizeObserver(onResize).observe(stageBox);
    onResize();
    // Browsers start audio only after a gesture: the first click unlocks it and replays.
    root.addEventListener('pointerdown', () => this.audio.unlock(), { capture: true });
    window.addEventListener('keydown', (e) => {
      if (this.noteOpen) return; // the note box has the keys
      if (!this.listPanel.hidden) {
        // The list is open: Escape (or L outside the filter box) closes it; Enter picks the first match.
        if (e.key === 'Escape' || ((e.key === 'l' || e.key === 'L') && e.target !== this.filter)) { e.preventDefault(); this.toggleList(false); }
        else if (e.key === 'Enter') { const first = this.cards.find((c) => !c.hidden); if (first) first.click(); }
        return;
      }
      if (e.target === this.speedInput) return; // the focused slider steps itself with the arrow keys
      if (e.key === 'ArrowLeft') this.go(-1);
      else if (e.key === 'ArrowRight') this.go(1);
      else if (e.key === ' ') { e.preventDefault(); this.go(0); }
      else if (e.key === 'p' || e.key === 'P') this.togglePaths();
      else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); this.openNote(); }
      else if (e.key === 'l' || e.key === 'L') { e.preventDefault(); this.toggleList(true); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.setSpeed(Number(this.speedInput.value) + (e.key === 'ArrowUp' ? 0.5 : -0.5));
      }
      else return;
      this.audio.unlock();
    });
    this.go(0);
    requestAnimationFrame((t) => this.frame(t));
  }

  /** Set the playback speed from a slider position (log2 of the speed); it is kept across entries and reloads. */
  setSpeed(log2: number): void {
    const v = Math.min(0, Math.max(SPEED_MIN_LOG2, Math.round(log2 * 2) / 2));
    this.speedInput.value = String(v);
    this.speed = speedAt(v);
    this.speedText.textContent = speedLabel(this.speed);
    try { localStorage.setItem(SPEED_KEY, String(v)); } catch { /* storage unavailable */ }
  }

  /** Turn the ball-path traces on or off; the button shows the state (aria-pressed) and its tooltip says what a click does. */
  togglePaths(): void {
    this.showPaths = !this.showPaths;
    this.pathsBtn.setAttribute('aria-pressed', String(this.showPaths));
    const tip = this.showPaths ? 'Hide ball paths' : 'Show ball paths';
    this.pathsBtn.title = tip;
    this.pathsBtn.setAttribute('aria-label', tip);
  }

  /** The list panel: a filter box over a grid of cards (thumbnail, number, and name), one per entry. */
  private buildList(): void {
    const grid = el('div', { class: 'fx-grid' });
    VIEWER.forEach((entry, i) => {
      const img = el('img', { class: 'fx-thumb', alt: '' }) as HTMLImageElement;
      const status = statusOf(entry.id);
      const card = el('button', { class: 'fx-card', 'data-testid': `fx-item-${i + 1}`, title: labelOf(entry) },
        img, el('span', { class: 'fx-card-text' }, el('b', {}, `${i + 1}`), ` ${entry.name}`, ...(status ? [el('i', { class: status === 'Idea' ? 'idea' : 'planned' }, status)] : []))) as HTMLButtonElement;
      card.addEventListener('click', (e) => { e.stopPropagation(); this.toggleList(false); this.index = i; this.go(0); });
      this.cards.push(card);
      this.thumbs.push(img);
      grid.append(card);
    });
    this.filter.addEventListener('input', () => {
      const q = this.filter.value.trim().toLowerCase();
      VIEWER.forEach((entry, i) => { this.cards[i].hidden = !!q && !`${i + 1} ${labelOf(entry)}`.toLowerCase().includes(q); });
    });
    const close = iconButton(ICON.close, 'Close (Esc)', 'fx-list-close', () => this.toggleList(false));
    this.listPanel.append(el('div', { class: 'fx-list-head' }, this.filter, close), grid);
    this.listPanel.hidden = true;
    this.listPanel.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  /** Open or close the list; opening marks and shows the current entry and starts drawing thumbnails. */
  toggleList(open = this.listPanel.hidden): void {
    this.listPanel.hidden = !open;
    if (!open) return;
    this.cards.forEach((c, i) => c.setAttribute('aria-current', String(i === this.index)));
    this.cards[this.index].scrollIntoView({ block: 'center' });
    this.filter.focus();
    if (this.thumbNext < 0) { this.thumbNext = 0; setTimeout(() => this.drawThumbs(), 0); }
  }

  /**
   * Thumbnails, one entry per task so the list stays responsive: each entry is staged on a small hidden
   * renderer, played silently for a moment so its effect is under way, and kept as an image.
   */
  private thumbRenderer: Renderer | null = null;
  private drawThumbs(): void {
    if (this.thumbNext >= VIEWER.length) return;
    if (!this.thumbRenderer) {
      const c = el('canvas');
      document.body.append(el('div', { class: 'fx-thumb-stage', 'aria-hidden': 'true' }, c));
      this.thumbRenderer = new Renderer(c);
      this.thumbRenderer.resize();
    }
    const i = this.thumbNext++;
    try { this.thumbs[i].src = this.thumbOf(i); } catch { /* a thumbnail is a convenience: leave it blank */ }
    setTimeout(() => this.drawThumbs(), 0);
  }
  private thumbOf(i: number): string {
    const r = this.thumbRenderer!, s = VIEWER[i].stage(), w = s.world;
    const mute = new AudioFx();
    mute.muted = true;
    r.setLevel(w);
    if (s.events.length) playEffects(r, mute, s.events);
    const FRAME = 1 / 30;
    const total = Math.min(1.2, Math.max(0.25, s.simulate * 0.5));
    let simLeft = s.simulate, t = 0, acc = 0;
    for (let f = 0; f * FRAME < total; f++) {
      acc += FRAME;
      const ev: GameEvent[] = [];
      while (acc >= DT && simLeft > 0 && w.phase === 'flying') {
        ev.push(...step(w));
        acc -= DT; simLeft -= DT; t += DT;
        if (s.mutualAt !== undefined && t >= s.mutualAt && canFireMutual(w)) ev.push(...fireMutual(w, { x: 0.5, y: -0.866 }));
      }
      if (ev.length) playEffects(r, mute, ev);
      r.draw(w, { preview: null, aiming: false, cancel: false, aimingMutual: false, mutualHeld: w.mutual.held, showFps: null }, FRAME);
    }
    return r.canvasDataUrl();
  }

  /** Add each moving ball's position to its trace (recorded even while hidden, so toggling on shows the whole path). */
  private record(w: World): void {
    for (const b of w.balls) {
      if (b.state !== 'flying' && b.state !== 'falling') continue;
      let segs = this.traces.get(b.id);
      if (!segs) { segs = [[]]; this.traces.set(b.id, segs); }
      let seg = segs[segs.length - 1];
      const last = seg[seg.length - 1];
      if (last) {
        const dx = b.x - last.x, dy = b.y - last.y, d2 = dx * dx + dy * dy;
        if (d2 < 9) continue; // under 3 units: nothing new to draw
        if (d2 > 80 * 80) { seg = []; segs.push(seg); } // a portal jump starts a new segment
      }
      if (this.traceCount < 60000) { seg.push({ x: b.x, y: b.y }); this.traceCount++; }
    }
  }
  private traceCount = 0;

  /**
   * The play-test note box (REQ-080, DES-042): playback holds still at this moment, and Done saves the note
   * through the dev server as a text file naming the entry and the moment. No snapshot: every entry is
   * staged the same way each time, so the entry and the time say where the note belongs.
   */
  openNote(): void {
    const s = this.staged;
    if (!s || this.noteOpen) return;
    this.toggleList(false);
    this.noteOpen = true;
    const entry = VIEWER[this.index];
    const n: Omit<FxNote, 'note'> = {
      format: 'block-madness-fx-note', id: entry.id, index: this.index + 1, count: VIEWER.length, label: labelOf(entry),
      time: Math.round(this.simT * 100) / 100, simulate: s.simulate, speed: speedLabel(this.speed), created: new Date().toISOString(),
    };
    const close = () => { this.noteOpen = false; this.overlay.hide(); };
    noteScreen(this.overlay, `${n.index}. ${n.label} · ${n.time.toFixed(2)} s`, (text) => {
      close();
      if (text.trim()) void this.sendNote({ ...n, note: text }).then((msg) => this.flash(msg));
    }, close, 'Saved as a text file naming this entry and moment.');
  }

  /** Post a note to the dev server (snapshots/<time>-fx-<entry>.txt), or download it as text. */
  private async sendNote(n: FxNote): Promise<string> {
    try {
      const r = await fetch('__note', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(n) });
      if (r.ok) return `Note saved: snapshots/${((await r.json()) as { name: string }).name}`;
    } catch { /* no dev server: download instead */ }
    const name = `fx-note-${n.id}-${n.created.replace(/[:.]/g, '-')}.txt`;
    const a = el('a', { href: URL.createObjectURL(new Blob([fxNoteText(n)], { type: 'text/plain' })), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    return `Note downloaded: ${name}`;
  }

  /** Show a message in the toast for a few seconds, then put back the entry's own text (its madness line), if any. */
  private flash(msg: string): void {
    clearTimeout(this.toastTimer);
    this.toast.textContent = msg;
    this.toast.hidden = false;
    this.toastTimer = window.setTimeout(() => {
      const m = this.staged?.madness;
      this.toast.textContent = m?.text ?? '';
      this.toast.hidden = !m;
    }, 3000);
  }

  /** Move by `d` entries (0 replays the current one) and play it from the start. */
  go(d: number): void {
    this.index = (this.index + d + VIEWER.length) % VIEWER.length;
    const entry = VIEWER[this.index];
    this.label.textContent = `${this.index + 1} / ${VIEWER.length} · ${labelOf(entry)}`;
    const s = entry.stage();
    this.staged = s;
    this.simLeft = s.simulate;
    this.simT = 0;
    this.acc = 0;
    this.traces.clear();
    this.traceCount = 0;
    this.renderer.setLevel(s.world);
    for (const b of this.hud.root.querySelectorAll('.mad-burst')) b.remove(); // leftovers from the previous entry
    this.showHud(s.world);
    clearTimeout(this.toastTimer);
    this.toast.hidden = !s.madness;
    this.toast.textContent = s.madness?.text ?? '';
    this.play(s.events);
    if (s.madness) s.madness.kinds.forEach((k, i) => this.hud.madnessBurst(MADNESS_COLOR[k], i));
  }

  private play(ev: GameEvent[]): void {
    if (ev.length) playEffects(this.renderer, this.audio, ev);
  }

  private showHud(w: World): void {
    this.hud.set(0, 'Effects viewer', w.shot, w.volley,
      w.meters.map((m) => ({ fill: m.ready ? 1 : m.value / m.cap, ready: m.ready, color: MADNESS_COLOR[m.type], label: MADNESS_NAME[m.type] })), w.mutual.held);
  }

  private frame(t: number): void {
    // Slow motion scales game time; sounds still play at their normal pitch and length.
    // An open note box holds everything still, so the note is written against the moment it describes.
    const dt = (this.lastT ? Math.min(0.05, (t - this.lastT) / 1000) : 0) * (this.noteOpen ? 0 : this.speed);
    this.lastT = t;
    const s = this.staged;
    if (s) {
      const w = s.world;
      if (s.again && !this.noteOpen && this.simLeft > 0 && w.phase === 'aiming') this.play(fire(w, s.again));
      if (this.simLeft > 0 && w.phase === 'flying') {
        this.acc += dt;
        const ev: GameEvent[] = [];
        while (this.acc >= DT && this.simLeft > 0 && w.phase === 'flying') {
          ev.push(...step(w));
          this.record(w);
          this.acc -= DT;
          this.simLeft -= DT;
          this.simT += DT;
          if (s.mutualAt !== undefined && this.simT >= s.mutualAt && canFireMutual(w)) ev.push(...fireMutual(w, { x: 0.5, y: -0.866 }));
        }
        this.play(ev);
      }
      this.showHud(w);
      // CSS animations (the HUD's "MADNESS!" burst) follow the playback speed too.
      const rate = this.noteOpen ? 0 : this.speed;
      for (const an of document.getAnimations()) if (an.playbackRate !== rate) an.playbackRate = rate;
      this.renderer.draw(w, { preview: null, aiming: false, cancel: false, aimingMutual: false, mutualHeld: w.mutual.held, showFps: null,
        traces: this.showPaths ? [...this.traces.values()].flat() : undefined }, dt);
    }
    requestAnimationFrame((tt) => this.frame(tt));
  }
}
