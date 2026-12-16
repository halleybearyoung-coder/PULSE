import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build:single` packs the whole app (HTML, CSS and all JavaScript) into one
// self-contained single-file/index.html.
const single = process.env.SINGLE_FILE === 'true';

import { readFileSync } from 'node:fs';

const version = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version;

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  // On GitHub Pages the site lives at https://<user>.github.io/<repo>/, so the build needs that
  // sub-path as its base. The deploy workflow sets VITE_BASE; locally it's "/". The single-file
  // build uses "./" so the file works from whatever folder it's uploaded to.
  base: single ? './' : process.env.VITE_BASE || '/',
  plugins: single ? [react(), viteSingleFile()] : [react()],
  build: single ? { outDir: 'single-file', emptyOutDir: true, chunkSizeWarningLimit: 5000 } : {},
  publicDir: single ? false : 'public',
  // 127.0.0.1 explicitly: plain "localhost" can end up IPv6-only on macOS, and then
  // http://127.0.0.1:5173 (and Firebase's emulator sign-in, which uses 127.0.0.1) can't reach it.
  server: { port: 5173, host: '127.0.0.1' },
});
