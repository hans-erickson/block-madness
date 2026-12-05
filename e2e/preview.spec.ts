// Concept preview levels (REQ-064): `./run.sh preview` shows only the preview set, all unlocked.
import { expect, test } from '@playwright/test';

test('preview mode lists only the concept levels, all unlocked, and plays them', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('set-tag')).toHaveText(/concept preview/i);
  await page.getByTestId('play').click();
  const grid = page.getByTestId('levels-scroll');
  await expect(grid.locator("button")).toHaveCount(10);
  for (let n = 1; n <= 10; n++) await expect(page.getByTestId(`level-${n}`)).toBeEnabled();
  await page.getByTestId('level-10').click();
  await expect(page.locator('.hud')).toContainText('10. Both Sides');
});
