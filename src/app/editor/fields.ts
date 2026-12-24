// One control for each type of field (DES-009 of block-madness/level-editor). Nothing here knows about pieces.
import { channelColor } from '../../sim/types';
import { el } from '../ui/screens';
import type { Field, Option, Value } from './pieces';

export interface Control { row: HTMLElement; /** Shows a new value, unless the user is typing in it. `undefined`: several values. */ sync: (v: Value | undefined) => void }
const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
const COMPASS = ['Up', 'Up and right', 'Right', 'Down and right', 'Down', 'Down and left', 'Left', 'Up and left'];
/** Compass buttons in reading order; null is the middle. */
const ROSE = [7, 0, 1, 6, null, 2, 5, 4, 3];
let ids = 0;

/** `options`: the choices now, for a list whose choices depend on the level. */
export function control(f: Field, options: Option[], value: Value | undefined, change: (v: Value) => void, done: () => void): Control {
  const id = `ed-f${++ids}`, test = `f-${f.key}`, hintId = `${id}-h`;
  const hint = f.hint ? el('small', { class: 'ed-hint', id: hintId }, f.hint) : null;
  const wire = <T extends HTMLElement>(e: T): T => { e.id = id; e.dataset.testid = test; e.dataset.key = f.key; if (hint) e.setAttribute('aria-describedby', hintId); e.addEventListener('blur', done); return e; };
  const label = (tag: 'label' | 'span' = 'label') => el(tag, tag === 'label' ? { class: 'ed-label', for: id } : { class: 'ed-label', id: `${id}-l` }, f.label);
  const rowOf = (lab: HTMLElement, body: HTMLElement, cls = '') => el('div', { class: `ed-field ${cls}` }, lab, el('div', { class: 'ed-control' }, body, ...(hint ? [hint] : [])));

  if (f.type === 'number') {
    const input = wire(el('input', { type: 'number', inputmode: 'decimal', min: String(f.min ?? 0), max: String(f.max ?? 9999), step: String(f.step ?? 1) }));
    const read = () => {
      if (!input.value.trim()) return null;
      const v = Number(input.value), whole = f.step === undefined || Number.isInteger(f.step) ? Math.round(v) : v;
      return Number.isFinite(whole) ? Math.max(f.min ?? 0, Math.min(f.max ?? 9999, whole)) : null;
    };
    let last = value;
    const sync = (v: Value | undefined) => { last = v; if (document.activeElement !== input) input.value = v === undefined ? '' : String(v); input.placeholder = v === undefined ? 'various' : ''; };
    // A number out of range isn't taken while it is typed (it may be half done); leaving the field brings it into range.
    input.addEventListener('input', () => { const v = read(); if (v !== null && v === Number(input.value)) { last = v; change(v); } });
    input.addEventListener('change', () => { const v = read(); if (v !== null && v !== last) { last = v; change(v); } input.value = last === undefined ? '' : String(last); });
    sync(value);
    return { row: rowOf(label(), el('span', { class: 'ed-num' }, input, ...(f.unit ? [el('span', { class: 'ed-unit' }, f.unit)] : []))), sync };
  }
  if (f.type === 'text' || f.type === 'note') {
    const input = wire(f.type === 'text' ? el('input', { type: 'text' }) : el('textarea', { rows: '3' }));
    const sync = (v: Value | undefined) => { if (document.activeElement !== input) input.value = String(v ?? ''); };
    input.addEventListener('input', () => change(input.value));
    sync(value);
    return { row: rowOf(label(), input, f.type === 'note' ? 'ed-wide' : ''), sync };
  }
  if (f.type === 'toggle') {
    const input = wire(el('input', { type: 'checkbox' }));
    const sync = (v: Value | undefined) => { input.indeterminate = v === undefined; input.checked = v === true; };
    input.addEventListener('change', () => { change(input.checked); done(); });
    sync(value);
    return { row: el('div', { class: 'ed-field ed-toggle' }, input, el('div', {}, label(), ...(hint ? [hint] : []))), sync };
  }
  if (f.type === 'buttons' || f.type === 'dir8') {
    const compass = f.type === 'dir8', lab = label('span');
    const items: (Option | null)[] = compass ? ROSE.map((d) => (d === null ? null : { value: String(d), label: ARROWS[d], hint: COMPASS[d] })) : options;
    const box = el('div', { class: compass ? 'ed-rose' : 'ed-buttons', role: 'group', 'aria-labelledby': `${id}-l`, 'data-testid': test });
    const btns = items.map((o) => {
      if (!o) return el('span');
      const b = el('button', { type: 'button', 'data-value': o.value, 'data-key': `${f.key}=${o.value}`, ...(o.hint ? { title: o.hint, 'aria-label': o.hint } : {}) }, o.label);
      b.addEventListener('click', () => { change(compass ? Number(o.value) : o.value); done(); });
      return b;
    });
    const sync = (v: Value | undefined) => { for (const b of btns) if (b instanceof HTMLButtonElement) b.setAttribute('aria-pressed', String(v !== undefined && b.dataset.value === String(v))); };
    box.append(...btns);
    sync(value);
    return { row: rowOf(lab, box), sync };
  }
  // A list: choice, switch, or pair.
  const sel = wire(el('select')), dot = el('i', { class: 'ed-dot' });
  const all = f.type === 'switch' && f.none !== undefined ? [{ value: '', label: f.none }, ...options] : options;
  sel.append(...all.map((o) => el('option', { value: o.value }, o.label)));
  const more = f.type === 'choice' && options.some((o) => o.hint) ? el('small', { class: 'ed-hint' }) : null;
  const sync = (v: Value | undefined) => {
    if (more) more.textContent = options.find((o) => o.value === v)?.hint ?? '';
    sel.querySelector('option[data-mixed]')?.remove();
    if (v === undefined || !all.some((o) => o.value === v)) sel.prepend(el('option', { value: '\0', 'data-mixed': '', disabled: '' }, v === undefined ? 'Various' : String(v)));
    sel.value = v === undefined || !all.some((o) => o.value === v) ? '\0' : String(v);
    dot.style.background = v ? channelColor(String(v)) : 'transparent';
  };
  sel.addEventListener('change', () => { change(sel.value); done(); });
  sync(value);
  const row = rowOf(label(), f.type === 'switch' ? el('span', { class: 'ed-num' }, dot, sel) : sel);
  if (more) sel.after(more);
  return { row, sync };
}
