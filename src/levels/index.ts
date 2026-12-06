// Bundled levels (DES-007). Files NN.json are levels; NN.solution.json are solver outputs (DES-017).
import { checkUniqueIds, loadLevel } from '../sim/level';
import type { Solution } from '../sim/replay';
import type { Level } from '../sim/types';

const levelFiles = import.meta.glob<{ default: unknown }>('./[0-9][0-9].json', { eager: true });
const solutionFiles = import.meta.glob<{ default: Solution }>('./[0-9][0-9].solution.json', { eager: true });
const extraFiles = import.meta.glob<{ default: unknown }>('./[a-z]*.json', { eager: true });

const byName = (files: Record<string, { default: unknown }>) =>
  Object.keys(files).sort().map((k) => files[k].default);

export const LEVELS: Level[] = checkUniqueIds(byName(levelFiles).map(loadLevel));
export const SOLUTIONS: Record<string, Solution> = Object.fromEntries(
  Object.entries(solutionFiles).map(([k, v]) => [k.match(/(\d\d)\.solution/)![1], v.default]),
);
export const EXTRA_LEVELS: Record<string, Level> = Object.fromEntries(
  Object.entries(extraFiles).map(([k, v]) => [k.match(/\.\/([a-z0-9]+)\.json/)![1], loadLevel(v.default)]),
);
