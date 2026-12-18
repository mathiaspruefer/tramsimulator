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
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules/@babylonjs/loaders')) {
            return 'babylon-loaders';
          }
          if (id.includes('node_modules/@babylonjs/core')) {
            return 'babylon-core';
          }
          return undefined;
        },
      },
    },
  },
});
