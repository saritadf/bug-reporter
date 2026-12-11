import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// Built from the package root so react/react-dom resolve from its node_modules.
export default defineConfig({
  root: fileURLToPath(new URL('./react-demo', import.meta.url)),
  base: './',
  logLevel: 'warn',
  esbuild: { jsx: 'automatic' },
  build: { outDir: fileURLToPath(new URL('./.build/react-demo', import.meta.url)), emptyOutDir: true },
})
