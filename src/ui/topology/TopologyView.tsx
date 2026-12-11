import { ReactFlowProvider } from "@xyflow/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePrefs } from "../prefs";
import { useSim } from "../simStore";
import { BottomPanel } from "./BottomPanel";
import { Canvas } from "./Canvas";
import { CatalogDialog } from "./CatalogDialog";
import { align, redo, undo, useEditor } from "./editor";
import { FileMenu } from "./FileMenu";
import { Inspector } from "./Inspector";
import { ListView } from "./ListView";
import { Palette } from "./Palette";
import { SimControls } from "./SimControls";
import { openCatalog, setNotice, useSession } from "./session";

function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const on = (): void => setMatch(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return match;
}

function isTyping(el: EventTarget | null): boolean {
  return el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

function Notice() {
  const { t } = useTranslation();
  const notice = useSession((s) => s.notice);
  const mode = useSim((s) => s.mode);
  if (!notice && mode === "worker") return null;
  return (
    <div className="notices">
      {notice && (
        <p className={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
          {t(notice.key, notice.params ?? {})}
          <button type="button" className="ctl small" onClick={() => setNotice(null)}>{t("dialog.dismiss")}</button>
        </p>
      )}
      {mode === "main-thread" && <p className="notice info">{t("notice.mainThread")}</p>}
    </div>
  );
}

function TopologyWorkspace() {
  const { t } = useTranslation();
  const mode = usePrefs((s) => s.topologyMode);
  const setMode = usePrefs((s) => s.setTopologyMode);
  const name = useEditor((s) => s.scenario.name);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const selection = useEditor((s) => s.selection);
  const narrow = useMedia("(max-width: 1099px)");
  // Narrow layouts: the inspector drawer opens for a new selection and can be dismissed.
  const [manual, setManual] = useState(false);
  const [dismissed, setDismissed] = useState<typeof selection>(null);
  const drawer = manual || (selection !== null && selection !== dismissed);
  const closeDrawer = (): void => { setManual(false); setDismissed(selection); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || isTyping(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redo(); }
      else if (k === "k") { e.preventDefault(); openCatalog(); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const showInspector = !narrow || drawer;
  return (
    <div className={`topo${narrow ? " narrow" : ""}${showInspector && narrow ? " drawer-open" : ""}${mode === "list" ? " mode-list" : ""}`}>
      <div className="stagebar">
        <button type="button" className="ctl primary" onClick={() => openCatalog()} aria-keyshortcuts="Control+K Meta+K">{t("catalog.open")}</button>
        <FileMenu />
        <span className="scn-name" title={name}>{name || t("scenario.untitled")}</span>
        <div className="seg" role="group" aria-label={t("topology.viewLabel")}>
          <button type="button" aria-pressed={mode === "canvas"} onClick={() => setMode("canvas")}>{t("topology.canvas")}</button>
          <button type="button" aria-pressed={mode === "list"} onClick={() => setMode("list")}>{t("topology.list")}</button>
        </div>
        <button type="button" className="ctl icon" onClick={undo} disabled={!canUndo} aria-label={t("edit.undo")} title={t("edit.undo")} aria-keyshortcuts="Control+Z Meta+Z">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3L1.5 6.5 5 10M2 6.5h7.5a4 4 0 0 1 0 8H7" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
        </button>
        <button type="button" className="ctl icon" onClick={redo} disabled={!canRedo} aria-label={t("edit.redo")} title={t("edit.redo")} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M11 3l3.5 3.5L11 10M14 6.5H6.5a4 4 0 0 0 0 8H9" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
        </button>
        {mode === "canvas" && (
          <button type="button" className="ctl" onClick={align} title={t("canvas.alignHint")}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2 3h4v3H2zM10 3h4v3h-4zM2 10h4v3H2zM10 10h4v3h-4zM6 4.5h4M6 11.5h4" fill="none" stroke="currentColor" strokeWidth="1.3" />
            </svg>
            <span className="lbl">{t("canvas.align")}</span>
          </button>
        )}
        {narrow && mode === "canvas" && (
          <>
            <button type="button" className="ctl" popoverTarget="add-menu">{t("palette.add")}</button>
            <div id="add-menu" popover="auto" className="menu wide"><Palette onAdded={() => document.getElementById("add-menu")?.hidePopover()} /></div>
          </>
        )}
        {narrow && (
          <button type="button" className="ctl" aria-pressed={drawer} onClick={() => (drawer ? closeDrawer() : setManual(true))}>{t("insp.title")}</button>
        )}
        <span className="spacer" />
        <SimControls />
      </div>
      {!narrow && mode === "canvas" && <aside className="palette" aria-label={t("palette.title")}><Palette /></aside>}
      <div className="stage">
        <Notice />
        {mode === "canvas" ? <Canvas /> : <ListView />}
      </div>
      {showInspector && <Inspector onClose={narrow ? closeDrawer : undefined} />}
      <BottomPanel />
      <CatalogDialog />
    </div>
  );
}

export function TopologyView() {
  return (
    <ReactFlowProvider>
      <TopologyWorkspace />
    </ReactFlowProvider>
  );
}
