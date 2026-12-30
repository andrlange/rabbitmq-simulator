import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The app must run air-gapped: it never loads anything from the network (no CDN, web
 * fonts, analytics or update checks). The container CSP enforces this at runtime
 * (connect-src 'none'); these tests keep the source honest so the single file and
 * sandboxed portal embeddings behave the same.
 */

const ROOT = new URL("..", import.meta.url).pathname;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && /\.(ts|tsx|css|json|html)$/.test(e.name) && !e.name.endsWith(".test.ts"))
    .map((e) => join(e.parentPath, e.name));
}

const FILES = [...sourceFiles(join(ROOT, "src")), ...sourceFiles(join(ROOT, "public")), join(ROOT, "index.html")];

/**
 * Hosts that may appear: documentation links (opened on purpose, or in comments), the SVG namespace
 * and the schema.org vocabulary of the structured data (an identifier, never loaded).
 */
const ALLOWED_HOSTS = new Set(["www.rabbitmq.com", "github.com", "www.w3.org", "schema.org"]);

describe("air-gapped runtime", () => {
  it("uses no network APIs", () => {
    // WebSocket and EventSource as constructors: the words also appear in labels (Web-MQTT, Web-STOMP).
    const api = /\b(fetch\(|XMLHttpRequest|new\s+(WebSocket|EventSource)\b|(WebSocket|EventSource)\(|sendBeacon|importScripts\(|navigator\.serviceWorker)/;
    const hits = FILES.filter((f) => api.test(readFileSync(f, "utf8"))).map((f) => f.slice(ROOT.length));
    expect(hits).toEqual([]);
  });

  it("references no external hosts except documentation links", () => {
    const hosts = new Set<string>();
    for (const f of FILES) {
      for (const m of readFileSync(f, "utf8").matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) hosts.add(m[1] ?? "");
    }
    expect([...hosts].filter((h) => !ALLOWED_HOSTS.has(h))).toEqual([]);
  });

  it("loads no stylesheet, script, font or image by URL", () => {
    const load = /(@import\s|url\(\s*["']?https?:|<(script|link|img)[^>]+(src|href)=["']https?:)/;
    const hits = FILES.filter((f) => load.test(readFileSync(f, "utf8"))).map((f) => f.slice(ROOT.length));
    expect(hits).toEqual([]);
  });
});

describe("container interface", () => {
  // Portals fetch the single file from this path; keep it stable across versions.
  it("ships the single file and its licences at /opt/rabbitmq-simulator/", () => {
    const dockerfile = readFileSync(join(ROOT, "Dockerfile"), "utf8");
    expect(dockerfile).toContain("/app/dist-single/index.html /opt/rabbitmq-simulator/rabbitmq-simulator.html");
    expect(dockerfile).toMatch(/THIRD_PARTY_NOTICES\.txt \/app\/LICENSE \/app\/NOTICE \/opt\/rabbitmq-simulator\//);
  });

  // https://www.sitemaps.org/protocol.html: sitemaps are served as application/xml.
  it("serves the sitemap as application/xml, not text/xml from mime.types", () => {
    const conf = readFileSync(join(ROOT, "deploy/nginx.conf"), "utf8");
    const start = conf.indexOf("location = /sitemap.xml {");
    const sitemap = start < 0 ? "" : conf.slice(start, conf.indexOf("\n    }", start));
    expect(sitemap).toMatch(/types \{\s*\}/);
    expect(sitemap).toContain("default_type application/xml;");
    // nginx rewrites only text/html and only the first match by default.
    expect(sitemap).toContain("sub_filter_types application/xml;");
    expect(sitemap).toContain("sub_filter_once off;");
    expect(sitemap).toContain("simulator.invalid");
  });

  it("needs no frontend image from a registry", () => {
    expect(readFileSync(join(ROOT, "Dockerfile"), "utf8")).not.toMatch(/^#\s*syntax=/m);
  });
});
