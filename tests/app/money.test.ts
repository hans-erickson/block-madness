import { describe, expect, it } from 'vitest';
import { COIN_SPIRAL } from '../../src/app/coin';
import { BONUS_COIN, MAD_BREAK, MUTUAL_FINISH, ONE_SHOT, SLAG_BREAK, SPIDER_DOWN, clearMoney, finishBonus, gemMoney, moneyText } from '../../src/app/money';
import { Store, type KV } from '../../src/app/store';

function memory(): KV {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, v); },
  };
}

describe('mad money (REQ-082)', () => {
  it('pays 10 × the gem HP, 10/25/50 by stars, and 1 a madness break', () => {
    expect(gemMoney(6)).toBe(60);
    expect(BONUS_COIN).toBe(20);
    expect(SPIDER_DOWN).toBe(5);
    expect([ONE_SHOT, MUTUAL_FINISH, SLAG_BREAK]).toEqual([100, 25, 5]);
    // A one-shot clear pays 100 with or without the Mutual volley, not both bonuses.
    expect([{ oneShot: true as const }, { oneShot: true as const, mutual: true as const }, { mutual: true as const }, {}].map((e) => finishBonus(e)?.money ?? 0)).toEqual([100, 100, 25, 0]);
    expect([1, 2, 3].map(clearMoney)).toEqual([10, 25, 50]);
    // The REQ's example: a 6-HP gem, a 3-star clear, and 12 blocks broken in madness volleys.
    expect(gemMoney(6) + clearMoney(3) + 12 * MAD_BREAK).toBe(122);
  });
  it('formats amounts without a currency sign', () => expect(moneyText(1234)).toBe('1,234'));
  it('the spiral of the coin starts at the center, winds outward, and stays inside the rim', () => {
    const d = COIN_SPIRAL.map(([x, y]) => Math.hypot(x, y));
    expect(d[0]).toBe(0);
    for (let i = 1; i < d.length; i++) expect(d[i]).toBeGreaterThan(d[i - 1]);
    expect(d[d.length - 1]).toBeLessThan(0.85);
  });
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
