import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { NavRail } from "./NavRail";
import { usePrefs } from "./prefs";
import { TopBar } from "./TopBar";
import { useHashRoute } from "./useHashRoute";
import { LiveRegion } from "./LiveRegion";
import { startSession } from "./topology/session";
import { TopologyView } from "./topology/TopologyView";
import { SimplePlaceholder } from "./views/Placeholder";
import { VersionsView } from "./views/VersionsView";
import { LearnView } from "./learn/LearnView";

export function App() {
  const { t, i18n } = useTranslation();
  const route = useHashRoute();
  const { theme, language } = usePrefs();

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") delete root.dataset["theme"];
    else root.dataset["theme"] = theme;
  }, [theme]);

  useEffect(() => { void startSession(); }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    if (i18n.language !== language) void i18n.changeLanguage(language);
  }, [language, i18n]);

  return (
    <>
      <a className="skip" href="#workspace">{t("skip")}</a>
      <div className="app">
        <TopBar />
        <div className="main">
          <NavRail route={route} />
          <main className="view" id="workspace" tabIndex={-1}>
            {route === "topology" && <TopologyView />}
            {route === "streams" && <SimplePlaceholder titleKey="streams.title" bodyKey="streams.empty" />}
            {route === "cluster" && <SimplePlaceholder titleKey="cluster.title" bodyKey="cluster.empty" />}
            {route === "learn" && <LearnView />}
            {route === "versions" && <VersionsView />}
          </main>
        </div>
      </div>
      <LiveRegion />
    </>
  );
}
