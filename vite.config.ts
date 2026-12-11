import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { licensesPlugin } from "./build/licenses.ts";
import { NOTICE_HEADER } from "./build/notice-header.ts";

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
      // The app is one bundle on purpose (it must also work as a single file).
      chunkSizeWarningLimit: 1500,
      rolldownOptions: {
        onwarn(warning, defaultHandler) {
          // react-compiler-runtime marks itself "use no memo"; dropping the directive is harmless.
          if (warning.code === "MODULE_LEVEL_DIRECTIVE" && warning.id?.includes("react-compiler-runtime")) return;
          defaultHandler(warning);
        },
      },
    },
    worker: { format: "iife" },
  };
});
