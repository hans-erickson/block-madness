// The chapters campaign (REQ-072, REQ-075): `./run.sh campaign` shows chapters, gem markers, and the roguelike lock.
import { expect, test } from '@playwright/test';
import { readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

test('lists the built chapters with gem markers and a locked roguelike', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('set-tag')).toHaveText(/new campaign/i);
  await page.getByTestId('play').click();
  const scroll = page.getByTestId('levels-scroll');
  await expect(scroll.locator('h3').first()).toHaveText('1 · Basics');
  await expect(scroll.locator('h3').nth(1)).toHaveText('2 · Routing');
  await expect(page.getByTestId('gem-count')).toHaveText(/Gems 0\/15/);
  await expect(page.getByTestId('gem-10')).toHaveText('◇');
  await expect(page.getByTestId('roguelike')).toBeDisabled();
  await expect(page.getByTestId('roguelike')).toContainText('needs 15 more gems');
});

test('fourteen gems keep the lock; fifteen open it; a collected gem shows filled', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game);
  const ids: string[] = await page.evaluate(() => (window as any).__game.levels.map((l: { id: string }) => l.id));
  const seed = (n: number) => page.evaluate((list) => {
    localStorage.setItem('block-madness.campaign.v1', JSON.stringify({ best: {}, gems: Object.fromEntries(list.map((i) => [i, true])), muted: true }));
  }, ids.slice(9, 9 + n));
  await seed(14);
  await page.reload();
  await page.getByTestId('play').click();
  await expect(page.getByTestId('gem-count')).toHaveText(/Gems 14\/15/);
  await expect(page.getByTestId('roguelike')).toContainText('needs 1 more gem');
  await expect(page.getByTestId('gem-10')).toHaveText('◆');
  await seed(15);
  await page.reload();
  await page.getByTestId('play').click();
  await page.getByTestId('roguelike').click();
  await expect(page.getByTestId('coming-soon')).toBeVisible();
});

test('the dev server saves a snapshot to snapshots/ and ?snapshot= opens it paused (REQ-078)', async ({ page }) => {
  await page.goto('/?level=1');
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.3, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  await page.keyboard.press('s');
  const toast = page.getByTestId('toast');
  await expect(toast).toHaveText(/Snapshot saved: snapshots\/.+\.json/);
  const name = (await toast.textContent())!.replace('Snapshot saved: snapshots/', '');
  try {
    await page.goto(`/?snapshot=${name}`);
    await expect(toast).toHaveText(new RegExp(`Snapshot ${name.replace(/\./g, '\\.')}: shot 1, step [1-9]`));
    await expect(page.getByTestId('resume')).toBeVisible();
  } finally {
    unlinkSync(join('snapshots', name));
  }
});

test('the pause screen browses the saved snapshots and resumes the one picked (REQ-119)', async ({ page }) => {
  await page.goto('/?level=1');
  await page.waitForTimeout(300);
  await page.keyboard.press('s');
  const toast = page.getByTestId('toast');
  await expect(toast).toHaveText(/Snapshot saved: snapshots\/.+\.json/);
  const name = (await toast.textContent())!.replace('Snapshot saved: snapshots/', '');
  try {
    await page.goto('/?level=2');
    await page.getByTestId('pause').click();
    await page.getByTestId('browse').click();
    const item = page.getByTestId(`snap-item-${name}`);
    await expect(item).toBeVisible();
    await expect(page.getByTestId(`snap-watch-${name}`)).toBeVisible();
    await expect(item).toContainText('1. ');
    await page.getByTestId('snap-filter').fill('no such words anywhere');
    await expect(item).toHaveCount(0);
    await page.getByTestId('snap-filter').fill(name.replace(/\.json$/, ''));
    await page.getByTestId(`snap-${name}`).click();
    await expect(toast).toHaveText(new RegExp(`Snapshot ${name.replace(/\./g, '\\.')}: shot 1, step`));
    await expect(page.locator('.hud')).toContainText('1. ');
    await expect(page.getByTestId('resume')).toBeVisible();
    await page.getByTestId('browse').click();
    await page.getByTestId('snap-back').click();
    await expect(page.getByTestId('resume')).toBeVisible();
  } finally {
    unlinkSync(join('snapshots', name));
  }
});

test('a snapshot can be watched from the start, stepped by shot, and taken over (REQ-121)', async ({ page }) => {
  test.setTimeout(60_000); // the recorded first shot plays out before the snapshot is saved
  await page.goto('/?level=2');
  await page.waitForFunction(() => (window as any).__game?.world);
  const box = (await page.locator('canvas').boundingBox())!;
  const shoot = async (x: number) => {
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * x, box.y + box.height * 0.3, { steps: 8 });
    await page.mouse.up();
  };
  const phase = () => page.evaluate(() => (window as any).__game.world.phase as string);
  await shoot(0.35);
  await page.getByTestId('ff').click(); await page.getByTestId('ff').click();
  await page.waitForFunction(() => (window as any).__game.world.phase !== 'flying', undefined, { timeout: 20_000 });
  test.skip(await phase() !== 'aiming', 'level 2 ended in one shot');
  await shoot(0.65);
  await page.waitForTimeout(400);
  await page.keyboard.press('s');
  const toast = page.getByTestId('toast');
  await expect(toast).toHaveText(/Snapshot saved: snapshots\/.+\.json/);
  const name = (await toast.textContent())!.replace('Snapshot saved: snapshots/', '');
  try {
    await page.getByTestId('pause').click();
    await page.getByTestId('browse').click();
    await page.getByTestId('snap-filter').fill(name.replace(/\.json$/, ''));
    await page.getByTestId(`snap-watch-${name}`).click();
    const status = page.getByTestId('watch-status');
    await expect(page.getByTestId('watch-bar')).toBeVisible();
    await expect(status).toHaveText(/shot 1 of 2/);
    await page.keyboard.press('ArrowRight');
    await expect(status).toHaveText(/shot 2 of 2/);
    expect(await phase()).toBe('aiming');
    await expect.poll(() => page.evaluate(() => (window as any).__game.lastPreviewLength)).toBeGreaterThan(0); // the coming aim shows
    await page.getByTestId('watch-play').click();
    await expect(status).toHaveText(/End of the snapshot \(shot 2, flying\)$/, { timeout: 15_000 });
    // Backward (REQ-121): left of the slider's middle.
    const time = () => page.evaluate(() => (window as any).__game.world.time as number);
    const t0 = await time();
    await page.getByTestId('watch-speed').fill('-7');
    await expect(page.getByTestId('watch-speed-text')).toHaveText('×−1');
    await page.getByTestId('watch-play').click();
    await expect(status).toHaveText(/shot 2 of 2/);
    await expect.poll(time).toBeLessThan(t0 - 30);
    await page.getByTestId('watch-play').click();
    await page.getByTestId('watch-speed').fill('-3');
    await expect(page.getByTestId('watch-speed-text')).toHaveText('×−0.25');
    await page.getByTestId('watch-speed').fill('0');
    await expect(page.getByTestId('watch-speed-text')).toHaveText('×0');
    await page.getByTestId('watch-speed').fill('7');
    await page.getByTestId('watch-restart').click();
    await expect(status).toHaveText(/shot 1 of 2/);
    await page.keyboard.press('ArrowRight');
    await expect(status).toHaveText(/shot 2 of 2/);
    await page.getByTestId('watch-prev').click();
    await expect(status).toHaveText(/shot 1 of 2/);
    await page.keyboard.press('ArrowRight');
    await expect(status).toHaveText(/shot 2 of 2/);
    await page.getByTestId('watch-takeover').click();
    await expect(page.getByTestId('watch-bar')).toBeHidden();
    expect(await page.evaluate(() => (window as any).__game.inputs.length)).toBe(1);
    expect(await page.evaluate(() => (window as any).__game.replay)).toBeNull();
    await expect(toast).toHaveText('Your shot: shot 2');
  } finally {
    unlinkSync(join('snapshots', name));
  }
});

// Play-test notes (REQ-080) and snapshots after the level ends (REQ-078), through the dev server.
const snapFiles = () => { try { return new Set(readdirSync('snapshots')); } catch { return new Set<string>(); } };
const newFiles = (before: Set<string>) => [...snapFiles()].filter((f) => !before.has(f));

test('N mid-shot opens a note box; typed s and n stay in the text; Done saves the note and its snapshot (REQ-080)', async ({ page }) => {
  await page.goto('/?level=1');
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.3, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const before = snapFiles();
  await page.keyboard.press('n');
  const text = page.getByTestId('note-text');
  await expect(text).toBeFocused();
  await page.keyboard.type('balls stuck near the steel cup');
  await expect(text).toHaveValue('balls stuck near the steel cup');
  expect(newFiles(before)).toEqual([]); // typing "s" saved no snapshot
  await page.getByTestId('note-done').click();
  await expect(page.getByTestId('toast')).toHaveText(/Note saved: snapshots\/.+\.txt/);
  await expect(page.getByTestId('resume')).toBeVisible(); // still paused
  const files = newFiles(before);
  try {
    expect(files.sort()).toHaveLength(2);
    const txt = files.find((f) => f.endsWith('.txt'))!, json = files.find((f) => f.endsWith('.json'))!;
    expect(readFileSync(join('snapshots', txt), 'utf8')).toMatch(/^Level 1 .+\nShot 1, flying, step \d+\nSnapshot .+\.json.*\n\nballs stuck near the steel cup\n$/);
    expect(JSON.parse(readFileSync(join('snapshots', json), 'utf8')).note).toBe('balls stuck near the steel cup');
  } finally {
    for (const f of files) unlinkSync(join('snapshots', f));
  }
});

test('Escape in the note box discards the note (REQ-080)', async ({ page }) => {
  await page.goto('/?level=1');
  await page.waitForTimeout(300);
  const before = snapFiles();
  await page.keyboard.press('n');
  await page.getByTestId('note-text').fill('never mind');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('note-text')).toHaveCount(0);
  await expect(page.getByTestId('resume')).toBeVisible();
  await page.waitForTimeout(300);
  expect(newFiles(before)).toEqual([]);
});

test('after a clear: results have Save snapshot, Note, and Snapshots, the pause screen opens, and the snapshot opens paused (REQ-078, REQ-080)', async ({ page }) => {
  await page.goto('/?level=e2e');
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5 + 150, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText('Level cleared!')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('browse')).toBeVisible(); // REQ-121
  const before = snapFiles();
  await page.getByTestId('note').click();
  await page.getByTestId('note-text').fill('layout: the block is too easy');
  await page.getByTestId('note-done').click();
  await expect(page.getByText('Level cleared!')).toBeVisible(); // back to the results
  await expect(page.getByTestId('toast')).toHaveText(/Note saved/);
  await page.getByTestId('snapshot').click();
  await expect(page.getByTestId('toast')).toHaveText(/Snapshot saved: snapshots\/.+\.json/);
  const name = (await page.getByTestId('toast').textContent())!.replace('Snapshot saved: snapshots/', '');
  const files = newFiles(before);
  try {
    expect(files).toHaveLength(3);
    expect(readFileSync(join('snapshots', files.find((f) => f.endsWith('.txt'))!), 'utf8')).toContain('cleared');
    await page.goto(`/?snapshot=${name}`);
    await expect(page.getByTestId('resume')).toBeVisible();
    await page.waitForTimeout(1200);
    await expect(page.getByText('Level cleared!')).toHaveCount(0); // stays paused on the final board
    await page.getByTestId('resume').click();
    await expect(page.getByText('Level cleared!')).toBeVisible();
  } finally {
    for (const f of files) unlinkSync(join('snapshots', f));
  }
});

/** Play the recorded shots through the game, at ×4 (REQ-082 tests). */
async function playShots(page: import('@playwright/test').Page, shots: { dir: [number, number] }[]): Promise<void> {
  for (const s of shots) {
    await page.waitForFunction(() => (window as any).__game?.world?.phase === 'aiming'); // the page may still be loading
    await page.evaluate((d) => { const g = (window as any).__game; g.release({ dir: { x: d[0], y: d[1] } }); g.setSpeed(4); }, s.dir);
  }
}

test('a gem pays mad money; on a replay a coin stands in its place, and the HUD shows the best stars (REQ-074, REQ-082, REQ-083)', async ({ page }) => {
  const sol = JSON.parse(readFileSync('src/levels/campaign/010.solution.json', 'utf8'));
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('block-madness.campaign.v1', JSON.stringify({ best: {}, gems: {}, muted: true })));
  await page.goto('/?level=10');
  await expect(page.getByTestId('best')).toBeHidden(); // never cleared
  await playShots(page, sol.gemShots);
  await expect(page.getByText('Level cleared!')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('gem-result')).toHaveText(/Gem collected/);
  const earned = Number((await page.getByTestId('earned').textContent())!.replace(/[^0-9]/g, ''));
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('block-madness.campaign.v1')!));
  const s1 = await saved();
  await expect(page.getByTestId('best-result').locator('i.on')).toHaveCount(s1.best['treasury']);
  expect(earned).toBeGreaterThanOrEqual(60); // the gem (10 × its HP) and the clear
  expect(s1.money).toBe(earned);
  // Replay: the gem is now a coin; breaking it pays again but the gem count stays.
  await page.getByTestId('replay').click();
  expect(await page.evaluate(() => (window as any).__game.world.level.coin)).toBe(true);
  await expect(page.getByTestId('best')).toBeVisible();
  await expect(page.getByTestId('best').locator('i.on')).toHaveCount(s1.best['treasury']);
  await playShots(page, sol.gemShots);
  await expect(page.getByText('Level cleared!')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('gem-result')).toHaveText('Coin collected!');
  const s2 = await saved();
  expect(s2.money).toBe(earned * 2);
  expect(Object.keys(s2.gems)).toEqual(['treasury']);
  await page.getByTestId('levels').click();
  await expect(page.getByTestId('money')).toHaveText((earned * 2).toLocaleString('en-US'));
  await expect(page.getByTestId('money').getByRole('img', { name: 'Mad money' })).toBeVisible();
});

test('the end screen shows the record, not just this attempt (REQ-083)', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('block-madness.campaign.v1', JSON.stringify({ best: { treasury: 2 }, gems: {}, muted: true })));
  for (const [phase, title] of [['failed', 'Level failed'], ['cleared', 'Level cleared!']] as const) {
    await page.goto('/?level=10');
    await page.waitForFunction(() => (window as any).__game?.world?.phase === 'aiming');
    // A slow attempt: one star at most.
    await page.evaluate((p) => { const w = (window as any).__game.world; w.shotsUsed = 50; w.phase = p; }, phase);
    await expect(page.getByText(title)).toBeVisible();
    await expect(page.getByTestId('best-result')).toHaveAttribute('aria-label', 'Best: 2 stars');
    await page.screenshot({ path: `.shots/best-${phase}.png` });
  }
  // Never cleared: a failed attempt has no record to show.
  await page.evaluate(() => localStorage.setItem('block-madness.campaign.v1', JSON.stringify({ best: {}, gems: {}, muted: true })));
  await page.goto('/?level=10');
  await page.waitForFunction(() => (window as any).__game?.world?.phase === 'aiming');
  await page.evaluate(() => { (window as any).__game.world.phase = 'failed'; });
  await expect(page.getByText('Level failed')).toBeVisible();
  await expect(page.getByTestId('best-result')).toBeHidden();
});

test('a replay that leaves the coin says nothing about a gem (REQ-074)', async ({ page }) => {
  const sol = JSON.parse(readFileSync('src/levels/campaign/010.solution.json', 'utf8'));
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('block-madness.campaign.v1', JSON.stringify({ best: {}, gems: { treasury: true }, muted: true })));
  await page.goto('/?level=10');
  await playShots(page, sol.shots);
  await expect(page.getByText('Level cleared!')).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => (window as any).__game.world.gemTaken ?? false)).toBe(false);
  await expect(page.getByTestId('gem-result')).toHaveCount(0);
});

test('two boards: the Mirror World path is drawn at the back board\'s size, and no frame blurs anything afresh', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('play').click();
  await page.getByTestId('level-129').click();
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
