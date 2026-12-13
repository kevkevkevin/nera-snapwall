import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  server: {
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.local/**', '**/.cert/**', '**/server/**', '**/supabase/**', '**/tests/**'],
    },
  },
  build: {
    rollupOptions: {
      input: {
        wall: resolve('index.html'),
        camera: resolve('camera.html'),
        admin: resolve('admin.html'),
      },
    },
  },
});
