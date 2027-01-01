// Concept preview levels (REQ-064): `./run.sh preview` shows only the preview set, all unlocked.
import { expect, test } from '@playwright/test';

test('preview mode lists only the concept levels, all unlocked, and plays them', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('set-tag')).toHaveText(/concept preview/i);
  await page.getByTestId('play').click();
  const grid = page.getByTestId('levels-scroll');
  await expect(grid.locator("button")).toHaveCount(14);
  for (const n of [5, 7, 8, 9, 10, 11, 12, 22, 45]) await expect(page.getByTestId(`level-${n}`)).toBeEnabled();
  await expect(page.getByTestId('level-5')).toHaveText(/^5/); // numbers stay when levels are deleted
  await page.getByTestId('level-10').click();
  await expect(page.locator('.hud')).toContainText('10. Both Sides');
});

test('steel and moving walls are drawn from pictures, not clipped and shaded afresh in every frame (REQ-038)', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('play').click();
  await page.getByTestId('level-56').click(); // Moving Day: two elevators and some 35 steel blocks
  await expect(page.locator('.hud')).toContainText('56. Moving Day');
  await page.waitForTimeout(300);
  const n = await page.evaluate(async () => {
    const P = CanvasRenderingContext2D.prototype, seen = { clip: 0, grad: 0, pics: 0 }, { clip, createLinearGradient: grad, drawImage: pic } = P;
    P.clip = function (this: CanvasRenderingContext2D, ...a: unknown[]) { seen.clip++; return (clip as (...a: unknown[]) => void).apply(this, a); } as typeof clip;
    P.createLinearGradient = function (...a) { seen.grad++; return grad.apply(this, a); };
    P.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) { seen.pics++; return (pic as (...a: unknown[]) => void).apply(this, a); } as typeof pic;
    await new Promise<void>((done) => { let k = 0; const f = () => (++k < 10 ? requestAnimationFrame(f) : done()); requestAnimationFrame(f); });
    Object.assign(P, { clip, createLinearGradient: grad, drawImage: pic });
    return seen;
  });
  expect(n.pics).toBeGreaterThan(200);
  expect(n.clip + n.grad).toBeLessThan(40); // it was 80 a frame; a picture's first drawing may fall in these frames
});
