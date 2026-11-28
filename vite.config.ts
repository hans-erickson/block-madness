import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { host: '0.0.0.0', strictPort: true },
  build: { outDir: 'dist', target: 'es2022' },
});
