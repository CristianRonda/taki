import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// En desarrollo, Vite (5173) reenvía la API y el WebSocket al servidor Rust (7777).
const target = process.env.TAKI_SERVER ?? "http://localhost:7777";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    proxy: {
      "/api": target,
      "/media": target,
      "/ws": { target: target.replace("http", "ws"), ws: true },
    },
  },
  build: { sourcemap: true, target: "es2020" },
});
