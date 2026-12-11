/** Canvas nodes. Each node reads its own spec and live numbers from the stores. */
import { Handle, type Node, type NodeProps, Position } from "@xyflow/react";
import { useTranslation } from "react-i18next";
import type { ExchangeType } from "../../engine/model";
import type { NodeKind } from "../../engine/scenario";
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

export function QueueNode({ id, selected }: NodeProps<TopoNode>) {
  const { t } = useTranslation();
  const f = useFormat();
  const q = useEditor((s) => s.scenario.topology.queues.find((e) => e.id === id));
  const view = useSim((s) => s.snap?.queues[id]);
  if (!q) return null;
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
  if (q.delayedRetry !== null) badges.push(t("queue.retryBadge"));
  const delayed = view?.delayed ?? 0;
  return (
    <div className={`n n-queue ${q.type}${selected ? " sel" : ""}`}>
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
      </div>
      {badges.length > 0 && <div className="n-badges">{badges.map((b) => <span key={b}>{b}</span>)}</div>}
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
