import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { licensesPlugin } from "./build/licenses";
import { NOTICE_HEADER } from "./build/notice-header";

// Two build targets:
//   default  -> dist/         multi-file build for the container / static hosting
//   single   -> dist-single/  one self-contained index.html that runs from file://
export default defineConfig(({ mode }) => {
  const single = mode === "single";
  return {
    base: "./",
    plugins: [
      react(),
      ...(single ? [viteSingleFile({ removeViteModuleLoader: true })] : []),
      licensesPlugin({ header: NOTICE_HEADER, embedInHtml: single }),
    ],
    build: {
      outDir: single ? "dist-single" : "dist",
      target: "es2023",
      sourcemap: !single,
      emptyOutDir: true,
    },
    worker: { format: "es" },
  };
});
