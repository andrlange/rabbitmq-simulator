/**
 * (i) button that opens a short explanation of a component or option.
 * Toggletip pattern: the button reports its state, the popover is a non-modal
 * dialog that closes on Escape, outside click or a second press. It lives in the
 * top layer (manual popover), so scroll containers and open menus do not clip it,
 * and stays a DOM child of the button's container, so menus treat it as their own.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

const GAP = 6;
const MARGIN = 8;

/** Info topics: each has `info.<topic>` (text) in every locale. */
export type InfoTopic = string;

export function InfoTip({ topic, title }: { topic: InfoTopic; title: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();

  // Place the popover below the button (above if there is no room), inside the viewport.
  const place = useCallback((p: HTMLDivElement | null) => {
    pop.current = p;
    if (!p) return;
    if (typeof p.showPopover === "function" && !p.matches(":popover-open")) p.showPopover();
    const b = button.current?.getBoundingClientRect();
    if (!b) return;
    const w = p.offsetWidth;
    const h = p.offsetHeight;
    const left = Math.min(Math.max(MARGIN, b.left + b.width / 2 - w / 2), window.innerWidth - w - MARGIN);
    const below = b.bottom + GAP;
    const top = below + h + MARGIN > window.innerHeight && b.top - GAP - h > MARGIN ? b.top - GAP - h : below;
    p.style.top = `${top}px`;
    p.style.left = `${left}px`;
    p.style.visibility = "visible";
    p.focus();
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: PointerEvent): void => {
      const target = e.target;
      if (target instanceof Node && (pop.current?.contains(target) || button.current?.contains(target))) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    const onScroll = (e: Event): void => {
      if (e.target instanceof Node && pop.current?.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onScroll);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onScroll);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="info-btn nodrag"
        aria-label={t("info.about", { name: title })}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M8 7v4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="8" cy="4.6" r="1" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <div ref={place} id={id} popover="manual" role="dialog" aria-labelledby={`${id}-t`} tabIndex={-1} className="info-pop">
          <h3 id={`${id}-t`}>{title}</h3>
          <p>{t(`info.${topic}`)}</p>
        </div>
      )}
    </>
  );
}
