// Mad money (REQ-082, DES-043): what each result pays. DOM-free.

/** A gem or coin pays 10 × its starting HP. */
export const gemMoney = (hp: number): number => 10 * hp;
/** A clear pays by stars, more than linearly. */
export const clearMoney = (stars: number): number => [0, 10, 25, 50][stars] ?? 0;
/** A bonus coin picked up on the board (REQ-085). */
export const BONUS_COIN = 20;
/** A spider a ball knocks down before it spins a web (REQ-116). */
export const SPIDER_DOWN = 5;
/** Clearing the level in its first shot, however it was done. */
export const ONE_SHOT = 100;
/** Clearing the level in a later shot in which the Mutual volley was fired, for three stars. */
export const MUTUAL_FINISH = 25;
/** What the way a level was cleared pays, and its name on the board. */
export const finishBonus = (e: { mutual?: true; oneShot?: true }): { name: string; money: number } | null =>
  e.oneShot ? { name: 'One shot!', money: ONE_SHOT } : e.mutual ? { name: 'Mutual finish', money: MUTUAL_FINISH } : null;
/** Each block of melted steel broken. */
export const SLAG_BREAK = 5;
/** Each block broken during a madness volley. */
export const MAD_BREAK = 1;
/** "1,234"; the spiral coin is drawn beside it (coin.ts). */
export const moneyText = (n: number): string => n.toLocaleString('en-US');
