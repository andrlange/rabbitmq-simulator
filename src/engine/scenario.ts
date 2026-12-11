/**
 * Scenario format: everything needed to rebuild a simulation run.
 * Same scenario + same seed => identical event trace.
 *
 * Nodes reference each other by stable ids, not by name, so renaming an
 * exchange or queue keeps its bindings and clients.
 */
import { type Arguments, CORE_EXCHANGE_TYPES, type CoreExchangeType, EXCHANGE_TYPES, type ExchangeType, type HeaderValue, type Headers } from "./model";
import type { DeadLetterStrategy, DelayedRetryType, OverflowMode } from "./queues/queue";
import { LATEST_VERSION, type Version, isVersion } from "./version";
import { type EffectiveArguments, POLICY_APPLY_TO, type PolicySpec, effectiveArguments } from "./policies";

export const FORMAT_VERSION = 1;

/** Pseudo id for the default exchange (""), usable as producer target and dead-letter exchange. */
export const DEFAULT_EXCHANGE_ID = "@default";

export interface ExchangeSpec {
  id: string;
  name: string;
  type: ExchangeType;
  durable: boolean;
  internal: boolean;
  /** Id of the alternate exchange, or null. */
  alternateExchange: string | null;
  /** Delayed-message exchange: routing type once the delay is over (x-delayed-type). */
  delayedType: CoreExchangeType;
  /** Consistent-hash exchange: hash this header instead of the routing key (hash-header), or null. */
  hashHeader: string | null;
  /** Consistent-hash exchange: hash this property instead of the routing key (hash-property), or null. */
  hashProperty: HashProperty | null;
  /** Recent history exchange: messages kept (x-recent-history-length), or null for the default 20. */
  historyLength: number | null;
  /** Cluster this belongs to: a site id, or null for the main cluster. */
  site: string | null;
}

export const HASH_PROPERTIES = ["message_id", "correlation_id", "timestamp"] as const;
export type HashProperty = (typeof HASH_PROPERTIES)[number];

export const QUEUE_TYPES = ["classic", "quorum", "stream", "super-stream"] as const;
export type QueueType = (typeof QUEUE_TYPES)[number];

export interface QueueSpec {
  id: string;
  name: string;
  type: QueueType;
  durable: boolean;
  /** Exclusive: belongs to the connection of its first consumer, deleted when it closes. */
  exclusive: boolean;
  /** Auto-delete: deleted when its last consumer is cancelled. */
  autoDelete: boolean;
  /** x-expires in ms: deleted after being unused this long. */
  expires: number | null;
  messageTtl: number | null;
  maxLength: number | null;
  maxLengthBytes: number | null;
  overflow: OverflowMode | null;
  maxPriority: number | null;
  /** Exchange id, DEFAULT_EXCHANGE_ID, or null for no dead lettering. */
  deadLetterExchange: string | null;
  deadLetterRoutingKey: string | null;
  lazy: boolean;
  singleActiveConsumer: boolean;
  /** Quorum: x-delivery-limit; null = the version's default, -1 = unlimited. */
  deliveryLimit: number | null;
  /** Quorum: x-dead-letter-strategy. */
  deadLetterStrategy: DeadLetterStrategy;
  /** Quorum 4.3+: delayed retries for returned messages. */
  delayedRetry: { type: DelayedRetryType; min: number; max: number } | null;
  /** Quorum 4.3+: x-consumer-timeout in ms, or null for the broker default. */
  consumerTimeout: number | null;
  /** Streams: x-max-age ("7D", "12h", …), or null. */
  maxAge: string | null;
  /** Streams: x-stream-max-segment-size-bytes, or null for the default (500 MB). */
  maxSegmentSizeBytes: number | null;
  /** Super streams: binding key of each partition, in partition order. */
  partitions: string[];
  /** Streams 4.4+: x-stream-initial-offset, or null. */
  initialOffset: "first" | "last" | "next" | null;
  /** Arguments the editor has no field for (kept from imports). */
  extraArguments: Arguments;
  /** Cluster: node the queue is declared on (leader for client-local), or null for the first node. */
  node: string | null;
  /** Cluster: x-queue-leader-locator (x-queue-master-locator min-masters before 3.10). */
  leaderLocator: LeaderLocator;
  /** Cluster: quorum x-quorum-initial-group-size / stream x-initial-cluster-size; null = default. */
  replicas: number | null;
  /** Cluster 4.4+: place quorum members in different availability zones first (model of AZ-aware placement). */
  azPlacement: boolean;
  /** Classic mirrored queues (≤3.13), set by a policy: ha-mode, ha-params, ha-sync-mode. */
  mirroring: Mirroring | null;
  /** Cluster this belongs to: a site id, or null for the main cluster. */
  site: string | null;
}

export const LEADER_LOCATORS = ["client-local", "balanced"] as const;
export type LeaderLocator = (typeof LEADER_LOCATORS)[number];

export interface Mirroring {
  mode: "all" | "exactly";
  /** ha-params for exactly: number of replicas including the master. */
  count: number;
  sync: "manual" | "automatic";
}

export interface BindingSpec {
  id: string;
  /** Source exchange id. */
  source: string;
  /** Destination queue or exchange id. */
  destination: string;
  routingKey: string;
  /** Binding arguments, e.g. x-match and header values for headers exchanges. */
  arguments: Arguments;
}

/**
 * Client protocol of a producer or consumer. Every protocol maps onto the same exchanges and
 * queues; the profile decides addressing, acknowledgements and defaults.
 * https://www.rabbitmq.com/docs/protocols
 */
export const CLIENT_PROTOCOLS = ["amqp091", "amqp10", "mqtt311", "mqtt5", "stomp", "stream"] as const;
export type ClientProtocol = (typeof CLIENT_PROTOCOLS)[number];

export function isMqtt(p: ClientProtocol): boolean {
  return p === "mqtt311" || p === "mqtt5";
}

export const COMPRESSIONS = ["none", "gzip", "snappy", "lz4", "zstd"] as const;
export type Compression = (typeof COMPRESSIONS)[number];

export const PRODUCER_PATTERNS = ["constant", "poisson", "burst", "manual"] as const;
export type ProducerPattern = (typeof PRODUCER_PATTERNS)[number];

export interface ProducerSpec {
  id: string;
  name: string;
  /** Exchange id, DEFAULT_EXCHANGE_ID, or null when not connected. */
  exchange: string | null;
  /** Used in turn, one per message. */
  routingKeys: string[];
  pattern: ProducerPattern;
  /** Messages per second (constant, poisson). */
  rate: number;
  /** Messages per burst and pause between bursts (burst). */
  burstSize: number;
  burstIntervalMs: number;
  /** Stop after this many messages, or null for no limit. */
  limit: number | null;
  bodySize: number;
  persistent: boolean;
  priority: number | null;
  /** Per-message TTL in milliseconds (expiration property), or null. */
  expiration: number | null;
  headers: Headers;
  mandatory: boolean;
  confirms: boolean;
  /** Delay in ms: quorum queues 4.4+ hold the message until now + delay (x-opt-delivery-time). */
  delayMs: number | null;
  /** Streams: x-stream-filter-value per message, used in turn (empty: none). */
  filterValues: string[];
  /** Super streams: hash the routing key (stream clients) or use it as the binding key. */
  superStreamRouting: "hash" | "key";
  protocol: ClientProtocol;
  /** MQTT publish QoS: 0 at most once, 1 at least once (PUBACK = confirm). */
  mqttQos: 0 | 1;
  /** MQTT and STOMP over WebSocket (Web-MQTT, Web-STOMP plugins): same semantics, other transport. */
  webSocket: boolean;
  /** Cluster: node the client connects to (null = first node), and whether it reconnects elsewhere. */
  node: string | null;
  reconnect: boolean;
  /** RPC client: reply_to is direct reply-to ("amq.rabbitmq.reply-to"), a queue id, or none. */
  replyTo: string | null;
  /** AMQP 0-9-1 transactions: tx.commit after this many messages, or null for none. */
  txSize: number | null;
  /** Share of transactions rolled back instead of committed (0 to 1). */
  txRollback: number;
  /** Stream protocol: messages per sub-entry batch (null = no batching). Throughput mode only. */
  subEntrySize: number | null;
  /** Stream protocol: compression of sub-entry batches. Throughput mode only. */
  compression: Compression;
  /** Cluster this belongs to: a site id, or null for the main cluster. */
  site: string | null;
}

export interface ConsumerSpec {
  id: string;
  name: string;
  /** Queue id, or null when not connected. */
  queue: string | null;
  /** basic.qos prefetch count; 0 = unlimited. */
  prefetch: number;
  autoAck: boolean;
  /** Mean processing time per message. */
  processingMs: number;
  processing: "fixed" | "exponential";
  /** Share of messages that fail processing, 0..1. */
  failureRate: number;
  /**
   * What a failed message gets: basic.nack with requeue, basic.reject with requeue, or
   * basic.reject without requeue (dead lettering). Quorum queues 4.3+ count only rejects.
   */
  onFailure: FailureAction;
  /** Consumer priority (x-priority argument). */
  priority: number;
  /** Streams: where a new consumer starts (x-stream-offset). */
  offset: StreamOffset;
  /** Absolute offset, or seconds of simulated time for "timestamp". */
  offsetValue: number;
  /** Streams: x-stream-filter values (empty: no filter). */
  filters: string[];
  /** Streams: x-stream-match-unfiltered. */
  matchUnfiltered: boolean;
  /** Streams (stream protocol): consumer name for single active consumer and offset tracking, or null. */
  group: string | null;
  singleActive: boolean;
  /** Streams: store offsets on the broker and resume there after a restart. */
  trackOffsets: boolean;
  /** Consumers can start cancelled and be switched on during the run. */
  active: boolean;
  protocol: ClientProtocol;
  /** MQTT: the topic exchange the subscription binds to (mqtt.exchange, usually amq.topic), or null. */
  subscribeTo: string | null;
  /** MQTT topic filters with / levels and the wildcards + and #. */
  topicFilters: string[];
  /** MQTT subscription QoS: 0 (no acknowledgements) or 1 (PUBACK). */
  mqttQos: 0 | 1;
  /** MQTT and STOMP over WebSocket (Web-MQTT, Web-STOMP plugins): same semantics, other transport. */
  webSocket: boolean;
  /** MQTT 5 session expiry interval in seconds (subscription queue x-expires), or null for none. */
  sessionExpirySec: number | null;
  /** AMQP 1.0 stream consumers: broker-side filter expression (4.1 property, 4.2 SQL). */
  amqpFilter: "none" | "property" | "sql";
  /** Property filter: key=value entries (properties and application properties). */
  propertyFilter: Headers;
  /** SQL filter expression. */
  sqlFilter: string;
  node: string | null;
  reconnect: boolean;
  /** RPC server: answers every processed message that carries reply_to. */
  reply: boolean;
  /** basic.consume exclusive: the only consumer of the queue. */
  exclusive: boolean;
  /** basic.qos global: prefetch shared by the channel (deprecated from 3.13). */
  globalQos: boolean;
  /** onFailure "defer" (AMQP 1.0, quorum 4.4): deadline of a deferred message in ms. */
  deferMs: number;
  /** onFailure "defer": the consumer claims its deferred message after this many ms, or never (null). */
  claimAfterMs: number | null;
  /** Cluster this belongs to: a site id, or null for the main cluster. */
  site: string | null;
}

/**
 * What a consumer does with a message it failed to process. AMQP 0-9-1: basic.nack with requeue,
 * basic.reject with requeue, or basic.reject without requeue. AMQP 1.0 outcomes: released
 * (requeue, not a failed delivery), modified with delivery-failed (requeue, counts) and
 * rejected ("reject": dead lettering).
 */
export const FAILURE_ACTIONS = ["requeue", "reject-requeue", "reject", "released", "modified", "defer"] as const;
/** "default": no x-stream-offset; the stream's x-stream-initial-offset (4.4) or next applies. */
export const STREAM_OFFSETS = ["default", "first", "last", "next", "offset", "timestamp"] as const;
export type StreamOffset = (typeof STREAM_OFFSETS)[number];
export type FailureAction = (typeof FAILURE_ACTIONS)[number];

/** Broker-wide settings: limits, flow control budgets, plugins and interceptors. */
export interface BrokerSpec {
  /** max_message_size in bytes, or null for the version's default. */
  maxMessageSize: number | null;
  /** vhost max-queues, or null for unlimited. */
  maxQueues: number | null;
  /** vhost max-connections (every producer and consumer is one connection), or null. */
  maxConnections: number | null;
  /** Memory budget (model) in bytes, or null for no memory alarm. */
  memoryLimit: number | null;
  /** Disk budget (model) in bytes, or null for no disk alarm. */
  diskLimit: number | null;
  /** Event exchange plugin enabled. */
  eventExchange: boolean;
  /** Incoming message interceptors (4.2+). */
  interceptors: { timestamp: boolean; routingNode: boolean; overwrite: boolean };
  /** mqtt.durable_queue_type: queue type of QoS 1 subscriptions (quorum from 3.10). */
  mqttDurableQueueType: "classic" | "quorum";
}

export function defaultBroker(): BrokerSpec {
  return {
    maxMessageSize: null, maxQueues: null, maxConnections: null, memoryLimit: null, diskLimit: null, eventExchange: false,
    interceptors: { timestamp: false, routingNode: false, overwrite: false }, mqttDurableQueueType: "classic",
  };
}

export interface Point {
  x: number;
  y: number;
}

export interface Scenario {
  formatVersion: typeof FORMAT_VERSION;
  name: string;
  description: string;
  rabbitmqVersion: Version;
  seed: number;
  topology: {
    exchanges: ExchangeSpec[];
    queues: QueueSpec[];
    bindings: BindingSpec[];
  };
  clients: {
    producers: ProducerSpec[];
    consumers: ConsumerSpec[];
  };
  layout: Record<string, Point>;
  broker: BrokerSpec;
  links: LinkSpec[];
  cluster: ClusterSpec;
  /** Policies and operator policies of the vhost (every cluster gets the same). */
  policies: PolicySpec[];
  /** Further clusters next to the main one, connected by shovels and federation. */
  sites: SiteSpec[];
  /** WAN outages between clusters, played at fixed times. */
  wanEvents: WanEventSpec[];
}

/**
 * A further cluster. Its exchanges, queues and clients are separate from the main cluster's;
 * only shovels and federation links cross. It shares version, broker settings and policies
 * with the main cluster (a modelling simplification the UI states).
 */
export interface SiteSpec {
  id: string;
  name: string;
  cluster: ClusterSpec;
}

export const WAN_ACTIONS = ["disconnect", "connect"] as const;
export type WanAction = (typeof WAN_ACTIONS)[number];

/** Cuts or restores the network between one cluster (site id, or null for main) and all others. */
export interface WanEventSpec {
  at: number;
  action: WanAction;
  site: string | null;
}

/**
 * Links that move messages inside the simulated broker:
 * - shovel: consumes from a queue and republishes to an exchange or a queue
 *   https://www.rabbitmq.com/docs/shovel
 * - federation-exchange: copies what the upstream exchange routes to the downstream exchange
 *   https://www.rabbitmq.com/docs/federated-exchanges
 * - federation-queue: moves messages from the upstream queue while the downstream queue has consumers
 *   https://www.rabbitmq.com/docs/federated-queues
 * In RabbitMQ these usually connect two brokers; the model keeps both ends in one vhost.
 */
export const LINK_KINDS = ["shovel", "federation-exchange", "federation-queue"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];
export const SHOVEL_ACK_MODES = ["on-confirm", "on-publish", "no-ack"] as const;
export type ShovelAckMode = (typeof SHOVEL_ACK_MODES)[number];

export interface LinkSpec {
  id: string;
  kind: LinkKind;
  name: string;
  /** Shovel and queue federation: a queue id; exchange federation: the upstream exchange id. */
  source: string;
  /** Shovel: exchange or queue id; federation: the downstream exchange or queue id. */
  destination: string;
  /** Shovel: routing key to publish with; null keeps the original key. */
  routingKey: string | null;
  ackMode: ShovelAckMode;
  prefetch: number;
  /** Shovel: stop after this many messages; null never stops. */
  deleteAfter: number | null;
  /** Exchange federation: how often a message may cross federation links. */
  maxHops: number;
  /** Time one transfer takes (network and republish), in ms. */
  latencyMs: number;
}

export function defaultLink(id: string, kind: LinkKind, source: string, destination: string): LinkSpec {
  return {
    id, kind, name: id, source, destination, routingKey: null, ackMode: "on-confirm", prefetch: 1000,
    deleteAfter: null, maxHops: 1, latencyMs: 20,
  };
}

/**
 * Simulated cluster. No nodes means a single broker without cluster behaviour.
 * https://www.rabbitmq.com/docs/clustering
 */
export interface NodeSpec {
  id: string;
  name: string;
  /** Availability zone tag (node_tags.az), or null. */
  az: string | null;
}

export const PARTITION_HANDLINGS = ["ignore", "pause_minority", "autoheal"] as const;
export type PartitionHandling = (typeof PARTITION_HANDLINGS)[number];
export const CLUSTER_ACTIONS = ["stop", "start", "isolate", "heal"] as const;
export type ClusterAction = (typeof CLUSTER_ACTIONS)[number];

/** A failure or repair the scenario plays at a fixed time (heal ignores the node). */
export interface ClusterEventSpec {
  at: number;
  action: ClusterAction;
  node: string | null;
}

export interface ClusterSpec {
  nodes: NodeSpec[];
  partitionHandling: PartitionHandling;
  /** Mnesia (≤4.2) or Khepri (experimental 3.13, default 4.2, only store from 4.3). */
  metadataStore: "mnesia" | "khepri";
  events: ClusterEventSpec[];
}

export function defaultCluster(): ClusterSpec {
  return { nodes: [], partitionHandling: "pause_minority", metadataStore: "mnesia", events: [] };
}

export type NodeKind = "producer" | "exchange" | "queue" | "consumer";

export function emptyScenario(version: Version = LATEST_VERSION): Scenario {
  return {
    formatVersion: FORMAT_VERSION,
    name: "",
    description: "",
    rabbitmqVersion: version,
    seed: 1,
    topology: { exchanges: [], queues: [], bindings: [] },
    clients: { producers: [], consumers: [] },
    layout: {},
    broker: defaultBroker(),
    links: [],
    cluster: defaultCluster(),
    policies: [],
    sites: [],
    wanEvents: [],
  };
}

export function nodeKind(s: Scenario, id: string): NodeKind | null {
  if (s.topology.exchanges.some((x) => x.id === id)) return "exchange";
  if (s.topology.queues.some((x) => x.id === id)) return "queue";
  if (s.clients.producers.some((x) => x.id === id)) return "producer";
  if (s.clients.consumers.some((x) => x.id === id)) return "consumer";
  return null;
}

export function defaultExchange(id: string, name: string): ExchangeSpec {
  return { id, name, type: "direct", durable: true, internal: false, alternateExchange: null, delayedType: "direct", hashHeader: null, hashProperty: null, historyLength: null, site: null };
}

export function defaultQueue(id: string, name: string): QueueSpec {
  return {
    id, name, type: "classic", durable: true, exclusive: false, autoDelete: false, expires: null, messageTtl: null, maxLength: null, maxLengthBytes: null, overflow: null,
    maxPriority: null, deadLetterExchange: null, deadLetterRoutingKey: null, lazy: false, singleActiveConsumer: false,
    deliveryLimit: null, deadLetterStrategy: "at-most-once", delayedRetry: null, consumerTimeout: null,
    maxAge: null, maxSegmentSizeBytes: null, partitions: ["0", "1", "2"], initialOffset: null, extraArguments: {},
    node: null, leaderLocator: "client-local", replicas: null, azPlacement: false, mirroring: null, site: null,
  };
}

export function defaultProducer(id: string, name: string): ProducerSpec {
  return {
    id, name, exchange: null, routingKeys: [""], pattern: "constant", rate: 1, burstSize: 10, burstIntervalMs: 5000,
    limit: null, bodySize: 1024, persistent: true, priority: null, expiration: null, headers: {}, mandatory: false, confirms: true, delayMs: null,
    filterValues: [], superStreamRouting: "hash", protocol: "amqp091", mqttQos: 1, webSocket: false, node: null, reconnect: true, replyTo: null, txSize: null, txRollback: 0, site: null, subEntrySize: null, compression: "none",
  };
}

export function defaultConsumer(id: string, name: string): ConsumerSpec {
  return {
    id, name, queue: null, prefetch: 10, autoAck: false, processingMs: 500, processing: "fixed",
    failureRate: 0, onFailure: "requeue", priority: 0, active: true,
    offset: "default", offsetValue: 0, filters: [], matchUnfiltered: false, group: null, singleActive: false, trackOffsets: false,
    protocol: "amqp091", subscribeTo: null, topicFilters: ["#"], mqttQos: 1, webSocket: false, sessionExpirySec: null, amqpFilter: "none", propertyFilter: {}, sqlFilter: "", node: null, reconnect: true, reply: false, exclusive: false, globalQos: false, deferMs: 10000, claimAfterMs: 3000, site: null,
  };
}

/** AMQP name of an exchange id ("" for the default exchange), or null if unknown. */
export function exchangeName(s: Scenario, id: string): string | null {
  if (id === DEFAULT_EXCHANGE_ID) return "";
  return s.topology.exchanges.find((x) => x.id === id)?.name ?? null;
}

/** Queue declaration arguments as RabbitMQ sees them. */
export function queueArguments(s: Scenario, q: QueueSpec): Arguments {
  const args: Arguments = { ...q.extraArguments };
  if (q.messageTtl !== null) args["x-message-ttl"] = q.messageTtl;
  if (q.maxLength !== null) args["x-max-length"] = q.maxLength;
  if (q.maxLengthBytes !== null) args["x-max-length-bytes"] = q.maxLengthBytes;
  if (q.overflow !== null) args["x-overflow"] = q.overflow;
  if (q.maxPriority !== null) args["x-max-priority"] = q.maxPriority;
  if (q.deadLetterExchange !== null) {
    const dlx = exchangeName(s, q.deadLetterExchange);
    if (dlx !== null) args["x-dead-letter-exchange"] = dlx;
  }
  if (q.deadLetterRoutingKey !== null) args["x-dead-letter-routing-key"] = q.deadLetterRoutingKey;
  if (q.lazy) args["x-queue-mode"] = "lazy";
  if (q.type === "stream" || q.type === "super-stream") return streamArguments(q);
  if (q.expires !== null) args["x-expires"] = q.expires;
  if (q.type !== "classic") args["x-queue-type"] = q.type;
  if (q.singleActiveConsumer) args["x-single-active-consumer"] = true;
  if (q.type === "quorum") {
    if (q.deliveryLimit !== null) args["x-delivery-limit"] = q.deliveryLimit;
    if (q.deadLetterStrategy !== "at-most-once") args["x-dead-letter-strategy"] = q.deadLetterStrategy;
    if (q.delayedRetry !== null) {
      args["x-delayed-retry-type"] = q.delayedRetry.type;
      args["x-delayed-retry-min"] = q.delayedRetry.min;
      args["x-delayed-retry-max"] = q.delayedRetry.max;
    }
    if (q.consumerTimeout !== null) args["x-consumer-timeout"] = q.consumerTimeout;
  }
  placementArguments(q, args);
  return args;
}

/** Declared arguments merged with the vhost's policies (what the broker uses). */
export function effectiveQueueArguments(s: Scenario, q: QueueSpec): EffectiveArguments {
  const declared = q.type === "stream" || q.type === "super-stream" ? streamArguments(q) : queueArguments(s, q);
  return effectiveArguments(s.policies, q.name, { kind: "queue", type: q.type }, declared, s.rabbitmqVersion);
}

export function effectiveExchangeArguments(s: Scenario, x: ExchangeSpec): EffectiveArguments {
  return effectiveArguments(s.policies, x.name, { kind: "exchange" }, exchangeArguments(s, x), s.rabbitmqVersion);
}

/** Arguments of a stream, or of each partition stream of a super stream. */
export function streamArguments(q: QueueSpec): Arguments {
  const args: Arguments = { ...q.extraArguments };
  if (q.type === "stream") args["x-queue-type"] = "stream";
  if (q.maxLengthBytes !== null) args["x-max-length-bytes"] = q.maxLengthBytes;
  if (q.maxAge !== null) args["x-max-age"] = q.maxAge;
  if (q.maxSegmentSizeBytes !== null) args["x-stream-max-segment-size-bytes"] = q.maxSegmentSizeBytes;
  if (q.initialOffset !== null) args["x-stream-initial-offset"] = q.initialOffset;
  placementArguments(q, args);
  return args;
}

/**
 * Placement arguments: x-queue-leader-locator (3.10+) and the initial member count.
 * https://www.rabbitmq.com/docs/clustering#replica-placement
 */
function placementArguments(q: QueueSpec, args: Arguments): void {
  if (q.leaderLocator !== "client-local") args["x-queue-leader-locator"] = q.leaderLocator;
  if (q.replicas === null) return;
  if (q.type === "quorum") args["x-quorum-initial-group-size"] = q.replicas;
  else if (q.type === "stream" || q.type === "super-stream") args["x-initial-cluster-size"] = q.replicas;
}

/** Is this id a super stream (a valid producer target)? */
export function isSuperStream(s: Scenario, id: string): boolean {
  return s.topology.queues.some((q) => q.id === id && q.type === "super-stream");
}

/** Exchange declaration arguments as RabbitMQ sees them. */
export function exchangeArguments(s: Scenario, x: ExchangeSpec): Arguments {
  const args: Arguments = {};
  if (x.alternateExchange !== null) {
    const ae = exchangeName(s, x.alternateExchange);
    if (ae !== null) args["alternate-exchange"] = ae;
  }
  if (x.type === "x-delayed-message") args["x-delayed-type"] = x.delayedType;
  if (x.type === "x-recent-history" && x.historyLength !== null) args["x-recent-history-length"] = x.historyLength;
  if (x.type === "x-consistent-hash") {
    if (x.hashHeader !== null && x.hashHeader !== "") args["hash-header"] = x.hashHeader;
    else if (x.hashProperty !== null) args["hash-property"] = x.hashProperty;
  }
  return args;
}

// ---------------------------------------------------------------- validation

export type ParseResult = { ok: true; scenario: Scenario } | { ok: false; error: string };

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function isHeaderValue(v: unknown): v is HeaderValue {
  if (v === null || typeof v === "string" || typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(isHeaderValue);
  if (isObj(v)) return Object.values(v).every(isHeaderValue);
  return false;
}

function headersOf(v: unknown): Headers {
  const out: Headers = {};
  if (!isObj(v)) return out;
  for (const [k, val] of Object.entries(v)) if (isHeaderValue(val)) out[k] = val;
  return out;
}

const str = (o: Obj, k: string, d: string): string => (typeof o[k] === "string" ? o[k] : d);
const bool = (o: Obj, k: string, d: boolean): boolean => (typeof o[k] === "boolean" ? o[k] : d);
const num = (o: Obj, k: string, d: number, min = -Infinity, max = Infinity): number => {
  const v = o[k];
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d;
};
const intOrNull = (o: Obj, k: string, min = 0): number | null => {
  const v = o[k];
  return typeof v === "number" && Number.isInteger(v) && v >= min ? v : null;
};
const strOrNull = (o: Obj, k: string): string | null => (typeof o[k] === "string" ? o[k] : null);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const stringsOf = (v: unknown, d: string[]): string[] => {
  if (!Array.isArray(v)) return d;
  return v.filter((x): x is string => typeof x === "string" && x !== "");
};

function oneOf<T extends string>(v: unknown, options: readonly T[], d: T): T {
  return options.find((o) => o === v) ?? d;
}

const OVERFLOW_MODES = ["drop-head", "reject-publish", "reject-publish-dlx"] as const;
const RETRY_TYPES = ["all", "failed", "returned"] as const;

function delayedRetryOf(v: unknown): QueueSpec["delayedRetry"] {
  if (!isObj(v)) return null;
  const min = intOrNull(v, "min");
  if (min === null) return null;
  return { type: oneOf(v["type"], RETRY_TYPES, "all"), min, max: Math.max(min, intOrNull(v, "max") ?? min) };
}

/**
 * Validates untrusted JSON (file import, share link) and fills defaults.
 * Unknown fields are dropped; references to missing nodes are cleared.
 */
export function parseScenario(input: unknown): ParseResult {
  if (!isObj(input)) return { ok: false, error: "not an object" };
  if (input["formatVersion"] !== FORMAT_VERSION) return { ok: false, error: `unsupported formatVersion ${String(input["formatVersion"])}` };
  const rv = input["rabbitmqVersion"];
  if (typeof rv !== "string" || !isVersion(rv)) return { ok: false, error: `unsupported rabbitmqVersion ${String(rv)}` };

  const topo = isObj(input["topology"]) ? input["topology"] : {};
  const clients = isObj(input["clients"]) ? input["clients"] : {};
  const sites = sitesOf(input["sites"]);
  const siteIds = new Set(sites.map((x) => x.id));
  const siteRef = (o: Obj): string | null => {
    const v = o["site"];
    return typeof v === "string" && siteIds.has(v) ? v : null;
  };
  const ids = new Set<string>();
  const takeId = (o: Obj): string | null => {
    const id = o["id"];
    if (typeof id !== "string" || id === "" || id === DEFAULT_EXCHANGE_ID || ids.has(id)) return null;
    ids.add(id);
    return id;
  };

  const exchanges: ExchangeSpec[] = [];
  for (const o of list(topo["exchanges"])) {
    const id = takeId(o);
    if (id === null) continue;
    exchanges.push({
      id, name: str(o, "name", ""), type: oneOf(o["type"], EXCHANGE_TYPES, "direct"),
      durable: bool(o, "durable", true), internal: bool(o, "internal", false), alternateExchange: strOrNull(o, "alternateExchange"),
      delayedType: oneOf(o["delayedType"], CORE_EXCHANGE_TYPES, "direct"), hashHeader: strOrNull(o, "hashHeader"),
      hashProperty: o["hashProperty"] === null ? null : (HASH_PROPERTIES.find((h) => h === o["hashProperty"]) ?? null),
      historyLength: intOrNull(o, "historyLength", 1), site: siteRef(o),
    });
  }
  const queues: QueueSpec[] = [];
  for (const o of list(topo["queues"])) {
    const id = takeId(o);
    if (id === null) continue;
    queues.push({
      id, name: str(o, "name", ""), durable: bool(o, "durable", true),
      exclusive: bool(o, "exclusive", false), autoDelete: bool(o, "autoDelete", false), expires: intOrNull(o, "expires", 1),
      messageTtl: intOrNull(o, "messageTtl"), maxLength: intOrNull(o, "maxLength"), maxLengthBytes: intOrNull(o, "maxLengthBytes"),
      overflow: o["overflow"] === null ? null : OVERFLOW_MODES.find((m) => m === o["overflow"]) ?? null,
      maxPriority: intOrNull(o, "maxPriority"), deadLetterExchange: strOrNull(o, "deadLetterExchange"),
      deadLetterRoutingKey: strOrNull(o, "deadLetterRoutingKey"), lazy: bool(o, "lazy", false), extraArguments: headersOf(o["extraArguments"]),
      type: oneOf(o["type"], QUEUE_TYPES, "classic"), singleActiveConsumer: bool(o, "singleActiveConsumer", false),
      deliveryLimit: intOrNull(o, "deliveryLimit", -1),
      deadLetterStrategy: o["deadLetterStrategy"] === "at-least-once" ? "at-least-once" : "at-most-once",
      delayedRetry: delayedRetryOf(o["delayedRetry"]), consumerTimeout: intOrNull(o, "consumerTimeout"),
      maxAge: strOrNull(o, "maxAge"), maxSegmentSizeBytes: intOrNull(o, "maxSegmentSizeBytes", 1),
      partitions: stringsOf(o["partitions"], ["0", "1", "2"]),
      initialOffset: o["initialOffset"] === "first" || o["initialOffset"] === "last" || o["initialOffset"] === "next" ? o["initialOffset"] : null,
      node: strOrNull(o, "node"), leaderLocator: oneOf(o["leaderLocator"], LEADER_LOCATORS, "client-local"),
      replicas: intOrNull(o, "replicas", 1), azPlacement: bool(o, "azPlacement", false), mirroring: mirroringOf(o["mirroring"]),
      site: siteRef(o),
    });
  }
  const producers: ProducerSpec[] = [];
  for (const o of list(clients["producers"])) {
    const id = takeId(o);
    if (id === null) continue;
    const keys = Array.isArray(o["routingKeys"]) ? o["routingKeys"].filter((k): k is string => typeof k === "string") : [];
    producers.push({
      id, name: str(o, "name", ""), exchange: strOrNull(o, "exchange"), routingKeys: keys.length > 0 ? keys : [""],
      pattern: oneOf(o["pattern"], PRODUCER_PATTERNS, "constant"), rate: num(o, "rate", 1, 0.001, 10000),
      burstSize: Math.round(num(o, "burstSize", 10, 1, 100000)), burstIntervalMs: num(o, "burstIntervalMs", 5000, 1, 86400000),
      limit: intOrNull(o, "limit", 1), bodySize: Math.round(num(o, "bodySize", 1024, 0, 134217728)), persistent: bool(o, "persistent", true),
      priority: intOrNull(o, "priority"), expiration: intOrNull(o, "expiration"), headers: headersOf(o["headers"]),
      mandatory: bool(o, "mandatory", false), confirms: bool(o, "confirms", true), delayMs: intOrNull(o, "delayMs"),
      filterValues: stringsOf(o["filterValues"], []), superStreamRouting: o["superStreamRouting"] === "key" ? "key" : "hash",
      protocol: oneOf(o["protocol"], CLIENT_PROTOCOLS, "amqp091"), mqttQos: o["mqttQos"] === 0 ? 0 : 1, webSocket: bool(o, "webSocket", false),
      node: strOrNull(o, "node"), reconnect: bool(o, "reconnect", true), replyTo: strOrNull(o, "replyTo"),
      txSize: intOrNull(o, "txSize", 1), txRollback: num(o, "txRollback", 0, 0, 1), site: siteRef(o),
      subEntrySize: intOrNull(o, "subEntrySize", 2), compression: oneOf(o["compression"], COMPRESSIONS, "none"),
    });
  }
  const consumers: ConsumerSpec[] = [];
  for (const o of list(clients["consumers"])) {
    const id = takeId(o);
    if (id === null) continue;
    consumers.push({
      id, name: str(o, "name", ""), queue: strOrNull(o, "queue"), prefetch: Math.round(num(o, "prefetch", 10, 0, 65535)),
      autoAck: bool(o, "autoAck", false), processingMs: num(o, "processingMs", 500, 0, 3600000),
      processing: o["processing"] === "exponential" ? "exponential" : "fixed", failureRate: num(o, "failureRate", 0, 0, 1),
      onFailure: oneOf(o["onFailure"], FAILURE_ACTIONS, "requeue"), priority: Math.trunc(num(o, "priority", 0, -2147483648, 2147483647)),
      active: bool(o, "active", true),
      offset: oneOf(o["offset"], STREAM_OFFSETS, "default"), offsetValue: Math.trunc(num(o, "offsetValue", 0, 0)),
      filters: stringsOf(o["filters"], []), matchUnfiltered: bool(o, "matchUnfiltered", false), group: strOrNull(o, "group"),
      singleActive: bool(o, "singleActive", false), trackOffsets: bool(o, "trackOffsets", false),
      protocol: oneOf(o["protocol"], CLIENT_PROTOCOLS, "amqp091"), subscribeTo: strOrNull(o, "subscribeTo"),
      topicFilters: stringsOf(o["topicFilters"], ["#"]), mqttQos: o["mqttQos"] === 0 ? 0 : 1,
      webSocket: bool(o, "webSocket", false), sessionExpirySec: intOrNull(o, "sessionExpirySec", 1),
      amqpFilter: o["amqpFilter"] === "property" || o["amqpFilter"] === "sql" ? o["amqpFilter"] : "none",
      propertyFilter: headersOf(o["propertyFilter"]), sqlFilter: str(o, "sqlFilter", ""),
      node: strOrNull(o, "node"), reconnect: bool(o, "reconnect", true), reply: bool(o, "reply", false),
      exclusive: bool(o, "exclusive", false), globalQos: bool(o, "globalQos", false),
      deferMs: Math.trunc(num(o, "deferMs", 10000, 1, 86400000)), claimAfterMs: o["claimAfterMs"] === null ? null : intOrNull(o, "claimAfterMs") ?? 3000,
      site: siteRef(o),
    });
  }

  const exIds = new Set(exchanges.map((x) => x.id));
  const qIds = new Set(queues.map((x) => x.id));
  const exOrDefault = (id: string | null): string | null => (id !== null && (id === DEFAULT_EXCHANGE_ID || exIds.has(id)) ? id : null);
  for (const x of exchanges) if (x.alternateExchange !== null && !exIds.has(x.alternateExchange)) x.alternateExchange = null;
  for (const q of queues) q.deadLetterExchange = exOrDefault(q.deadLetterExchange);
  const superIds = new Set(queues.filter((q) => q.type === "super-stream").map((q) => q.id));
  for (const p of producers) p.exchange = p.exchange !== null && superIds.has(p.exchange) ? p.exchange : exOrDefault(p.exchange);
  for (const c of consumers) {
    if (c.queue !== null && !qIds.has(c.queue)) c.queue = null;
    if (c.subscribeTo !== null && !exIds.has(c.subscribeTo)) c.subscribeTo = null;
  }

  const bindings: BindingSpec[] = [];
  for (const o of list(topo["bindings"])) {
    const source = str(o, "source", "");
    const destination = str(o, "destination", "");
    if (!exIds.has(source) || !(exIds.has(destination) || qIds.has(destination))) continue;
    const id = takeId(o);
    if (id === null) continue;
    bindings.push({ id, source, destination, routingKey: str(o, "routingKey", ""), arguments: headersOf(o["arguments"]) });
  }

  const layout: Record<string, Point> = {};
  if (isObj(input["layout"])) {
    for (const [id, p] of Object.entries(input["layout"])) {
      if (ids.has(id) && isObj(p)) layout[id] = { x: num(p, "x", 0), y: num(p, "y", 0) };
    }
  }

  return {
    ok: true,
    scenario: {
      formatVersion: FORMAT_VERSION,
      name: str(input, "name", ""),
      description: str(input, "description", ""),
      rabbitmqVersion: rv,
      seed: Math.trunc(num(input, "seed", 1, 0, 4294967295)),
      topology: { exchanges, queues, bindings },
      clients: { producers, consumers },
      layout,
      broker: brokerOf(input["broker"]),
      links: linksOf(input["links"], new Set(exchanges.map((x) => x.id)), new Set(queues.map((q) => q.id))),
      cluster: clusterOf(input["cluster"]),
      policies: policiesOf(input["policies"]),
      sites,
      wanEvents: wanEventsOf(input["wanEvents"], siteIds),
    },
  };
}

function sitesOf(v: unknown): SiteSpec[] {
  const out: SiteSpec[] = [];
  for (const o of list(v)) {
    const id = o["id"];
    if (typeof id !== "string" || id === "" || out.some((x) => x.id === id)) continue;
    out.push({ id, name: str(o, "name", id), cluster: clusterOf(o["cluster"]) });
  }
  return out;
}

function wanEventsOf(v: unknown, siteIds: ReadonlySet<string>): WanEventSpec[] {
  const out: WanEventSpec[] = [];
  for (const o of list(v)) {
    const site = o["site"];
    if (site !== null && !(typeof site === "string" && siteIds.has(site))) continue;
    out.push({ at: Math.trunc(num(o, "at", 0, 0)), action: oneOf(o["action"], WAN_ACTIONS, "disconnect"), site });
  }
  return out.toSorted((a, b) => a.at - b.at);
}

/**
 * The part of a scenario that belongs to one cluster (site id, or null for the main cluster).
 * Bindings between clusters are left out (they cannot exist); links stay with their source.
 * Every cluster keeps the scenario's version, broker settings and policies.
 */
export function scenarioForSite(s: Scenario, site: string | null): Scenario {
  if (s.sites.length === 0 && site === null) return s;
  const mine = (id: string): boolean => siteOf(s, id) === site;
  const i = site === null ? 0 : s.sites.findIndex((x) => x.id === site) + 1;
  return {
    ...s,
    seed: site === null ? s.seed : (s.seed + 7919 * i) >>> 0,
    topology: {
      exchanges: s.topology.exchanges.filter((x) => x.site === site),
      queues: s.topology.queues.filter((q) => q.site === site),
      bindings: s.topology.bindings.filter((b) => mine(b.source) && mine(b.destination)),
    },
    clients: { producers: s.clients.producers.filter((p) => mine(p.id)), consumers: s.clients.consumers.filter((c) => mine(c.id)) },
    links: s.links.filter((l) => mine(l.source)),
    cluster: site === null ? s.cluster : (s.sites.find((x) => x.id === site)?.cluster ?? defaultCluster()),
    sites: [],
    wanEvents: [],
  };
}

/** Host name used for a cluster in exported URIs. */
export function siteHost(s: Scenario, site: string | null): string {
  const name = site === null ? "main" : (s.sites.find((x) => x.id === site)?.name ?? site);
  return name.toLowerCase().replace(/[^a-z0-9.-]+/g, "-").replace(/^-+|-+$/g, "") || "cluster";
}

/**
 * Cluster an entity belongs to. Clients follow what they connect to; only clients that connect
 * to nothing in particular (the default exchange, nothing yet) use their own setting.
 */
export function siteOf(s: Scenario, id: string): string | null {
  const x = s.topology.exchanges.find((e) => e.id === id);
  if (x) return x.site;
  const q = s.topology.queues.find((e) => e.id === id);
  if (q) return q.site;
  const p = s.clients.producers.find((e) => e.id === id);
  if (p) return p.exchange !== null && p.exchange !== DEFAULT_EXCHANGE_ID ? siteOf(s, p.exchange) : p.site;
  const c = s.clients.consumers.find((e) => e.id === id);
  if (c) {
    const target = isMqtt(c.protocol) ? c.subscribeTo : c.queue;
    return target !== null ? siteOf(s, target) : c.site;
  }
  const b = s.topology.bindings.find((e) => e.id === id);
  if (b) return siteOf(s, b.source);
  const l = s.links.find((e) => e.id === id);
  if (l) return siteOf(s, l.source);
  return null;
}

function policiesOf(v: unknown): PolicySpec[] {
  const out: PolicySpec[] = [];
  for (const o of list(v)) {
    if (typeof o["id"] !== "string" || out.some((p) => p.id === o["id"])) continue;
    out.push({
      id: o["id"], name: str(o, "name", o["id"]), pattern: str(o, "pattern", ".*"),
      applyTo: oneOf(o["applyTo"], POLICY_APPLY_TO, "queues"), priority: Math.trunc(num(o, "priority", 0, -1000, 1000)),
      definition: headersOf(o["definition"]), operator: bool(o, "operator", false),
    });
  }
  return out;
}

function mirroringOf(v: unknown): Mirroring | null {
  if (!isObj(v)) return null;
  return {
    mode: v["mode"] === "exactly" ? "exactly" : "all", count: Math.trunc(num(v, "count", 2, 1, 100)),
    sync: v["sync"] === "automatic" ? "automatic" : "manual",
  };
}

function clusterOf(v: unknown): ClusterSpec {
  const d = defaultCluster();
  if (!isObj(v)) return d;
  const nodes: NodeSpec[] = [];
  for (const o of list(v["nodes"])) {
    if (typeof o["id"] !== "string" || nodes.some((n) => n.id === o["id"])) continue;
    nodes.push({ id: o["id"], name: str(o, "name", o["id"]), az: strOrNull(o, "az") });
  }
  const ids = new Set(nodes.map((n) => n.id));
  const events: ClusterEventSpec[] = [];
  for (const o of list(v["events"])) {
    const node = strOrNull(o, "node");
    const action = oneOf(o["action"], CLUSTER_ACTIONS, "stop");
    if (action !== "heal" && (node === null || !ids.has(node))) continue;
    events.push({ at: Math.trunc(num(o, "at", 0, 0)), action, node: action === "heal" ? null : node });
  }
  events.sort((a, b) => a.at - b.at);
  return {
    nodes, partitionHandling: oneOf(v["partitionHandling"], PARTITION_HANDLINGS, d.partitionHandling),
    metadataStore: v["metadataStore"] === "khepri" ? "khepri" : "mnesia", events,
  };
}

function linksOf(v: unknown, exIds: ReadonlySet<string>, qIds: ReadonlySet<string>): LinkSpec[] {
  if (!Array.isArray(v)) return [];
  const out: LinkSpec[] = [];
  for (const o of v) {
    if (!isObj(o) || typeof o["id"] !== "string") continue;
    const kind = oneOf(o["kind"], LINK_KINDS, "shovel");
    const source = str(o, "source", "");
    const destination = str(o, "destination", "");
    const srcOk = kind === "federation-exchange" ? exIds.has(source) : qIds.has(source);
    const dstOk = kind === "federation-exchange" ? exIds.has(destination) : kind === "federation-queue" ? qIds.has(destination) : exIds.has(destination) || qIds.has(destination);
    if (!srcOk || !dstOk) continue;
    const d = defaultLink(o["id"], kind, source, destination);
    out.push({
      ...d, name: str(o, "name", d.name), routingKey: strOrNull(o, "routingKey"), ackMode: oneOf(o["ackMode"], SHOVEL_ACK_MODES, "on-confirm"),
      prefetch: Math.trunc(num(o, "prefetch", d.prefetch, 1, 65535)), deleteAfter: intOrNull(o, "deleteAfter", 1),
      maxHops: Math.trunc(num(o, "maxHops", 1, 1, 100)), latencyMs: Math.trunc(num(o, "latencyMs", d.latencyMs, 0, 60000)),
    });
  }
  return out;
}

function brokerOf(v: unknown): BrokerSpec {
  const d = defaultBroker();
  if (!isObj(v)) return d;
  const i = isObj(v["interceptors"]) ? v["interceptors"] : {};
  return {
    maxMessageSize: intOrNull(v, "maxMessageSize", 1), maxQueues: intOrNull(v, "maxQueues"), maxConnections: intOrNull(v, "maxConnections"),
    memoryLimit: intOrNull(v, "memoryLimit", 1), diskLimit: intOrNull(v, "diskLimit", 1), eventExchange: bool(v, "eventExchange", false),
    interceptors: { timestamp: bool(i, "timestamp", false), routingNode: bool(i, "routingNode", false), overwrite: bool(i, "overwrite", false) },
    mqttDurableQueueType: v["mqttDurableQueueType"] === "quorum" ? "quorum" : "classic",
  };
}
