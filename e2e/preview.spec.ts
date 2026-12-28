// Concept preview levels (REQ-064): `./run.sh preview` shows only the preview set, all unlocked.
import { expect, test } from '@playwright/test';

test('preview mode lists only the concept levels, all unlocked, and plays them', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('set-tag')).toHaveText(/concept preview/i);
  await page.getByTestId('play').click();
  const grid = page.getByTestId('levels-scroll');
  await expect(grid.locator("button")).toHaveCount(19);
  for (const n of [5, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 22, 38, 39, 40, 41, 42, 43, 44]) await expect(page.getByTestId(`level-${n}`)).toBeEnabled();
  await expect(page.getByTestId('level-5')).toHaveText(/^5/); // numbers stay when levels are deleted
  await page.getByTestId('level-10').click();
  await expect(page.locator('.hud')).toContainText('10. Both Sides');
});

test('two boards: the Mirror World path is drawn at the back board\'s size, and no frame blurs anything afresh', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('play').click();
  await page.getByTestId('level-40').click();
  await expect(page.locator('.hud')).toContainText('Launch Codes');
  await page.evaluate(() => {
    const g = (window as any).__game, R = g.renderer, m = g.world.meters[0];
    m.value = m.cap; m.ready = true;
    const seen = ((window as any).__seen = { faint: 0, main: 0, blurs: 0 });
    const draw = R.drawPreview.bind(R);
    R.drawPreview = (pts: unknown, second: boolean, faint = false) => { seen[faint ? 'faint' : 'main'] = R.ctx.getTransform().a / R.scale; draw(pts, second, faint); };
    const d = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'filter')!;
    Object.defineProperty(R.ctx, 'filter', { get: () => d.get!.call(R.ctx), set: (v) => { seen.blurs++; d.set!.call(R.ctx, v); } });
  });
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.6, { steps: 3 });
  await expect.poll(() => page.evaluate(() => (window as any).__seen.faint)).toBeCloseTo(0.9, 5);
  const seen = await page.evaluate(() => (window as any).__seen);
  expect(seen.main).toBeCloseTo(1, 5);
  expect(seen.blurs).toBe(0);
});
