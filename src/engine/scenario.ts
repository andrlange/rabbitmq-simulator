/**
 * Scenario format: everything needed to rebuild a simulation run.
 * Same scenario + same seed => identical event trace.
 *
 * Nodes reference each other by stable ids, not by name, so renaming an
 * exchange or queue keeps its bindings and clients.
 */
import type { Arguments, ExchangeType, HeaderValue, Headers } from "./model";
import type { DeadLetterStrategy, DelayedRetryType, OverflowMode } from "./queues/queue";
import { LATEST_VERSION, type Version, isVersion } from "./version";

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
}

export const QUEUE_TYPES = ["classic", "quorum", "stream", "super-stream"] as const;
export type QueueType = (typeof QUEUE_TYPES)[number];

export interface QueueSpec {
  id: string;
  name: string;
  type: QueueType;
  durable: boolean;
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
}

export const FAILURE_ACTIONS = ["requeue", "reject-requeue", "reject"] as const;
/** "default": no x-stream-offset; the stream's x-stream-initial-offset (4.4) or next applies. */
export const STREAM_OFFSETS = ["default", "first", "last", "next", "offset", "timestamp"] as const;
export type StreamOffset = (typeof STREAM_OFFSETS)[number];
export type FailureAction = (typeof FAILURE_ACTIONS)[number];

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
  return { id, name, type: "direct", durable: true, internal: false, alternateExchange: null };
}

export function defaultQueue(id: string, name: string): QueueSpec {
  return {
    id, name, type: "classic", durable: true, messageTtl: null, maxLength: null, maxLengthBytes: null, overflow: null,
    maxPriority: null, deadLetterExchange: null, deadLetterRoutingKey: null, lazy: false, singleActiveConsumer: false,
    deliveryLimit: null, deadLetterStrategy: "at-most-once", delayedRetry: null, consumerTimeout: null,
    maxAge: null, maxSegmentSizeBytes: null, partitions: ["0", "1", "2"], initialOffset: null, extraArguments: {},
  };
}

export function defaultProducer(id: string, name: string): ProducerSpec {
  return {
    id, name, exchange: null, routingKeys: [""], pattern: "constant", rate: 1, burstSize: 10, burstIntervalMs: 5000,
    limit: null, bodySize: 1024, persistent: true, priority: null, expiration: null, headers: {}, mandatory: false, confirms: true, delayMs: null,
    filterValues: [], superStreamRouting: "hash",
  };
}

export function defaultConsumer(id: string, name: string): ConsumerSpec {
  return {
    id, name, queue: null, prefetch: 10, autoAck: false, processingMs: 500, processing: "fixed",
    failureRate: 0, onFailure: "requeue", priority: 0, active: true,
    offset: "default", offsetValue: 0, filters: [], matchUnfiltered: false, group: null, singleActive: false, trackOffsets: false,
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
  return args;
}

/** Arguments of a stream, or of each partition stream of a super stream. */
export function streamArguments(q: QueueSpec): Arguments {
  const args: Arguments = { ...q.extraArguments };
  if (q.type === "stream") args["x-queue-type"] = "stream";
  if (q.maxLengthBytes !== null) args["x-max-length-bytes"] = q.maxLengthBytes;
  if (q.maxAge !== null) args["x-max-age"] = q.maxAge;
  if (q.maxSegmentSizeBytes !== null) args["x-stream-max-segment-size-bytes"] = q.maxSegmentSizeBytes;
  if (q.initialOffset !== null) args["x-stream-initial-offset"] = q.initialOffset;
  return args;
}

/** Is this id a super stream (a valid producer target)? */
export function isSuperStream(s: Scenario, id: string): boolean {
  return s.topology.queues.some((q) => q.id === id && q.type === "super-stream");
}

/** Exchange declaration arguments as RabbitMQ sees them. */
export function exchangeArguments(s: Scenario, x: ExchangeSpec): Arguments {
  if (x.alternateExchange === null) return {};
  const ae = exchangeName(s, x.alternateExchange);
  return ae === null ? {} : { "alternate-exchange": ae };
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

const EXCHANGE_TYPES = ["direct", "fanout", "topic", "headers"] as const;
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
    });
  }
  const queues: QueueSpec[] = [];
  for (const o of list(topo["queues"])) {
    const id = takeId(o);
    if (id === null) continue;
    queues.push({
      id, name: str(o, "name", ""), durable: bool(o, "durable", true),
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
    });
  }

  const exIds = new Set(exchanges.map((x) => x.id));
  const qIds = new Set(queues.map((x) => x.id));
  const exOrDefault = (id: string | null): string | null => (id !== null && (id === DEFAULT_EXCHANGE_ID || exIds.has(id)) ? id : null);
  for (const x of exchanges) if (x.alternateExchange !== null && !exIds.has(x.alternateExchange)) x.alternateExchange = null;
  for (const q of queues) q.deadLetterExchange = exOrDefault(q.deadLetterExchange);
  const superIds = new Set(queues.filter((q) => q.type === "super-stream").map((q) => q.id));
  for (const p of producers) p.exchange = p.exchange !== null && superIds.has(p.exchange) ? p.exchange : exOrDefault(p.exchange);
  for (const c of consumers) if (c.queue !== null && !qIds.has(c.queue)) c.queue = null;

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
    },
  };
}
