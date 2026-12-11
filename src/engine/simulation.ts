/**
 * A simulation run: one broker (vhost) plus producers and consumers driven by
 * the discrete-event scheduler. Pure and deterministic; the UI drives the
 * virtual clock from a Web Worker.
 */
import { type BrokerEvent, Broker, type DeclareWarning, type Delivery, type StreamConsumeOptions } from "./broker";
import { AmqpError, type BindingDef, type HeaderValue, type MessageProperties } from "./model";
import type { OffsetSpec, StreamQueue } from "./queues/stream";
import type { QueuedMessage } from "./queues/queue";
import { Rng } from "./rng";
import { partitionFor } from "./routing/murmur3";
import {
  type ConsumerSpec,
  DEFAULT_EXCHANGE_ID,
  type ProducerSpec,
  type Scenario,
  exchangeArguments,
  queueArguments,
  streamArguments,
} from "./scenario";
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
  | "appended" | "retention" | "chunk-skipped" | "client-filtered";

export interface TraceEvent {
  seq: number;
  time: number;
  type: TraceType;
  messageId: number | null;
  params: Record<string, string | number | boolean>;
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
}

export interface ConsumerView {
  active: boolean;
  /** Stream deliveries the client dropped because they did not match its filter. */
  filteredOut: number;
  delivered: number;
  acked: number;
  requeued: number;
  rejected: number;
  unacked: number;
  /** Deliveries waiting in the client (relevant with auto-ack). */
  buffered: number;
  busy: boolean;
}

export interface SimState {
  time: number;
  queues: Record<string, QueueView>;
  producers: Record<string, ProducerView>;
  consumers: Record<string, ConsumerView>;
  /** Messages routed through each binding. */
  bindings: Record<string, number>;
  issues: SimIssue[];
  /** True if anything is scheduled (producers active, consumers busy, TTLs pending). */
  hasPendingWork: boolean;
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
}

interface ConsumerRt {
  spec: ConsumerSpec;
  queueName: string | null;
  /** Broker consumer tags: one, or one per partition of a super stream. Empty when stopped. */
  tags: string[];
  buffer: Delivery[];
  current: Delivery | null;
  timer: ScheduledEvent | null;
  view: Omit<ConsumerView, "unacked" | "buffered" | "busy" | "active">;
  /** Streams: the consumer reads with a client-side filter. */
  stream: boolean;
}

type QueueCounters = Omit<
  QueueView,
  "name" | "type" | "streams" | "ready" | "delayed" | "pendingDeadLetters" | "deliveryLimit" | "activeConsumer" | "unacked" | "readyBytes" | "messages"
>;

function bindingKey(source: string, destinationType: string, destination: string, routingKey: string, args: unknown): string {
  return `${source}\u0000${destinationType}\u0000${destination}\u0000${routingKey}\u0000${JSON.stringify(args)}`;
}

function describeError(e: unknown): { reply: number; detail: string } {
  if (e instanceof AmqpError) return { reply: e.code, detail: e.message };
  return { reply: 541, detail: e instanceof Error ? e.message : String(e) };
}

// ---------------------------------------------------------------- simulation

export class Simulation {
  readonly scheduler = new Scheduler();
  readonly broker: Broker;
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
  private readonly producers = new Map<string, ProducerRt>();
  private readonly consumers = new Map<string, ConsumerRt>();
  private readonly consumerByTag = new Map<string, ConsumerRt>();

  private trace: TraceEvent[] = [];
  private pulses: Pulse[] = [];
  /** Last pulse stage per message (bounded; oldest entries go first). */
  private readonly stageOf = new Map<number, number>();
  private seq = 0;
  private publishing: ProducerRt | null = null;
  private expiryEvent: ScheduledEvent | null = null;
  private expiryAt = Infinity;

  constructor(scenario: Scenario) {
    this.scenario = scenario;
    this.rng = new Rng(scenario.seed);
    this.broker = new Broker({ version: scenario.rabbitmqVersion, clock: () => this.scheduler.now, rng: this.rng });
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

  private build(): void {
    const s = this.scenario;
    const exchangeName = new Map<string, string>();

    // Exchanges first (alternate exchanges are referenced by name and may be declared later).
    const seenEx = new Set<string>();
    for (const x of s.topology.exchanges) {
      if (x.name === "") { this.issue(x.id, "error", "name.empty"); continue; }
      if (seenEx.has(x.name)) { this.issue(x.id, "error", "name.duplicate", { name: x.name }); continue; }
      seenEx.add(x.name);
      try {
        this.broker.declareExchange({ name: x.name, type: x.type, durable: x.durable, internal: x.internal, arguments: exchangeArguments(s, x) });
        exchangeName.set(x.id, x.name);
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
          const r = this.broker.declareSuperStream(q.name, q.partitions, streamArguments(q));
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
      try {
        const r = this.broker.declareQueue({ name: q.name, durable: q.durable, arguments: queueArguments(s, q) });
        this.warnings(q.id, r.warnings);
        this.queueNames.set(q.id, r.name);
        this.queueIdByName.set(r.name, q.id);
        this.queueCounters.set(q.id, { enqueued: 0, delivered: 0, acked: 0, deadLettered: 0, dropped: 0, rejectedPublish: 0 });
      } catch (e) {
        this.issue(q.id, "error", "amqp", describeError(e));
      }
    }

    for (const b of s.topology.bindings) {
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
      const queueName = spec.queue === null ? null : (this.queueNames.get(spec.queue) ?? null);
      if (spec.queue === null) this.issue(spec.id, "warning", "consumer.notConnected");
      const rt: ConsumerRt = {
        spec, queueName, tags: [], buffer: [], current: null, timer: null,
        view: { delivered: 0, acked: 0, requeued: 0, rejected: 0, filteredOut: 0 },
        stream: spec.queue !== null && (this.superPartitions.has(spec.queue) || this.broker.stream(queueName ?? "") !== undefined),
      };
      this.consumers.set(spec.id, rt);
      if (spec.active) this.startConsumer(rt);
    }

    for (const spec of s.clients.producers) {
      let exchange: string | null = null;
      const partitions = spec.exchange === null ? undefined : this.superPartitions.get(spec.exchange);
      if (spec.exchange === DEFAULT_EXCHANGE_ID) exchange = "";
      else if (partitions !== undefined) exchange = this.queueNames.get(spec.exchange ?? "") ?? null;
      else if (spec.exchange !== null) exchange = exchangeName.get(spec.exchange) ?? null;
      if (spec.exchange === null) this.issue(spec.id, "warning", "producer.notConnected");
      const superSpec = s.topology.queues.find((q) => q.id === spec.exchange && q.type === "super-stream");
      const rt: ProducerRt = {
        spec, exchange, sent: 0, keyIndex: 0, partitions: superSpec ? superSpec.partitions : null, hashedKey: null,
        view: { published: 0, unroutable: 0, returned: 0, nacked: 0, stopped: exchange === null },
      };
      this.producers.set(spec.id, rt);
      if (exchange !== null && spec.pattern !== "manual") {
        const first = spec.pattern === "poisson" ? this.rng.exponential(1000 / spec.rate) : 0;
        this.scheduler.at(first, () => this.fireProducer(rt));
      }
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

  /** Publishes one message from a producer now, whatever its pattern. */
  publishOnce(producerId: string): void {
    const p = this.producers.get(producerId);
    if (!p || p.exchange === null) return;
    this.publishFrom(p);
    this.afterEvent();
  }

  setConsumerActive(consumerId: string, active: boolean): void {
    const c = this.consumers.get(consumerId);
    if (!c) return;
    if (active && c.tags.length === 0) this.startConsumer(c);
    else if (!active && c.tags.length > 0) this.stopConsumer(c);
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
    const n = spec.pattern === "burst" ? spec.burstSize : 1;
    for (let i = 0; i < n && !p.view.stopped; i++) this.publishFrom(p);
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
    const props: MessageProperties = { deliveryMode: spec.persistent ? 2 : 1 };
    if (Object.keys(spec.headers).length > 0) props.headers = { ...spec.headers };
    if (spec.priority !== null) props.priority = spec.priority;
    if (spec.expiration !== null) props.expiration = String(spec.expiration);
    if (spec.delayMs !== null) props.headers = { ...props.headers, "x-opt-delivery-time": this.scheduler.now + spec.delayMs };
    if (filterValue !== undefined) props.headers = { ...props.headers, "x-stream-filter-value": filterValue };

    p.sent++;
    this.publishing = p;
    try {
      const out = this.broker.publish(p.exchange, key, props, { mandatory: spec.mandatory, bodySize: spec.bodySize });
      p.view.published++;
      if (out.queues.length === 0) p.view.unroutable++;
      if (out.returned) p.view.returned++;
      if (spec.confirms && out.confirm === "nack") p.view.nacked++;
    } catch (e) {
      // A channel error closes the producer's channel: it stops publishing.
      p.view.stopped = true;
      const err = describeError(e);
      this.record("publish-error", null, { producer: spec.name, reply: err.reply, detail: err.detail });
      this.issue(spec.id, "error", "amqp", err);
    } finally {
      this.publishing = null;
    }
    if (spec.limit !== null && p.sent >= spec.limit) p.view.stopped = true;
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
    return opts;
  }

  private startConsumer(c: ConsumerRt): void {
    if (c.queueName === null || c.spec.queue === null) return;
    const targets = this.superPartitions.get(c.spec.queue) ?? [c.queueName];
    this.record("consumer-started", null, { consumer: c.spec.name, queue: c.queueName });
    for (const [i, queue] of targets.entries()) {
      const tag = targets.length > 1 ? `ctag.${c.spec.id}@${i}` : `ctag.${c.spec.id}`;
      c.tags.push(tag);
      this.consumerByTag.set(tag, c);
      try {
        this.broker.consume(queue, {
          consumerTag: tag,
          prefetch: c.spec.prefetch,
          autoAck: c.spec.autoAck,
          priority: c.spec.priority,
          ...(c.stream ? { stream: this.streamOptions(c.spec) } : {}),
          onDelivery: (d) => this.onDelivery(c, d),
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
    const lost = c.spec.autoAck ? c.buffer.length + (c.current ? 1 : 0) : 0;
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
    if (d && c.tags.includes(d.consumerTag) && !c.spec.autoAck) {
      const failed = c.spec.failureRate > 0 && this.rng.next() < c.spec.failureRate;
      if (!failed) this.broker.ack(d.consumerTag, d.deliveryTag);
      else if (c.spec.onFailure === "requeue") this.broker.nack(d.consumerTag, d.deliveryTag, { requeue: true });
      else this.broker.reject(d.consumerTag, d.deliveryTag, c.spec.onFailure === "reject-requeue");
    }
    this.processNext(c);
    this.afterEvent();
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
    this.trace.push({ seq: ++this.seq, time: this.scheduler.now, type, messageId, params });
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
    return this.consumerByTag.get(tag)?.spec.name ?? tag;
  }

  private onBrokerEvent(e: BrokerEvent): void {
    switch (e.type) {
      case "published": {
        const p = this.publishing;
        if (p && p.spec.exchange !== DEFAULT_EXCHANGE_ID) this.pulse(edgeIds.producer(p.spec.id), "msg", e.messageId, this.lastStage(e.messageId) + 1);
        this.record("published", e.messageId, {
          producer: p?.spec.name ?? "", exchange: e.exchange, key: e.routingKey, ...(p && p.hashedKey !== null ? { hashed: p.hashedKey } : {}),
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
        this.record(e.returned ? "returned" : "unroutable", e.messageId, {});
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
      case "publish-rejected": {
        const c = this.counters(e.queue);
        if (c) c.rejectedPublish++;
        this.record("publish-rejected", e.messageId, { queue: e.queue });
        break;
      }
      case "confirmed":
        if (!e.ack && this.publishing?.spec.confirms === true) this.record("confirm-nack", e.messageId, {});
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
    for (const [id, name] of this.queueNames) {
      const c = this.queueCounters.get(id);
      if (!c) continue;
      const parts = this.superPartitions.get(id);
      const single = this.broker.stream(name);
      if (parts !== undefined || single !== undefined) {
        const streams = (parts ?? [name]).map((n) => this.broker.stream(n)).filter((x): x is StreamQueue => x !== undefined);
        const unacked = (parts ?? [name]).reduce((n, part) => n + this.broker.unackedCount(part), 0);
        const tail = single
          ? single.tail(MESSAGE_VIEW_LIMIT).toReversed().map((e) => Simulation.messageView(
            { message: e.message, enqueuedAt: e.timestamp, expiresAt: null, redelivered: false, priority: 0, deliveryCount: 0, acquiredCount: 0, availableAt: null },
            e.offset,
          ))
          : [];
        queues[id] = {
          name, type: parts !== undefined ? "super-stream" : "stream", streams: streams.map((x) => this.streamView(x)),
          ready: streams.reduce((n, x) => n + x.messageCount, 0), delayed: 0, pendingDeadLetters: 0, deliveryLimit: null, activeConsumer: null,
          unacked, readyBytes: streams.reduce((n, x) => n + x.byteCount, 0), ...c, messages: tail,
        };
        continue;
      }
      const q = this.broker.queue(name);
      if (!q) continue;
      const active = this.broker.activeConsumerOf(name);
      queues[id] = {
        name, type: q.type, streams: [], ready: q.readyCount, delayed: q.delayedCount, pendingDeadLetters: q.pendingDeadLetters.length,
        deliveryLimit: q.settings.deliveryLimit, activeConsumer: active === null ? null : (this.consumerByTag.get(active)?.spec.id ?? null),
        unacked: this.broker.unackedCount(name), readyBytes: q.readyBytes, ...c,
        messages: q.list(MESSAGE_VIEW_LIMIT).map((qm) => Simulation.messageView(qm, null)),
      };
    }
    const producers: Record<string, ProducerView> = {};
    for (const [id, p] of this.producers) producers[id] = { ...p.view };
    const consumers: Record<string, ConsumerView> = {};
    for (const [id, c] of this.consumers) {
      consumers[id] = {
        ...c.view,
        active: c.tags.length > 0,
        unacked: c.tags.reduce((n, tag) => n + (this.broker.consumerUnacked(tag) ?? 0), 0),
        buffered: c.buffer.length,
        busy: c.current !== null,
      };
    }
    return {
      time: this.scheduler.now,
      queues,
      producers,
      consumers,
      bindings: Object.fromEntries(this.bindingHits),
      issues: this.issues,
      hasPendingWork: this.scheduler.nextTime() !== null,
    };
  }

  /** Full trace (bounded), for tests and exports. */
  traceSince(sinceSeq: number): TraceEvent[] {
    return this.trace.filter((e) => e.seq > sinceSeq);
  }
}

/** Formats a header value compactly for display (used by inspectors and exports). */
export function formatHeaderValue(v: HeaderValue): string {
  return typeof v === "string" ? v : JSON.stringify(v);
}
