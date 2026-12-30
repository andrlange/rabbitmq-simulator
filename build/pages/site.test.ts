import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LEARN } from "../../src/data/learn";
import { RELEASES } from "../../src/data/releases";
import { StaticBlock } from "./blocks";
import { ORIGIN_PLACEHOLDER, type SiteFile, renderIntro, renderPages, renderSitemap } from "./site";
import { PAGE_TEXTS } from "./texts";

const CSS = "assets/pages-test.css";
const PAGES = renderPages({ cssFile: CSS, version: "9.9.9" });
const CHAPTERS = LEARN.en.map((c) => c.id);
const PER_LANGUAGE = ["learn/index.html", ...CHAPTERS.map((id) => `learn/${id}/index.html`), "versions/index.html"];
const ROOT_FILES = new Set([CSS, "favicon.svg", "THIRD_PARTY_NOTICES.txt"]);

const attr = (html: string, name: string): string[] => [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, "g"))].map((m) => m[1] ?? "");
const first = (html: string, re: RegExp): string => re.exec(html)?.[1] ?? "";
const page = (path: string): string => {
  const p = PAGES.find((x) => x.path === path);
  if (!p) throw new Error(`no page ${path}`);
  return p.html;
};
/** What the reader sees: tags removed, entities resolved. */
const visibleText = (html: string): string => html.replace(/<[^>]+>/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">")
  .replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
/** Content text without its inline markup. */
const strip = (s: string): string => s.replace(/`([^`]+)`/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
const base = (p: SiteFile): string => `https://host.test/${p.path.replace(/index\.html$/, "")}`;

describe("static pages", () => {
  it("covers the learning path and the version guide in English and German", () => {
    expect(PAGES.map((p) => p.path).toSorted()).toEqual(
      [...PER_LANGUAGE, "de/index.html", ...PER_LANGUAGE.map((p) => `de/${p}`)].toSorted(),
    );
  });

  it("gives every page its own title and description, one h1 and the right language", () => {
    const titles = PAGES.map((p) => first(p.html, /<title>([^<]*)<\/title>/));
    const descriptions = PAGES.map((p) => first(p.html, /<meta name="description" content="([^"]*)"/));
    expect(titles.every((t) => t.length > 10)).toBe(true);
    expect(descriptions.every((d) => d.length > 40)).toBe(true);
    expect(new Set(titles).size).toBe(PAGES.length);
    expect(new Set(descriptions).size).toBe(PAGES.length);
    for (const p of PAGES) {
      expect(p.html.startsWith("<!DOCTYPE html>"), p.path).toBe(true);
      expect(p.html.match(/<h1[\s>]/g), p.path).toHaveLength(1);
      expect(first(p.html, /<html lang="([^"]*)"/), p.path).toBe(p.path.startsWith("de/") ? "de" : "en");
    }
  });

  it("links only to pages, anchors and files that exist", () => {
    const byUrl = new Map(PAGES.map((p) => [base(p), p.html]));
    for (const p of PAGES) {
      for (const raw of attr(p.html, "href")) {
        const href = raw.replaceAll("&amp;", "&");
        if (href.startsWith("https://")) continue;
        const url = new URL(href, base(p));
        const file = url.pathname.slice(1);
        const anchor = url.hash.slice(1);
        if (file === "") {
          if (anchor !== "") expect(anchor, `${p.path} → ${href}`).toMatch(/^\/(topology|versions|learn\/[a-z-]+)(\?lang=de)?$/);
          continue;
        }
        if (ROOT_FILES.has(file)) continue;
        const target = byUrl.get(`https://host.test/${file}`);
        expect(target, `${p.path} → ${href}`).toBeDefined();
        if (anchor !== "") expect(attr(target ?? "", "id"), `${p.path} → ${href}`).toContain(anchor);
      }
    }
  });

  it("follows the content security policy and stays self-contained", () => {
    for (const p of PAGES) {
      expect(p.html, p.path).not.toMatch(/\sstyle=|<style|<script|undefined|\[object/);
      const hosts = attr(p.html, "href").filter((h) => h.startsWith("http")).map((h) => new URL(h).host);
      expect(hosts.filter((h) => h !== "www.rabbitmq.com" && h !== "github.com"), p.path).toEqual([]);
      expect(attr(p.html, "src"), p.path).toEqual([]);
      expect(p.html, p.path).not.toContain(ORIGIN_PLACEHOLDER);
    }
  });

  it("carries favicon, version, stylesheet and the trademark note", () => {
    for (const p of PAGES) {
      expect(p.html, p.path).toContain('<meta name="rabbitmq-simulator-version" content="9.9.9"');
      expect(p.html, p.path).toMatch(/<link rel="icon" href="(\.\.\/)+favicon\.svg"/);
      expect(p.html, p.path).toMatch(/<link rel="stylesheet" href="(\.\.\/)+assets\/pages-test\.css"/);
      expect(visibleText(p.html), p.path).toContain("Broadcom Inc.");
    }
  });

  it("opens the app in German from German pages", () => {
    expect(page("de/learn/exchanges/index.html")).toContain('href="../../../#/learn/exchanges?lang=de"');
    expect(page("learn/exchanges/index.html")).toContain('href="../../#/learn/exchanges"');
  });

  it("shows the whole chapter content, escaped", () => {
    for (const [lang, prefix] of [["en", ""], ["de", "de/"]] as const) {
      for (const c of LEARN[lang]) {
        const html = page(`${prefix}learn/${c.id}/index.html`);
        const text = visibleText(html);
        for (const s of c.sections) {
          for (const b of s.blocks) {
            const parts = b.kind === "p" ? [b.text] : b.kind === "list" ? b.items : b.kind === "box" ? [b.title, ...b.body]
              : b.kind === "diagram" ? [PAGE_TEXTS[lang].captions[b.diagram] ?? b.caption, b.text] : b.kind === "demo" ? [b.text] : b.kind === "quiz" ? [b.question, ...b.options, b.why]
                : b.kind === "table" ? [...b.head, ...b.rows.flat()] : b.terms.flat();
            for (const part of parts) expect(text, `${prefix}${c.id}/${s.id}`).toContain(strip(part));
          }
        }
      }
    }
  });

  it("shows special characters as text, never as markup", () => {
    const ctx = { lang: "en" as const, texts: PAGE_TEXTS.en, chapterHref: (t: string) => t, appHref: "#" };
    const html = renderToStaticMarkup(createElement(StaticBlock, { block: { kind: "p", text: "`a<b` & <img src=x> \"q\"" }, ctx }));
    expect(html).toBe("<p><code>a&lt;b</code> &amp; &lt;img src=x&gt; &quot;q&quot;</p>");
  });

  it("says which layers the second drawing of a diagram shows", () => {
    expect(visibleText(page("learn/quorum/index.html"))).toContain("With the layer “Replication” switched on");
    expect(visibleText(page("de/learn/reliability/index.html"))).toContain("Mit eingeschaltetem Layer „Confirm“");
  });

  it("asks nobody to switch on a layer: the pages have no switches", () => {
    const captions = PAGES.flatMap((p) => [...p.html.matchAll(/<figcaption[^>]*>(.*?)<\/figcaption>/g)].map((m) => visibleText(m[1] ?? "")));
    expect(captions.length).toBeGreaterThan(20);
    expect(captions.filter((c) => /layer/i.test(c))).toEqual([]);
  });

  it("hides quiz answers until they are opened", () => {
    const quiz = LEARN.en.flatMap((c) => c.sections.flatMap((s) => s.blocks)).find((b) => b.kind === "quiz");
    if (quiz?.kind !== "quiz") throw new Error("no quiz");
    const html = PAGES.map((p) => p.html).join("");
    const answers = [...html.matchAll(/<details class="lb-quiz-answer">(.*?)<\/details>/g)].map((m) => visibleText(m[1] ?? ""));
    expect(answers.some((a) => a.includes(quiz.why))).toBe(true);
    expect(visibleText(html.replace(/<details class="lb-quiz-answer">.*?<\/details>/g, ""))).not.toContain(quiz.why);
  });

  it("lists every release with its features, newest first", () => {
    for (const [lang, path] of [["en", "versions/index.html"], ["de", "de/versions/index.html"]] as const) {
      const text = visibleText(page(path));
      for (const r of RELEASES) for (const i of r.items) expect(text).toContain(i.text[lang] ?? i.text.en);
      expect(attr(page(path), "id").filter((id) => id.startsWith("v-"))).toEqual(RELEASES.toReversed().map((r) => `v-${r.version}`));
    }
  });
});

describe("start page introduction", () => {
  it("has a heading, text and links that work without the app", () => {
    const html = renderIntro();
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(attr(html, "href")).toEqual(expect.arrayContaining(["./learn/", "./versions/", "./de/",
      "https://github.com/andrlange/rabbitmq-simulator", "https://www.rabbitmq.com/", "https://www.rabbitmq.com/docs"]));
    expect(visibleText(html).split(/\s+/).length).toBeGreaterThan(80);
  });
});

// hreflang in sitemaps: https://developers.google.com/search/docs/specialty/international/localized-versions
describe("sitemap", () => {
  it("lists all pages with their language versions", () => {
    const xml = renderSitemap();
    const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1] ?? "");
    const expected = ["", ...PAGES.map((p) => p.path.replace(/index\.html$/, ""))].map((p) => `${ORIGIN_PLACEHOLDER}/${p}`);
    expect(locs.toSorted()).toEqual(expected.toSorted());
    for (const url of xml.split("<url>").slice(1)) {
      const alternates = [...url.matchAll(/hreflang="([^"]*)" href="([^"]*)"/g)].map((m) => [m[1] ?? "", m[2] ?? ""] as const);
      expect(alternates.map(([l]) => l)).toEqual(["en", "de", "x-default"]);
      for (const [, href] of alternates) expect(locs).toContain(href);
      expect(alternates.map(([, h]) => h)).toContain(/<loc>([^<]*)/.exec(url)?.[1]);
      expect(alternates[2]?.[1]).toBe(alternates[0]?.[1]);
    }
  });
});
