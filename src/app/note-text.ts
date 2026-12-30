// The readable copy of a play-test note (REQ-080, DES-042): written next to its snapshot by the dev
// server (vite.config.ts). No imports, so the Vite config can load it.

export interface NoteSource {
  set: string;
  levelNo: number;
  levelId: string | number | null;
  level: { name: string };
  shot: number;
  phase: string;
  time: number;
  created: string;
  note?: string;
}

/** Header lines naming the level, shot, and snapshot, a blank line, then the note. */
export function noteText(s: NoteSource, snapshotName: string): string {
  const id = s.levelId === null || s.levelId === undefined ? '' : ` (${s.levelId})`;
  return [
    `Level ${s.levelNo || '-'} ${s.level.name}${id}, ${s.set}`,
    `Shot ${s.shot}, ${s.phase}, step ${s.time}`,
    `Snapshot ${snapshotName}, ${s.created}`,
    '',
    (s.note ?? '').trimEnd(),
    '',
  ].join('\n');
}

/** A note written in the effects viewer (REQ-080): no snapshot, since every entry is staged the same way each time. */
export interface FxNote {
  format: 'block-madness-fx-note';
  /** The entry's id, its 1-based place in the list, and the list's length. */
  id: string;
  index: number;
  count: number;
  /** The entry's label, as the viewer shows it. */
  label: string;
  /** Seconds of the entry played when the note was opened, out of its staged length. */
  time: number;
  simulate: number;
  speed: string;
  created: string;
  note: string;
}

/** Header lines naming the viewer entry and the moment, a blank line, then the note. */
export function fxNoteText(n: FxNote): string {
  return [
    `Effects viewer ${n.index} / ${n.count}: ${n.label} (${n.id})`,
    `At ${n.time.toFixed(2)} s of ${n.simulate} s, speed ${n.speed}`,
    `Written ${n.created}`,
    '',
    n.note.trimEnd(),
    '',
  ].join('\n');
}

/** The time part of a saved file's name, from `created` in the request if that is a time, else now. The name must stay inside `snapshots/`. */
export function fileStamp(created?: unknown, now = new Date()): string {
  const t = typeof created === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(created) ? created : now.toISOString();
  return t.replace(/\.\d+Z$/, '').replace(/[-:Z]/g, '').replace('T', '-');
}
