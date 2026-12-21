import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
    // The repo is on a VMware shared folder, which doesn't report file changes: look every 300 ms.
    watch: { usePolling: true, interval: 300 },
  },
  build: {
    // Rapier's compat build carries its WebAssembly inside the JavaScript: one 4.3 MB file of
    // its own (src/sim/physics.ts loads it with a dynamic import). Everything else stays small.
    chunkSizeWarningLimit: 4500,
    // diag.html: the Xbox diagnostics page (src/diag.ts), temporary.
    rolldownOptions: { input: { main: 'index.html', diag: 'diag.html' } },
  },
});
