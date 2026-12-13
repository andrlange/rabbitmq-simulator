/** Properties of the selected element; every option is version-gated with a visible reason. */
import { type ReactNode, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { featureStatus, isAvailable } from "../../engine/features";
import { DIRECT_REPLY_TO, effectiveMaxMessageSize } from "../../engine/broker";
import { CORE_EXCHANGE_TYPES, EXCHANGE_TYPES, type ExchangeType } from "../../engine/model";
import type { DelayedRetryType, OverflowMode } from "../../engine/queues/queue";
import {
  CLIENT_PROTOCOLS,
  type ClientProtocol,
  type ConsumerSpec,
  COMPRESSIONS,
  DEFAULT_EXCHANGE_ID,
  type FailureAction,
  type ExchangeSpec,
  HASH_PROPERTIES,
  LINK_KINDS,
  type LinkSpec,
  PRODUCER_PATTERNS,
  SHOVEL_ACK_MODES,
  type ProducerPattern,
  type ProducerSpec,
  type QueueSpec,
  type QueueType,
  type Scenario,
  STREAM_OFFSETS,
  type StreamOffset,
  isMqtt,
  isSuperStream,
} from "../../engine/scenario";
import { type MessageView, type StreamView, formatHeaderValue } from "../../engine/simulation";
import { ClientConnection, QueuePlacement, SiteField } from "../cluster/Placement";
import { IconChevron } from "../Icons";
import { InfoTip } from "../InfoTip";
import { simSend, useSim } from "../simStore";
import { addLink, align, canConnect, connect, linkKindsFor, removeEdge, removeNode, removeNodes, renameQueue, selectedNodes, select, update, useEditor } from "./editor";
import { CheckField, KeyValueField, LinesField, NumberField, type Option, SelectField, TextField } from "./fields";
import { useFormat } from "./format";
import { gateReason } from "./gate";
import { buildEdges } from "./graph";
import { EffectiveArgumentsSection, PoliciesSection } from "./Policies";
import { useProblems } from "./problems";

/** AMQP 1.0 filter expressions for stream consumers: property (4.1) or SQL (4.2). */
function AmqpFilterFields({ c, version, set }: { c: ConsumerSpec; version: Scenario["rabbitmqVersion"]; set: (fn: (e: ConsumerSpec) => void) => void }) {
  const { t } = useTranslation();
  const propertyGate = gateReason(t, "stream.filter.amqp", version);
  const sqlGate = gateReason(t, "stream.filter.sql", version);
  const options: Array<Option<ConsumerSpec["amqpFilter"]>> = [
    { value: "none", label: t("insp.none") },
    { value: "property", label: t("insp.amqpFilter.property"), disabledReason: propertyGate },
    { value: "sql", label: t("insp.amqpFilter.sql"), disabledReason: sqlGate },
  ];
  return (
    <>
      <SelectField
        label={t("insp.amqpFilter")} info="amqpFilter" value={c.amqpFilter} options={options} hint={t("insp.amqpFilterHint")}
        onChange={(v) => set((e) => { e.amqpFilter = v; })}
      />
      {c.amqpFilter === "property" && (
        <KeyValueField
          label={t("insp.propertyFilter")} value={c.propertyFilter} hint={t("insp.propertyFilterHint")}
          onCommit={(v) => set((e) => { e.propertyFilter = v; })}
        />
      )}
      {c.amqpFilter === "sql" && (
        <LinesField
          label={t("insp.sqlFilter")} info="sqlFilter" value={c.sqlFilter === "" ? [] : c.sqlFilter.split("\n")} hint={t("insp.sqlFilterHint")}
          onCommit={(v) => set((e) => { e.sqlFilter = v.filter((x) => x !== "").join("\n"); })}
        />
      )}
    </>
  );
}

/** MQTT or STOMP over WebSocket (Web-MQTT, Web-STOMP plugins). */
function WebSocketField({ protocol, checked, version, onChange }: { protocol: ClientProtocol; checked: boolean; version: Scenario["rabbitmqVersion"]; onChange: (v: boolean) => void }) {
  const { t } = useTranslation();
  if (!isMqtt(protocol) && protocol !== "stomp") return null;
  const gate = gateReason(t, isMqtt(protocol) ? "plugin.webMqtt" : "plugin.webStomp", version);
  return (
    <CheckField
      label={t(isMqtt(protocol) ? "insp.webMqtt" : "insp.webStomp")} info="webSocket" checked={checked} disabled={gate !== null && !checked}
      hint={gate ?? t("insp.webSocketHint")} onChange={onChange}
    />
  );
}

/** Why an exchange type cannot be declared in this version (plugin types), or null. */
function exchangeTypeGate(t: TFunction, type: ExchangeType, v: Scenario["rabbitmqVersion"]): string | null {
  if (type === "x-local-random") return gateReason(t, "exchange.localRandom", v);
  if (type === "x-consistent-hash") return gateReason(t, "plugin.consistentHash", v);
  if (type === "x-delayed-message") return gateReason(t, "plugin.delayedMessage", v);
  if (type === "x-recent-history") return gateReason(t, "plugin.recentHistory", v);
  return null;
}

type HashOn = "routing-key" | "header" | (typeof HASH_PROPERTIES)[number];

function protocolOptions(t: TFunction, v: Scenario["rabbitmqVersion"]): Array<Option<ClientProtocol>> {
  const gate = (p: ClientProtocol): string | null =>
    p === "amqp10" ? gateReason(t, "protocol.amqp10.core", v)
    : p === "mqtt5" ? gateReason(t, "protocol.mqtt5", v)
    : p === "stream" ? gateReason(t, "protocol.stream", v)
    : null;
  return CLIENT_PROTOCOLS.map((p) => ({ value: p, label: t(`protocol.${p}`), disabledReason: gate(p) }));
}

/**
 * STOMP destination that addresses the same exchange and routing key.
 * https://www.rabbitmq.com/docs/stomp#d
 */
function stompDestination(s: Scenario, exchange: string | null, key: string): string {
  if (exchange === null) return "-";
  if (exchange === DEFAULT_EXCHANGE_ID) return `/amq/queue/${key}`;
  const name = s.topology.exchanges.find((x) => x.id === exchange)?.name ?? exchange;
  if (name === "amq.topic") return `/topic/${key}`;
  return `/exchange/${name}${key === "" ? "" : `/${key}`}`;
}

const QOS_OPTIONS: Array<Option<"0" | "1">> = [{ value: "0", label: "QoS 0" }, { value: "1", label: "QoS 1" }];
const NONE = "@none";
const RETRY_TYPES: readonly DelayedRetryType[] = ["all", "failed", "returned"];

function Section({ title, children, info }: { title: string; children: ReactNode; info?: string }) {
  return (
    <section className="insp-sec">
      {info === undefined ? <h3>{title}</h3> : (
        <div className="label-row"><h3>{title}</h3><InfoTip topic={info} title={title} /></div>
      )}
      {children}
    </section>
  );
}

function ProblemsFor({ id }: { id: string }) {
  const problems = useProblems().filter((p) => p.target === id);
  if (problems.length === 0) return null;
  return (
    <ul className="insp-problems">
      {problems.map((p) => (
        <li key={p.text} className={p.level}>{p.text}</li>
      ))}
    </ul>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function exchangeOptions(
  t: TFunction, s: Scenario, opts: { none?: boolean; defaultEx?: boolean; exclude?: string; superStreams?: boolean },
): Array<Option<string>> {
  const out: Array<Option<string>> = [];
  if (opts.none) out.push({ value: NONE, label: t("insp.none") });
  if (opts.defaultEx) out.push({ value: DEFAULT_EXCHANGE_ID, label: t("exchange.defaultName") });
  for (const x of s.topology.exchanges) if (x.id !== opts.exclude) out.push({ value: x.id, label: x.name || x.id });
  if (opts.superStreams) {
    for (const q of s.topology.queues) if (q.type === "super-stream") out.push({ value: q.id, label: t("insp.superStreamTarget", { name: q.name || q.id }) });
  }
  return out;
}

const isStreamType = (type: QueueType): boolean => type === "stream" || type === "super-stream";

function queueTypeOptions(t: TFunction, v: Scenario["rabbitmqVersion"]): Array<Option<QueueType>> {
  return [
    { value: "classic", label: t("queueType.classic") },
    { value: "quorum", label: t("queueType.quorum"), disabledReason: gateReason(t, "queue.quorum", v) },
    { value: "stream", label: t("queueType.stream"), disabledReason: gateReason(t, "queue.stream", v) },
    { value: "super-stream", label: t("queueType.super-stream"), disabledReason: gateReason(t, "stream.superStream", v) },
  ];
}

/** Changes the type and drops what the new type does not support. */
function changeQueueType(e: QueueSpec, o: QueueType, s: Scenario): void {
  const wasSuper = e.type === "super-stream";
  e.type = o;
  if (o !== "classic") { e.durable = true; e.lazy = false; e.exclusive = false; e.autoDelete = false; }
  if (o === "quorum") { if (e.overflow === "reject-publish-dlx") e.overflow = null; e.maxPriority = null; }
  if (isStreamType(o)) {
    e.messageTtl = null; e.maxLength = null; e.overflow = null; e.maxPriority = null; e.deadLetterExchange = null; e.deadLetterRoutingKey = null;
    e.singleActiveConsumer = false; e.deliveryLimit = null; e.delayedRetry = null; e.consumerTimeout = null; e.deadLetterStrategy = "at-most-once";
    e.expires = null;
  } else { e.maxAge = null; e.maxSegmentSizeBytes = null; }
  // Only super streams are producer targets; bindings and dead-letter targets cannot point at one.
  if (o === "super-stream") {
    s.topology.bindings = s.topology.bindings.filter((b) => b.destination !== e.id);
    for (const q of s.topology.queues) if (q.deadLetterExchange === e.id) q.deadLetterExchange = null;
  } else if (wasSuper) {
    for (const p of s.clients.producers) if (p.exchange === e.id) p.exchange = null;
  }
}

// ------------------------------------------------------------------- exchange

function ExchangeInspector({ x, s }: { x: ExchangeSpec; s: Scenario }) {
  const { t } = useTranslation();
  const f = useFormat();
  const hits = useSim((st) => st.snap?.bindings);
  const set = (fn: (e: ExchangeSpec) => void): void => update((d) => { const e = d.topology.exchanges.find((y) => y.id === x.id); if (e) fn(e); });
  const outgoing = s.topology.bindings.filter((b) => b.source === x.id);
  const nameOf = (id: string): string => s.topology.queues.find((q) => q.id === id)?.name ?? s.topology.exchanges.find((e) => e.id === id)?.name ?? id;
  return (
    <>
      <Section title={t("insp.settings")}>
        <TextField label={t("insp.name")} value={x.name} mono onCommit={(v) => set((e) => { e.name = v; })} />
        <SiteField s={s} value={x.site} onChange={(v) => set((e) => { e.site = v; })} />
        <SelectField
          label={t("insp.exchangeType")} info={`exchange.${x.type}`} value={x.type}
          options={EXCHANGE_TYPES.map((v) => ({ value: v, label: v, disabledReason: exchangeTypeGate(t, v, s.rabbitmqVersion) }))}
          hint={exchangeTypeGate(t, x.type, s.rabbitmqVersion) ?? (x.type.startsWith("x-") ? t(`insp.pluginHint.${x.type}`) : undefined)}
          onChange={(v) => set((e) => { e.type = v; })}
        />
        {x.type === "x-delayed-message" && <DelayedOptions x={x} s={s} set={set} />}
        {x.type === "x-consistent-hash" && <HashOptions x={x} set={set} />}
        {x.type === "x-recent-history" && (
          <NumberField
            label={t("insp.historyLength")} info="recentHistory" min={1} nullable placeholder={t("insp.defaultIs", { value: 20 })} value={x.historyLength}
            onCommit={(v) => set((e) => { e.historyLength = v; })}
          />
        )}
        <CheckField label={t("insp.durable")} info="durable" checked={x.durable} onChange={(v) => set((e) => { e.durable = v; })} />
        <CheckField label={t("exchange.internal")} info="internal" hint={t("insp.internalHint")} checked={x.internal} onChange={(v) => set((e) => { e.internal = v; })} />
        <SelectField
          label={t("insp.alternateExchange")} info="alternateExchange" hint={t("insp.alternateHint")} value={x.alternateExchange ?? NONE}
          options={exchangeOptions(t, s, { none: true, exclude: x.id })}
          onChange={(v) => set((e) => { e.alternateExchange = v === NONE ? null : v; })}
        />
      </Section>
      <Section title={t("insp.bindings")} info="binding">
        {outgoing.length === 0 ? <p className="muted">{t("insp.noBindings")}</p> : (
          <ul className="insp-links">
            {outgoing.map((b) => (
              <li key={b.id}>
                <button type="button" className="link" onClick={() => select({ type: "edge", id: `b:${b.id}` })}>
                  {nameOf(b.destination)}
                </button>
                {x.type === "x-consistent-hash" ? <span>{t("insp.weightN", { n: b.routingKey })}</span>
                  : x.type !== "fanout" && x.type !== "headers" && x.type !== "x-local-random" && x.type !== "x-recent-history" && <code>{b.routingKey === "" ? '""' : b.routingKey}</code>}
                <span className="muted">{t("insp.hitsN", { n: f.num(hits?.[b.id] ?? 0) })}</span>
              </li>
            ))}
          </ul>
        )}
        <AddBinding x={x} s={s} />
        <p className="field-hint">{t("insp.bindingHowTo")}</p>
      </Section>
      <EffectiveArgumentsSection s={s} target={{ exchange: x }} />
      <LinksSection id={x.id} s={s} />
    </>
  );
}

/** Shovels and federation links that start or end at this node, plus a keyboard path to add one. */
function LinksSection({ id, s }: { id: string; s: Scenario }) {
  const { t } = useTranslation();
  const nameOf = (n: string): string => s.topology.queues.find((q) => q.id === n)?.name ?? s.topology.exchanges.find((x) => x.id === n)?.name ?? n;
  const mine = s.links.filter((l) => l.source === id || l.destination === id);
  const targets = [...s.topology.queues, ...s.topology.exchanges]
    .flatMap((n) => linkKindsFor(s, id, n.id).map((k) => ({ value: `${k}|${n.id}`, label: `${t(`link.kind.${k}`)} → ${n.name || n.id}` })));
  const [target, setTarget] = useState("");
  const chosen = targets.some((o) => o.value === target) ? target : (targets[0]?.value ?? "");
  const v = s.rabbitmqVersion;
  if (mine.length === 0 && targets.length === 0) return null;
  return (
    <Section title={t("insp.links")} info="links">
      {mine.length > 0 && (
        <ul className="plain">
          {mine.map((l) => (
            <li key={l.id}>
              <button type="button" className="link" onClick={() => select({ type: "edge", id: `l:${l.id}` })}>{l.name}</button>{" "}
              <span className="muted">{t(`link.kind.${l.kind}`)}: {nameOf(l.source)} → {nameOf(l.destination)}</span>
            </li>
          ))}
        </ul>
      )}
      {targets.length > 0 && (
        <div className="add-binding">
          <SelectField label={t("insp.linkTo")} value={chosen} options={targets} onChange={setTarget} />
          <button
            type="button" className="ctl"
            onClick={() => {
              const [k, dest] = chosen.split("|");
              const kind = LINK_KINDS.find((x) => x === k);
              if (kind && dest !== undefined) addLink(kind, id, dest);
            }}
            disabled={chosen === "" || gateReason(t, chosen.startsWith("shovel") ? "plugin.shovel" : "plugin.federation", v) !== null}
          >{t("insp.addLink")}</button>
        </div>
      )}
    </Section>
  );
}

function LinkInspector({ linkId, s }: { linkId: string; s: Scenario }) {
  const { t } = useTranslation();
  const f = useFormat();
  const l = s.links.find((x) => x.id === linkId);
  const view = useSim((st) => st.snap?.links[linkId]);
  if (!l) return <p className="muted">{t("insp.gone")}</p>;
  const set = (fn: (e: LinkSpec) => void): void => update((d) => { const e = d.links.find((y) => y.id === linkId); if (e) fn(e); });
  const nameOf = (n: string): string => s.topology.queues.find((q) => q.id === n)?.name ?? s.topology.exchanges.find((x) => x.id === n)?.name ?? n;
  const shovel = l.kind === "shovel";
  const toQueue = s.topology.queues.some((q) => q.id === l.destination);
  const gate = gateReason(t, shovel ? "plugin.shovel" : "plugin.federation", s.rabbitmqVersion);
  return (
    <>
      <p className="insp-route">
        <button type="button" className="link" onClick={() => select({ type: "node", id: l.source })}>{nameOf(l.source)}</button>
        <span aria-hidden="true"> → </span><span className="sr-only">{t("insp.to")}</span>
        <button type="button" className="link" onClick={() => select({ type: "node", id: l.destination })}>{nameOf(l.destination)}</button>
      </p>
      <p className="muted">{t(`link.help.${l.kind}`)}</p>
      {gate !== null && <p className="note">{gate}</p>}
      <Section title={t("insp.live")}>
        <dl className="stats">
          <Stat label={t("link.transferred")} value={f.num(view?.transferred ?? 0)} />
          <Stat label={t("link.inFlight")} value={f.num(view?.inFlight ?? 0)} />
          <Stat label={t("link.state")} value={view === undefined ? "-" : view.done ? t("link.done") : view.running ? t("link.running") : t("link.waiting")} />
        </dl>
      </Section>
      <Section title={t(`link.kind.${l.kind}`)} info={`link.${l.kind}`}>
        <TextField label={t("insp.name")} value={l.name} onCommit={(v) => set((e) => { e.name = v; })} />
        {shovel && !toQueue && (
          <TextField
            label={t("insp.routingKey")} mono value={l.routingKey ?? ""} placeholder={t("link.keepKey")}
            onCommit={(v) => set((e) => { e.routingKey = v === "" ? null : v; })}
          />
        )}
        {shovel && (
          <SelectField
            label={t("link.ackMode")} info="shovelAckMode" value={l.ackMode}
            options={SHOVEL_ACK_MODES.map((m) => ({ value: m, label: m }))} hint={t(`link.ackHint.${l.ackMode}`)}
            onChange={(v) => set((e) => { e.ackMode = v; })}
          />
        )}
        <NumberField label={t("insp.prefetch")} min={1} max={65535} value={l.prefetch} onCommit={(v) => set((e) => { e.prefetch = v ?? 1000; })} />
        {shovel && (
          <NumberField
            label={t("link.deleteAfter")} min={1} nullable placeholder={t("link.never")} value={l.deleteAfter}
            onCommit={(v) => set((e) => { e.deleteAfter = v; })}
          />
        )}
        {l.kind === "federation-exchange" && (
          <NumberField label={t("link.maxHops")} info="maxHops" min={1} max={100} value={l.maxHops} onCommit={(v) => set((e) => { e.maxHops = v ?? 1; })} />
        )}
        <NumberField label={t("link.latency")} unit="ms" max={60000} value={l.latencyMs} hint={t("link.latencyHint")} onCommit={(v) => set((e) => { e.latencyMs = v ?? 0; })} />
      </Section>
      <button type="button" className="ctl small danger" onClick={() => removeEdge(`l:${l.id}`)}>{t("link.remove")}</button>
      <ProblemsFor id={l.id} />
    </>
  );
}

function DelayedOptions({ x, s, set }: { x: ExchangeSpec; s: Scenario; set: (fn: (e: ExchangeSpec) => void) => void }) {
  const { t } = useTranslation();
  const f = useFormat();
  const held = useSim((st) => st.snap?.broker.delayed[x.id] ?? 0);
  const deprecated = featureStatus("plugin.delayedMessage", s.rabbitmqVersion) === "deprecated";
  return (
    <>
      <SelectField
        label={t("insp.delayedType")} info="delayedType" value={x.delayedType}
        options={CORE_EXCHANGE_TYPES.map((v) => ({ value: v, label: v }))}
        hint={deprecated ? t("insp.delayedDeprecated") : t("insp.delayedTypeHint")}
        onChange={(v) => set((e) => { e.delayedType = v; })}
      />
      <dl className="stats"><Stat label={t("insp.heldMessages")} value={f.num(held)} /></dl>
    </>
  );
}

function HashOptions({ x, set }: { x: ExchangeSpec; set: (fn: (e: ExchangeSpec) => void) => void }) {
  const { t } = useTranslation();
  const hashOn: HashOn = x.hashHeader !== null ? "header" : (x.hashProperty ?? "routing-key");
  const options: Array<Option<HashOn>> = [
    { value: "routing-key", label: t("insp.hashOnKey") },
    { value: "header", label: t("insp.hashOnHeader") },
    ...HASH_PROPERTIES.map((v) => ({ value: v, label: v })),
  ];
  return (
    <>
      <SelectField
        label={t("insp.hashOn")} info="hashOn" value={hashOn} options={options} hint={t("insp.hashOnHint")}
        onChange={(v) => set((e) => {
          e.hashHeader = v === "header" ? (e.hashHeader ?? "") : null;
          e.hashProperty = v === "routing-key" || v === "header" ? null : v;
        })}
      />
      {hashOn === "header" && (
        <TextField label={t("insp.hashHeader")} mono value={x.hashHeader ?? ""} onCommit={(v) => set((e) => { e.hashHeader = v; })} />
      )}
    </>
  );
}

/** Keyboard and list-view path for creating a binding: the canvas drag is not the only way. */
function AddBinding({ x, s }: { x: ExchangeSpec; s: Scenario }) {
  const { t } = useTranslation();
  const targets = [
    ...s.topology.queues.map((q) => ({ value: q.id, label: q.name || q.id })),
    ...s.topology.exchanges.filter((e) => e.id !== x.id).map((e) => ({ value: e.id, label: e.name || e.id })),
  ].filter((o) => canConnect(s, x.id, o.value));
  const [target, setTarget] = useState<string>("");
  const chosen = targets.some((o) => o.value === target) ? target : (targets[0]?.value ?? "");
  if (targets.length === 0) return null;
  return (
    <div className="add-binding">
      <SelectField label={t("insp.bindTo")} value={chosen} options={targets} onChange={setTarget} />
      <button type="button" className="ctl" onClick={() => { if (chosen !== "") connect(x.id, chosen); }}>{t("insp.addBinding")}</button>
    </div>
  );
}

// ---------------------------------------------------------------------- queue

function MessageList({ queueId, messages }: { queueId: string; messages: MessageView[] }) {
  const { t } = useTranslation();
  if (messages.length === 0) return <p className="muted">{t("insp.queueEmpty")}</p>;
  return (
    <ol className="msg-list">
      {messages.map((m) => (
        <li key={m.id}>
          <button type="button" className="link" onClick={() => select({ type: "message", queueId, messageId: m.id })}>
            <span className="mono">{m.offset !== null ? `@${m.offset}` : `#${m.id}`}</span> <code>{m.routingKey === "" ? '""' : m.routingKey}</code>
            {m.priority > 0 && <span className="muted"> {t("insp.priorityN", { n: m.priority })}</span>}
            {m.redelivered && <span className="muted"> {t("insp.redelivered")}</span>}
            {m.deliveryCount > 0 && <span className="muted"> {t("insp.deliveryCountN", { n: m.deliveryCount })}</span>}
            {m.availableAt !== null && <span className="muted"> {t("insp.delayed")}</span>}
          </button>
        </li>
      ))}
    </ol>
  );
}

function QueueInspector({ q, s }: { q: QueueSpec; s: Scenario }) {
  const { t } = useTranslation();
  const f = useFormat();
  const v = s.rabbitmqVersion;
  const view = useSim((st) => st.snap?.queues[q.id]);
  const deletedReason = useSim((st) => st.snap?.deletedQueues[q.id]);
  const rate = useSim((st) => st.rates[q.id]);
  const set = (fn: (e: QueueSpec) => void): void => update((d) => { const e = d.topology.queues.find((y) => y.id === q.id); if (e) fn(e); });
  const quorum = q.type === "quorum";
  const overflowGate = gateReason(t, "queue.overflow.rejectPublish", v);
  const overflowOptions: Array<Option<OverflowMode>> = [
    { value: "drop-head", label: "drop-head" },
    { value: "reject-publish", label: "reject-publish", disabledReason: overflowGate },
    {
      value: "reject-publish-dlx", label: "reject-publish-dlx",
      disabledReason: quorum ? t("gate.notForType", { type: "quorum" }) : gateReason(t, "queue.overflow.rejectPublishDlx", v),
    },
  ];
  const typeOptions = queueTypeOptions(t, v);
  const lazyStatus = featureStatus("queue.classic.lazyMode", v);
  const lazyHint = lazyStatus === "unavailable" ? t("gate.since", { version: "3.6" }) : lazyStatus === "removed" ? t("gate.noEffect", { version: "3.12" }) : t("insp.lazyHint");
  const ttlGate = quorum ? gateReason(t, "qq.messageTtl", v) : null;
  const sacGate = gateReason(t, "consumer.singleActive", v);
  const dlsGate = gateReason(t, "qq.atLeastOnceDeadLetter", v);
  const retryGate = gateReason(t, "qq.delayedRetry", v);
  const timeoutGate = gateReason(t, "qq.consumerTimeoutArg", v);
  const defaultLimit = isAvailable("qq.deliveryLimitDefault20", v) ? "20" : t("insp.unlimited");
  const priorityHint = !quorum ? undefined
    : isAvailable("qq.priorities32", v) ? t("insp.qqPriority32")
    : isAvailable("qq.priorities2", v) ? t("insp.qqPriority2")
    : t("insp.qqPriorityNone");
  const extra = Object.entries(q.extraArguments);
  const activeName = view?.activeConsumer ? s.clients.consumers.find((c) => c.id === view.activeConsumer)?.name : undefined;
  return (
    <>
      <Section title={t("insp.live")}>
        <dl className="stats">
          <Stat label={t("metrics.ready")} value={f.num(view?.ready ?? 0)} />
          <Stat label={t("metrics.unacked")} value={f.num(view?.unacked ?? 0)} />
          <Stat label={t("metrics.inRate")} value={f.rate(rate?.in ?? 0)} />
          <Stat label={t("metrics.outRate")} value={f.rate(rate?.out ?? 0)} />
          <Stat label={t("metrics.deadLettered")} value={f.num(view?.deadLettered ?? 0)} />
          <Stat label={t("metrics.dropped")} value={f.num(view?.dropped ?? 0)} />
          {quorum && <Stat label={t("metrics.delayed")} value={f.num(view?.delayed ?? 0)} />}
          {quorum && (view?.deferred ?? 0) > 0 && <Stat label={t("metrics.deferred")} value={f.num(view?.deferred ?? 0)} />}
          {quorum && q.deadLetterStrategy === "at-least-once" && <Stat label={t("metrics.pendingDeadLetters")} value={f.num(view?.pendingDeadLetters ?? 0)} />}
        </dl>
        {q.singleActiveConsumer && <p className="muted">{t("insp.activeConsumer", { name: activeName ?? t("insp.none") })}</p>}
        {deletedReason !== undefined && <p className="note">{t(`insp.deleted.${deletedReason}`)}</p>}
        <h4>{t("insp.messages")}</h4>
        <MessageList queueId={q.id} messages={view?.messages ?? []} />
        <button type="button" className="ctl small" onClick={() => simSend({ type: "purge", queueId: q.id })} disabled={(view?.ready ?? 0) === 0}>
          {t("insp.purge")}
        </button>
      </Section>
      <Section title={t("insp.settings")}>
        <TextField label={t("insp.name")} hint={t("insp.queueNameHint")} value={q.name} mono onCommit={(n) => renameQueue(q.id, n)} />
        <SiteField s={s} value={q.site} onChange={(site) => update((d) => { const e = d.topology.queues.find((y) => y.id === q.id); if (e) { e.site = site; e.node = null; } })} />
        <SelectField
          label={t("insp.queueType")} info={`queue.${q.type}`} value={q.type} options={typeOptions}
          onChange={(o) => update((d) => { const e = d.topology.queues.find((y) => y.id === q.id); if (e) changeQueueType(e, o, d); })}
        />
        <CheckField label={t("insp.durable")} info="durable" checked={q.durable} disabled={quorum} hint={quorum ? t("insp.quorumDurable") : undefined} onChange={(b) => set((e) => { e.durable = b; })} />
        <CheckField
          label={t("insp.exclusive")} info="exclusiveQueue" checked={q.exclusive} disabled={quorum}
          hint={quorum ? t("insp.classicOnly") : t("insp.exclusiveHint")} onChange={(b) => set((e) => { e.exclusive = b; })}
        />
        <CheckField
          label={t("insp.autoDelete")} info="autoDelete" checked={q.autoDelete} disabled={quorum}
          hint={quorum ? t("insp.classicOnly") : undefined} onChange={(b) => set((e) => { e.autoDelete = b; })}
        />
        <NumberField
          label={t("insp.expires")} info="queueExpires" unit="ms" min={1} nullable placeholder={t("insp.never")} value={q.expires}
          onCommit={(n) => set((e) => { e.expires = n; })}
        />
        <NumberField
          label={t("insp.messageTtl")} info="messageTtl" unit="ms" nullable placeholder={t("insp.unlimited")} value={q.messageTtl}
          disabled={ttlGate !== null} hint={ttlGate ?? undefined} onCommit={(n) => set((e) => { e.messageTtl = n; })}
        />
        <NumberField label={t("insp.maxLength")} info="maxLength" nullable placeholder={t("insp.unlimited")} value={q.maxLength} onCommit={(n) => set((e) => { e.maxLength = n; })} />
        <NumberField label={t("insp.maxLengthBytes")} info="maxLength" unit="B" nullable placeholder={t("insp.unlimited")} value={q.maxLengthBytes} onCommit={(n) => set((e) => { e.maxLengthBytes = n; })} />
        <SelectField
          label={t("insp.overflow")} info="overflow" value={q.overflow ?? "drop-head"} options={overflowOptions}
          disabled={overflowGate !== null} hint={overflowGate !== null ? t("insp.overflowOld", { reason: overflowGate }) : t("insp.overflowHint")}
          onChange={(o) => set((e) => { e.overflow = o === "drop-head" ? null : o; })}
        />
        {quorum ? (
          <p className="field-hint"><strong>{t("insp.priorities")}</strong> {priorityHint}</p>
        ) : (
          <NumberField label={t("insp.maxPriority")} info="maxPriority" max={255} nullable placeholder={t("insp.noPriority")} value={q.maxPriority} onCommit={(n) => set((e) => { e.maxPriority = n; })} />
        )}
        <SelectField
          label={t("insp.deadLetterExchange")} info="deadLetter" value={q.deadLetterExchange ?? NONE}
          options={exchangeOptions(t, s, { none: true, defaultEx: true })}
          onChange={(o) => set((e) => { e.deadLetterExchange = o === NONE ? null : o; })}
        />
        <TextField label={t("insp.deadLetterRoutingKey")} hint={t("insp.dlrkHint")} mono value={q.deadLetterRoutingKey ?? ""} onCommit={(k) => set((e) => { e.deadLetterRoutingKey = k === "" ? null : k; })} />
        <CheckField
          label={t("insp.singleActiveConsumer")} info="sac" checked={q.singleActiveConsumer} disabled={sacGate !== null}
          hint={sacGate ?? undefined} onChange={(b) => set((e) => { e.singleActiveConsumer = b; })}
        />
        {!quorum && (
          <CheckField label={t("insp.lazy")} info="lazy" hint={lazyHint} checked={q.lazy} disabled={lazyStatus === "unavailable"} onChange={(b) => set((e) => { e.lazy = b; })} />
        )}
      </Section>
      {quorum && (
        <Section title={t("insp.quorumSettings")} info="queue.quorum">
          <NumberField
            label={t("insp.deliveryLimit")} info="deliveryLimit" min={-1} nullable placeholder={t("insp.defaultIs", { value: defaultLimit })}
            hint={t("insp.deliveryLimitHint")} value={q.deliveryLimit} onCommit={(n) => set((e) => { e.deliveryLimit = n; })}
          />
          <SelectField
            label={t("insp.deadLetterStrategy")} info="deadLetterStrategy" value={q.deadLetterStrategy} disabled={dlsGate !== null}
            hint={dlsGate ?? t("insp.deadLetterStrategyHint")}
            options={[{ value: "at-most-once", label: "at-most-once" }, { value: "at-least-once", label: "at-least-once" }]}
            onChange={(o) => set((e) => { e.deadLetterStrategy = o; })}
          />
          <SelectField
            label={t("insp.delayedRetry")} info="delayedRetry" value={q.delayedRetry?.type ?? NONE} disabled={retryGate !== null} hint={retryGate ?? undefined}
            options={[
              { value: NONE, label: t("insp.off") },
              { value: "all", label: "all" }, { value: "failed", label: "failed" }, { value: "returned", label: "returned" },
            ]}
            onChange={(o) => set((e) => {
              if (o === NONE) e.delayedRetry = null;
              else {
                const type = RETRY_TYPES.find((r) => r === o);
                if (type) e.delayedRetry = { type, min: e.delayedRetry?.min ?? 1000, max: e.delayedRetry?.max ?? 10000 };
              }
            })}
          />
          {q.delayedRetry !== null && (
            <>
              <NumberField label={t("insp.delayedRetryMin")} unit="ms" value={q.delayedRetry.min} onCommit={(n) => set((e) => { if (e.delayedRetry) { e.delayedRetry.min = n ?? 0; e.delayedRetry.max = Math.max(e.delayedRetry.max, n ?? 0); } })} />
              <NumberField label={t("insp.delayedRetryMax")} unit="ms" value={q.delayedRetry.max} onCommit={(n) => set((e) => { if (e.delayedRetry) e.delayedRetry.max = Math.max(e.delayedRetry.min, n ?? 0); })} />
            </>
          )}
          <NumberField
            label={t("insp.consumerTimeout")} info="consumerTimeout" unit="ms" nullable placeholder={t("insp.defaultIs", { value: "30 min" })}
            disabled={timeoutGate !== null} hint={timeoutGate ?? undefined} value={q.consumerTimeout} onCommit={(n) => set((e) => { e.consumerTimeout = n; })}
          />
        </Section>
      )}
      {extra.length > 0 && (
        <Section title={t("insp.extraArguments")}>
          <ul className="mono kv">{extra.map(([k, a]) => <li key={k}>{k}={formatHeaderValue(a)}</li>)}</ul>
        </Section>
      )}
      <EffectiveArgumentsSection s={s} target={{ queue: q }} />
      <QueuePlacement q={q} s={s} />
      <LinksSection id={q.id} s={s} />
    </>
  );
}

// -------------------------------------------------------------------- streams

function StreamFacts({ st }: { st: StreamView }) {
  const { t } = useTranslation();
  const f = useFormat();
  return (
    <dl className="stats">
      <Stat label={t("metrics.firstOffset")} value={f.num(st.first)} />
      <Stat label={t("metrics.nextOffset")} value={f.num(st.next)} />
      <Stat label={t("metrics.messages")} value={f.num(st.messages)} />
      <Stat label={t("metrics.size")} value={f.bytes(st.bytes)} />
      <Stat label={t("metrics.segments")} value={f.num(st.segments.length)} />
      <Stat label={t("metrics.chunks")} value={f.num(st.chunks)} />
    </dl>
  );
}

function StreamInspector({ q, s }: { q: QueueSpec; s: Scenario }) {
  const { t } = useTranslation();
  const f = useFormat();
  const v = s.rabbitmqVersion;
  const view = useSim((st) => st.snap?.queues[q.id]);
  const rate = useSim((st) => st.rates[q.id]);
  const set = (fn: (e: QueueSpec) => void): void => update((d) => { const e = d.topology.queues.find((y) => y.id === q.id); if (e) fn(e); });
  const superStream = q.type === "super-stream";
  const extra = Object.entries(q.extraArguments);
  const streams = view?.streams ?? [];
  const consumerName = (id: string): string => s.clients.consumers.find((c) => c.id === id)?.name ?? id;
  return (
    <>
      <Section title={t("insp.live")}>
        <dl className="stats">
          <Stat label={t("metrics.inRate")} value={f.rate(rate?.in ?? 0)} />
          <Stat label={t("metrics.outRate")} value={f.rate(rate?.out ?? 0)} />
          <Stat label={t("metrics.unacked")} value={f.num(view?.unacked ?? 0)} />
          <Stat label={t("metrics.retained")} value={f.num(view?.dropped ?? 0)} />
        </dl>
        {streams.map((st) => (
          <div key={st.name} className="stream-facts">
            {superStream && <h4 className="mono">{st.name}</h4>}
            <StreamFacts st={st} />
            {Object.keys(st.cursors).length > 0 && (
              <ul className="kv">
                {Object.entries(st.cursors).map(([id, at]) => <li key={id}>{t("insp.cursorAt", { name: consumerName(id), offset: f.num(at) })}</li>)}
              </ul>
            )}
            {Object.keys(st.stored).length > 0 && (
              <ul className="kv">
                {Object.entries(st.stored).map(([name, at]) => <li key={name}>{t("insp.storedOffset", { name, offset: f.num(at) })}</li>)}
              </ul>
            )}
          </div>
        ))}
        {!superStream && (
          <>
            <h4>{t("insp.lastMessages")}</h4>
            <MessageList queueId={q.id} messages={view?.messages ?? []} />
          </>
        )}
      </Section>
      <Section title={t("insp.settings")}>
        <TextField label={t("insp.name")} hint={t("insp.streamNameHint")} value={q.name} mono onCommit={(n) => renameQueue(q.id, n)} />
        <SiteField s={s} value={q.site} onChange={(site) => update((d) => { const e = d.topology.queues.find((y) => y.id === q.id); if (e) { e.site = site; e.node = null; } })} />
        <SelectField
          label={t("insp.queueType")} info={`queue.${q.type}`} value={q.type} options={queueTypeOptions(t, v)}
          onChange={(o) => update((d) => { const e = d.topology.queues.find((y) => y.id === q.id); if (e) changeQueueType(e, o, d); })}
        />
        {superStream && (
          <LinesField
            label={t("insp.partitions")} info="partitions" hint={t("insp.partitionsHint")} value={q.partitions}
            onCommit={(keys) => set((e) => { const clean = [...new Set(keys.filter((k) => k !== ""))]; e.partitions = clean.length > 0 ? clean : ["0"]; })}
          />
        )}
        <NumberField
          label={t("insp.maxLengthBytes")} info="streamRetention" unit="B" nullable placeholder={t("insp.unlimited")} value={q.maxLengthBytes}
          onCommit={(n) => set((e) => { e.maxLengthBytes = n; })}
        />
        <TextField
          label={t("insp.maxAge")} info="streamRetention" mono hint={t("insp.maxAgeHint")} value={q.maxAge ?? ""}
          onCommit={(a) => set((e) => { e.maxAge = a.trim() === "" ? null : a.trim(); })}
        />
        <SelectField
          label={t("insp.initialOffset")} info="streamOffset" value={q.initialOffset ?? NONE}
          disabled={gateReason(t, "stream.initialOffset", v) !== null} hint={gateReason(t, "stream.initialOffset", v) ?? t("insp.initialOffsetHint")}
          options={[{ value: NONE, label: t("insp.none") }, { value: "first", label: "first" }, { value: "last", label: "last" }, { value: "next", label: "next" }]}
          onChange={(o) => set((e) => { e.initialOffset = o === "first" || o === "last" || o === "next" ? o : null; })}
        />
        <NumberField
          label={t("insp.segmentSize")} info="segment" unit="B" nullable placeholder={t("insp.defaultIs", { value: f.bytes(500_000_000) })}
          value={q.maxSegmentSizeBytes} onCommit={(n) => set((e) => { e.maxSegmentSizeBytes = n; })}
        />
      </Section>
      {extra.length > 0 && (
        <Section title={t("insp.extraArguments")}>
          <ul className="mono kv">{extra.map(([k, a]) => <li key={k}>{k}={formatHeaderValue(a)}</li>)}</ul>
        </Section>
      )}
    </>
  );
}

// ------------------------------------------------------------------- producer

function ProducerInspector({ p, s }: { p: ProducerSpec; s: Scenario }) {
  const { t } = useTranslation();
  const f = useFormat();
  const view = useSim((st) => st.snap?.producers[p.id]);
  const set = (fn: (e: ProducerSpec) => void): void => update((d) => { const e = d.clients.producers.find((y) => y.id === p.id); if (e) fn(e); });
  const patternOptions: Array<Option<ProducerPattern>> = PRODUCER_PATTERNS.map((v) => ({ value: v, label: t(`producer.pattern.${v}`) }));
  const toSuper = p.exchange !== null && isSuperStream(s, p.exchange);
  const filterGate = gateReason(t, "stream.filter.bloom", s.rabbitmqVersion);
  const tx = p.protocol === "amqp091" ? p.txSize : null;
  return (
    <>
      <Section title={t("insp.live")}>
        <dl className="stats">
          <Stat label={t("metrics.published")} value={f.num(view?.published ?? 0)} />
          <Stat label={t("metrics.unroutable")} value={f.num(view?.unroutable ?? 0)} />
          <Stat label={t("metrics.returned")} value={f.num(view?.returned ?? 0)} />
          <Stat label={t("metrics.nacked")} value={f.num(view?.nacked ?? 0)} />
        </dl>
        {view?.blocked === true && <p className="note">{t("producer.blocked")}</p>}
        <button type="button" className="ctl small" onClick={() => simSend({ type: "publish", producerId: p.id })} disabled={p.exchange === null}>
          {t("producer.publishOne")}
        </button>
      </Section>
      <Section title={t("insp.settings")}>
        <TextField label={t("insp.name")} value={p.name} onCommit={(v) => set((e) => { e.name = v; })} />
        {(p.exchange === null || p.exchange === DEFAULT_EXCHANGE_ID) && <SiteField s={s} value={p.site} onChange={(v) => set((e) => { e.site = v; e.node = null; })} />}
        <SelectField
          label={t("insp.protocol")} info={`protocol.${p.protocol}`} value={p.protocol} options={protocolOptions(t, s.rabbitmqVersion)}
          onChange={(v) => set((e) => { e.protocol = v; })}
        />
        {isMqtt(p.protocol) && (
          <SelectField
            label={t("insp.mqttQos")} info="mqttQos" value={p.mqttQos === 0 ? "0" : "1"} options={QOS_OPTIONS}
            hint={t(`insp.mqttPubQos${p.mqttQos}`)} onChange={(v) => set((e) => { e.mqttQos = v === "0" ? 0 : 1; })}
          />
        )}
        <WebSocketField protocol={p.protocol} checked={p.webSocket} version={s.rabbitmqVersion} onChange={(v) => set((e) => { e.webSocket = v; })} />
        <SelectField
          label={t("insp.publishTo")} info="publishTo" value={p.exchange ?? NONE} options={exchangeOptions(t, s, { none: true, defaultEx: true, superStreams: true })}
          onChange={(v) => set((e) => { e.exchange = v === NONE ? null : v; })}
        />
        {toSuper && (
          <SelectField
            label={t("insp.superStreamRouting")} info="superStreamRouting" value={p.superStreamRouting}
            options={[{ value: "hash", label: t("insp.routingHash") }, { value: "key", label: t("insp.routingKey") }]}
            onChange={(v) => set((e) => { e.superStreamRouting = v; })}
          />
        )}
        <LinesField
          label={t("insp.routingKeys")} value={p.routingKeys}
          hint={isMqtt(p.protocol) ? t("insp.mqttTopicsHint") : p.exchange === DEFAULT_EXCHANGE_ID ? t("insp.routingKeysDefault") : toSuper ? t(`insp.routingKeysSuper.${p.superStreamRouting}`) : t("insp.routingKeysHint")}
          onCommit={(v) => set((e) => { const keys = v.filter((k, i) => k !== "" || i === 0); e.routingKeys = keys.length > 0 ? keys : [""]; })}
        />
        <SelectField label={t("insp.pattern")} info="pattern" value={p.pattern} options={patternOptions} onChange={(v) => set((e) => { e.pattern = v; })} />
        {(p.pattern === "constant" || p.pattern === "poisson") && (
          <NumberField label={t("insp.rate")} unit={t("unit.perSecond")} min={0.01} max={10000} step={0.01} value={p.rate} onCommit={(v) => set((e) => { e.rate = v ?? 1; })} />
        )}
        {p.pattern === "burst" && (
          <>
            <NumberField label={t("insp.burstSize")} min={1} value={p.burstSize} onCommit={(v) => set((e) => { e.burstSize = v ?? 1; })} />
            <NumberField label={t("insp.burstInterval")} unit="ms" min={1} value={p.burstIntervalMs} onCommit={(v) => set((e) => { e.burstIntervalMs = v ?? 1000; })} />
          </>
        )}
        <NumberField label={t("insp.limit")} min={1} nullable placeholder={t("insp.unlimited")} value={p.limit} onCommit={(v) => set((e) => { e.limit = v; })} />
      </Section>
      <Section title={t("insp.messageProps")}>
        <NumberField label={t("insp.bodySize")} unit="B" value={p.bodySize} onCommit={(v) => set((e) => { e.bodySize = v ?? 0; })} />
        <CheckField
          label={t("insp.persistent")} checked={isMqtt(p.protocol) ? p.mqttQos === 1 : p.protocol === "stream" || p.persistent}
          disabled={isMqtt(p.protocol) || p.protocol === "stream"} hint={isMqtt(p.protocol) || p.protocol === "stream" ? t("insp.setByProtocol") : undefined}
          onChange={(v) => set((e) => { e.persistent = v; })}
        />
        <NumberField label={t("insp.priority")} info="messagePriority" max={255} nullable placeholder={t("insp.noPriority")} value={p.priority} onCommit={(v) => set((e) => { e.priority = v; })} />
        <NumberField
          label={t(p.protocol === "mqtt5" ? "insp.messageExpiry" : "insp.expiration")} info="expiration" unit="ms" nullable placeholder={t("insp.unlimited")}
          value={p.protocol === "mqtt311" ? null : p.expiration} disabled={p.protocol === "mqtt311"} hint={p.protocol === "mqtt311" ? t("insp.mqtt311NoExpiry") : undefined}
          onCommit={(v) => set((e) => { e.expiration = v; })}
        />
        <NumberField
          label={t("insp.delay")} info="delay" unit="ms" nullable placeholder={t("insp.none")} value={p.delayMs}
          hint={s.topology.exchanges.some((x) => x.id === p.exchange && x.type === "x-delayed-message")
            ? t("insp.delayExchangeHint")
            : (gateReason(t, "qq.delayedMessages", s.rabbitmqVersion) ?? t("insp.delayHint"))}
          onCommit={(v) => set((e) => { e.delayMs = v; })}
        />
        <KeyValueField label={t("insp.headers")} hint={t("insp.headersHint")} value={p.headers} onCommit={(v) => set((e) => { e.headers = v; })} />
        {p.protocol === "amqp091" && (
          <CheckField label={t("insp.mandatory")} info="mandatory" hint={t("insp.mandatoryHint")} checked={p.mandatory} onChange={(v) => set((e) => { e.mandatory = v; })} />
        )}
        {p.protocol === "amqp10" && <p className="muted">{t("insp.amqp10Released")}</p>}
        {p.protocol === "stomp" && <p className="muted">{t("insp.stompDestination", { destination: stompDestination(s, p.exchange, p.routingKeys[0] ?? "") })}</p>}
        <CheckField
          label={t("insp.confirms")} info="confirms" checked={isMqtt(p.protocol) ? p.mqttQos === 1 : p.protocol === "stream" || (p.confirms && tx === null)}
          disabled={isMqtt(p.protocol) || p.protocol === "stream" || tx !== null}
          hint={isMqtt(p.protocol) || p.protocol === "stream" ? t("insp.setByProtocol") : tx !== null ? t("insp.confirmsOrTx") : undefined}
          onChange={(v) => set((e) => { e.confirms = v; })}
        />
        {p.protocol === "stream" && (
          <>
            <NumberField
              label={t("insp.subEntrySize")} info="subEntryBatching" min={2} max={1000} nullable placeholder={t("insp.off")} value={p.subEntrySize}
              disabled={gateReason(t, "stream.subEntryBatching", s.rabbitmqVersion) !== null}
              hint={gateReason(t, "stream.subEntryBatching", s.rabbitmqVersion) ?? t("insp.subEntryHint")} onCommit={(v) => set((e) => { e.subEntrySize = v; })}
            />
            <SelectField
              label={t("insp.compression")} value={p.compression} disabled={p.subEntrySize === null}
              options={COMPRESSIONS.map((c) => ({ value: c, label: c === "none" ? t("insp.none") : c }))}
              onChange={(v) => set((e) => { e.compression = v; })}
            />
          </>
        )}
        {p.protocol === "amqp091" && (
          <>
            <NumberField
              label={t("insp.txSize")} info="transactions" min={1} nullable placeholder={t("insp.off")} value={p.txSize}
              hint={t("insp.txSizeHint")} onCommit={(v) => set((e) => { e.txSize = v; })}
            />
            {tx !== null && (
              <NumberField
                label={t("insp.txRollback")} unit="%" max={100} value={Math.round(p.txRollback * 100)}
                onCommit={(v) => set((e) => { e.txRollback = (v ?? 0) / 100; })}
              />
            )}
          </>
        )}
        <LinesField
          label={t("insp.filterValues")} info="streamFilter" value={p.filterValues} disabled={filterGate !== null}
          hint={filterGate ?? t("insp.filterValuesHint")} onCommit={(v) => set((e) => { e.filterValues = v.filter((x) => x !== ""); })}
        />
      </Section>
      <RpcClient p={p} s={s} />
      <ClientConnection client={p} kind="producer" s={s} />
    </>
  );
}

// ------------------------------------------------------------------- consumer

function ConsumerInspector({ c, s }: { c: ConsumerSpec; s: Scenario }) {
  const { t } = useTranslation();
  const f = useFormat();
  const view = useSim((st) => st.snap?.consumers[c.id]);
  const set = (fn: (e: ConsumerSpec) => void): void => update((d) => { const e = d.clients.consumers.find((y) => y.id === c.id); if (e) fn(e); });
  const active = view?.active ?? c.active;
  const target = s.topology.queues.find((q) => q.id === c.queue);
  const stream = target !== undefined && isStreamType(target.type);
  const version = s.rabbitmqVersion;
  const filterGate = gateReason(t, "stream.filter.bloom", version);
  const sacGate = gateReason(t, "stream.singleActiveConsumer", version);
  const offsetOptions: Array<Option<StreamOffset>> = STREAM_OFFSETS.map((o) => ({ value: o, label: t(`offset.${o}`) }));
  const mqtt = isMqtt(c.protocol);
  const failOptions: Array<Option<FailureAction>> = c.protocol === "amqp10"
    ? [
      { value: "released", label: t("insp.failReleased") },
      { value: "modified", label: t("insp.failModified") },
      { value: "reject", label: t("insp.failRejected") },
      {
        value: "defer", label: t("insp.failDefer"),
        disabledReason: gateReason(t, "qq.deferredMessages", s.rabbitmqVersion) ?? (target?.type === "quorum" ? null : t("insp.quorumOnly")),
      },
    ]
    : [
      { value: "requeue", label: t("insp.failRequeue") },
      { value: "reject-requeue", label: t("insp.failRejectRequeue") },
      { value: "reject", label: t("insp.failReject") },
    ];
  const failValue: FailureAction = failOptions.some((o) => o.value === c.onFailure) ? c.onFailure : c.protocol === "amqp10" ? "released" : "requeue";
  const autoAck = mqtt ? c.mqttQos === 0 : c.protocol !== "stream" && c.autoAck;
  return (
    <>
      <Section title={t("insp.live")}>
        <dl className="stats">
          {stream && <Stat label={t("metrics.filteredOut")} value={f.num(view?.filteredOut ?? 0)} />}
          {stream && c.protocol === "amqp10" && c.amqpFilter !== "none" && <Stat label={t("metrics.brokerFiltered")} value={f.num(view?.brokerFiltered ?? 0)} />}
          <Stat label={t("metrics.delivered")} value={f.num(view?.delivered ?? 0)} />
          <Stat label={t("metrics.acked")} value={f.num(view?.acked ?? 0)} />
          <Stat label={t("metrics.requeued")} value={f.num(view?.requeued ?? 0)} />
          <Stat label={t("metrics.rejected")} value={f.num(view?.rejected ?? 0)} />
          <Stat label={t("metrics.unacked")} value={f.num(view?.unacked ?? 0)} />
          <Stat label={t("metrics.buffered")} value={f.num(view?.buffered ?? 0)} />
        </dl>
        {view?.subscription != null && <p className="muted">{t("insp.mqttQueue", { queue: view.subscription })}</p>}
        {c.protocol === "stomp" && target && <p className="muted">{t("insp.stompDestination", { destination: `/amq/queue/${target.name}` })}</p>}
        <button type="button" className="ctl small" aria-pressed={active} disabled={mqtt ? c.subscribeTo === null : c.queue === null} onClick={() => simSend({ type: "consumer", consumerId: c.id, active: !active })}>
          {active ? t("consumer.stop") : t("consumer.start")}
        </button>
      </Section>
      <Section title={t("insp.settings")}>
        <TextField label={t("insp.name")} value={c.name} onCommit={(v) => set((e) => { e.name = v; })} />
        {c.queue === null && c.subscribeTo === null && <SiteField s={s} value={c.site} onChange={(v) => set((e) => { e.site = v; e.node = null; })} />}
        <SelectField
          label={t("insp.protocol")} info={`protocol.${c.protocol}`} value={c.protocol} options={protocolOptions(t, version)}
          onChange={(v) => set((e) => { e.protocol = v; })}
        />
        <WebSocketField protocol={c.protocol} checked={c.webSocket} version={version} onChange={(v) => set((e) => { e.webSocket = v; })} />
        {mqtt ? (
          <>
            <SelectField
              label={t("insp.subscribeTo")} info="mqttSubscription" value={c.subscribeTo ?? NONE}
              options={[{ value: NONE, label: t("insp.none") }, ...s.topology.exchanges.filter((x) => x.type === "topic").map((x) => ({ value: x.id, label: x.name || x.id }))]}
              onChange={(v) => set((e) => { e.subscribeTo = v === NONE ? null : v; })}
            />
            <LinesField
              label={t("insp.topicFilters")} value={c.topicFilters} hint={t("insp.topicFiltersHint")}
              onCommit={(v) => set((e) => { const f2 = v.filter((x) => x !== ""); e.topicFilters = f2.length > 0 ? f2 : ["#"]; })}
            />
            <SelectField
              label={t("insp.mqttQos")} info="mqttQos" value={c.mqttQos === 0 ? "0" : "1"} options={QOS_OPTIONS}
              hint={t(`insp.mqttSubQos${c.mqttQos}`)} onChange={(v) => set((e) => { e.mqttQos = v === "0" ? 0 : 1; })}
            />
            {c.protocol === "mqtt5" && (
              <NumberField
                label={t("insp.sessionExpiry")} info="sessionExpiry" unit="s" min={1} nullable placeholder={t("insp.never")} value={c.sessionExpirySec}
                hint={t("insp.sessionExpiryHint")} onCommit={(v) => set((e) => { e.sessionExpirySec = v; })}
              />
            )}
          </>
        ) : (
          <SelectField
            label={t("insp.consumeFrom")} value={c.queue ?? NONE}
            options={[{ value: NONE, label: t("insp.none") }, ...s.topology.queues.map((q) => ({ value: q.id, label: q.name || q.id }))]}
            onChange={(v) => set((e) => { e.queue = v === NONE ? null : v; })}
          />
        )}
        <CheckField
          label={t("insp.autoAck")} info="autoAck" hint={mqtt || c.protocol === "stream" ? t("insp.setByProtocol") : t("insp.autoAckHint")}
          checked={autoAck} disabled={mqtt || c.protocol === "stream"} onChange={(v) => set((e) => { e.autoAck = v; })}
        />
        <NumberField label={t("insp.prefetch")} info="prefetch" hint={mqtt ? t("insp.mqttPrefetchHint") : t("insp.prefetchHint")} max={65535} value={c.prefetch} disabled={autoAck} onCommit={(v) => set((e) => { e.prefetch = v ?? 0; })} />
        <NumberField label={t("insp.processing")} unit="ms" value={c.processingMs} onCommit={(v) => set((e) => { e.processingMs = v ?? 0; })} />
        <SelectField
          label={t("insp.distribution")} value={c.processing}
          options={[{ value: "fixed", label: t("insp.fixed") }, { value: "exponential", label: t("insp.exponential") }]}
          onChange={(v) => set((e) => { e.processing = v; })}
        />
        <NumberField label={t("insp.failureRate")} unit="%" max={100} value={Math.round(c.failureRate * 100)} onCommit={(v) => set((e) => { e.failureRate = (v ?? 0) / 100; })} />
        <SelectField<FailureAction>
          label={t("insp.onFailure")} info={c.protocol === "amqp10" ? "amqp10Outcomes" : "onFailure"} value={failValue} disabled={autoAck || mqtt}
          hint={mqtt ? t("insp.mqttNoNack") : undefined} options={failOptions}
          onChange={(v) => set((e) => { e.onFailure = v; })}
        />
        {failValue === "defer" && (
          <>
            <NumberField
              label={t("insp.deferMs")} info="deferredMessages" unit="ms" min={1} value={c.deferMs}
              hint={t("insp.deferMsHint")} onCommit={(v) => set((e) => { e.deferMs = v ?? 10000; })}
            />
            <NumberField
              label={t("insp.claimAfterMs")} unit="ms" nullable placeholder={t("insp.never")} value={c.claimAfterMs}
              hint={t("insp.claimAfterHint")} onCommit={(v) => set((e) => { e.claimAfterMs = v; })}
            />
          </>
        )}
        <NumberField
          label={t("insp.consumerPriority")} info="consumerPriority" min={-1000} max={1000} value={c.priority}
          onCommit={(v) => set((e) => { e.priority = v ?? 0; })}
        />
        {!mqtt && (
          <CheckField label={t("insp.exclusiveConsumer")} info="exclusiveConsumer" checked={c.exclusive} onChange={(v) => set((e) => { e.exclusive = v; })} />
        )}
        {c.protocol === "amqp091" && (
          <CheckField
            label={t("insp.globalQos")} info="globalQos" checked={c.globalQos}
            hint={featureStatus("consumer.globalQos", s.rabbitmqVersion) === "deprecated" ? t("insp.globalQosDeprecated") : t("insp.globalQosHint")}
            onChange={(v) => set((e) => { e.globalQos = v; })}
          />
        )}
        <CheckField label={t("insp.startActive")} checked={c.active} onChange={(v) => set((e) => { e.active = v; })} />
      </Section>
      {stream && (
        <Section title={t("insp.streamConsumer")} info="streamConsumer">
          {(c.autoAck || c.prefetch === 0) && <p className="note">{t("insp.streamNeedsAck")}</p>}
          <SelectField
            label={t("insp.offset")} info="streamOffset" value={c.offset} options={offsetOptions}
            onChange={(o) => set((e) => { e.offset = o; })}
          />
          {(c.offset === "offset" || c.offset === "timestamp") && (
            <NumberField
              label={c.offset === "offset" ? t("insp.offsetValue") : t("insp.offsetTimestamp")} unit={c.offset === "timestamp" ? "s" : undefined}
              value={c.offsetValue} onCommit={(n) => set((e) => { e.offsetValue = n ?? 0; })}
            />
          )}
          <LinesField
            label={t("insp.filters")} info="streamFilter" value={c.filters} disabled={filterGate !== null}
            hint={filterGate ?? t("insp.filtersHint")} onCommit={(x) => set((e) => { e.filters = x.filter((y) => y !== ""); })}
          />
          <CheckField
            label={t("insp.matchUnfiltered")} checked={c.matchUnfiltered} disabled={filterGate !== null || c.filters.length === 0}
            onChange={(b) => set((e) => { e.matchUnfiltered = b; })}
          />
          {c.protocol === "amqp10" && <AmqpFilterFields c={c} version={version} set={set} />}
          <TextField
            label={t("insp.consumerName")} info="streamConsumerName" mono hint={t("insp.consumerNameHint")} value={c.group ?? ""}
            onCommit={(n) => set((e) => { e.group = n.trim() === "" ? null : n.trim(); })}
          />
          <CheckField
            label={t("insp.singleActiveConsumer")} info="sac" checked={c.singleActive} disabled={sacGate !== null || c.group === null}
            hint={sacGate ?? t("insp.streamSacHint")} onChange={(b) => set((e) => { e.singleActive = b; })}
          />
          <CheckField
            label={t("insp.trackOffsets")} info="offsetTracking" checked={c.trackOffsets} disabled={c.group === null}
            hint={t("insp.trackOffsetsHint")} onChange={(b) => set((e) => { e.trackOffsets = b; })}
          />
        </Section>
      )}
      <Section title={t("rpc.title")} info="rpcServer">
        <CheckField label={t("rpc.reply")} checked={c.reply} hint={t("rpc.replyHint")} onChange={(x) => set((e) => { e.reply = x; })} />
      </Section>
      <ClientConnection client={c} kind="consumer" s={s} />
    </>
  );
}

// ---------------------------------------------------------------------- edges

function EdgeInspector({ edgeId, s }: { edgeId: string; s: Scenario }) {
  const { t } = useTranslation();
  const f = useFormat();
  const hits = useSim((st) => st.snap?.bindings);
  const edge = buildEdges(s).find((e) => e.id === edgeId);
  if (!edge) return <p className="muted">{t("insp.gone")}</p>;
  if (edge.variant === "shovel" || edge.variant === "federation") return <LinkInspector linkId={edgeId.slice(2)} s={s} />;
  const nameOf = (id: string): string =>
    s.topology.queues.find((q) => q.id === id)?.name ?? s.topology.exchanges.find((e) => e.id === id)?.name ??
    s.clients.producers.find((p) => p.id === id)?.name ?? s.clients.consumers.find((c) => c.id === id)?.name ?? id;
  const b = edge.bindingId !== null ? s.topology.bindings.find((x) => x.id === edge.bindingId) : undefined;
  const src = b ? s.topology.exchanges.find((x) => x.id === b.source) : undefined;
  const setB = (fn: (e: NonNullable<typeof b>) => void): void => update((d) => { const e = d.topology.bindings.find((y) => y.id === b?.id); if (e) fn(e); });
  const withX = gateReason(t, "exchange.headers.withX", s.rabbitmqVersion);
  const xMatch = typeof b?.arguments["x-match"] === "string" ? b.arguments["x-match"] : "all";
  return (
    <>
      <p className="insp-route">
        <button type="button" className="link" onClick={() => select({ type: "node", id: edge.source })}>{nameOf(edge.source)}</button>
        <span aria-hidden="true"> → </span><span className="sr-only">{t("insp.to")}</span>
        <button type="button" className="link" onClick={() => select({ type: "node", id: edge.target })}>{nameOf(edge.target)}</button>
      </p>
      <p className="muted">{t(`edgeHelp.${edge.variant}`)}</p>
      {b && src && (
        <Section title={t("insp.binding")} info="binding">
          <dl className="stats"><Stat label={t("insp.routed")} value={f.num(hits?.[b.id] ?? 0)} /></dl>
          <TextField
            label={src.type === "x-consistent-hash" ? t("insp.weight") : t("insp.routingKey")} mono value={b.routingKey}
            disabled={src.type === "fanout" || src.type === "headers" || src.type === "x-local-random" || src.type === "x-recent-history"}
            hint={
              src.type === "topic" || (src.type === "x-delayed-message" && src.delayedType === "topic") ? t("insp.topicHint")
              : src.type === "x-consistent-hash" ? t("insp.weightHint")
              : src.type === "fanout" || src.type === "headers" || src.type === "x-local-random" || src.type === "x-recent-history" ? t("insp.keyIgnored", { type: src.type })
              : undefined
            }
            onCommit={(v) => setB((e) => { e.routingKey = v; })}
          />
          {src.type === "headers" && (
            <>
              <SelectField
                label="x-match" info="xMatch" value={xMatch}
                options={[
                  { value: "all", label: "all" }, { value: "any", label: "any" },
                  { value: "all-with-x", label: "all-with-x", disabledReason: withX },
                  { value: "any-with-x", label: "any-with-x", disabledReason: withX },
                ]}
                onChange={(v) => setB((e) => { e.arguments = { ...e.arguments, "x-match": v }; })}
              />
              <KeyValueField label={t("insp.matchHeaders")} hint={t("insp.matchHeadersHint")} value={b.arguments} omit={["x-match"]} onCommit={(v) => setB((e) => { e.arguments = v; })} />
            </>
          )}
        </Section>
      )}
      <button type="button" className="ctl small danger" onClick={() => removeEdge(edgeId)}>{t("insp.disconnect")}</button>
      {b && <ProblemsFor id={b.id} />}
    </>
  );
}

// -------------------------------------------------------------------- message

function MessageInspector({ queueId, messageId }: { queueId: string; messageId: number }) {
  const { t } = useTranslation();
  const f = useFormat();
  const live = useSim((st) => st.snap?.queues[queueId]?.messages.find((m) => m.id === messageId));
  // Keep showing the last known copy after the message left the queue.
  const [last, setLast] = useState<MessageView | undefined>(live);
  if (live && live !== last) setLast(live);
  const m = live ?? last;
  if (!m) return <p className="muted">{t("insp.messageGone")}</p>;
  const headers = Object.entries(m.properties.headers ?? {});
  return (
    <>
      {!live && <p className="note">{t("insp.messageLeft")}</p>}
      <dl className="props">
        <dt>{t("insp.exchange")}</dt><dd className="mono">{m.exchange === "" ? t("exchange.defaultName") : m.exchange}</dd>
        <dt>{t("insp.routingKey")}</dt><dd className="mono">{m.routingKey === "" ? '""' : m.routingKey}</dd>
        <dt>{t("insp.priority")}</dt><dd className="mono">{m.properties.priority ?? "-"}</dd>
        <dt>{t("insp.expiration")}</dt><dd className="mono">{m.properties.expiration ?? "-"}</dd>
        <dt>{t("insp.deliveryMode")}</dt><dd className="mono">{m.properties.deliveryMode ?? "-"}</dd>
        <dt>{t("insp.redelivered")}</dt><dd>{m.redelivered ? t("insp.yes") : t("insp.no")}</dd>
        <dt>{t("insp.enqueuedAt")}</dt><dd className="mono">{f.time(m.enqueuedAt)}</dd>
        <dt>{t("insp.expiresAt")}</dt><dd className="mono">{m.expiresAt === null ? "-" : f.time(m.expiresAt)}</dd>
        <dt>{t("insp.bodySize")}</dt><dd className="mono">{f.bytes(m.bodySize)}</dd>
      </dl>
      <h4>{t("insp.headers")}</h4>
      {headers.length === 0 ? <p className="muted">{t("insp.none")}</p> : (
        <pre className="headers">{headers.map(([k, v]) => `${k}: ${JSON.stringify(v, null, 2)}`).join("\n")}</pre>
      )}
      <button type="button" className="ctl small" onClick={() => select({ type: "node", id: queueId })}>{t("insp.backToQueue")}</button>
    </>
  );
}

// ----------------------------------------------------------------- scenario

function ScenarioInspector({ s }: { s: Scenario }) {
  const { t } = useTranslation();
  return (
    <>
      <Section title={t("insp.scenario")}>
        <TextField label={t("insp.name")} value={s.name} onCommit={(v) => update((d) => { d.name = v; })} />
        <NumberField label={t("insp.seed")} hint={t("insp.seedHint")} max={4294967295} value={s.seed} onCommit={(v) => update((d) => { d.seed = v ?? 1; })} />
        <button type="button" className="ctl small" onClick={align}>{t("canvas.align")}</button>
      </Section>
      <p className="muted">{t("insp.nothingSelected")}</p>
      <BrokerSettings s={s} />
      <PoliciesSection s={s} />
    </>
  );
}

/**
 * RPC client: reply_to as direct reply-to (no queue, AMQP 0-9-1) or a reply queue.
 * https://www.rabbitmq.com/docs/direct-reply-to
 */
function RpcClient({ p, s }: { p: ProducerSpec; s: Scenario }) {
  const { t } = useTranslation();
  const f = useFormat();
  const view = useSim((st) => st.snap?.producers[p.id]);
  const set = (fn: (e: ProducerSpec) => void): void => update((d) => { const e = d.clients.producers.find((y) => y.id === p.id); if (e) fn(e); });
  const options: Array<Option<string>> = [
    { value: "", label: t("rpc.none") },
    { value: DIRECT_REPLY_TO, label: t("rpc.direct"), disabledReason: p.protocol === "amqp091" ? null : t("rpc.amqpOnly") },
    ...s.topology.queues.filter((q) => (q.type === "classic" || q.type === "quorum") && q.name !== "").map((q) => ({ value: q.id, label: q.name })),
  ];
  return (
    <Section title={t("rpc.title")} info="rpc">
      <SelectField label={t("rpc.replyTo")} value={p.replyTo ?? ""} options={options} onChange={(x) => set((e) => { e.replyTo = x === "" ? null : x; })} />
      {p.replyTo === DIRECT_REPLY_TO && (
        <dl className="stats">
          <Stat label={t("rpc.replies")} value={f.num(view?.replies ?? 0)} />
          <Stat label={t("rpc.latency")} value={view?.replyLatency == null ? "–" : f.ms(view.replyLatency)} />
        </dl>
      )}
    </Section>
  );
}

function setBroker(fn: (e: Scenario["broker"]) => void): void {
  update((d) => { fn(d.broker); });
}

function BrokerSettings({ s }: { s: Scenario }) {
  const { t } = useTranslation();
  const f = useFormat();
  const view = useSim((st) => st.snap?.broker);
  const v = s.rabbitmqVersion;
  const b = s.broker;
  const sizeGate = gateReason(t, "broker.maxMessageSize", v);
  const limitGate = gateReason(t, "broker.vhostLimits", v);
  const eventGate = gateReason(t, "plugin.eventExchange", v);
  const interceptGate = gateReason(t, "broker.interceptors", v);
  const defaultSize = effectiveMaxMessageSize(v, null);
  return (
    <Section title={t("insp.broker")} info="broker">
      {view && (
        <dl className="stats">
          <Stat label={t("insp.memoryUsed")} value={f.bytes(view.memory)} />
          <Stat label={t("insp.diskUsed")} value={f.bytes(view.disk)} />
        </dl>
      )}
      {view && view.alarms.length > 0 && <p className="note" role="status">{t("broker.alarmActive", { resources: view.alarms.map((r) => t(`broker.resource.${r}`)).join(", ") })}</p>}
      <NumberField
        label={t("insp.memoryLimit")} info="alarms" unit="B" min={1} nullable placeholder={t("insp.noAlarm")} value={b.memoryLimit}
        hint={t("insp.budgetHint")} onCommit={(x) => setBroker((e) => { e.memoryLimit = x; })}
      />
      <NumberField
        label={t("insp.diskLimit")} info="alarms" unit="B" min={1} nullable placeholder={t("insp.noAlarm")} value={b.diskLimit}
        onCommit={(x) => setBroker((e) => { e.diskLimit = x; })}
      />
      <NumberField
        label={t("insp.maxMessageSize")} info="maxMessageSize" unit="B" min={1} nullable disabled={sizeGate !== null}
        placeholder={defaultSize === null ? t("insp.unlimited") : `${f.num(defaultSize / 1_048_576)} MiB`}
        hint={sizeGate ?? t("insp.maxMessageSizeHint")} value={b.maxMessageSize} onCommit={(x) => setBroker((e) => { e.maxMessageSize = x; })}
      />
      <NumberField
        label={t("insp.maxQueues")} info="vhostLimits" nullable disabled={limitGate !== null} placeholder={t("insp.unlimited")}
        hint={limitGate ?? undefined} value={b.maxQueues} onCommit={(x) => setBroker((e) => { e.maxQueues = x; })}
      />
      <NumberField
        label={t("insp.maxConnections")} info="vhostLimits" nullable disabled={limitGate !== null} placeholder={t("insp.unlimited")}
        hint={limitGate ?? t("insp.maxConnectionsHint")} value={b.maxConnections} onCommit={(x) => setBroker((e) => { e.maxConnections = x; })}
      />
      <CheckField
        label={t("insp.eventExchange")} info="eventExchange" disabled={eventGate !== null} checked={b.eventExchange}
        hint={eventGate ?? t("insp.eventExchangeHint")} onChange={(x) => setBroker((e) => { e.eventExchange = x; })}
      />
      <CheckField
        label={t("insp.interceptTimestamp")} info="interceptors" disabled={interceptGate !== null} checked={b.interceptors.timestamp}
        hint={interceptGate ?? undefined} onChange={(x) => setBroker((e) => { e.interceptors.timestamp = x; })}
      />
      <CheckField
        label={t("insp.interceptNode")} info="interceptors" disabled={interceptGate !== null} checked={b.interceptors.routingNode}
        onChange={(x) => setBroker((e) => { e.interceptors.routingNode = x; })}
      />
      <CheckField
        label={t("insp.interceptOverwrite")} disabled={interceptGate !== null} checked={b.interceptors.overwrite}
        onChange={(x) => setBroker((e) => { e.interceptors.overwrite = x; })}
      />
      <SelectField
        label={t("insp.mqttDurableQueueType")} info="mqttDurableQueueType" value={b.mqttDurableQueueType}
        options={[
          { value: "classic", label: "classic" },
          { value: "quorum", label: "quorum", disabledReason: gateReason(t, "protocol.mqttQuorum", v) },
        ]}
        onChange={(x) => setBroker((e) => { e.mqttDurableQueueType = x; })}
      />
    </Section>
  );
}

// --------------------------------------------------------------------- shell

/** `onClose`: shown as a drawer (narrow layouts). `onCollapse`: docked at the side. */
export function Inspector({ onClose, onCollapse }: { onClose?: () => void; onCollapse?: () => void }) {
  const { t } = useTranslation();
  const s = useEditor((st) => st.scenario);
  const sel = useEditor((st) => st.selection);
  const marked = useEditor((st) => st.marked);

  let title = t("insp.title");
  let body: ReactNode = <ScenarioInspector s={s} />;
  let removable: string | null = null;
  let info: [string, string] | null = null;
  if (sel?.type === "node") {
    const x = s.topology.exchanges.find((e) => e.id === sel.id);
    const q = s.topology.queues.find((e) => e.id === sel.id);
    const p = s.clients.producers.find((e) => e.id === sel.id);
    const c = s.clients.consumers.find((e) => e.id === sel.id);
    removable = sel.id;
    if (x) { title = `${t("kind.exchange")} ${x.name}`; info = ["exchange", t("kind.exchange")]; body = <ExchangeInspector key={x.id} x={x} s={s} />; }
    else if (q) { title = `${t(`queueType.${q.type}`)} ${q.name}`; info = [`queue.${q.type}`, t(`queueType.${q.type}`)]; body = isStreamType(q.type) ? <StreamInspector key={q.id} q={q} s={s} /> : <QueueInspector key={q.id} q={q} s={s} />; }
    else if (p) { title = `${t("kind.producer")} ${p.name}`; info = ["producer", t("kind.producer")]; body = <ProducerInspector key={p.id} p={p} s={s} />; }
    else if (c) { title = `${t("kind.consumer")} ${c.name}`; info = ["consumer", t("kind.consumer")]; body = <ConsumerInspector key={c.id} c={c} s={s} />; }
    else removable = null;
  } else if (sel?.type === "edge") {
    title = t("insp.connection");
    body = <EdgeInspector key={sel.id} edgeId={sel.id} s={s} />;
  } else if (sel?.type === "message") {
    title = t("insp.messageN", { id: sel.messageId });
    body = <MessageInspector key={`${sel.queueId}:${sel.messageId}`} queueId={sel.queueId} messageId={sel.messageId} />;
  }

  return (
    <aside className="inspector" aria-labelledby="insp-title">
      <div className="insp-head">
        <h2 id="insp-title">{title}</h2>
        {info !== null && <InfoTip topic={info[0]} title={info[1]} />}
        {onClose && <button type="button" className="ctl icon small" onClick={onClose} aria-label={t("insp.close")}>×</button>}
        {onCollapse && (
          <button type="button" id="inspector-toggle" className="ctl icon small" aria-expanded="true" onClick={onCollapse} aria-label={t("insp.collapse")} title={t("insp.collapse")}>
            <IconChevron to="right" />
          </button>
        )}
      </div>
      <div className="insp-body">
        {marked.length > 0 && (
          <div className="insp-multi" role="status">
            <p>{t("insp.multiSelected", { count: marked.length + 1 })}</p>
            <button type="button" className="ctl small danger" onClick={() => removeNodes(selectedNodes())}>{t("insp.deleteAll", { count: marked.length + 1 })}</button>
          </div>
        )}
        {sel?.type === "node" && <ProblemsFor id={sel.id} />}
        {body}
        {removable !== null && (
          <button type="button" className="ctl small danger" onClick={() => removeNode(removable)}>{t("insp.delete")}</button>
        )}
      </div>
    </aside>
  );
}
