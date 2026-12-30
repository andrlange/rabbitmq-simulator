/**
 * Generates the static pages (learning path and version guide) from the content of the app.
 * Pure functions: the Vite plugin next to this file writes the result into the hosted build.
 * All links between pages are relative, so the site also works under a path prefix.
 */
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LEARN, LEARN_PARTS, type LearnChapter } from "../../src/data/learn";
import { RELEASES } from "../../src/data/releases";
import { RABBITMQ_DOCS_URL, RABBITMQ_URL, REPO_URL } from "../../src/data/site";
import { plain } from "../../src/ui/learn/markup";
import { type BlockContext, Inline, StaticBlock } from "./blocks";
import { DOC_LINKS, type DocLink, PAGE_LANGUAGES, PAGE_TEXTS, type PageLanguage, type PageTexts } from "./texts";

export interface SiteFile { path: string; html: string }

/** Stands for scheme and host in the sitemap; nginx fills in those of the request. */
export const ORIGIN_PLACEHOLDER = "https://simulator.invalid";

const SITE_NAME = "RabbitMQ Simulator";
const FEATURE_KEYS = ["about.feature.design", "about.feature.compare", "about.feature.cluster", "about.feature.versions", "about.feature.definitions"] as const;

/** Directories below a language root: "" is the introduction. */
const DIRS = ["", "learn/", ...LEARN.en.map((c) => `learn/${c.id}/`), "versions/"];
const languageRoot = (lang: PageLanguage): string => (lang === "en" ? "" : `${lang}/`);

interface PageInput {
  lang: PageLanguage;
  dir: string;
  title: string;
  description: string;
  body: (link: Links) => ReactNode;
}

/** Addresses relative to the current page. */
interface Links {
  /** A file or directory below the site root. */
  root: (path: string) => string;
  /** A page in the same language. */
  page: (dir: string) => string;
  /** The app at this route, in the language of the page. */
  app: (route: string) => string;
}

function linksFrom(lang: PageLanguage, dir: string): Links {
  const up = "../".repeat(`${languageRoot(lang)}${dir}`.split("/").length - 1) || "./";
  return {
    root: (path) => `${up}${path}`,
    page: (d) => `${up}${languageRoot(lang)}${d}`,
    app: (route) => `${up}#/${route}${lang === "en" ? "" : `?lang=${lang}`}`,
  };
}

function External({ links }: { links: DocLink[] }) {
  return <ul className="links">{links.map((l) => <li key={l.url}><a href={l.url}>{l.label}</a></li>)}</ul>;
}

function projectLinks(t: PageTexts): DocLink[] {
  return [
    { label: t.ui["about.source"], url: REPO_URL },
    { label: t.ui["about.rabbitmq"], url: RABBITMQ_URL },
    { label: t.ui["about.docs"], url: RABBITMQ_DOCS_URL },
  ];
}

function renderPage(p: PageInput, opts: { cssFile: string; version: string }): SiteFile {
  const t = PAGE_TEXTS[p.lang];
  const link = linksFrom(p.lang, p.dir);
  const other: PageLanguage = p.lang === "en" ? "de" : "en";
  const section = p.dir.split("/")[0];
  const html = renderToStaticMarkup(
    <html lang={p.lang}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <title>{p.title}</title>
        <meta name="description" content={p.description} />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content={SITE_NAME} />
        <meta property="og:title" content={p.title} />
        <meta property="og:description" content={p.description} />
        <meta name="rabbitmq-simulator-version" content={opts.version} />
        <link rel="icon" href={link.root("favicon.svg")} type="image/svg+xml" />
        <link rel="stylesheet" href={link.root(opts.cssFile)} />
      </head>
      <body>
        <a className="skip" href="#content">{t.nav.skip}</a>
        <header className="site-head">
          <a className="site-name" href={link.page("")}>{SITE_NAME}</a>
          <nav aria-label={t.nav.main}>
            <ul>
              <li><a href={link.page("learn/")} aria-current={p.dir === "learn/" ? "page" : section === "learn" ? "true" : undefined}>{t.nav.learn}</a></li>
              <li><a href={link.page("versions/")} aria-current={section === "versions" ? "page" : undefined}>{t.nav.versions}</a></li>
              <li><a href={link.app("topology")}>{t.nav.app}</a></li>
              <li><a href={link.root(`${languageRoot(other)}${p.dir}`)} lang={other} hrefLang={other}>{PAGE_TEXTS[other].otherLanguage}</a></li>
            </ul>
          </nav>
        </header>
        <main id="content">{p.body(link)}</main>
        <footer className="site-foot">
          <nav aria-label={t.nav.footer}>
            <External links={projectLinks(t)} />
          </nav>
          <p>{t.ui["about.license"]} <a href={link.root("THIRD_PARTY_NOTICES.txt")}>{t.licences}</a></p>
          <p>{t.ui["about.trademark"]}</p>
        </footer>
      </body>
    </html>,
  );
  return { path: `${languageRoot(p.lang)}${p.dir}index.html`, html: `<!DOCTYPE html>\n${html}\n` };
}

const titled = (title: string): string => `${title} | ${SITE_NAME}`;
const minutes = (t: PageTexts, n: number): string => (n === 1 ? t.ui["learn.minutes_one"] : t.ui["learn.minutes_other"]).replace("{{count}}", String(n));

function chapterTitle(t: PageTexts, id: string): string {
  const title = t.titles[id];
  if (title === undefined) throw new Error(`no page title for chapter ${id}`);
  return titled(title);
}

function Intro({ t, appHref, learnHref, versionsHref, extra }: { t: PageTexts; appHref?: string; learnHref: string; versionsHref: string; extra?: ReactNode }) {
  return (
    <>
      <h1>{SITE_NAME}</h1>
      <p className="lead">{t.ui["about.lead"]}</p>
      <p>{t.ui["about.audience"]}</p>
      {appHref !== undefined && <p><a className="button" href={appHref}>{t.nav.app}</a></p>}
      <h2>{t.ui["about.features"]}</h2>
      <ul>{FEATURE_KEYS.map((k) => <li key={k}>{t.ui[k]}</li>)}</ul>
      <p>{t.ui["about.model"]}</p>
      <ul className="links">
        <li><a href={learnHref}>{t.titles.learn}</a></li>
        <li><a href={versionsHref}>{t.titles.versions}</a></li>
        {extra}
      </ul>
    </>
  );
}

function homePage(lang: PageLanguage): PageInput {
  const t = PAGE_TEXTS[lang];
  return {
    lang, dir: "", title: t.homeTitle, description: t.ui["about.lead"],
    body: (link) => <Intro t={t} appHref={link.app("topology")} learnHref={link.page("learn/")} versionsHref={link.page("versions/")} />,
  };
}

function learnPage(lang: PageLanguage): PageInput {
  const t = PAGE_TEXTS[lang];
  return {
    lang, dir: "learn/", title: titled(t.titles.learn), description: t.learnDescription,
    body: (link) => (
      <>
        <h1>{t.titles.learn}</h1>
        <p className="lead">{t.ui["learn.subtitle"]}</p>
        {LEARN_PARTS.map((part) => (
          <section key={part} className="part" aria-labelledby={`part-${part}`}>
            <h2 id={`part-${part}`}>{t.ui[`learn.part.${part}`]}</h2>
            <ol>
              {LEARN[lang].filter((c) => c.part === part).map((c) => (
                <li key={c.id}>
                  <h3><a href={link.page(`learn/${c.id}/`)}>{c.title}</a></h3>
                  <p>{plain(c.lead)}</p>
                  <p className="meta">{minutes(t, c.minutes)}</p>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </>
    ),
  };
}

function Pager({ t, link, prev, next }: { t: PageTexts; link: Links; prev: LearnChapter | undefined; next: LearnChapter | undefined }) {
  return (
    <nav className="pager" aria-label={t.ui["learn.paging"]}>
      {prev && <a href={link.page(`learn/${prev.id}/`)} rel="prev"><span>{t.ui["learn.prev"]}</span> {prev.title}</a>}
      {next && <a className="next" href={link.page(`learn/${next.id}/`)} rel="next"><span>{t.ui["learn.next"]}</span> {next.title}</a>}
    </nav>
  );
}

function chapterPage(lang: PageLanguage, c: LearnChapter, index: number): PageInput {
  const t = PAGE_TEXTS[lang];
  return {
    lang, dir: `learn/${c.id}/`, title: chapterTitle(t, c.id), description: plain(c.lead),
    body: (link) => {
      const ctx: BlockContext = {
        lang, texts: t, appHref: link.app(`learn/${c.id}`),
        chapterHref: (target) => {
          const [id = "", section] = target.split("/");
          return id === "" ? link.page("learn/") : `${link.page(`learn/${id}/`)}${section === undefined ? "" : `#${section}`}`;
        },
      };
      return (
        <>
          <nav className="crumbs" aria-label={t.nav.breadcrumb}>
            <ol><li><a href={link.page("learn/")}>{t.nav.learn}</a></li><li aria-current="page">{c.title}</li></ol>
          </nav>
          <h1>{c.title}</h1>
          <p className="lead"><Inline text={c.lead} ctx={ctx} /></p>
          <p className="meta">{minutes(t, c.minutes)}</p>
          <p><a className="button" href={ctx.appHref}>{t.openChapter}</a></p>
          <nav className="toc" aria-labelledby="toc-title">
            <h2 id="toc-title">{t.ui["learn.onThisPage"]}</h2>
            <ol>{c.sections.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.title}</a></li>)}</ol>
          </nav>
          {c.sections.map((s) => (
            <section key={s.id} aria-labelledby={s.id}>
              <h2 id={s.id}>{s.title}</h2>
              {s.blocks.map((b, i) => <StaticBlock key={i} block={b} ctx={ctx} />)}
            </section>
          ))}
          <section className="docs" aria-labelledby="official-docs">
            <h2 id="official-docs">{t.officialDocs}</h2>
            <External links={DOC_LINKS[c.id] ?? []} />
          </section>
          <Pager t={t} link={link} prev={LEARN[lang][index - 1]} next={LEARN[lang][index + 1]} />
        </>
      );
    },
  };
}

function versionsPage(lang: PageLanguage): PageInput {
  const t = PAGE_TEXTS[lang];
  const month = new Intl.DateTimeFormat(lang, { year: "numeric", month: "long", timeZone: "UTC" });
  return {
    lang, dir: "versions/", title: titled(t.titles.versions), description: t.versionsDescription,
    body: (link) => (
      <>
        <h1>{t.titles.versions}</h1>
        <p className="lead">{t.versionsIntro}</p>
        <p><a className="button" href={link.app("versions")}>{t.nav.app}</a></p>
        {RELEASES.toReversed().map((r) => (
          <section key={r.version} className="release" aria-labelledby={`v-${r.version}`}>
            <h2 id={`v-${r.version}`}>RabbitMQ {r.version}</h2>
            <p className="meta"><time dateTime={r.date}>{month.format(new Date(`${r.date}-01T00:00:00Z`))}</time></p>
            <ul>
              {r.items.map((i) => (
                <li key={i.text.en}>
                  <span className="area">{t.ui[`area.${i.area}`]}</span> {i.text[lang] ?? i.text.en}
                  {i.verify && <span className="meta"> ({t.ui["versions.verify"]})</span>}
                </li>
              ))}
            </ul>
          </section>
        ))}
        <section className="docs" aria-labelledby="official-docs">
          <h2 id="official-docs">{t.officialDocs}</h2>
          <External links={DOC_LINKS["versions"] ?? []} />
        </section>
      </>
    ),
  };
}

/** Every page except "/" itself, which is the app. */
export function renderPages(opts: { cssFile: string; version: string }): SiteFile[] {
  return PAGE_LANGUAGES.flatMap((lang) => [
    ...(lang === "en" ? [] : [homePage(lang)]),
    learnPage(lang),
    ...LEARN[lang].map((c, i) => chapterPage(lang, c, i)),
    versionsPage(lang),
  ]).map((p) => renderPage(p, opts));
}

/** Content of #root on the start page until the app has started. */
export function renderIntro(): string {
  const t = PAGE_TEXTS.en;
  return renderToStaticMarkup(
    <main className="intro">
      <Intro t={t} learnHref="./learn/" versionsHref="./versions/" extra={<li><a href="./de/" lang="de" hrefLang="de">{PAGE_TEXTS.de.otherLanguage}</a></li>} />
      <External links={projectLinks(t)} />
      <p>{t.ui["about.license"]} {t.ui["about.trademark"]}</p>
    </main>,
  );
}

const sitemapUrl = (lang: PageLanguage, dir: string): string => `${ORIGIN_PLACEHOLDER}/${languageRoot(lang)}${dir}`;

/** All pages with their language versions. https://www.sitemaps.org/protocol.html */
export function renderSitemap(): string {
  const entries = PAGE_LANGUAGES.flatMap((lang) => DIRS.map((dir) => {
    const alternates = [...PAGE_LANGUAGES.map((l) => [l, sitemapUrl(l, dir)] as const), ["x-default", sitemapUrl("en", dir)] as const]
      .map(([l, href]) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${href}"/>`);
    return `  <url>\n    <loc>${sitemapUrl(lang, dir)}</loc>\n${alternates.join("\n")}\n  </url>`;
  }));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join("\n")}\n</urlset>\n`;
}
