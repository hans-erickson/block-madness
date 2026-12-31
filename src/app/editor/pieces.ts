// The catalog of pieces (DES-001 of block-madness/level-editor): everything that can fill a cell, as data. A piece reads
// the game's parsed token and writes the token text, and lists its properties; the palette, the inspector, and the tests
// all work from this table, so a control exists only where a piece has that property. DOM-free.
import { ANGLED, isSteelHalf, parseToken } from '../../sim/level';
import { CHANNEL_DIRS, PLANE_CH, isAngled, type BlockKind, type Token } from '../../sim/types';

export type Value = string | number | boolean;
export type Props = Record<string, Value>;

/** `hint`: more about the choice: a tip on a button, and a line under a list while it is chosen. */
export interface Option { value: string; label: string; hint?: string }
/** Where a field is shown, for conditions that depend on more than the thing's own properties. */
export interface Ctx { twoBoards: boolean; midnight: boolean; onCage: boolean }

export interface Field {
  key: string;
  label: string;
  /**
   * `number`, `toggle`, `text`, and `note` (several lines) are typed; `choice` is a list; `buttons` is a short list shown whole;
   * `dir8` is a compass; `switch` and `pair` are lists that also show what is already linked.
   */
  type: 'number' | 'toggle' | 'text' | 'note' | 'choice' | 'buttons' | 'dir8' | 'switch' | 'pair';
  hint?: string;
  unit?: string;
  min?: number; max?: number; step?: number;
  options?: Option[];
  /** `switch`: the wording for "no switch"; without it, one must be chosen. */
  none?: string;
  /** `switch`: a property whose number can't be chosen here too. */
  not?: string;
  /** Shown only when this holds. */
  when?: (p: Props, c: Ctx) => boolean;
}

export type GroupId = 'blocks' | 'effects' | 'steel' | 'doors' | 'movers' | 'pickups' | 'lights' | 'boards';
export const GROUPS: { id: GroupId; name: string; note?: string }[] = [
  { id: 'blocks', name: 'Blocks' },
  { id: 'effects', name: 'Blocks with an effect' },
  { id: 'steel', name: 'Steel' },
  { id: 'doors', name: 'Switches, doors, and gates' },
  { id: 'movers', name: 'Things that move balls' },
  { id: 'pickups', name: 'Pickups' },
  { id: 'lights', name: 'Lights', note: 'They matter most when the level is dark.' },
  { id: 'boards', name: 'Between the boards' },
];

export interface Piece {
  id: string;
  name: string;
  group: GroupId;
  /** What it does in play, in a sentence or two. */
  about: string;
  fields: Field[];
  defaults: Props;
  read: (t: Token) => Props | null;
  write: (p: Props) => string;
  /** The same piece seen in a mirror (left and right swapped). */
  flip?: (p: Props) => Props;
  /** Makes a change legal: `p` already has it, `was` is before. */
  fix?: (p: Props, was: Props) => Props;
  /** Only on levels with two boards. */
  twoBoards?: true;
}

type BlockT = Extract<Token, { t: 'block' }>;

const HP: Field = { key: 'hp', label: 'Hit points', type: 'number', min: 1, max: 9999, hint: 'How much damage breaks it.' };
const KEY: Field = {
  key: 'key', label: 'Key for switch', type: 'switch', none: 'Not a key',
  hint: 'When the last key block with this number breaks, everything on that switch changes.',
};
const wired = (what: string): Field => ({ key: 'ch', label: 'Worked by switch', type: 'switch', none: 'No switch', hint: what });
const DIR4: Option[] = [{ value: 'up', label: '↑', hint: 'Up' }, { value: 'down', label: '↓', hint: 'Down' }, { value: 'left', label: '←', hint: 'Left' }, { value: 'right', label: '→', hint: 'Right' }];
const POLES: Option[] = [{ value: '+', label: '+', hint: 'Plus' }, { value: '-', label: '−', hint: 'Minus' }];
const POLE: Field = { key: 'pole', label: 'Side', type: 'buttons', options: POLES };
const ONOFF: Field = { key: 'start', label: 'At the start', type: 'buttons', options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }], when: (p) => !!p.ch };

const CORNERS: Option[] = [
      { value: '2', label: '◤', hint: 'Upper left' }, { value: '3', label: '◥', hint: 'Upper right' }, { value: '0', label: '◣', hint: 'Lower left' }, { value: '1', label: '◢', hint: 'Lower right' }];

/** The effects a half block can have (REQ-141), by token letter. */
const HALF_KINDS: Option[] = [
  { value: '', label: 'None' }, { value: 'b', label: 'Bomb', hint: 'Explodes, and hits the other half too.' }, { value: 'c', label: 'Chain', hint: 'Linked chain blocks take damage when it breaks.' },
  { value: 'f', label: 'Fire', hint: 'Sets the ball on fire.' }, { value: 'i', label: 'Ice', hint: 'Turns the ball to ice.' }, { value: 'w', label: 'Heavy', hint: 'The ball smashes through the next few blocks.' },
  { value: 'u', label: 'Push', hint: 'The next block the ball hits is pushed up a cell.' }, { value: 'm', label: 'Mega', hint: 'Makes the ball a Mega ball.' }, { value: 'l', label: 'Flare', hint: 'Lights a wide area on each hit.' }];
/** The effects half a steel block can have, by the letter of the block with the same effect. */
const STEEL_KINDS: Option[] = [
  { value: '', label: 'None' }, { value: 'f', label: 'Fire', hint: 'Sets the ball on fire.' }, { value: 'i', label: 'Ice', hint: 'Turns the ball to ice.' }, { value: 'w', label: 'Heavy', hint: 'The ball smashes through the next few blocks.' },
  { value: 'u', label: 'Push', hint: 'The next block the ball hits is pushed up a cell.' }, { value: 'l', label: 'Flare', hint: 'Lights a wide area on each hit.' }];
const steelHalf = (letter: Value): string => (letter === 'u' ? 'U' : letter ? `#${letter}` : '');
const HALF_LETTER: Partial<Record<BlockKind, string>> = { bomb: 'b', chain: 'c', fire: 'f', ice: 'i', heavy: 'w', push: 'u', mega: 'm', flare: 'l' };

const poleOf = (n: number | undefined): string => (n === 1 ? '+' : '-');
const at = (p: Props) => (p.ch ? `@${p.ch}` : '');
const bang = (p: Props) => (p.key ? `!${p.key}` : '');

/** A breakable block with hit points, written `<prefix><hp>`; every kind but the gem can be a key block. */
function numbered(id: string, name: string, group: GroupId, prefix: string, about: string, is: (b: BlockT) => boolean, hp = 5): Piece {
  return {
    id, name, group, about, fields: [HP, KEY], defaults: { hp, key: '' },
    read: (t) => (t.t === 'block' && !t.steel && t.slope === undefined && is(t) ? { hp: t.hp, key: t.key ?? '' } : null),
    write: (p) => `${prefix}${p.hp}${bang(p)}`,
  };
}
const kind = (k: BlockKind) => (b: BlockT) => b.kind === k;
const plain = (b: BlockT) => b.kind === 'std' && b.slope === undefined && !b.hidesSpinner && !b.tough && !b.pole;

/** A piece without properties. */
const fixed = (id: string, name: string, group: GroupId, tok: string, about: string, is: (t: Token) => boolean): Piece =>
  ({ id, name, group, about, fields: [], defaults: {}, read: (t) => (is(t) ? {} : null), write: () => tok });

/** A lamp on steel, always on a switch. */
const lamp = (id: string, name: string, letter: string, bulb: boolean, about: string): Piece => ({
  id, name, group: 'lights', about, fields: [{ key: 'ch', label: 'Worked by switch', type: 'switch' }], defaults: { ch: '1' },
  read: (t) => (t.t === 'block' && t.lamp && !!t.bulb === bulb ? { ch: t.lamp } : null), write: (p) => `${letter}@${p.ch}`,
});

const flipDir = (d: Value): number => (8 - Number(d)) % 8;
const SIDE: Record<string, string> = { left: 'right', right: 'left' };
const GATES: Record<string, string> = { up: '^', down: 'v', left: '<', right: '>', ne: '↗', nw: '↖', se: '↘', sw: '↙' };
const ELEMENT: Record<string, { kind: BlockKind; tok: string }> = {
  fire: { kind: 'fire', tok: '#f' }, ice: { kind: 'ice', tok: '#i' }, heavy: { kind: 'heavy', tok: '#w' }, flare: { kind: 'flare', tok: '#l' },
};

export const PIECES: Piece[] = [
  // Blocks
  numbered('block', 'Block', 'blocks', '', 'A plain block. The level is cleared when every breakable block is gone.', plain),
  numbered('plated', 'Plated block', 'blocks', 'k', 'Only a ball sped up by an accelerator can hurt it; bombs, lasers, and other indirect damage work as usual.', (b) => b.kind === 'std' && !!b.tough),
  numbered('spinner', 'Spinner block', 'blocks', 'p', 'Hides a spinner. Once the block breaks, the spinner scatters the balls that hit it.', (b) => b.kind === 'std' && b.hidesSpinner),
  {
    ...numbered('polar', 'Polarity block', 'blocks', '', 'A ball that hits it takes its side, plus or minus. Magnets and filters act on balls with a side.', () => false),
    fields: [POLE, HP, KEY], defaults: { pole: '+', hp: 5, key: '' },
    read: (t) => (t.t === 'block' && t.pole ? { pole: poleOf(t.pole), hp: t.hp, key: t.key ?? '' } : null),
    write: (p) => `${p.pole}${p.hp}${bang(p)}`,
  },
  {
    id: 'rotor', name: 'Rotating block', group: 'blocks',
    about: 'Turns 45° each time a ball hits it, so every other hit sends balls off at an angle. The cells above, below, left, and right of it must have no blocks.',
    fields: [HP, wired('Each time the switch flips, the block turns 45°.'), KEY], defaults: { hp: 5, ch: '', key: '' },
    read: (t) => (t.t === 'block' && t.kind === 'rotor' && !t.steel ? { hp: t.hp, ch: t.ch ?? '', key: t.key ?? '' } : null),
    write: (p) => `r${p.hp}${at(p)}${bang(p)}`,
  },
  {
    id: 'gem', name: 'Gem', group: 'blocks', about: 'An optional prize. Only a direct ball hit can hurt it, and the level can be cleared without it.',
    fields: [{ ...HP, max: 99 }], defaults: { hp: 3 },
    read: (t) => (t.t === 'block' && t.kind === 'gem' ? { hp: t.hp } : null), write: (p) => `*${Math.min(99, Number(p.hp))}`,
  },
  // Blocks with an effect
  numbered('bomb', 'Bomb', 'effects', 'b', 'When it breaks, it damages every block within two cells. How much is a level setting.', kind('bomb')),
  numbered('chain', 'Chain block', 'effects', 'c', 'When it breaks, every chain block joined to it loses hit points. How many is a level setting.', kind('chain')),
  numbered('fire', 'Fire block', 'effects', 'f', 'Sets a ball on fire: blocks that ball hits burn for a few seconds.', kind('fire')),
  numbered('ice', 'Ice block', 'effects', 'i', 'Makes a ball icy: blocks that ball hits freeze and take double damage.', kind('ice')),
  numbered('heavy', 'Heavy block', 'effects', 'w', 'Makes a ball heavy: it smashes straight through the next few blocks.', kind('heavy')),
  numbered('mega', 'Mega block', 'effects', 'm', 'Makes a ball twice the size, with double damage. A ball that is already Mega becomes Giga.', kind('mega')),
  {
    ...numbered('push', 'Push block', 'effects', 'u', 'Charges a ball. The next block the ball hits is pushed up a cell, with everything stacked on it.', () => false),
    fields: [HP, { key: 'steel', label: 'Leaves a steel push block', type: 'toggle', hint: 'When it breaks, a steel push block takes its place, so the level never runs out of them.' }, KEY],
    defaults: { hp: 5, steel: false, key: '' },
    read: (t) => (t.t === 'block' && t.kind === 'push' && !t.steel && t.slope === undefined ? { hp: t.hp, steel: !!t.hidesPush, key: t.key ?? '' } : null),
    write: (p) => `${p.steel ? 'U' : 'u'}${p.hp}${bang(p)}`,
  },
  numbered('harden', 'Hardening block', 'effects', 'h', 'Gains a hit point each time a block next to it breaks.', kind('harden')),
  numbered('spread', 'Spreading block', 'effects', 's', 'A vine. After every shot its patch grows one new vine above or beside it, or gains 1 HP if there is no room. It also grows into an empty cell when a different kind of block next to it breaks.', kind('spread')),
  {
    id: 'half', name: 'Half block', group: 'blocks', about: 'Half a block, cut along a diagonal. Its slope turns balls sideways until it breaks. Two halves that fit together can share a square.',
    fields: [
      { key: 'corner', label: 'Solid corner', type: 'buttons', options: CORNERS }, HP, { key: 'kind', label: 'Effect', type: 'choice', options: HALF_KINDS },
      { key: 'pair', label: 'The other half', type: 'choice', options: [{ value: '', label: 'Empty' }, { value: 'block', label: 'Half block', hint: 'With its own hit points and effect.' }, { value: 'steel', label: 'Steel', hint: 'It stays when the half block breaks.' }] },
      { ...HP, key: 'hp2', label: 'Other half’s hit points', when: (p) => p.pair === 'block' }, { key: 'kind2', label: 'Other half’s effect', type: 'choice', options: HALF_KINDS, when: (p) => p.pair === 'block' },
      { key: 'steel2', label: 'The steel’s effect', type: 'choice', options: STEEL_KINDS, when: (p) => p.pair === 'steel' }],
    defaults: { corner: '0', hp: 5, kind: '', pair: '', hp2: 5, kind2: '', steel2: '' },
    read: (t) => {
      if (t.t !== 'block' || t.slope === undefined || isSteelHalf(t)) return null;
      const o = t.other, steel = !!o && isSteelHalf(o);
      return { corner: String(t.slope), hp: t.hp, kind: HALF_LETTER[t.kind] ?? '', pair: !o ? '' : steel ? 'steel' : 'block',
        hp2: o && !steel ? o.hp : 5, kind2: (o && !steel && HALF_LETTER[o.kind]) || '', steel2: (o && steel && HALF_LETTER[o.kind]) || '' };
    },
    write: (p) => {
      const c = Number(p.corner), far = ANGLED[3 - c];
      return `${p.kind}${p.hp}${ANGLED[c]}${p.pair === 'block' ? `${p.kind2}${p.hp2}${far}` : p.pair === 'steel' ? steelHalf(p.steel2) + far : ''}`;
    },
    flip: (p) => ({ ...p, corner: String(Number(p.corner) ^ 1) }),
  },
  // Steel
  fixed('steel', 'Steel', 'steel', '#', 'Balls bounce off it, and nothing breaks it.', (t) => t.t === 'block' && t.kind === 'steel' && t.slope === undefined && !t.lamp && !t.beacon),
  {
    id: 'angled', name: 'Angled steel', group: 'steel', about: 'Half a steel block, cut along a diagonal. Its slope turns a ball a quarter turn. For steel beside a half block that breaks, use the piece Half block.',
    fields: [{ key: 'corner', label: 'Solid corner', type: 'buttons', options: CORNERS }, { key: 'kind', label: 'Effect', type: 'choice', options: STEEL_KINDS },
      { key: 'pair', label: 'Fill the other half', type: 'toggle', hint: 'With steel that can have another effect.' },
      { key: 'kind2', label: 'Other half’s effect', type: 'choice', options: STEEL_KINDS, when: (p) => !!p.pair }],
    defaults: { corner: '0', kind: '', pair: false, kind2: '' },
    read: (t) => (t.t === 'block' && t.slope !== undefined && isSteelHalf(t)
      ? { corner: String(t.slope), kind: HALF_LETTER[t.kind] ?? '', pair: !!t.other, kind2: (t.other && HALF_LETTER[t.other.kind]) ?? '' } : null),
    write: (p) => `${steelHalf(p.kind)}${ANGLED[Number(p.corner)]}${p.pair ? steelHalf(p.kind2) + ANGLED[3 - Number(p.corner)] : ''}`,
    flip: (p) => ({ ...p, corner: String(Number(p.corner) ^ 1) }),
  },
  {
    id: 'steelElement', name: 'Steel with an effect', group: 'steel', about: 'Never breaks, and gives every ball that hits it the effect of the matching block.',
    fields: [{ key: 'element', label: 'Effect', type: 'choice', options: [
      { value: 'fire', label: 'Fire', hint: 'Blocks the ball hits burn.' }, { value: 'ice', label: 'Ice', hint: 'Blocks the ball hits freeze and take double damage.' },
      { value: 'heavy', label: 'Heavy', hint: 'The ball smashes through the next few blocks.' }, { value: 'flare', label: 'Flare', hint: 'Lights a wide area on each hit.' }] }],
    defaults: { element: 'fire' },
    read: (t) => { if (t.t !== 'block' || !t.steel || t.slope !== undefined) return null; const e = Object.keys(ELEMENT).find((k) => ELEMENT[k].kind === t.kind); return e ? { element: e } : null; },
    write: (p) => ELEMENT[String(p.element)].tok,
  },
  fixed('steelPush', 'Steel push block', 'steel', 'U', 'Never breaks, and charges every ball that hits it: the next block the ball hits is pushed up a cell.', (t) => t.t === 'block' && t.kind === 'push' && !!t.steel && t.slope === undefined),
  {
    id: 'steelRotor', name: 'Rotating steel', group: 'steel', about: 'Never breaks, and turns 45° each time a ball hits it. The cells above, below, left, and right of it must have no blocks.',
    fields: [wired('Each time the switch flips, the block turns 45°.')], defaults: { ch: '' },
    read: (t) => (t.t === 'block' && t.kind === 'rotor' && t.steel ? { ch: t.ch ?? '' } : null), write: (p) => `R${at(p)}`,
  },
  // Switches, doors, and gates
  {
    id: 'switch', name: 'Switch', group: 'doors', about: 'The first ball of each volley that hits it changes everything with the same switch number.',
    fields: [{ key: 'ch', label: 'Switch number', type: 'switch' }, { key: 'mode', label: 'After a hit', type: 'choice', options: [
      { value: '', label: 'Stays flipped', hint: 'Until the next volley hits it.' }, { value: 't', label: 'Flips back (timer)', hint: 'By itself, after 4 seconds or at the end of the shot.' }, { value: 'x', label: 'Burns out (fuse)', hint: 'It works once, and is gone.' }] }],
    defaults: { ch: '1', mode: '' },
    read: (t) => (t.t === 'switch' && t.ch !== PLANE_CH ? { ch: t.ch, mode: t.timer ? 't' : t.fuse ? 'x' : '' } : null), write: (p) => `S${p.ch}${p.mode}`,
  },
  {
    id: 'door', name: 'Door', group: 'doors', about: 'Solid while shut, empty while open. Its switch opens and shuts it.',
    fields: [{ key: 'ch', label: 'Worked by switch', type: 'switch' },
      { key: 'start', label: 'At the start', type: 'buttons', options: [{ value: 'shut', label: 'Shut' }, { value: 'open', label: 'Open' }] },
      { key: 'and', label: 'Second switch', type: 'switch', none: 'Only one switch', not: 'ch', hint: 'With a second switch, the door is open only while both are on.', when: (p) => p.start === 'shut' }],
    defaults: { ch: '1', start: 'shut', and: '' },
    read: (t) => (t.t === 'door' && !t.pole && !t.cage ? { ch: t.ch, start: t.open ? 'open' : 'shut', and: t.and ?? '' } : null),
    write: (p) => (p.start === 'open' ? `d@${p.ch}` : `D@${p.ch}${p.and && p.and !== p.ch ? `&${p.and}` : ''}`),
    fix: (p) => (p.start === 'open' || p.and === p.ch ? { ...p, and: '' } : p),
  },
  {
    id: 'gate', name: 'One-way gate', group: 'doors', about: 'Balls pass through it one way, and bounce off it the other way.',
    fields: [{ key: 'dir', label: 'Lets balls go', type: 'buttons', options: DIR4 }, wired('Each time the switch flips, the gate turns around.')], defaults: { dir: 'up', ch: '' },
    read: (t) => (t.t === 'gate' && !isAngled(t.dir) ? { dir: t.dir, ch: t.ch ?? '' } : null), write: (p) => `${GATES[String(p.dir)]}${at(p)}`,
    flip: (p) => ({ ...p, dir: SIDE[String(p.dir)] ?? p.dir }),
  },
  {
    id: 'angledGate', name: 'Angled one-way gate', group: 'doors', about: 'A gate along the diagonal. Balls pass through it from one side, and bounce off its slant from the other.',
    fields: [{ key: 'dir', label: 'Lets balls go', type: 'buttons', options: [
      { value: 'nw', label: '↖', hint: 'Up or left' }, { value: 'ne', label: '↗', hint: 'Up or right' }, { value: 'sw', label: '↙', hint: 'Down or left' }, { value: 'se', label: '↘', hint: 'Down or right' }] },
    wired('Each time the switch flips, the gate turns around.')], defaults: { dir: 'ne', ch: '' },
    read: (t) => (t.t === 'gate' && isAngled(t.dir) ? { dir: t.dir, ch: t.ch ?? '' } : null), write: (p) => `${GATES[String(p.dir)]}${at(p)}`,
    flip: (p) => ({ ...p, dir: ({ ne: 'nw', nw: 'ne', se: 'sw', sw: 'se' } as Record<string, string>)[String(p.dir)] }),
  },
  {
    id: 'filter', name: 'Filter', group: 'doors', about: 'A doorway only for balls of its own side; it is solid for all others, also for balls with no side.',
    fields: [POLE], defaults: { pole: '+' }, read: (t) => (t.t === 'door' && t.pole ? { pole: poleOf(t.pole) } : null), write: (p) => `[${p.pole}]`,
  },
  {
    id: 'cage', name: 'Bird cage', group: 'doors', about: 'Holds a bird until its switch opens it. Put a bird on it, and choose that the bird starts in the cage.',
    fields: [{ key: 'ch', label: 'Worked by switch', type: 'switch' }], defaults: { ch: '1' }, read: (t) => (t.t === 'door' && t.cage ? { ch: t.ch } : null), write: (p) => `K@${p.ch}`,
  },
  fixed('fuseLine', 'Fuse line', 'doors', '~', 'A cord in steel. Fire lights it; the spark runs along the line, sets the blocks beside it on fire, and leaves an opening.', (t) => t.t === 'fuseLine'),
  // Things that move balls
  {
    id: 'portal', name: 'Portal', group: 'movers', about: 'A ball that enters one portal comes out of its partner, the portal with the same letter.',
    fields: [{ key: 'pair', label: 'Pair', type: 'pair' }, wired('Makes this the hub of three portals with the same letter: the switch picks which of the other two it leads to.')], defaults: { pair: 'a', ch: '' },
    read: (t) => (t.t === 'portal' ? { pair: t.pair, ch: t.ch ?? '' } : null), write: (p) => `P${p.pair}${at(p)}`,
  },
  {
    id: 'channel', name: 'Channel', group: 'movers', about: 'Balls fly into it, and all leave the same way, whichever way they came in.',
    fields: [{ key: 'dir', label: 'Sends balls', type: 'dir8' }, wired('Each time the switch flips, the channel turns 45° clockwise.')], defaults: { dir: 0, ch: '' },
    read: (t) => (t.t === 'channel' && t.alt === undefined ? { dir: t.dir, ch: t.ch ?? '' } : null), write: (p) => `C${CHANNEL_DIRS[Number(p.dir)]}${at(p)}`,
    flip: (p) => ({ ...p, dir: flipDir(p.dir) }),
  },
  {
    id: 'splitter', name: 'Splitter', group: 'movers', about: 'A channel with two ways: the first ball leaves the first way, the next ball the second way, and so on by turns.',
    fields: [{ key: 'dir', label: 'First ball goes', type: 'dir8' }, { key: 'alt', label: 'Next ball goes', type: 'dir8' }, wired('Each time the switch flips, both ways turn 45° clockwise.')],
    defaults: { dir: 7, alt: 1, ch: '' },
    read: (t) => (t.t === 'channel' && t.alt !== undefined ? { dir: t.dir, alt: t.alt, ch: t.ch ?? '' } : null),
    write: (p) => `C${CHANNEL_DIRS[Number(p.dir)]}/${CHANNEL_DIRS[Number(p.alt)]}${at(p)}`,
    flip: (p) => ({ ...p, dir: flipDir(p.dir), alt: flipDir(p.alt) }),
    // The two ways are never the same: choosing the other one's way swaps them.
    fix: (p, was) => (p.dir !== p.alt ? p : p.dir !== was.dir ? { ...p, alt: was.dir } : { ...p, dir: was.alt }),
  },
  fixed('bumper', 'Bumper', 'movers', 'O', 'A round post balls bounce off.', (t) => t.t === 'bumper'),
  fixed('accel', 'Accelerator', 'movers', 'A', 'A bumper that speeds a ball up by a quarter on each hit, up to double. Fast balls do more damage and break plated blocks.', (t) => t.t === 'accel'),
  {
    id: 'well', name: 'Gravity well', group: 'movers', about: 'Bends the paths of balls within three cells toward itself.',
    fields: [wired('The switch turns the well on and off.'), ONOFF], defaults: { ch: '', start: 'on' },
    read: (t) => (t.t === 'well' && !t.pole ? { ch: t.ch ?? '', start: t.off ? 'off' : 'on' } : null),
    write: (p) => (p.ch ? `${p.start === 'off' ? 'g' : 'G'}@${p.ch}` : 'G'), fix: (p) => (p.ch ? p : { ...p, start: 'on' }),
  },
  {
    id: 'magnet', name: 'Magnet', group: 'movers', about: 'Pulls balls of the opposite side, pushes balls of its own side, and leaves balls with no side alone.',
    fields: [POLE, wired('What it does to the magnet is the next choice.'), { key: 'start', label: 'The switch', type: 'choice', when: (p) => !!p.ch, options: [
      { value: 'on', label: 'Turns it off', hint: 'It starts on; the next flip turns it on again.' }, { value: 'off', label: 'Turns it on', hint: 'It starts off; the next flip turns it off again.' }, { value: 'swap', label: 'Swaps its side', hint: 'Plus becomes minus, and back.' }] }],
    defaults: { pole: '+', ch: '', start: 'on' },
    read: (t) => (t.t === 'well' && t.pole ? { pole: poleOf(t.pole), ch: t.ch ?? '', start: t.swap ? 'swap' : t.off ? 'off' : 'on' } : null),
    write: (p) => (p.ch ? `${p.start === 'swap' ? 'X' : p.start === 'off' ? 'm' : 'M'}${p.pole}@${p.ch}` : `M${p.pole}`), fix: (p) => (p.ch ? p : { ...p, start: 'on' }),
  },
  {
    id: 'emag', name: 'Electromagnet', group: 'movers', about: 'Solid. While on, it pulls moving walls in line with it and holds them. Balls don’t feel it.',
    fields: [wired('The switch turns the electromagnet on and off.'), ONOFF], defaults: { ch: '', start: 'on' },
    read: (t) => (t.t === 'emag' ? { ch: t.ch ?? '', start: t.off ? 'off' : 'on' } : null),
    write: (p) => (p.ch ? `${p.start === 'off' ? 'e' : 'E'}@${p.ch}` : 'E'), fix: (p) => (p.ch ? p : { ...p, start: 'on' }),
  },
  // Pickups
  fixed('ball', 'Extra ball', 'pickups', '+', 'Adds a ball to the volley for the rest of the level.', (t) => t.t === 'pickup' && !t.money && !t.pole),
  fixed('coin', 'Coin', 'pickups', 'M', 'Pays 20 mad money.', (t) => t.t === 'pickup' && !!t.money),
  {
    id: 'laser', name: 'Laser', group: 'pickups', about: 'Each ball that passes through it deals 1 damage to every block in line. It goes away after the shot that used it.',
    fields: [{ key: 'dir', label: 'Hits the whole', type: 'buttons', options: [{ value: 'h', label: '— Row', hint: 'Row' }, { value: 'v', label: '| Column', hint: 'Column' }] }], defaults: { dir: 'h' },
    read: (t) => (t.t === 'laser' ? { dir: t.dir } : null), write: (p) => (p.dir === 'v' ? 'L|' : 'L-'),
  },
  {
    id: 'ring', name: 'Polarity ring', group: 'pickups', about: 'Stays in place, and gives every ball that flies through it its side, plus or minus.',
    fields: [POLE], defaults: { pole: '+' }, read: (t) => (t.t === 'pickup' && t.pole ? { pole: poleOf(t.pole) } : null), write: (p) => `(${p.pole})`,
  },
  // Lights
  numbered('flare', 'Flare block', 'lights', 'l', 'Lights a wide area each time it is hit. A ball that hit it carries the light to the far end of the next portal.', kind('flare')),
  numbered('jar', 'Firefly jar', 'lights', 'j', 'When it breaks, fireflies wander the board and light the dark for the rest of the level.', kind('jar')),
  numbered('moon', 'Moon block', 'lights', 'o', 'Gives a ball moonlight: blocks it hits stay lit in the dark for three shots.', kind('moon')),
  fixed('beacon', 'Beacon', 'lights', 'L*', 'Steel with a lamp whose beam turns all the time.', (t) => t.t === 'block' && !!t.beacon),
  lamp('spotlight', 'Spotlight', 'L', false, 'Steel with a lamp. Each time its switch flips, a beam sweeps the board below for 5 seconds.'),
  lamp('bulb', 'Light bulb', 'B', true, 'Steel with a bulb. It lights the cells around it while its switch is on.'),
  // Between the boards
  { ...fixed('tunnel', 'Tunnel', 'boards', 'T', 'At the same cell on both boards. A ball that enters it goes on playing on the other board.', (t) => t.t === 'tunnel'), twoBoards: true },
  { ...fixed('boardSwitch', 'Board switch', 'boards', 'F', 'At the same cell on both boards. A hit brings the other board to the front.', (t) => t.t === 'switch' && t.ch === PLANE_CH), twoBoards: true },
];

const BY_ID = new Map(PIECES.map((p) => [p.id, p]));
export const pieceById = (id: string): Piece => BY_ID.get(id)!;

export interface Described { piece: Piece; props: Props }
const cache = new Map<string, Described | null>();
/** The piece a token stands for, with its properties; null for an empty cell or a token the game doesn't know. */
export function describe(tok: string): Described | null {
  let d = cache.get(tok);
  if (d === undefined) {
    d = null;
    const t = parseToken(tok);
    if (t) for (const piece of PIECES) { const props = piece.read(t); if (props) { d = { piece, props }; break; } }
    cache.set(tok, d);
  }
  return d && { piece: d.piece, props: { ...d.props } };
}
export const tokenOf = (id: string, p: Props): string => pieceById(id).write(p);

/** One property changed, and the rest made to fit it. */
export function withProp(piece: Piece, p: Props, key: string, v: Value): Props {
  const next = { ...p, [key]: v };
  return piece.fix ? piece.fix(next, p) : next;
}
export function setTokProp(tok: string, key: string, v: Value): string {
  const d = describe(tok);
  return d && d.piece.fields.some((f) => f.key === key) ? d.piece.write(withProp(d.piece, d.props, key, v)) : tok;
}
export function flipToken(tok: string): string {
  const d = describe(tok);
  return d?.piece.flip ? d.piece.write(d.piece.flip(d.props)) : tok;
}
/** Another piece in its place, keeping the properties both have (when the value means something there). */
export function convert(tok: string, id: string): string {
  const to = pieceById(id), from = describe(tok), p: Props = { ...to.defaults };
  for (const f of to.fields) {
    const v = from?.props[f.key];
    if (v === undefined || typeof v !== typeof p[f.key]) continue;
    if (f.options && !f.options.some((o) => o.value === v)) continue;
    if (f.type === 'switch' && !v && f.none === undefined) continue;
    p[f.key] = v;
  }
  return to.write(to.fix ? to.fix(p, to.defaults) : p);
}
export const visibleFields = (fields: Field[], p: Props, c: Ctx): Field[] => fields.filter((f) => !f.when || f.when(p, c));
export const pieceFits = (p: Piece, twoBoards: boolean): boolean => !p.twoBoards || twoBoards;
