import { describe, expect, it } from 'vitest';
import { STORE_KEY, Store, type KV } from '../../src/app/store';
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
  it('unlocks in sequence and survives reload', () => {
    const kv = new Mem();
    const s = new Store(kv);
    expect(s.unlocked(1)).toBe(true);
    expect(s.unlocked(4)).toBe(false);
    s.record(3, 2);
    const s2 = new Store(kv);
    expect(s2.unlocked(4)).toBe(true);
    expect(s2.best(3)).toBe(2);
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
    expect(s.unlocked(1)).toBe(true);
    s.record(1, 3);
    expect(s.best(1)).toBe(3);
  });
  it('works with no storage and with corrupt data', () => {
    expect(new Store(null).unlocked(1)).toBe(true);
    const kv = new Mem();
    kv.setItem(STORE_KEY, '{not json');
    expect(new Store(kv).unlocked(2)).toBe(false);
  });
});
