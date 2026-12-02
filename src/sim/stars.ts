// Star rating by shots used (REQ-031, DES-015).
export function stars(shotsUsed: number, limits: { three: number; two: number }): 1 | 2 | 3 {
  return shotsUsed <= limits.three ? 3 : shotsUsed <= limits.two ? 2 : 1;
}

/** The shot the star meter rates: the next one while aiming, else the one in flight (DES-021). */
export function starShot(w: { phase: string; shotsUsed: number }): number {
  return w.phase === 'aiming' ? w.shotsUsed + 1 : Math.max(1, w.shotsUsed);
}

/**
 * Star-meter fill in [1/3, 1] if the level were cleared on shot n (REQ-051, DES-021): full at
 * shot 1, crossing 2/3 exactly when 3 stars become impossible and 1/3 when 2 stars do.
 */
export function starFill(n: number, limits: { three: number; two: number }): number {
  const { three, two } = limits;
  if (n <= three + 1) return 1 - (n - 1) / (3 * three);
  if (n <= two + 1) return 2 / 3 - (n - three - 1) / (3 * (two - three));
  return 1 / 3;
}
