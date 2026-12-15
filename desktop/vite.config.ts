import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Desktop (pure-translation) build. Served by GitHub Pages under
// /shengdai-simulator/desktop/; output lands in ../dist/desktop so one
// root `npm run build` produces the mobile site plus this desktop site.
export default defineConfig({
  root: new URL(".", import.meta.url).pathname,
  plugins: [react()],
  base: "/shengdai-simulator/desktop/",
  worker: { format: "es" },
  build: { target: "es2022", outDir: "../dist/desktop", emptyOutDir: true },
});
