// Birds (REQ-086, DES-047): they fly back and forth above the board during a shot. A ball that touches one
// is caught, carried a moment, and let go at a pseudo-random angle below the horizontal.
import { PI, dir } from './math';
import { fixVelocity, letPassOut, overlaps } from './physics';
import { DT, W, type Ball, type GameEvent, type World } from './types';

export const BIRD_R = 15;
/** Carrying time, the longest extra wait for clear air below, and the rest before the next catch (steps). */
export const CARRY_STEPS = Math.round(0.9 * 240);
export const CLEAR_STEPS = 3 * 240;
export const REST_STEPS = Math.round(0.6 * 240);
/** Release angle below the horizontal, in radians: 25° to 65°. */
const ANGLE_MIN = (25 * PI) / 180, ANGLE_MAX = (65 * PI) / 180;

/** Recall or the final halt: birds drop what they carry. */
export function dropBirds(w: World): void {
  for (const d of w.birds ?? []) {
    if (!d.ball) continue;
    d.ball.state = 'falling';
    d.ball.vx = 0;
    d.ball.vy = 0;
    w.balls.push(d.ball);
    d.ball = null;
    d.t = 0;
  }
}

/** One sim step of every bird; call after the balls have moved. */
export function stepBirds(w: World, ev: GameEvent[]): void {
  for (const d of w.birds ?? []) {
    d.t += 1;
    d.x += d.dir * d.speed * DT;
    if (d.x <= BIRD_R) { d.x = BIRD_R; d.dir = 1; }
    if (d.x >= W - BIRD_R) { d.x = W - BIRD_R; d.dir = -1; }
    const b: Ball | null = d.ball;
    if (b) {
      b.x = d.x;
      b.y = d.y + BIRD_R + b.r * 0.5;
      if (d.t < CARRY_STEPS) continue;
      const late = d.t >= CARRY_STEPS + CLEAR_STEPS;
      if (!late && overlaps(w, b).length) continue; // wait for clear air
      const v = dir(ANGLE_MIN + w.rng.next() * (ANGLE_MAX - ANGLE_MIN));
      b.vx = v.x * (w.rng.next() < 0.5 ? -1 : 1);
      b.vy = v.y;
      fixVelocity(b);
      b.contacts = []; b.passing = []; b.portalLock = null;
      b.idle = 0; b.idleHits = 0;
      if (late) letPassOut(w, b);
      w.balls.push(b);
      d.ball = null;
      d.t = 0;
      ev.push({ type: 'birdRelease', x: b.x, y: b.y });
      continue;
    }
    if (d.t < REST_STEPS) continue;
    const hit = w.balls.find((o) => o.state === 'flying' && (o.x - d.x) ** 2 + (o.y - d.y) ** 2 < (BIRD_R + o.r) ** 2);
    if (!hit) continue;
    w.balls = w.balls.filter((o) => o !== hit);
    d.ball = hit;
    d.t = 0;
    ev.push({ type: 'birdCatch', x: d.x, y: d.y });
  }
}
