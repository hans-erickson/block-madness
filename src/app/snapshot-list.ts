// The snapshots the dev server holds, for the pause screen's browser (REQ-119, DES-066). DOM-free; the dev server uses it too.

/** One saved snapshot, as the browser lists it. */
export interface SnapshotItem {
  /** File name in snapshots/ (or snapshots/done/), which `?snapshot=` and the loader take. */
  name: string;
  /** In snapshots/done/: its note was dealt with. */
  done: boolean;
  created: string;
  set: string;
  levelNo: number;
  level: string;
  shot: number;
  phase: string;
  /** The play-test note, if any. */
  note: string;
}

/** What the list shows of a snapshot file; null if it isn't one. */
export function snapshotItem(json: unknown, name: string, done: boolean): SnapshotItem | null {
  if (!json || typeof json !== 'object') return null;
  const s = json as Record<string, unknown>;
  if (s.format !== 'block-madness-snapshot') return null;
  const level = (s.level && typeof s.level === 'object' ? (s.level as { name?: unknown }).name : undefined);
  return {
    name, done,
    created: typeof s.created === 'string' ? s.created : '',
    set: typeof s.set === 'string' ? s.set : '',
    levelNo: typeof s.levelNo === 'number' ? s.levelNo : 0,
    level: typeof level === 'string' ? level : '?',
    shot: typeof s.shot === 'number' ? s.shot : 0,
    phase: typeof s.phase === 'string' ? s.phase : '',
    note: typeof s.note === 'string' ? s.note.trim() : '',
  };
}

/** Newest first; notes not yet dealt with before the done ones of the same moment. */
export const sortItems = (items: SnapshotItem[]): SnapshotItem[] =>
  [...items].sort((a, b) => b.created.localeCompare(a.created) || Number(a.done) - Number(b.done) || a.name.localeCompare(b.name));

/** Does the filter text match it? Every word must appear in its level, set, number, note, or file name. */
export function matches(it: SnapshotItem, filter: string): boolean {
  const hay = `${it.levelNo} ${it.level} ${it.set} ${it.note} ${it.name} ${it.done ? 'done' : ''}`.toLowerCase();
  return filter.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

/** "Dec 20, 20:32", in the player's time zone. */
export const whenText = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
};
