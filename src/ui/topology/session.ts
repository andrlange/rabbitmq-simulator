/**
 * App session: restores the last scenario (or a share link, or the first demo),
 * autosaves, and keeps the simulation in sync with the edited scenario.
 */
import { create } from "zustand";
import { CATALOG } from "../../data/catalog";
import { isAvailable } from "../../engine/features";
import type { Scenario } from "../../engine/scenario";
import type { Version } from "../../engine/version";
import { type StorageMode, loadCurrent, openStorage, saveCurrent } from "../../persistence/db";
import { decodeShare, isShareHash } from "../../persistence/share";
import { usePrefs } from "../prefs";
import { simSend } from "../simStore";
import { loadScenario, setVersion, useEditor } from "./editor";

export type Notice = { kind: "info" | "error"; key: string; params?: Record<string, string> } | null;

interface SessionState {
  ready: boolean;
  storage: StorageMode;
  notice: Notice;
  catalogOpen: boolean;
}

export const useSession = create<SessionState>(() => ({ ready: false, storage: "memory", notice: null, catalogOpen: false }));

export function setNotice(notice: Notice): void {
  useSession.setState({ notice });
}

export function openCatalog(open = true): void {
  useSession.setState({ catalogOpen: open });
}

/** Loads a scenario into the editor and aligns the selected RabbitMQ version with it. */
export function openScenario(s: Scenario, origin: string | null = null): void {
  if (usePrefs.getState().version !== s.rabbitmqVersion) usePrefs.getState().setVersion(s.rabbitmqVersion);
  loadScenario(s, origin);
}

export function loadDemo(id: string, autoplay = true): boolean {
  const entry = CATALOG.find((e) => e.id === id);
  const v: Version = usePrefs.getState().version;
  if (!entry?.build || entry.plannedFor !== undefined || !entry.requires.every((f) => isAvailable(f, v))) return false;
  loadScenario(entry.build(v), entry.id);
  if (autoplay) simSend({ type: "play" });
  return true;
}

function contentKey(s: Scenario): string {
  return JSON.stringify({ ...s, layout: null });
}

/** Loads the scenario from a `#s=` link and replaces the hash with the topology route. */
async function openShareLink(): Promise<boolean> {
  const r = await decodeShare(location.hash);
  history.replaceState(null, "", "#/topology");
  dispatchEvent(new HashChangeEvent("hashchange"));
  if (!r.ok) {
    setNotice({ kind: "error", key: "notice.shareBroken" });
    return false;
  }
  openScenario(r.scenario);
  setNotice({ kind: "info", key: "notice.sharedLoaded" });
  return true;
}

let started = false;

export async function startSession(): Promise<void> {
  if (started) return;
  started = true;

  // Simulation follows every content change (layout moves do not restart it).
  let lastKey = "";
  const syncSim = (s: Scenario): void => {
    const key = contentKey(s);
    if (key === lastKey) return;
    lastKey = key;
    simSend({ type: "load", scenario: s });
  };
  let saveTimer = 0;
  useEditor.subscribe((st, prev) => {
    if (st.scenario === prev.scenario) return;
    syncSim(st.scenario);
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => void saveCurrent(useEditor.getState().scenario).catch(() => undefined), 400);
  });
  usePrefs.subscribe((st, prev) => { if (st.version !== prev.version) setVersion(st.version); });

  const storage = await openStorage();
  useSession.setState({ storage });

  // A share link opened in a tab that already runs the app only changes the hash.
  addEventListener("hashchange", () => { if (isShareHash(location.hash)) void openShareLink(); });

  const shared = isShareHash(location.hash) && (await openShareLink());
  if (!shared) {
    const current = await loadCurrent().catch(() => null);
    if (current) openScenario(current);
    else loadDemo("work-queue", false);
  }
  syncSim(useEditor.getState().scenario);
  if (storage === "memory") setNotice({ kind: "info", key: "notice.memoryOnly" });
  useSession.setState({ ready: true });
}
