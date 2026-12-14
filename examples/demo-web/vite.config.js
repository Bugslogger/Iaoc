import { defineConfig } from 'vite';

// Only the public liveness endpoint is proxied. Application credentials never
// enter the browser or this dev-server configuration.
export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/health/live': { target: 'http://127.0.0.1:5100', changeOrigin: true } },
  },
});
