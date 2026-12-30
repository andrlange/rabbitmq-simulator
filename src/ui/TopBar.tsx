import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type Version, VERSIONS, isVersion } from "../engine/version";
import { type VersionDiff, isEmptyDiff, versionDiff } from "../engine/versionDiff";
import { announce } from "./announce";
import { LANGUAGES, isLanguage } from "../i18n";
import { openAbout } from "./command/overlays";
import { IconAbout, IconTheme, Logo } from "./Icons";
import { type Theme, usePrefs } from "./prefs";
import { useEditor } from "./topology/editor";
import { VersionDialog } from "./VersionDialog";

const NEXT_THEME: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };

export function TopBar() {
  const { t } = useTranslation();
  const { version, language, theme, setVersion, setLanguage, setTheme } = usePrefs();
  const scenario = useEditor((s) => s.scenario);
  const [pending, setPending] = useState<{ to: Version; diff: VersionDiff } | null>(null);
  const switchTo = (v: Version): void => {
    setVersion(v);
    announce(t("vdiff.switched", { version: v }));
  };
  const choose = (v: Version): void => {
    if (v === version) return;
    const diff = versionDiff(scenario, version, v);
    if (isEmptyDiff(diff)) switchTo(v);
    else setPending({ to: v, diff });
  };

  return (
    <header className="topbar">
      <div className="brand">
        <Logo />
        <span className="hide-sm">RabbitMQ Simulator</span>
        <span className="badge app-version" title={t("app.version", { version: RMQSIM_VERSION })}>
          <span aria-hidden="true">v{RMQSIM_VERSION}</span>
          <span className="sr-only">{t("app.version", { version: RMQSIM_VERSION })}</span>
        </span>
      </div>
      <span className="spacer" />
      <label className="sr-only" htmlFor="version">{t("version.label")}</label>
      <select
        id="version"
        className="ctl strong"
        value={version}
        onChange={(e) => { if (isVersion(e.target.value)) choose(e.target.value); }}
      >
        {VERSIONS.toReversed().map((v) => (
          <option key={v} value={v}>RabbitMQ {v}</option>
        ))}
      </select>
      <label className="sr-only" htmlFor="language">{t("language.label")}</label>
      <select
        id="language"
        className="ctl"
        value={language}
        onChange={(e) => isLanguage(e.target.value) && setLanguage(e.target.value)}
      >
        {LANGUAGES.map((l) => (
          <option key={l} value={l}>{l.toUpperCase()}</option>
        ))}
      </select>
      <button
        type="button"
        className="ctl icon"
        onClick={() => setTheme(NEXT_THEME[theme])}
        aria-label={`${t("theme.label")}: ${t(`theme.${theme}`)}`}
        title={`${t("theme.label")}: ${t(`theme.${theme}`)}`}
      >
        <IconTheme />
      </button>
      <button type="button" className="ctl about-btn" onClick={() => openAbout()} title={t("about.title")} aria-label={t("about.title")} aria-haspopup="dialog">
        <IconAbout />
        <span className="hide-sm" aria-hidden="true">{t("about.open")}</span>
      </button>
      {pending !== null && (
        <VersionDialog
          scenario={scenario} from={version} to={pending.to} diff={pending.diff}
          onConfirm={() => { switchTo(pending.to); setPending(null); }}
          onCancel={() => setPending(null)}
        />
      )}
    </header>
  );
}
