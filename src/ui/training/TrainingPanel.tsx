/** The running training task above the canvas: brief, live goal checklist, hint. */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { TRAINING, type TrainingTask } from "../../data/training";
import { catalogText } from "../../data/catalog";
import { announce } from "../announce";
import { useLearnProgress } from "../learn/progress";
import { usePrefs } from "../prefs";
import { gateReason } from "../topology/gate";
import { endTask, startTask, toggleHint, trainingTask, useTraining } from "./session";

export function TrainingPanel() {
  const { t } = useTranslation();
  const language = usePrefs((s) => s.language);
  const id = useTraining((s) => s.task);
  const met = useTraining((s) => s.met);
  const hint = useTraining((s) => s.hint);
  const task = trainingTask(id);
  const done = met.length > 0 && met.every(Boolean);
  const count = met.filter(Boolean).length;
  const announced = useRef(0);
  useEffect(() => {
    if (count > announced.current) announce(done ? t("train.completed") : t("train.goalReached", { done: count, total: met.length }));
    announced.current = count;
  }, [count, done, met.length, t]);
  if (!task) return null;
  const next = TRAINING[TRAINING.findIndex((x) => x.id === task.id) + 1];
  return (
    <section className={`train${done ? " done" : ""}`} aria-labelledby="train-title">
      <div className="train-head">
        <h2 id="train-title">{t("train.task", { title: catalogText(task.title, language) })}</h2>
        <span className="train-count">{t("train.progress", { done: count, total: met.length })}</span>
        <button type="button" className="ctl small" onClick={endTask}>{t("train.end")}</button>
      </div>
      <p>{catalogText(task.brief, language)}</p>
      <ul className="train-goals">
        {task.goals.map((g, i) => (
          <li key={i} className={met[i] ? "met" : undefined}>
            <span className="train-mark" aria-hidden="true">{met[i] ? "✓" : ""}</span>
            <span>{catalogText(g.text, language)}</span>
            <span className="sr-only">{met[i] ? t("train.met") : t("train.open")}</span>
          </li>
        ))}
      </ul>
      {done ? (
        <p className="train-done" role="status">
          {t("train.completed")}{" "}
          {next !== undefined && <button type="button" className="ctl small primary" onClick={() => startTask(next.id)}>{t("train.next", { title: catalogText(next.title, language) })}</button>}
        </p>
      ) : (
        <div className="train-hint">
          <button type="button" className="ctl small" aria-expanded={hint} onClick={toggleHint}>{hint ? t("train.hideHint") : t("train.showHint")}</button>
          {hint && <p>{catalogText(task.hint, language)}</p>}
        </div>
      )}
    </section>
  );
}

/** Every training task with its state; used on the learning overview. */
export function TrainingList() {
  const { t } = useTranslation();
  const language = usePrefs((s) => s.language);
  const version = usePrefs((s) => s.version);
  const completed = useLearnProgress((s) => s.tasks);
  const gate = (task: TrainingTask): string | null => task.requires.map((f) => gateReason(t, f, version)).find((r) => r !== null) ?? null;
  return (
    <section className="ln-ov-part" aria-labelledby="ov-training">
      <h2 id="ov-training">{t("train.title")}</h2>
      <p className="ln-hint">{t("train.intro", { done: TRAINING.filter((x) => completed.includes(x.id)).length, total: TRAINING.length })}</p>
      <ol>
        {TRAINING.map((task) => {
          const reason = gate(task);
          return (
            <li key={task.id}>
              <div>
                <h3>{catalogText(task.title, language)}</h3>
                <p>{catalogText(task.brief, language)}</p>
              </div>
              <p className="ln-ov-meta">
                {completed.includes(task.id) && <span className="ln-done-tag">{t("train.doneTag")}</span>}
                <button type="button" className="ctl small" disabled={reason !== null} title={reason ?? undefined} onClick={() => startTask(task.id)}>
                  {t("train.start")}
                </button>
                {reason !== null && <span className="ln-hint">{t("catalog.needsVersion", { reason, version })}</span>}
              </p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
