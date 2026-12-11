import { useTranslation } from "react-i18next";
import { VERSIONS, isVersion } from "../engine/version";
import { LANGUAGES, isLanguage } from "../i18n";
import { IconTheme, Logo } from "./Icons";
import { type Theme, usePrefs } from "./prefs";

const NEXT_THEME: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };

export function TopBar() {
  const { t } = useTranslation();
  const { version, language, theme, setVersion, setLanguage, setTheme } = usePrefs();

  return (
    <header className="topbar">
      <div className="brand">
        <Logo />
        <span className="hide-sm">RabbitMQ Simulator</span>
      </div>
      <span className="spacer" />
      <label className="sr-only" htmlFor="version">{t("version.label")}</label>
      <select
        id="version"
        className="ctl strong"
        value={version}
        onChange={(e) => isVersion(e.target.value) && setVersion(e.target.value)}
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
    </header>
  );
}
