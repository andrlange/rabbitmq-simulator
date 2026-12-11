/**
 * Presentation mode: the same chapter as slides. Slide 1 is the title, then one slide per section
 * (key points plus the section's first diagram); the section's paragraphs and boxes are the notes.
 * Keys work while the deck has focus: arrows/PageUp/PageDown/Space, Home/End, N notes, F full screen, Esc back.
 */
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Block, LearnChapter, LearnSection } from "../../data/learn";
import { replaceHash } from "../useHashRoute";
import { openDemo, QuizBlock, useDemoGate } from "./Blocks";
import { LearnDiagram } from "./LearnDiagram";
import { plain, Rich } from "./Rich";

type Slide = { kind: "title" } | { kind: "section"; section: LearnSection } | { kind: "end" };

function slidesOf(chapter: LearnChapter): Slide[] {
  return [{ kind: "title" }, ...chapter.sections.map((section): Slide => ({ kind: "section", section })), { kind: "end" }];
}

function notesOf(section: LearnSection): Block[] {
  return section.blocks.filter((b) => b.kind === "p" || b.kind === "box" || b.kind === "list");
}

function DemoButton({ demo }: { demo: string }) {
  const { t } = useTranslation();
  const gate = useDemoGate(demo);
  if (!gate) return null;
  return (
    <button type="button" className="ctl" disabled={gate.reason !== null} title={gate.reason ?? undefined}
      onClick={() => openDemo(demo, gate.title, (name) => t("announce.demoLoaded", { name }))}>
      {t("learn.tryIt")}: {gate.title}
    </button>
  );
}

function SectionSlide({ chapter, section }: { chapter: LearnChapter; section: LearnSection }) {
  const diagram = section.blocks.find((b): b is Extract<Block, { kind: "diagram" }> => b.kind === "diagram");
  const quiz = section.blocks.find((b): b is Extract<Block, { kind: "quiz" }> => b.kind === "quiz");
  const demos = section.blocks.filter((b): b is Extract<Block, { kind: "demo" }> => b.kind === "demo");
  return (
    <>
      <h2 className="dk-title">{section.title}</h2>
      <div className={`dk-body${diagram ? " with-figure" : ""}`}>
        {quiz ? (
          <QuizBlock block={quiz} progressKey={`${chapter.id}/${section.id}`} />
        ) : (
          <ul className="dk-points">{section.points.map((p, i) => <li key={i}><Rich text={p} /></li>)}</ul>
        )}
        {diagram && <LearnDiagram id={diagram.diagram} caption={diagram.caption} text={diagram.text} layerNames={diagram.layers} compact />}
      </div>
      {demos.length > 0 && <div className="dk-demos">{demos.map((d) => <DemoButton key={d.demo} demo={d.demo} />)}</div>}
    </>
  );
}

export function Deck({ chapters, chapter, slide }: { chapters: LearnChapter[]; chapter: LearnChapter; slide: number }) {
  const { t } = useTranslation();
  const slides = slidesOf(chapter);
  const total = slides.length;
  const n = Math.min(Math.max(1, slide), total);
  const current = slides[n - 1] ?? { kind: "title" };
  const [notes, setNotes] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const index = chapters.findIndex((c) => c.id === chapter.id);
  const next = chapters[index + 1];

  const go = (to: number): void => replaceHash(`#/learn/${chapter.id}/slides/${Math.min(Math.max(1, to), total)}`);
  const exit = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen();
    location.hash = `#/learn/${chapter.id}`;
  };
  const fullscreen = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen?.();
  };

  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    // Keep keys inside form controls (quiz answers) for the control itself.
    const tag = e.target instanceof HTMLElement ? e.target.tagName : "";
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    const handled = ((): boolean => {
      switch (e.key) {
        case "ArrowRight": case "PageDown": go(n + 1); return true;
        case " ": if (tag === "BUTTON" || tag === "A") return false; go(n + 1); return true;
        case "ArrowLeft": case "PageUp": go(n - 1); return true;
        case "Home": go(1); return true;
        case "End": go(total); return true;
        case "n": case "N": setNotes((v) => !v); return true;
        case "f": case "F": fullscreen(); return true;
        case "Escape": if (document.fullscreenElement) return false; exit(); return true;
        default: return false;
      }
    })();
    if (handled) e.preventDefault();
  };

  const titleOf = (s: Slide): string => (s.kind === "title" ? chapter.title : s.kind === "section" ? s.section.title : t("learn.deckEnd"));

  return (
    <div ref={root} className="deck" role="region" aria-roledescription={t("learn.deck")} aria-label={chapter.title} tabIndex={-1} onKeyDown={onKey}>
      <div className="dk-stage">
        <div className={`dk-slide ${current.kind}`} role="group" aria-roledescription={t("learn.slide")} aria-label={t("learn.slideOf", { n, total })}>
          {current.kind === "title" && (
            <>
              <p className="dk-kicker">{t(`learn.part.${chapter.part}`)}</p>
              <h1 className="dk-h1">{chapter.title}</h1>
              <p className="dk-lead">{chapter.lead}</p>
            </>
          )}
          {current.kind === "section" && <SectionSlide chapter={chapter} section={current.section} />}
          {current.kind === "end" && (
            <>
              <h2 className="dk-title">{t("learn.deckEnd")}</h2>
              <ul className="dk-points">{chapter.sections.filter((s) => s.id !== "check").map((s) => <li key={s.id}>{s.title}</li>)}</ul>
              {next && <p className="dk-lead"><a href={`#/learn/${next.id}/slides/1`}>{t("learn.nextChapter", { title: next.title })}</a></p>}
            </>
          )}
        </div>
        {notes && current.kind === "section" && (
          <aside className="dk-notes" aria-label={t("learn.notes")}>
            {notesOf(current.section).map((b, i) => {
              if (b.kind === "p") return <p key={i}><Rich text={b.text} /></p>;
              if (b.kind === "list") return <ul key={i}>{b.items.map((it, j) => <li key={j}><Rich text={it} /></li>)}</ul>;
              if (b.kind === "box") return <p key={i}><strong>{b.title}:</strong> {b.body.map((x) => plain(x)).join(" ")}</p>;
              return null;
            })}
          </aside>
        )}
      </div>
      <div className="dk-bar" role="toolbar" aria-label={t("learn.deckControls")}>
        <button type="button" className="ctl" onClick={exit}>{t("learn.exitDeck")}</button>
        <span className="dk-spacer" />
        <button type="button" className="ctl" onClick={() => go(n - 1)} disabled={n === 1}>{t("learn.prev")}</button>
        <span className="dk-count" aria-live="polite">{t("learn.slideOf", { n, total })}<span className="sr-only">: {titleOf(current)}</span></span>
        <button type="button" className="ctl" onClick={() => go(n + 1)} disabled={n === total}>{t("learn.next")}</button>
        <span className="dk-spacer" />
        <button type="button" className="ctl" aria-pressed={notes} onClick={() => setNotes((v) => !v)} disabled={current.kind !== "section"}>{t("learn.notes")}</button>
        <button type="button" className="ctl" onClick={fullscreen}>{t("learn.fullscreen")}</button>
      </div>
      <p className="dk-help">{t("learn.deckKeys")}</p>
    </div>
  );
}
