import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { AboutDialog } from "./AboutDialog";
import { NavRail } from "./NavRail";
import { usePrefs } from "./prefs";
import { TopBar } from "./TopBar";
import { useHashRoute } from "./useHashRoute";
import { LiveRegion } from "./LiveRegion";
import { startSession } from "./topology/session";
import { startTrainingWatch } from "./training/session";
import { TopologyView } from "./topology/TopologyView";
import { StreamsView } from "./views/StreamsView";
import { VersionsView } from "./views/VersionsView";
import { ClusterView } from "./cluster/ClusterView";
import { ThroughputView } from "./views/ThroughputView";
import { LearnView } from "./learn/LearnView";
import { CommandPalette } from "./command/CommandPalette";
import { ShortcutsDialog } from "./command/ShortcutsDialog";
import { isTyping, openLog, openPalette, openShortcuts, useOverlays } from "./command/overlays";

export function App() {
  const { t, i18n } = useTranslation();
  const route = useHashRoute();
  const { theme, language } = usePrefs();

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") delete root.dataset["theme"];
    else root.dataset["theme"] = theme;
  }, [theme]);

  // The large event log belongs to the topology view.
  useEffect(() => { if (route !== "topology") openLog(false); }, [route]);

  useEffect(() => { void startSession(); startTrainingWatch(); }, []);

  // Ctrl/⌘+K opens the command palette everywhere; "?" opens the shortcut overview.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openPalette(!useOverlays.getState().palette);
      } else if (e.key === "?" && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target) && document.querySelector("dialog[open]") === null) {
        e.preventDefault();
        openShortcuts();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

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
            {route === "streams" && <StreamsView />}
            {route === "cluster" && <ClusterView />}
            {route === "throughput" && <ThroughputView />}
            {route === "learn" && <LearnView />}
            {route === "versions" && <VersionsView />}
          </main>
        </div>
      </div>
      <CommandPalette />
      <ShortcutsDialog />
      <AboutDialog />
      <LiveRegion />
    </>
  );
}
