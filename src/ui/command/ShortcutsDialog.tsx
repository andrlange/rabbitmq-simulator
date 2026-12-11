/** Keyboard shortcut overview ("?" or the command palette). */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { modKey, openShortcuts, useOverlays } from "./overlays";

export function ShortcutsDialog() {
  const { t } = useTranslation();
  const open = useOverlays((s) => s.shortcuts);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  const mod = modKey();
  const groups: Array<[string, Array<[string, string]>]> = [
    ["shortcuts.general", [
      [`${mod}+K`, t("shortcuts.palette")],
      ["?", t("shortcuts.overview")],
      ["Esc", t("shortcuts.close")],
    ]],
    ["shortcuts.editing", [
      [`${mod}+Z`, t("edit.undo")],
      [`${mod}+Shift+Z, ${mod}+Y`, t("edit.redo")],
      ["Tab", t("shortcuts.focusNodes")],
      ["Enter", t("shortcuts.selectNode")],
      [t("shortcuts.arrows"), t("shortcuts.moveNode")],
      [t("shortcuts.modClick", { mod }), t("shortcuts.addToSelection")],
      [t("shortcuts.shiftDrag"), t("shortcuts.selectArea")],
      ["Delete, Backspace", t("shortcuts.delete")],
    ]],
    ["shortcuts.slides", [
      ["→, PageDown, Space", t("shortcuts.nextSlide")],
      ["←, PageUp", t("shortcuts.previousSlide")],
      ["Home, End", t("shortcuts.firstLast")],
      ["N", t("shortcuts.notes")],
      ["F", t("shortcuts.fullscreen")],
      ["Esc", t("shortcuts.exitSlides")],
    ]],
  ];
  return (
    <dialog ref={ref} className="dialog share" aria-labelledby="shortcuts-title" onClose={() => openShortcuts(false)}>
      <div className="dialog-head">
        <h2 id="shortcuts-title">{t("shortcuts.title")}</h2>
        <button type="button" className="ctl icon small" onClick={() => openShortcuts(false)} aria-label={t("dialog.close")}>×</button>
      </div>
      <div className="dialog-scroll">
        {groups.map(([title, rows]) => (
          <table key={title} className="tbl shortcuts">
            <caption>{t(title)}</caption>
            <thead><tr><th scope="col">{t("shortcuts.keys")}</th><th scope="col">{t("shortcuts.action")}</th></tr></thead>
            <tbody>
              {rows.map(([keys, action]) => (
                <tr key={`${keys}-${action}`}><td><kbd>{keys}</kbd></td><td>{action}</td></tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    </dialog>
  );
}
