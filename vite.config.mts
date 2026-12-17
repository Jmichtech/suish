import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import tailwindcss from "@tailwindcss/vite";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Same proxy as vercel.json, so Aftermath's API works in local dev too.
  server: {
    proxy: {
      "/af": { target: "https://aftermath.finance", changeOrigin: true, rewrite: (p) => p.replace(/^\/af/, "") },
      "/cetus": { target: "https://api-sui.cetus.zone", changeOrigin: true, rewrite: (p) => p.replace(/^\/cetus/, "") },
    },
  },
  resolve: {
    // Some Sui SDKs (Pyth) import Node's Buffer; use the browser polyfill.
    alias: [
      { find: "node:buffer", replacement: "buffer" },
    ],
  },
});
