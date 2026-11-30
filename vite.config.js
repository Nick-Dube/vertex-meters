import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  plugins: [react()],
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    global: 'globalThis', // amazon-cognito-identity-js expects a Node-style global
  },
  build: { outDir: 'dist', target: 'es2020', sourcemap: false },
  server: { host: true, port: 5180 },
});
