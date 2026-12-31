// What a level is built from, finely enough to tell "a gate" from "a gate a switch turns" (REQ-114, DES-062).
// Used to see which pieces no campaign level has, so that they aren't lost when a concept level goes.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { VIEWER } from '../src/app/fx-scripts';
import { loadLevel } from '../src/sim/level';
import { PLANE_CH, isAngled, type HalfToken, type Level, type Token } from '../src/sim/types';

function tokenPieces(t: Token): string[] {
  switch (t.t) {
    case 'empty': return [];
    case 'block': {
      if (t.slope !== undefined) {
        const steel = (h: HalfToken) => h.kind === 'steel' || !!h.steel, plain = (h: HalfToken) => h.kind === 'steel' || h.kind === 'std';
        const halves = [t as HalfToken, ...(t.other ? [t.other] : [])];
        const out = halves.map((h) => (steel(h) ? 'angled steel' : 'half block') + (plain(h) ? '' : ' with an effect'));
        if (t.other) out.push(steel(t as HalfToken) === steel(t.other) ? 'two halves in a square' : 'steel and breakable halves in a square');
        return [...new Set(out)];
      }
      // A steel push block is the same piece whether it is there from the start or found inside another block.
      const out = [t.kind === 'push' && t.steel ? 'steel push block' : t.steel && (t.kind === 'fire' || t.kind === 'ice' || t.kind === 'heavy' || t.kind === 'flare') ? `steel ${t.kind} block` : t.kind === 'rotor' && t.steel ? 'rotating steel' : `${t.kind} block`];
      if (t.hidesPush) out.push('steel push block');
      if (t.hidesSpinner) out.push('spinner');
      if (t.kind === 'rotor' && t.ch) out.push('switched rotating block');
      if (t.key) out.push('key block');
      if (t.lamp) out.push(t.bulb ? 'light bulb' : 'spotlight');
      if (t.beacon) out.push('beacon');
      if (t.tough) out.push('plated block');
      if (t.pole) out.push('polarity block');
      return out;
    }
    case 'pickup': return [t.pole ? 'polarity gate' : t.money ? 'bonus coin' : '+1 pickup'];
    case 'portal': return [t.ch ? 'switched portal trio' : 'portal'];
    case 'gate': { const g = isAngled(t.dir) ? 'angled gate' : 'gate'; return t.ch ? [g, `switched ${g}`] : [g]; }
    case 'channel': return [t.alt !== undefined ? 'splitter channel' : 'channel', ...(t.ch ? ['switched channel'] : [])];
    case 'emag': return ['electromagnet'];
    case 'fuseLine': return ['fuse line'];
    case 'well': return [t.pole ? (t.swap ? 'pole-swapping magnet' : 'magnet') : 'gravity well', ...(t.ch ? [t.pole ? 'switched magnet' : 'switched gravity well'] : [])];
    case 'switch': return [t.ch === PLANE_CH ? 'board switch' : t.timer ? 'timer switch' : t.fuse ? 'fuse switch' : 'switch'];
    case 'door': return [t.pole ? 'filter' : t.cage ? 'cage' : t.and ? 'two-key door' : 'door'];
    default: return [t.t];
  }
}

/** Every piece, setting, and madness type a level has, by name. */
export function piecesOf(L: Level): string[] {
  const cells = [...L.rows, ...(L.back ?? [])].flat(), s = new Set(cells.flatMap(tokenPieces));
  for (const w of L.walls) {
    s.add({ h: 'moving wall', v: 'vertical wall', creep: 'creeping wall', creepX: 'sideways creeping wall' }[w.axis]);
    if (w.ch) s.add(w.alt === undefined ? 'switched wall' : 'wall with two speeds');
  }
  for (const b of L.birds ?? []) {
    s.add('bird');
    if (b.kind) s.add(b.kind);
    if (b.reach) s.add('bird with a reach');
    if (L.back) s.add('bird on two boards');
  }
  for (const x of L.spiders) s.add(`${x.type} spider`);
  if (L.webs) s.add('webs from the start');
  if (L.paddles) s.add('paddle');
  if (L.back) {
    s.add('two boards');
    if (L.spiders.length || L.webs) s.add('spiders on two boards');
    if (L.paddles) s.add('paddle on two boards');
    if (L.walls.some((w) => w.board === 'B')) s.add('wall on the second board');
  }
  if (L.back && s.has('key block')) s.add('key block on two boards');
  if (L.midnight) s.add(L.midnight === true ? 'dark level' : 'one dark board of two');
  if (L.owls) s.add('owls by day');
  if (L.refill || L.refillBack) s.add('refill rows');
  if (L.seal) s.add('tornado rubble');
  // Without a named way, the tornado changes boards by dropping balls into a tunnel or going around the side.
  if (L.cross === 'tunnel') s.add('tornado through a tunnel');
  for (const m of [L.madness].flat()) s.add(`${m} madness`);
  return [...s].sort();
}

/** A level set from its files, with their numbers (the sets in src/levels need Vite to load). */
const levelSet = (set: string): { n: string; L: Level }[] => {
  const d = join(import.meta.dirname, '../src/levels', set);
  return readdirSync(d).filter((f) => /^\d{2,3}\.json$/.test(f)).sort().map((f) => ({ n: f.replace('.json', ''), L: loadLevel(JSON.parse(readFileSync(join(d, f), 'utf8'))) }));
};
const CONCEPTS = levelSet('preview');

const uses = (levels: Level[]): Map<string, string[]> => {
  const m = new Map<string, string[]>();
  for (const L of levels) for (const p of piecesOf(L)) m.set(p, [...(m.get(p) ?? []), L.name]);
  return m;
};
const campaign = uses(levelSet('campaign').map((x) => x.L));
/** The pieces of a level that no campaign level has. */
export const notInCampaign = (L: Level): string[] => piecesOf(L).filter((p) => !campaign.has(p));

export interface PreviewOnly { piece: string; levels: string[]; /** Positions (from 1) of the viewer entries that show it. */ entries: number[] }
/** The pieces that only concept levels have: what would be lost with them. */
export function previewOnly(): PreviewOnly[] {
  const staged = VIEWER.map((v) => new Set(piecesOf(v.stage().world.level)));
  return [...uses(CONCEPTS.map((x) => x.L))].filter(([p]) => !campaign.has(p))
    .map(([piece, levels]) => ({ piece, levels, entries: staged.flatMap((s, i) => (s.has(piece) ? [i + 1] : [])) }));
}

/** `npm run report -- --preview-only` */
export function printPreviewOnly(): void {
  const all = previewOnly();
  console.log('Pieces that only concept levels have, so they would leave the game with them:\n');
  CONCEPTS.forEach(({ n, L }) => {
    const mine = all.filter((p) => p.levels.includes(L.name));
    console.log(`${n} ${L.name}${mine.length ? '' : ': nothing'}`);
    for (const p of mine) {
      const others = p.levels.filter((o) => o !== L.name);
      console.log(`     ${p.piece}${others.length ? ` (also in ${others.join(', ')})` : ''}: ${p.entries.length ? `effects viewer ${p.entries.join(', ')}` : 'NOT IN THE EFFECTS VIEWER'}`);
    }
  });
  console.log('\nThis compares pieces, not layouts or combinations.');
}
