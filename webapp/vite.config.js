import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { readFileSync } from 'node:fs';

// Local preview only: the website's logo lives one folder up.
const siteFiles = {
  name: 'site-files',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/app-icon.png', (_req, res) => { res.setHeader('Content-Type', 'image/png'); res.end(readFileSync(new URL('../app-icon.png', import.meta.url))); });
  },
};

// Served from https://shesayllc.com/web/. Each page is its own file, loaded
// when it is opened; the shared code (Supabase, Preact) is one cached file.
export default defineConfig({
  base: '/web/',
  plugins: [preact(), siteFiles],
  build: {
    outDir: '../web',
    emptyOutDir: true,
    target: 'es2020',
    modulePreload: { polyfill: false },
    rollupOptions: {
      output: {
        manualChunks: id => (id.includes('node_modules/@supabase') ? 'supabase' : undefined),
      },
    },
  },
  server: { port: 5180, host: true, fs: { allow: ['..'] } },
});
