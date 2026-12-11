import { featureStatus, isAvailable } from "./features";
import {
  AmqpError,
  type Arguments,
  type BindingDef,
  type ExchangeDef,
  type HeaderValue,
  type Headers,
  type Message,
  type MessageProperties,
  ReplyCode,
} from "./model";
import {
  type DeadLetterStrategy,
  type DelayedRetryType,
  MessageQueue,
  type MessageQueueType,
  type OverflowMode,
  type PriorityModel,
  type QueueDef,
  type QueueSettings,
  type QueuedMessage,
} from "./queues/queue";
import { DEFAULT_SEGMENT_SIZE, type OffsetSpec, StreamQueue, type StreamSettings, parseMaxAge } from "./queues/stream";
import { X_MATCH_VALUES } from "./routing/headers";
import { route, type RoutingTopology } from "./routing/router";
import type { Rng } from "./rng";
import type { Version } from "./version";

export type DeathReason = "rejected" | "expired" | "maxlen" | "delivery_limit";

/** Why a delivered message came back to its queue. */
export type ReturnCause = "nack" | "reject" | "lost" | "timeout";

/** Global consumer timeout default (rabbit.consumer_timeout), 30 minutes. */
export const DEFAULT_CONSUMER_TIMEOUT = 1_800_000;

/** How often dead letters waiting under at-least-once are retried (model value). */
const DEAD_LETTER_RETRY_MS = 1000;

export type BrokerEvent =
  | { type: "published"; time: number; messageId: number; exchange: string; routingKey: string }
  | { type: "routed"; time: number; messageId: number; queues: string[]; alternates: string[]; bindings: BindingDef[] }
  | { type: "unroutable"; time: number; messageId: number; returned: boolean }
  | { type: "enqueued"; time: number; messageId: number; queue: string }
  | { type: "publish-rejected"; time: number; messageId: number; queue: string }
  | { type: "confirmed"; time: number; messageId: number; ack: boolean }
  | {
    type: "delivered"; time: number; messageId: number; queue: string; consumerTag: string; deliveryTag: number; redelivered: boolean;
    deliveryCount: number; /** Stream offset, or null for queues. */ offset: number | null;
  }
  | { type: "acked"; time: number; messageId: number; queue: string; consumerTag: string; deliveryTag: number }
  | { type: "nacked"; time: number; messageId: number; queue: string; consumerTag: string; deliveryTag: number; requeue: boolean; method: "nack" | "reject" }
  | { type: "requeued"; time: number; messageId: number; queue: string; cause: ReturnCause; deliveryCount: number; delayedUntil: number | null }
  | { type: "dead-lettered"; time: number; messageId: number; queue: string; reason: DeathReason; exchange: string; targets: string[]; bindings: BindingDef[]; alternates: string[] }
  | { type: "discarded"; time: number; messageId: number; queue: string; reason: DeathReason | "dead-letter-cycle" }
  | { type: "purged"; time: number; queue: string; count: number }
  | { type: "dead-letter-pending"; time: number; messageId: number; queue: string; reason: DeathReason }
  | { type: "consumer-timeout"; time: number; queue: string; consumerTag: string; closed: "consumer" | "channel" }
  | { type: "active-consumer"; time: number; queue: string; consumerTag: string }
  | { type: "appended"; time: number; messageId: number; queue: string; offset: number }
  | { type: "retention"; time: number; queue: string; removed: number; firstOffset: number }
  | { type: "chunk-skipped"; time: number; queue: string; consumerTag: string; firstOffset: number; count: number };

/** Hint about a declaration that behaves differently in the selected version. */
export interface DeclareWarning {
  code:
    | "ignored-in-version"
    | "no-effect-in-version"
    | "deprecated-in-version"
    | "not-simulated-yet"
    /** The queue type does not support the argument (the simulator ignores it). */
    | "unsupported-for-type"
    /** The queue type ignores the argument (e.g. x-max-priority on quorum queues 4.0+). */
    | "ignored-for-type"
    /** at-least-once dead lettering needs overflow reject-publish; it falls back to at-most-once. */
    | "at-least-once-fallback";
  argument: string;
  queueType?: string;
}

export interface DeclareResult {
  name: string;
  warnings: DeclareWarning[];
}

export interface PublishOptions {
  mandatory?: boolean;
  bodySize?: number;
  body?: string;
}

export interface PublishOutcome {
  messageId: number;
  queues: string[];
  returned: boolean;
  /** Publisher-confirm outcome: nack if any destination queue refused the message. */
  confirm: "ack" | "nack";
}

export interface Delivery {
  consumerTag: string;
  deliveryTag: number;
  queue: string;
  redelivered: boolean;
  message: Message;
}

export interface ConsumeOptions {
  consumerTag?: string;
  /** Prefetch (basic.qos per consumer). 0 = unlimited. */
  prefetch?: number;
  autoAck?: boolean;
  /** Consumer priority (x-priority argument). */
  priority?: number;
  /** Stream consumers: where to start, filters, offset tracking. */
  stream?: StreamConsumeOptions;
  onDelivery?: (d: Delivery) => void;
}

export interface StreamConsumeOptions {
  /** x-stream-offset; default next. */
  offset?: OffsetSpec;
  /** x-stream-filter values. */
  filters?: string[];
  /** x-stream-match-unfiltered. */
  matchUnfiltered?: boolean;
  /** Consumer name: groups single active consumers and keys stored offsets. */
  name?: string;
  /** Single active consumer among consumers with the same name (stream protocol). */
  singleActive?: boolean;
  /** Store the offset of every acknowledged message on the broker (server-side offset tracking). */
  trackOffsets?: boolean;
}

interface StreamCursor {
  /** Next offset to read. */
  next: number;
  filters: string[];
  matchUnfiltered: boolean;
  name: string | null;
  singleActive: boolean;
  trackOffsets: boolean;
  /** Registration order, for single active consumer. */
  order: number;
  /** Offset per delivery tag. */
  offsets: Map<number, number>;
}

interface Consumer {
  tag: string;
  queue: string;
  prefetch: number;
  autoAck: boolean;
  priority: number;
  nextDeliveryTag: number;
  unacked: Map<number, QueuedMessage>;
  /** Delivery time per delivery tag (consumer timeouts). */
  deliveredAt: Map<number, number>;
  onDelivery: ((d: Delivery) => void) | undefined;
  stream: StreamCursor | null;
}

export interface BrokerOptions {
  version: Version;
  clock: () => number;
  rng: Rng;
}

const PREDECLARED: ReadonlyArray<[string, ExchangeDef["type"]]> = [
  ["amq.direct", "direct"],
  ["amq.fanout", "fanout"],
  ["amq.topic", "topic"],
  ["amq.headers", "headers"],
  ["amq.match", "headers"],
];

const GET_CONSUMER = "\u0000basic.get";

function nonNegativeInt(args: Arguments, key: string): number | null {
  const v = args[key];
  if (v === undefined) return null;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
    throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `invalid arg '${key}': expected a non-negative integer`);
  }
  return v;
}

function optionalNonNegativeInt(args: Arguments, key: string): number | null {
  return nonNegativeInt(args, key);
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * In-memory model of one RabbitMQ vhost (AMQP 0-9-1 semantics; classic and quorum queues).
 * Deterministic: time comes from `clock`, randomness from `rng`.
 */
export class Broker {
  readonly version: Version;
  private readonly clock: () => number;
  private readonly rng: Rng;
  private readonly exchanges = new Map<string, ExchangeDef>();
  private readonly queues = new Map<string, MessageQueue>();
  private readonly streams = new Map<string, StreamQueue>();
  private streamConsumerOrder = 0;
  private readonly bindings: BindingDef[] = [];
  private readonly consumers = new Map<string, Consumer>();
  private readonly roundRobin = new Map<string, number>();
  /** Single active consumer per queue. */
  private readonly activeConsumer = new Map<string, string>();
  /** Pending dead letters already reported (no repeated trace lines on retries). */
  private readonly reportedPending = new WeakSet<QueuedMessage>();
  private readonly listeners = new Set<(e: BrokerEvent) => void>();
  private nextMessageId = 1;
  private nextConsumerId = 1;

  constructor(opts: BrokerOptions) {
    this.version = opts.version;
    this.clock = opts.clock;
    this.rng = opts.rng;
    for (const [name, type] of PREDECLARED) {
      this.exchanges.set(name, { name, type, durable: true, autoDelete: false, internal: false, arguments: {} });
    }
    this.consumers.set(GET_CONSUMER, {
      tag: GET_CONSUMER, queue: "", prefetch: 0, autoAck: false, priority: 0, nextDeliveryTag: 1, unacked: new Map(), deliveredAt: new Map(), onDelivery: undefined, stream: null,
    });
  }

  // ------------------------------------------------------------------ events

  subscribe(listener: (e: BrokerEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(e: BrokerEvent): void {
    for (const l of this.listeners) l(e);
  }

  private get now(): number {
    return this.clock();
  }

  // ------------------------------------------------------------- inspection

  exchange(name: string): ExchangeDef | undefined {
    return this.exchanges.get(name);
  }

  stream(name: string): StreamQueue | undefined {
    return this.streams.get(name);
  }

  /** Queue or stream a consumer reads from, or null. */
  consumerQueue(consumerTag: string): string | null {
    return this.consumers.get(consumerTag)?.queue ?? null;
  }

  /** Read position of a stream consumer that is reading (not a waiting single active consumer), or null. */
  streamCursor(consumerTag: string): number | null {
    const c = this.consumers.get(consumerTag);
    const cur = c?.stream;
    if (!c || !cur) return null;
    if (cur.singleActive && cur.name !== null && this.activeConsumer.get(`${c.queue}\u0000${cur.name}`) !== c.tag) return null;
    return cur.next;
  }

  queue(name: string): MessageQueue | undefined {
    return this.queues.get(name);
  }

  queueNames(): string[] {
    return [...this.queues.keys(), ...this.streams.keys()];
  }

  listBindings(): readonly BindingDef[] {
    return this.bindings;
  }

  unackedCount(queue: string): number {
    let n = 0;
    for (const c of this.consumers.values()) for (const qm of c.unacked.values()) if (this.ownerQueue(c, qm) === queue) n++;
    return n;
  }

  /** Unacknowledged deliveries held by one consumer, or null if the tag is unknown. */
  consumerUnacked(consumerTag: string): number | null {
    return this.consumers.get(consumerTag)?.unacked.size ?? null;
  }

  /** The consumer currently active on a single-active-consumer queue. */
  activeConsumerOf(queue: string): string | null {
    return this.activeConsumer.get(queue) ?? null;
  }

  /**
   * Earliest moment the broker needs time to pass: a message expires, a delayed
   * message becomes deliverable, a consumer times out, or a pending dead letter is retried.
   */
  nextWakeup(): number | null {
    let min: number | null = null;
    const take = (t: number | null): void => {
      if (t !== null && (min === null || t < min)) min = t;
    };
    for (const q of this.queues.values()) {
      take(q.nextExpiry());
      take(q.nextAvailable());
      if (q.pendingDeadLetters.length > 0) take(this.now + DEAD_LETTER_RETRY_MS);
    }
    for (const c of this.consumers.values()) {
      const timeout = this.queues.get(c.queue)?.settings.consumerTimeout ?? null;
      if (timeout === null || c.deliveredAt.size === 0) continue;
      take(Math.min(...c.deliveredAt.values()) + timeout);
    }
    return min;
  }

  /** @deprecated use nextWakeup */
  nextExpiry(): number | null {
    return this.nextWakeup();
  }

  // ---------------------------------------------------------- declarations

  declareExchange(def: Omit<ExchangeDef, "durable" | "autoDelete" | "internal" | "arguments"> & Partial<ExchangeDef>): DeclareResult {
    const full: ExchangeDef = {
      durable: true, autoDelete: false, internal: false, arguments: {}, ...def,
    };
    if (full.name === "" || full.name.startsWith("amq.")) {
      const existing = this.exchanges.get(full.name);
      if (full.name !== "" && existing && existing.type === full.type) return { name: full.name, warnings: [] };
      throw new AmqpError(ReplyCode.ACCESS_REFUSED, `exchange name '${full.name}' contains reserved prefix 'amq.'`);
    }
    const existing = this.exchanges.get(full.name);
    if (existing) {
      if (existing.type !== full.type || existing.durable !== full.durable || existing.internal !== full.internal || !sameJson(existing.arguments, full.arguments)) {
        throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `inequivalent arg for exchange '${full.name}'`);
      }
      return { name: full.name, warnings: [] };
    }
    this.exchanges.set(full.name, full);
    return { name: full.name, warnings: [] };
  }

  declareQueue(def: Partial<QueueDef> = {}): DeclareResult {
    const warnings: DeclareWarning[] = [];
    let name = def.name ?? "";
    if (name === "") name = `amq.gen-${this.rng.id(22)}`;
    else if (name.startsWith("amq.")) {
      throw new AmqpError(ReplyCode.ACCESS_REFUSED, `queue name '${name}' contains reserved prefix 'amq.'`);
    }
    const full: QueueDef = { durable: true, exclusive: false, autoDelete: false, arguments: {}, ...def, name };

    const existing = this.queues.get(name) ?? this.streams.get(name);
    if (existing) {
      if (existing.def.durable !== full.durable || !sameJson(existing.def.arguments, full.arguments)) {
        throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `inequivalent arg for queue '${name}'`);
      }
      return { name, warnings };
    }

    const type = this.resolveType(full, warnings);
    if (type === "stream") {
      if (def.name === undefined || def.name === "") throw new AmqpError(ReplyCode.PRECONDITION_FAILED, "streams cannot be server-named");
      this.streams.set(name, new StreamQueue(full, this.resolveStreamSettings(full.arguments, warnings)));
      return { name, warnings };
    }
    const settings = this.resolveSettings(type, full.arguments, warnings);
    this.queues.set(name, new MessageQueue(full, settings));
    return { name, warnings };
  }

  /**
   * Super stream (3.11): a direct exchange plus one stream per partition, bound with the
   * partition's binding key (like `rabbitmq-streams add_super_stream`). Returns the
   * partition stream names in partition order.
   * https://www.rabbitmq.com/docs/streams#super-streams
   */
  declareSuperStream(name: string, bindingKeys: readonly string[], streamArgs: Arguments = {}): { partitions: string[]; warnings: DeclareWarning[] } {
    if (!isAvailable("stream.superStream", this.version)) {
      throw new AmqpError(ReplyCode.NOT_IMPLEMENTED, `super streams do not exist in RabbitMQ ${this.version}`);
    }
    if (bindingKeys.length === 0) throw new AmqpError(ReplyCode.PRECONDITION_FAILED, "a super stream needs at least one partition");
    this.declareExchange({ name, type: "direct", arguments: { "x-super-stream": true } });
    const warnings: DeclareWarning[] = [];
    const partitions = bindingKeys.map((key, i) => {
      const r = this.declareQueue({ name: `${name}-${key}`, arguments: { ...streamArgs, "x-queue-type": "stream", "x-stream-partition-order": i } });
      warnings.push(...r.warnings);
      this.bind({ source: name, destination: r.name, routingKey: key, arguments: { "x-stream-partition-order": i } });
      return r.name;
    });
    return { partitions, warnings };
  }

  /**
   * Stream arguments: retention by size and age, segment size. Queue features such as
   * TTL, length limits, dead lettering and priorities do not exist for streams.
   * https://www.rabbitmq.com/docs/streams#declaring
   */
  private resolveStreamSettings(args: Arguments, warnings: DeclareWarning[]): StreamSettings {
    for (const k of [
      "x-message-ttl", "x-max-length", "x-overflow", "x-dead-letter-exchange", "x-dead-letter-routing-key", "x-max-priority",
      "x-delivery-limit", "x-dead-letter-strategy", "x-single-active-consumer", "x-queue-mode", "x-expires",
    ]) {
      if (args[k] !== undefined) warnings.push({ code: "unsupported-for-type", argument: k, queueType: "stream" });
    }
    let maxAgeMs: number | null = null;
    const age = args["x-max-age"];
    if (age !== undefined) {
      maxAgeMs = typeof age === "string" ? parseMaxAge(age) : null;
      if (maxAgeMs === null) throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `invalid arg 'x-max-age': ${JSON.stringify(age)}`);
    }
    const order = args["x-stream-partition-order"];
    // https://www.rabbitmq.com/docs/streams#initial-offset (4.4)
    const io = args["x-stream-initial-offset"];
    let initialOffset: StreamSettings["initialOffset"] = null;
    if (io !== undefined) {
      if (!isAvailable("stream.initialOffset", this.version)) warnings.push({ code: "ignored-in-version", argument: "x-stream-initial-offset" });
      else if (io === "first" || io === "last" || io === "next") initialOffset = io;
      else throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `invalid arg 'x-stream-initial-offset': ${JSON.stringify(io)}`);
    }
    return {
      initialOffset,
      maxLengthBytes: nonNegativeInt(args, "x-max-length-bytes"),
      maxAgeMs,
      maxSegmentSizeBytes: nonNegativeInt(args, "x-stream-max-segment-size-bytes") ?? DEFAULT_SEGMENT_SIZE,
      partitionIndex: typeof order === "number" ? order : null,
    };
  }

  /**
   * Queue type from x-queue-type. Quorum queues are always durable and never
   * exclusive or auto-delete.
   * https://www.rabbitmq.com/docs/quorum-queues#feature-matrix
   */
  private resolveType(def: QueueDef, warnings: DeclareWarning[]): MessageQueueType | "stream" {
    const qType = def.arguments["x-queue-type"];
    if (qType === undefined || qType === "classic") return "classic";
    if (qType === "quorum" || qType === "stream") {
      const feature = qType === "quorum" ? "queue.quorum" : "queue.stream";
      if (!isAvailable(feature, this.version)) {
        // Before the queue type existed the argument was unknown and ignored.
        warnings.push({ code: "ignored-in-version", argument: "x-queue-type" });
        return "classic";
      }
      for (const [prop, set] of [["non-durable", !def.durable], ["exclusive", def.exclusive], ["auto-delete", def.autoDelete]] as const) {
        if (set) throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `invalid property '${prop}' for queue '${def.name}'`);
      }
      return qType;
    }
    throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `invalid arg 'x-queue-type': ${JSON.stringify(qType)}`);
  }

  private resolveSettings(type: MessageQueueType, args: Arguments, warnings: DeclareWarning[]): QueueSettings {
    const v = this.version;
    const quorum = type === "quorum";
    const unsupported = (argument: string): void => {
      warnings.push({ code: "unsupported-for-type", argument, queueType: type });
    };

    let overflow: OverflowMode = "drop-head";
    const ov = args["x-overflow"];
    if (ov !== undefined) {
      // x-overflow arrived together with reject-publish (3.7).
      if (!isAvailable("queue.overflow.rejectPublish", v)) {
        warnings.push({ code: "ignored-in-version", argument: "x-overflow" });
      } else if (quorum && ov === "reject-publish-dlx") {
        // https://www.rabbitmq.com/docs/quorum-queues#length-limit
        unsupported("x-overflow");
      } else if (ov === "drop-head" || ov === "reject-publish" || (ov === "reject-publish-dlx" && isAvailable("queue.overflow.rejectPublishDlx", v))) {
        overflow = ov;
      } else {
        throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `invalid arg 'x-overflow': ${JSON.stringify(ov)}`);
      }
    }

    let messageTtl = nonNegativeInt(args, "x-message-ttl");
    if (quorum && messageTtl !== null && !isAvailable("qq.messageTtl", v)) {
      warnings.push({ code: "ignored-in-version", argument: "x-message-ttl" });
      messageTtl = null;
    }

    const priority = this.resolvePriority(type, args, warnings);

    if (args["x-queue-mode"] !== undefined) {
      if (quorum) unsupported("x-queue-mode");
      else {
        const lazy = featureStatus("queue.classic.lazyMode", v);
        if (lazy === "unavailable") warnings.push({ code: "ignored-in-version", argument: "x-queue-mode" });
        else if (lazy === "removed") warnings.push({ code: "no-effect-in-version", argument: "x-queue-mode" });
      }
    }

    const dlx = args["x-dead-letter-exchange"];
    const dlrk = args["x-dead-letter-routing-key"];
    const deadLetterExchange = typeof dlx === "string" ? dlx : null;

    // Delivery limit: quorum queues only; 20 by default from 4.0, -1 disables it.
    // https://www.rabbitmq.com/docs/quorum-queues#poison-message-handling
    let deliveryLimit: number | null = null;
    const dl = args["x-delivery-limit"];
    if (!quorum) {
      if (dl !== undefined) unsupported("x-delivery-limit");
    } else if (dl === undefined) {
      deliveryLimit = isAvailable("qq.deliveryLimitDefault20", v) ? 20 : null;
    } else if (typeof dl !== "number" || !Number.isInteger(dl)) {
      throw new AmqpError(ReplyCode.PRECONDITION_FAILED, "invalid arg 'x-delivery-limit': expected an integer");
    } else {
      deliveryLimit = dl < 0 ? null : dl;
    }

    // https://www.rabbitmq.com/docs/quorum-queues#dead-lettering
    let deadLetterStrategy: DeadLetterStrategy = "at-most-once";
    const dls = args["x-dead-letter-strategy"];
    if (dls !== undefined) {
      if (!quorum) unsupported("x-dead-letter-strategy");
      else if (!isAvailable("qq.atLeastOnceDeadLetter", v)) warnings.push({ code: "ignored-in-version", argument: "x-dead-letter-strategy" });
      else if (dls !== "at-most-once" && dls !== "at-least-once") {
        throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `invalid arg 'x-dead-letter-strategy': ${JSON.stringify(dls)}`);
      } else if (dls === "at-least-once" && (overflow !== "reject-publish" || deadLetterExchange === null)) {
        warnings.push({ code: "at-least-once-fallback", argument: "x-dead-letter-strategy" });
      } else {
        deadLetterStrategy = dls;
      }
    }

    // https://www.rabbitmq.com/docs/consumers#single-active-consumer
    let singleActiveConsumer = false;
    const sac = args["x-single-active-consumer"];
    if (sac !== undefined) {
      if (!isAvailable("consumer.singleActive", v)) warnings.push({ code: "ignored-in-version", argument: "x-single-active-consumer" });
      else singleActiveConsumer = sac === true;
    }

    // https://www.rabbitmq.com/docs/quorum-queues#delayed-retry
    let delayedRetry: QueueSettings["delayedRetry"] = null;
    const drt = args["x-delayed-retry-type"];
    if (drt !== undefined) {
      if (!quorum) unsupported("x-delayed-retry-type");
      else if (!isAvailable("qq.delayedRetry", v)) warnings.push({ code: "ignored-in-version", argument: "x-delayed-retry-type" });
      else if (drt !== "disabled") {
        if (drt !== "all" && drt !== "failed" && drt !== "returned") {
          throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `invalid arg 'x-delayed-retry-type': ${JSON.stringify(drt)}`);
        }
        const min = nonNegativeInt(args, "x-delayed-retry-min");
        if (min === null) throw new AmqpError(ReplyCode.PRECONDITION_FAILED, "x-delayed-retry-min is required when delayed retries are enabled");
        const max = Math.max(min, optionalNonNegativeInt(args, "x-delayed-retry-max") ?? min);
        delayedRetry = { type: drt satisfies DelayedRetryType, min, max };
      }
    }

    // Consumer timeout: global default since 3.8; from 4.3 only quorum queues evaluate it,
    // and they also accept x-consumer-timeout.
    // https://www.rabbitmq.com/docs/consumers#acknowledgement-timeout
    let consumerTimeout: number | null = null;
    const ct = args["x-consumer-timeout"];
    if (ct !== undefined) {
      if (!isAvailable("qq.consumerTimeoutArg", v)) warnings.push({ code: "ignored-in-version", argument: "x-consumer-timeout" });
      else if (!quorum) unsupported("x-consumer-timeout");
      else consumerTimeout = nonNegativeInt(args, "x-consumer-timeout");
    }
    if (consumerTimeout === null && isAvailable("consumer.timeout", v) && (quorum || isAvailable("consumer.timeoutClassic", v))) {
      consumerTimeout = DEFAULT_CONSUMER_TIMEOUT;
    }

    return {
      type,
      maxLength: nonNegativeInt(args, "x-max-length"),
      maxLengthBytes: nonNegativeInt(args, "x-max-length-bytes"),
      messageTtl,
      overflow,
      priority,
      deadLetterExchange,
      deadLetterRoutingKey: typeof dlrk === "string" ? dlrk : null,
      requeue: quorum && isAvailable("qq.requeueToBack", v) ? "back" : "front",
      deliveryLimit,
      deadLetterStrategy,
      singleActiveConsumer,
      delayedRetry,
      consumerTimeout,
      delayedMessages: quorum && isAvailable("qq.delayedMessages", v),
    };
  }

  /**
   * Classic queues: x-max-priority levels (0 when absent). Quorum queues: no priorities
   * before 4.0, two levels in 4.0–4.2, 32 strict levels from 4.3; x-max-priority is not used.
   * https://www.rabbitmq.com/docs/quorum-queues#priorities
   */
  private resolvePriority(type: MessageQueueType, args: Arguments, warnings: DeclareWarning[]): PriorityModel {
    const v = this.version;
    const mp = args["x-max-priority"];
    if (type === "classic") {
      if (mp === undefined) return { kind: "strict", max: 0, missing: 0 };
      if (typeof mp !== "number" || !Number.isInteger(mp) || mp < 0 || mp > 255) {
        throw new AmqpError(ReplyCode.PRECONDITION_FAILED, "invalid arg 'x-max-priority': expected 0..255");
      }
      return { kind: "strict", max: mp, missing: 0 };
    }
    if (isAvailable("qq.priorities32", v)) {
      if (mp !== undefined) warnings.push({ code: "ignored-for-type", argument: "x-max-priority", queueType: type });
      return { kind: "strict", max: 31, missing: 4 };
    }
    if (isAvailable("qq.priorities2", v)) {
      if (mp !== undefined) warnings.push({ code: "ignored-for-type", argument: "x-max-priority", queueType: type });
      return { kind: "two-level" };
    }
    if (mp !== undefined) warnings.push({ code: "unsupported-for-type", argument: "x-max-priority", queueType: type });
    return { kind: "strict", max: 0, missing: 0 };
  }

  bind(binding: Omit<BindingDef, "arguments" | "destinationType"> & Partial<BindingDef>): void {
    const b: BindingDef = { destinationType: "queue", arguments: {}, ...binding };
    if (b.source === "") throw new AmqpError(ReplyCode.ACCESS_REFUSED, "operation not permitted on the default exchange");
    const src = this.exchanges.get(b.source);
    if (!src) throw new AmqpError(ReplyCode.NOT_FOUND, `no exchange '${b.source}'`);
    if (b.destinationType === "queue" ? !this.queues.has(b.destination) && !this.streams.has(b.destination) : !this.exchanges.has(b.destination)) {
      throw new AmqpError(ReplyCode.NOT_FOUND, `no ${b.destinationType} '${b.destination}'`);
    }
    if (src.type === "headers" && b.arguments["x-match"] !== undefined) {
      const xm = b.arguments["x-match"];
      const valid = typeof xm === "string" && (X_MATCH_VALUES as readonly string[]).includes(xm) && (xm === "all" || xm === "any" || isAvailable("exchange.headers.withX", this.version));
      if (!valid) throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `invalid x-match field value ${JSON.stringify(xm)}`);
    }
    const dup = this.bindings.some(
      (x) => x.source === b.source && x.destination === b.destination && x.destinationType === b.destinationType && x.routingKey === b.routingKey && sameJson(x.arguments, b.arguments),
    );
    if (!dup) this.bindings.push(b);
  }

  unbind(binding: Omit<BindingDef, "arguments" | "destinationType"> & Partial<BindingDef>): void {
    const b: BindingDef = { destinationType: "queue", arguments: {}, ...binding };
    const i = this.bindings.findIndex(
      (x) => x.source === b.source && x.destination === b.destination && x.destinationType === b.destinationType && x.routingKey === b.routingKey && sameJson(x.arguments, b.arguments),
    );
    if (i >= 0) this.bindings.splice(i, 1);
  }

  purge(queueName: string): number {
    if (this.streams.has(queueName)) throw new AmqpError(ReplyCode.NOT_IMPLEMENTED, "streams cannot be purged; retention removes old segments");
    const q = this.requireQueue(queueName);
    const n = q.purge().length;
    this.emit({ type: "purged", time: this.now, queue: queueName, count: n });
    return n;
  }

  deleteQueue(queueName: string): void {
    if (!this.streams.has(queueName)) this.requireQueue(queueName);
    for (const [tag, c] of this.consumers) if (c.queue === queueName) this.consumers.delete(tag); // deleting while iterating a Map is safe
    for (let i = this.bindings.length - 1; i >= 0; i--) {
      const b = this.bindings[i]!;
      if (b.destinationType === "queue" && b.destination === queueName) this.bindings.splice(i, 1);
    }
    this.queues.delete(queueName);
    this.streams.delete(queueName);
  }

  // --------------------------------------------------------------- publish

  publish(exchangeName: string, routingKey: string, properties: MessageProperties = {}, opts: PublishOptions = {}): PublishOutcome {
    if (exchangeName !== "") {
      const ex = this.exchanges.get(exchangeName);
      if (!ex) throw new AmqpError(ReplyCode.NOT_FOUND, `no exchange '${exchangeName}'`);
      if (ex.internal) throw new AmqpError(ReplyCode.ACCESS_REFUSED, `cannot publish to internal exchange '${exchangeName}'`);
    }

    parseExpiration(properties.expiration); // validate before anything happens
    const headers: Headers = { ...properties.headers };
    const cc = stringList(headers["CC"]);
    const bcc = stringList(headers["BCC"]);
    delete headers["BCC"]; // sender-selected distribution: BCC never reaches consumers
    const routingKeys = [routingKey, ...cc, ...bcc];

    const message: Message = {
      id: this.nextMessageId++,
      exchange: exchangeName,
      routingKey,
      properties: { ...properties, headers },
      bodySize: opts.bodySize ?? opts.body?.length ?? 0,
      publishedAt: this.now,
      ...(opts.body !== undefined ? { body: opts.body } : {}),
    };
    this.emit({ type: "published", time: this.now, messageId: message.id, exchange: exchangeName, routingKey });

    const r = route(this.topology(), exchangeName, routingKeys, headers);
    if (r.queues.length === 0) {
      const returned = opts.mandatory === true;
      this.emit({ type: "unroutable", time: this.now, messageId: message.id, returned });
      this.emit({ type: "confirmed", time: this.now, messageId: message.id, ack: true });
      return { messageId: message.id, queues: [], returned, confirm: "ack" };
    }
    this.emit({ type: "routed", time: this.now, messageId: message.id, queues: r.queues, alternates: r.alternates, bindings: r.bindings });

    let anyRejected = false;
    for (const qName of r.queues) {
      if (!this.enqueue(qName, cloneMessage(message))) anyRejected = true;
    }
    for (const qName of r.queues) this.dispatch(qName);
    for (const qName of r.queues) this.expireQueue(qName, true);

    const confirm = anyRejected ? "nack" : "ack";
    this.emit({ type: "confirmed", time: this.now, messageId: message.id, ack: !anyRejected });
    return { messageId: message.id, queues: r.queues, returned: false, confirm };
  }

  /** Puts a message into a queue, applying TTL, priority, delay and overflow. Returns false if the queue refused it. */
  private enqueue(queueName: string, message: Message): boolean {
    const stream = this.streams.get(queueName);
    if (stream) {
      const fv = message.properties.headers?.["x-stream-filter-value"];
      const before = stream.firstOffset;
      const entry = stream.append(message, this.now, typeof fv === "string" ? fv : null);
      this.emit({ type: "enqueued", time: this.now, messageId: message.id, queue: queueName });
      this.emit({ type: "appended", time: this.now, messageId: message.id, queue: queueName, offset: entry.offset });
      if (stream.firstOffset !== before) {
        this.emit({ type: "retention", time: this.now, queue: queueName, removed: stream.firstOffset - before, firstOffset: stream.firstOffset });
      }
      return true;
    }
    const q = this.requireQueue(queueName);
    const s = q.settings;
    const now = this.now;

    if (s.overflow !== "drop-head" && q.wouldExceed(message.bodySize)) {
      this.emit({ type: "publish-rejected", time: now, messageId: message.id, queue: queueName });
      if (s.overflow === "reject-publish-dlx") this.deadLetter(q, this.wrap(q, message, now), "maxlen");
      return false;
    }

    const qm = this.wrap(q, message, now);
    q.push(qm);
    this.emit({ type: "enqueued", time: now, messageId: message.id, queue: queueName });

    while (q.isOverLimit()) {
      const dropped = q.shift();
      if (!dropped) break;
      this.deadLetter(q, dropped, "maxlen");
    }
    return true;
  }

  private wrap(q: MessageQueue, message: Message, now: number): QueuedMessage {
    const perMessage = parseExpiration(message.properties.expiration);
    const ttls = [q.settings.messageTtl, perMessage].filter((t): t is number => t !== null);
    const ttl = ttls.length > 0 ? Math.min(...ttls) : null;
    // Quorum queues 4.4+: x-opt-delivery-time (absolute ms) holds the message back.
    // https://www.rabbitmq.com/docs/quorum-queues#delayed-messages
    const deliveryTime = message.properties.headers?.["x-opt-delivery-time"];
    const availableAt = q.settings.delayedMessages && typeof deliveryTime === "number" && deliveryTime > now ? deliveryTime : null;
    return {
      message,
      enqueuedAt: now,
      expiresAt: ttl === null ? null : now + ttl,
      redelivered: false,
      priority: q.levelFor(message.properties.priority),
      deliveryCount: 0,
      acquiredCount: 0,
      availableAt,
    };
  }

  // --------------------------------------------------------------- consume

  consume(queueName: string, opts: ConsumeOptions = {}): string {
    const stream = this.streams.get(queueName);
    if (!stream) this.requireQueue(queueName);
    const tag = opts.consumerTag ?? `amq.ctag-${this.nextConsumerId++}`;
    if (this.consumers.has(tag)) throw new AmqpError(ReplyCode.NOT_ALLOWED, `consumer tag '${tag}' already in use`);
    let cursor: StreamCursor | null = null;
    if (stream) {
      // AMQP 0-9-1 stream consumers need manual acknowledgements and a prefetch (the credit).
      // https://www.rabbitmq.com/docs/streams#consuming
      if (opts.autoAck === true) throw new AmqpError(ReplyCode.PRECONDITION_FAILED, "stream consumers must use manual acknowledgements");
      if ((opts.prefetch ?? 0) === 0) throw new AmqpError(ReplyCode.PRECONDITION_FAILED, "stream consumers need a prefetch (basic.qos)");
      const so = opts.stream ?? {};
      const filters = isAvailable("stream.filter.bloom", this.version) ? (so.filters ?? []) : [];
      const name = so.name ?? null;
      const stored = name !== null && so.trackOffsets === true ? stream.storedOffsets.get(name) : undefined;
      cursor = {
        next: stored !== undefined ? stored + 1 : stream.resolveOffset(so.offset ?? { kind: stream.settings.initialOffset ?? "next" }),
        filters, matchUnfiltered: so.matchUnfiltered ?? false, name,
        singleActive: so.singleActive === true && name !== null && isAvailable("stream.singleActiveConsumer", this.version),
        trackOffsets: so.trackOffsets === true && name !== null, order: this.streamConsumerOrder++, offsets: new Map(),
      };
    }
    this.consumers.set(tag, {
      tag, queue: queueName, prefetch: opts.prefetch ?? 0, autoAck: opts.autoAck ?? false,
      priority: isAvailable("consumer.priority", this.version) ? Math.trunc(opts.priority ?? 0) : 0,
      nextDeliveryTag: 1, unacked: new Map(), deliveredAt: new Map(), onDelivery: opts.onDelivery, stream: cursor,
    });
    this.dispatch(queueName);
    return tag;
  }

  /**
   * The consumer goes away together with its channel: unacknowledged deliveries go
   * back to the queue (for quorum queues this counts as a failed delivery).
   */
  cancel(consumerTag: string): void {
    const c = this.requireConsumer(consumerTag);
    this.consumers.delete(consumerTag);
    this.returnAll(c, "lost");
    if (this.activeConsumer.get(c.queue) === consumerTag) this.activeConsumer.delete(c.queue);
    this.dispatch(c.queue);
  }

  /** basic.get. Returns null if the queue is empty. */
  get(queueName: string, autoAck = false): Delivery | null {
    if (this.streams.has(queueName)) throw new AmqpError(ReplyCode.NOT_IMPLEMENTED, "basic.get is not supported on streams");
    const q = this.requireQueue(queueName);
    q.promoteDue(this.now);
    this.expireQueue(queueName, false);
    const qm = q.shift();
    if (!qm) return null;
    const c = this.consumers.get(GET_CONSUMER)!;
    return this.deliver(c, queueName, qm, autoAck);
  }

  ack(consumerTag: string, deliveryTag: number, multiple = false): void {
    const c = this.requireConsumer(consumerTag);
    for (const [tag, qm] of this.takeUnacked(c, deliveryTag, multiple)) {
      this.emit({ type: "acked", time: this.now, messageId: qm.message.id, queue: this.ownerQueue(c, qm), consumerTag, deliveryTag: tag });
      this.storeOffset(c, tag);
    }
    this.dispatchAll();
  }

  /** basic.nack. Without requeue the message is dead-lettered (or discarded). */
  nack(consumerTag: string, deliveryTag: number, opts: { multiple?: boolean; requeue?: boolean } = {}): void {
    this.settle(consumerTag, deliveryTag, opts.multiple ?? false, opts.requeue ?? true, "nack");
  }

  /** basic.reject (single message). */
  reject(consumerTag: string, deliveryTag: number, requeue = true): void {
    this.settle(consumerTag, deliveryTag, false, requeue, "reject");
  }

  private settle(consumerTag: string, deliveryTag: number, multiple: boolean, requeue: boolean, method: "nack" | "reject"): void {
    const c = this.requireConsumer(consumerTag);
    const taken = this.takeUnacked(c, deliveryTag, multiple);
    for (const [tag, qm] of requeue ? taken.toReversed() : taken) {
      const qName = this.ownerQueue(c, qm);
      // Streams never requeue: a nack or reject only returns the credit.
      if (c.stream) {
        this.emit({ type: "nacked", time: this.now, messageId: qm.message.id, queue: qName, consumerTag, deliveryTag: tag, requeue: false, method });
        this.storeOffset(c, tag);
        continue;
      }
      this.emit({ type: "nacked", time: this.now, messageId: qm.message.id, queue: qName, consumerTag, deliveryTag: tag, requeue, method });
      const q = this.queues.get(qName);
      if (!q) continue;
      if (requeue) this.returnToQueue(q, qm, method);
      else this.deadLetter(q, qm, "rejected");
    }
    this.dispatchAll();
  }

  // ------------------------------------------------------------------ time

  /** Advances queue state to the current time. Call when the virtual clock advances. */
  tick(): void {
    for (const q of this.queues.values()) {
      q.promoteDue(this.now);
      this.expireQueue(q.name, true);
      for (const p of q.takePendingDeadLetters()) this.deadLetter(q, p.qm, p.reason);
    }
    this.checkConsumerTimeouts();
    this.dispatchAll();
  }

  /**
   * Consumer timeout: before 4.3 the broker closes the channel (all unacked messages
   * return); from 4.3 quorum queues cancel just that consumer and return its messages.
   * https://www.rabbitmq.com/docs/consumers#acknowledgement-timeout
   */
  private checkConsumerTimeouts(): void {
    // Deleting from a Map while iterating it is safe.
    for (const c of this.consumers.values()) {
      const q = this.queues.get(c.queue);
      const timeout = q?.settings.consumerTimeout ?? null;
      if (!q || timeout === null || c.deliveredAt.size === 0) continue;
      if (Math.min(...c.deliveredAt.values()) + timeout > this.now) continue;
      const perConsumer = q.type === "quorum" && isAvailable("qq.consumerTimeoutArg", this.version);
      this.consumers.delete(c.tag);
      if (this.activeConsumer.get(c.queue) === c.tag) this.activeConsumer.delete(c.queue);
      this.emit({ type: "consumer-timeout", time: this.now, queue: c.queue, consumerTag: c.tag, closed: perConsumer ? "consumer" : "channel" });
      this.returnAll(c, perConsumer ? "timeout" : "lost");
    }
  }

  // -------------------------------------------------------------- internals

  private topology(): RoutingTopology {
    const bySource = new Map<string, BindingDef[]>();
    for (const b of this.bindings) {
      const list = bySource.get(b.source);
      if (list) list.push(b);
      else bySource.set(b.source, [b]);
    }
    return { exchanges: this.exchanges, queues: new Set([...this.queues.keys(), ...this.streams.keys()]), bindingsBySource: bySource };
  }

  private requireQueue(name: string): MessageQueue {
    const q = this.queues.get(name);
    if (!q) throw new AmqpError(ReplyCode.NOT_FOUND, `no queue '${name}'`);
    return q;
  }

  private requireConsumer(tag: string): Consumer {
    const c = this.consumers.get(tag);
    if (!c) throw new AmqpError(ReplyCode.NOT_FOUND, `unknown consumer tag '${tag}'`);
    return c;
  }

  private readonly getOwners = new WeakMap<QueuedMessage, string>();

  private ownerQueue(c: Consumer, qm: QueuedMessage): string {
    return c.tag === GET_CONSUMER ? (this.getOwners.get(qm) ?? "") : c.queue;
  }

  private takeUnacked(c: Consumer, deliveryTag: number, multiple: boolean): Array<[number, QueuedMessage]> {
    if (!c.unacked.has(deliveryTag)) {
      throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `unknown delivery tag ${deliveryTag}`);
    }
    const tags = multiple ? [...c.unacked.keys()].filter((t) => t <= deliveryTag).toSorted((a, b) => a - b) : [deliveryTag];
    return tags.map((t) => {
      const qm = c.unacked.get(t)!;
      c.unacked.delete(t);
      c.deliveredAt.delete(t);
      return [t, qm] as [number, QueuedMessage];
    });
  }

  /** Returns every unacknowledged delivery of a consumer that is going away. */
  private returnAll(c: Consumer, cause: ReturnCause): void {
    const pending = [...c.unacked.values()];
    c.unacked.clear();
    c.deliveredAt.clear();
    for (const qm of pending.toReversed()) {
      const q = this.queues.get(this.ownerQueue(c, qm));
      if (q) this.returnToQueue(q, qm, cause);
    }
  }

  /**
   * A delivered message comes back. Quorum queues count it: before 4.3 every return
   * raises the delivery count; from 4.3 only failed deliveries do (basic.reject,
   * channel or connection loss), while basic.nack and timeouts raise the acquired
   * count only. Past the delivery limit the message is dead-lettered.
   * https://www.rabbitmq.com/docs/quorum-queues#when-is-delivery-count-incremented
   */
  private returnToQueue(q: MessageQueue, qm: QueuedMessage, cause: ReturnCause): void {
    qm.redelivered = true;
    if (q.type === "quorum") {
      qm.acquiredCount++;
      const failed = !isAvailable("qq.acquiredCount", this.version) || cause === "reject" || cause === "lost";
      if (failed) qm.deliveryCount++;
      const limit = q.settings.deliveryLimit;
      if (limit !== null && qm.deliveryCount > limit) {
        this.deadLetter(q, qm, "delivery_limit");
        return;
      }
      const retry = q.settings.delayedRetry;
      if (retry && (retry.type === "all" || (retry.type === "failed") === failed)) {
        // delay = min(min × count, max); https://www.rabbitmq.com/docs/quorum-queues#how-it-works-1
        const n = Math.max(1, failed ? qm.deliveryCount : qm.acquiredCount);
        qm.availableAt = this.now + Math.min(retry.min * n, retry.max);
      }
    }
    q.requeue(qm);
    this.emit({
      type: "requeued", time: this.now, messageId: qm.message.id, queue: q.name, cause, deliveryCount: qm.deliveryCount, delayedUntil: qm.availableAt,
    });
  }

  private deliver(c: Consumer, queueName: string, qm: QueuedMessage, autoAck: boolean): Delivery {
    const deliveryTag = c.nextDeliveryTag++;
    if (!autoAck) {
      c.unacked.set(deliveryTag, qm);
      c.deliveredAt.set(deliveryTag, this.now);
    }
    if (c.tag === GET_CONSUMER) this.getOwners.set(qm, queueName);
    let message = qm.message;
    if (this.queues.get(queueName)?.type === "quorum" && (qm.deliveryCount > 0 || qm.acquiredCount > 0)) {
      // The delivered copy carries the counters; the stored message stays unchanged.
      // https://www.rabbitmq.com/docs/quorum-queues#poison-message-handling
      const headers: Headers = { ...message.properties.headers };
      if (qm.deliveryCount > 0) headers["x-delivery-count"] = qm.deliveryCount;
      if (qm.acquiredCount > 0 && isAvailable("qq.acquiredCount", this.version)) headers["x-acquired-count"] = qm.acquiredCount;
      message = { ...message, properties: { ...message.properties, headers } };
    }
    const d: Delivery = { consumerTag: c.tag, deliveryTag, queue: queueName, redelivered: qm.redelivered, message };
    this.emit({
      type: "delivered", time: this.now, messageId: qm.message.id, queue: queueName, consumerTag: c.tag, deliveryTag, redelivered: qm.redelivered,
      deliveryCount: qm.deliveryCount, offset: null,
    });
    return d;
  }

  private hasCapacity(c: Consumer): boolean {
    return c.prefetch === 0 || c.unacked.size < c.prefetch;
  }

  private dispatchAll(): void {
    for (const name of this.queues.keys()) this.dispatch(name);
    for (const name of this.streams.keys()) this.dispatch(name);
  }

  /** Server-side offset tracking: remember the offset of a settled stream delivery. */
  private storeOffset(c: Consumer, deliveryTag: number): void {
    const cur = c.stream;
    if (!cur) return;
    const offset = cur.offsets.get(deliveryTag);
    cur.offsets.delete(deliveryTag);
    if (offset === undefined || !cur.trackOffsets || cur.name === null) return;
    const stream = this.streams.get(c.queue);
    const prev = stream?.storedOffsets.get(cur.name);
    if (stream && (prev === undefined || offset > prev)) stream.storedOffsets.set(cur.name, offset);
  }

  /**
   * Single active consumer on streams (stream protocol, 3.11): consumers with the same
   * name form a group and only one reads. On a super stream partition the active one
   * is spread by partition index, so the partitions share out across the group.
   * https://www.rabbitmq.com/docs/streams#single-active-consumer
   */
  private streamReaders(stream: StreamQueue, all: Consumer[]): Consumer[] {
    const out: Consumer[] = [];
    const groups = new Map<string, Consumer[]>();
    for (const c of all) {
      const cur = c.stream;
      if (cur?.singleActive && cur.name !== null) {
        const g = groups.get(cur.name);
        if (g) g.push(c);
        else groups.set(cur.name, [c]);
      } else out.push(c);
    }
    for (const g of groups.values()) {
      g.sort((a, b) => (a.stream?.order ?? 0) - (b.stream?.order ?? 0));
      const active = g[(stream.settings.partitionIndex ?? 0) % g.length]!;
      const key = `${stream.name}\u0000${active.stream?.name ?? ""}`;
      if (this.activeConsumer.get(key) !== active.tag) {
        this.activeConsumer.set(key, active.tag);
        // The new active consumer resumes after the group's stored offset.
        const stored = active.stream?.name ? stream.storedOffsets.get(active.stream.name) : undefined;
        if (active.stream && active.stream.trackOffsets && stored !== undefined) active.stream.next = stored + 1;
        this.emit({ type: "active-consumer", time: this.now, queue: stream.name, consumerTag: active.tag });
      }
      out.push(active);
    }
    return out;
  }

  /** Reads the log for every stream consumer with credit. */
  private dispatchStream(stream: StreamQueue): void {
    const all = [...this.consumers.values()].filter((c) => c.queue === stream.name && c.stream !== null);
    if (all.length === 0) return;
    for (const c of this.streamReaders(stream, all)) {
      const cur = c.stream!;
      let skipped = 0;
      let skippedFrom = -1;
      while (this.hasCapacity(c)) {
        const entry = stream.entryFrom(cur.next);
        if (!entry) break;
        if (cur.filters.length > 0 && !stream.chunkMatches(entry.chunk, cur.filters, cur.matchUnfiltered)) {
          if (skippedFrom < 0) skippedFrom = entry.offset;
          const end = stream.chunkEnd(entry.chunk);
          skipped += end - entry.offset;
          cur.next = end;
          continue;
        }
        if (skipped > 0) {
          this.emit({ type: "chunk-skipped", time: this.now, queue: stream.name, consumerTag: c.tag, firstOffset: skippedFrom, count: skipped });
          skipped = 0;
          skippedFrom = -1;
        }
        cur.next = entry.offset + 1;
        const deliveryTag = c.nextDeliveryTag++;
        const qm: QueuedMessage = {
          message: entry.message, enqueuedAt: entry.timestamp, expiresAt: null, redelivered: false, priority: 0,
          deliveryCount: 0, acquiredCount: 0, availableAt: null,
        };
        c.unacked.set(deliveryTag, qm);
        cur.offsets.set(deliveryTag, entry.offset);
        // AMQP 0-9-1 stream deliveries carry their offset in the x-stream-offset header.
        const message: Message = { ...entry.message, properties: { ...entry.message.properties, headers: { ...entry.message.properties.headers, "x-stream-offset": entry.offset } } };
        const d: Delivery = { consumerTag: c.tag, deliveryTag, queue: stream.name, redelivered: false, message };
        this.emit({
          type: "delivered", time: this.now, messageId: entry.message.id, queue: stream.name, consumerTag: c.tag, deliveryTag,
          redelivered: false, deliveryCount: 0, offset: entry.offset,
        });
        c.onDelivery?.(d);
      }
      if (skipped > 0) this.emit({ type: "chunk-skipped", time: this.now, queue: stream.name, consumerTag: c.tag, firstOffset: skippedFrom, count: skipped });
    }
  }

  /**
   * Single active consumer: one consumer gets all messages. Classic queues keep the
   * first registered one; quorum queues from 4.0 prefer the highest x-priority and
   * switch once the current one has no unacknowledged messages left.
   * https://www.rabbitmq.com/docs/consumers#single-active-consumer
   */
  private singleActive(q: MessageQueue, all: Consumer[]): Consumer[] {
    const byPriority = q.type === "quorum" && isAvailable("qq.sacPriority", this.version);
    const best = (): Consumer => (byPriority ? all.reduce((a, b) => (b.priority > a.priority ? b : a)) : all[0]!);
    let active = all.find((c) => c.tag === this.activeConsumer.get(q.name));
    if (!active) {
      active = best();
      this.activeConsumer.set(q.name, active.tag);
      this.emit({ type: "active-consumer", time: this.now, queue: q.name, consumerTag: active.tag });
    }
    if (byPriority) {
      const top = best();
      if (top.priority > active.priority) {
        if (active.unacked.size > 0) return [];
        active = top;
        this.activeConsumer.set(q.name, active.tag);
        this.emit({ type: "active-consumer", time: this.now, queue: q.name, consumerTag: active.tag });
      }
    }
    return [active];
  }

  /**
   * Delivers ready messages to consumers with prefetch capacity: the highest consumer
   * priority first, round-robin among equals.
   * https://www.rabbitmq.com/docs/consumer-priority
   */
  private dispatch(queueName: string): void {
    const stream = this.streams.get(queueName);
    if (stream) {
      this.dispatchStream(stream);
      return;
    }
    const q = this.queues.get(queueName);
    if (!q) return;
    const all = [...this.consumers.values()].filter((c) => c.queue === queueName);
    if (all.length === 0) return;
    for (;;) {
      q.promoteDue(this.now);
      this.expireQueue(queueName, false);
      if (q.readyCount === 0) return;
      const eligible = q.settings.singleActiveConsumer ? this.singleActive(q, all) : all;
      const open = eligible.filter((c) => this.hasCapacity(c));
      if (open.length === 0) return;
      const top = Math.max(...open.map((c) => c.priority));
      const group = open.filter((c) => c.priority === top);
      const turn = this.roundRobin.get(queueName) ?? 0;
      const chosen = group[turn % group.length]!;
      this.roundRobin.set(queueName, turn + 1);
      const qm = q.shift()!;
      const d = this.deliver(chosen, queueName, qm, chosen.autoAck);
      chosen.onDelivery?.(d);
    }
  }

  /**
   * Expires messages at the queue heads. `final` also expires messages whose
   * TTL is 0 and that could not be delivered at the moment they arrived.
   */
  private expireQueue(queueName: string, final: boolean): void {
    const q = this.queues.get(queueName);
    if (!q) return;
    const now = this.now;
    const expired = q.takeExpiredHeads(
      (qm) => qm.expiresAt !== null && qm.expiresAt <= now && (final || qm.expiresAt > qm.enqueuedAt || qm.enqueuedAt < now),
    );
    for (const qm of expired) this.deadLetter(q, qm, "expired");
  }

  /**
   * Dead-letters a message: republishes it to the queue's dead-letter exchange
   * with an updated x-death header, or discards it if no DLX is configured.
   * With at-least-once (quorum queues) a dead letter that cannot be delivered
   * stays in the source queue and is retried.
   * https://www.rabbitmq.com/docs/dlx
   */
  private deadLetter(q: MessageQueue, qm: QueuedMessage, reason: DeathReason): void {
    const now = this.now;
    const msg = qm.message;
    const atLeastOnce = q.settings.deadLetterStrategy === "at-least-once";
    const dlx = q.settings.deadLetterExchange;
    if (dlx === null) {
      this.emit({ type: "discarded", time: now, messageId: msg.id, queue: q.name, reason });
      return;
    }
    if (dlx !== "" && !this.exchanges.has(dlx)) {
      if (atLeastOnce) this.keepPending(q, qm, reason);
      else this.emit({ type: "discarded", time: now, messageId: msg.id, queue: q.name, reason });
      return;
    }

    const headers: Headers = { ...msg.properties.headers };
    const originalKeys = [msg.routingKey, ...stringList(headers["CC"])];
    const deaths = readDeaths(headers["x-death"]);
    const idx = deaths.findIndex((d) => d["queue"] === q.name && d["reason"] === reason);
    const props: MessageProperties = { ...msg.properties };
    if (idx >= 0) {
      const prev = deaths.splice(idx, 1)[0]!;
      deaths.unshift({ ...prev, count: (typeof prev["count"] === "number" ? prev["count"] : 0) + 1 });
    } else {
      const entry: Headers = {
        count: 1, reason, queue: q.name, time: now, exchange: msg.exchange, "routing-keys": originalKeys,
      };
      if (props.expiration !== undefined) entry["original-expiration"] = props.expiration;
      deaths.unshift(entry);
    }
    delete props.expiration;
    headers["x-death"] = deaths as HeaderValue;
    if (isAvailable("deadLetter.firstDeathHeaders", this.version) && headers["x-first-death-reason"] === undefined) {
      headers["x-first-death-reason"] = reason;
      headers["x-first-death-queue"] = q.name;
      headers["x-first-death-exchange"] = msg.exchange;
    }
    props.headers = headers;

    const keys = q.settings.deadLetterRoutingKey !== null ? [q.settings.deadLetterRoutingKey] : originalKeys;
    const dead: Message = { ...msg, exchange: dlx, routingKey: keys[0]!, properties: props };
    const r = route(this.topology(), dlx, keys, headers);

    // Cycle protection: a message that returns to a queue it already died in is
    // dropped, unless a consumer rejected it somewhere along the way.
    const rejectedOnce = deaths.some((d) => d["reason"] === "rejected");
    const targets = r.queues.filter((t) => rejectedOnce || !deaths.some((d) => d["queue"] === t));
    if (atLeastOnce) {
      // Only hand the message over when every target can take it right now.
      const blocked = targets.length === 0 || targets.some((t) => {
        if (this.streams.has(t)) return false;
        const tq = this.queues.get(t);
        return !tq || (tq.settings.overflow !== "drop-head" && tq.wouldExceed(msg.bodySize));
      });
      if (blocked) {
        this.keepPending(q, qm, reason);
        return;
      }
    }
    this.emit({ type: "dead-lettered", time: now, messageId: msg.id, queue: q.name, reason, exchange: dlx, targets, bindings: r.bindings, alternates: r.alternates });
    if (targets.length === 0 && r.queues.length > 0) {
      this.emit({ type: "discarded", time: now, messageId: msg.id, queue: q.name, reason: "dead-letter-cycle" });
    }
    for (const t of targets) this.enqueue(t, cloneMessage(dead));
    for (const t of targets) this.dispatch(t);
  }

  private keepPending(q: MessageQueue, qm: QueuedMessage, reason: DeathReason): void {
    q.addPendingDeadLetter({ qm, reason });
    if (!this.reportedPending.has(qm)) {
      this.reportedPending.add(qm);
      this.emit({ type: "dead-letter-pending", time: this.now, messageId: qm.message.id, queue: q.name, reason });
    }
  }
}

function isHeaders(v: HeaderValue): v is Headers {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function readDeaths(v: HeaderValue | undefined): Headers[] {
  return Array.isArray(v) ? v.filter(isHeaders).map((d) => ({ ...d })) : [];
}

function stringList(v: HeaderValue | undefined): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function parseExpiration(expiration: string | undefined): number | null {
  if (expiration === undefined) return null;
  const n = Number(expiration);
  if (!Number.isInteger(n) || n < 0) throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `invalid expiration '${expiration}'`);
  return n;
}

function cloneMessage(m: Message): Message {
  return structuredClone(m);
}
