// Concept preview levels (REQ-064): `./run.sh preview` shows only the preview set, all unlocked.
import { expect, test } from '@playwright/test';

test('preview mode lists only the concept levels, all unlocked, and plays them', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('set-tag')).toHaveText(/concept preview/i);
  await page.getByTestId('play').click();
  const grid = page.getByTestId('levels-scroll');
  await expect(grid.locator("button")).toHaveCount(27);
  for (const n of [5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]) await expect(page.getByTestId(`level-${n}`)).toBeEnabled();
  await expect(page.getByTestId('level-5')).toHaveText(/^5/); // numbers stay when levels are deleted
  await page.getByTestId('level-10').click();
  await expect(page.locator('.hud')).toContainText('10. Both Sides');
});
