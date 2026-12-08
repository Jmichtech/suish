import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import tailwindcss from "@tailwindcss/vite";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Same proxy as vercel.json, so Bluefin works in local dev too (its API blocks cross-origin browser calls).
  server: {
    proxy: {
      "/bf/auth": { target: "https://auth.api.sui-prod.bluefin.io", changeOrigin: true, rewrite: (p) => p.replace(/^\/bf\/auth/, "") },
      "/bf/api": { target: "https://api.sui-prod.bluefin.io", changeOrigin: true, rewrite: (p) => p.replace(/^\/bf\/api/, "") },
      "/bf/trade": { target: "https://trade.api.sui-prod.bluefin.io", changeOrigin: true, rewrite: (p) => p.replace(/^\/bf\/trade/, "") },
    },
  },
  resolve: {
    // Some Sui SDKs (Pyth) import Node's Buffer; use the browser polyfill.
    alias: [
      { find: "node:buffer", replacement: "buffer" },
    ],
  },
});
