/**
 * Streams at a glance: every stream and super stream of the scenario with its log band, offsets,
 * retention and the position of every consumer. Tables carry every figure; the band repeats them.
 */
import { useTranslation } from "react-i18next";
import type { QueueSpec } from "../../engine/scenario";
import type { StreamView } from "../../engine/simulation";
import { useSim } from "../simStore";
import { SimControls } from "../topology/SimControls";
import { useEditor } from "../topology/editor";
import { useFormat } from "../topology/format";
import { LogBand } from "../topology/nodes";
import { openCatalog } from "../topology/session";

function Partition({ st, label, names }: { st: StreamView; label: string | null; names: Map<string, string> }) {
  const { t } = useTranslation();
  const f = useFormat();
  const cursors = Object.entries(st.cursors);
  const stored = Object.entries(st.stored);
  return (
    <div className="sv-part">
      {label !== null && <h3 className="mono">{label}</h3>}
      <LogBand st={st} consumers={names} />
      <dl className="sv-facts">
        <div><dt>{t("streams.first")}</dt><dd className="mono">{f.num(st.first)}</dd></div>
        <div><dt>{t("streams.next")}</dt><dd className="mono">{f.num(st.next)}</dd></div>
        <div><dt>{t("streams.messages")}</dt><dd>{f.num(st.messages)}</dd></div>
        <div><dt>{t("streams.size")}</dt><dd>{f.bytes(st.bytes)}</dd></div>
        <div><dt>{t("streams.chunks")}</dt><dd>{f.num(st.chunks)}</dd></div>
        <div><dt>{t("streams.segments")}</dt><dd>{f.num(st.segments.length)}</dd></div>
      </dl>
      {cursors.length + stored.length > 0 && (
        <table className="tbl">
          <thead>
            <tr><th scope="col">{t("list.consumers")}</th><th scope="col" className="num">{t("streams.cursor")}</th><th scope="col" className="num">{t("streams.lag")}</th></tr>
          </thead>
          <tbody>
            {cursors.map(([id, at]) => (
              <tr key={id}><th scope="row">{names.get(id) ?? id}</th><td className="num mono">{f.num(at)}</td><td className="num">{f.num(Math.max(0, st.next - at))}</td></tr>
            ))}
            {stored.map(([name, at]) => (
              <tr key={`stored-${name}`}><th scope="row">{t("streams.storedFor", { name })}</th><td className="num mono">{f.num(at)}</td><td className="num">{f.num(Math.max(0, st.next - at - 1))}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function StreamCard({ q, names }: { q: QueueSpec; names: Map<string, string> }) {
  const { t } = useTranslation();
  const f = useFormat();
  const view = useSim((s) => s.snap?.queues[q.id]);
  const streams = view?.streams ?? [];
  const retention = [
    q.maxLengthBytes !== null ? `x-max-length-bytes ${f.bytes(q.maxLengthBytes)}` : null,
    q.maxAge !== null ? `x-max-age ${q.maxAge}` : null,
    q.maxSegmentSizeBytes !== null ? `x-stream-max-segment-size-bytes ${f.bytes(q.maxSegmentSizeBytes)}` : null,
  ].filter((x) => x !== null);
  const superStream = q.type === "super-stream";
  return (
    <section className="sv-stream" aria-labelledby={`sv-${q.id}`}>
      <h2 id={`sv-${q.id}`}><span className="mono">{q.name}</span> <span className="n-tag">{superStream ? t("queueType.super-stream") : q.type}</span></h2>
      <p className="field-hint">{retention.length > 0 ? <span className="mono">{retention.join(", ")}</span> : t("streams.noRetention")}</p>
      {streams.length === 0
        ? <p>{t("streams.notRunning")}</p>
        : streams.map((st, i) => <Partition key={st.name} st={st} label={superStream ? (q.partitions[i] ?? st.name) : null} names={names} />)}
    </section>
  );
}

export function StreamsView() {
  const { t } = useTranslation();
  const queues = useEditor((s) => s.scenario.topology.queues);
  const consumers = useEditor((s) => s.scenario.clients.consumers);
  const names = new Map(consumers.map((c) => [c.id, c.name]));
  const streams = queues.filter((q) => q.type === "stream" || q.type === "super-stream");
  return (
    <div className="page sv">
      <div className="page-head">
        <h1>{t("streams.title")}</h1>
        <p>{t("streams.subtitle")}</p>
      </div>
      {streams.length === 0 ? (
        <div className="empty">
          <p>{t("streams.empty")}</p>
          <button type="button" className="ctl" onClick={() => { location.hash = "#/topology"; openCatalog(); }}>{t("catalog.title")}</button>
        </div>
      ) : (
        <>
          <div className="cl-toolbar"><SimControls /></div>
          {streams.map((q) => <StreamCard key={q.id} q={q} names={names} />)}
        </>
      )}
    </div>
  );
}
