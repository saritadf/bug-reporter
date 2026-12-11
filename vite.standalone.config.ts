import { defineConfig } from 'vite'

/**
 * Single-file build for pages without a bundler. React APIs are served by preact/compat (~4 KB),
 * so the script carries no React and works next to any (or no) framework on the page.
 */
export default defineConfig({
  // ASCII output: the script must read the same on pages without <meta charset="utf-8">.
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact', charset: 'ascii' },
  resolve: {
    alias: [
      { find: 'react-dom/client', replacement: 'preact/compat/client' },
      { find: 'react-dom', replacement: 'preact/compat' },
      { find: 'react/jsx-runtime', replacement: 'preact/jsx-runtime' },
      { find: 'react', replacement: 'preact/compat' },
    ],
  },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: true,
    lib: { entry: 'src/standalone/index.tsx', formats: ['iife'], name: 'BugReporter', fileName: () => 'bug-reporter.js' },
  },
})
