/**
 * A simulation run: one broker (vhost) plus producers and consumers driven by
 * the discrete-event scheduler. Pure and deterministic; the UI drives the
 * virtual clock from a Web Worker.
 */
import { type BrokerEvent, Broker, type DeclareWarning, type Delivery } from "./broker";
import { AmqpError, type BindingDef, type HeaderValue, type MessageProperties } from "./model";
import { Rng } from "./rng";
import {
  type ConsumerSpec,
  DEFAULT_EXCHANGE_ID,
  type ProducerSpec,
  type Scenario,
  exchangeArguments,
  queueArguments,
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
  | "dead-letter-pending" | "consumer-timeout" | "active-consumer";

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
}

export interface MessageView {
  id: number;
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

export interface QueueView {
  name: string;
  type: "classic" | "quorum";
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

interface ProducerRt {
  spec: ProducerSpec;
  exchange: string | null;
  sent: number;
  keyIndex: number;
  view: ProducerView;
}

interface ConsumerRt {
  spec: ConsumerSpec;
  queueName: string | null;
  tag: string | null;
  buffer: Delivery[];
  current: Delivery | null;
  timer: ScheduledEvent | null;
  view: Omit<ConsumerView, "unacked" | "buffered" | "busy" | "active">;
}

type QueueCounters = Omit<QueueView, "name" | "type" | "ready" | "delayed" | "pendingDeadLetters" | "deliveryLimit" | "activeConsumer" | "unacked" | "readyBytes" | "messages">;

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
        spec, queueName, tag: null, buffer: [], current: null, timer: null,
        view: { delivered: 0, acked: 0, requeued: 0, rejected: 0 },
      };
      this.consumers.set(spec.id, rt);
      if (spec.active) this.startConsumer(rt);
    }

    for (const spec of s.clients.producers) {
      let exchange: string | null = null;
      if (spec.exchange === DEFAULT_EXCHANGE_ID) exchange = "";
      else if (spec.exchange !== null) exchange = exchangeName.get(spec.exchange) ?? null;
      if (spec.exchange === null) this.issue(spec.id, "warning", "producer.notConnected");
      const rt: ProducerRt = {
        spec, exchange, sent: 0, keyIndex: 0,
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
    if (active && c.tag === null) this.startConsumer(c);
    else if (!active && c.tag !== null) this.stopConsumer(c);
    this.afterEvent();
  }

  purge(queueId: string): void {
    const name = this.queueNames.get(queueId);
    if (name !== undefined) this.broker.purge(name);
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
    const key = keys[p.keyIndex % keys.length] ?? "";
    p.keyIndex++;
    const props: MessageProperties = { deliveryMode: spec.persistent ? 2 : 1 };
    if (Object.keys(spec.headers).length > 0) props.headers = { ...spec.headers };
    if (spec.priority !== null) props.priority = spec.priority;
    if (spec.expiration !== null) props.expiration = String(spec.expiration);
    if (spec.delayMs !== null) props.headers = { ...props.headers, "x-opt-delivery-time": this.scheduler.now + spec.delayMs };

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

  private startConsumer(c: ConsumerRt): void {
    if (c.queueName === null) return;
    const tag = `ctag.${c.spec.id}`;
    c.tag = tag;
    this.consumerByTag.set(tag, c);
    this.record("consumer-started", null, { consumer: c.spec.name, queue: c.queueName });
    this.broker.consume(c.queueName, {
      consumerTag: tag,
      prefetch: c.spec.prefetch,
      autoAck: c.spec.autoAck,
      priority: c.spec.priority,
      onDelivery: (d) => {
        c.buffer.push(d);
        this.processNext(c);
      },
    });
  }

  private stopConsumer(c: ConsumerRt): void {
    if (c.tag === null) return;
    if (c.timer) this.scheduler.cancel(c.timer);
    c.timer = null;
    // With auto-ack the broker already forgot these messages: they are lost.
    const lost = c.spec.autoAck ? c.buffer.length + (c.current ? 1 : 0) : 0;
    c.buffer = [];
    c.current = null;
    const tag = c.tag;
    c.tag = null;
    this.broker.cancel(tag);
    this.consumerByTag.delete(tag);
    this.record("consumer-cancelled", null, { consumer: c.spec.name });
    if (lost > 0) this.record("client-dropped", null, { consumer: c.spec.name, count: lost });
  }

  private processNext(c: ConsumerRt): void {
    if (c.current !== null || c.tag === null) return;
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
    if (d && c.tag !== null && !c.spec.autoAck) {
      const failed = c.spec.failureRate > 0 && this.rng.next() < c.spec.failureRate;
      if (!failed) this.broker.ack(c.tag, d.deliveryTag);
      else if (c.spec.onFailure === "requeue") this.broker.nack(c.tag, d.deliveryTag, { requeue: true });
      else this.broker.reject(c.tag, d.deliveryTag, c.spec.onFailure === "reject-requeue");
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
    if (c.tag !== null) this.consumerByTag.delete(c.tag);
    c.tag = null;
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

  private pulse(edge: string, kind: Pulse["kind"]): void {
    if (this.pulses.length < PULSE_BUFFER) this.pulses.push({ edge, kind });
  }

  private pulseBindings(bindings: readonly BindingDef[], alternates: readonly string[], kind: Pulse["kind"]): void {
    for (const b of bindings) {
      const id = this.bindingIdByKey.get(bindingKey(b.source, b.destinationType, b.destination, b.routingKey, b.arguments));
      if (id === undefined) continue;
      this.bindingHits.set(id, (this.bindingHits.get(id) ?? 0) + 1);
      this.pulse(edgeIds.binding(id), kind);
    }
    for (const ae of alternates) {
      const aeId = this.exchangeIdByName.get(ae);
      for (const x of this.scenario.topology.exchanges) if (aeId !== undefined && x.alternateExchange === aeId) this.pulse(edgeIds.alternate(x.id), kind);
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
        if (p && p.spec.exchange !== DEFAULT_EXCHANGE_ID) this.pulse(edgeIds.producer(p.spec.id), "msg");
        this.record("published", e.messageId, { producer: p?.spec.name ?? "", exchange: e.exchange, key: e.routingKey });
        break;
      }
      case "routed": {
        const p = this.publishing;
        if (p && p.spec.exchange === DEFAULT_EXCHANGE_ID) {
          for (const q of e.queues) {
            const qid = this.queueIdByName.get(q);
            if (qid !== undefined) this.pulse(edgeIds.producerDirect(p.spec.id, qid), "msg");
          }
        }
        this.pulseBindings(e.bindings, e.alternates, "msg");
        this.record("routed", e.messageId, { queues: e.queues.join(", "), count: e.queues.length });
        break;
      }
      case "unroutable":
        this.record(e.returned ? "returned" : "unroutable", e.messageId, {});
        break;
      case "enqueued": {
        const c = this.counters(e.queue);
        if (c) c.enqueued++;
        this.record("enqueued", e.messageId, { queue: e.queue });
        break;
      }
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
          this.pulse(edgeIds.consumer(rt.spec.id), "msg");
        }
        this.record("delivered", e.messageId, {
          queue: e.queue, consumer: this.consumerName(e.consumerTag), redelivered: e.redelivered, tag: e.deliveryTag, count: e.deliveryCount,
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
        if (qid !== undefined) this.pulse(edgeIds.deadLetter(qid), "dead");
        this.pulseBindings(e.bindings, e.alternates, "dead");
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

  // ------------------------------------------------------------- snapshots

  /** Trace events and pulses since the previous call. */
  drain(sinceSeq: number): SimDrain {
    const events = this.trace.filter((e) => e.seq > sinceSeq);
    const pulses = this.pulses;
    this.pulses = [];
    return { events, pulses };
  }

  state(): SimState {
    const queues: Record<string, QueueView> = {};
    for (const [id, name] of this.queueNames) {
      const q = this.broker.queue(name);
      const c = this.queueCounters.get(id);
      if (!q || !c) continue;
      const active = this.broker.activeConsumerOf(name);
      queues[id] = {
        name, type: q.type, ready: q.readyCount, delayed: q.delayedCount, pendingDeadLetters: q.pendingDeadLetters.length,
        deliveryLimit: q.settings.deliveryLimit, activeConsumer: active === null ? null : (this.consumerByTag.get(active)?.spec.id ?? null),
        unacked: this.broker.unackedCount(name), readyBytes: q.readyBytes, ...c,
        messages: q.list(MESSAGE_VIEW_LIMIT).map((qm) => ({
          id: qm.message.id, deliveryCount: qm.deliveryCount, availableAt: qm.availableAt,
          exchange: qm.message.exchange, routingKey: qm.message.routingKey, priority: qm.priority,
          redelivered: qm.redelivered, enqueuedAt: qm.enqueuedAt, expiresAt: qm.expiresAt, bodySize: qm.message.bodySize,
          properties: qm.message.properties,
        })),
      };
    }
    const producers: Record<string, ProducerView> = {};
    for (const [id, p] of this.producers) producers[id] = { ...p.view };
    const consumers: Record<string, ConsumerView> = {};
    for (const [id, c] of this.consumers) {
      consumers[id] = {
        ...c.view,
        active: c.tag !== null,
        unacked: c.tag === null ? 0 : (this.broker.consumerUnacked(c.tag) ?? 0),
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
