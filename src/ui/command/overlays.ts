/** Open state of the overlays: command palette, keyboard shortcut overview, About and the large event log. */
import { create } from "zustand";

interface Overlays {
  palette: boolean;
  shortcuts: boolean;
  about: boolean;
  /** Trace, metrics and problems in a large window instead of the docked panel. */
  log: boolean;
}

export const useOverlays = create<Overlays>(() => ({ palette: false, shortcuts: false, about: false, log: false }));

export function openPalette(open = true): void {
  useOverlays.setState({ palette: open });
}

export function openShortcuts(open = true): void {
  useOverlays.setState({ shortcuts: open, palette: false });
}

export function openAbout(open = true): void {
  useOverlays.setState({ about: open, palette: false });
}

export function openLog(open = true): void {
  useOverlays.setState({ log: open });
}

/** True while the user types into a form control (single-key shortcuts stay off). */
export function isTyping(el: EventTarget | null): boolean {
  return el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

/** "⌘" on Apple platforms, "Ctrl" elsewhere. */
export function modKey(): string {
  return /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl";
}
