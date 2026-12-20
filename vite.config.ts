import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: process.env['VITE_PUBLIC_PREVIEW'] === '1' ? '/tailfin/' : '/',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'public-preview-guard',
      transformIndexHtml(html) {
        if (process.env['VITE_PUBLIC_PREVIEW'] !== '1') return html;
        return html
          .replace(/<link rel="preconnect"[^>]*\/>/g, '')
          .replace(/<link\s+rel="stylesheet"\s+href="https:\/\/fonts\.googleapis\.com[^>]*\/>/g, '')
          .replace(/<meta property="og:image"[^>]*\/>/g, '')
          .replace(
            '<head>',
            "<head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; connect-src 'self' https://nominatim.openstreetmap.org; img-src 'self' data: blob:; media-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'\">",
          )
          .replace(
            '<body>',
            '<body><aside style="position:fixed;z-index:9999;top:0;left:50%;transform:translateX(-50%);background:#102236e8;color:white;font:12px system-ui;padding:5px 12px;border-radius:0 0 8px 8px;pointer-events:none;text-align:center">TAILFIN · GAME-DOCK public preview · Procedural scenery, no live geographic imagery · Not for navigation</aside>',
          );
      },
    },
  ],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, 'src'),
      '@engine': resolve(import.meta.dirname, 'src/engine'),
    },
  },
  build: {
    target: 'es2022',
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
