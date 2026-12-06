import { expect, test, type Page } from '@playwright/test';

/** Drag on the canvas with the mouse, or with real touch events (CDP) on mobile. */
async function drag(page: Page, from: [number, number], to: [number, number], touch: boolean) {
  if (!touch) {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 8 });
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
  for (let i = 1; i <= 8; i++) {
    const x = from[0] + ((to[0] - from[0]) * i) / 8, y = from[1] + ((to[1] - from[1]) * i) / 8;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function canvasPoint(page: Page, fx: number, fy: number): Promise<[number, number]> {
  const box = (await page.locator('canvas').boundingBox())!;
  return [box.x + box.width * fx, box.y + box.height * fy];
}

test('title → level select → play → aim and fire → shot advances (REQ-035, REQ-037)', async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Block Madness' })).toBeVisible();
  await page.getByTestId('play').click();
  await expect(page.getByTestId('level-1')).toBeEnabled();
  await expect(page.getByTestId('level-2')).toBeDisabled();
  await page.getByTestId('level-1').click();
  await expect(page.locator('.hud')).toContainText('Shot 1');
  const start = await canvasPoint(page, 0.5, 0.4);
  await drag(page, start, [start[0] - 20, start[1] + 120], isMobile);
  await expect(page.locator('.hud')).toContainText('Shot 2', { timeout: 15_000 });
  // The page never scrolls or zooms during play.
  expect(await page.evaluate(() => [window.scrollX, window.scrollY, window.visualViewport?.scale ?? 1])).toEqual([0, 0, 1]);
  expect(errors).toEqual([]);
});

test('aim line stays visible with the pointer near the top of the playfield (REQ-002)', async ({ page }) => {
  await page.goto('/?level=1');
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6);
  await page.mouse.down();
  for (const [fx, fy] of [[0.5, 0.02], [0.05, 0.02], [0.95, 0.05], [0.02, 0.85]]) {
    await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy, { steps: 4 });
    await page.waitForTimeout(80);
    expect(await page.evaluate(() => (window as any).__game.lastPreviewLength)).toBeGreaterThan(2);
  }
  // Moving below the launch line shows the cancel state (no preview) and releasing fires nothing.
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.999, { steps: 4 });
  await page.waitForTimeout(80);
  expect(await page.evaluate(() => (window as any).__game.lastPreviewLength)).toBe(0);
  await page.mouse.up();
  await expect(page.locator('.hud')).toContainText('Shot 1');
});

test('pause offers resume, retry and level select (REQ-035)', async ({ page }) => {
  await page.goto('/?level=1');
  await page.getByTestId('pause').click();
  await expect(page.getByTestId('resume')).toBeVisible();
  await expect(page.getByTestId('retry')).toBeVisible();
  await expect(page.getByTestId('levels')).toBeVisible();
  await page.getByTestId('resume').click();
  await expect(page.getByTestId('resume')).toBeHidden();
});

test('clearing a level shows results with stars (REQ-010, REQ-031)', async ({ page, isMobile }) => {
  await page.goto('/?level=e2e');
  const start = await canvasPoint(page, 0.5, 0.5);
  await drag(page, start, [start[0], start[1] + 150], isMobile);
  await expect(page.getByText('Level cleared!')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('stars')).toHaveText('★★★');
  await expect(page.getByTestId('replay')).toBeVisible(); // REQ-035: cleared → Replay, not Retry
  await expect(page.getByTestId('retry')).toHaveCount(0);
});

test('all buttons are at least 44 px tap targets (REQ-037)', async ({ page }) => {
  await page.goto('/?level=1');
  const check = async (sel: string, min: number) => {
    const buttons = await page.locator(sel).all();
    expect(buttons.length).toBeGreaterThanOrEqual(min);
    for (const b of buttons) {
      const box = (await b.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  };
  await check('.hud button:visible', 2); // pause and fast-forward (recall appears mid-shot)
  await page.getByTestId('pause').click();
  await check('.overlay button:visible', 4); // resume, retry, levels, sound
});

test('sound is switched on the pause screen and stays off across reloads (REQ-034)', async ({ page }) => {
  await page.goto('/?level=1');
  await page.getByTestId('pause').click();
  await expect(page.getByTestId('sound')).toHaveText('Sound: on');
  await page.getByTestId('sound').click();
  await expect(page.getByTestId('sound')).toHaveText('Sound: off');
  await expect(page.getByTestId('resume')).toBeVisible(); // still paused
  await page.reload();
  await page.getByTestId('pause').click();
  await expect(page.getByTestId('sound')).toHaveText('Sound: off');
});

test('level select lists every level, fits the screen width, and scrolls vertically (REQ-035)', async ({ page }) => {
  await page.goto('/');
  // Unlock everything: a best score for every level.
  await page.evaluate(() => {
    const best: Record<string, number> = {};
    for (let i = 1; i <= 99; i++) best[i] = 2;
    localStorage.setItem('block-madness.v1', JSON.stringify({ best, muted: true }));
  });
  await page.reload();
  await page.getByTestId('play').click();
  const n = await page.locator('[data-testid^="level-"]').count();
  expect(n).toBeGreaterThanOrEqual(20);
  const last = page.getByTestId(`level-${n}`);
  await expect(last).toBeEnabled();
  const m = await page.getByTestId('levels-scroll').evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth, sh: e.scrollHeight, ch: e.clientHeight, top: e.scrollTop }));
  expect(m.sw).toBeLessThanOrEqual(m.cw); // no horizontal scrolling
  if (n > 20) {
    expect(m.sh).toBeGreaterThan(m.ch);
    // scrolled toward the highest unlocked level (set on the next animation frame)
    await expect.poll(() => page.getByTestId('levels-scroll').evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
    await expect(page.getByText('Advanced')).toBeVisible();
  }
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
});

test('an mutual reserve can be aimed and fired while balls are in flight (REQ-045)', async ({ page, isMobile }) => {
  await page.goto('/?level=1');
  const start = await canvasPoint(page, 0.5, 0.4);
  await drag(page, start, [start[0] - 20, start[1] + 120], isMobile);
  await page.evaluate(() => { (window as any).__game.world.mutual.held = true; });
  await expect(page.getByTestId('mutual')).toBeVisible();
  const before = await page.evaluate(() => (window as any).__game.world.balls.length);
  await drag(page, start, [start[0] + 40, start[1] + 100], isMobile);
  const after = await page.evaluate(() => ({ n: (window as any).__game.world.balls.length, held: (window as any).__game.world.mutual.held }));
  expect(after.held).toBe(false);
  expect(after.n).toBeGreaterThan(before);
  await expect(page.getByTestId('mutual')).toHaveCount(0);
});

test('the star meter sits beside the shot count with three stars lit on shot 1 (REQ-051)', async ({ page }) => {
  await page.goto('/?level=1');
  const meter = page.getByTestId('starmeter');
  await expect(meter).toBeVisible();
  for (const k of [1, 2, 3]) await expect(page.getByTestId(`star-${k}`)).toHaveClass(/on/);
  await expect(meter).toHaveAttribute('title', '3 stars still possible');
  const box = await meter.boundingBox();
  const hud = await page.locator('.hud').boundingBox();
  expect(box && hud && box.y + box.height <= hud.y + hud.height).toBe(true); // inside the HUD, not over the playfield
  const vw = page.viewportSize()!.width;
  expect(box!.x + box!.width).toBeLessThanOrEqual(vw);
});

test('a message disappears as soon as the player presses to aim (REQ-041)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'pointer press covered by the desktop project');
  await page.goto('/?level=1');
  const toast = page.locator('.toast');
  await expect(toast).toBeVisible();
  const p = await canvasPoint(page, 0.5, 0.4);
  await page.mouse.move(...p);
  await page.mouse.down();
  await expect(toast).toBeHidden();
  await page.mouse.up();
});

test('the star meter stays fully visible in short and narrow windows (REQ-051)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'viewport sizes are set explicitly');
  for (const [width, height] of [[1280, 720], [800, 600], [1280, 480], [320, 640]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/?level=showcase');
    const star = (await page.getByTestId('starmeter').boundingBox())!;
    const title = (await page.locator('.hud .title').boundingBox())!;
    expect(star.width, `${width}x${height}`).toBeGreaterThanOrEqual(36);
    expect(star.x + star.width, `${width}x${height}`).toBeLessThanOrEqual(title.x + title.width + 1);
  }
});

test('the launcher leaves no marks along the bottom edge when it moves (DES-013)', async ({ browser, isMobile }) => {
  test.skip(isMobile, 'a desktop window size reproduces the rounding');
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  await page.goto('/?level=1');
  for (const x of [100, 600, 360]) {
    await page.evaluate((lx) => { (window as any).__game.world.launcherX = lx; }, x);
    await page.waitForTimeout(150);
  }
  const stray = await page.evaluate(() => {
    const c = document.querySelector('canvas')!; const g = c.getContext('2d')!;
    const lx = ((window as any).__game.world.launcherX * c.width) / 720, margin = (40 * c.width) / 720;
    let n = 0;
    for (let y = c.height - 3; y < c.height; y++) {
      const d = g.getImageData(0, y, c.width, 1).data;
      for (let x = 0; x < c.width; x++) if (Math.abs(x - lx) > margin && d[x * 4] > 120 && d[x * 4 + 1] > 90) n++;
    }
    return n;
  });
  expect(stray).toBe(0);
  await page.close();
});

test('S during a shot saves a snapshot (a download without the dev server), and the pause screen has the button (REQ-078)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard shortcut covered by the desktop project');
  await page.goto('/?level=1');
  await drag(page, await canvasPoint(page, 0.5, 0.6), await canvasPoint(page, 0.35, 0.3), false);
  const download = page.waitForEvent('download');
  await page.keyboard.press('s');
  expect((await download).suggestedFilename()).toMatch(/^snapshot-.*\.json$/);
  await expect(page.getByTestId('toast')).toHaveText(/Snapshot downloaded/);
  await page.getByTestId('pause').click();
  await expect(page.getByTestId('snapshot')).toBeVisible();
  await expect(page.getByTestId('toast')).toBeVisible(); // above the pause screen
});
