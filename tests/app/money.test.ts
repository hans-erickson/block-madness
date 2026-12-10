import { describe, expect, it } from 'vitest';
import { MAD_BREAK, clearMoney, gemMoney, moneyText } from '../../src/app/money';
import { Store, type KV } from '../../src/app/store';

function memory(): KV {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, v); },
  };
}

describe('mad money (REQ-082)', () => {
  it('pays 10 × the gem HP, $10/$25/$50 by stars, and $1 a madness break', () => {
    expect(gemMoney(6)).toBe(60);
    expect([1, 2, 3].map(clearMoney)).toEqual([10, 25, 50]);
    // The REQ's example: a 6-HP gem, a 3-star clear, and 12 blocks broken in madness volleys.
    expect(gemMoney(6) + clearMoney(3) + 12 * MAD_BREAK).toBe(122);
  });
  it('formats dollars', () => expect(moneyText(1234)).toBe('$1,234'));
  it('the total is saved and survives a reload; old saves start at 0', () => {
    const kv = memory();
    kv.setItem('k', JSON.stringify({ best: { 3: 2 }, muted: false }));
    const s = new Store(kv, 'k');
    expect(s.money()).toBe(0);
    s.addMoney(60);
    s.addMoney(62);
    expect(new Store(kv, 'k').money()).toBe(122);
    expect(new Store(kv, 'k').best(3)).toBe(2);
  });
});
