/**
 * Event trace, live metrics and problems: docked below the canvas (open or collapsed) or in a
 * large window on top, which fills the screen on phones.
 */
import { type KeyboardEvent, memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePrefs } from "../prefs";
import { announce } from "../announce";
import { openLog, useOverlays } from "../command/overlays";
import { IconChevron, IconEnlarge } from "../Icons";
import { simSend, useSim } from "../simStore";
import { type Selection, select, useEditor } from "./editor";
import { traceText, useFormat } from "./format";
import { PlayButton } from "./SimControls";
import { useProblems } from "./problems";
import type { TraceEvent } from "../../engine/simulation";

const TABS = ["trace", "metrics", "problems"] as const;
type Tab = (typeof TABS)[number];
/** Rows in the docked panel; the large window shows everything the store keeps. */
const TRACE_ROWS = 300;

/** Selects a node or connection; the large window closes so the selection is visible. */
function pick(sel: Selection): void {
  select(sel);
  openLog(false);
}

const TraceRow = memo(function TraceRow({ e, where }: { e: TraceEvent; where: string | null }) {
  const { t } = useTranslation();
  const f = useFormat();
  const time = f.time(e.time);
  return (
    <tr className={`t-${e.type}`}>
      <td>
        <button type="button" className="t-jump" title={t("trace.jumpTo", { time })} aria-label={t("trace.jumpTo", { time })}
          onClick={() => { simSend({ type: "seek", time: e.time }); announce(t("sim.jumped", { time })); }}>
          {time}
        </button>
      </td>
      <td>{e.messageId === null ? "" : `#${e.messageId}`}</td>
      <td>{where !== null && <span className="trace-site">{where}</span>}{traceText(t, e)}</td>
    </tr>
  );
});

function Trace({ filter, setFilter, limit }: { filter: string; setFilter: (f: string) => void; limit: number }) {
  const { t } = useTranslation();
  const trace = useSim((s) => s.trace);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const sites = useEditor((st) => st.scenario.sites);
  // With further clusters each event names its cluster.
  const where = (e: TraceEvent): string => (sites.length === 0 ? "" : e.site === undefined ? t("cluster.main") : (sites.find((x) => x.id === e.site)?.name ?? e.site));
  const rows = (filter === "" ? trace : trace.filter((e) => `#${e.messageId ?? ""} ${where(e)} ${traceText(t, e)}`.toLowerCase().includes(filter.toLowerCase()))).slice(-limit);

  useLayoutEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });

  return (
    <div className="trace-wrap">
      <div className="trace-tools">
        <label className="sr-only" htmlFor="trace-filter">{t("trace.filter")}</label>
        <input id="trace-filter" className="inp small" placeholder={t("trace.filter")} value={filter} onChange={(e) => setFilter(e.target.value)} />
        <span className="muted">{t("trace.count", { n: rows.length })}</span>
      </div>
      <div className="trace" ref={box} tabIndex={0} aria-label={t("tabs.trace")}
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}>
        {rows.length === 0 ? <p className="muted pad">{t("trace.empty")}</p> : (
          <table>
            <thead className="sr-only"><tr><th>{t("trace.time")}</th><th>{t("trace.message")}</th><th>{t("trace.event")}</th></tr></thead>
            <tbody>
              {rows.map((e) => <TraceRow key={e.seq} e={e} where={sites.length > 0 ? where(e) : null} />)}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function Metrics() {
  const { t } = useTranslation();
  const f = useFormat();
  const s = useEditor((st) => st.scenario);
  const snap = useSim((st) => st.snap);
  const rates = useSim((st) => st.rates);
  return (
    <div className="metrics">
      <table className="tbl compact">
        <caption>{t("list.queues")}</caption>
        <thead><tr>
          <th>{t("insp.name")}</th><th className="num">{t("metrics.ready")}</th><th className="num">{t("metrics.unacked")}</th>
          <th className="num">{t("metrics.inRate")}</th><th className="num">{t("metrics.outRate")}</th><th className="num">{t("metrics.enqueued")}</th>
          <th className="num">{t("metrics.acked")}</th><th className="num">{t("metrics.deadLettered")}</th><th className="num">{t("metrics.dropped")}</th>
        </tr></thead>
        <tbody>
          {s.topology.queues.map((q) => {
            const v = snap?.queues[q.id];
            const r = rates[q.id];
            return (
              <tr key={q.id}>
                <th scope="row"><button type="button" className="link mono" onClick={() => pick({ type: "node", id: q.id })}>{v?.name ?? q.name}</button></th>
                <td className="num">{f.num(v?.ready ?? 0)}</td><td className="num">{f.num(v?.unacked ?? 0)}</td>
                <td className="num">{f.rate(r?.in ?? 0)}</td><td className="num">{f.rate(r?.out ?? 0)}</td>
                <td className="num">{f.num(v?.enqueued ?? 0)}</td><td className="num">{f.num(v?.acked ?? 0)}</td>
                <td className="num">{f.num(v?.deadLettered ?? 0)}</td><td className="num">{f.num((v?.dropped ?? 0) + (v?.rejectedPublish ?? 0))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="field-hint">{t("metrics.note")}</p>
    </div>
  );
}

function isBinding(id: string): boolean {
  return useEditor.getState().scenario.topology.bindings.some((b) => b.id === id);
}

function Problems() {
  const { t } = useTranslation();
  const problems = useProblems();
  if (problems.length === 0) return <p className="muted pad">{t("problems.none")}</p>;
  return (
    <ul className="problem-list">
      {problems.map((p) => (
        <li key={`${p.target}:${p.text}`} className={p.level}>
          <span className="lvl">{t(`problems.level.${p.level}`)}</span>
          <button type="button" className="link" onClick={() => pick(isBinding(p.target) ? { type: "edge", id: `b:${p.target}` } : { type: "node", id: p.target })}>
            {p.text}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function BottomPanel() {
  const { t } = useTranslation();
  const open = usePrefs((s) => s.bottomOpen);
  const setOpen = usePrefs((s) => s.setBottomOpen);
  const large = useOverlays((s) => s.log);
  const [tab, setTab] = useState<Tab>("trace");
  // Kept here so the filter survives switching between the docked panel and the large window.
  const [filter, setFilter] = useState("");
  const problems = useProblems();
  const errors = problems.filter((p) => p.level === "error").length;
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ trace: null, metrics: null, problems: null });
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (large && !d.open) d.showModal();
    else if (!large && d.open) d.close();
  }, [large]);

  const onKey = (e: KeyboardEvent): void => {
    const i = TABS.indexOf(tab);
    const next = e.key === "ArrowRight" ? TABS[(i + 1) % TABS.length] : e.key === "ArrowLeft" ? TABS[(i + TABS.length - 1) % TABS.length] : undefined;
    if (next) { setTab(next); tabRefs.current[next]?.focus(); }
  };

  // Tabs and content exist once: in the docked panel or in the large window.
  const tabs = (
    <div role="tablist" aria-label={t("tabs.label")} onKeyDown={onKey}>
      {TABS.map((k) => (
        <button
          key={k} ref={(el) => { tabRefs.current[k] = el; }} type="button" role="tab" id={`tab-${k}`} aria-controls="bottom-panel"
          aria-selected={tab === k} tabIndex={tab === k ? 0 : -1} onClick={() => { setTab(k); if (!large) setOpen(true); }}
        >
          {t(`tabs.${k}`)}{k === "problems" && problems.length > 0 ? ` (${problems.length})` : ""}
          {k === "problems" && errors > 0 && <span className="tab-alert" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
  const body = (
    <div id="bottom-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="bottom-body">
      {tab === "trace" && <Trace filter={filter} setFilter={setFilter} limit={large ? Infinity : TRACE_ROWS} />}
      {tab === "metrics" && <Metrics />}
      {tab === "problems" && <Problems />}
    </div>
  );

  return (
    <section className={`bpanel${open ? "" : " closed"}`} aria-label={t("tabs.label")}>
      <div className="tabs">
        {!large && tabs}
        <span className="spacer" />
        <button type="button" className="ctl icon small" aria-haspopup="dialog" onClick={() => openLog()} aria-label={t("tabs.enlarge")} title={t("tabs.enlarge")}>
          <IconEnlarge />
        </button>
        <button type="button" className="ctl icon small" aria-expanded={open} aria-controls="bottom-panel" onClick={() => setOpen(!open)}
          aria-label={open ? t("tabs.collapse") : t("tabs.expand")} title={open ? t("tabs.collapse") : t("tabs.expand")}>
          <IconChevron to={open ? "down" : "up"} />
        </button>
      </div>
      {open && !large && body}
      <dialog ref={dialog} className="dialog log" aria-label={t("tabs.label")} onClose={() => openLog(false)}>
        {large && (
          <>
            <div className="tabs">
              {tabs}
              <span className="spacer" />
              <PlayButton />
              <button type="button" className="ctl icon" onClick={() => openLog(false)} aria-label={t("dialog.close")} title={t("dialog.close")}>×</button>
            </div>
            {body}
          </>
        )}
      </dialog>
    </section>
  );
}
