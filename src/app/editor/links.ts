// What is linked to what (DES-004 of block-madness/level-editor): switch numbers and portal letters, for the lists that
// offer them and for finding a piece's partners. DOM-free.
import { EXPERIMENTAL_MADNESS, MADNESS_ORDER, PAIR_MADNESS, type MadnessKind } from '../../sim/types';
import { eachCell, eachObj, type Board, type Draft, type ObjRef } from './model';
import { defOf } from './objects';
import { describe } from './pieces';

/** A place in the level: a cell, an object, or the level's settings. */
export type Target = { cell: { board: Board; r: number; c: number } } | { obj: ObjRef } | { level: true };
export interface Use { at: Target; name: string; /** It works the switch number, rather than being worked by it. */ source: boolean }

export const SWITCHES = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
export const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');

export function switchUses(d: Draft): Record<string, Use[]> {
  const out: Record<string, Use[]> = Object.fromEntries(SWITCHES.map((n) => [n, []]));
  const add = (n: unknown, u: Use) => { if (typeof n === 'string' && out[n]) out[n].push(u); };
  eachCell(d, (tok, r, c, board) => {
    const x = describe(tok);
    if (!x) return;
    const at: Target = { cell: { board, r, c } };
    if (x.props.key) add(x.props.key, { at, name: 'Key block', source: true });
    add(x.props.ch, { at, name: x.piece.name, source: x.piece.id === 'switch' });
    add(x.props.and, { at, name: x.piece.name, source: false });
  });
  eachObj(d, (o, ref) => add(o.ch, { at: { obj: ref }, name: defOf(ref.list, o).name, source: false }));
  return out;
}
export function portalUses(d: Draft): Record<string, (Use & { board: Board; hub: boolean })[]> {
  const out: Record<string, (Use & { board: Board; hub: boolean })[]> = {};
  eachCell(d, (tok, r, c, board) => {
    const x = describe(tok);
    if (x?.piece.id === 'portal') (out[String(x.props.pair)] ??= []).push({ at: { cell: { board, r, c } }, name: x.props.ch ? 'Portal hub' : 'Portal', source: false, board, hub: !!x.props.ch });
  });
  return out;
}

const plural = (name: string, n: number): string => {
  const s = name.toLowerCase();
  return n === 1 ? `1 ${s}` : `${n} ${/(ch|s|sh|x)$/.test(s) ? `${s}es` : s === 'rotating steel' ? s : `${s}s`}`;
};
/** "1 switch, 2 doors", what works it first. */
export function usesText(uses: Use[]): string {
  const n = new Map<string, number>();
  for (const u of [...uses.filter((x) => x.source), ...uses.filter((x) => !x.source)]) n.set(u.name, (n.get(u.name) ?? 0) + 1);
  return [...n].map(([name, k]) => plural(name, k)).join(', ');
}
/** The list of switch numbers, each with what is on it. */
export function switchOptions(d: Draft): { value: string; label: string }[] {
  const uses = switchUses(d);
  return SWITCHES.map((n) => ({ value: n, label: `${n} · ${usesText(uses[n]) || 'not used yet'}` }));
}
/** The letters in use and the next free one, each with how complete it is. A pair is on one board. */
export function pairOptions(d: Draft, mine?: string): { value: string; label: string }[] {
  const uses = portalUses(d), free = freePair(d);
  const text = (l: string) => {
    const u = uses[l] ?? [], hubs = u.filter((x) => x.hub).length;
    if (!u.length) return 'new pair';
    if (u.length === 1) return hubs ? 'a hub, needs two more' : 'one portal, needs a partner';
    if (hubs) return u.length === 3 ? 'hub and two ends' : `hub, ${u.length} portals in all`;
    return u.length === 2 ? 'complete' : `${u.length} portals`;
  };
  return LETTERS.filter((l) => uses[l] || l === free || l === mine).map((l) => ({ value: l, label: `${l.toUpperCase()} · ${text(l)}` }));
}
export const freePair = (d: Draft): string => { const u = portalUses(d); return LETTERS.find((l) => !u[l]) ?? 'a'; };
/** The letter for the next portal painted: one that lacks a partner, or a new one. */
export const nextPair = (d: Draft, board: Board): string => { const u = portalUses(d); return LETTERS.find((l) => u[l]?.length === 1 && u[l][0].board === board) ?? freePair(d); };
/** The switch number for a new thing that needs one: the last one with something to work it, or 1. */
export const likelySwitch = (d: Draft): string => { const u = switchUses(d); return [...SWITCHES].reverse().find((n) => u[n].some((x) => x.source)) ?? '1'; };

export const sameTarget = (a: Target, b: Target): boolean => JSON.stringify(a) === JSON.stringify(b);
/** Everything linked to a cell or object, itself left out, by link. */
export function linksOf(d: Draft, at: Target): { title: string; color: string; uses: Use[] }[] {
  const out: { title: string; color: string; uses: Use[] }[] = [], sw = switchUses(d);
  for (const n of SWITCHES) if (sw[n].some((u) => sameTarget(u.at, at))) out.push({ title: `On switch ${n}`, color: n, uses: sw[n].filter((u) => !sameTarget(u.at, at)) });
  if ('cell' in at) for (const [l, uses] of Object.entries(portalUses(d))) {
    if (uses.some((u) => sameTarget(u.at, at))) out.push({ title: `Portal ${l.toUpperCase()}`, color: '', uses: uses.filter((u) => u.board === at.cell.board && !sameTarget(u.at, at)) });
  }
  return out;
}

/** The madness types a level may have; `pair`: as one of two together. */
export function madnessChoices(d: Draft, pair: boolean): MadnessKind[] {
  return (pair ? PAIR_MADNESS : [...MADNESS_ORDER, ...EXPERIMENTAL_MADNESS]).filter((k) => (k !== 'moonlight' || d.rest.midnight) && (k !== 'mirrorBack' || d.b));
}
export function hasPiece(d: Draft, id: string): boolean {
  let yes = false;
  eachCell(d, (tok) => { yes ||= describe(tok)?.piece.id === id; });
  return yes;
}
