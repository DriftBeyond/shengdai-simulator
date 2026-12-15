import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // GitHub Pages serves this repo under /shengdai-simulator/, so built
  // asset URLs must carry that prefix.
  base: "/shengdai-simulator/",
});
