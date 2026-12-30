/**
 * Command palette (Ctrl/⌘+K): every navigation, simulation, editing, file and demo action in one
 * filterable list. Combobox pattern: focus stays in the input, arrows move the active option.
 */
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CATALOG, catalogText } from "../../data/catalog";
import { TRAINING } from "../../data/training";
import { startTask } from "../training/session";
import { toCommands } from "../../engine/commands";
import { toDefinitions } from "../../engine/definitions";
import { emptyScenario } from "../../engine/scenario";
import { downloadJson, downloadText, slug } from "../../persistence/files";
import { announce } from "../announce";
import { usePrefs } from "../prefs";
import { simSend, useSim } from "../simStore";
import { addNode, align, redo, removeSelection, selectAll, undo, useEditor } from "../topology/editor";
import { gateReason } from "../topology/gate";
import { PALETTE_GATES, PALETTE_ITEMS } from "../topology/Palette";
import { loadDemo, openCatalog, openScenario } from "../topology/session";
import { ROUTES } from "../useHashRoute";
import { modKey, openAbout, openLog, openPalette, openShortcuts, useOverlays } from "./overlays";

interface Command {
  id: string;
  group: string;
  label: string;
  /** Extra words that match the filter. */
  keywords?: string;
  shortcut?: string;
  disabled?: string | null;
  run: () => void;
}

const THEMES = { system: "light", light: "dark", dark: "system" } as const;

/** Lower case without accents, so "francais" finds "français". */
function fold(s: string): string {
  return s.normalize("NFD").replaceAll(/\p{Diacritic}/gu, "").toLowerCase();
}

function go(route: string): void {
  location.hash = `#/${route}`;
}

/** Places a new node to the right of everything on the canvas. */
function freeSpot(): { x: number; y: number } {
  const points = Object.values(useEditor.getState().scenario.layout);
  if (points.length === 0) return { x: 80, y: 80 };
  return { x: Math.max(...points.map((p) => p.x)) + 220, y: Math.min(...points.map((p) => p.y)) };
}

function useCommands(): Command[] {
  const { t } = useTranslation();
  const language = usePrefs((s) => s.language);
  const version = usePrefs((s) => s.version);
  const theme = usePrefs((s) => s.theme);
  const paletteOpen = usePrefs((s) => s.paletteOpen);
  const inspectorOpen = usePrefs((s) => s.inspectorOpen);
  const minimapOpen = usePrefs((s) => s.minimapOpen);
  const running = useSim((s) => s.snap?.running ?? false);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const hasSelection = useEditor((s) => s.selection !== null && s.selection.type !== "message");
  const mod = modKey();
  return useMemo(() => {
    const current = () => useEditor.getState().scenario;
    const cmds: Command[] = [];
    const nav = t("cmd.group.navigate");
    for (const r of ROUTES) cmds.push({ id: `go.${r}`, group: nav, label: t("cmd.goTo", { place: t(`nav.${r}`) }), run: () => go(r) });

    const sim = t("cmd.group.simulation");
    cmds.push(
      { id: "sim.toggle", group: sim, label: running ? t("sim.pause") : t("sim.play"), run: () => { simSend({ type: running ? "pause" : "play" }); announce(running ? t("sim.paused") : t("sim.running")); } },
      { id: "sim.step", group: sim, label: t("sim.step"), run: () => simSend({ type: "step" }) },
      { id: "sim.reset", group: sim, label: t("sim.reset"), run: () => { simSend({ type: "reset" }); announce(t("sim.wasReset")); } },
    );

    const edit = t("cmd.group.edit");
    for (const item of PALETTE_ITEMS) {
      const gate = PALETTE_GATES[item.key];
      cmds.push({
        id: `add.${item.key}`, group: edit, label: t("cmd.add", { kind: t(`palette.item.${item.key}`) }), keywords: "new add",
        disabled: gate !== undefined ? gateReason(t, gate, version) : null,
        run: () => {
          addNode(item.kind, freeSpot(), item.queueType);
          go("topology");
          announce(t("announce.added", { kind: t(`palette.item.${item.key}`) }));
        },
      });
    }
    cmds.push(
      { id: "edit.undo", group: edit, label: t("edit.undo"), shortcut: `${mod}+Z`, disabled: canUndo ? null : t("cmd.nothing"), run: undo },
      { id: "edit.redo", group: edit, label: t("edit.redo"), shortcut: `${mod}+Shift+Z`, disabled: canRedo ? null : t("cmd.nothing"), run: redo },
      { id: "edit.selectAll", group: edit, label: t("cmd.selectAll"), run: () => { selectAll(); go("topology"); } },
      { id: "edit.delete", group: edit, label: t("cmd.deleteSelection"), shortcut: "Delete", disabled: hasSelection ? null : t("cmd.nothing"), run: () => { removeSelection(); announce(t("announce.deleted")); } },
      { id: "edit.align", group: edit, label: t("canvas.align"), run: () => { go("topology"); usePrefs.getState().setTopologyMode("canvas"); align(); } },
    );

    const file = t("cmd.group.file");
    cmds.push(
      { id: "file.new", group: file, label: t("file.new"), run: () => { openScenario({ ...emptyScenario(version), name: t("scenario.untitled") }); go("topology"); announce(t("announce.newScenario")); } },
      { id: "file.demos", group: file, label: t("catalog.title"), run: () => { go("topology"); openCatalog(); } },
      { id: "file.export", group: file, label: t("file.exportScenario"), run: () => downloadJson(`${slug(current().name)}.rmqsim.json`, current()) },
      { id: "file.definitions", group: file, label: t("file.exportDefinitions"), run: () => downloadJson(`${slug(current().name)}.definitions.json`, toDefinitions(current())) },
      { id: "file.commands", group: file, label: t("file.exportCommands"), run: () => downloadText(`${slug(current().name)}.commands.sh`, toCommands(current()), "text/x-shellscript") },
    );

    const view = t("cmd.group.view");
    cmds.push(
      { id: "view.canvas", group: view, label: t("cmd.showCanvas"), run: () => { usePrefs.getState().setTopologyMode("canvas"); go("topology"); } },
      { id: "view.list", group: view, label: t("cmd.showList"), run: () => { usePrefs.getState().setTopologyMode("list"); go("topology"); } },
      { id: "view.log", group: view, label: t("cmd.openLog"), keywords: "trace metrics problems popup", run: () => { go("topology"); openLog(); } },
      { id: "view.palette", group: view, label: paletteOpen ? t("palette.collapse") : t("palette.expand"), run: () => { usePrefs.getState().setPaletteOpen(!paletteOpen); go("topology"); } },
      { id: "view.inspector", group: view, label: inspectorOpen ? t("insp.collapse") : t("insp.expand"), run: () => { usePrefs.getState().setInspectorOpen(!inspectorOpen); go("topology"); } },
      { id: "view.minimap", group: view, label: minimapOpen ? t("flow.minimapHide") : t("flow.minimapShow"), run: () => { usePrefs.getState().setMinimapOpen(!minimapOpen); go("topology"); } },
      { id: "view.theme", group: view, label: t("cmd.theme", { theme: t(`theme.${THEMES[theme]}`) }), run: () => usePrefs.getState().setTheme(THEMES[theme]) },
      { id: "view.shortcuts", group: view, label: t("shortcuts.title"), shortcut: "?", run: () => openShortcuts() },
      { id: "view.about", group: view, label: t("about.title"), keywords: "about version licence license github docs", run: () => openAbout() },
    );

    const demos = t("cmd.group.demos");
    for (const e of CATALOG) {
      if (e.plannedFor !== undefined) continue;
      const gate = e.requires.map((f) => gateReason(t, f, version)).find((r) => r !== null) ?? null;
      cmds.push({
        id: `demo.${e.id}`, group: demos, label: t("cmd.demo", { name: catalogText(e.title, language) }), keywords: e.area, disabled: gate,
        run: () => { if (loadDemo(e.id)) { go("topology"); announce(t("announce.demoLoaded", { name: catalogText(e.title, language) })); } },
      });
    }
    const training = t("train.title");
    for (const task of TRAINING) {
      const gate = task.requires.map((f) => gateReason(t, f, version)).find((r) => r !== null) ?? null;
      cmds.push({ id: `train.${task.id}`, group: training, label: t("train.task", { title: catalogText(task.title, language) }), keywords: "exercise task training", disabled: gate, run: () => startTask(task.id) });
    }
    return cmds;
  }, [t, language, version, theme, running, canUndo, canRedo, hasSelection, mod, paletteOpen, inspectorOpen, minimapOpen]);
}

function run(c: Command): void {
  openPalette(false);
  c.run();
}

export function CommandPalette() {
  const { t } = useTranslation();
  const open = useOverlays((s) => s.palette);
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const commands = useCommands();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { setQuery(""); setActive(0); d.showModal(); input.current?.focus(); }
    else if (!open && d.open) d.close();
  }, [open]);

  const shown = useMemo(() => {
    const words = fold(query).split(/\s+/).filter((w) => w !== "");
    return commands.filter((c) => {
      const hay = fold(`${c.label} ${c.group} ${c.keywords ?? ""}`);
      return words.every((w) => hay.includes(w));
    });
  }, [commands, query]);
  const enabled = shown.filter((c) => !c.disabled);
  const current = enabled[Math.min(active, enabled.length - 1)];

  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => (i + 1) % Math.max(1, enabled.length)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => (i - 1 + enabled.length) % Math.max(1, enabled.length)); }
    else if (e.key === "Home" && e.ctrlKey) { e.preventDefault(); setActive(0); }
    else if (e.key === "Enter" && current) { e.preventDefault(); run(current); }
  };

  useEffect(() => {
    if (current) document.getElementById(`${listId}-${current.id}`)?.scrollIntoView({ block: "nearest" });
  }, [current, listId]);

  const groups = [...new Set(shown.map((c) => c.group))];
  return (
    <dialog ref={ref} className="dialog cmdk" aria-label={t("cmd.title")} onClose={() => openPalette(false)}>
      <input
        ref={input} className="inp cmdk-input" type="text" role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={current ? `${listId}-${current.id}` : undefined} aria-label={t("cmd.title")} placeholder={t("cmd.placeholder")}
        value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKey}
      />
      <div className="dialog-scroll">
        <ul id={listId} role="listbox" aria-label={t("cmd.title")} className="cmdk-list">
          {groups.map((g) => (
            <li key={g} role="presentation">
              <div className="cmdk-group" aria-hidden="true">{g}</div>
              <ul role="group" aria-label={g}>
                {shown.filter((c) => c.group === g).map((c) => (
                  <li
                    key={c.id} id={`${listId}-${c.id}`} role="option" aria-selected={current?.id === c.id} aria-disabled={c.disabled ? true : undefined}
                    className={`cmdk-item${current?.id === c.id ? " active" : ""}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => { if (!c.disabled) run(c); }}
                  >
                    <span>{c.label}</span>
                    {c.disabled ? <span className="cmdk-note">{c.disabled}</span> : c.shortcut !== undefined && <kbd>{c.shortcut}</kbd>}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        {shown.length === 0 && <p className="field-hint">{t("cmd.none")}</p>}
      </div>
      <p className="cmdk-help field-hint">{t("cmd.help")}</p>
    </dialog>
  );
}
