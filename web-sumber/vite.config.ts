import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

// Aturan server (CSP ketat, dari sesi VPS 2 Des 2026): semua aset di bawah
// /v1/web/, tanpa skrip atau gaya inline, tanpa CDN, tanpa service worker,
// berkas maksimal 8 MB, ekstensi terbatas. Nama berhash dipakai supaya
// di-cache lama.
export default defineConfig({
  base: '/v1/web/',
  plugins: [preact()],
  build: {
    target: 'es2020',
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    cssCodeSplit: false,
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        entryFileNames: 'main.[hash].js',
        chunkFileNames: 'chunk.[hash].js',
        assetFileNames: '[name].[hash][extname]',
      },
    },
  },
  // Pratinjau hasil build tidak boleh ikut memproksi /v1 ke server asli.
  preview: { proxy: {} },
  server: {
    // Pengembangan lokal: API asli lewat proksi supaya origin sama.
    proxy: { '/v1': { target: 'http://127.0.0.1:3110', changeOrigin: true } },
  },
});
