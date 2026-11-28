// Star rating by shots used (REQ-031, DES-015).
export function stars(shotsUsed: number, limits: { three: number; two: number }): 1 | 2 | 3 {
  return shotsUsed <= limits.three ? 3 : shotsUsed <= limits.two ? 2 : 1;
}
