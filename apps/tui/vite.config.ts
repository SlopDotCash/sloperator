import vibelang from "vibelang-vite";
import { type Plugin, defineConfig } from "vite";

const withoutDevtools: Plugin = {
  name: "without-react-devtools",
  enforce: "pre",
  resolveId: (id) => (id === "react-devtools-core" ? "\0react-devtools-core" : undefined),
  load: (id) => (id === "\0react-devtools-core" ? "export default { initialize() {}, connectToDevTools() {} };" : undefined),
};

export default defineConfig({
  plugins: [withoutDevtools, vibelang()],
  define: { "process.env.DEV": JSON.stringify("false") },
  ssr: { noExternal: true, target: "node" },
  build: {
    ssr: "src/main.tsx",
    target: "node22",
    outDir: "dist",
    emptyOutDir: true,
    minify: false,
    rollupOptions: { output: { entryFileNames: "sloperator.js", codeSplitting: false, banner: "#!/usr/bin/env node\nif (Number(process.versions.node.split(\".\")[0]) < 22) { process.stderr.write(`sloperator needs Node.js 22 or later; this is ${process.version}.\\n`); process.exit(1); }" } },
  },
});
