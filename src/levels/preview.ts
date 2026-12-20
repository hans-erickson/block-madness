// Concept preview levels (REQ-064, DEC-031): a separate set built from the experimental mechanics
// (REQ-056..REQ-060, REQ-062, REQ-063). Loaded only by `./run.sh preview` (VITE_PREVIEW=1), never by
// the campaign. Files preview/NN.json are levels; preview/NN.solution.json are solver outputs.
import { checkUniqueIds, loadLevel } from '../sim/level';
import type { Solution } from '../sim/replay';
import type { Level } from '../sim/types';

const levelFiles = import.meta.glob<{ default: unknown }>('./preview/[0-9][0-9].json', { eager: true });
const solutionFiles = import.meta.glob<{ default: Solution }>('./preview/[0-9][0-9].solution.json', { eager: true });

export const PREVIEW_LEVELS: Level[] = checkUniqueIds(Object.keys(levelFiles).sort().map((k) => loadLevel(levelFiles[k].default)));
export const PREVIEW_SOLUTIONS: Record<string, Solution> = Object.fromEntries(
  Object.entries(solutionFiles).map(([k, v]) => [k.match(/(\d\d)\.solution/)![1], v.default]),
);
/** Each level's number is its file's, so it stays the same when others are deleted (REQ-064). */
export const PREVIEW_NUMBERS: number[] = Object.keys(levelFiles).sort().map((k) => Number(k.match(/(\d\d)\.json/)![1]));
export const PREVIEW_SET = { levels: PREVIEW_LEVELS, numbers: PREVIEW_NUMBERS, title: 'Concept preview', storeKey: 'block-madness.preview.v1', allUnlocked: true };
