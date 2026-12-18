import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base ensures static bundles work on both Cloudflare Pages root and GitHub Pages subpaths.
  base: './',
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
  },
});
