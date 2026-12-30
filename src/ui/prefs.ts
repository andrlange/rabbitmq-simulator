import { create } from "zustand";
import { persist } from "zustand/middleware";
import { type Version, LATEST_VERSION, isVersion } from "../engine/version";
import { type Language, detectLanguage, isLanguage } from "../i18n";
import { safeStorage } from "./storage";

export type Theme = "system" | "light" | "dark";
export type TopologyMode = "canvas" | "list";

interface PrefsState {
  version: Version;
  language: Language;
  theme: Theme;
  topologyMode: TopologyMode;
  bottomOpen: boolean;
  /** Side panels of the topology view (wide layouts; narrow ones use a menu and a drawer). */
  paletteOpen: boolean;
  inspectorOpen: boolean;
  /** Overview map on the canvas. */
  minimapOpen: boolean;
  setVersion: (v: Version) => void;
  setLanguage: (l: Language) => void;
  setTheme: (t: Theme) => void;
  setTopologyMode: (m: TopologyMode) => void;
  setBottomOpen: (open: boolean) => void;
  setPaletteOpen: (open: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
  setMinimapOpen: (open: boolean) => void;
}

/** User preferences, kept in localStorage (works under file:// as well). */
export const usePrefs = create<PrefsState>()(
  persist(
    (set) => ({
      version: LATEST_VERSION,
      language: detectLanguage(),
      theme: "system",
      topologyMode: "canvas",
      bottomOpen: true,
      paletteOpen: true,
      inspectorOpen: true,
      minimapOpen: true,
      setVersion: (version) => set({ version }),
      setLanguage: (language) => set({ language }),
      setTheme: (theme) => set({ theme }),
      setTopologyMode: (topologyMode) => set({ topologyMode }),
      setBottomOpen: (bottomOpen) => set({ bottomOpen }),
      setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
      setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
      setMinimapOpen: (minimapOpen) => set({ minimapOpen }),
    }),
    {
      name: "rmqsim.prefs",
      storage: safeStorage,
      version: 1,
      partialize: (s) => ({
        version: s.version, language: s.language, theme: s.theme, topologyMode: s.topologyMode, bottomOpen: s.bottomOpen,
        paletteOpen: s.paletteOpen, inspectorOpen: s.inspectorOpen, minimapOpen: s.minimapOpen,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Record<keyof PrefsState, unknown>>;
        return {
          ...current,
          ...(typeof p.version === "string" && isVersion(p.version) ? { version: p.version } : {}),
          ...(typeof p.language === "string" && isLanguage(p.language) ? { language: p.language } : {}),
          ...(p.theme === "system" || p.theme === "light" || p.theme === "dark" ? { theme: p.theme } : {}),
          ...(p.topologyMode === "canvas" || p.topologyMode === "list" ? { topologyMode: p.topologyMode } : {}),
          ...(typeof p.bottomOpen === "boolean" ? { bottomOpen: p.bottomOpen } : {}),
          ...(typeof p.paletteOpen === "boolean" ? { paletteOpen: p.paletteOpen } : {}),
          ...(typeof p.inspectorOpen === "boolean" ? { inspectorOpen: p.inspectorOpen } : {}),
          ...(typeof p.minimapOpen === "boolean" ? { minimapOpen: p.minimapOpen } : {}),
        };
      },
    },
  ),
);
