/** Static versions of the learning content blocks: no state, no scripts, no inline styles. */
import { useId } from "react";
import { CATALOG, catalogText } from "../../src/data/catalog";
import { type Block, DIAGRAMS } from "../../src/data/learn";
import { FEATURES, type FeatureId, type FeatureInfo } from "../../src/engine/features";
import { DiagramSvg } from "../../src/ui/learn/DiagramSvg";
import { parseInline } from "../../src/ui/learn/markup";
import type { PageLanguage, PageTexts } from "./texts";

export interface BlockContext {
  lang: PageLanguage;
  texts: PageTexts;
  /** Address of a chapter page ("streams" or "streams/offsets") relative to the current page. */
  chapterHref: (target: string) => string;
  /** The current chapter in the app. */
  appHref: string;
}

export function Inline({ text, ctx }: { text: string; ctx: BlockContext }) {
  return (
    <>
      {parseInline(text).map((part, i) => {
        if (part.kind !== "link") {
          if (part.kind === "code") return <code key={i}>{part.text}</code>;
          return part.kind === "bold" ? <strong key={i}>{part.text}</strong> : part.text;
        }
        if (part.target.startsWith("learn:")) return <a key={i} href={ctx.chapterHref(part.target.slice("learn:".length))}>{part.text}</a>;
        return part.target.startsWith("https://") ? <a key={i} href={part.target}>{part.text}</a> : part.text;
      })}
    </>
  );
}

function availability(id: FeatureId, texts: PageTexts): string {
  const f: FeatureInfo = FEATURES[id];
  const since = texts.ui["gate.since"].replace("{{version}}", f.since);
  return f.removed === undefined ? since : `${since}, ${texts.ui["gate.removed"].replace("{{version}}", f.removed)}`;
}

/** The first state as in the app; diagrams with layers also show the state with all layers on. */
function DiagramBlock({ block, ctx }: { block: Extract<Block, { kind: "diagram" }>; ctx: BlockContext }) {
  const id = useId();
  const spec = DIAGRAMS[block.diagram];
  if (!spec) throw new Error(`unknown diagram ${block.diagram}`);
  const layers = spec.layers ?? [];
  const drawing = (on: ReadonlySet<string>, labelledBy: string) => (
    // On narrow screens the drawing keeps a readable size and scrolls.
    <div className="ld-scroll" role="group" aria-labelledby={labelledBy} tabIndex={0}>
      <DiagramSvg spec={spec} layers={on} labelledBy={labelledBy} animate={false} />
    </div>
  );
  return (
    <figure className="ld">
      {drawing(new Set(), id)}
      <figcaption id={id}>{ctx.texts.captions[block.diagram] ?? block.caption}</figcaption>
      {layers.length > 0 && (
        <>
          {drawing(new Set(layers), `${id}-layers`)}
          <p className="ld-caption" id={`${id}-layers`}>{ctx.texts.withLayers(layers.map((l) => block.layers?.[l] ?? l))}</p>
        </>
      )}
      <details className="ld-text">
        <summary>{ctx.texts.ui["learn.textVersion"]}</summary>
        <p>{block.text}</p>
      </details>
    </figure>
  );
}

function QuizBlock({ block, ctx }: { block: Extract<Block, { kind: "quiz" }>; ctx: BlockContext }) {
  return (
    <div className="lb-quiz">
      <p className="lb-quiz-question"><Inline text={block.question} ctx={ctx} /></p>
      <ol type="A">{block.options.map((o, i) => <li key={i}><Inline text={o} ctx={ctx} /></li>)}</ol>
      <details className="lb-quiz-answer">
        <summary>{ctx.texts.showAnswer}</summary>
        <p><strong>{ctx.texts.answer} {String.fromCharCode(65 + block.answer)}.</strong> <Inline text={block.why} ctx={ctx} /></p>
      </details>
    </div>
  );
}

export function StaticBlock({ block, ctx }: { block: Block; ctx: BlockContext }) {
  const inline = (text: string) => <Inline text={text} ctx={ctx} />;
  switch (block.kind) {
    case "p":
      return <p>{inline(block.text)}</p>;
    case "list": {
      const items = block.items.map((it, i) => <li key={i}>{inline(it)}</li>);
      return block.ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
    }
    case "box":
      return (
        <aside className={`lb-box ${block.box}`}>
          <p className="lb-box-title">
            {block.title}
            {block.feature && <span className="lb-avail">{availability(block.feature, ctx.texts)}</span>}
          </p>
          {block.body.map((b, i) => <p key={i}>{inline(b)}</p>)}
        </aside>
      );
    case "diagram":
      return <DiagramBlock block={block} ctx={ctx} />;
    case "demo": {
      const demo = CATALOG.find((e) => e.id === block.demo);
      if (!demo) throw new Error(`unknown demo ${block.demo}`);
      return (
        <aside className="lb-demo">
          <p className="lb-demo-title">{ctx.texts.ui["learn.tryIt"]}: {catalogText(demo.title, ctx.lang)}</p>
          <p>{inline(block.text)}</p>
          <p><a href={ctx.appHref}>{ctx.texts.openDemo}</a></p>
        </aside>
      );
    }
    case "quiz":
      return <QuizBlock block={block} ctx={ctx} />;
    case "table":
      return (
        <div className="lb-table" role="region" aria-label={block.head.join(", ")} tabIndex={0}>
          <table>
            <thead><tr>{block.head.map((h, i) => <th key={i} scope="col">{inline(h)}</th>)}</tr></thead>
            <tbody>{block.rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j === 0 ? <th key={j} scope="row">{inline(c)}</th> : <td key={j}>{inline(c)}</td>))}</tr>)}</tbody>
          </table>
        </div>
      );
    case "terms":
      return <dl className="lb-terms">{block.terms.map(([term, def]) => <div key={term}><dt>{term}</dt><dd>{inline(def)}</dd></div>)}</dl>;
    default:
      return null;
  }
}
