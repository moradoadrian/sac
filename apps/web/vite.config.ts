import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    vue(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'favicon.svg',
        'sac-icon.svg',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'apple-touch-icon.png',
        'push-sw-handlers.js',
      ],
      workbox: {
        importScripts: ['/push-sw-handlers.js'],
      },
      manifest: {
        name: 'SAC — Sistema de Acceso y Control Residencial',
        short_name: 'SAC',
        description: 'Plataforma SaaS multi-tenant para control de acceso residencial',
        theme_color: '#0F172A',
        background_color: '#F8FAFC',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/sac-icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('html5-qrcode') || id.includes('/qrcode/')) {
            return 'vendor-qr';
          }
          if (id.includes('socket.io-client') || id.includes('engine.io-client') || id.includes('socket.io-parser')) {
            return 'vendor-realtime';
          }
          if (id.includes('@primeuix/themes')) {
            return 'vendor-primevue-theme';
          }
          if (
            id.includes('primevue/datatable') ||
            id.includes('primevue/column') ||
            id.includes('primevue/paginator')
          ) {
            return 'vendor-primevue-tables';
          }
          if (
            id.includes('primevue/datepicker') ||
            id.includes('primevue/select') ||
            id.includes('primevue/multiselect') ||
            id.includes('primevue/inputnumber')
          ) {
            return 'vendor-primevue-inputs';
          }
          if (id.includes('primevue') || id.includes('@primeuix')) {
            return 'vendor-primevue-core';
          }
          if (id.includes('/vue/') || id.includes('/@vue/') || id.includes('vue-router') || id.includes('pinia')) {
            return 'vendor-vue';
          }
          if (id.includes('axios')) {
            return 'vendor-http';
          }
          if (id.includes('zod') || id.includes('vee-validate')) {
            return 'vendor-forms';
          }
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
