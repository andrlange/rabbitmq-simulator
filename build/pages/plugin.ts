import type { Plugin } from "vite";
import { renderIntro, renderPages, renderSitemap } from "./site";

/** Entry name of the pages' stylesheet; see the build inputs in vite.config.ts. */
const STYLES = "pages.css";
const EMPTY_ROOT = '<div id="root"></div>';

/**
 * Hosted build only: writes the static pages and the sitemap, and puts the introduction into
 * #root, where it stays until React renders the app.
 */
export function pagesPlugin(opts: { version: string }): Plugin {
  return {
    name: "rmqsim:pages",
    apply: "build",
    enforce: "post",
    transformIndexHtml(html) {
      if (!html.includes(EMPTY_ROOT)) throw new Error(`index.html has no ${EMPTY_ROOT}`);
      return html
        .replace(/<noscript>[\s\S]*?<\/noscript>/, "<noscript><p>The simulator needs JavaScript. The learning path and the version guide below work without it.</p></noscript>")
        .replace(EMPTY_ROOT, () => `<div id="root">${renderIntro()}</div>`);
    },
    generateBundle(_options, bundle) {
      const css = Object.values(bundle).find((f) => f.type === "asset" && f.names.includes(STYLES));
      if (!css) throw new Error(`${STYLES} is not part of the bundle`);
      for (const page of renderPages({ cssFile: css.fileName, version: opts.version })) {
        this.emitFile({ type: "asset", fileName: page.path, source: page.html });
      }
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: renderSitemap() });
    },
  };
}
