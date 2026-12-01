import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [react(), VitePWA({
    registerType: 'autoUpdate', injectRegister: 'script-defer',
    manifest: { name: 'The Install', short_name: 'Install', description: 'Learn football the way a playbook teaches it.', start_url: './', display: 'standalone', background_color: '#000000', theme_color: '#000000', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] },
    workbox: {
      globPatterns: ['**/*.{js,css,html,woff2,png,svg}'], maximumFileSizeToCacheInBytes: 6e6, cleanupOutdatedCaches: true,
      runtimeCaching: [{ urlPattern: ({ url }) => url.pathname.includes('/data/'), handler: 'NetworkFirst', options: { cacheName: 'data', networkTimeoutSeconds: 3, expiration: { maxEntries: 700 } } }],
    },
  })],
  build: { chunkSizeWarningLimit: 900, rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'content', test: /content\/(research|nodes)/ }, { name: 'vendor', test: /node_modules/ }] } } } },
  server: { port: 5190, strictPort: true, fs: { allow: ['../..'] } }, preview: { port: 5191, strictPort: true },
});
