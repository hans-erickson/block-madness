// The chapters campaign (REQ-072, DES-035, DEC-037): 10 chapters of 10 levels, built chapter by chapter.
// Loaded only by `./run.sh campaign` (VITE_CAMPAIGN=1) until it replaces the 50-level campaign.
// Files campaign/NNN.json are levels in order (the number is only the position; ids are stable slugs,
// REQ-073); campaign/NNN.solution.json are solver outputs; campaign/chapters.json names the chapters.
import { checkUniqueIds, loadLevel } from '../sim/level';
import type { Solution } from '../sim/replay';
import type { Level } from '../sim/types';
import chapters from './campaign/chapters.json';

const levelFiles = import.meta.glob<{ default: unknown }>('./campaign/[0-9][0-9][0-9].json', { eager: true });
const solutionFiles = import.meta.glob<{ default: Solution }>('./campaign/[0-9][0-9][0-9].solution.json', { eager: true });

export const CAMPAIGN_LEVELS: Level[] = checkUniqueIds(Object.keys(levelFiles).sort().map((k) => loadLevel(levelFiles[k].default)));
/** Solutions by file number ("001"). */
export const CAMPAIGN_SOLUTIONS: Record<string, Solution> = Object.fromEntries(
  Object.entries(solutionFiles).map(([k, v]) => [k.match(/(\d{3})\.solution/)![1], v.default]),
);
export const CHAPTERS: { name: string; theme: string }[] = chapters;
export const CAMPAIGN_SET = {
  levels: CAMPAIGN_LEVELS, title: 'New campaign', storeKey: 'block-madness.campaign.v1',
  allUnlocked: true, gems: true, chapters: CHAPTERS,
};
