// Helpers for the tests of chapter 14, Wildlife (REQ-072, DES-039, IDEA-058).
import { CAMPAIGN_LEVELS } from '../../src/levels/campaign';
import { PATIENT, playShot } from '../../src/sim/replay';
import type { GameEvent, Level, World } from '../../src/sim/types';

export const CH14 = CAMPAIGN_LEVELS.slice(130, 140);
export const named = (name: string): Level => CH14.find((l) => l.name === name)!;
export const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
export const play = (w: World, deg: number): GameEvent[] => {
  const all: GameEvent[] = [];
  playShot(w, { dir: dir(deg) }, 1, undefined, true, undefined, (ev) => all.push(...ev), PATIENT);
  return all;
};
/** Ids of the breakable blocks that `pick` chooses by row (from the top of the level) and column. */
export const ids = (w: World, L: Level, pick: (row: number, col: number) => boolean): Set<number> => {
  const top = L.lowestRow + L.rows.length - 1, out = new Set<number>();
  w.grid.forEach((cells, r) => cells.forEach((c, i) => { if (c?.t === 'block' && c.kind !== 'steel' && c.kind !== 'gem' && !c.steel && pick(top - r, i)) out.add(c.id); }));
  return out;
};
export const hits = (ev: GameEvent[], of: Set<number>): number => ev.filter((e) => e.type === 'hit' && of.has((e as { id: number }).id)).length;
