import { defineConfig } from 'vite';

// The synthetic identity provider keeps application credentials server-side.
export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: Number(process.env.DEMO_WEB_PORT||5173),
    strictPort: true,
    proxy: {
      '/health': { target: process.env.CALLING_API_URL||'http://127.0.0.1:5100', changeOrigin: true },
      '/api': { target: process.env.CALLING_API_URL||'http://127.0.0.1:5100', changeOrigin: true },
      '/socket.io': { target: process.env.CALLING_API_URL||'http://127.0.0.1:5100', ws:true,changeOrigin: true },
      '/demo-api':{target:process.env.DEMO_BACKEND_URL||'http://127.0.0.1:5102',changeOrigin:true,rewrite:path=>path.replace(/^\/demo-api/,'')}
    },
  },
  optimizeDeps:{include:['@calling-internal/sdk-web','@calling-internal/sdk-core','@calling-internal/protocol'],force:process.env.DEMO_WEB_PORT==='5174'},
});
