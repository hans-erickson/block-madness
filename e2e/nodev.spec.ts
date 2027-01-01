// The development tools switch (REQ-081): a dev server started with VITE_DEV_TOOLS=0 has no snapshots or notes.
import { expect, test } from '@playwright/test';

test('with the development tools off, S, N, the buttons, and ?snapshot= do nothing (REQ-081)', async ({ page }) => {
  await page.goto('/?level=1');
  await page.waitForTimeout(300);
  await page.keyboard.press('s');
  await page.keyboard.press('n');
  await expect(page.getByTestId('note-text')).toHaveCount(0);
  await expect(page.getByText(/Snapshot (saved|downloaded)|Note saved/)).toHaveCount(0);
  await page.getByTestId('pause').click();
  await expect(page.getByTestId('resume')).toBeVisible();
  await expect(page.getByTestId('snapshot')).toHaveCount(0);
  await expect(page.getByTestId('note')).toHaveCount(0);
  await expect(page.getByTestId('browse')).toHaveCount(0); // REQ-119
  await page.goto('/?snapshot=anything.json');
  await page.waitForTimeout(500);
  await expect(page.getByText(/snapshot/i)).toHaveCount(0);
});

test('without the development tools there are no performance reports and no benchmark (REQ-150, REQ-151)', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('__perf')) asked.push(r.url()); });
  await page.goto('/?perf&bench');
  await expect(page.getByTestId('play')).toBeVisible();
  await page.goto('/?perf&level=1');
  await expect(page.locator('.hud')).toContainText('Shot 1');
  expect(asked).toEqual([]);
});
