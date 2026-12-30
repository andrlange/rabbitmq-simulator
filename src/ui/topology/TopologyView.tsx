import { ReactFlowProvider } from "@xyflow/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { isTyping } from "../command/overlays";
import { TrainingPanel } from "../training/TrainingPanel";
import { usePrefs } from "../prefs";
import { IconChevron } from "../Icons";
import { useSim } from "../simStore";
import { useMedia } from "../useMedia";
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

/** What remains of a collapsed side panel: a slim bar with its name that brings it back. */
function PanelStrip({ side, id, name, label, onExpand }: { side: "left" | "right"; id: string; name: string; label: string; onExpand: () => void }) {
  return (
    <aside className={`strip ${side}`} aria-label={name}>
      <button type="button" id={id} aria-expanded="false" title={label} onClick={onExpand}>
        <IconChevron to={side === "left" ? "right" : "left"} />
        <span>{name}</span>
      </button>
    </aside>
  );
}

/** Collapsing swaps the toggle button for its counterpart with the same id: keep the focus on it. */
function keepFocus(id: string): void {
  requestAnimationFrame(() => document.getElementById(id)?.focus());
}

function togglePalette(open: boolean): void {
  usePrefs.getState().setPaletteOpen(open);
  keepFocus("palette-toggle");
}

function toggleInspector(open: boolean): void {
  usePrefs.getState().setInspectorOpen(open);
  keepFocus("inspector-toggle");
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
  const paletteOpen = usePrefs((s) => s.paletteOpen);
  const inspectorOpen = usePrefs((s) => s.inspectorOpen);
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
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const showInspector = narrow ? drawer : inspectorOpen;
  return (
    <div className={`topo${narrow ? " narrow" : ""}${showInspector && narrow ? " drawer-open" : ""}${mode === "list" ? " mode-list" : ""}${paletteOpen ? "" : " pal-closed"}${inspectorOpen ? "" : " insp-closed"}`}>
      <h1 className="sr-only">RabbitMQ Simulator: {t("nav.topology")}</h1>
      <div className="stagebar">
        <button type="button" className="ctl primary" onClick={() => openCatalog()}>{t("catalog.open")}</button>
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
      {!narrow && mode === "canvas" && (paletteOpen
        ? <aside className="palette" aria-label={t("palette.title")}><Palette onCollapse={() => togglePalette(false)} /></aside>
        : <PanelStrip side="left" id="palette-toggle" name={t("palette.title")} label={t("palette.expand")} onExpand={() => togglePalette(true)} />)}
      <div className="stage">
        <Notice />
        <TrainingPanel />
        {mode === "canvas" ? <Canvas /> : <ListView />}
      </div>
      {showInspector && <Inspector onClose={narrow ? closeDrawer : undefined} onCollapse={narrow ? undefined : () => toggleInspector(false)} />}
      {!narrow && !inspectorOpen && (
        <PanelStrip side="right" id="inspector-toggle" name={t("insp.title")} label={t("insp.expand")} onExpand={() => toggleInspector(true)} />
      )}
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
