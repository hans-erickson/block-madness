// A dev server for the screenshot helpers, on its own port so it never meets the one you play on (5173).
// Not 4190: fetch refuses it as a blocked port.
import { spawn } from 'node:child_process';

export async function startServer(env, port = 4191) {
  const url = `http://127.0.0.1:${port}/`;
  const child = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore', env: { ...process.env, ...env } });
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error(`the dev server stopped; is port ${port} in use?`);
    try { if ((await fetch(url)).ok) return { url, stop: () => child.kill() }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill();
  throw new Error('the dev server did not start');
}
