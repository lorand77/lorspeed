import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
    // The repo is on a VMware shared folder, which doesn't report file changes: look every 300 ms.
    watch: { usePolling: true, interval: 300 },
    // Accounts and leaderboards: the Express server (npm start, port 3000) answers /api. The Host
    // header stays as the browser sent it, or the server's same-origin check refuses log-ins.
    proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } },
  },
  build: {
    // Rapier's compat build carries its WebAssembly inside the JavaScript: one 4.3 MB file of
    // its own (src/sim/physics.ts loads it with a dynamic import). Everything else stays small.
    chunkSizeWarningLimit: 4500,
    // diag.html: the Xbox diagnostics page (src/diag.ts), temporary.
    rolldownOptions: { input: { main: 'index.html', diag: 'diag.html' } },
  },
});
