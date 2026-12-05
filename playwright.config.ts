import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { baseURL: 'http://127.0.0.1:4173' },
  webServer: [
    { command: 'npx vite preview --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: true },
    // The effects viewer exists only in a dev server started with VITE_FX=1 (REQ-053, DEC-020).
    { command: 'VITE_FX=1 npx vite --port 4174 --strictPort', url: 'http://127.0.0.1:4174', reuseExistingServer: true },
    // Concept preview levels (REQ-064): `./run.sh preview` sets VITE_PREVIEW=1 (a second dev server needs --bypass-lock).
    { command: 'VITE_PREVIEW=1 npx vite --port 4175 --strictPort --bypass-lock', url: 'http://127.0.0.1:4175', reuseExistingServer: true },
  ],
  projects: [
    { name: 'desktop', testIgnore: /(fx|preview)\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 900, height: 900 } } },
    { name: 'mobile', testIgnore: /(fx|preview)\.spec/, use: { ...devices['Pixel 7'] } },
    { name: 'fx', testMatch: /fx\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 900, height: 900 }, baseURL: 'http://127.0.0.1:4174' } },
    { name: 'preview', testMatch: /preview\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 900, height: 900 }, baseURL: 'http://127.0.0.1:4175' } },
  ],
});
