// Hex Madness (block-madness/hex-madness): levels of hexagons, on their own for now. Loaded only by `./run.sh hex`
// (VITE_HEX=1). Files hex/NN.json are levels; hex/NN.solution.json are solver outputs.
import { checkUniqueIds, loadLevel } from '../sim/level';
import type { Solution } from '../sim/replay';
import type { Level } from '../sim/types';

const levelFiles = import.meta.glob<{ default: unknown }>('./hex/[0-9][0-9].json', { eager: true });
const solutionFiles = import.meta.glob<{ default: Solution }>('./hex/[0-9][0-9].solution.json', { eager: true });

export const HEX_LEVELS: Level[] = checkUniqueIds(Object.keys(levelFiles).sort().map((k) => loadLevel(levelFiles[k].default)));
export const HEX_SOLUTIONS: Record<string, Solution> = Object.fromEntries(
  Object.entries(solutionFiles).map(([k, v]) => [k.match(/(\d\d)\.solution/)![1], v.default]),
);
export const HEX_SET = { levels: HEX_LEVELS, title: 'Hex Madness', storeKey: 'block-madness.hex.v1', allUnlocked: true };
