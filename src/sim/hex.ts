// What depends on the shape of a cell (block-madness/hex-madness DES-001, DES-002). A hex level (`level.hex`) has regular
// hexagons with their points up. Its rows are 48 apart like square ones, so they come down the same way; long rows of 13 and
// short rows of 12, shifted by half a cell, take turns. In a square level these functions give what `cellX` and `cellY` do.
import { CELL, CELL_INSET, COLS, VISIBLE_ROWS, W, cellX, cellY, type LaserDir, type World } from './types';

export const HEX_COLS = 13;
export const HEX_W = W / HEX_COLS; // 55.385; exactly regular would be 55.426
/** Center to corner. */
export const HEX_R = HEX_W / Math.sqrt(3);

type Shape = Pick<World, 'hexOdd'>;
/** A short row (12 cells) of a hex level. */
export const shortRow = (w: Shape, r: number): boolean => (r & 1) === w.hexOdd;
/** Cells in row r. */
export const rowLength = (w: Shape, r: number): number => (w.hexOdd === undefined ? COLS : shortRow(w, r) ? HEX_COLS - 1 : HEX_COLS);
/** Is (r, c) a cell of the visible board? */
export const inBoard = (w: Shape, r: number, c: number): boolean => r >= 0 && r < VISIBLE_ROWS && c >= 0 && c < rowLength(w, r);

export const centerX = (w: Shape, r: number, c: number): number =>
  w.hexOdd === undefined ? cellX(c) + CELL / 2 : (c + (shortRow(w, r) ? 1 : 0.5)) * HEX_W;
export const centerY = (r: number): number => cellY(r) + CELL / 2;

/** The cell a point is in; in a hex level, the nearest one in its row for a point in the open half cell beside a short row. */
export function cellAt(w: Shape, x: number, y: number): [number, number] {
  const r0 = Math.floor((VISIBLE_ROWS * CELL - y) / CELL);
  if (w.hexOdd === undefined) return [r0, Math.floor(x / CELL)];
  let best: [number, number] = [r0, 0], bestD = Infinity;
  for (const r of [r0, r0 + 1, r0 - 1]) {
    const c = Math.max(0, Math.min(rowLength(w, r) - 1, Math.floor(x / HEX_W - (shortRow(w, r) ? 0.5 : 0))));
    const dx = x - centerX(w, r, c), dy = y - centerY(r), d = dx * dx + dy * dy;
    if (d < bestD) { best = [r, c]; bestD = d; }
  }
  return best;
}

/** The cells that share a side with (r, c), on the board or not: four, or six in a hex level. */
export function neighbors(w: Shape, r: number, c: number): [number, number][] {
  if (w.hexOdd === undefined) return [[r + 1, c], [r, c + 1], [r - 1, c], [r, c - 1]];
  const k = shortRow(w, r) ? 1 : 0; // the cell up and to the right is c + k in the row above, the one to its left c + k - 1
  return [[r + 1, c + k - 1], [r + 1, c + k], [r, c + 1], [r - 1, c + k], [r - 1, c + k - 1], [r, c - 1]];
}

/** The ring of twelve cells two away from (r, c) in a hex level. */
export function ring2(w: Shape, r: number, c: number): [number, number][] {
  const near = new Set([`${r},${c}`, ...neighbors(w, r, c).map(String)]);
  const out = new Map<string, [number, number]>();
  for (const [nr, nc] of neighbors(w, r, c)) for (const q of neighbors(w, nr, nc)) if (!near.has(String(q))) out.set(String(q), q);
  return [...out.values()].sort((a, b) => b[0] - a[0] || a[1] - b[1]);
}

/** Every cell of the board on a laser's line through (r, c), in both directions, from the left or the top. */
export function laserLine(w: Shape, r: number, c: number, dir: LaserDir): [number, number][] {
  const out: [number, number][] = [];
  if (dir === 'h') for (let cc = 0; cc < rowLength(w, r); cc++) out.push([r, cc]);
  else if (dir === 'v') for (let rr = VISIBLE_ROWS - 1; rr >= 0; rr--) out.push([rr, c]);
  else {
    // Neighbors 0 and 3 are up-left and down-right, 1 and 4 up-right and down-left.
    for (const step of dir === 'ne' ? [1, 4] : [0, 3])
      for (let [rr, cc] = step < 2 ? [r, c] : neighbors(w, r, c)[step]; inBoard(w, rr, cc); [rr, cc] = neighbors(w, rr, cc)[step]) out.push([rr, cc]);
    out.sort((a, b) => b[0] - a[0]);
  }
  return out;
}

const S3 = Math.sqrt(3) / 2;
/** Outward normals of the six faces (y grows downward), starting at the right one. */
export const HEX_NORMALS: readonly (readonly [number, number])[] = [[1, 0], [0.5, S3], [-0.5, S3], [-1, 0], [-0.5, -S3], [0.5, -S3]];
/** Center to face, and half a face, of the solid hexagon (it is inset like a square block). */
const APOTHEM = HEX_W / 2 - CELL_INSET;
const HALF_FACE = APOTHEM / Math.sqrt(3);

/** Contact of a ball of radius R at (bx, by) with the hexagon centered at (cx, cy). */
export function hexContact(bx: number, by: number, R: number, cx: number, cy: number) {
  const px = bx - cx, py = by - cy;
  let n = HEX_NORMALS[0], far = -Infinity;
  for (const m of HEX_NORMALS) { const d = px * m[0] + py * m[1]; if (d > far) { far = d; n = m; } }
  const d = far - APOTHEM;
  if (d >= R) return null;
  const t = py * n[0] - px * n[1]; // along the face
  if (d <= 0 || Math.abs(t) <= HALF_FACE) return { nx: n[0], ny: n[1], depth: R - d };
  // Past the end of the face: the corner there.
  const s = t < 0 ? -HALF_FACE : HALF_FACE;
  const dx = px - (n[0] * APOTHEM - n[1] * s), dy = py - (n[1] * APOTHEM + n[0] * s), d2 = dx * dx + dy * dy;
  if (d2 >= R * R) return null;
  const l = Math.sqrt(d2);
  return { nx: dx / l, ny: dy / l, depth: R - l };
}
