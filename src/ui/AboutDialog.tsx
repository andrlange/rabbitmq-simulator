/**
 * "About": what the simulator is, version, licence and links. Rendered while closed as well, so its
 * links belong to the page.
 */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { RABBITMQ_DOCS_URL, RABBITMQ_URL, REPO_URL } from "../data/site";
import { openAbout, useOverlays } from "./command/overlays";
import { usePrefs } from "./prefs";

const FEATURES = ["design", "compare", "cluster", "versions", "definitions"] as const;

export function AboutDialog() {
  const { t } = useTranslation();
  const open = useOverlays((s) => s.about);
  const language = usePrefs((s) => s.language);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  // The static pages exist in English and German, and only next to the hosted build.
  const pages = language === "de" ? "./de/" : "./";
  const external: Array<[string, string]> = [
    [REPO_URL, t("about.source")],
    [RABBITMQ_URL, t("about.rabbitmq")],
    [RABBITMQ_DOCS_URL, t("about.docs")],
  ];
  return (
    <dialog ref={ref} className="dialog share about" aria-labelledby="about-title" onClose={() => openAbout(false)}>
      <div className="dialog-head">
        <h2 id="about-title">{t("about.title")}</h2>
        <button type="button" className="ctl icon small" onClick={() => openAbout(false)} aria-label={t("dialog.close")}>×</button>
      </div>
      <div className="dialog-scroll">
        <p>{t("about.lead")}</p>
        <p>{t("about.audience")}</p>
        <h3>{t("about.features")}</h3>
        <ul>{FEATURES.map((f) => <li key={f}>{t(`about.feature.${f}`)}</li>)}</ul>
        <p>{t("about.model")}</p>
        <h3>{t("about.links")}</h3>
        <ul>
          {RMQSIM_HOSTED && <li><a href={`${pages}learn/`}>{t("about.learnPages")}</a></li>}
          {RMQSIM_HOSTED && <li><a href={`${pages}versions/`}>{t("about.versionPages")}</a></li>}
          {external.map(([href, label]) => (
            <li key={href}>
              <a href={href} target="_blank" rel="noopener noreferrer">{label}<span className="sr-only"> ({t("learn.newTab")})</span></a>
            </li>
          ))}
        </ul>
        <p className="about-legal">{t("app.version", { version: RMQSIM_VERSION })}. {t("about.license")}</p>
        <p className="about-legal">{t("about.trademark")}</p>
      </div>
    </dialog>
  );
}
