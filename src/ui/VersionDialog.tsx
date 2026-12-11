/**
 * Asks before switching the RabbitMQ version when the switch changes something for the current
 * scenario: problems that appear or go away, and defaults that change for what it uses.
 */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Scenario } from "../engine/scenario";
import type { Version } from "../engine/version";
import type { VersionDiff } from "../engine/versionDiff";
import { issueText } from "./topology/format";

function nameOf(s: Scenario, id: string): string | null {
  const all = [...s.topology.exchanges, ...s.topology.queues, ...s.clients.producers, ...s.clients.consumers, ...s.links];
  return all.find((x) => x.id === id)?.name ?? null;
}

export function VersionDialog({ scenario, from, to, diff, onConfirm, onCancel }: {
  scenario: Scenario; from: Version; to: Version; diff: VersionDiff; onConfirm: () => void; onCancel: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const item = (i: VersionDiff["added"][number], version: Version, n: number) => {
    const name = nameOf(scenario, i.target);
    return (
      <li key={`${n}-${i.target}-${i.code}`}>
        {name !== null && <span className="mono">{name}: </span>}
        {issueText(t, i, version)}
      </li>
    );
  };
  return (
    <dialog ref={ref} className="dialog share" aria-labelledby="vdiff-title" aria-describedby="vdiff-intro" onClose={onCancel}>
      <div className="dialog-head">
        <h2 id="vdiff-title">{t("vdiff.title", { version: to })}</h2>
        <button type="button" className="ctl icon small" onClick={onCancel} aria-label={t("dialog.close")}>×</button>
      </div>
      <div className="dialog-scroll vdiff">
        <p id="vdiff-intro">{t("vdiff.intro", { from, to })}</p>
        {diff.added.length > 0 && (
          <>
            <h3>{t("vdiff.added")}</h3>
            <ul className="vdiff-added">{diff.added.map((i, n) => item(i, to, n))}</ul>
          </>
        )}
        {diff.behaviour.length > 0 && (
          <>
            <h3>{t("vdiff.behaviour")}</h3>
            <ul>
              {diff.behaviour.map((b) => (
                <li key={b.feature}>
                  {t(`vdiff.${b.feature}`)}{" "}
                  <strong>{t(`vdiff.status.${b.to}`, { version: to })}</strong>
                </li>
              ))}
            </ul>
          </>
        )}
        {diff.resolved.length > 0 && (
          <>
            <h3>{t("vdiff.resolved")}</h3>
            <ul>{diff.resolved.map((i, n) => item(i, from, n))}</ul>
          </>
        )}
      </div>
      <div className="dialog-actions">
        <button type="button" className="ctl" onClick={onCancel}>{t("vdiff.cancel")}</button>
        <button type="button" className="ctl primary" onClick={onConfirm}>{t("vdiff.confirm", { version: to })}</button>
      </div>
    </dialog>
  );
}
