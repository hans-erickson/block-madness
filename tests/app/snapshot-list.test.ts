// The snapshot browser's list (REQ-119, DES-066).
import { describe, expect, it } from 'vitest';
import { matches, snapshotItem, sortItems } from '../../src/app/snapshot-list';

const snap = (o: object = {}) => ({ format: 'block-madness-snapshot', created: '2026-12-20T20:32:27.828Z', set: 'Concept preview', levelNo: 18, level: { name: 'Between the Lines' }, shot: 3, phase: 'cleared', ...o });

describe('snapshot browser list (REQ-119)', () => {
  it('reads what it shows from a snapshot, and refuses other files', () => {
    expect(snapshotItem(snap({ note: ' Add heavy blocks. \n' }), 'a.json', false)).toEqual({
      name: 'a.json', done: false, created: '2026-12-20T20:32:27.828Z', set: 'Concept preview', levelNo: 18, level: 'Between the Lines', shot: 3, phase: 'cleared', note: 'Add heavy blocks.',
    });
    expect(snapshotItem({ format: 'block-madness-fx-note' }, 'b.json', false)).toBeNull();
    expect(snapshotItem(null, 'c.json', false)).toBeNull();
  });
  it('puts the newest first', () => {
    const a = snapshotItem(snap({ created: '2026-12-19T10:00:00Z' }), 'a.json', true)!, b = snapshotItem(snap(), 'b.json', false)!;
    expect(sortItems([a, b]).map((x) => x.name)).toEqual(['b.json', 'a.json']);
  });
  it('filters on every word, in the level, note, set, or done', () => {
    const it2 = snapshotItem(snap({ note: 'Try heavy blocks' }), 'x.json', true)!;
    expect(matches(it2, 'lines heavy')).toBe(true);
    expect(matches(it2, 'done 18')).toBe(true);
    expect(matches(it2, 'jailbreak')).toBe(false);
    expect(matches(it2, '')).toBe(true);
  });
});
