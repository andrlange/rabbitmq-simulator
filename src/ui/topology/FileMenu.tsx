/** Scenario file actions: new, import (scenario or definitions.json), export, share link. */
import { Fragment, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toCommands, toPolicyJson } from "../../engine/commands";
import { fromDefinitions, toDefinitions } from "../../engine/definitions";
import { emptyScenario, parseScenario } from "../../engine/scenario";
import { downloadJson, downloadText, pickJsonFile, slug } from "../../persistence/files";
import { encodeShare } from "../../persistence/share";
import { announce } from "../announce";
import { usePrefs } from "../prefs";
import { useEditor } from "./editor";
import { openScenario, setNotice } from "./session";

const current = (): ReturnType<typeof useEditor.getState>["scenario"] => useEditor.getState().scenario;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function FileMenu() {
  const { t } = useTranslation();
  const sites = useEditor((st) => st.scenario.sites);
  const menu = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const hide = (): void => menu.current?.hidePopover();

  const doImport = async (): Promise<void> => {
    hide();
    try {
      const data = await pickJsonFile();
      if (data === null) return;
      if (isObject(data) && "formatVersion" in data) {
        const r = parseScenario(data);
        if (!r.ok) { setNotice({ kind: "error", key: "notice.importFailed", params: { error: r.error } }); return; }
        openScenario(r.scenario);
        announce(t("announce.imported"));
        return;
      }
      const d = fromDefinitions(data, usePrefs.getState().version);
      if (!d) { setNotice({ kind: "error", key: "notice.importUnknown" }); return; }
      d.scenario.name = t("file.importedDefinitions");
      openScenario(d.scenario);
      setNotice({ kind: "info", key: "notice.definitionsImported", params: { vhost: d.vhost, skipped: String(d.skipped) } });
    } catch (e) {
      setNotice({ kind: "error", key: "notice.importFailed", params: { error: e instanceof Error ? e.message : String(e) } });
    }
  };

  const share = async (): Promise<void> => {
    hide();
    const hash = await encodeShare(useEditor.getState().scenario);
    setLink(`${location.href.split("#")[0] ?? ""}${hash}`);
    setCopied(false);
    dialog.current?.showModal();
  };

  return (
    <>
      <button type="button" className="ctl" popoverTarget="file-menu">{t("file.menu")}</button>
      <div id="file-menu" ref={menu} popover="auto" className="menu">
        <button type="button" onClick={() => { hide(); openScenario({ ...emptyScenario(usePrefs.getState().version), name: t("scenario.untitled") }); announce(t("announce.newScenario")); }}>{t("file.new")}</button>
        <button type="button" onClick={() => void doImport()}>{t("file.import")}</button>
        <hr />
        <button type="button" onClick={() => { hide(); downloadJson(`${slug(current().name)}.rmqsim.json`, current()); }}>{t("file.exportScenario")}</button>
        {[{ id: null, name: t("cluster.main") }, ...sites].map((x) => {
          const multi = sites.length > 0;
          const base = x.id === null ? slug(current().name) : `${slug(current().name)}.${slug(x.name)}`;
          return (
            <Fragment key={x.id ?? "main"}>
              {multi && <hr />}
              <button type="button" onClick={() => { hide(); downloadJson(`${base}.definitions.json`, toDefinitions(current(), x.id)); }}>
                {multi ? t("file.exportDefinitionsOf", { cluster: x.name }) : t("file.exportDefinitions")}
              </button>
              <button type="button" onClick={() => { hide(); downloadText(`${base}.commands.sh`, toCommands(current(), x.id), "text/x-shellscript"); }}>
                {multi ? t("file.exportCommandsOf", { cluster: x.name }) : t("file.exportCommands")}
              </button>
              <button type="button" onClick={() => { hide(); downloadText(`${base}.policies.json`, toPolicyJson(current(), x.id), "application/json"); }}>
                {multi ? t("file.exportPoliciesOf", { cluster: x.name }) : t("file.exportPolicies")}
              </button>
            </Fragment>
          );
        })}
        <hr />
        <button type="button" onClick={() => void share()}>{t("file.share")}</button>
      </div>
      <dialog ref={dialog} className="dialog share" aria-labelledby="share-title">
        <div className="dialog-head">
          <h2 id="share-title">{t("share.title")}</h2>
          <button type="button" className="ctl icon small" onClick={() => dialog.current?.close()} aria-label={t("dialog.close")}>×</button>
        </div>
        <p className="muted">{t("share.body")}</p>
        <label htmlFor="share-link">{t("share.link")}</label>
        <textarea id="share-link" className="inp mono" rows={4} readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
        <div className="dialog-actions">
          <button type="button" className="ctl primary" onClick={() => { void navigator.clipboard.writeText(link).then(() => { setCopied(true); announce(t("share.copied")); }, () => setCopied(false)); }}>
            {copied ? t("share.copied") : t("share.copy")}
          </button>
        </div>
      </dialog>
    </>
  );
}
