import "@fontsource/atkinson-hyperlegible-next/latin-400.css";
import "@fontsource/atkinson-hyperlegible-next/latin-600.css";
import "@fontsource/atkinson-hyperlegible-next/latin-700.css";
import "@fontsource/atkinson-hyperlegible-mono/latin-400.css";
import "@fontsource/atkinson-hyperlegible-mono/latin-600.css";
import "@xyflow/react/dist/base.css";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/topology.css";
import "./styles/diagram.css";
import "./styles/learn.css";
import "./styles/cluster.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { initI18n } from "./i18n";
import { App } from "./ui/App";
import { usePrefs } from "./ui/prefs";
import { startLanguage } from "./ui/startLanguage";

const start = startLanguage(location.hash);
if (start.language !== null) usePrefs.getState().setLanguage(start.language);
if (start.hash !== location.hash) history.replaceState(null, "", start.hash);

initI18n(usePrefs.getState().language);

const root = document.getElementById("root");
if (!root) throw new Error("#root missing");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
