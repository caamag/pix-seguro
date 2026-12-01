import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// Build da extensão: gera dist/ pronto para "Carregar sem compactação" no Chrome.
// O manifest.json e os ícones ficam em public/ e são copiados como estão.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: "./",
  resolve: {
    alias: {
      // O package.json da lumio-ui aponta "module" para dist/index.es.js, mas o tsup gera dist/index.js.
      "@cainho_dev/lumio-ui": resolve(__dirname, "node_modules/@cainho_dev/lumio-ui/dist/index.js"),
    },
    dedupe: ["react", "react-dom", "styled-components"],
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: mode === "development",
    minify: mode !== "development",
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, "popup.html"),
        background: resolve(__dirname, "src/background.ts"),
      },
      output: {
        // O manifest aponta para "background.js", então esse arquivo não pode ter hash.
        entryFileNames: (chunk) => (chunk.name === "background" ? "background.js" : "assets/[name]-[hash].js"),
      },
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
}));
