import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// On GitHub Pages the site lives at https://<user>.github.io/<repo>/, so the build needs that
// sub-path as its base. The deploy workflow sets VITE_BASE; locally it's "/".
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [react()],
  // 127.0.0.1 explicitly: plain "localhost" can end up IPv6-only on macOS, and then
  // http://127.0.0.1:5173 (and Firebase's emulator sign-in, which uses 127.0.0.1) can't reach it.
  server: { port: 5173, host: '127.0.0.1' },
});
