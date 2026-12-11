/** Event trace, live metrics and problems below the canvas. */
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePrefs } from "../prefs";
import { announce } from "../announce";
import { simSend, useSim } from "../simStore";
import { select, useEditor } from "./editor";
import { traceText, useFormat } from "./format";
import { useProblems } from "./problems";
import type { TraceEvent } from "../../engine/simulation";

const TABS = ["trace", "metrics", "problems"] as const;
type Tab = (typeof TABS)[number];
const TRACE_ROWS = 300;

function Trace() {
  const { t } = useTranslation();
  const f = useFormat();
  const trace = useSim((s) => s.trace);
  const [filter, setFilter] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const sites = useEditor((st) => st.scenario.sites);
  // With further clusters each event names its cluster.
  const where = (e: TraceEvent): string => (sites.length === 0 ? "" : e.site === undefined ? t("cluster.main") : (sites.find((x) => x.id === e.site)?.name ?? e.site));
  const rows = (filter === "" ? trace : trace.filter((e) => `#${e.messageId ?? ""} ${where(e)} ${traceText(t, e)}`.toLowerCase().includes(filter.toLowerCase()))).slice(-TRACE_ROWS);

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
              {rows.map((e) => (
                <tr key={e.seq} className={`t-${e.type}`}>
                  <td>
                    <button type="button" className="t-jump" title={t("trace.jumpTo", { time: f.time(e.time) })} aria-label={t("trace.jumpTo", { time: f.time(e.time) })}
                      onClick={() => { simSend({ type: "seek", time: e.time }); announce(t("sim.jumped", { time: f.time(e.time) })); }}>
                      {f.time(e.time)}
                    </button>
                  </td>
                  <td>{e.messageId === null ? "" : `#${e.messageId}`}</td>
                  <td>{sites.length > 0 && <span className="trace-site">{where(e)}</span>}{traceText(t, e)}</td>
                </tr>
              ))}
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
                <th scope="row"><button type="button" className="link mono" onClick={() => select({ type: "node", id: q.id })}>{v?.name ?? q.name}</button></th>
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
          <button type="button" className="link" onClick={() => select(isBinding(p.target) ? { type: "edge", id: `b:${p.target}` } : { type: "node", id: p.target })}>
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
  const [tab, setTab] = useState<Tab>("trace");
  const problems = useProblems();
  const errors = problems.filter((p) => p.level === "error").length;
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ trace: null, metrics: null, problems: null });

  const onKey = (e: KeyboardEvent): void => {
    const i = TABS.indexOf(tab);
    const next = e.key === "ArrowRight" ? TABS[(i + 1) % TABS.length] : e.key === "ArrowLeft" ? TABS[(i + TABS.length - 1) % TABS.length] : undefined;
    if (next) { setTab(next); tabRefs.current[next]?.focus(); }
  };

  return (
    <section className={`bpanel${open ? "" : " closed"}`} aria-label={t("tabs.label")}>
      <div className="tabs">
        <div role="tablist" aria-label={t("tabs.label")} onKeyDown={onKey}>
          {TABS.map((k) => (
            <button
              key={k} ref={(el) => { tabRefs.current[k] = el; }} type="button" role="tab" id={`tab-${k}`} aria-controls="bottom-panel"
              aria-selected={tab === k} tabIndex={tab === k ? 0 : -1} onClick={() => { setTab(k); setOpen(true); }}
            >
              {t(`tabs.${k}`)}{k === "problems" && problems.length > 0 ? ` (${problems.length})` : ""}
              {k === "problems" && errors > 0 && <span className="tab-alert" aria-hidden="true" />}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <button type="button" className="ctl icon small" aria-expanded={open} aria-controls="bottom-panel" onClick={() => setOpen(!open)}
          aria-label={open ? t("tabs.collapse") : t("tabs.expand")} title={open ? t("tabs.collapse") : t("tabs.expand")}>
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d={open ? "M3 5l4 4 4-4" : "M3 9l4-4 4 4"} fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
        </button>
      </div>
      {open && (
        <div id="bottom-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="bottom-body">
          {tab === "trace" && <Trace />}
          {tab === "metrics" && <Metrics />}
          {tab === "problems" && <Problems />}
        </div>
      )}
    </section>
  );
}
