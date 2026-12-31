// What keeps a level from being played, in the editor's words and with its place (DES-005 of block-madness/level-editor).
// The game's own check finds the problems; one without a translation is shown as the game words it. DOM-free.
import { readLevel, type LevelError } from '../../sim/level';
import { extent, getTok, objAt, toJson, type Board, type Draft, type ObjRef } from './model';
import { defOf, type ListId } from './objects';
import { portalUses, switchUses, type Target } from './links';
import { describe } from './pieces';

export interface Problem { text: string; at: Target }
const LEVEL: Target = { level: true };
export const placeText = (r: number, c: number): string => `row ${r}, column ${c}`;

const SETTING: Record<string, string> = {
  name: 'Name', seed: 'Seed', volley: 'Balls', meter: 'Meter size', bombBlast: 'Bomb blast', chainDamage: 'Chain damage', stars: 'Stars', lowestRow: 'Rows',
  hint: 'Hint', idea: 'Idea', intro: 'Introduces something new', waive: 'Accepted report flags', handStars: 'Reason the stars were set by hand', refill: 'Refill row', refillBack: 'Refill row of board B', midnight: 'Darkness', madness: 'Madness',
};

function translate(d: Draft, e: LevelError): Problem {
  let m: RegExpExecArray | null;
  // A cell.
  if ((m = /^(rows|back)\[(\d+)\]\[(\d+)\]$/.exec(e.path))) {
    const r = extent(d).high - Number(m[2]), c = Number(m[3]);
    let board: Board = m[1] === 'back' ? 'B' : 'A';
    if (e.message.startsWith('a rotating block')) {
      // The game names a rotating block's row the same way on both boards.
      if (!/otat/.test(describe(getTok(d, 'A', r, c))?.piece.name ?? '')) board = 'B';
      return { text: `The rotating block at ${placeText(r, c)} needs the cells above, below, left, and right of it free of blocks.`, at: { cell: { board, r, c } } };
    }
    if (e.message.startsWith('unknown token')) return { text: 'The game doesn’t know this piece. Replace it or erase it.', at: { cell: { board, r, c } } };
    return { text: `The piece at ${placeText(r, c)}: ${e.message}.`, at: { cell: { board, r, c } } };
  }
  // An object.
  if ((m = /^(walls|paddles|birds|spiders|webs)\[(\d+)\]$/.exec(e.path))) {
    const ref: ObjRef = { list: m[1] as ListId, i: Number(m[2]) }, o = objAt(d, ref), name = (o && defOf(ref.list, o).name) ?? 'Object', at: Target = { obj: ref };
    const hit = /row (\d+) col (\d+)/.exec(e.message), where = hit ? placeText(Number(hit[1]), Number(hit[2])) : '';
    if (/^overlaps/.test(e.message)) return { text: `${name}: it is on top of something at ${where}.`, at };
    if (/^would hit/.test(e.message)) return { text: `${name}: it would swing into something at ${where}.`, at };
    if (/^swings off/.test(e.message)) return { text: `${name}: it would swing off the board. Move it, shorten it, or swing it the other way.`, at };
    if (/leave/.test(e.message)) return { text: `${name}: part of it is off the board.`, at };
    if (/caged bird/.test(e.message)) return { text: `${name}: a bird that starts in a cage must be on one.`, at };
    return { text: `${name}: ${e.message}.`, at };
  }
  // Links.
  if ((m = /^portal P(\w) appears (\d+) times with (\d+) hubs/.exec(e.message))) {
    const [, l, n, hubs] = m, uses = portalUses(d)[l] ?? [], L = l.toUpperCase();
    // The count is for one board; find the board it is about.
    const on = (['A', 'B'] as const).map((b) => uses.filter((u) => u.board === b)).find((u) => u.length === Number(n) && u.filter((x) => x.hub).length === Number(hubs)) ?? uses;
    const text = Number(hubs) > 1 ? `Portal ${L} has ${hubs} hubs; it can have one.`
      : Number(hubs) ? `Portal ${L} has a hub, which needs exactly two plain portals ${L}; there ${Number(n) === 2 ? 'is 1' : `are ${Number(n) - 1}`}.`
        : Number(n) === 1 ? `Portal ${L} has no partner. Add another portal ${L}.` : `There are ${n} portals ${L}. A pair has two.`;
    return { text, at: on[0]?.at ?? LEVEL };
  }
  if ((m = /^switch S(\d) has no targets/.exec(e.message))) return { text: `Switch ${m[1]} doesn’t work anything. Put a door, gate, wall, or another piece on it.`, at: switchUses(d)[m[1]].find((u) => u.source)?.at ?? LEVEL };
  if ((m = /^channel (\d) has targets/.exec(e.message))) return { text: `Nothing works switch ${m[1]}. Add a switch or a key block with that number.`, at: switchUses(d)[m[1]].find((u) => !u.source)?.at ?? LEVEL };
  if (/breakable block$/.test(e.message)) return { text: 'There is nothing to clear yet. Add at least one breakable block.', at: LEVEL };
  if (/need a back plane/.test(e.message)) return { text: 'Tunnels and board switches need a second board.', at: LEVEL };
  if (e.path === 'webs') return { text: 'The webs hold every ball. Leave at least one to shoot.', at: { obj: { list: 'webs', i: 0 } } };
  if (e.path === 'stars' && /three must/.test(e.message)) return { text: 'Stars: three stars must take no more shots than two.', at: LEVEL };
  if (e.path === 'refill' || /may hold only steel/.test(e.message)) return { text: 'The refill row may hold only steel, bumpers, and gates without a switch.', at: LEVEL };
  if (e.path === 'waive') return { text: 'Give a reason for each accepted report flag.', at: LEVEL };
  if (e.message === 'moonlight needs midnight') return { text: 'Moonlight madness needs a dark level.', at: LEVEL };
  if (/^mirrorBack needs/.test(e.message)) return { text: 'Mirror World madness needs a second board.', at: LEVEL };
  return { text: `${SETTING[e.path] ?? (e.path || 'Level')}: ${e.message}.`, at: LEVEL };
}

export function problems(d: Draft): Problem[] {
  let errors: LevelError[];
  try { errors = readLevel(toJson(d)).errors; } catch (x) { return [{ text: `The game can’t read this level (${String(x)}).`, at: LEVEL }]; }
  const seen = new Set<string>(), out: Problem[] = [];
  for (const e of errors) {
    const p = translate(d, e), k = JSON.stringify(p);
    if (!seen.has(k)) { seen.add(k); out.push(p); }
  }
  return out;
}
