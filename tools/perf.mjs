// Measure frame rate on ?level=stress&fps at ×1, ×2, and ×4 in headless Chromium, normally and in
// Midnight (REQ-070, &midnight=1).
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
const server = spawn('npx', ['vite', 'preview', '--port', '4174', '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1500));
const browser = await chromium.launch({ args: ['--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 420, height: 800 } });
  await page.goto('http://127.0.0.1:4174/?level=stress&fps');
  const box = await page.locator('canvas').boundingBox();
  // Point-to-aim: hold at a point above the launcher, direction (-0.05, -1).
  const lx = box.x + box.width / 2, ly = box.y + box.height * (1049 / 1056), dy = box.height * 0.5;
  for (const mode of ['', '&midnight=1']) for (const speed of [1, 2, 4]) {
    // A fresh level and shot for each speed, so every measurement has a full volley in flight.
    await page.goto(`http://127.0.0.1:4174/?level=stress&fps${mode}`);
    await page.waitForTimeout(300);
    await page.mouse.move(lx - 0.05 * dy, ly - dy);
    await page.mouse.down();
    await page.mouse.up();
    for (let s = 1; s < speed; s *= 2) await page.getByTestId('ff').click();
    await page.waitForTimeout(1200 / speed); // same game time into the shot at every speed
    const r = await page.evaluate(() => new Promise((res) => {
      const t = []; let last = performance.now();
      const f = (now) => { t.push(now - last); last = now; if (t.length < 120) requestAnimationFrame(f); else res(t); };
      requestAnimationFrame(f);
    }));
    const balls = await page.evaluate(() => window.__game.world?.balls.length ?? 0);
    const avg = r.reduce((a, b) => a + b, 0) / r.length;
    const p95 = [...r].sort((a, b) => a - b)[Math.floor(r.length * 0.95)];
    console.log(`${mode ? 'midnight ' : ''}x${speed}: ${(1000 / avg).toFixed(1)} fps avg, p95 frame ${p95.toFixed(1)} ms, balls in flight ${balls}`);
  }
} finally { await browser.close(); server.kill(); }
