import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    // Rapier's compat build carries its WebAssembly inside the JavaScript: one 4.3 MB file of
    // its own (src/sim/physics.ts loads it with a dynamic import). Everything else stays small.
    chunkSizeWarningLimit: 4500,
  },
});
