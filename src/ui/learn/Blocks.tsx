import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { CATALOG, catalogText } from "../../data/catalog";
import type { Block } from "../../data/learn";
import { announce } from "../announce";
import { usePrefs } from "../prefs";
import { gateReason } from "../topology/gate";
import { loadDemo } from "../topology/session";
import { LearnDiagram } from "./LearnDiagram";
import { useLearnProgress } from "./progress";
import { Rich } from "./Rich";

/** Why a demo cannot be opened in the selected version, or null. */
export function useDemoGate(demoId: string): { title: string; reason: string | null } | null {
  const { t } = useTranslation();
  const version = usePrefs((s) => s.version);
  const language = usePrefs((s) => s.language);
  const entry = CATALOG.find((e) => e.id === demoId);
  if (!entry) return null;
  const gate = entry.requires.map((f) => gateReason(t, f, version)).find((r) => r !== null) ?? null;
  const reason = entry.plannedFor !== undefined ? t(`catalog.planned${entry.plannedFor}`) : gate !== null ? t("catalog.needsVersion", { reason: gate, version }) : null;
  return { title: catalogText(entry.title, language), reason };
}

/** Loads the demo into the simulator and switches to the topology view. */
export function openDemo(demoId: string, title: string, announceText: (name: string) => string): void {
  if (!loadDemo(demoId)) return;
  location.hash = "#/topology";
  announce(announceText(title));
}

function DemoBlock({ demo, text }: { demo: string; text: string }) {
  const { t } = useTranslation();
  const gate = useDemoGate(demo);
  const descId = useId();
  if (!gate) return null;
  return (
    <aside className="lb-demo" aria-labelledby={descId}>
      <div>
        <p className="lb-demo-title" id={descId}>{t("learn.tryIt")}: {gate.title}</p>
        <p><Rich text={text} /></p>
        {gate.reason && <p className="reason">{gate.reason}</p>}
      </div>
      <button type="button" className="ctl primary" disabled={gate.reason !== null}
        onClick={() => openDemo(demo, gate.title, (name) => t("announce.demoLoaded", { name }))}>
        {t("learn.openDemo")}
      </button>
    </aside>
  );
}

function BoxBlock({ block }: { block: Extract<Block, { kind: "box" }> }) {
  const { t } = useTranslation();
  const version = usePrefs((s) => s.version);
  const gate = block.feature ? gateReason(t, block.feature, version) : null;
  return (
    <aside className={`lb-box ${block.box}`}>
      <p className="lb-box-title">
        {block.title}
        {block.feature && (
          <span className={`lb-avail${gate ? " off" : ""}`}>
            {gate ? t("learn.notInVersion", { version, reason: gate }) : t("learn.inVersion", { version })}
          </span>
        )}
      </p>
      {block.body.map((b, i) => <p key={i}><Rich text={b} /></p>)}
    </aside>
  );
}

export function QuizBlock({ block, progressKey }: { block: Extract<Block, { kind: "quiz" }>; progressKey: string }) {
  const { t } = useTranslation();
  const name = useId();
  const [choice, setChoice] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const setQuiz = useLearnProgress((s) => s.setQuiz);
  const solved = useLearnProgress((s) => s.quiz[progressKey] === true);
  const correct = choice === block.answer;
  const check = (): void => {
    if (choice === null) return;
    setChecked(true);
    setQuiz(progressKey, correct);
  };
  return (
    <form className="lb-quiz" onSubmit={(e) => { e.preventDefault(); check(); }}>
      <fieldset>
        <legend><Rich text={block.question} />{solved && <span className="lb-solved">{t("learn.solved")}</span>}</legend>
        {block.options.map((o, i) => (
          <label key={i} className={checked && i === block.answer ? "right" : checked && i === choice ? "wrong" : undefined}>
            <input type="radio" name={name} checked={choice === i} onChange={() => { setChoice(i); setChecked(false); }} />
            <span><Rich text={o} /></span>
          </label>
        ))}
      </fieldset>
      <div className="lb-quiz-actions">
        <button type="submit" className="ctl" disabled={choice === null}>{t("learn.checkAnswer")}</button>
      </div>
      <div role="status" className="lb-quiz-result">
        {checked && (
          <>
            <p className={correct ? "ok" : "bad"}><strong>{correct ? t("learn.correct") : t("learn.incorrect")}</strong></p>
            {correct && <p><Rich text={block.why} /></p>}
          </>
        )}
      </div>
    </form>
  );
}

export function BlockView({ block, progressKey }: { block: Block; progressKey: string }) {
  switch (block.kind) {
    case "p":
      return <p><Rich text={block.text} /></p>;
    case "list": {
      const items = block.items.map((it, i) => <li key={i}><Rich text={it} /></li>);
      return block.ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
    }
    case "box":
      return <BoxBlock block={block} />;
    case "diagram":
      return <LearnDiagram id={block.diagram} caption={block.caption} text={block.text} layerNames={block.layers} />;
    case "demo":
      return <DemoBlock demo={block.demo} text={block.text} />;
    case "quiz":
      return <QuizBlock block={block} progressKey={progressKey} />;
    case "table":
      return (
        <div className="lb-table" role="region" aria-label={block.head.join(", ")} tabIndex={0}>
          <table className="tbl">
            <thead><tr>{block.head.map((h, i) => <th key={i} scope="col"><Rich text={h} /></th>)}</tr></thead>
            <tbody>{block.rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j === 0 ? <th key={j} scope="row"><Rich text={c} /></th> : <td key={j}><Rich text={c} /></td>))}</tr>)}</tbody>
          </table>
        </div>
      );
    case "terms":
      return (
        <dl className="lb-terms">
          {block.terms.map(([term, def]) => (
            <div key={term}><dt>{term}</dt><dd><Rich text={def} /></dd></div>
          ))}
        </dl>
      );
    default:
      return null;
  }
}
