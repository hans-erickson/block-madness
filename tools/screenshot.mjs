// Dev helper: screenshot the built game. Usage (in container):
//   node tools/screenshot.mjs "<query>" <name> [actions-json]
// actions: [{"drag":[x0,y0,x1,y1],"hold":"name"}, {"wait":ms}, {"click":"testid"}, {"eval":"js"}, {"shot":"name"}]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';

const [query = '', name = 'shot', actionsJson = '[]'] = process.argv.slice(2);
const server = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1500));
const browser = await chromium.launch();
try {
  // SHOT_W and SHOT_H set another viewport, e.g. a landscape window.
  const page = await browser.newPage({ viewport: { width: Number(process.env.SHOT_W ?? 420), height: Number(process.env.SHOT_H ?? 760) }, deviceScaleFactor: 1 });
  page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  await page.goto(`http://127.0.0.1:4173/${query}`);
  await page.waitForTimeout(400);
  for (const a of JSON.parse(actionsJson)) {
    if (a.drag) {
      const [x0, y0, x1, y1] = a.drag;
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      await page.mouse.move(x1, y1, { steps: 8 });
      if (a.hold) { await page.waitForTimeout(150); await page.screenshot({ path: `.shots/${a.hold}.png` }); }
      await page.mouse.up();
    } else if (a.wait) await page.waitForTimeout(a.wait);
    else if (a.click) await page.getByTestId(a.click).click();
    else if (a.eval) { const v = await page.evaluate(a.eval); if (v !== undefined) console.log("eval:", JSON.stringify(v)); }
    else if (a.shot) await page.screenshot({ path: `.shots/${a.shot}.png` });
  }
  await page.screenshot({ path: `.shots/${name}.png` });
} finally {
  await browser.close();
  server.kill();
}
