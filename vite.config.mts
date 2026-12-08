import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import tailwindcss from "@tailwindcss/vite";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // Some Sui SDKs (Pyth) import Node's Buffer; use the browser polyfill.
    alias: [
      { find: "node:buffer", replacement: "buffer" },
    ],
  },
});
