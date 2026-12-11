import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

/**
 * Collects the licenses of every third-party package that ends up in the
 * bundle (JS modules and assets such as fonts) and ships them with the build:
 *  - multi-file build: dist/THIRD_PARTY_NOTICES.txt
 *  - single-file build: embedded in index.html as <script type="text/plain">
 * MIT and OFL-1.1 both require the license text to travel with every copy.
 */

interface PackageNotice {
  name: string;
  version: string;
  license: string;
  homepage: string;
  texts: string[];
}

const NM = "/node_modules/";

function packageRoot(id: string): string | null {
  const clean = id.replace(/^\0/, "").split("?")[0]!.replaceAll("\\", "/");
  const idx = clean.lastIndexOf(NM);
  if (idx < 0) return null;
  const parts = clean.slice(idx + NM.length).split("/");
  const name = parts[0]!.startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0]!;
  return clean.slice(0, idx + NM.length) + name;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function readNotice(root: string): PackageNotice | null {
  const pkgPath = join(root, "package.json");
  if (!existsSync(pkgPath)) return null;
  const parsed: unknown = JSON.parse(readFileSync(pkgPath, "utf8"));
  if (!isRecord(parsed)) return null;
  const pkg = parsed;
  const files = readdirSync(root).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f)).toSorted();
  const repo = pkg["repository"];
  const repoUrl = typeof repo === "string" ? repo : typeof repo === "object" && repo !== null && "url" in repo ? String(repo.url) : "";
  return {
    name: String(pkg["name"]),
    version: String(pkg["version"]),
    license: typeof pkg["license"] === "string" ? pkg["license"] : JSON.stringify(pkg["license"] ?? "UNKNOWN"),
    homepage: typeof pkg["homepage"] === "string" ? pkg["homepage"] : repoUrl,
    texts: files.map((f) => readFileSync(join(root, f), "utf8").trim()),
  };
}

export function renderNotices(notices: PackageNotice[], header: string): string {
  const rule = "=".repeat(78);
  const body = notices
    .map((n) => {
      const texts = n.texts.length > 0 ? n.texts.join("\n\n") : `No license file shipped. Declared license: ${n.license}`;
      return `${rule}\n${n.name}@${n.version}  (${n.license})\n${n.homepage}\n${rule}\n\n${texts}\n`;
    })
    .join("\n");
  return `${header.trim()}\n\n${body}`;
}

export function licensesPlugin(opts: { header: string; embedInHtml: boolean }): Plugin {
  return {
    name: "rmqsim:third-party-licenses",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const roots = new Set<string>();
      for (const out of Object.values(bundle)) {
        if (out.type === "chunk") {
          for (const id of Object.keys(out.modules)) {
            const r = packageRoot(id);
            if (r) roots.add(r);
          }
        } else {
          for (const id of out.originalFileNames) {
            const r = packageRoot(id);
            if (r) roots.add(r);
          }
        }
      }
      // CSS imports from node_modules (fonts) are tracked through the module graph.
      for (const id of this.getModuleIds()) {
        const r = packageRoot(id);
        if (r) roots.add(r);
      }
      const notices = [...roots]
        .map(readNotice)
        .filter((n): n is PackageNotice => n !== null)
        .toSorted((a, b) => a.name.localeCompare(b.name));
      const text = renderNotices(notices, opts.header);

      if (!opts.embedInHtml) {
        this.emitFile({ type: "asset", fileName: "THIRD_PARTY_NOTICES.txt", source: text });
        return;
      }
      const html = bundle["index.html"];
      if (!html || html.type !== "asset") return;
      const safe = text.replaceAll("</", "<\\/");
      const tag = `<script type="text/plain" id="third-party-notices">\n${safe}\n</script>`;
      html.source = String(html.source).replace("</body>", `${tag}\n</body>`);
    },
  };
}
