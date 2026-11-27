import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The web app lives in web/, builds into dist/web, and talks to the Express server on 8090.
export default defineConfig({
  root: "web",
  plugins: [react()],
  build: { outDir: "../dist/web", emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://localhost:8090", changeOrigin: true } },
  },
});
