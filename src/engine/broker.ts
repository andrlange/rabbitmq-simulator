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
import { ClassicQueue, type ClassicQueueSettings, type OverflowMode, type QueueDef, type QueuedMessage } from "./queues/classic";
import { X_MATCH_VALUES } from "./routing/headers";
import { route, type RoutingTopology } from "./routing/router";
import type { Rng } from "./rng";
import type { Version } from "./version";

export type DeathReason = "rejected" | "expired" | "maxlen" | "delivery_limit";

export type BrokerEvent =
  | { type: "published"; time: number; messageId: number; exchange: string; routingKey: string }
  | { type: "routed"; time: number; messageId: number; queues: string[]; alternates: string[]; bindings: BindingDef[] }
  | { type: "unroutable"; time: number; messageId: number; returned: boolean }
  | { type: "enqueued"; time: number; messageId: number; queue: string }
  | { type: "publish-rejected"; time: number; messageId: number; queue: string }
  | { type: "confirmed"; time: number; messageId: number; ack: boolean }
  | { type: "delivered"; time: number; messageId: number; queue: string; consumerTag: string; deliveryTag: number; redelivered: boolean }
  | { type: "acked"; time: number; messageId: number; queue: string; consumerTag: string; deliveryTag: number }
  | { type: "nacked"; time: number; messageId: number; queue: string; consumerTag: string; deliveryTag: number; requeue: boolean }
  | { type: "requeued"; time: number; messageId: number; queue: string }
  | { type: "dead-lettered"; time: number; messageId: number; queue: string; reason: DeathReason; exchange: string; targets: string[]; bindings: BindingDef[]; alternates: string[] }
  | { type: "discarded"; time: number; messageId: number; queue: string; reason: DeathReason | "dead-letter-cycle" }
  | { type: "purged"; time: number; queue: string; count: number };

/** Hint about a declaration that behaves differently in the selected version. */
export interface DeclareWarning {
  code: "ignored-in-version" | "no-effect-in-version" | "deprecated-in-version" | "not-simulated-yet";
  argument: string;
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
  onDelivery?: (d: Delivery) => void;
}

interface Consumer {
  tag: string;
  queue: string;
  prefetch: number;
  autoAck: boolean;
  nextDeliveryTag: number;
  unacked: Map<number, QueuedMessage>;
  onDelivery: ((d: Delivery) => void) | undefined;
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

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * In-memory model of one RabbitMQ vhost (AMQP 0-9-1 semantics, classic queues).
 * Deterministic: time comes from `clock`, randomness from `rng`.
 */
export class Broker {
  readonly version: Version;
  private readonly clock: () => number;
  private readonly rng: Rng;
  private readonly exchanges = new Map<string, ExchangeDef>();
  private readonly queues = new Map<string, ClassicQueue>();
  private readonly bindings: BindingDef[] = [];
  private readonly consumers = new Map<string, Consumer>();
  private readonly roundRobin = new Map<string, number>();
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
      tag: GET_CONSUMER, queue: "", prefetch: 0, autoAck: false, nextDeliveryTag: 1, unacked: new Map(), onDelivery: undefined,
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

  queue(name: string): ClassicQueue | undefined {
    return this.queues.get(name);
  }

  queueNames(): string[] {
    return [...this.queues.keys()];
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

  /** Earliest moment a ready message can expire, across all queues. */
  nextExpiry(): number | null {
    let min: number | null = null;
    for (const q of this.queues.values()) {
      const t = q.nextExpiry();
      if (t !== null && (min === null || t < min)) min = t;
    }
    return min;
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

    const existing = this.queues.get(name);
    if (existing) {
      if (existing.def.durable !== full.durable || !sameJson(existing.def.arguments, full.arguments)) {
        throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `inequivalent arg for queue '${name}'`);
      }
      return { name, warnings };
    }

    const settings = this.resolveClassicSettings(full.arguments, warnings);
    this.queues.set(name, new ClassicQueue(full, settings));
    return { name, warnings };
  }

  private resolveClassicSettings(args: Arguments, warnings: DeclareWarning[]): ClassicQueueSettings {
    const v = this.version;

    const qType = args["x-queue-type"];
    if (qType !== undefined && qType !== "classic") {
      const feature = qType === "quorum" ? "queue.quorum" : qType === "stream" ? "queue.stream" : null;
      if (feature && !isAvailable(feature, v)) {
        // Before the queue type existed the argument was unknown and ignored.
        warnings.push({ code: "ignored-in-version", argument: "x-queue-type" });
      } else {
        throw new AmqpError(ReplyCode.NOT_IMPLEMENTED, `queue type ${JSON.stringify(qType)} is not simulated yet`);
      }
    }

    let overflow: OverflowMode = "drop-head";
    const ov = args["x-overflow"];
    if (ov !== undefined) {
      // x-overflow arrived together with reject-publish (3.7).
      if (!isAvailable("queue.overflow.rejectPublish", v)) {
        warnings.push({ code: "ignored-in-version", argument: "x-overflow" });
      } else if (ov === "drop-head" || ov === "reject-publish" || (ov === "reject-publish-dlx" && isAvailable("queue.overflow.rejectPublishDlx", v))) {
        overflow = ov;
      } else {
        throw new AmqpError(ReplyCode.PRECONDITION_FAILED, `invalid arg 'x-overflow': ${JSON.stringify(ov)}`);
      }
    }

    let maxPriority = 0;
    const mp = args["x-max-priority"];
    if (mp !== undefined) {
      if (typeof mp !== "number" || !Number.isInteger(mp) || mp < 0 || mp > 255) {
        throw new AmqpError(ReplyCode.PRECONDITION_FAILED, "invalid arg 'x-max-priority': expected 0..255");
      }
      maxPriority = mp;
    }

    if (args["x-queue-mode"] !== undefined) {
      const lazy = featureStatus("queue.classic.lazyMode", v);
      if (lazy === "unavailable") warnings.push({ code: "ignored-in-version", argument: "x-queue-mode" });
      else if (lazy === "removed") warnings.push({ code: "no-effect-in-version", argument: "x-queue-mode" });
    }

    const dlx = args["x-dead-letter-exchange"];
    const dlrk = args["x-dead-letter-routing-key"];
    return {
      maxLength: nonNegativeInt(args, "x-max-length"),
      maxLengthBytes: nonNegativeInt(args, "x-max-length-bytes"),
      messageTtl: nonNegativeInt(args, "x-message-ttl"),
      overflow,
      maxPriority,
      deadLetterExchange: typeof dlx === "string" ? dlx : null,
      deadLetterRoutingKey: typeof dlrk === "string" ? dlrk : null,
    };
  }

  bind(binding: Omit<BindingDef, "arguments" | "destinationType"> & Partial<BindingDef>): void {
    const b: BindingDef = { destinationType: "queue", arguments: {}, ...binding };
    if (b.source === "") throw new AmqpError(ReplyCode.ACCESS_REFUSED, "operation not permitted on the default exchange");
    const src = this.exchanges.get(b.source);
    if (!src) throw new AmqpError(ReplyCode.NOT_FOUND, `no exchange '${b.source}'`);
    if (b.destinationType === "queue" ? !this.queues.has(b.destination) : !this.exchanges.has(b.destination)) {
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
    const q = this.requireQueue(queueName);
    const n = q.purge().length;
    this.emit({ type: "purged", time: this.now, queue: queueName, count: n });
    return n;
  }

  deleteQueue(queueName: string): void {
    this.requireQueue(queueName);
    for (const [tag, c] of this.consumers) if (c.queue === queueName) this.consumers.delete(tag); // deleting while iterating a Map is safe
    for (let i = this.bindings.length - 1; i >= 0; i--) {
      const b = this.bindings[i]!;
      if (b.destinationType === "queue" && b.destination === queueName) this.bindings.splice(i, 1);
    }
    this.queues.delete(queueName);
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

  /** Puts a message into a queue, applying TTL, priority and overflow. Returns false if the queue refused it. */
  private enqueue(queueName: string, message: Message): boolean {
    const q = this.requireQueue(queueName);
    const s = q.settings;
    const now = this.now;

    if (s.overflow !== "drop-head" && q.wouldExceed(message.bodySize)) {
      this.emit({ type: "publish-rejected", time: now, messageId: message.id, queue: queueName });
      const qm: QueuedMessage = { message, enqueuedAt: now, expiresAt: null, redelivered: false, priority: 0 };
      if (s.overflow === "reject-publish-dlx") this.deadLetter(q, qm, "maxlen");
      return false;
    }

    const perMessage = parseExpiration(message.properties.expiration);
    const ttls = [s.messageTtl, perMessage].filter((t): t is number => t !== null);
    const ttl = ttls.length > 0 ? Math.min(...ttls) : null;
    const qm: QueuedMessage = {
      message,
      enqueuedAt: now,
      expiresAt: ttl === null ? null : now + ttl,
      redelivered: false,
      priority: q.levelFor(message.properties.priority),
    };
    q.push(qm);
    this.emit({ type: "enqueued", time: now, messageId: message.id, queue: queueName });

    while (q.isOverLimit()) {
      const dropped = q.shift();
      if (!dropped) break;
      this.deadLetter(q, dropped, "maxlen");
    }
    return true;
  }

  // --------------------------------------------------------------- consume

  consume(queueName: string, opts: ConsumeOptions = {}): string {
    this.requireQueue(queueName);
    const tag = opts.consumerTag ?? `amq.ctag-${this.nextConsumerId++}`;
    if (this.consumers.has(tag)) throw new AmqpError(ReplyCode.NOT_ALLOWED, `consumer tag '${tag}' already in use`);
    this.consumers.set(tag, {
      tag, queue: queueName, prefetch: opts.prefetch ?? 0, autoAck: opts.autoAck ?? false,
      nextDeliveryTag: 1, unacked: new Map(), onDelivery: opts.onDelivery,
    });
    this.dispatch(queueName);
    return tag;
  }

  /** basic.cancel: unacknowledged deliveries go back to the queue. */
  cancel(consumerTag: string): void {
    const c = this.requireConsumer(consumerTag);
    this.consumers.delete(consumerTag);
    const q = this.queues.get(c.queue);
    if (q) {
      const pending = [...c.unacked.values()].toReversed();
      for (const qm of pending) {
        qm.redelivered = true;
        q.pushFront(qm);
        this.emit({ type: "requeued", time: this.now, messageId: qm.message.id, queue: c.queue });
      }
      this.dispatch(c.queue);
    }
  }

  /** basic.get. Returns null if the queue is empty. */
  get(queueName: string, autoAck = false): Delivery | null {
    const q = this.requireQueue(queueName);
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
    }
    this.dispatchAll();
  }

  /** basic.nack / basic.reject. Without requeue the message is dead-lettered (or discarded). */
  nack(consumerTag: string, deliveryTag: number, opts: { multiple?: boolean; requeue?: boolean } = {}): void {
    const c = this.requireConsumer(consumerTag);
    const requeue = opts.requeue ?? true;
    const taken = this.takeUnacked(c, deliveryTag, opts.multiple ?? false);
    for (const [tag, qm] of requeue ? taken.toReversed() : taken) {
      const qName = this.ownerQueue(c, qm);
      this.emit({ type: "nacked", time: this.now, messageId: qm.message.id, queue: qName, consumerTag, deliveryTag: tag, requeue });
      const q = this.queues.get(qName);
      if (!q) continue;
      if (requeue) {
        qm.redelivered = true;
        q.pushFront(qm);
        this.emit({ type: "requeued", time: this.now, messageId: qm.message.id, queue: qName });
      } else {
        this.deadLetter(q, qm, "rejected");
      }
    }
    this.dispatchAll();
  }

  reject(consumerTag: string, deliveryTag: number, requeue = true): void {
    this.nack(consumerTag, deliveryTag, { requeue });
  }

  // ------------------------------------------------------------------ time

  /** Expires due messages everywhere. Call when the virtual clock advances. */
  tick(): void {
    for (const name of this.queues.keys()) this.expireQueue(name, true);
    this.dispatchAll();
  }

  // -------------------------------------------------------------- internals

  private topology(): RoutingTopology {
    const bySource = new Map<string, BindingDef[]>();
    for (const b of this.bindings) {
      const list = bySource.get(b.source);
      if (list) list.push(b);
      else bySource.set(b.source, [b]);
    }
    return { exchanges: this.exchanges, queues: new Set(this.queues.keys()), bindingsBySource: bySource };
  }

  private requireQueue(name: string): ClassicQueue {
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
      return [t, qm] as [number, QueuedMessage];
    });
  }

  private deliver(c: Consumer, queueName: string, qm: QueuedMessage, autoAck: boolean): Delivery {
    const deliveryTag = c.nextDeliveryTag++;
    if (!autoAck) c.unacked.set(deliveryTag, qm);
    if (c.tag === GET_CONSUMER) this.getOwners.set(qm, queueName);
    const d: Delivery = { consumerTag: c.tag, deliveryTag, queue: queueName, redelivered: qm.redelivered, message: qm.message };
    this.emit({ type: "delivered", time: this.now, messageId: qm.message.id, queue: queueName, consumerTag: c.tag, deliveryTag, redelivered: qm.redelivered });
    return d;
  }

  private hasCapacity(c: Consumer): boolean {
    return c.prefetch === 0 || c.unacked.size < c.prefetch;
  }

  private dispatchAll(): void {
    for (const name of this.queues.keys()) this.dispatch(name);
  }

  /** Delivers ready messages round-robin to consumers that have prefetch capacity. */
  private dispatch(queueName: string): void {
    const q = this.queues.get(queueName);
    if (!q) return;
    const consumers = [...this.consumers.values()].filter((c) => c.queue === queueName);
    if (consumers.length === 0) return;
    for (;;) {
      this.expireQueue(queueName, false);
      if (q.readyCount === 0) return;
      const start = this.roundRobin.get(queueName) ?? 0;
      let chosen: Consumer | undefined;
      for (let i = 0; i < consumers.length; i++) {
        const c = consumers[(start + i) % consumers.length]!;
        if (this.hasCapacity(c)) {
          chosen = c;
          this.roundRobin.set(queueName, (start + i + 1) % consumers.length);
          break;
        }
      }
      if (!chosen) return;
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
   */
  private deadLetter(q: ClassicQueue, qm: QueuedMessage, reason: DeathReason): void {
    const now = this.now;
    const msg = qm.message;
    const dlx = q.settings.deadLetterExchange;
    if (dlx === null || (dlx !== "" && !this.exchanges.has(dlx))) {
      this.emit({ type: "discarded", time: now, messageId: msg.id, queue: q.name, reason });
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
    this.emit({ type: "dead-lettered", time: now, messageId: msg.id, queue: q.name, reason, exchange: dlx, targets, bindings: r.bindings, alternates: r.alternates });
    if (targets.length === 0 && r.queues.length > 0) {
      this.emit({ type: "discarded", time: now, messageId: msg.id, queue: q.name, reason: "dead-letter-cycle" });
    }
    for (const t of targets) this.enqueue(t, cloneMessage(dead));
    for (const t of targets) this.dispatch(t);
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
