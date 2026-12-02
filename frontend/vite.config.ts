import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Optional HTTPS for testing camera scanning from phones on the LAN.
// Place a trusted certificate (e.g. created with mkcert) in frontend/certs/.
const certDir = path.resolve(import.meta.dirname, 'certs');
const https =
  existsSync(path.join(certDir, 'cert.pem')) && existsSync(path.join(certDir, 'key.pem'))
    ? { cert: readFileSync(path.join(certDir, 'cert.pem')), key: readFileSync(path.join(certDir, 'key.pem')) }
    : undefined;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  server: {
    port: 5173,
    host: true,
    https,
    proxy: {
      '/api': { target: process.env.VITE_API_PROXY ?? 'http://localhost:4000', changeOrigin: false },
    },
  },
  preview: { port: 4173 },
  build: { sourcemap: true, chunkSizeWarningLimit: 900 },
});
