// The level's own settings (DES-009 of block-madness/level-editor), as the same kind of fields as a piece's: which there
// are depends on the level, so a setting is shown only when it does something there. DOM-free.
import { MADNESS_CAP, PAIR_MADNESS, type MadnessKind } from '../../sim/types';
import { MADNESS_NAME, MADNESS_TEXT } from '../madness';
import { hasPiece, madnessChoices } from './links';
import { objsOf, type Draft } from './model';
import type { Field, Option, Value } from './pieces';

export interface Section { id: string; title: string; fields: Field[]; folded?: boolean; about?: string }

/** The level report's flags, and what each says about a level. */
const FLAGS: Record<string, string> = {
  'flat-aim': 'Aim hardly matters', 'long-watch': 'Long shots to watch', 'plain-grid': 'Few kinds of piece', 'portal-loop': 'Balls loop through portals',
  'easy-gem': 'The gem comes by luck', 'gem-sight': 'The gem is in plain sight', 'rare-madness': 'Madness seldom comes', 'lone-chain': 'Chain blocks with no chain',
};
/** Fields the editor shows or that belong to the format's bookkeeping; any other is listed as kept. */
const KNOWN = ['name', 'seed', 'volley', 'madness', 'stars', 'hint', 'idea', 'meter', 'midnight', 'owls', 'bombBlast', 'chainDamage', 'seal', 'locked', 'cross', 'refill', 'refillBack', 'intro', 'handStars', 'waive', 'walls', 'paddles', 'birds', 'spiders', 'webs'];
export const keptFields = (d: Draft): string[] => Object.keys(d.rest).filter((k) => !KNOWN.includes(k));

const kinds = (d: Draft): MadnessKind[] => [d.rest.madness ?? 'mitosis'].flat().map((k: string) => (['rotating', 'cycle'].includes(k) ? 'myriad' : k)) as MadnessKind[];
const pairable = (k: string) => (PAIR_MADNESS as string[]).includes(k);
const madOptions = (d: Draft, pair: boolean): Option[] => madnessChoices(d, pair).map((k) => ({ value: k, label: MADNESS_NAME[k] }));
/** What a madness does, without its "Name madness!" and the "next shot" of the announcement in the game. */
const madHint = (k: string): string => MADNESS_TEXT[k as MadnessKind]?.replace(/^[^!]*!\s*/, '') ?? '';

export function sections(d: Draft): Section[] {
  const ks = kinds(d), myriad = (ks[0] as string) === 'myriad', two = ks.length === 2;
  const effects: Field[] = [
    ...(hasPiece(d, 'bomb') ? [{ key: 'bombBlast', label: 'Bomb blast', type: 'number' as const, min: 1, max: 99, unit: 'damage', hint: 'To blocks next to a bomb; half of it, rounded up, two cells away.' }] : []),
    ...(hasPiece(d, 'chain') ? [{ key: 'chainDamage', label: 'Chain damage', type: 'number' as const, min: 1, max: 99, unit: 'damage', hint: 'To the rest of a chain when one of its blocks breaks.' }] : []),
    ...(objsOf(d, 'birds').length && !d.rest.midnight ? [{ key: 'owls', label: 'Draw birds as owls', type: 'toggle' as const, hint: 'They behave the same. Dark levels always have owls.' }] : []),
  ];
  return [
    { id: 'level', title: 'Level', fields: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'hint', label: 'Hint', type: 'note', hint: 'Shown to the player when the level starts.' },
      { key: 'volley', label: 'Balls', type: 'number', min: 1, max: 99, hint: 'How many balls each shot fires at the start.' },
      { key: 'three', label: '★★★ within', type: 'number', min: 1, max: 99, unit: 'shots' },
      { key: 'two', label: '★★ within', type: 'number', min: 1, max: 99, unit: 'shots' },
    ] },
    { id: 'madness', title: 'Madness', fields: [
      { key: 'madMode', label: 'The meter gives', type: 'buttons', options: [{ value: 'one', label: 'One type' }, { value: 'two', label: 'Two together' }, { value: 'myriad', label: 'Myriad', hint: 'A different type each time the meter fills' }] },
      ...(myriad ? [] : [{ key: 'mad1', label: two ? 'First type' : 'Type', type: 'choice' as const, options: madOptions(d, two), hint: madHint(ks[0]) }]),
      ...(two ? [{ key: 'mad2', label: 'Second type', type: 'choice' as const, options: madOptions(d, true), hint: madHint(ks[1]) }] : []),
      { key: 'meter', label: 'Meter size', type: 'number', min: 5, max: 200, step: 5, unit: '% of usual', hint: myriad || !MADNESS_CAP[ks[0]] ? 'A smaller meter fills sooner.' : 'A smaller meter fills sooner, so the madness comes more often.' },
    ] },
    { id: 'light', title: 'Darkness', fields: [{
      key: 'midnight', label: 'Light', type: 'choice', hint: d.rest.midnight ? 'The dark part is seen only where balls and lamps light it. The editor shows it lit.' : undefined,
      options: [{ value: '', label: 'Lit' }, { value: 'on', label: d.b ? 'Dark (Midnight), both' : 'Dark (Midnight)' }, ...(d.b ? [{ value: 'A', label: 'Board A dark' }, { value: 'B', label: 'Board B dark' }] : [])],
    }] },
    ...(effects.length ? [{ id: 'effects', title: 'Pieces on this level', fields: effects }] : []),
    { id: 'tornado', title: 'Tornado', folded: true, about: 'The tornado comes for balls trapped where they can do nothing.', fields: [
      { key: 'locked', label: 'Skips locked rooms', type: 'toggle', hint: 'It sets no ball down in a room that can\'t be reached from below yet.' },
      { key: 'seal', label: 'Seals emptied rooms', type: 'toggle', hint: 'It fills the gates into an empty room with rubble, so no ball gets back in.' },
      ...(d.b ? [{ key: 'cross', label: 'Way to the other board', type: 'choice' as const, options: [{ value: '', label: 'The usual' }, { value: 'side', label: 'Around the side' }, { value: 'tunnel', label: 'Through a tunnel' }, { value: 'drop', label: 'Drops the balls into a tunnel' }] }] : []),
    ] },
    { id: 'refill', title: d.b ? 'Refill row, board A' : 'Refill row', folded: true, about: 'Each time the rows come down, the empty cells of the new top row take this pattern.', fields: [] },
    ...(d.b ? [{ id: 'refillBack', title: 'Refill row, board B', folded: true, about: 'The same, for the second board.', fields: [] }] : []),
    { id: 'notes', title: 'Design notes and report', folded: true, about: 'Never shown to the player.', fields: [
      { key: 'idea', label: 'Idea', type: 'note', hint: 'What the level is about, in a sentence.' },
      { key: 'intro', label: 'Introduces something new', type: 'toggle', hint: 'It may then be easier than the levels around it.' },
      { key: 'seed', label: 'Seed', type: 'number', min: 0, max: 999999999, hint: 'Decides the level’s chance events, the same way every time.' },
      { key: 'handStars', label: 'Stars set by hand because', type: 'text', hint: 'With a reason here, the star tool leaves the limits alone.' },
      ...Object.entries(FLAGS).flatMap(([k, label]): Field[] => [
        { key: `waive:${k}`, label: `Accept: ${label}`, type: 'toggle' }, ...(d.rest.waive?.[k] !== undefined ? [{ key: `why:${k}`, label: 'Reason', type: 'text' as const }] : []),
      ]),
    ] },
  ];
}

export function getSetting(d: Draft, key: string): Value {
  const o = d.rest, ks = kinds(d);
  switch (key) {
    case 'three': case 'two': return o.stars?.[key] ?? 1;
    case 'madMode': return (ks[0] as string) === 'myriad' ? 'myriad' : ks.length === 2 ? 'two' : 'one';
    case 'mad1': return ks[0];
    case 'mad2': return ks[1] ?? '';
    case 'meter': return Math.round((o.meter ?? 1) * 100);
    case 'midnight': return o.midnight === true ? 'on' : o.midnight || '';
    case 'bombBlast': return o.bombBlast ?? 5;
    case 'chainDamage': return o.chainDamage ?? 3;
    case 'seal': case 'locked': case 'owls': case 'intro': return o[key] === true;
    case 'volley': case 'seed': return o[key] ?? 1;
  }
  if (key.startsWith('waive:')) return o.waive?.[key.slice(6)] !== undefined;
  if (key.startsWith('why:')) return o.waive?.[key.slice(4)] ?? '';
  return o[key] ?? '';
}

export function setSetting(d: Draft, key: string, v: Value): void {
  const o = d.rest, ks = kinds(d), other = (k: string) => madnessChoices(d, true).find((x) => x !== k)!;
  const put = (k: string, x: unknown) => { if (x === '' || x === false || x === undefined) delete o[k]; else o[k] = x; };
  switch (key) {
    case 'three': case 'two': {
      const s = { three: 1, two: 1, ...o.stars, [key]: Number(v) };
      if (s.three > s.two) s[key === 'three' ? 'two' : 'three'] = Number(v); // the other limit gives way
      o.stars = s; return;
    }
    case 'madMode': {
      const first = (ks[0] as string) === 'myriad' ? 'mitosis' : ks[0], one = pairable(first) ? first : 'mitosis';
      o.madness = v === 'myriad' ? 'myriad' : v === 'two' ? [one, ks[1] ?? other(one)] : first; return;
    }
    case 'mad1': o.madness = ks.length === 2 ? [v, v === ks[1] ? ks[0] : ks[1]] : v; return;
    case 'mad2': o.madness = [v === ks[0] ? ks[1] : ks[0], v]; return;
    case 'meter': put('meter', Number(v) === 100 ? undefined : Number(v) / 100); return;
    case 'midnight':
      put('midnight', v === 'on' ? true : v);
      if (!v && ks.includes('moonlight')) o.madness = ks.find((k) => k !== 'moonlight') ?? 'mitosis';
      return;
    case 'name': o.name = v; return;
  }
  if (key.startsWith('waive:') || key.startsWith('why:')) {
    const k = key.slice(key.indexOf(':') + 1), w = { ...o.waive };
    if (key.startsWith('why:')) w[k] = String(v); else if (v) w[k] = 'Accepted on purpose.'; else delete w[k];
    put('waive', Object.keys(w).length ? w : undefined);
    return;
  }
  put(key, v);
}

/** What the refill row may hold, for its editor; the game takes no switches or blocks there (REQ-092 of block-madness). */
export const REFILL_TOKENS = ['.', '#', '◣', '◢', '◤', '◥', 'O', '^', 'v', '<', '>'];
/** Each board has its own. */
export type RefillKey = 'refill' | 'refillBack';
export const refillRow = (d: Draft, key: RefillKey = 'refill'): string[] => {
  const t = typeof d.rest[key] === 'string' ? d.rest[key].trim().split(/\s+/) : [];
  return Array.from({ length: 15 }, (_, i) => t[i] ?? '.');
};
export function setRefill(d: Draft, key: RefillKey, c: number, tok: string): void {
  const row = refillRow(d, key);
  row[c] = tok;
  if (row.every((t) => t === '.')) delete d.rest[key]; else d.rest[key] = row.join(' ');
}
