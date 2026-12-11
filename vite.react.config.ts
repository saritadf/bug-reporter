import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/** ESM build for React apps: React stays a peer dependency of the host. */
export default defineConfig({
  plugins: [react()],
  // ASCII output: copy survives hosts that serve or bundle the file without a UTF-8 charset.
  esbuild: { charset: 'ascii' },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: true,
    lib: { entry: 'src/react/index.ts', formats: ['es'], fileName: () => 'react.js' },
    rollupOptions: { external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'] },
  },
})
