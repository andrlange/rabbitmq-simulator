/** Learning path: overview, chapter pages (chapter nav | content | on this page) and the slide deck. */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LEARN_PARTS, type LearnChapter, learnChapters } from "../../data/learn";
import { downloadJson, pickJsonFile } from "../../persistence/files";
import { announce } from "../announce";
import { usePrefs } from "../prefs";
import { useHashPath } from "../useHashRoute";
import { BlockView } from "./Blocks";
import { Deck } from "./Deck";
import { progressExport, useLearnProgress } from "./progress";
import { TrainingList } from "../training/TrainingPanel";
import { Rich } from "./Rich";

function useChapters(): LearnChapter[] {
  return learnChapters(usePrefs((s) => s.language));
}

function ChapterNav({ chapters, current }: { chapters: LearnChapter[]; current: string | null }) {
  const { t } = useTranslation();
  const done = useLearnProgress((s) => s.done);
  return (
    <nav className="ln-nav" aria-label={t("learn.chapters")}>
      <a href="#/learn" className={`ln-home${current === null ? " current" : ""}`} aria-current={current === null ? "page" : undefined}>
        {t("learn.overview")}
      </a>
      {LEARN_PARTS.map((part) => {
        const list = chapters.filter((c) => c.part === part);
        if (list.length === 0) return null;
        return (
          <div key={part} className="ln-part">
            <h2>{t(`learn.part.${part}`)}</h2>
            <ol>
              {list.map((c) => (
                <li key={c.id}>
                  <a href={`#/learn/${c.id}`} className={c.id === current ? "current" : undefined} aria-current={c.id === current ? "page" : undefined}>
                    <span>{c.title}</span>
                    {done.includes(c.id) && (
                      <svg className="ln-check" width="14" height="14" viewBox="0 0 14 14" role="img" aria-label={t("learn.done")}>
                        <path d="M2.5 7.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </a>
                </li>
              ))}
            </ol>
          </div>
        );
      })}
    </nav>
  );
}

function Overview({ chapters }: { chapters: LearnChapter[] }) {
  const { t } = useTranslation();
  const done = useLearnProgress((s) => s.done);
  const reset = useLearnProgress((s) => s.reset);
  const quiz = useLearnProgress((s) => s.quiz);
  const load = useLearnProgress((s) => s.load);
  const [importError, setImportError] = useState(false);
  const importFile = (): void => {
    pickJsonFile().then((data) => {
      if (data === null) return;
      const ok = load(data);
      setImportError(!ok);
      announce(ok ? t("learn.imported") : t("learn.importFailed"));
    }, () => { setImportError(true); announce(t("learn.importFailed")); });
  };
  const firstOpen = chapters.find((c) => !done.includes(c.id)) ?? chapters[0];
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  const count = chapters.filter((c) => done.includes(c.id)).length;
  return (
    <article className="ln-main ln-overview">
      <header className="ln-head">
        <h1 ref={heading} tabIndex={-1}>{t("learn.title")}</h1>
        <p className="ln-lead">{t("learn.subtitle")}</p>
        <div className="ln-meta">
          <span>{t("learn.progress", { done: count, total: chapters.length })}</span>
          <progress max={chapters.length} value={count} aria-label={t("learn.progressLabel")} />
          {firstOpen && <a className="ctl primary" href={`#/learn/${firstOpen.id}`}>{count === 0 ? t("learn.start") : t("learn.continue")}</a>}
          {count > 0 && <button type="button" className="ctl" onClick={reset}>{t("learn.reset")}</button>}
        </div>
        <div className="ln-meta">
          <button type="button" className="ctl" onClick={() => downloadJson("learning-progress.json", progressExport(done, quiz, useLearnProgress.getState().tasks))}>{t("learn.export")}</button>
          <button type="button" className="ctl" onClick={importFile}>{t("learn.import")}</button>
          <span className="ln-hint">{t("learn.exportHint")}</span>
        </div>
        {importError && <p className="ln-error" role="alert">{t("learn.importFailed")}</p>}
      </header>
      {LEARN_PARTS.map((part) => {
        const list = chapters.filter((c) => c.part === part);
        if (list.length === 0) return null;
        return (
          <section key={part} className="ln-ov-part" aria-labelledby={`ov-${part}`}>
            <h2 id={`ov-${part}`}>{t(`learn.part.${part}`)}</h2>
            <ol>
              {list.map((c) => (
                <li key={c.id}>
                  <div>
                    <h3><a href={`#/learn/${c.id}`}>{c.title}</a></h3>
                    <p>{c.lead}</p>
                  </div>
                  <p className="ln-ov-meta">
                    {t("learn.minutes", { count: c.minutes })}
                    {done.includes(c.id) && <span className="ln-done-tag">{t("learn.done")}</span>}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
      <TrainingList />
    </article>
  );
}

function OnThisPage({ chapter, active }: { chapter: LearnChapter; active: string | null }) {
  const { t } = useTranslation();
  return (
    <nav className="ln-toc" aria-label={t("learn.onThisPage")}>
      <h2>{t("learn.onThisPage")}</h2>
      <ol>
        {chapter.sections.map((s) => (
          <li key={s.id}>
            <a href={`#/learn/${chapter.id}/${s.id}`} className={s.id === active ? "current" : undefined}>{s.title}</a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function ChapterPage({ chapters, chapter, section }: { chapters: LearnChapter[]; chapter: LearnChapter; section: string | null }) {
  const { t } = useTranslation();
  const done = useLearnProgress((s) => s.done.includes(chapter.id));
  const toggleDone = useLearnProgress((s) => s.toggleDone);
  const heading = useRef<HTMLHeadingElement>(null);
  const [active, setActive] = useState<string | null>(null);
  const index = chapters.findIndex((c) => c.id === chapter.id);
  const prev = chapters[index - 1];
  const next = chapters[index + 1];

  // Mounted per chapter (keyed by id). New chapter: back to the top and focus the title. Section link: scroll there and focus its heading.
  useEffect(() => {
    const target = section ? document.getElementById(`ls-${section}`) : null;
    if (target) {
      target.scrollIntoView({ block: "start" });
      target.focus({ preventScroll: true });
    } else {
      document.getElementById("workspace")?.scrollTo({ top: 0 });
      heading.current?.focus({ preventScroll: true });
    }
  }, [section]);

  // Highlight the section currently at the top of the scroller.
  useEffect(() => {
    const root = document.getElementById("workspace");
    const heads = chapter.sections.map((s) => document.getElementById(`ls-${s.id}`)).filter((e): e is HTMLElement => e !== null);
    if (!root || typeof IntersectionObserver !== "function") return undefined;
    const io = new IntersectionObserver((entries) => {
      const top = entries.filter((e) => e.isIntersecting).toSorted((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (top) setActive(top.target.id.slice(3));
    }, { root, rootMargin: "0px 0px -70% 0px" });
    for (const h of heads) io.observe(h);
    return () => io.disconnect();
  }, [chapter]);

  return (
    <>
      <article className="ln-main" aria-labelledby="ln-title">
        <header className="ln-head">
          <p className="ln-part-label">{t(`learn.part.${chapter.part}`)}</p>
          <h1 id="ln-title" ref={heading} tabIndex={-1}>{chapter.title}</h1>
          <p className="ln-lead">{chapter.lead}</p>
          <div className="ln-meta">
            <span>{t("learn.minutes", { count: chapter.minutes })}</span>
            <a className="ctl" href={`#/learn/${chapter.id}/slides/1`}>{t("learn.present")}</a>
          </div>
        </header>
        {chapter.sections.map((s) => (
          <section key={s.id} aria-labelledby={`ls-${s.id}`} className="ln-sec">
            <h2 id={`ls-${s.id}`} tabIndex={-1}>{s.title}</h2>
            {s.blocks.map((b, i) => <BlockView key={i} block={b} progressKey={`${chapter.id}/${s.id}`} />)}
          </section>
        ))}
        <footer className="ln-foot">
          <button type="button" className={`ctl${done ? "" : " primary"}`} aria-pressed={done} onClick={() => toggleDone(chapter.id)}>
            {done ? t("learn.markedDone") : t("learn.markDone")}
          </button>
          <nav className="ln-pager" aria-label={t("learn.paging")}>
            {prev ? <a href={`#/learn/${prev.id}`} rel="prev"><span>{t("learn.prev")}</span>{prev.title}</a> : <span />}
            {next ? <a href={`#/learn/${next.id}`} rel="next" className="next"><span>{t("learn.next")}</span>{next.title}</a> : <span />}
          </nav>
        </footer>
      </article>
      <OnThisPage chapter={chapter} active={active} />
    </>
  );
}

export function LearnView() {
  const { t } = useTranslation();
  const chapters = useChapters();
  const [chapterId, second, third] = useHashPath();
  const chapter = chapters.find((c) => c.id === chapterId) ?? null;

  if (chapter && second === "slides") {
    const n = Number.parseInt(third ?? "1", 10);
    return <Deck chapters={chapters} chapter={chapter} slide={Number.isFinite(n) ? n : 1} />;
  }
  return (
    <div className={`learn${chapter ? "" : " is-overview"}`}>
      <ChapterNav chapters={chapters} current={chapter?.id ?? null} />
      {chapter ? <ChapterPage key={chapter.id} chapters={chapters} chapter={chapter} section={second ?? null} /> : <Overview chapters={chapters} />}
      {chapterId !== undefined && !chapter && <p className="ln-missing" role="status"><Rich text={t("learn.notFound")} /></p>}
    </div>
  );
}
