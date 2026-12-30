import { readFileSync } from "node:fs";
import { type Plugin, defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { licensesPlugin } from "./build/licenses.ts";
import { NOTICE_HEADER } from "./build/notice-header.ts";
import { pagesPlugin } from "./build/pages/plugin.ts";

function packageVersion(): string {
  const pkg: unknown = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
  const v = typeof pkg === "object" && pkg !== null && "version" in pkg ? pkg.version : undefined;
  if (typeof v !== "string") throw new Error("package.json has no version");
  return v;
}

const APP_VERSION = packageVersion();

/**
 * Machine-readable version in every index.html. Portals that embed the single file
 * compare it with the version they expect: <meta name="rabbitmq-simulator-version" content="x.y.z">.
 */
function versionMeta(): Plugin {
  return {
    name: "rmqsim-version-meta",
    transformIndexHtml: () => [{ tag: "meta", attrs: { name: "rabbitmq-simulator-version", content: APP_VERSION }, injectTo: "head" }],
  };
}

/**
 * Favicon: a file next to index.html for hosted builds (search engines need a URL), and a data
 * URL in the single file, which must not load anything (file://, sandboxed portals).
 */
function favicon(single: boolean): Plugin {
  const svg = readFileSync(new URL("./public/favicon.svg", import.meta.url), "utf8");
  const href = single ? `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` : "./favicon.svg";
  return {
    name: "rmqsim-favicon",
    transformIndexHtml: () => [{ tag: "link", attrs: { rel: "icon", href, type: "image/svg+xml" }, injectTo: "head" }],
  };
}

// Two build targets:
//   default  -> dist/         multi-file build with static pages for the container / static hosting
//   single   -> dist-single/  one self-contained index.html that runs from file://
export default defineConfig(({ mode, command }) => {
  const single = mode === "single";
  return {
    base: "./",
    // public/ (favicon, 404 page) belongs to the hosted build; the single file embeds what it needs.
    publicDir: single ? false : "public",
    plugins: [
      react(),
      versionMeta(),
      favicon(single),
      ...(single ? [viteSingleFile({ removeViteModuleLoader: true })] : [pagesPlugin({ version: APP_VERSION })]),
      licensesPlugin({ header: NOTICE_HEADER, embedInHtml: single }),
    ],
    build: {
      outDir: single ? "dist-single" : "dist",
      target: "es2023",
      sourcemap: !single,
      emptyOutDir: true,
      // The app is one bundle on purpose (it must also work as a single file and under a
      // sandbox CSP); most of it is the learning path in six languages. ~480 kB gzipped.
      chunkSizeWarningLimit: 2000,
      rolldownOptions: {
        ...(single ? {} : { input: ["index.html", "build/pages/pages.css"] }),
        onwarn(warning, defaultHandler) {
          // react-compiler-runtime marks itself "use no memo"; dropping the directive is harmless.
          if (warning.code === "MODULE_LEVEL_DIRECTIVE" && warning.id?.includes("react-compiler-runtime")) return;
          defaultHandler(warning);
        },
      },
    },
    define: {
      RMQSIM_VERSION: JSON.stringify(APP_VERSION),
      // The static pages exist only next to the hosted build.
      RMQSIM_HOSTED: JSON.stringify(command === "build" && !single),
    },
    worker: { format: "iife" },
  };
});
