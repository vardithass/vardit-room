import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'AI Investment Intelligence',
        short_name: 'השקעות',
        lang: 'he',
        dir: 'rtl',
        display: 'standalone',
        background_color: '#0f141a',
        theme_color: '#0f141a',
        icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        navigateFallback: '/index.html',
        // API responses are never cached by the service worker; the app caches data in IndexedDB.
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
});
