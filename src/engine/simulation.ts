/**
 * A simulation run: one broker (vhost) plus producers and consumers driven by
 * the discrete-event scheduler. Pure and deterministic; the UI drives the
 * virtual clock from a Web Worker.
 */
import {
  type AlarmResource, type BrokerEvent, Broker, type DeclareWarning, type Delivery, DIRECT_REPLY_TO, EVENT_EXCHANGE, type QueueDeleteReason, type StreamConsumeOptions,
} from "./broker";
import { featureStatus, isAvailable } from "./features";
import { AmqpError, type Arguments, type BindingDef, type HeaderValue, type Message, type MessageProperties } from "./model";
import { compileSql, propertyFilterMatches } from "./filters";
import type { OffsetSpec, StreamQueue } from "./queues/stream";
import type { QueuedMessage } from "./queues/queue";
import { Rng } from "./rng";
import { partitionFor } from "./routing/murmur3";
import {
  type ClientProtocol,
  type ConsumerSpec,
  DEFAULT_EXCHANGE_ID,
  type LinkSpec,
  type Mirroring,
  type ProducerSpec,
  type QueueSpec,
  type Scenario,
  type BindingSpec,
  effectiveExchangeArguments,
  effectiveQueueArguments,
  isMqtt,
  scenarioForSite,
  siteOf,
} from "./scenario";
import { matchingPolicy } from "./policies";
import type { FeatureId } from "./features";
import { Cluster, type ClusterChange, type MemberRole, type NodeState, type ReplicaKind } from "./cluster";
import type { ClusterAction } from "./scenario";
import { type ScheduledEvent, Scheduler } from "./scheduler";

// ------------------------------------------------------------------ edge ids

/** Ids of the visual connections, shared by engine (pulses) and UI (edges). */
export const edgeIds = {
  producer: (producerId: string): string => `p:${producerId}`,
  /** Producer publishing through the default exchange straight to a queue. */
  producerDirect: (producerId: string, queueId: string): string => `p:${producerId}>${queueId}`,
  binding: (bindingId: string): string => `b:${bindingId}`,
  consumer: (consumerId: string): string => `c:${consumerId}`,
  deadLetter: (queueId: string): string => `d:${queueId}`,
  alternate: (exchangeId: string): string => `a:${exchangeId}`,
  link: (linkId: string): string => `l:${linkId}`,
};

// --------------------------------------------------------------------- types

export interface SimIssue {
  /** Node or binding id the issue belongs to. */
  target: string;
  severity: "error" | "warning";
  code: string;
  params: Record<string, string | number>;
}

export type TraceType =
  | "published" | "routed" | "unroutable" | "returned" | "enqueued" | "publish-rejected" | "confirm-nack"
  | "delivered" | "acked" | "nacked" | "requeued" | "dead-lettered" | "discarded" | "purged"
  | "publish-error" | "consumer-started" | "consumer-cancelled" | "client-dropped"
  | "dead-letter-pending" | "consumer-timeout" | "active-consumer"
  | "appended" | "retention" | "chunk-skipped" | "client-filtered"
  | "delayed" | "alarm" | "broker-event" | "connection-refused" | "publisher-blocked" | "publisher-unblocked"
  | "unroutable-released" | "subscribed" | "link-transferred" | "link-dropped" | "link-done" | "link-error"
  | "node-state" | "partition" | "leader-lost" | "leader-elected" | "quorum-lost" | "mirror-promoted" | "mirror-added"
  | "member-added" | "member-removed" | "node-restarted" | "messages-lost" | "queue-unavailable"
  | "client-disconnected" | "client-reconnected" | "consumer-waiting" | "rpc-reply" | "rpc-received"
  | "queue-deleted" | "queue-redeclared" | "tx-committed" | "tx-rolled-back"
  | "deferred" | "deferral-claimed" | "deferral-expired" | "history-replayed"
  | "wan-disconnected" | "wan-connected" | "link-disconnected" | "link-connected";

export interface TraceEvent {
  seq: number;
  time: number;
  type: TraceType;
  messageId: number | null;
  params: Record<string, string | number | boolean>;
  /** Cluster the event happened in (a site id); absent for the main cluster. */
  site?: string;
}

export interface Pulse {
  edge: string;
  kind: "msg" | "dead";
  /** The message this hop belongs to, or null. */
  message: number | null;
  /**
   * Order of the hop within the message's journey (publish, routing depth, delivery, dead lettering).
   * Several broker steps happen at the same virtual instant; the UI starts a hop only after the
   * message's earlier hops have arrived, so a capsule reaches the queue before it leaves for a consumer.
   */
  stage: number;
}

export interface MessageView {
  id: number;
  /** Stream offset, or null for queues. */
  offset: number | null;
  /** Quorum queues: failed deliveries so far. */
  deliveryCount: number;
  /** Not deliverable before this time (delayed messages and retries), or null. */
  availableAt: number | null;
  exchange: string;
  routingKey: string;
  priority: number;
  redelivered: boolean;
  enqueuedAt: number;
  expiresAt: number | null;
  bodySize: number;
  properties: MessageProperties;
}

/** One stream: offsets, retention and consumer positions. */
export interface StreamView {
  name: string;
  /** Oldest retained offset (the retention boundary). */
  first: number;
  /** Offset of the next message. */
  next: number;
  messages: number;
  bytes: number;
  chunks: number;
  /** First offset of every segment. */
  segments: number[];
  /** Next offset each consumer reads, by consumer id. */
  cursors: Record<string, number>;
  /** Offsets stored on the broker, by consumer name. */
  stored: Record<string, number>;
}

export interface QueueView {
  name: string;
  type: "classic" | "quorum" | "stream" | "super-stream";
  /** Streams: the stream; super streams: one per partition. Empty for queues. */
  streams: StreamView[];
  ready: number;
  /** Messages held back by delayed retry or delivery time. */
  delayed: number;
  /** Deferred messages waiting for a claim or their deadline (quorum 4.4). */
  deferred: number;
  /** Dead letters waiting for their target (at-least-once). */
  pendingDeadLetters: number;
  /** Effective delivery limit, or null. */
  deliveryLimit: number | null;
  /** Single active consumer currently receiving (consumer id), or null. */
  activeConsumer: string | null;
  unacked: number;
  readyBytes: number;
  enqueued: number;
  delivered: number;
  acked: number;
  deadLettered: number;
  dropped: number;
  rejectedPublish: number;
  /** First ready messages in delivery order. */
  messages: MessageView[];
}

export interface ProducerView {
  published: number;
  unroutable: number;
  returned: number;
  nacked: number;
  stopped: boolean;
  /** Waiting because a resource alarm blocks publishing connections. */
  blocked: boolean;
  /** Cluster: node the client is connected to, or null while disconnected. */
  node: string | null;
  /** RPC: replies received through direct reply-to, and their mean round trip in ms. */
  replies: number;
  replyLatency: number | null;
}

/** Broker-wide view: resource usage against the scenario's budgets, alarms, held messages. */
export interface BrokerView {
  memory: number;
  disk: number;
  alarms: AlarmResource[];
  /** Messages held by delayed-message exchanges, by exchange id. */
  delayed: Record<string, number>;
}

export interface ConsumerView {
  active: boolean;
  /** Cluster: node the client is connected to, or null while disconnected. */
  node: string | null;
  /** Wants to consume but cannot reach its queue (leader on the other side, no quorum). */
  waiting: boolean;
  /** Stream deliveries the client dropped because they did not match its filter. */
  filteredOut: number;
  /** Stream messages the broker did not send because of an AMQP filter expression. */
  brokerFiltered: number;
  delivered: number;
  acked: number;
  requeued: number;
  rejected: number;
  unacked: number;
  /** Deliveries waiting in the client (relevant with auto-ack). */
  buffered: number;
  busy: boolean;
  /** MQTT: the subscription queue the plugin declared, and its ready messages. */
  subscription: string | null;
  subscriptionReady: number;
}

/** Why a queue of the scenario does not exist right now. */
export type QueueAbsence = QueueDeleteReason | "not-declared";

export interface SimState {
  time: number;
  queues: Record<string, QueueView>;
  /** Queues that do not exist right now, by queue id: deleted by the broker, or not declared yet. */
  deletedQueues: Record<string, QueueAbsence>;
  producers: Record<string, ProducerView>;
  consumers: Record<string, ConsumerView>;
  /** Messages routed through each binding. */
  bindings: Record<string, number>;
  issues: SimIssue[];
  /** True if anything is scheduled (producers active, consumers busy, TTLs pending). */
  hasPendingWork: boolean;
  broker: BrokerView;
  links: Record<string, LinkView>;
  /** Null without a simulated cluster. */
  cluster: ClusterView | null;
  /** Further clusters by site id. */
  sites: Record<string, SiteView>;
  /** Clusters cut off by a WAN outage (site ids; "" is the main cluster). */
  disconnected: string[];
}

export interface SiteView {
  broker: BrokerView;
  cluster: ClusterView | null;
}

export interface SimDrain {
  events: TraceEvent[];
  pulses: Pulse[];
}

const MESSAGE_VIEW_LIMIT = 20;
const TRACE_BUFFER = 5000;
const PULSE_BUFFER = 400;
/** Messages whose last animation stage is remembered. */
const STAGE_MEMORY = 4000;

interface ProducerRt {
  spec: ProducerSpec;
  exchange: string | null;
  /** Binding keys of the target super stream (hash routing), or null. */
  partitions: string[] | null;
  /** Routing key before hash routing picked a partition (trace only). */
  hashedKey: string | null;
  sent: number;
  keyIndex: number;
  view: ProducerView;
  /** The target is a delayed-message exchange: the delay goes into x-delay. */
  delayedExchange: boolean;
  /** RPC client: direct reply-to consumer tag, reply_to value, and send times by correlation id. */
  replyTag: string | null;
  replyTo: string | null;
  pending: Map<string, number>;
  latencySum: number;
  /** Messages published in the open transaction, sent at tx.commit. */
  tx: Array<{ key: string; props: MessageProperties }>;
}

interface ConsumerRt {
  spec: ConsumerSpec;
  queueName: string | null;
  /** Broker consumer tags: one, or one per partition of a super stream. Empty when stopped. */
  tags: string[];
  buffer: Delivery[];
  current: Delivery | null;
  timer: ScheduledEvent | null;
  view: Omit<ConsumerView, "unacked" | "buffered" | "busy" | "active" | "subscription" | "subscriptionReady" | "node" | "waiting">;
  /** The user (or the scenario) wants it to consume; the cluster may still keep it waiting. */
  wanted: boolean;
  waiting: boolean;
  /** Streams: the consumer reads with a client-side filter. */
  stream: boolean;
  /** MQTT subscription queue, or null. */
  subscription: string | null;
}

interface LinkRt {
  spec: LinkSpec;
  /** Queue the link consumes from (for exchange federation: its internal queue). */
  queue: string | null;
  /** Where it republishes: exchange name ("" = default exchange) and fixed routing key or null. */
  exchange: string;
  routingKey: string | null;
  tag: string | null;
  transferred: number;
  inFlight: number;
  done: boolean;
  /** Destination in another cluster, or null. */
  remote: RemoteTarget | null;
}

/** Where a link in one cluster delivers into another cluster. */
export interface RemoteTarget {
  /** Destination exchange name ("" = default exchange) and fixed routing key or null. */
  exchange: string;
  routingKey: string | null;
  /** Exchange federation: bindings of the downstream exchange. */
  bindings: BindingSpec[];
  /** Name of the destination cluster (federation x-received-from uri). */
  cluster: string;
  publish: (exchange: string, routingKey: string, properties: MessageProperties, bodySize: number) => void;
  /** Queue federation: the downstream queue has consumers. */
  wanted: () => boolean;
  /** The WAN between both clusters is up. */
  reachable: () => boolean;
}

/** How a cluster simulation sits in a simulation of several clusters. */
export interface SiteContext {
  scheduler: Scheduler;
  /** Trace sequence shared by all clusters. */
  counter: { seq: number };
  siteId: string | null;
  firstMessageId: number;
  /** Resolves link destinations in other clusters; null when this is the only cluster. */
  remote: ((spec: LinkSpec) => RemoteTarget | null) | null;
  /** Called when consumers change, so other clusters can start or stop queue federation. */
  consumersChanged: () => void;
}

export interface ClusterNodeView {
  id: string;
  name: string;
  az: string | null;
  state: NodeState;
  /** Partition group index (0 when the network is whole). */
  group: number;
  clients: number;
  leaders: number;
}

export interface ReplicaView {
  queue: string;
  /** Scenario queue id (super stream partitions map to their super stream). */
  queueId: string | null;
  kind: ReplicaKind;
  members: Array<{ node: string; role: MemberRole }>;
  leader: string | null;
  term: number;
  available: boolean;
  electing: boolean;
}

export interface ClusterView {
  nodes: ClusterNodeView[];
  partitioned: boolean;
  replicas: ReplicaView[];
  handling: string | null;
  metadataStore: "mnesia" | "khepri";
}

export interface LinkView {
  transferred: number;
  inFlight: number;
  running: boolean;
  done: boolean;
}

/** Time a client waits before it reconnects after losing its node, in ms. */
const RECONNECT_MS = 3000;
/** mqtt.max_session_expiry_interval_seconds default. */
const MAX_SESSION_EXPIRY_SEC = 86400;
/** Connection that declares the topology (never closes). */
const DECLARING_CONNECTION = "declarer";

/** Feature that a client protocol needs, or null for protocols every version has. */
function protocolFeature(p: ClientProtocol): FeatureId | null {
  if (p === "amqp10") return "protocol.amqp10.core";
  if (p === "mqtt5") return "protocol.mqtt5";
  if (p === "stream") return "queue.stream";
  return null;
}

/**
 * MQTT topics use / between levels, AMQP routing keys use dots: the MQTT plugin swaps the two
 * characters, and the filter wildcard + becomes *. # stays #.
 * https://www.rabbitmq.com/docs/mqtt#topic-level-separator-and-wildcards
 */
export function mqttToRoutingKey(topic: string, filter = false): string {
  return topic.split("/").map((level) => {
    if (filter && level === "+") return "*";
    return level.replaceAll(".", "/");
  }).join(".");
}

/** Name of the queue the MQTT plugin declares for a subscription. */
export function mqttSubscriptionQueue(clientId: string, qos: 0 | 1): string {
  return `mqtt-subscription-${clientId}qos${qos}`;
}

type QueueCounters = Omit<
  QueueView,
  "name" | "type" | "streams" | "ready" | "delayed" | "deferred" | "pendingDeadLetters" | "deliveryLimit" | "activeConsumer" | "unacked" | "readyBytes" | "messages"
>;

function bindingKey(source: string, destinationType: string, destination: string, routingKey: string, args: unknown): string {
  return `${source}\u0000${destinationType}\u0000${destination}\u0000${routingKey}\u0000${JSON.stringify(args)}`;
}

function describeError(e: unknown): { reply: number; detail: string } {
  if (e instanceof AmqpError) return { reply: e.code, detail: e.message };
  return { reply: 541, detail: e instanceof Error ? e.message : String(e) };
}

// ---------------------------------------------------------------- simulation

/** One cluster (or single broker) of a scenario. */
export class ClusterSimulation {
  readonly scheduler: Scheduler;
  readonly broker: Broker;
  private readonly ctx: SiteContext;
  private readonly exchangeNames = new Map<string, string>();
  /** Links whose destination is in another cluster; connected once every cluster exists. */
  private readonly pendingRemote: LinkSpec[] = [];
  /** Link of another cluster publishing into this one (trace attribution). */
  private remotePublisher: { id: string; name: string } | null = null;
  readonly issues: SimIssue[] = [];
  private readonly rng: Rng;
  private readonly scenario: Scenario;

  /** Queue id -> actual queue name (server-named queues get a generated name). */
  private readonly queueNames = new Map<string, string>();
  /** Super stream id -> partition stream names. */
  private readonly superPartitions = new Map<string, string[]>();
  private readonly queueIdByName = new Map<string, string>();
  private readonly exchangeIdByName = new Map<string, string>();
  private readonly bindingIdByKey = new Map<string, string>();
  private readonly bindingHits = new Map<string, number>();
  private readonly queueCounters = new Map<string, QueueCounters>();
  /** Queues the broker deleted by itself, by queue id. */
  private deleted: Record<string, QueueAbsence> = {};
  private readonly producers = new Map<string, ProducerRt>();
  private readonly consumers = new Map<string, ConsumerRt>();
  private readonly links = new Map<string, LinkRt>();
  private cluster: Cluster | null = null;
  /** Node each client is connected to (null while disconnected). */
  private readonly clientNode = new Map<string, string | null>();
  private clusterTimer: ScheduledEvent | null = null;
  private readonly linkByTag = new Map<string, LinkRt>();
  /** Set while a link republishes, so the trace names the link as publisher. */
  private linkPublishing: LinkRt | null = null;
  private readonly consumerByTag = new Map<string, ConsumerRt>();

  private trace: TraceEvent[] = [];
  private pulses: Pulse[] = [];
  /** Last pulse stage per message (bounded; oldest entries go first). */
  private readonly stageOf = new Map<number, number>();
  private publishing: ProducerRt | null = null;
  /** RPC server currently publishing a reply (trace attribution). */
  private replying: ConsumerRt | null = null;
  private expiryEvent: ScheduledEvent | null = null;
  private expiryAt = Infinity;

  constructor(scenario: Scenario, ctx?: SiteContext) {
    this.scenario = scenario;
    this.ctx = ctx ?? { scheduler: new Scheduler(), counter: { seq: 0 }, siteId: null, firstMessageId: 1, remote: null, consumersChanged: () => {} };
    this.scheduler = this.ctx.scheduler;
    this.rng = new Rng(scenario.seed);
    const b = scenario.broker;
    this.broker = new Broker({
      firstMessageId: this.ctx.firstMessageId,
      version: scenario.rabbitmqVersion, clock: () => this.scheduler.now, rng: this.rng,
      limits: { maxMessageSize: b.maxMessageSize, maxQueues: b.maxQueues, memoryLimit: b.memoryLimit, diskLimit: b.diskLimit },
      eventExchange: b.eventExchange, interceptors: b.interceptors,
    });
    this.broker.subscribe((e) => this.onBrokerEvent(e));
    this.build();
  }

  get now(): number {
    return this.scheduler.now;
  }

  // ------------------------------------------------------------------ build

  private issue(target: string, severity: SimIssue["severity"], code: string, params: SimIssue["params"] = {}): void {
    this.issues.push({ target, severity, code, params });
  }

  private warnings(target: string, ws: DeclareWarning[]): void {
    for (const w of ws) {
      this.issue(target, w.code === "not-simulated-yet" ? "error" : "warning", `declare.${w.code}`, { argument: w.argument, queueType: w.queueType ?? "" });
    }
  }

  /** Every producer and consumer opens one connection; the vhost limit refuses the rest. */
  private connections = 0;

  private connect(id: string): boolean {
    const limit = isAvailable("broker.vhostLimits", this.scenario.rabbitmqVersion) ? this.scenario.broker.maxConnections : null;
    if (limit !== null && this.connections >= limit) {
      // https://www.rabbitmq.com/docs/vhosts#limits
      this.issue(id, "error", "connection.limit", { limit });
      this.record("connection-refused", null, { client: this.scenario.clients.producers.find((p) => p.id === id)?.name ?? this.scenario.clients.consumers.find((c) => c.id === id)?.name ?? id, limit });
      return false;
    }
    this.connections++;
    return true;
  }

  /** The client's protocol must exist in the selected version. */
  private protocolOk(id: string, protocol: ClientProtocol, webSocket = false): boolean {
    const v = this.scenario.rabbitmqVersion;
    const f = protocolFeature(protocol);
    if (f !== null && !isAvailable(f, v)) {
      this.issue(id, "error", "protocol.unavailable", { protocol });
      return false;
    }
    // Web-MQTT and Web-STOMP carry the same protocol over WebSocket; only the plugin must exist.
    // https://www.rabbitmq.com/docs/web-mqtt, https://www.rabbitmq.com/docs/web-stomp
    const web = !webSocket ? null : isMqtt(protocol) ? "plugin.webMqtt" : protocol === "stomp" ? "plugin.webStomp" : null;
    if (web !== null && !isAvailable(web, v)) {
      this.issue(id, "error", "protocol.unavailable", { protocol: isMqtt(protocol) ? "Web-MQTT" : "Web-STOMP" });
      return false;
    }
    return true;
  }

  /**
   * MQTT subscription: the plugin declares one queue per client and QoS and binds it to the
   * topic exchange with the translated filters. QoS 1 queues are durable (classic, or quorum
   * with mqtt.durable_queue_type); QoS 0 queues go away with the client.
   * https://www.rabbitmq.com/docs/mqtt#durability
   */
  private subscribe(spec: ConsumerSpec, exchangeNames: ReadonlyMap<string, string>): string | null {
    const x = this.scenario.topology.exchanges.find((e) => e.id === spec.subscribeTo);
    const source = spec.subscribeTo === null ? undefined : exchangeNames.get(spec.subscribeTo);
    if (!x || source === undefined || x.type !== "topic") {
      this.issue(spec.id, "error", "protocol.mqttNeedsTopic");
      return null;
    }
    const name = mqttSubscriptionQueue(spec.name, spec.mqttQos);
    const quorum = spec.mqttQos === 1 && this.scenario.broker.mqttDurableQueueType === "quorum" && isAvailable("protocol.mqttQuorum", this.scenario.rabbitmqVersion);
    const args: Arguments = quorum ? { "x-queue-type": "quorum" } : {};
    // MQTT 5 session expiry becomes the queue TTL, capped by mqtt.max_session_expiry_interval_seconds (1 day).
    // https://www.rabbitmq.com/docs/mqtt#session-expiry
    if (spec.protocol === "mqtt5" && spec.sessionExpirySec !== null) args["x-expires"] = Math.min(spec.sessionExpirySec, MAX_SESSION_EXPIRY_SEC) * 1000;
    try {
      this.broker.declareQueue({ name, durable: spec.mqttQos === 1, autoDelete: spec.mqttQos === 0, arguments: args });
      for (const f of spec.topicFilters.length > 0 ? spec.topicFilters : ["#"]) {
        // RabbitMQ does not support MQTT 5 shared subscriptions; the SUBACK reports a failure.
        // https://www.rabbitmq.com/docs/mqtt#limitations
        if (f.startsWith("$share/")) {
          this.issue(spec.id, "error", "protocol.mqttSharedUnsupported", { filter: f });
          continue;
        }
        this.broker.bind({ source, destination: name, routingKey: mqttToRoutingKey(f, true) });
      }
    } catch (e) {
      this.issue(spec.id, "error", "amqp", describeError(e));
      return null;
    }
    this.record("subscribed", null, { consumer: spec.name, queue: name, filters: spec.topicFilters.join(", "), exchange: source });
    return name;
  }

  /**
   * Sets up a shovel or federation link. Exchange federation declares an internal queue bound to
   * the upstream exchange with the binding keys of the downstream exchange, like the plugin does.
   * https://www.rabbitmq.com/docs/federated-exchanges#details
   */
  private buildLink(spec: LinkSpec, exchangeNames: ReadonlyMap<string, string>, remote?: RemoteTarget | null): void {
    const v = this.scenario.rabbitmqVersion;
    const feature = spec.kind === "shovel" ? "plugin.shovel" : "plugin.federation";
    if (!isAvailable(feature, v)) {
      this.issue(spec.id, "error", "link.unavailable");
      return;
    }
    const local = exchangeNames.has(spec.destination) || this.queueNames.has(spec.destination);
    if (!local && this.ctx.remote !== null && remote === undefined) {
      this.pendingRemote.push(spec);
      return;
    }
    const rt: LinkRt = { spec, queue: null, exchange: "", routingKey: spec.routingKey, tag: null, transferred: 0, inFlight: 0, done: false, remote: remote ?? null };
    this.links.set(spec.id, rt);
    if (remote === null) {
      this.issue(spec.id, "warning", "link.endpointMissing");
      return;
    }
    const dstExchange = remote ? (remote.routingKey === null ? remote.exchange : undefined) : exchangeNames.get(spec.destination);
    const dstQueue = remote ? (remote.routingKey !== null ? remote.routingKey : undefined) : this.queueNames.get(spec.destination);
    if (spec.kind === "federation-exchange") {
      const up = exchangeNames.get(spec.source);
      if (up === undefined || dstExchange === undefined) return;
      // The upstream queue names the downstream side, so several downstream clusters with
      // equally named exchanges each get their own queue.
      const name = remote ? `federation: ${up} -> ${remote.cluster === "" ? "main" : remote.cluster} ${dstExchange}` : `federation: ${up} -> ${dstExchange}`;
      const down = remote ? remote.bindings : this.scenario.topology.bindings.filter((b) => b.source === spec.destination);
      try {
        this.broker.declareQueue({ name, durable: true, arguments: {} });
        // Bindings are copied with their arguments, so federated headers exchanges match too.
        // Without downstream bindings nothing is federated: nobody downstream wants the messages.
        for (const b of down) {
          this.broker.bind({ source: up, destination: name, routingKey: b.routingKey, arguments: b.arguments });
        }
      } catch (e) {
        this.issue(spec.id, "error", "amqp", describeError(e));
        return;
      }
      rt.queue = name;
      rt.exchange = dstExchange;
    } else {
      rt.queue = this.queueNames.get(spec.source) ?? null;
      if (spec.kind === "federation-queue") {
        if (dstQueue === undefined) return;
        rt.exchange = "";
        rt.routingKey = dstQueue;
      } else if (dstExchange !== undefined) {
        rt.exchange = dstExchange;
      } else if (dstQueue !== undefined) {
        rt.exchange = "";
        rt.routingKey = dstQueue;
      } else return;
      if (rt.queue !== null && this.broker.stream(rt.queue) !== undefined) {
        this.issue(spec.id, "error", "link.streamSource");
        rt.queue = null;
        return;
      }
    }
    if (spec.kind !== "federation-queue") this.startLink(rt);
  }

  private startLink(l: LinkRt): void {
    if (l.queue === null || l.tag !== null || l.done) return;
    if (l.remote !== null && !l.remote.reachable()) return;
    const tag = `link.${l.spec.id}`;
    try {
      this.broker.consume(l.queue, {
        consumerTag: tag, prefetch: l.spec.prefetch, autoAck: l.spec.kind === "shovel" && l.spec.ackMode === "no-ack",
        onDelivery: (d) => this.onLinkDelivery(l, d),
      });
    } catch (e) {
      this.issue(l.spec.id, "error", "amqp", describeError(e));
      return;
    }
    l.tag = tag;
    this.linkByTag.set(tag, l);
  }

  private stopLink(l: LinkRt): void {
    if (l.tag === null) return;
    this.broker.cancel(l.tag);
    this.linkByTag.delete(l.tag);
    l.tag = null;
  }

  /**
   * A federated queue only fetches from upstream while it has consumers of its own.
   * https://www.rabbitmq.com/docs/federated-queues#how-it-works
   */
  private syncFederatedQueues(notify = true): void {
    for (const l of this.links.values()) {
      if (l.spec.kind !== "federation-queue") continue;
      const wanted = l.remote ? l.remote.wanted() : this.hasActiveConsumer(l.spec.destination);
      if (wanted) this.startLink(l);
      else this.stopLink(l);
    }
    if (notify) this.ctx.consumersChanged();
  }

  /** Scenario queue id of a broker queue name (super stream partitions map to their super stream). */
  queueIdOf(name: string): string | undefined {
    return this.queueIdByName.get(name);
  }

  /** A running consumer reads from the queue (queue id). */
  hasActiveConsumer(queueId: string): boolean {
    return [...this.consumers.values()].some((c) => c.spec.queue === queueId && c.tags.length > 0);
  }

  /** Another cluster's consumers changed: start or stop queue federation into it. */
  syncLinks(): void {
    this.syncFederatedQueues(false);
    this.afterEvent();
  }

  /** Name of an exchange (routing key null) or queue (routing key = name) by id, for links from other clusters. */
  destinationOf(id: string): { exchange: string; routingKey: string | null } | null {
    const x = this.exchangeNames.get(id);
    if (x !== undefined) return { exchange: x, routingKey: null };
    const q = this.queueNames.get(id);
    if (q !== undefined && !this.superPartitions.has(id)) return { exchange: "", routingKey: q };
    return null;
  }

  /** Connects links whose destination is in another cluster (after every cluster is built). */
  connectRemoteLinks(): void {
    const resolve = this.ctx.remote;
    if (resolve === null) return;
    for (const spec of this.pendingRemote.splice(0)) this.buildLink(spec, this.exchangeNames, resolve(spec));
    this.syncFederatedQueues(false);
    this.afterEvent();
  }

  /** The WAN went down or came back: links into other clusters stop or resume. */
  wanChanged(): void {
    for (const l of this.links.values()) {
      if (l.remote === null || l.done) continue;
      const up = l.remote.reachable();
      if (!up && l.tag !== null) {
        this.stopLink(l);
        this.record("link-disconnected", null, { link: l.spec.name });
      } else if (up && l.tag === null) {
        if (l.spec.kind === "federation-queue" && !l.remote.wanted()) continue;
        this.startLink(l);
        if (l.tag !== null) this.record("link-connected", null, { link: l.spec.name });
      }
    }
    this.afterEvent();
  }

  /** A link of another cluster republishes into this one. */
  acceptFromLink(link: { id: string; name: string }, exchange: string, routingKey: string, properties: MessageProperties, bodySize: number): void {
    this.remotePublisher = link;
    try {
      this.broker.publish(exchange, routingKey, properties, { bodySize });
    } finally {
      this.remotePublisher = null;
    }
    this.afterEvent();
  }

  /** Records an event of the whole simulation (WAN changes) in this cluster's trace. */
  note(type: TraceType, params: TraceEvent["params"]): void {
    this.record(type, null, params);
  }

  private onLinkDelivery(l: LinkRt, d: Delivery): void {
    l.inFlight++;
    const tag = d.consumerTag;
    this.scheduler.after(l.spec.latencyMs, () => {
      l.inFlight--;
      this.transfer(l, d, tag);
      this.afterEvent();
    });
  }

  private transfer(l: LinkRt, d: Delivery, tag: string): void {
    // The link stopped meanwhile: the broker already took the unacknowledged message back.
    if (l.tag !== tag) return;
    const props = d.message.properties;
    const headers = { ...props.headers };
    const settle = (): void => {
      if (l.tag === tag && !(l.spec.kind === "shovel" && l.spec.ackMode === "no-ack")) this.broker.ack(tag, d.deliveryTag);
    };
    if (l.spec.kind === "federation-exchange") {
      // max-hops: a message that already crossed this many links is not forwarded again.
      const hops = Array.isArray(headers["x-received-from"]) ? headers["x-received-from"].length : 0;
      if (hops >= l.spec.maxHops) {
        this.record("link-dropped", d.message.id, { link: l.spec.name, hops });
        settle();
        return;
      }
      const prev = Array.isArray(headers["x-received-from"]) ? headers["x-received-from"] : [];
      headers["x-received-from"] = [...prev, { uri: `amqp://${l.remote ? (this.ctx.siteId ?? "main") : "upstream"}`, exchange: this.scenario.topology.exchanges.find((x) => x.id === l.spec.source)?.name ?? "", redelivered: d.redelivered }];
    } else if (l.spec.kind === "shovel") {
      headers["x-shovelled"] = [{ "shovel-name": l.spec.name, "shovel-type": "dynamic", "src-queue": d.queue }];
    }
    const key = l.routingKey ?? d.message.routingKey;
    this.linkPublishing = l;
    try {
      if (l.remote) l.remote.publish(l.exchange, key, { ...props, headers }, d.message.bodySize);
      else this.broker.publish(l.exchange, key, { ...props, headers }, { bodySize: d.message.bodySize });
      l.transferred++;
      this.record("link-transferred", d.message.id, { link: l.spec.name, from: d.queue, to: l.exchange === "" ? key : l.exchange });
    } catch (e) {
      this.issue(l.spec.id, "error", "amqp", describeError(e));
      this.record("link-error", d.message.id, { link: l.spec.name });
    } finally {
      this.linkPublishing = null;
    }
    // on-confirm and on-publish both settle after the republish here: confirms are synchronous in the model.
    settle();
    if (l.spec.deleteAfter !== null && l.transferred >= l.spec.deleteAfter) {
      l.done = true;
      this.stopLink(l);
      this.record("link-done", null, { link: l.spec.name, count: l.transferred });
    }
  }

  private build(): void {
    const s = this.scenario;
    const exchangeName = new Map<string, string>();
    this.buildCluster();

    // Exchanges first (alternate exchanges are referenced by name and may be declared later).
    const seenEx = new Set<string>();
    for (const x of s.topology.exchanges) {
      if (x.name === "") { this.issue(x.id, "error", "name.empty"); continue; }
      if (seenEx.has(x.name)) { this.issue(x.id, "error", "name.duplicate", { name: x.name }); continue; }
      seenEx.add(x.name);
      try {
        this.broker.declareExchange({ name: x.name, type: x.type, durable: x.durable, internal: x.internal, arguments: effectiveExchangeArguments(s, x).args });
        exchangeName.set(x.id, x.name);
        this.exchangeNames.set(x.id, x.name);
        this.exchangeIdByName.set(x.name, x.id);
      } catch (e) {
        this.issue(x.id, "error", "amqp", describeError(e));
      }
    }

    const seenQ = new Set<string>();
    for (const q of s.topology.queues) {
      if (q.name !== "" && seenQ.has(q.name)) { this.issue(q.id, "error", "name.duplicate", { name: q.name }); continue; }
      seenQ.add(q.name);
      if (q.type === "super-stream") {
        if (q.name === "") { this.issue(q.id, "error", "name.empty"); continue; }
        try {
          const r = this.broker.declareSuperStream(q.name, q.partitions, effectiveQueueArguments(s, q).args);
          this.warnings(q.id, r.warnings);
          this.queueNames.set(q.id, q.name);
          this.superPartitions.set(q.id, r.partitions);
          for (const part of r.partitions) this.queueIdByName.set(part, q.id);
          this.queueCounters.set(q.id, { enqueued: 0, delivered: 0, acked: 0, deadLettered: 0, dropped: 0, rejectedPublish: 0 });
        } catch (e) {
          this.issue(q.id, "error", "amqp", describeError(e));
        }
        continue;
      }
      if (q.deadLetterExchange !== null && q.deadLetterExchange !== DEFAULT_EXCHANGE_ID && !exchangeName.has(q.deadLetterExchange)) {
        this.issue(q.id, "warning", "dlx.missing");
      }
      // A client that is not running has not declared its exclusive queue yet.
      const owner = q.exclusive ? s.clients.consumers.find((c) => c.queue === q.id) : undefined;
      if (owner !== undefined && !owner.active) {
        this.deleted[q.id] = "not-declared";
        this.queueNames.set(q.id, q.name);
        this.queueCounters.set(q.id, { enqueued: 0, delivered: 0, acked: 0, deadLettered: 0, dropped: 0, rejectedPublish: 0 });
        continue;
      }
      try {
        const r = this.declareQueueSpec(q, this.ownerOf(q));
        this.warnings(q.id, r.warnings);
        this.queueNames.set(q.id, r.name);
        this.queueIdByName.set(r.name, q.id);
        this.queueCounters.set(q.id, { enqueued: 0, delivered: 0, acked: 0, deadLettered: 0, dropped: 0, rejectedPublish: 0 });
      } catch (e) {
        this.issue(q.id, "error", "amqp", describeError(e));
      }
    }

    this.placeQueues();

    for (const b of s.topology.bindings) {
      if (b.destination in this.deleted) continue;
      const source = exchangeName.get(b.source);
      const destQueue = this.queueNames.get(b.destination);
      const destExchange = exchangeName.get(b.destination);
      if (source === undefined || (destQueue === undefined && destExchange === undefined)) {
        this.issue(b.id, "warning", "binding.endpointMissing");
        continue;
      }
      const destinationType = destQueue !== undefined ? "queue" : "exchange";
      const destination = destQueue ?? destExchange ?? "";
      try {
        this.broker.bind({ source, destination, destinationType, routingKey: b.routingKey, arguments: b.arguments });
        const key = bindingKey(source, destinationType, destination, b.routingKey, b.arguments);
        if (!this.bindingIdByKey.has(key)) this.bindingIdByKey.set(key, b.id);
        this.bindingHits.set(b.id, 0);
      } catch (e) {
        this.issue(b.id, "error", "amqp", describeError(e));
      }
    }

    for (const spec of s.clients.consumers) {
      const mqtt = isMqtt(spec.protocol);
      let queueName = mqtt || spec.queue === null ? null : (this.queueNames.get(spec.queue) ?? null);
      const linked = mqtt ? spec.subscribeTo !== null : spec.queue !== null;
      if (!linked) this.issue(spec.id, "warning", mqtt ? "consumer.notSubscribed" : "consumer.notConnected");
      const rt: ConsumerRt = {
        spec, queueName, tags: [], buffer: [], current: null, timer: null,
        view: { delivered: 0, acked: 0, requeued: 0, rejected: 0, filteredOut: 0, brokerFiltered: 0 },
        stream: !mqtt && spec.queue !== null && (this.superPartitions.has(spec.queue) || this.broker.stream(queueName ?? "") !== undefined),
        subscription: null, wanted: spec.active, waiting: false,
      };
      this.clientNode.set(spec.id, this.homeNode(spec.node));
      this.consumers.set(spec.id, rt);
      if (!linked || !this.protocolOk(spec.id, spec.protocol, spec.webSocket)) { rt.queueName = null; continue; }
      if (spec.protocol === "stream" && !rt.stream) {
        this.issue(spec.id, "error", "protocol.streamOnly");
        rt.queueName = null;
        continue;
      }
      if (!this.connect(spec.id)) { rt.queueName = null; continue; }
      if (mqtt) {
        queueName = this.subscribe(spec, exchangeName);
        rt.queueName = queueName;
        rt.subscription = queueName;
        if (queueName === null) continue;
      }
      // https://www.rabbitmq.com/docs/consumer-prefetch: global QoS is deprecated from 3.13.
      if (spec.globalQos && featureStatus("consumer.globalQos", s.rabbitmqVersion) === "deprecated") this.issue(spec.id, "warning", "consumer.globalQosDeprecated");
      if (spec.active && this.cluster === null) this.startConsumer(rt);
    }

    for (const l of s.links) this.buildLink(l, exchangeName);
    this.syncFederatedQueues();

    for (const spec of s.clients.producers) {
      let exchange: string | null = null;
      const partitions = spec.exchange === null ? undefined : this.superPartitions.get(spec.exchange);
      if (spec.exchange === DEFAULT_EXCHANGE_ID) exchange = "";
      else if (partitions !== undefined) exchange = this.queueNames.get(spec.exchange ?? "") ?? null;
      else if (spec.exchange !== null) exchange = exchangeName.get(spec.exchange) ?? null;
      if (spec.exchange === null) this.issue(spec.id, "warning", "producer.notConnected");
      const superSpec = s.topology.queues.find((q) => q.id === spec.exchange && q.type === "super-stream");
      if (exchange !== null && !this.protocolOk(spec.id, spec.protocol, spec.webSocket)) exchange = null;
      if (exchange !== null && isMqtt(spec.protocol) && s.topology.exchanges.find((x) => x.id === spec.exchange)?.type !== "topic") {
        // https://www.rabbitmq.com/docs/mqtt#how-it-works
        this.issue(spec.id, "error", "protocol.mqttNeedsTopic");
        exchange = null;
      }
      if (exchange !== null && spec.protocol === "stream" && !superSpec && !(exchange === "" && spec.routingKeys.every((k) => this.broker.stream(k) !== undefined))) {
        this.issue(spec.id, "error", "protocol.streamOnly");
        exchange = null;
      }
      if (exchange !== null && !this.connect(spec.id)) exchange = null;
      this.clientNode.set(spec.id, this.homeNode(spec.node));
      const rt: ProducerRt = {
        spec, exchange, sent: 0, keyIndex: 0, partitions: superSpec ? superSpec.partitions : null, hashedKey: null,
        view: { published: 0, unroutable: 0, returned: 0, nacked: 0, stopped: exchange === null, blocked: false, node: null, replies: 0, replyLatency: null },
        delayedExchange: s.topology.exchanges.some((x) => x.id === spec.exchange && x.type === "x-delayed-message"),
        replyTag: null, replyTo: null, pending: new Map(), latencySum: 0, tx: [],
      };
      this.producers.set(spec.id, rt);
      if (exchange !== null) this.setupReplies(rt);
      if (exchange !== null && spec.pattern !== "manual") {
        const first = spec.pattern === "poisson" ? this.rng.exponential(1000 / spec.rate) : 0;
        this.scheduler.at(first, () => this.fireProducer(rt));
      }
    }
    if (this.cluster) {
      this.syncClients();
      for (const ev of s.cluster.events) this.scheduler.at(ev.at, () => this.clusterAction(ev.action, ev.node));
    }
    this.afterEvent();
  }

  // --------------------------------------------------------------- running

  /** Runs the next scheduled event. Returns false if nothing is scheduled. */
  step(): boolean {
    return this.scheduler.step();
  }

  /**
   * Advances the virtual clock to `time`, running at most `maxEvents` events.
   * Returns false if the event budget ran out before reaching `time`.
   */
  advanceTo(time: number, maxEvents = Infinity): boolean {
    let n = 0;
    for (;;) {
      const next = this.scheduler.nextTime();
      if (next === null || next > time) break;
      if (n >= maxEvents) return false;
      this.scheduler.step();
      n++;
    }
    this.scheduler.runUntil(time);
    return true;
  }

  nextEventTime(): number | null {
    return this.scheduler.nextTime();
  }

  /** Publishes one message from a producer now, whatever its pattern (not while an alarm blocks publishing). */
  publishOnce(producerId: string): void {
    const p = this.producers.get(producerId);
    if (!p || p.exchange === null) return;
    if (this.cluster && (this.clientNode.get(producerId) ?? null) === null) return;
    if (this.broker.blocked) {
      this.record("publisher-blocked", null, { producer: p.spec.name });
      return;
    }
    this.publishFrom(p);
    this.afterEvent();
  }

  private blockProducer(p: ProducerRt): void {
    if (p.view.blocked) return;
    p.view.blocked = true;
    this.record("publisher-blocked", null, { producer: p.spec.name });
  }

  /** Alarm cleared: blocked producers continue where they stopped. */
  private unblockProducers(): void {
    for (const p of this.producers.values()) {
      if (!p.view.blocked) continue;
      p.view.blocked = false;
      this.record("publisher-unblocked", null, { producer: p.spec.name });
      if (!p.view.stopped && p.spec.pattern !== "manual") this.scheduler.after(0, () => this.fireProducer(p));
    }
  }

  setConsumerActive(consumerId: string, active: boolean): void {
    const c = this.consumers.get(consumerId);
    if (!c) return;
    c.wanted = active;
    if (this.cluster) this.syncClients();
    else if (active && c.tags.length === 0) this.startConsumer(c);
    else if (!active && c.tags.length > 0) this.stopConsumer(c);
    this.syncFederatedQueues();
    this.afterEvent();
  }

  purge(queueId: string): void {
    const name = this.queueNames.get(queueId);
    if (name !== undefined && this.broker.queue(name) !== undefined) this.broker.purge(name);
    this.afterEvent();
  }

  // ------------------------------------------------------------- producers

  private fireProducer(p: ProducerRt): void {
    const spec = p.spec;
    // A resource alarm blocks the connection: the client waits until the alarm clears.
    if (this.broker.blocked) {
      this.blockProducer(p);
      return;
    }
    const n = spec.pattern === "burst" ? spec.burstSize : 1;
    for (let i = 0; i < n && !p.view.stopped && !this.broker.blocked; i++) this.publishFrom(p);
    if (this.broker.blocked && !p.view.stopped) {
      this.blockProducer(p);
      this.afterEvent();
      return;
    }
    if (!p.view.stopped) {
      const delay =
        spec.pattern === "burst" ? spec.burstIntervalMs
        : spec.pattern === "poisson" ? this.rng.exponential(1000 / spec.rate)
        : 1000 / spec.rate;
      this.scheduler.after(delay, () => this.fireProducer(p));
    }
    this.afterEvent();
  }

  private publishFrom(p: ProducerRt): void {
    const spec = p.spec;
    if (p.exchange === null) return;
    // Disconnected from the cluster: nothing is sent until the client reconnects.
    const node = this.clientNode.get(spec.id) ?? null;
    if (this.cluster && node === null) return;
    if (spec.limit !== null && p.sent >= spec.limit) {
      p.view.stopped = true;
      return;
    }
    const keys = spec.routingKeys.length > 0 ? spec.routingKeys : [""];
    let key = keys[p.keyIndex % keys.length] ?? "";
    const filterValue = spec.filterValues.length > 0 ? spec.filterValues[p.keyIndex % spec.filterValues.length] : undefined;
    p.keyIndex++;
    // Super streams with hash routing: the client hashes the routing key to a partition.
    p.hashedKey = null;
    if (p.partitions !== null && spec.superStreamRouting === "hash" && p.partitions.length > 0) {
      p.hashedKey = key;
      key = p.partitions[partitionFor(key, p.partitions.length)] ?? key;
    }
    const mqtt = isMqtt(spec.protocol);
    if (mqtt) key = mqttToRoutingKey(key);
    // MQTT QoS 1 and stream protocol messages are persistent; MQTT QoS 0 messages are not.
    const persistent = mqtt ? spec.mqttQos === 1 : spec.protocol === "stream" ? true : spec.persistent;
    const props: MessageProperties = { deliveryMode: persistent ? 2 : 1 };
    if (Object.keys(spec.headers).length > 0) props.headers = { ...spec.headers };
    if (spec.priority !== null) props.priority = spec.priority;
    // MQTT 3.1.1 has no message expiry; MQTT 5's expiry interval becomes the per-message TTL.
    if (spec.expiration !== null && spec.protocol !== "mqtt311") props.expiration = String(spec.expiration);
    if (spec.delayMs !== null) {
      // Delayed-message exchange: x-delay (ms); quorum queues 4.4+: x-opt-delivery-time (absolute).
      props.headers = p.delayedExchange
        ? { ...props.headers, "x-delay": spec.delayMs }
        : { ...props.headers, "x-opt-delivery-time": this.scheduler.now + spec.delayMs };
    }
    props.messageId = `${spec.name}-${p.sent + 1}`;
    if (p.replyTo !== null) {
      // RPC request: reply_to and a correlation id to match the reply.
      props.replyTo = p.replyTo;
      props.correlationId = props.messageId;
      if (p.replyTag !== null) p.pending.set(props.messageId, this.scheduler.now);
    }
    if (filterValue !== undefined) props.headers = { ...props.headers, "x-stream-filter-value": filterValue };

    p.sent++;
    const last = spec.limit !== null && p.sent >= spec.limit;
    if (transactional(spec)) {
      // Inside a transaction the broker holds the messages until tx.commit.
      // https://www.rabbitmq.com/docs/semantics#tx
      p.tx.push({ key, props });
      if (p.tx.length >= (spec.txSize ?? 1) || last) this.endTransaction(p, node);
    } else {
      this.send(p, key, props, node);
    }
    if (last) p.view.stopped = true;
  }

  /** tx.commit (or tx.rollback): the held messages are routed now, or dropped. */
  private endTransaction(p: ProducerRt, node: string | null): void {
    const batch = p.tx;
    p.tx = [];
    if (batch.length === 0) return;
    if (p.spec.txRollback > 0 && this.rng.next() < p.spec.txRollback) {
      this.record("tx-rolled-back", null, { producer: p.spec.name, count: batch.length });
      return;
    }
    this.record("tx-committed", null, { producer: p.spec.name, count: batch.length });
    for (const m of batch) {
      if (p.view.stopped) break;
      this.send(p, m.key, m.props, node);
    }
  }

  private send(p: ProducerRt, key: string, props: MessageProperties, node: string | null): void {
    const spec = p.spec;
    if (p.exchange === null) return;
    this.publishing = p;
    const cluster = this.cluster;
    if (cluster && node !== null) this.broker.writeGate = (q) => cluster.canWrite(q, node);
    try {
      // Only AMQP 0-9-1 has the mandatory flag; AMQP 1.0 settles unroutable messages as released.
      const out = this.broker.publish(p.exchange, key, props, {
        mandatory: spec.protocol === "amqp091" && spec.mandatory, bodySize: spec.bodySize, ...(p.replyTag !== null ? { replyConsumer: p.replyTag } : {}),
      });
      p.view.published++;
      if (out.queues.length === 0) p.view.unroutable++;
      if (out.returned || (spec.protocol === "amqp10" && out.queues.length === 0 && !p.delayedExchange)) p.view.returned++;
      if (confirmsOf(spec) && out.confirm === "nack") p.view.nacked++;
    } catch (e) {
      // A channel error closes the producer's channel: it stops publishing.
      p.view.stopped = true;
      const err = describeError(e);
      this.record("publish-error", null, { producer: spec.name, reply: err.reply, detail: err.detail });
      this.issue(spec.id, "error", "amqp", err);
    } finally {
      this.publishing = null;
      if (cluster) this.broker.writeGate = (q) => cluster.writable(q);
    }
  }

  // --------------------------------------------------------------- cluster

  /**
   * Builds the cluster model. Mnesia clusters (≤4.2) use the partition strategy; Khepri (from
   * 3.13, the only store from 4.3) is Raft based and needs no strategy.
   * https://www.rabbitmq.com/docs/partitions
   */
  private buildCluster(): void {
    const spec = this.scenario.cluster;
    if (spec.nodes.length === 0) return;
    const v = this.scenario.rabbitmqVersion;
    const khepri = !isAvailable("metadata.mnesia", v) || (spec.metadataStore === "khepri" && isAvailable("metadata.khepri", v));
    const handling = khepri ? null
      : spec.partitionHandling === "pause_minority" && !isAvailable("partition.pauseMinority", v) ? "ignore"
      : spec.partitionHandling === "autoheal" && !isAvailable("partition.autoheal", v) ? "ignore"
      : spec.partitionHandling;
    const cluster = new Cluster(spec, handling);
    this.cluster = cluster;
    this.metadataStore = khepri ? "khepri" : "mnesia";
    this.broker.writeGate = (q) => cluster.writable(q);
    this.broker.readGate = (q) => cluster.readable(q);
  }

  private metadataStore: "mnesia" | "khepri" = "mnesia";

  /** Places every declared queue (or just `only`): one replica set per queue (per partition for super streams). */
  private placeQueues(only?: string): void {
    const cluster = this.cluster;
    if (!cluster) return;
    const v = this.scenario.rabbitmqVersion;
    for (const q of this.scenario.topology.queues) {
      if ((only !== undefined && q.id !== only) || q.id in this.deleted) continue;
      const names = this.superPartitions.get(q.id) ?? (this.queueNames.has(q.id) ? [this.queueNames.get(q.id) ?? ""] : []);
      const kind: ReplicaKind = q.type === "quorum" ? "quorum"
        : q.type === "stream" || q.type === "super-stream" ? "stream"
        : this.mirroringOf(q) !== null && isAvailable("queue.classic.mirroring", v) ? "mirrored" : "classic";
      for (const name of names) {
        cluster.place({
          queue: name, kind, node: q.node, locator: isAvailable("queue.leaderLocator", v) || q.leaderLocator === "client-local" ? q.leaderLocator : "client-local",
          replicas: q.replicas, azPlacement: q.azPlacement && isAvailable("qq.azPlacement", v), mirroring: kind === "mirrored" ? this.mirroringOf(q) : null,
        });
      }
    }
  }

  private declareQueueSpec(q: QueueSpec, connection: string): { name: string; warnings: DeclareWarning[] } {
    // A server-named queue gets a new name each time it is declared.
    return this.broker.declareQueue(
      { name: q.name, durable: q.durable, exclusive: q.exclusive, autoDelete: q.autoDelete, arguments: effectiveQueueArguments(this.scenario, q).args },
      connection,
    );
  }

  /**
   * Connection that declares a queue: an exclusive queue belongs to its first consumer
   * (the client that declares and consumes it); the others use a declaring connection.
   */
  private ownerOf(q: QueueSpec): string {
    if (!q.exclusive) return DECLARING_CONNECTION;
    return this.scenario.clients.consumers.find((c) => c.queue === q.id)?.id ?? DECLARING_CONNECTION;
  }

  /** A client declares a queue again before consuming (after x-expires, auto-delete or exclusive deletion). */
  private redeclare(queueId: string, connection: string): void {
    const q = this.scenario.topology.queues.find((x) => x.id === queueId);
    if (!q || !(queueId in this.deleted)) return;
    try {
      const r = this.declareQueueSpec(q, q.exclusive ? connection : DECLARING_CONNECTION);
      delete this.deleted[queueId];
      this.queueNames.set(queueId, r.name);
      this.queueIdByName.set(r.name, queueId);
      for (const c of this.consumers.values()) if (c.spec.queue === queueId && c.queueName !== null) c.queueName = r.name;
      this.placeQueues(queueId);
      for (const b of this.scenario.topology.bindings) {
        if (b.destination !== queueId) continue;
        const source = this.scenario.topology.exchanges.find((x) => x.id === b.source)?.name;
        if (source === undefined) continue;
        try {
          this.broker.bind({ source, destination: r.name, destinationType: "queue", routingKey: b.routingKey, arguments: b.arguments });
        } catch {
          // The exchange is gone or refuses the binding: the initial build already reported it.
        }
      }
      this.record("queue-redeclared", null, { queue: r.name, client: this.clientName(connection) });
    } catch (e) {
      this.issue(queueId, "error", "amqp", describeError(e));
    }
  }

  /** Mirroring set on the queue, or by an ha-* policy that matches it (≤3.13). */
  private mirroringOf(q: QueueSpec): Mirroring | null {
    if (q.mirroring !== null) return q.mirroring;
    const p = matchingPolicy(this.scenario.policies, q.name, { kind: "queue", type: q.type }, this.scenario.rabbitmqVersion, false);
    const mode = p?.definition["ha-mode"];
    if (!p || (mode !== "all" && mode !== "exactly")) return null;
    const count = p.definition["ha-params"];
    return { mode, count: typeof count === "number" ? count : 2, sync: p.definition["ha-sync-mode"] === "automatic" ? "automatic" : "manual" };
  }

  /** Node a client connects to first: its configured node, else the first one. */
  private homeNode(node: string | null): string | null {
    if (!this.cluster) return null;
    const ids = this.cluster.nodes.map((n) => n.id);
    return node !== null && ids.includes(node) ? node : (ids[0] ?? null);
  }

  private clientName(id: string): string {
    return this.producers.get(id)?.spec.name ?? this.consumers.get(id)?.spec.name ?? id;
  }

  /** Operator action or scheduled failure: stop, start, isolate a node, or heal the network. */
  clusterAction(action: ClusterAction | "grow" | "shrink" | "rebalance", node: string | null): void {
    const cluster = this.cluster;
    if (!cluster) return;
    if (action === "stop" && node !== null) {
      if (cluster.state(node) === "down") return;
      cluster.stop(node);
      this.loseVolatile(node);
    } else if (action === "start" && node !== null) {
      if (cluster.state(node) !== "down") return;
      cluster.start(node);
      this.rejoinMirrors(node);
    } else if (action === "isolate" && node !== null) cluster.isolate(node);
    else if (action === "heal") cluster.heal((n) => [...this.clientNode.values()].filter((x) => x === n).length);
    else if (action === "grow" && node !== null) cluster.grow(node);
    else if (action === "shrink" && node !== null) cluster.shrink(node);
    else if (action === "rebalance") cluster.rebalance();
    this.clusterSettle();
  }

  /**
   * A stopped node loses what was only in its memory: transient messages of classic queues it
   * hosts (all messages of non-durable queues). Durable queues with persistent messages come back.
   * https://www.rabbitmq.com/docs/queues#durability
   */
  private loseVolatile(node: string): void {
    const cluster = this.cluster;
    if (!cluster) return;
    for (const set of cluster.replicaSets()) {
      if (set.leader !== node) continue;
      const otherMirror = set.kind === "mirrored" && set.members.some((m) => m !== node && cluster.isUp(m));
      if (set.kind !== "classic" && !(set.kind === "mirrored" && !otherMirror)) continue;
      const durable = this.broker.queue(set.queue)?.def.durable ?? true;
      this.broker.dropMessages(set.queue, (m) => !durable || m.properties.deliveryMode !== 2, "node-down");
    }
  }

  private rejoinMirrors(node: string): void {
    const cluster = this.cluster;
    if (!cluster) return;
    for (const set of cluster.replicaSets()) {
      if (set.kind !== "mirrored") continue;
      cluster.mirrorRejoined(set.queue, node, this.broker.upcomingMessageId, this.broker.oldestMessageId(set.queue) !== null);
    }
  }

  /** Applies the cluster's decisions: trace, lost data, clients, deliveries, next election. */
  private clusterSettle(): void {
    const cluster = this.cluster;
    if (!cluster) return;
    if (this.clusterTimer) this.scheduler.cancel(this.clusterTimer);
    this.clusterTimer = null;
    const next = cluster.settle(this.scheduler.now);
    for (const c of cluster.drain()) this.applyChange(c);
    this.syncClients();
    this.broker.redispatch();
    this.syncFederatedQueues();
    if (next !== null) {
      this.clusterTimer = this.scheduler.at(next, () => {
        this.clusterTimer = null;
        this.clusterSettle();
      });
    }
    this.afterEvent();
  }

  private nodeName(id: string): string {
    return this.cluster?.nodes.find((n) => n.id === id)?.name ?? id;
  }

  private applyChange(c: ClusterChange): void {
    switch (c.type) {
      case "node":
        this.record("node-state", null, { node: this.nodeName(c.node), state: c.state, cause: c.cause });
        if (c.state === "up" && c.cause !== "operator") this.rejoinMirrors(c.node);
        break;
      case "partition":
        this.record("partition", null, { groups: c.groups.map((g) => g.map((n) => this.nodeName(n)).join(" + ")).join(" | "), count: c.groups.length });
        break;
      case "leader-lost":
        this.record("leader-lost", null, { queue: c.queue, node: this.nodeName(c.leader), term: c.term });
        break;
      case "leader-elected":
        this.record("leader-elected", null, { queue: c.queue, node: this.nodeName(c.leader), term: c.term });
        break;
      case "quorum-lost":
        this.record("quorum-lost", null, { queue: c.queue, available: c.available, needed: c.needed });
        break;
      case "mirror-promoted":
        this.record("mirror-promoted", null, { queue: c.queue, node: this.nodeName(c.leader), synced: c.synced });
        if (c.lostBefore !== null) {
          const before = c.lostBefore;
          this.broker.dropMessages(c.queue, (m) => m.id < before, "unsynced-mirror");
        }
        break;
      case "mirror-added":
        this.record("mirror-added", null, { queue: c.queue, node: this.nodeName(c.node), synced: c.synced });
        break;
      case "member-added":
      case "member-removed":
        this.record(c.type, null, { queue: c.queue, node: this.nodeName(c.node) });
        break;
      case "restart":
        // autoheal: the losing side restarts; clients reconnect, memory-only messages are gone.
        this.record("node-restarted", null, { node: this.nodeName(c.node) });
        this.loseVolatile(c.node);
        for (const [id, n] of this.clientNode) if (n === c.node) this.disconnect(id);
        break;
    }
  }

  /** Disconnects clients whose node is gone, and starts or parks consumers by reachability. */
  private syncClients(): void {
    const cluster = this.cluster;
    if (!cluster) return;
    for (const [id, node] of this.clientNode) {
      if (node !== null && !cluster.isUp(node)) this.disconnect(id);
    }
    for (const c of this.consumers.values()) {
      const node = this.clientNode.get(c.spec.id) ?? null;
      if (node === null || c.queueName === null) continue;
      const targets = (c.subscription === null && c.spec.queue !== null ? this.superPartitions.get(c.spec.queue) : undefined) ?? [c.queueName];
      const reachable = targets.some((q) => cluster.canRead(q, node));
      if (c.wanted && reachable && c.tags.length === 0) {
        c.waiting = false;
        this.startConsumer(c);
      } else if (!reachable && c.wanted) {
        if (c.tags.length > 0) this.stopConsumer(c);
        if (!c.waiting) this.record("consumer-waiting", null, { consumer: c.spec.name, queue: c.queueName });
        c.waiting = true;
      } else if (!c.wanted && c.tags.length > 0) this.stopConsumer(c);
    }
  }

  private disconnect(id: string): void {
    if ((this.clientNode.get(id) ?? null) === null) return;
    const node = this.clientNode.get(id) ?? "";
    this.clientNode.set(id, null);
    const c = this.consumers.get(id);
    if (c && c.tags.length > 0) this.stopConsumer(c);
    this.record("client-disconnected", null, { client: this.clientName(id), node: this.nodeName(node) });
    const reconnect = this.producers.get(id)?.spec.reconnect ?? c?.spec.reconnect ?? false;
    if (reconnect) this.scheduler.after(RECONNECT_MS, () => this.reconnect(id));
  }

  /** Automatic recovery: the client tries its own node first, then the others in order. */
  private reconnect(id: string): void {
    const cluster = this.cluster;
    if (!cluster || (this.clientNode.get(id) ?? null) !== null) return;
    const spec = this.producers.get(id)?.spec ?? this.consumers.get(id)?.spec;
    const home = this.homeNode(spec?.node ?? null);
    const order = [home, ...cluster.nodes.map((n) => n.id)].filter((n): n is string => n !== null);
    const node = order.find((n) => cluster.isUp(n));
    if (node === undefined) {
      this.scheduler.after(RECONNECT_MS, () => this.reconnect(id));
      return;
    }
    this.clientNode.set(id, node);
    this.record("client-reconnected", null, { client: this.clientName(id), node: this.nodeName(node) });
    this.syncClients();
    this.afterEvent();
  }

  private clusterView(): ClusterView | null {
    const cluster = this.cluster;
    if (!cluster) return null;
    const groups = cluster.groups();
    const sets = cluster.replicaSets();
    return {
      nodes: cluster.nodes.map((n) => ({
        id: n.id, name: n.name, az: n.az, state: cluster.state(n.id),
        group: groups.findIndex((g) => g.includes(n.id)),
        clients: [...this.clientNode.values()].filter((x) => x === n.id).length,
        leaders: sets.filter((r) => r.leader === n.id).length,
      })),
      partitioned: groups.length > 1,
      replicas: sets.map((r) => ({
        queue: r.queue, queueId: this.queueIdByName.get(r.queue) ?? null, kind: r.kind, members: cluster.roles(r),
        leader: r.leader, term: r.term, available: cluster.writable(r.queue), electing: r.electionAt !== null,
      })),
      handling: cluster.handling,
      metadataStore: this.metadataStore,
    };
  }

  // ------------------------------------------------------------- consumers

  private streamOptions(spec: ConsumerSpec): StreamConsumeOptions {
    const offset: OffsetSpec | undefined =
      spec.offset === "default" ? undefined
      : spec.offset === "offset" ? { kind: "offset", value: spec.offsetValue }
      : spec.offset === "timestamp" ? { kind: "timestamp", value: spec.offsetValue * 1000 }
      : { kind: spec.offset };
    const opts: StreamConsumeOptions = {
      ...(offset ? { offset } : {}), filters: spec.filters, matchUnfiltered: spec.matchUnfiltered, singleActive: spec.singleActive, trackOffsets: spec.trackOffsets,
    };
    if (spec.group !== null && spec.group !== "") opts.name = spec.group;
    const match = this.amqpFilterOf(spec);
    if (match !== null) opts.match = match;
    return opts;
  }

  /**
   * AMQP 1.0 filter expressions on streams: property filters from 4.1, SQL from 4.2, one or the
   * other. A filter the broker cannot apply is left out of the attach, so the consumer gets
   * every message. https://www.rabbitmq.com/docs/stream-filtering
   */
  private amqpFilterOf(spec: ConsumerSpec): ((m: Message, now: number) => boolean) | null {
    if (spec.protocol !== "amqp10" || spec.amqpFilter === "none") return null;
    const v = this.scenario.rabbitmqVersion;
    const feature = spec.amqpFilter === "sql" ? "stream.filter.sql" : "stream.filter.amqp";
    if (!isAvailable(feature, v)) {
      this.issue(spec.id, "warning", "stream.filterNotApplied", { feature });
      return null;
    }
    if (spec.amqpFilter === "property") {
      const filter = spec.propertyFilter;
      return Object.keys(filter).length === 0 ? null : (m) => propertyFilterMatches(filter, m);
    }
    if (spec.sqlFilter.trim() === "") return null;
    try {
      return compileSql(spec.sqlFilter).matches;
    } catch (e) {
      this.issue(spec.id, "warning", "stream.sqlInvalid", { error: e instanceof Error ? e.message : String(e) });
      return null;
    }
  }

  private startConsumer(c: ConsumerRt): void {
    if (c.queueName === null) return;
    if (c.spec.queue !== null) this.redeclare(c.spec.queue, c.spec.id);
    // An MQTT client subscribes again when its subscription queue is gone (QoS 0, session expiry).
    if (c.subscription !== null && this.broker.queue(c.subscription) === undefined) {
      const name = this.subscribe(c.spec, new Map(this.scenario.topology.exchanges.map((x) => [x.id, x.name])));
      if (name === null) return;
      c.queueName = name;
      c.subscription = name;
    }
    const targets = (c.subscription === null && c.spec.queue !== null ? this.superPartitions.get(c.spec.queue) : undefined) ?? [c.queueName];
    this.record("consumer-started", null, { consumer: c.spec.name, queue: c.queueName });
    for (const [i, queue] of targets.entries()) {
      const tag = targets.length > 1 ? `ctag.${c.spec.id}@${i}` : `ctag.${c.spec.id}`;
      c.tags.push(tag);
      this.consumerByTag.set(tag, c);
      try {
        this.broker.consume(queue, {
          consumerTag: tag,
          prefetch: c.spec.prefetch,
          autoAck: autoAckOf(c.spec),
          priority: c.spec.priority,
          ...(c.stream ? { stream: this.streamOptions(c.spec) } : {}),
          onDelivery: (d) => this.onDelivery(c, d),
          connection: c.spec.id,
          exclusive: c.spec.exclusive,
          globalQos: c.spec.globalQos && isAvailable("consumer.globalQos", this.scenario.rabbitmqVersion),
        });
      } catch (e) {
        // The broker refused the consumer (e.g. auto-ack on a stream): the channel closes.
        c.tags = c.tags.filter((x) => x !== tag);
        this.consumerByTag.delete(tag);
        const err = describeError(e);
        if (!this.issues.some((x) => x.target === c.spec.id && x.code === "amqp")) this.issue(c.spec.id, "error", "amqp", err);
      }
    }
    if (c.tags.length === 0) this.record("consumer-cancelled", null, { consumer: c.spec.name });
  }

  private onDelivery(c: ConsumerRt, d: Delivery): void {
    // Stream filtering is chunk based: the client drops what does not match.
    // https://www.rabbitmq.com/docs/stream-filtering#client-side-filtering
    if (c.stream && c.spec.filters.length > 0) {
      const v = d.message.properties.headers?.["x-stream-filter-value"];
      const wanted = typeof v === "string" ? c.spec.filters.includes(v) : c.spec.matchUnfiltered;
      if (!wanted) {
        c.view.filteredOut++;
        this.record("client-filtered", d.message.id, { consumer: c.spec.name, value: typeof v === "string" ? v : "" });
        // Acknowledge outside the broker's delivery loop.
        this.scheduler.after(0, () => {
          if (c.tags.includes(d.consumerTag)) this.broker.ack(d.consumerTag, d.deliveryTag);
          this.afterEvent();
        });
        return;
      }
    }
    c.buffer.push(d);
    this.processNext(c);
  }

  private stopConsumer(c: ConsumerRt): void {
    if (c.tags.length === 0) return;
    if (c.timer) this.scheduler.cancel(c.timer);
    c.timer = null;
    // With auto-ack the broker already forgot these messages: they are lost.
    const lost = autoAckOf(c.spec) ? c.buffer.length + (c.current ? 1 : 0) : 0;
    c.buffer = [];
    c.current = null;
    const tags = c.tags;
    c.tags = [];
    for (const tag of tags) {
      this.broker.cancel(tag);
      this.consumerByTag.delete(tag);
    }
    this.record("consumer-cancelled", null, { consumer: c.spec.name });
    if (lost > 0) this.record("client-dropped", null, { consumer: c.spec.name, count: lost });
    // The client closes its connection: exclusive queues it declared go with it.
    this.broker.closeConnection(c.spec.id);
  }

  private processNext(c: ConsumerRt): void {
    if (c.current !== null || c.tags.length === 0) return;
    const d = c.buffer.shift();
    if (!d) return;
    c.current = d;
    const mean = c.spec.processingMs;
    const duration = c.spec.processing === "exponential" ? this.rng.exponential(mean) : mean;
    c.timer = this.scheduler.after(duration, () => this.finishProcessing(c));
  }

  private finishProcessing(c: ConsumerRt): void {
    const d = c.current;
    c.current = null;
    c.timer = null;
    if (d && c.tags.includes(d.consumerTag) && autoAckOf(c.spec)) this.sendReply(c, d);
    if (d && c.tags.includes(d.consumerTag) && !autoAckOf(c.spec)) {
      // MQTT has no negative acknowledgement: a QoS 1 subscriber always sends PUBACK.
      const failed = !isMqtt(c.spec.protocol) && c.spec.failureRate > 0 && this.rng.next() < c.spec.failureRate;
      const action = c.spec.onFailure;
      if (!failed) {
        this.broker.ack(d.consumerTag, d.deliveryTag);
        this.sendReply(c, d);
      }
      else if (c.spec.protocol === "amqp10" && action === "defer") this.deferMessage(c, d);
      else if (c.spec.protocol === "amqp10") this.broker.settleOutcome(d.consumerTag, d.deliveryTag, action === "released" || action === "modified" ? action : action === "reject" ? "rejected" : "released");
      else if (action === "reject" || action === "reject-requeue") this.broker.reject(d.consumerTag, d.deliveryTag, action === "reject-requeue");
      else this.broker.nack(d.consumerTag, d.deliveryTag, { requeue: true });
    }
    this.processNext(c);
    this.afterEvent();
  }

  /**
   * Defers a message under its message id as token; the consumer claims it later (the
   * related work is ready) or the deadline makes it available to every consumer again.
   * https://www.rabbitmq.com/docs/quorum-queues#deferred-messages
   */
  private deferMessage(c: ConsumerRt, d: Delivery): void {
    const token = d.message.properties.messageId ?? `msg-${d.message.id}`;
    const deferred = this.broker.defer(d.consumerTag, d.deliveryTag, token, this.scheduler.now + c.spec.deferMs);
    const after = c.spec.claimAfterMs;
    if (!deferred || after === null || after >= c.spec.deferMs) return;
    this.scheduler.after(after, () => {
      const tag = c.tags[0];
      if (tag !== undefined) this.broker.claimDeferred(tag, [token]);
      this.afterEvent();
    });
  }

  /**
   * RPC server: answers a processed request on the default exchange with the request's
   * reply_to as routing key and its correlation id. https://www.rabbitmq.com/tutorials/tutorial-six-javascript
   */
  private sendReply(c: ConsumerRt, d: Delivery): void {
    const to = d.message.properties.replyTo;
    if (!c.spec.reply || to === undefined || to === "") return;
    this.replying = c;
    try {
      const props: MessageProperties = { deliveryMode: 1 };
      if (d.message.properties.correlationId !== undefined) props.correlationId = d.message.properties.correlationId;
      this.record("rpc-reply", d.message.id, { consumer: c.spec.name, to });
      this.broker.publish("", to, props, { bodySize: 256 });
    } catch (e) {
      const err = describeError(e);
      this.record("publish-error", null, { producer: c.spec.name, reply: err.reply, detail: err.detail });
    } finally {
      this.replying = null;
    }
  }

  /**
   * RPC client: reply_to is either direct reply-to (a consumer on the pseudo-queue, auto-ack,
   * no queue involved) or the name of a reply queue that another consumer reads.
   * https://www.rabbitmq.com/docs/direct-reply-to
   */
  private setupReplies(p: ProducerRt): void {
    const to = p.spec.replyTo;
    if (to === null) return;
    if (to !== DIRECT_REPLY_TO) {
      p.replyTo = this.queueNames.get(to) ?? null;
      return;
    }
    if (p.spec.protocol !== "amqp091") {
      this.issue(p.spec.id, "warning", "rpc.directReplyProtocol");
      return;
    }
    p.replyTag = this.broker.consume(DIRECT_REPLY_TO, {
      autoAck: true,
      onDelivery: (d) => {
        const id = d.message.properties.correlationId;
        const sent = id === undefined ? undefined : p.pending.get(id);
        if (id !== undefined) p.pending.delete(id);
        p.view.replies++;
        if (sent !== undefined) {
          p.latencySum += this.scheduler.now - sent;
          p.view.replyLatency = p.latencySum / p.view.replies;
        }
        this.record("rpc-received", d.message.id, { producer: p.spec.name, correlation: id ?? "" });
      },
    });
    p.replyTo = DIRECT_REPLY_TO;
  }

  /** The broker cancelled this consumer (timeout): the client forgets its in-flight work. */
  private dropTimedOut(c: ConsumerRt): void {
    if (c.timer) this.scheduler.cancel(c.timer);
    c.timer = null;
    c.buffer = [];
    c.current = null;
    for (const tag of c.tags) this.consumerByTag.delete(tag);
    c.tags = [];
  }

  // ---------------------------------------------------------------- expiry

  /** Keeps exactly one expiry event scheduled at the earliest TTL deadline. */
  private afterEvent(): void {
    const t = this.broker.nextWakeup();
    if (t === null) return;
    const at = Math.max(t, this.scheduler.now);
    if (this.expiryEvent && !this.expiryEvent.cancelled && this.expiryAt <= at) return;
    if (this.expiryEvent) this.scheduler.cancel(this.expiryEvent);
    this.expiryAt = at;
    this.expiryEvent = this.scheduler.at(at, () => {
      this.expiryEvent = null;
      this.expiryAt = Infinity;
      this.broker.tick();
      this.afterEvent();
    });
  }

  // ---------------------------------------------------------------- events

  private record(type: TraceType, messageId: number | null, params: TraceEvent["params"]): void {
    const site = this.ctx.siteId;
    this.trace.push({ seq: ++this.ctx.counter.seq, time: this.scheduler.now, type, messageId, params, ...(site !== null ? { site } : {}) });
    if (this.trace.length > TRACE_BUFFER) this.trace.splice(0, this.trace.length - TRACE_BUFFER);
  }

  private lastStage(message: number): number {
    return this.stageOf.get(message) ?? -1;
  }

  /** `advance`: later hops of the message come after this one (false for deliveries, which end a journey). */
  private pulse(edge: string, kind: Pulse["kind"], message: number, stage: number, advance = true): void {
    if (this.pulses.length < PULSE_BUFFER) this.pulses.push({ edge, kind, message, stage });
    if (advance && stage > this.lastStage(message)) {
      this.stageOf.delete(message);
      this.stageOf.set(message, stage);
      if (this.stageOf.size > STAGE_MEMORY) {
        const oldest = this.stageOf.keys().next();
        if (oldest.done !== true) this.stageOf.delete(oldest.value);
      }
    }
  }

  /**
   * Binding and alternate-exchange hops of one routing step. A hop's stage grows with the
   * depth of its source exchange (exchange-to-exchange bindings, alternate exchanges).
   */
  private pulseBindings(bindings: readonly BindingDef[], alternates: readonly string[], kind: Pulse["kind"], message: number, base: number): void {
    const depth = new Map<string, number>();
    const aeNames = new Set(alternates);
    const fed = new Set(bindings.filter((b) => b.destinationType === "exchange").map((b) => b.destination));
    for (const b of bindings) if (!fed.has(b.source) && !aeNames.has(b.source)) depth.set(b.source, 0);
    for (const ae of alternates) if (!depth.has(ae)) depth.set(ae, 1);
    for (let round = 0; round < bindings.length; round++) {
      for (const b of bindings) {
        const d = depth.get(b.source);
        if (d !== undefined && b.destinationType === "exchange" && (depth.get(b.destination) ?? -1) < d + 1) depth.set(b.destination, d + 1);
      }
    }
    for (const b of bindings) {
      const id = this.bindingIdByKey.get(bindingKey(b.source, b.destinationType, b.destination, b.routingKey, b.arguments));
      if (id === undefined) continue;
      this.bindingHits.set(id, (this.bindingHits.get(id) ?? 0) + 1);
      this.pulse(edgeIds.binding(id), kind, message, base + 1 + (depth.get(b.source) ?? 0));
    }
    for (const ae of alternates) {
      const aeId = this.exchangeIdByName.get(ae);
      for (const x of this.scenario.topology.exchanges) {
        if (aeId !== undefined && x.alternateExchange === aeId) this.pulse(edgeIds.alternate(x.id), kind, message, base + (depth.get(ae) ?? 1));
      }
    }
  }

  private counters(queueName: string): QueueCounters | undefined {
    const id = this.queueIdByName.get(queueName);
    return id === undefined ? undefined : this.queueCounters.get(id);
  }

  private consumerName(tag: string): string {
    return this.consumerByTag.get(tag)?.spec.name ?? this.linkByTag.get(tag)?.spec.name ?? tag;
  }

  private onBrokerEvent(e: BrokerEvent): void {
    switch (e.type) {
      case "published": {
        const p = this.publishing;
        // Event exchange messages are recorded as "broker-event".
        if (!p && e.exchange === EVENT_EXCHANGE) break;
        if (p && p.spec.exchange !== DEFAULT_EXCHANGE_ID) this.pulse(edgeIds.producer(p.spec.id), "msg", e.messageId, this.lastStage(e.messageId) + 1);
        const via = this.linkPublishing?.spec ?? this.remotePublisher;
        if (via) this.pulse(edgeIds.link(via.id), "msg", e.messageId, this.lastStage(e.messageId) + 1);
        this.record("published", e.messageId, {
          producer: p?.spec.name ?? via?.name ?? this.replying?.spec.name ?? "", exchange: e.exchange, key: e.routingKey, ...(p && p.hashedKey !== null ? { hashed: p.hashedKey } : {}),
        });
        break;
      }
      case "routed": {
        const p = this.publishing;
        const base = this.lastStage(e.messageId);
        if (p && p.spec.exchange === DEFAULT_EXCHANGE_ID) {
          for (const q of e.queues) {
            const qid = this.queueIdByName.get(q);
            if (qid !== undefined) this.pulse(edgeIds.producerDirect(p.spec.id, qid), "msg", e.messageId, base + 1);
          }
        }
        this.pulseBindings(e.bindings, e.alternates, "msg", e.messageId, base);
        this.record("routed", e.messageId, { queues: e.queues.join(", "), count: e.queues.length });
        break;
      }
      case "unroutable":
        if (this.publishing?.spec.protocol === "amqp10") this.record("unroutable-released", e.messageId, {});
        else this.record(e.returned ? "returned" : "unroutable", e.messageId, {});
        break;
      case "enqueued": {
        const c = this.counters(e.queue);
        if (c) c.enqueued++;
        if (this.broker.stream(e.queue) === undefined) this.record("enqueued", e.messageId, { queue: e.queue });
        break;
      }
      case "appended":
        this.record("appended", e.messageId, { queue: e.queue, offset: e.offset });
        break;
      case "retention": {
        const c = this.counters(e.queue);
        if (c) c.dropped += e.removed;
        this.record("retention", null, { queue: e.queue, count: e.removed, offset: e.firstOffset });
        break;
      }
      case "chunk-skipped":
        this.record("chunk-skipped", null, { queue: e.queue, consumer: this.consumerName(e.consumerTag), count: e.count, offset: e.firstOffset });
        break;
      case "reply-delivered":
        break;
      case "broker-filtered": {
        const c = this.consumerByTag.get(e.consumerTag);
        if (c) c.view.brokerFiltered += e.count;
        break;
      }
      case "history-replayed":
        this.record("history-replayed", null, { exchange: e.exchange, queue: e.queue, count: e.count });
        break;
      case "deferred":
        this.record("deferred", e.messageId, { queue: e.queue, token: e.token, until: e.until });
        break;
      case "deferral-claimed":
        this.record("deferral-claimed", e.messageId, { queue: e.queue, token: e.token });
        break;
      case "deferral-expired":
        this.record("deferral-expired", e.messageId, { queue: e.queue, token: e.token });
        break;
      case "queue-deleted": {
        const id = this.queueIdByName.get(e.queue);
        if (id !== undefined) this.deleted[id] = e.reason;
        this.record("queue-deleted", null, { queue: e.queue, reason: e.reason, count: e.messages });
        break;
      }
      case "queue-unavailable": {
        const c = this.counters(e.queue);
        if (c) c.rejectedPublish++;
        this.record("queue-unavailable", e.messageId, { queue: e.queue });
        break;
      }
      case "messages-lost":
        this.record("messages-lost", null, { queue: e.queue, count: e.count, cause: e.cause });
        break;
      case "publish-rejected": {
        const c = this.counters(e.queue);
        if (c) c.rejectedPublish++;
        this.record("publish-rejected", e.messageId, { queue: e.queue });
        break;
      }
      case "confirmed":
        if (!e.ack && this.publishing && confirmsOf(this.publishing.spec)) this.record("confirm-nack", e.messageId, {});
        break;
      case "delivered": {
        const c = this.counters(e.queue);
        if (c) c.delivered++;
        const rt = this.consumerByTag.get(e.consumerTag);
        if (rt) {
          rt.view.delivered++;
          this.pulse(edgeIds.consumer(rt.spec.id), "msg", e.messageId, this.lastStage(e.messageId) + 1, false);
        }
        this.record("delivered", e.messageId, {
          queue: e.queue, consumer: this.consumerName(e.consumerTag), redelivered: e.redelivered, tag: e.deliveryTag, count: e.deliveryCount,
          ...(e.offset !== null ? { offset: e.offset } : {}),
        });
        break;
      }
      case "acked": {
        const c = this.counters(e.queue);
        if (c) c.acked++;
        const rt = this.consumerByTag.get(e.consumerTag);
        if (rt) rt.view.acked++;
        this.record("acked", e.messageId, { queue: e.queue, consumer: this.consumerName(e.consumerTag), tag: e.deliveryTag });
        break;
      }
      case "nacked": {
        const rt = this.consumerByTag.get(e.consumerTag);
        if (rt) {
          if (e.requeue) rt.view.requeued++;
          else rt.view.rejected++;
        }
        this.record("nacked", e.messageId, {
          queue: e.queue, consumer: this.consumerName(e.consumerTag), requeue: e.requeue, tag: e.deliveryTag, method: e.method,
        });
        break;
      }
      case "requeued": {
        const params: TraceEvent["params"] = {
          queue: e.queue, cause: e.cause, count: e.deliveryCount, position: this.broker.queue(e.queue)?.settings.requeue ?? "front",
        };
        if (e.delayedUntil !== null) params["until"] = e.delayedUntil;
        this.record("requeued", e.messageId, params);
        break;
      }
      case "dead-letter-pending":
        this.record("dead-letter-pending", e.messageId, { queue: e.queue, reason: e.reason });
        break;
      case "consumer-timeout": {
        const rt = this.consumerByTag.get(e.consumerTag);
        this.record("consumer-timeout", null, { queue: e.queue, consumer: this.consumerName(e.consumerTag), closed: e.closed });
        if (rt) this.dropTimedOut(rt);
        break;
      }
      case "active-consumer":
        this.record("active-consumer", null, { queue: e.queue, consumer: this.consumerName(e.consumerTag) });
        break;
      case "dead-lettered": {
        const c = this.counters(e.queue);
        if (c) c.deadLettered++;
        const qid = this.queueIdByName.get(e.queue);
        const dl = this.lastStage(e.messageId) + 1;
        if (qid !== undefined) this.pulse(edgeIds.deadLetter(qid), "dead", e.messageId, dl);
        this.pulseBindings(e.bindings, e.alternates, "dead", e.messageId, dl);
        this.record("dead-lettered", e.messageId, { queue: e.queue, reason: e.reason, exchange: e.exchange, targets: e.targets.join(", "), count: e.targets.length });
        break;
      }
      case "discarded": {
        const c = this.counters(e.queue);
        if (c) c.dropped++;
        this.record("discarded", e.messageId, { queue: e.queue, reason: e.reason });
        break;
      }
      case "purged":
        this.record("purged", null, { queue: e.queue, count: e.count });
        break;
      case "delayed":
        this.record("delayed", e.messageId, { exchange: e.exchange, until: e.until });
        break;
      case "broker-event":
        this.record("broker-event", null, { name: e.name });
        break;
      case "alarm":
        this.record("alarm", null, { resource: e.resource, active: e.active, usage: e.usage, limit: e.limit });
        if (!this.broker.blocked) this.scheduler.after(0, () => this.unblockProducers());
        break;
      default:
        break;
    }
  }

  /** Name of a consumer by id (tests and exports). */
  scenarioConsumerName(id: string): string | undefined {
    return this.consumers.get(id)?.spec.name;
  }

  // ------------------------------------------------------------- snapshots

  /** Trace events and pulses since the previous call. */
  drain(sinceSeq: number): SimDrain {
    const events = this.trace.filter((e) => e.seq > sinceSeq);
    const pulses = this.pulses;
    this.pulses = [];
    return { events, pulses };
  }

  private streamView(stream: StreamQueue): StreamView {
    const cursors: Record<string, number> = {};
    for (const [tag, rt] of this.consumerByTag) {
      const at = this.broker.streamCursor(tag);
      if (at !== null && this.broker.consumerQueue(tag) === stream.name) cursors[rt.spec.id] = at;
    }
    return {
      name: stream.name, first: stream.firstOffset, next: stream.nextOffset, messages: stream.messageCount, bytes: stream.byteCount,
      chunks: stream.chunkCount, segments: stream.segmentStarts(), cursors, stored: Object.fromEntries(stream.storedOffsets),
    };
  }

  private static messageView(qm: QueuedMessage, offset: number | null): MessageView {
    return {
      id: qm.message.id, offset, deliveryCount: qm.deliveryCount, availableAt: qm.availableAt,
      exchange: qm.message.exchange, routingKey: qm.message.routingKey, priority: qm.priority,
      redelivered: qm.redelivered, enqueuedAt: qm.enqueuedAt, expiresAt: qm.expiresAt, bodySize: qm.message.bodySize,
      properties: qm.message.properties,
    };
  }

  state(): SimState {
    const queues: Record<string, QueueView> = {};
    const deletedQueues = { ...this.deleted };
    for (const [id, name] of this.queueNames) {
      const c = this.queueCounters.get(id);
      if (!c) continue;
      const parts = this.superPartitions.get(id);
      const single = this.broker.stream(name);
      if (parts !== undefined || single !== undefined) {
        const streams = (parts ?? [name]).map((n) => this.broker.stream(n)).filter((x): x is StreamQueue => x !== undefined);
        const unacked = (parts ?? [name]).reduce((n, part) => n + this.broker.unackedCount(part), 0);
        const tail = single
          ? single.tail(MESSAGE_VIEW_LIMIT).toReversed().map((e) => ClusterSimulation.messageView(
            { message: e.message, enqueuedAt: e.timestamp, expiresAt: null, redelivered: false, priority: 0, deliveryCount: 0, acquiredCount: 0, availableAt: null },
            e.offset,
          ))
          : [];
        queues[id] = {
          name, type: parts !== undefined ? "super-stream" : "stream", streams: streams.map((x) => this.streamView(x)),
          ready: streams.reduce((n, x) => n + x.messageCount, 0), delayed: 0, deferred: 0, pendingDeadLetters: 0, deliveryLimit: null, activeConsumer: null,
          unacked, readyBytes: streams.reduce((n, x) => n + x.byteCount, 0), ...c, messages: tail,
        };
        continue;
      }
      const q = this.broker.queue(name);
      if (!q) continue;
      const active = this.broker.activeConsumerOf(name);
      queues[id] = {
        name, type: q.type, streams: [], ready: q.readyCount, delayed: q.delayedCount - q.deferredCount, deferred: q.deferredCount, pendingDeadLetters: q.pendingDeadLetters.length,
        deliveryLimit: q.settings.deliveryLimit, activeConsumer: active === null ? null : (this.consumerByTag.get(active)?.spec.id ?? null),
        unacked: this.broker.unackedCount(name), readyBytes: q.readyBytes, ...c,
        messages: q.list(MESSAGE_VIEW_LIMIT).map((qm) => ClusterSimulation.messageView(qm, null)),
      };
    }
    const producers: Record<string, ProducerView> = {};
    for (const [id, p] of this.producers) producers[id] = { ...p.view, node: this.clientNode.get(id) ?? null };
    const consumers: Record<string, ConsumerView> = {};
    for (const [id, c] of this.consumers) {
      consumers[id] = {
        ...c.view,
        active: c.tags.length > 0,
        unacked: c.tags.reduce((n, tag) => n + (this.broker.consumerUnacked(tag) ?? 0), 0),
        buffered: c.buffer.length,
        busy: c.current !== null,
        subscription: c.subscription,
        subscriptionReady: c.subscription === null ? 0 : (this.broker.queue(c.subscription)?.readyCount ?? 0),
        node: this.clientNode.get(id) ?? null,
        waiting: c.waiting,
      };
    }
    return {
      time: this.scheduler.now,
      queues,
      deletedQueues,
      producers,
      consumers,
      bindings: Object.fromEntries(this.bindingHits),
      issues: this.issues,
      hasPendingWork: this.scheduler.nextTime() !== null,
      broker: this.brokerView(),
      links: Object.fromEntries([...this.links].map(([id, l]) => [id, { transferred: l.transferred, inFlight: l.inFlight, running: l.tag !== null, done: l.done }])),
      cluster: this.clusterView(),
      sites: {},
      disconnected: [],
    };
  }

  private brokerView(): BrokerView {
    const usage = this.broker.resourceUsage();
    const delayed: Record<string, number> = {};
    for (const x of this.scenario.topology.exchanges) {
      if (x.type !== "x-delayed-message") continue;
      const n = this.broker.delayedCount(x.name);
      if (n > 0) delayed[x.id] = n;
    }
    const alarms: AlarmResource[] = [];
    const b = this.scenario.broker;
    if (b.memoryLimit !== null && usage.memory >= b.memoryLimit) alarms.push("memory");
    if (b.diskLimit !== null && usage.disk >= b.diskLimit) alarms.push("disk");
    return { memory: usage.memory, disk: usage.disk, alarms, delayed };
  }

  /** Full trace (bounded), for tests and exports. */
  traceSince(sinceSeq: number): TraceEvent[] {
    return this.trace.filter((e) => e.seq > sinceSeq);
  }
}

// ------------------------------------------------------- several clusters

/** Message ids of each further cluster start this far apart, so ids stay unique. */
const SITE_MESSAGE_ID_SPAN = 1_000_000_000;

/**
 * Splits a scenario into one scenario per cluster. Bindings between clusters cannot exist in
 * RabbitMQ: they are reported and left out. Every cluster gets the version, broker settings and
 * policies of the scenario.
 */
function splitScenario(s: Scenario, issues: SimIssue[]): Map<string | null, Scenario> {
  for (const b of s.topology.bindings) {
    if (siteOf(s, b.source) !== siteOf(s, b.destination)) issues.push({ target: b.id, severity: "error", code: "binding.crossCluster", params: {} });
  }
  return new Map([null, ...s.sites.map((x) => x.id)].map((site) => [site, scenarioForSite(s, site)]));
}

interface SitePart {
  site: string | null;
  sim: ClusterSimulation;
}

/**
 * Simulation of a scenario: the main cluster and any further clusters, on one virtual clock.
 * Shovels and federation links may cross clusters; a WAN outage stops them until it ends.
 * Without further clusters this is exactly one ClusterSimulation.
 */
export class Simulation {
  readonly scheduler = new Scheduler();
  private readonly counter = { seq: 0 };
  private readonly parts: SitePart[] = [];
  private readonly ownIssues: SimIssue[] = [];
  private readonly owner = new Map<string, ClusterSimulation>();
  /** Clusters cut off by the WAN ("" = main cluster). */
  private readonly down = new Set<string>();
  private readonly scenario: Scenario;

  constructor(scenario: Scenario) {
    this.scenario = scenario;
    const single = scenario.sites.length === 0;
    const scenarios = single ? new Map<string | null, Scenario>([[null, scenario]]) : splitScenario(scenario, this.ownIssues);
    let i = 0;
    for (const [site, sub] of scenarios) {
      const sim = new ClusterSimulation(sub, {
        scheduler: this.scheduler, counter: this.counter, siteId: site, firstMessageId: 1 + i * SITE_MESSAGE_ID_SPAN,
        remote: single ? null : (spec) => this.remoteTarget(site, spec),
        consumersChanged: () => {
          for (const p of this.parts) if (p.site !== site) p.sim.syncLinks();
        },
      });
      i++;
      this.parts.push({ site, sim });
      const ids = [
        ...sub.topology.exchanges, ...sub.topology.queues, ...sub.topology.bindings,
        ...sub.clients.producers, ...sub.clients.consumers, ...sub.links,
      ].map((x) => x.id);
      for (const id of ids) this.owner.set(id, sim);
    }
    for (const p of this.parts) p.sim.connectRemoteLinks();
    for (const ev of scenario.wanEvents) this.scheduler.at(ev.at, () => this.wan(ev.action === "disconnect", ev.site));
  }

  private get main(): ClusterSimulation {
    const p = this.parts[0];
    if (!p) throw new Error("simulation without clusters");
    return p.sim;
  }

  private remoteTarget(from: string | null, spec: LinkSpec): RemoteTarget | null {
    const s = this.scenario;
    const to = siteOf(s, spec.destination);
    const part = this.parts.find((p) => p.site === to);
    if (!part || to === from) return null;
    const dest = part.sim.destinationOf(spec.destination);
    if (dest === null) return null;
    return {
      ...dest,
      bindings: s.topology.bindings.filter((b): b is BindingSpec => b.source === spec.destination),
      cluster: to === null ? "" : (s.sites.find((x) => x.id === to)?.name ?? to),
      publish: (exchange, routingKey, properties, bodySize) => part.sim.acceptFromLink({ id: spec.id, name: spec.name }, exchange, routingKey, properties, bodySize),
      wanted: () => part.sim.hasActiveConsumer(spec.destination),
      reachable: () => !this.down.has(from ?? "") && !this.down.has(to ?? ""),
    };
  }

  /** Cuts (or restores) the WAN between one cluster and all others. */
  private wan(cut: boolean, site: string | null): void {
    const key = site ?? "";
    if (cut === this.down.has(key)) return;
    if (cut) this.down.add(key);
    else this.down.delete(key);
    const name = site === null ? "" : (this.scenario.sites.find((x) => x.id === site)?.name ?? site);
    this.main.note(cut ? "wan-disconnected" : "wan-connected", { cluster: name });
    for (const p of this.parts) p.sim.wanChanged();
  }

  get broker(): Broker {
    return this.main.broker;
  }

  get issues(): SimIssue[] {
    return [...this.ownIssues, ...this.parts.flatMap((p) => p.sim.issues)];
  }

  get now(): number {
    return this.scheduler.now;
  }

  /** Runs the next scheduled event. Returns false if nothing is scheduled. */
  step(): boolean {
    return this.scheduler.step();
  }

  /**
   * Advances the virtual clock to `time`, running at most `maxEvents` events.
   * Returns false if the event budget ran out before reaching `time`.
   */
  advanceTo(time: number, maxEvents = Infinity): boolean {
    let n = 0;
    for (;;) {
      const next = this.scheduler.nextTime();
      if (next === null || next > time) break;
      if (n >= maxEvents) return false;
      this.scheduler.step();
      n++;
    }
    this.scheduler.runUntil(time);
    return true;
  }

  nextEventTime(): number | null {
    return this.scheduler.nextTime();
  }

  publishOnce(producerId: string): void {
    this.owner.get(producerId)?.publishOnce(producerId);
  }

  setConsumerActive(consumerId: string, active: boolean): void {
    this.owner.get(consumerId)?.setConsumerActive(consumerId, active);
  }

  purge(queueId: string): void {
    this.owner.get(queueId)?.purge(queueId);
  }

  /** Node action in one cluster (site id, or null for the main cluster); "wan-cut"/"wan-restore" act on its WAN. */
  clusterAction(action: ClusterAction | "grow" | "shrink" | "rebalance" | "wan-cut" | "wan-restore", node: string | null, site: string | null = null): void {
    if (action === "wan-cut" || action === "wan-restore") {
      this.wan(action === "wan-cut", site);
      return;
    }
    this.parts.find((p) => p.site === site)?.sim.clusterAction(action, node);
  }

  scenarioConsumerName(id: string): string | undefined {
    return this.owner.get(id)?.scenarioConsumerName(id);
  }

  drain(sinceSeq: number): SimDrain {
    if (this.parts.length === 1) return this.main.drain(sinceSeq);
    const events: TraceEvent[] = [];
    const pulses: Pulse[] = [];
    for (const p of this.parts) {
      const d = p.sim.drain(sinceSeq);
      events.push(...d.events);
      pulses.push(...d.pulses);
    }
    return { events: events.toSorted((a, b) => a.seq - b.seq), pulses };
  }

  state(): SimState {
    const st = this.main.state();
    if (this.parts.length === 1) return st;
    st.issues = this.issues;
    for (const p of this.parts.slice(1)) {
      const o = p.sim.state();
      Object.assign(st.queues, o.queues);
      Object.assign(st.deletedQueues, o.deletedQueues);
      Object.assign(st.producers, o.producers);
      Object.assign(st.consumers, o.consumers);
      Object.assign(st.bindings, o.bindings);
      Object.assign(st.links, o.links);
      if (p.site !== null) st.sites[p.site] = { broker: o.broker, cluster: o.cluster };
    }
    st.disconnected = [...this.down];
    return st;
  }

  traceSince(sinceSeq: number): TraceEvent[] {
    return this.parts.flatMap((p) => p.sim.traceSince(sinceSeq)).toSorted((a, b) => a.seq - b.seq);
  }
}

/** MQTT QoS 0 subscribers receive without acknowledgements; everyone else follows the autoAck setting. */
function autoAckOf(c: ConsumerSpec): boolean {
  if (isMqtt(c.protocol)) return c.mqttQos === 0;
  return c.protocol === "stream" ? false : c.autoAck;
}

/** Publisher confirms: MQTT QoS 1 (PUBACK) and the stream protocol always confirm. */
function confirmsOf(p: ProducerSpec): boolean {
  if (isMqtt(p.protocol)) return p.mqttQos === 1;
  // A channel is either transactional or in confirm mode, never both.
  return p.protocol === "stream" ? true : p.confirms && !transactional(p);
}

/** AMQP 0-9-1 transactions (tx.select); other protocols have none. */
function transactional(p: ProducerSpec): boolean {
  return p.protocol === "amqp091" && p.txSize !== null;
}

/** Formats a header value compactly for display (used by inspectors and exports). */
export function formatHeaderValue(v: HeaderValue): string {
  return typeof v === "string" ? v : JSON.stringify(v);
}
