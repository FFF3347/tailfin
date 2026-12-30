import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: process.env['GITHUB_ACTIONS'] === 'true' ? '/tailfin/' : '/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, 'src'),
      '@engine': resolve(import.meta.dirname, 'src/engine'),
    },
  },
  build: {
    target: 'es2022',
    // Cloud Lab preview build only (scripts/cloud-lab-preview.mjs): inline
    // binary assets (Draco WASM) as base64 so the committed static preview
    // stays UTF-8 text. Normal builds keep hashed asset files.
    ...(process.env['TAILFIN_PREVIEW_INLINE'] === '1' ? { assetsInlineLimit: 4_000_000 } : {}),
    chunkSizeWarningLimit: 1500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /preload-helper|[\\/]node_modules[\\/](react|react-dom|scheduler|@ui-sdk)[\\/]/,
              priority: 50,
            },
            { name: 'vendor-three', test: /[\\/]node_modules[\\/]three[\\/]/, priority: 30 },
          ],
        },
      },
    },
  },
});
