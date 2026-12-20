import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Dedicated standalone build configuration for the Admin Dashboard application
 * (deployable independently to admin.example.com).
 *
 * Output directory: dist-admin/
 * Root HTML: dist-admin/index.html (flattened automatically after build for subdomain hosting)
 * Entry point: admin/index.html -> src/admin/main.tsx
 */
export default defineConfig({
  root: path.resolve(__dirname),
  base: '/',
  publicDir: false,
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'flatten-admin-index-html',
      apply: 'build',
      closeBundle(error?: Error): void {
        if (error) return;
        const distDir = path.resolve(__dirname, 'dist-admin');
        const nestedIndex = path.join(distDir, 'admin', 'index.html');
        const rootIndex = path.join(distDir, 'index.html');
        if (fs.existsSync(nestedIndex)) {
          fs.copyFileSync(nestedIndex, rootIndex);
        }
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist-admin'),
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve(__dirname, 'admin/index.html'),
    },
  },
  server: {
    port: 5174,
    hmr: process.env.DISABLE_HMR !== 'true',
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  },
});
