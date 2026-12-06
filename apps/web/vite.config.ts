import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig({
  plugins: [react()],
  root: import.meta.dirname,
  publicDir: resolve(import.meta.dirname, "../../public"),
  build: { outDir: resolve(import.meta.dirname, "dist"), emptyOutDir: true },
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
});
