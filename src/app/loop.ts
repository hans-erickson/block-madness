// Fixed-step accumulator (REQ-012, REQ-036, DES-009). Speed only changes steps per frame.
import { DT } from '../sim/types';

export class FixedStepper {
  private acc = 0;
  speed: 1 | 2 | 4 = 1;
  paused = false;

  /** Returns how many simulation steps to run for `realDt` seconds of wall time. */
  steps(realDt: number): number {
    if (this.paused) return 0;
    this.acc += Math.min(Math.max(realDt, 0), 0.1) * this.speed;
    let n = 0;
    while (this.acc >= DT) {
      this.acc -= DT;
      n++;
    }
    return n;
  }
  reset(): void {
    this.acc = 0;
  }
}
