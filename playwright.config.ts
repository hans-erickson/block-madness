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
    // The chapters campaign (REQ-072): `./run.sh campaign` sets VITE_CAMPAIGN=1.
    { command: 'VITE_CAMPAIGN=1 npx vite --port 4176 --strictPort --bypass-lock', url: 'http://127.0.0.1:4176', reuseExistingServer: true },
    // Development tools off (REQ-081): `./run.sh --no-dev-tools` sets VITE_DEV_TOOLS=0.
    { command: 'VITE_DEV_TOOLS=0 npx vite --port 4177 --strictPort --bypass-lock', url: 'http://127.0.0.1:4177', reuseExistingServer: true },
    // The level editor (REQ-136): `./run.sh edit` sets VITE_EDIT=1.
    { command: 'VITE_EDIT=1 npx vite --port 4178 --strictPort --bypass-lock', url: 'http://127.0.0.1:4178', reuseExistingServer: true },
    // Hex Madness (block-madness/hex-madness): `./run.sh hex` sets VITE_HEX=1.
    { command: 'VITE_HEX=1 npx vite --port 4179 --strictPort --bypass-lock', url: 'http://127.0.0.1:4179', reuseExistingServer: true },
  ],
  projects: [
    { name: 'desktop', testIgnore: /(fx|preview|campaign|nodev|editor|hex)\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 900, height: 900 } } },
    { name: 'mobile', testIgnore: /(fx|preview|campaign|nodev|editor|hex)\.spec/, use: { ...devices['Pixel 7'] } },
    { name: 'fx', testMatch: /fx\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 900, height: 900 }, baseURL: 'http://127.0.0.1:4174' } },
    { name: 'preview', testMatch: /preview\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 900, height: 900 }, baseURL: 'http://127.0.0.1:4175' } },
    { name: 'campaign', testMatch: /campaign\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 900, height: 900 }, baseURL: 'http://127.0.0.1:4176' } },
    { name: 'editor', testMatch: /editor\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 950 }, baseURL: 'http://127.0.0.1:4178' } },
    { name: 'hex', testMatch: /hex\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 900, height: 900 }, baseURL: 'http://127.0.0.1:4179' } },
    { name: 'nodev', testMatch: /nodev\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 900, height: 900 }, baseURL: 'http://127.0.0.1:4177' } },
  ],
});
