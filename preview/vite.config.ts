import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  define: { __YANJIN_AUDIO__: existsSync(new URL('./public/audio/bgm/stage01.mp3', import.meta.url)) },
  esbuild: { tsconfigRaw: readFileSync(new URL('../tsconfig.json', import.meta.url), 'utf8') },
  server: { host: '127.0.0.1' },
  build: {
    outDir: fileURLToPath(new URL('../dist', import.meta.url)),
    emptyOutDir: true,
  },
});
