// The mad-money symbol: a gold coin with a spiral (REQ-082, DES-043). DOM-free; the board, floaters,
// and screens all draw it from here.

/** The gold of coins and mad money (REQ-074, REQ-082). */
export const COIN_GOLD = '#ffc83a';
export const COIN_LIGHT = '#fff3a6';
export const COIN_DARK = '#b07a10';
export const COIN_RIM = '#785008';
export const COIN_INK = '#7a4f00';

/** The spiral as points in the unit disc (y down), from the center outward. */
export function spiral(turns: number, radius: number, steps = 48): [number, number][] {
  return Array.from({ length: steps + 1 }, (_, i): [number, number] => {
    const t = i / steps, a = t * turns * Math.PI * 2;
    return [Math.cos(a) * radius * t, Math.sin(a) * radius * t];
  });
}
export const COIN_SPIRAL = spiral(2.25, 0.72);
