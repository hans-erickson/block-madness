// Play-test notes (REQ-080, DES-042): the readable copy and the note riding along in a snapshot.
import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../src/levels';
import { fileStamp, noteText } from '../../src/app/note-text';
import { fire, step } from '../../src/sim/sim';
import { captureSnapshot, restoreSnapshot, type SnapshotInput } from '../../src/sim/snapshot';
import { createWorld } from '../../src/sim/world';

describe('play-test notes (REQ-080)', () => {
  it('writes a header naming the level, shot, and snapshot, then the note', () => {
    const t = noteText({
      set: 'New campaign', levelNo: 29, levelId: 'backfire', level: { name: 'Backfire' }, shot: 3, phase: 'flying',
      time: 4210, created: '2026-12-07T10:00:00.000Z', note: 'The chain hardens too much.\n\n',
    }, '20261207-100000-backfire.json');
    expect(t).toBe([
      'Level 29 Backfire (backfire), New campaign',
      'Shot 3, flying, step 4210',
      'Snapshot 20261207-100000-backfire.json, 2026-12-07T10:00:00.000Z',
      '',
      'The chain hardens too much.',
      '',
    ].join('\n'));
  });
  it('a note in a snapshot does not change how it restores', () => {
    const w = createWorld(LEVELS[0]);
    const inputs: SnapshotInput[] = [{ t: w.time, kind: 'fire', dir: { x: 0.3, y: -0.95 } }];
    fire(w, { x: 0.3, y: -0.95 });
    for (let i = 0; i < 300; i++) step(w);
    const snap = { ...captureSnapshot(w, inputs, { set: 'Campaign', levelNo: 1, levelId: 1 }), note: 'too easy' };
    const r = restoreSnapshot(JSON.parse(JSON.stringify(snap)));
    expect(r.exact).toBe(true);
  });
});

describe('file names of saved notes and snapshots (REQ-078, REQ-080)', () => {
  const now = new Date('2026-12-29T20:30:00.000Z');
  it('take the time they were made', () => expect(fileStamp('2026-12-21T08:34:16.123Z', now)).toBe('20261221-083416'));
  it('never take anything else from a request, so a file stays in its folder', () => {
    for (const bad of ['../../etc/x', '2026-12-21T08:34:16Z/../../x', '', undefined, null, 5, { a: 1 }]) expect(fileStamp(bad, now), String(bad)).toBe('20261229-203000');
  });
});
