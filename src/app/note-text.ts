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
