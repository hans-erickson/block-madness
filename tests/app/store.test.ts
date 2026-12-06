import { describe, expect, it } from 'vitest';
import { STORE_KEY, Store, unlockedAt, type KV } from '../../src/app/store';
import { LEVELS } from '../../src/levels';
import { checkUniqueIds } from '../../src/sim/level';
import { stars } from '../../src/sim/stars';

class Mem implements KV {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

describe('stars (REQ-031)', () => {
  it('awards by shot thresholds', () => {
    const L = { three: 6, two: 9 };
    expect(stars(6, L)).toBe(3);
    expect(stars(8, L)).toBe(2);
    expect(stars(9, L)).toBe(2);
    expect(stars(10, L)).toBe(1);
  });
});

describe('store (REQ-032)', () => {
  const ids = [1, 2, 3, 4, 5];
  it('unlocks in sequence and survives reload', () => {
    const kv = new Mem();
    const s = new Store(kv);
    expect(unlockedAt(s, ids, 1)).toBe(true);
    expect(unlockedAt(s, ids, 4)).toBe(false);
    s.record(3, 2);
    const s2 = new Store(kv);
    expect(unlockedAt(s2, ids, 4)).toBe(true);
    expect(s2.best(3)).toBe(2);
  });
  it('reads a save made before level ids (REQ-073)', () => {
    const kv = new Mem();
    kv.setItem(STORE_KEY, JSON.stringify({ best: { '3': 2 }, muted: false }));
    const s = new Store(kv);
    const campaign = LEVELS.map((L) => L.id);
    expect(campaign.slice(0, 50)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    expect(s.best(campaign[2])).toBe(2);
    expect(unlockedAt(s, campaign, 4)).toBe(true);
  });
  it('stars follow the level id, not its position (REQ-073)', () => {
    const s = new Store(new Mem());
    s.record('steel-cup', 3);
    const order = ['side-pocket', 'steel-cup', 'kaboom'];
    const swapped = ['steel-cup', 'side-pocket', 'kaboom'];
    expect(s.best(order[1])).toBe(3);
    expect(s.best(swapped[0])).toBe(3);
    expect(unlockedAt(s, swapped, 2)).toBe(true);
    expect(unlockedAt(s, order, 2)).toBe(false);
  });
  it('keeps the best rating', () => {
    const s = new Store(new Mem());
    s.record(3, 2);
    s.record(3, 1);
    expect(s.best(3)).toBe(2);
    s.record(3, 3);
    expect(s.best(3)).toBe(3);
  });
  it('a separate key keeps a separate save (REQ-064)', () => {
    const kv = new Mem();
    new Store(kv, 'block-madness.preview.v1').record(1, 3);
    expect(new Store(kv).best(1)).toBeUndefined();
    expect(new Store(kv, 'block-madness.preview.v1').best(1)).toBe(3);
    expect(kv.m.has(STORE_KEY)).toBe(false);
  });
  it('persists mute', () => {
    const kv = new Mem();
    new Store(kv).muted = true;
    expect(new Store(kv).muted).toBe(true);
  });
  it('works when storage throws', () => {
    const bad: KV = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
    const s = new Store(bad);
    expect(unlockedAt(s, ids, 1)).toBe(true);
    s.record(1, 3);
    expect(s.best(1)).toBe(3);
  });
  it('works with no storage and with corrupt data', () => {
    expect(unlockedAt(new Store(null), ids, 1)).toBe(true);
    const kv = new Mem();
    kv.setItem(STORE_KEY, '{not json');
    expect(unlockedAt(new Store(kv), ids, 2)).toBe(false);
  });
  it('rejects a level set with duplicate ids (REQ-073)', () => {
    expect(() => checkUniqueIds([{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }])).toThrow(/Duplicate level id "a"/);
    expect(checkUniqueIds([{ id: 1, name: 'A' }, { id: '2', name: 'B' }])).toHaveLength(2);
  });
  it('collects gems once, keeps them, and counts them (REQ-075)', () => {
    const kv = new Mem();
    const s = new Store(kv);
    expect(s.gem('treasury')).toBe(false);
    s.collectGem('treasury');
    s.collectGem('treasury');
    const s2 = new Store(kv);
    expect(s2.gem('treasury')).toBe(true);
    expect(s2.gemCount(['treasury', 'lock-and-key', 'x'])).toBe(1);
  });
  it('a save without gems reads as none collected', () => {
    const kv = new Mem();
    kv.setItem(STORE_KEY, JSON.stringify({ best: { '1': 3 }, muted: true }));
    expect(new Store(kv).gemCount([1, 2])).toBe(0);
  });
});
