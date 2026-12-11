import { describe, expect, it } from "vitest";
import { Broker, type BrokerEvent, DEFAULT_CONSUMER_TIMEOUT, type Delivery } from "./broker";
import { AmqpError, ReplyCode } from "./model";
import { Rng } from "./rng";
import { Scheduler } from "./scheduler";
import type { Version } from "./version";

function setup(version: Version = "4.2") {
  const scheduler = new Scheduler();
  const broker = new Broker({ version, clock: () => scheduler.now, rng: new Rng(1) });
  const events: BrokerEvent[] = [];
  broker.subscribe((e) => events.push(e));
  const advance = (ms: number): void => {
    scheduler.runUntil(scheduler.now + ms);
    broker.tick();
  };
  return { broker, scheduler, events, advance };
}

const QQ = { "x-queue-type": "quorum" } as const;

function code(fn: () => unknown): number | null {
  try {
    fn();
  } catch (e) {
    if (e instanceof AmqpError) return e.code;
    throw e;
  }
  return null;
}

function collect(broker: Broker, queue: string, opts: { prefetch?: number; priority?: number; tag?: string } = {}) {
  const got: Delivery[] = [];
  const tag = broker.consume(queue, { prefetch: opts.prefetch ?? 1, priority: opts.priority, consumerTag: opts.tag, onDelivery: (d) => got.push(d) });
  return { tag, got };
}

describe("quorum queue declaration", () => {
  // https://www.rabbitmq.com/docs/quorum-queues#feature-matrix
  it("is only available from 3.8 and must be durable, non-exclusive, non-auto-delete", () => {
    const old = setup("3.7");
    expect(old.broker.declareQueue({ name: "q", arguments: { ...QQ } }).warnings).toEqual([{ code: "ignored-in-version", argument: "x-queue-type" }]);
    expect(old.broker.queue("q")?.type).toBe("classic");

    const { broker } = setup("3.8");
    expect(broker.declareQueue({ name: "q", arguments: { ...QQ } }).warnings).toEqual([]);
    expect(broker.queue("q")?.type).toBe("quorum");
    expect(code(() => broker.declareQueue({ name: "a", durable: false, arguments: { ...QQ } }))).toBe(ReplyCode.PRECONDITION_FAILED);
    expect(code(() => broker.declareQueue({ name: "b", exclusive: true, arguments: { ...QQ } }))).toBe(ReplyCode.PRECONDITION_FAILED);
    expect(code(() => broker.declareQueue({ name: "c", autoDelete: true, arguments: { ...QQ } }))).toBe(ReplyCode.PRECONDITION_FAILED);
  });

  // https://www.rabbitmq.com/docs/quorum-queues#length-limit
  it("does not support reject-publish-dlx and lazy mode", () => {
    const { broker } = setup("4.2");
    const r = broker.declareQueue({ name: "q", arguments: { ...QQ, "x-overflow": "reject-publish-dlx", "x-queue-mode": "lazy" } });
    expect(r.warnings.map((w) => [w.code, w.argument])).toEqual([
      ["unsupported-for-type", "x-overflow"],
      ["unsupported-for-type", "x-queue-mode"],
    ]);
    expect(broker.queue("q")?.settings.overflow).toBe("drop-head");
  });

  // https://www.rabbitmq.com/docs/quorum-queues#poison-message-handling
  it("delivery limit defaults to 20 from 4.0 and is unlimited before; -1 disables it", () => {
    const v313 = setup("3.13");
    v313.broker.declareQueue({ name: "q", arguments: { ...QQ } });
    expect(v313.broker.queue("q")?.settings.deliveryLimit).toBeNull();
    const v40 = setup("4.0");
    v40.broker.declareQueue({ name: "q", arguments: { ...QQ } });
    v40.broker.declareQueue({ name: "u", arguments: { ...QQ, "x-delivery-limit": -1 } });
    expect(v40.broker.queue("q")?.settings.deliveryLimit).toBe(20);
    expect(v40.broker.queue("u")?.settings.deliveryLimit).toBeNull();
  });

  // https://www.rabbitmq.com/docs/quorum-queues#dead-lettering
  it("at-least-once dead lettering needs reject-publish, otherwise it falls back", () => {
    const { broker } = setup("4.2");
    broker.declareExchange({ name: "dlx", type: "fanout" });
    const fallback = broker.declareQueue({ name: "a", arguments: { ...QQ, "x-dead-letter-exchange": "dlx", "x-dead-letter-strategy": "at-least-once" } });
    expect(fallback.warnings).toEqual([{ code: "at-least-once-fallback", argument: "x-dead-letter-strategy" }]);
    expect(broker.queue("a")?.settings.deadLetterStrategy).toBe("at-most-once");
    broker.declareQueue({
      name: "b",
      arguments: { ...QQ, "x-dead-letter-exchange": "dlx", "x-dead-letter-strategy": "at-least-once", "x-overflow": "reject-publish" },
    });
    expect(broker.queue("b")?.settings.deadLetterStrategy).toBe("at-least-once");
  });

  it("message TTL from 3.10", () => {
    const old = setup("3.9");
    expect(old.broker.declareQueue({ name: "q", arguments: { ...QQ, "x-message-ttl": 100 } }).warnings).toEqual([
      { code: "ignored-in-version", argument: "x-message-ttl" },
    ]);
    const now = setup("3.10");
    now.broker.declareQueue({ name: "q", arguments: { ...QQ, "x-message-ttl": 100 } });
    expect(now.broker.queue("q")?.settings.messageTtl).toBe(100);
  });
});

describe("quorum queue redelivery", () => {
  // https://www.rabbitmq.com/docs/quorum-queues#poison-message-handling
  it("dead-letters a message once its delivery count passes the limit", () => {
    const { broker, events } = setup("4.2");
    broker.declareExchange({ name: "dlx", type: "fanout" });
    broker.declareQueue({ name: "parked" });
    broker.bind({ source: "dlx", destination: "parked", routingKey: "" });
    broker.declareQueue({ name: "q", arguments: { ...QQ, "x-delivery-limit": 2, "x-dead-letter-exchange": "dlx" } });
    broker.publish("", "q");
    const { tag, got } = collect(broker, "q");
    for (let i = 0; i < 3; i++) broker.nack(tag, got[i]!.deliveryTag, { requeue: true });
    expect(got).toHaveLength(3);
    expect(got[1]!.message.properties.headers?.["x-delivery-count"]).toBe(1);
    expect(got[2]!.message.properties.headers?.["x-delivery-count"]).toBe(2);
    const dead = events.find((e) => e.type === "dead-lettered");
    expect(dead?.type === "dead-lettered" && dead.reason).toBe("delivery_limit");
    expect(broker.queue("parked")?.readyCount).toBe(1);
  });

  // https://www.rabbitmq.com/docs/quorum-queues#when-is-delivery-count-incremented
  it("from 4.3 basic.nack only raises the acquired count, basic.reject raises the delivery count", () => {
    const { broker } = setup("4.3");
    broker.declareQueue({ name: "q", arguments: { ...QQ, "x-delivery-limit": 1 } });
    broker.publish("", "q");
    const { tag, got } = collect(broker, "q");
    for (let i = 0; i < 5; i++) broker.nack(tag, got[i]!.deliveryTag, { requeue: true });
    expect(got).toHaveLength(6);
    expect(got[5]!.message.properties.headers?.["x-delivery-count"]).toBeUndefined();
    expect(got[5]!.message.properties.headers?.["x-acquired-count"]).toBe(5);
    broker.reject(tag, got[5]!.deliveryTag, true);
    expect(got[6]!.message.properties.headers?.["x-delivery-count"]).toBe(1);
    broker.reject(tag, got[6]!.deliveryTag, true);
    expect(got).toHaveLength(7);
    expect(broker.queue("q")?.readyCount).toBe(0);
  });

  // https://www.rabbitmq.com/docs/quorum-queues#repeated-requeues
  it("requeues to the back of the queue from 3.10, to the front before", () => {
    for (const [version, order] of [["3.9", [1, 1]], ["3.10", [1, 2]]] as const) {
      const { broker } = setup(version);
      broker.declareQueue({ name: "q", arguments: { ...QQ } });
      broker.publish("", "q", { messageId: "1" });
      broker.publish("", "q", { messageId: "2" });
      const { tag, got } = collect(broker, "q");
      broker.nack(tag, got[0]!.deliveryTag, { requeue: true });
      expect([got[0]!.message.id, got[1]!.message.id]).toEqual(order);
    }
  });

  it("classic queues ignore x-delivery-limit", () => {
    const { broker } = setup("4.2");
    expect(broker.declareQueue({ name: "c", arguments: { "x-delivery-limit": 3 } }).warnings).toEqual([
      { code: "unsupported-for-type", argument: "x-delivery-limit", queueType: "classic" },
    ]);
  });

  // https://www.rabbitmq.com/docs/quorum-queues#delayed-retry
  it("delayed retry holds returned messages back for min × count, capped at max", () => {
    const { broker, advance } = setup("4.3");
    broker.declareQueue({
      name: "q",
      arguments: { ...QQ, "x-delayed-retry-type": "failed", "x-delayed-retry-min": 1000, "x-delayed-retry-max": 1500 },
    });
    broker.publish("", "q");
    const { tag, got } = collect(broker, "q");
    broker.reject(tag, got[0]!.deliveryTag, true);
    expect(got).toHaveLength(1);
    expect(broker.queue("q")?.delayedCount).toBe(1);
    advance(999);
    expect(got).toHaveLength(1);
    advance(1);
    expect(got).toHaveLength(2);
    broker.reject(tag, got[1]!.deliveryTag, true);
    advance(1499);
    expect(got).toHaveLength(2);
    advance(1);
    expect(got).toHaveLength(3);
    // nack is not a failed delivery, so "failed" does not delay it
    broker.nack(tag, got[2]!.deliveryTag, { requeue: true });
    expect(got).toHaveLength(4);
  });

  it("delayed retry needs x-delayed-retry-min", () => {
    const { broker } = setup("4.3");
    expect(code(() => broker.declareQueue({ name: "q", arguments: { ...QQ, "x-delayed-retry-type": "all" } }))).toBe(ReplyCode.PRECONDITION_FAILED);
  });

  // https://www.rabbitmq.com/docs/quorum-queues#delayed-messages
  it("4.4 holds messages with x-opt-delivery-time until that time", () => {
    const { broker, advance } = setup("4.4");
    broker.declareQueue({ name: "q", arguments: { ...QQ } });
    broker.publish("", "q", { headers: { "x-opt-delivery-time": 5000 } });
    const { got } = collect(broker, "q");
    expect(got).toHaveLength(0);
    advance(5000);
    expect(got).toHaveLength(1);
    const old = setup("4.3");
    old.broker.declareQueue({ name: "q", arguments: { ...QQ } });
    old.broker.publish("", "q", { headers: { "x-opt-delivery-time": 5000 } });
    expect(collect(old.broker, "q").got).toHaveLength(1);
  });
});

function publishAll(broker: Broker, prios: Array<number | undefined>): void {
  for (const [i, p] of prios.entries()) broker.publish("", "q", { priority: p, messageId: String(i) });
}

describe("quorum queue priorities", () => {
  // https://www.rabbitmq.com/docs/quorum-queues#priorities
  it("4.0–4.2: two levels, high (>4) and normal, delivered 2:1", () => {
    const { broker } = setup("4.2");
    broker.declareQueue({ name: "q", arguments: { ...QQ } });
    publishAll(broker, [1, undefined, 2, 9, 5, 7, 8]);
    const { got } = collect(broker, "q", { prefetch: 0 });
    expect(got.map((d) => d.message.properties.priority)).toEqual([9, 5, 1, 7, 8, undefined, 2]);
  });

  it("4.3+: 32 strict levels, missing priority counts as 4", () => {
    const { broker } = setup("4.3");
    broker.declareQueue({ name: "q", arguments: { ...QQ, "x-max-priority": 10 } });
    publishAll(broker, [1, undefined, 31, 40, 5]);
    const { got } = collect(broker, "q", { prefetch: 0 });
    expect(got.map((d) => d.message.properties.priority)).toEqual([31, 40, 5, undefined, 1]);
  });

  it("before 4.0 quorum queues have no priorities", () => {
    const { broker } = setup("3.13");
    expect(broker.declareQueue({ name: "q", arguments: { ...QQ, "x-max-priority": 5 } }).warnings).toEqual([
      { code: "unsupported-for-type", argument: "x-max-priority", queueType: "quorum" },
    ]);
    publishAll(broker, [1, 9]);
    expect(collect(broker, "q", { prefetch: 0 }).got.map((d) => d.message.properties.priority)).toEqual([1, 9]);
  });
});

describe("consumers", () => {
  // https://www.rabbitmq.com/docs/consumer-priority
  it("prefers consumers with higher x-priority while they have capacity", () => {
    const { broker } = setup("4.2");
    broker.declareQueue({ name: "q" });
    for (let i = 0; i < 4; i++) broker.publish("", "q");
    const low = collect(broker, "q", { prefetch: 5, priority: 0 });
    expect(low.got).toHaveLength(4);
    const high = collect(broker, "q", { prefetch: 1, priority: 10 });
    broker.publish("", "q");
    broker.publish("", "q");
    expect(high.got).toHaveLength(1);
    expect(low.got).toHaveLength(5);
  });

  // https://www.rabbitmq.com/docs/consumers#single-active-consumer
  it("single active consumer: only the first consumer receives; the next takes over on cancel", () => {
    const { broker } = setup("3.8");
    broker.declareQueue({ name: "q", arguments: { "x-single-active-consumer": true } });
    const a = collect(broker, "q", { prefetch: 0, tag: "a" });
    const b = collect(broker, "q", { prefetch: 0, tag: "b" });
    for (let i = 0; i < 3; i++) broker.publish("", "q");
    expect([a.got.length, b.got.length]).toEqual([3, 0]);
    broker.cancel("a");
    expect(b.got).toHaveLength(3);
    expect(broker.activeConsumerOf("q")).toBe("b");
  });

  it("quorum queues from 4.0 hand over to a higher-priority consumer once the active one is idle", () => {
    const { broker } = setup("4.0");
    broker.declareQueue({ name: "q", arguments: { ...QQ, "x-single-active-consumer": true } });
    const a = collect(broker, "q", { prefetch: 1, tag: "a" });
    broker.publish("", "q");
    broker.publish("", "q");
    const b = collect(broker, "q", { prefetch: 1, priority: 5, tag: "b" });
    expect([a.got.length, b.got.length]).toEqual([1, 0]);
    broker.ack("a", a.got[0]!.deliveryTag);
    expect([a.got.length, b.got.length]).toEqual([1, 1]);
    expect(broker.activeConsumerOf("q")).toBe("b");
  });

  // https://www.rabbitmq.com/docs/consumers#acknowledgement-timeout
  it("consumer timeout closes the channel and returns its messages", () => {
    const { broker, events, advance } = setup("3.13");
    broker.declareQueue({ name: "q" });
    broker.publish("", "q");
    collect(broker, "q", { tag: "slow" });
    advance(DEFAULT_CONSUMER_TIMEOUT);
    expect(events.some((e) => e.type === "consumer-timeout" && e.closed === "channel")).toBe(true);
    expect(broker.queue("q")?.readyCount).toBe(1);
  });

  it("4.3: only quorum queues time consumers out, per consumer, and accept x-consumer-timeout", () => {
    const { broker, events, advance } = setup("4.3");
    broker.declareQueue({ name: "c" });
    broker.declareQueue({ name: "q", arguments: { ...QQ, "x-consumer-timeout": 1000 } });
    broker.publish("", "c");
    broker.publish("", "q");
    collect(broker, "c");
    collect(broker, "q", { tag: "qq" });
    advance(1000);
    expect(events.filter((e) => e.type === "consumer-timeout")).toEqual([
      { type: "consumer-timeout", time: 1000, queue: "q", consumerTag: "qq", closed: "consumer" },
    ]);
    advance(DEFAULT_CONSUMER_TIMEOUT);
    expect(events.filter((e) => e.type === "consumer-timeout")).toHaveLength(1);
  });
});

describe("at-least-once dead lettering", () => {
  // https://www.rabbitmq.com/docs/quorum-queues#dead-lettering
  it("keeps the dead letter in the source queue until the target accepts it", () => {
    const { broker, events, advance } = setup("4.2");
    broker.declareExchange({ name: "dlx", type: "fanout" });
    broker.declareQueue({ name: "target", arguments: { "x-max-length": 0, "x-overflow": "reject-publish" } });
    broker.bind({ source: "dlx", destination: "target", routingKey: "" });
    broker.declareQueue({
      name: "q",
      arguments: { ...QQ, "x-dead-letter-exchange": "dlx", "x-dead-letter-strategy": "at-least-once", "x-overflow": "reject-publish" },
    });
    broker.publish("", "q");
    const { tag, got } = collect(broker, "q");
    broker.reject(tag, got[0]!.deliveryTag, false);
    expect(events.some((e) => e.type === "dead-letter-pending")).toBe(true);
    expect(broker.queue("q")?.totalCount).toBe(1);
    advance(5000);
    expect(broker.queue("q")?.totalCount).toBe(1);
    expect(events.filter((e) => e.type === "dead-letter-pending")).toHaveLength(1);
  });
});
