/** Open state of the app-wide overlays: command palette and keyboard shortcut overview. */
import { create } from "zustand";

interface Overlays {
  palette: boolean;
  shortcuts: boolean;
}

export const useOverlays = create<Overlays>(() => ({ palette: false, shortcuts: false }));

export function openPalette(open = true): void {
  useOverlays.setState({ palette: open });
}

export function openShortcuts(open = true): void {
  useOverlays.setState({ shortcuts: open, palette: false });
}

/** True while the user types into a form control (single-key shortcuts stay off). */
export function isTyping(el: EventTarget | null): boolean {
  return el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

/** "⌘" on Apple platforms, "Ctrl" elsewhere. */
export function modKey(): string {
  return /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl";
}
