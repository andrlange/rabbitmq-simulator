// Checks the finished builds: the hosted build (dist/) has all static pages and a readable start
// page, the single file (dist-single/) links to none of them. Run after both builds.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

const errors = [];
const check = (ok, message) => { if (!ok) errors.push(message); };
const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");
const files = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)) : []);
const rootOf = (html) => /<div id="root">([\s\S]*?)<\/div>\s*<\/body>/.exec(html.replace(/<script[\s\S]*?<\/script>/g, ""))?.[1] ?? null;

const pages = files("dist").filter((f) => f.endsWith("index.html"));
check(pages.length === 26, `dist/ has ${pages.length} pages, expected 26`);
check((read("dist/sitemap.xml").match(/<loc>/g) ?? []).length === 26, "dist/sitemap.xml does not list 26 pages");

for (const page of pages.filter((p) => p !== join("dist", "index.html"))) {
  const href = /<link rel="stylesheet" href="([^"]+)"/.exec(read(page))?.[1];
  const css = href === undefined ? null : join(dirname(page), href);
  check(css !== null && existsSync(css), `${page}: stylesheet missing (${href})`);
  if (css === null || !existsSync(css)) continue;
  const text = read(css);
  check(text.includes("Atkinson Hyperlegible Next") && text.includes("--primary"), `${css}: fonts or tokens missing`);
  for (const [, url] of text.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
    if (!url.startsWith("data:") && !url.startsWith("#")) check(existsSync(join(dirname(css), url)), `${css}: ${url} missing`);
  }
}

const start = rootOf(read("dist/index.html")) ?? "";
check(start.includes("<h1>"), "dist/index.html: #root has no introduction");
for (const href of ["./learn/", "./versions/", "./de/"]) check(start.includes(`href="${href}"`), `dist/index.html: #root has no link to ${href}`);

const single = files("dist-single");
check(single.length === 1, `dist-single/ has ${single.length} files, expected 1`);
const html = read("dist-single/index.html");
check(rootOf(html) === "", "dist-single/index.html: #root is not empty");
check(!/["'`]\.\/(de\/)?(learn|versions)\//.test(html), "dist-single/index.html links to pages that do not exist there");

if (errors.length > 0) {
  console.error(errors.map((e) => `✗ ${e}`).join("\n"));
  process.exit(1);
}
console.log(`Builds are complete: ${pages.length} pages, one single file.`);
