import { readdirSync } from "node:fs";
import path from "node:path";
import { defineConfig, mergeConfig } from "vite";
import app from "./vite.config.ts";

const pages = path.join(import.meta.dirname, "prototype");

export default mergeConfig(app, defineConfig({
  root: import.meta.dirname,
  base: "./",
  publicDir: false,
  experimental: { renderBuiltUrl: (file, { hostType }) => (hostType === "html" ? `./${path.relative("prototype", file)}` : { relative: true }) },
  build: {
    outDir: path.join(import.meta.dirname, "../.."),
    emptyOutDir: false,
    rolldownOptions: {
      input: readdirSync(pages).filter((file) => file.endsWith(".html")).map((file) => path.join(pages, file)),
      output: { entryFileNames: "prototype/assets/[name].js", chunkFileNames: "prototype/assets/[name].js", assetFileNames: "prototype/assets/[name][extname]" },
    },
  },
}));
