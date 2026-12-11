/** Canvas nodes. Each node reads its own spec and live numbers from the stores. */
import { Handle, type Node, type NodeProps, Position } from "@xyflow/react";
import { useTranslation } from "react-i18next";
import type { ExchangeType } from "../../engine/model";
import { type NodeKind, type QueueSpec, siteOf } from "../../engine/scenario";
import type { StreamView } from "../../engine/simulation";
import { simSend, useSim } from "../simStore";
import { useEditor } from "./editor";
import { useFormat } from "./format";
import { useNodeProblems } from "./problems";

export type TopoNode = Node<Record<string, never>, NodeKind>;

const VISIBLE_CAPSULES = 14;

function ProblemMarker({ id }: { id: string }) {
  const { t } = useTranslation();
  const p = useNodeProblems(id);
  if (p.errors + p.warnings + p.hints === 0) return null;
  const level = p.errors > 0 ? "error" : p.warnings > 0 ? "warning" : "hint";
  const n = p.errors + p.warnings + p.hints;
  return (
    <span className={`n-problem ${level}`} title={t(`problems.${level}`, { n })}>
      <span aria-hidden="true">{level === "hint" ? "i" : "!"}</span>
      <span className="sr-only">{t(`problems.${level}`, { n })}</span>
    </span>
  );
}

function ExchangeGlyph({ type }: { type: ExchangeType }) {
  const common = { width: 22, height: 22, viewBox: "0 0 22 22", fill: "none", stroke: "currentColor", strokeWidth: 1.8, "aria-hidden": true } as const;
  switch (type) {
    case "direct":
      return <svg {...common}><path d="M4 11h13M13 7l4 4-4 4" /></svg>;
    case "fanout":
      return <svg {...common}><path d="M4 11h6M10 11l7-6M10 11h7M10 11l7 6" /></svg>;
    case "topic":
      return <svg {...common}><path d="M8 4l-2 14M16 4l-2 14M4 8.5h14M3.5 13.5h14" /></svg>;
    case "headers":
      return <svg {...common}><path d="M8 4c-2 0-2 2-2 4s-2 3-2 3 2 1 2 3 0 4 2 4M14 4c2 0 2 2 2 4s2 3 2 3-2 1-2 3 0 4-2 4" /></svg>;
    default:
      return null;
  }
}

export function ExchangeNode({ id, selected }: NodeProps<TopoNode>) {
  const { t } = useTranslation();
  const x = useEditor((s) => s.scenario.topology.exchanges.find((e) => e.id === id));
  if (!x) return null;
  return (
    <div className={`n n-exchange${selected ? " sel" : ""}`}>
      <div className="diamond-wrap">
        <Handle type="target" position={Position.Left} />
        <div className="diamond"><span><ExchangeGlyph type={x.type} /></span></div>
        <Handle type="source" position={Position.Right} />
        <ProblemMarker id={id} />
      </div>
      <div className="n-label">
        <span className="n-name">{x.name || "—"}</span>
        <span className="n-sub">{x.type}{x.internal ? `, ${t("exchange.internal")}` : ""}</span>
      </div>
    </div>
  );
}

/** Cursors at the same visible position share one marker. */
function groupCursors(cursors: Array<[string, number]>, start: number): Array<{ at: number; ids: string[] }> {
  const out: Array<{ at: number; ids: string[] }> = [];
  for (const [id, at] of cursors) {
    const shown = Math.max(at, start - 1);
    const g = out.find((x) => Math.max(x.at, start - 1) === shown);
    if (g) g.ids.push(id);
    else out.push({ at, ids: [id] });
  }
  return out;
}

/** Offsets shown on a log band. */
const BAND_WINDOW = 24;

/**
 * A stream as a log band: one tick per offset (newest on the right), segment starts as
 * dividers, the retention boundary on the left and a marker per consumer cursor.
 */
export function LogBand({ st, label, consumers }: { st: StreamView | undefined; label?: string; consumers: Map<string, string> }) {
  // Cursor markers carry the consumer's position in the scenario, so one consumer keeps one number.
  const order = new Map([...consumers.keys()].map((id, i) => [id, i + 1]));
  const { t } = useTranslation();
  const f = useFormat();
  const next = st?.next ?? 0;
  const first = st?.first ?? 0;
  const start = Math.max(first, next - BAND_WINDOW);
  const segs = new Set(st?.segments ?? []);
  const cells = Array.from({ length: BAND_WINDOW }, (_, i) => start + i);
  const pos = (offset: number): number => (Math.min(Math.max(offset - start, 0), BAND_WINDOW) / BAND_WINDOW) * 100;
  const cursors = Object.entries(st?.cursors ?? {});
  const summary = t("stream.bandSummary", { first: f.num(first), next: f.num(next), segments: f.num(st?.segments.length ?? 0) });
  return (
    <div className="s-wrap">
      {label !== undefined && <span className="s-part mono">{label}</span>}
      <div className="s-band" role="img" aria-label={summary} title={summary}>
        {first > 0 && start === first && <span className="s-boundary" />}
        {cells.map((o) => (
          <span key={o} className={`s-cell${o < next ? " on" : ""}${segs.has(o) && o > start ? " seg" : ""}`} />
        ))}
      </div>
      {cursors.length > 0 && (
        <div className="s-cursors">
          {groupCursors(cursors, start).map(({ at, ids }) => {
            const text = ids.map((cid) => t("insp.cursorAt", { name: consumers.get(cid) ?? cid, offset: f.num(at) })).join(", ");
            return (
              <span key={ids.join("|")} className={`s-cursor${at < start ? " behind" : ""}`} style={{ left: `${pos(at)}%` }} title={text}>
                <span aria-hidden="true">{ids.map((cid) => order.get(cid) ?? "?").join(",")}</span>
                <span className="sr-only">{text}</span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StreamNode({ id, q, selected }: { id: string; q: QueueSpec; selected: boolean }) {
  const { t } = useTranslation();
  const f = useFormat();
  const view = useSim((s) => s.snap?.queues[id]);
  const consumers = useEditor((s) => s.scenario.clients.consumers);
  const names = new Map(consumers.map((c) => [c.id, c.name]));
  const superStream = q.type === "super-stream";
  const streams = view?.streams ?? [];
  const badges: string[] = [];
  if (q.maxLengthBytes !== null) badges.push(`max ${f.bytes(q.maxLengthBytes)}`);
  if (q.maxAge !== null) badges.push(`age ${q.maxAge}`);
  if (q.maxSegmentSizeBytes !== null) badges.push(`seg ${f.bytes(q.maxSegmentSizeBytes)}`);
  const total = streams.reduce((n, st) => n + st.messages, 0);
  return (
    <div className={`n n-queue n-stream ${q.type}${selected ? " sel" : ""}`}>
      <div className="n-head">
        <span className="n-name">{q.name || "—"}</span>
        <span className="n-tag">{superStream ? t("queueType.super-stream") : q.type}</span>
      </div>
      <div className="s-body">
        <Handle type="target" position={Position.Left} />
        {superStream
          ? q.partitions.map((key, i) => <LogBand key={key} st={streams[i]} label={key} consumers={names} />)
          : <LogBand st={streams[0]} consumers={names} />}
        <Handle type="source" position={Position.Right} />
      </div>
      <div className="n-stats">
        <span>{t("stream.messagesN", { count: total, n: f.num(total) })}</span>
        {!superStream && streams[0] && <span className="mono">{f.num(streams[0].first)}–{f.num(Math.max(streams[0].next - 1, 0))}</span>}
        <span>{t("queue.unackedN", { n: f.num(view?.unacked ?? 0) })}</span>
      </div>
      {badges.length > 0 && <div className="n-badges">{badges.map((b) => <span key={b}>{b}</span>)}</div>}
      <QueuePlace id={id} />
      <ProblemMarker id={id} />
    </div>
  );
}

/** Cluster placement of a queue: leader node and term, or why it is unavailable. */
function QueuePlace({ id }: { id: string }) {
  const { t } = useTranslation();
  // Select the stable snapshot object; a filtered array would be new on every call.
  const site = useEditor((s) => siteOf(s.scenario, id));
  const cluster = useSim((s) => (site === null ? s.snap?.cluster : s.snap?.sites[site]?.cluster) ?? null);
  const sets = cluster?.replicas.filter((r) => r.queueId === id) ?? [];
  const nodes = cluster?.nodes;
  const r = sets[0];
  if (!r || !nodes) return null;
  const name = nodes.find((n) => n.id === r.leader)?.name ?? "";
  const text = r.electing ? t("cluster.badge.electing")
    : !r.available ? t("cluster.badge.unavailable")
    : sets.length > 1 ? t("cluster.badge.partitions", { n: sets.length })
    : r.kind === "classic" ? t("cluster.badge.on", { node: name })
    : t("cluster.badge.leader", { node: name, term: r.term });
  return <span className={`node-place${r.available && !r.electing ? "" : " bad"}`}>{text}</span>;
}

/** Node a client is connected to. */
function ClientPlace({ id, kind }: { id: string; kind: "producer" | "consumer" }) {
  const { t } = useTranslation();
  const node = useSim((s) => (kind === "producer" ? s.snap?.producers[id]?.node : s.snap?.consumers[id]?.node));
  const site = useEditor((s) => siteOf(s.scenario, id));
  const name = useSim((s) => (site === null ? s.snap?.cluster : s.snap?.sites[site]?.cluster)?.nodes.find((n) => n.id === node)?.name);
  const cluster = useSim((s) => ((site === null ? s.snap?.cluster : s.snap?.sites[site]?.cluster) ?? null) !== null);
  if (!cluster) return null;
  return <span className={`node-place${node === null ? " bad" : ""}`}>{node === null || name === undefined ? t("cluster.badge.offline") : t("cluster.badge.via", { node: name })}</span>;
}

export function QueueNode({ id, selected }: NodeProps<TopoNode>) {
  const { t } = useTranslation();
  const f = useFormat();
  const q = useEditor((s) => s.scenario.topology.queues.find((e) => e.id === id));
  const view = useSim((s) => s.snap?.queues[id]);
  const deleted = useSim((s) => s.snap?.deletedQueues[id]);
  if (!q) return null;
  if (q.type === "stream" || q.type === "super-stream") return <StreamNode id={id} q={q} selected={selected} />;
  const ready = view?.ready ?? 0;
  const unacked = view?.unacked ?? 0;
  const shown = Math.min(ready, VISIBLE_CAPSULES);
  const badges: string[] = [];
  if (q.messageTtl !== null) badges.push(`TTL ${f.ms(q.messageTtl)}`);
  if (q.maxLength !== null) badges.push(`max ${f.num(q.maxLength)}`);
  if (q.maxLengthBytes !== null) badges.push(`max ${f.bytes(q.maxLengthBytes)}`);
  if (q.maxPriority !== null) badges.push(`prio ${q.maxPriority}`);
  if (q.overflow !== null && q.overflow !== "drop-head") badges.push(q.overflow);
  if (q.deadLetterExchange !== null) badges.push("DLX");
  if (q.type === "quorum" && view !== undefined && view.deliveryLimit !== null) badges.push(t("queue.limitBadge", { n: view.deliveryLimit }));
  if (q.singleActiveConsumer) badges.push("SAC");
  if (q.exclusive) badges.push(t("queue.exclusiveBadge"));
  if (q.autoDelete) badges.push(t("queue.autoDeleteBadge"));
  if (q.expires !== null) badges.push(t("queue.expiresBadge", { time: f.ms(q.expires) }));
  if (q.delayedRetry !== null) badges.push(t("queue.retryBadge"));
  const delayed = view?.delayed ?? 0;
  return (
    <div className={`n n-queue ${q.type}${selected ? " sel" : ""}${deleted !== undefined ? " deleted" : ""}`}>
      <div className="n-head">
        <span className="n-name">{view?.name ?? (q.name || t("queue.serverNamed"))}</span>
        <span className="n-tag">{q.type}</span>
      </div>
      <div className="q-tube">
        <Handle type="target" position={Position.Left} />
        <div className="q-fill" aria-hidden="true">
          {Array.from({ length: shown }, (_, i) => {
            const m = view?.messages[i];
            const cls = m ? `${m.redelivered ? " redelivered" : ""}${m.priority > 0 ? " prio" : ""}` : "";
            return <span key={i} className={`q-cap${cls}`} />;
          })}
          {ready > VISIBLE_CAPSULES && <span className="q-more">+{f.num(ready - VISIBLE_CAPSULES)}</span>}
        </div>
        <Handle type="source" position={Position.Right} />
      </div>
      <div className="n-stats">
        <span>{t("queue.readyN", { n: f.num(ready) })}</span>
        <span>{t("queue.unackedN", { n: f.num(unacked) })}</span>
        {delayed > 0 && <span>{t("queue.delayedN", { n: f.num(delayed) })}</span>}
        {(view?.deferred ?? 0) > 0 && <span>{t("queue.deferredN", { n: f.num(view?.deferred ?? 0) })}</span>}
      </div>
      {badges.length > 0 && <div className="n-badges">{badges.map((b) => <span key={b}>{b}</span>)}</div>}
      {deleted !== undefined && <span className="node-place bad">{t(`queue.deleted.${deleted}`)}</span>}
      <QueuePlace id={id} />
      <ProblemMarker id={id} />
    </div>
  );
}

export function ProducerNode({ id, selected }: NodeProps<TopoNode>) {
  const { t } = useTranslation();
  const f = useFormat();
  const p = useEditor((s) => s.scenario.clients.producers.find((e) => e.id === id));
  const view = useSim((s) => s.snap?.producers[id]);
  if (!p) return null;
  const pattern =
    p.pattern === "burst" ? t("producer.burstSummary", { size: p.burstSize, interval: f.ms(p.burstIntervalMs) })
    : p.pattern === "manual" ? t("producer.pattern.manual")
    : t(`producer.rateSummary.${p.pattern}`, { rate: f.rate(p.rate) });
  return (
    <div className={`n n-box n-producer${selected ? " sel" : ""}`}>
      <span className="n-kind">{t("kind.producer")}</span>
      <span className="n-name">{p.name}</span>
      <span className="n-sub">{pattern}</span>
      <span className="n-stats">{t("producer.publishedN", { n: f.num(view?.published ?? 0) })}{view?.stopped && p.exchange !== null ? `, ${t("producer.stopped")}` : ""}</span>
      {p.replyTo !== null && <span className="n-sub">{t("rpc.nodeSummary", { n: f.num(view?.replies ?? 0) })}</span>}
      <ClientPlace id={id} kind="producer" />
      <button type="button" className="n-btn nodrag" onClick={() => simSend({ type: "publish", producerId: id })} disabled={p.exchange === null}>
        {t("producer.publishOne")}
      </button>
      <Handle type="source" position={Position.Right} />
      <ProblemMarker id={id} />
    </div>
  );
}

export function ConsumerNode({ id, selected }: NodeProps<TopoNode>) {
  const { t } = useTranslation();
  const f = useFormat();
  const c = useEditor((s) => s.scenario.clients.consumers.find((e) => e.id === id));
  const view = useSim((s) => s.snap?.consumers[id]);
  if (!c) return null;
  const active = view?.active ?? c.active;
  return (
    <div className={`n n-box n-consumer${selected ? " sel" : ""}${active ? "" : " off"}`}>
      <Handle type="target" position={Position.Left} />
      <span className="n-kind">{t("kind.consumer")}</span>
      <span className="n-name">{c.name}</span>
      <span className="n-sub">{c.autoAck ? t("consumer.autoAckSummary", { ms: f.ms(c.processingMs) }) : t("consumer.summary", { prefetch: c.prefetch === 0 ? "∞" : c.prefetch, ms: f.ms(c.processingMs) })}</span>
      <span className="n-stats">
        {t("consumer.ackedN", { n: f.num(view?.acked ?? 0) })}, {t("consumer.unackedN", { n: f.num(view?.unacked ?? 0) })}
        {c.autoAck && (view?.buffered ?? 0) > 0 ? `, ${t("consumer.bufferedN", { n: f.num(view?.buffered ?? 0) })}` : ""}
      </span>
      <ClientPlace id={id} kind="consumer" />
      <button
        type="button" className="n-btn nodrag" aria-pressed={active} disabled={c.queue === null}
        onClick={() => simSend({ type: "consumer", consumerId: id, active: !active })}
      >
        {active ? t("consumer.stop") : t("consumer.start")}
      </button>
      <ProblemMarker id={id} />
    </div>
  );
}

export const nodeTypes = { exchange: ExchangeNode, queue: QueueNode, producer: ProducerNode, consumer: ConsumerNode };
