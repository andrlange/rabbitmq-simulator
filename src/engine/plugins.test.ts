import { describe, expect, it } from "vitest";
import { Broker, type BrokerEvent, type BrokerOptions, EVENT_EXCHANGE, effectiveMaxMessageSize } from "./broker";
import { featureStatus } from "./features";
import { AmqpError, ReplyCode } from "./model";
import { Rng } from "./rng";
import { Scheduler } from "./scheduler";
import type { Version } from "./version";

function setup(version: Version = "4.2", opts: Partial<BrokerOptions> = {}) {
  const scheduler = new Scheduler();
  const broker = new Broker({ version, clock: () => scheduler.now, rng: new Rng(1), ...opts });
  const events: BrokerEvent[] = [];
  broker.subscribe((e) => events.push(e));
  const advance = (ms: number): void => {
    scheduler.runUntil(scheduler.now + ms);
    broker.tick();
  };
  return { broker, scheduler, events, advance };
}

function expectAmqpError(fn: () => unknown, code: number): void {
  try {
    fn();
  } catch (e) {
    if (!(e instanceof AmqpError)) throw e;
    expect(e.code).toBe(code);
    return;
  }
  throw new Error("expected AmqpError");
}

function queues(broker: Broker, names: string[]): void {
  for (const n of names) broker.declareQueue({ name: n });
}

describe("consistent hash exchange", () => {
  // https://github.com/rabbitmq/rabbitmq-server/tree/main/deps/rabbitmq_consistent_hash_exchange
  it("sends each message to one queue, the same key always to the same queue", () => {
    const { broker } = setup();
    broker.declareExchange({ name: "h", type: "x-consistent-hash" });
    queues(broker, ["a", "b", "c"]);
    for (const q of ["a", "b", "c"]) broker.bind({ source: "h", destination: q, routingKey: "10" });
    const first = broker.publish("h", "order-17").queues;
    expect(first).toHaveLength(1);
    for (let i = 0; i < 5; i++) expect(broker.publish("h", "order-17").queues).toEqual(first);
  });

  it("splits keys roughly by binding weight", () => {
    const { broker } = setup();
    broker.declareExchange({ name: "h", type: "x-consistent-hash" });
    queues(broker, ["heavy", "light"]);
    broker.bind({ source: "h", destination: "heavy", routingKey: "30" });
    broker.bind({ source: "h", destination: "light", routingKey: "10" });
    const hits = { heavy: 0, light: 0 };
    for (let i = 0; i < 2000; i++) {
      const q = broker.publish("h", `key-${i}`).queues[0];
      if (q === "heavy" || q === "light") hits[q]++;
    }
    expect(hits.heavy + hits.light).toBe(2000);
    expect(hits.heavy / 2000).toBeGreaterThan(0.6);
    expect(hits.heavy / 2000).toBeLessThan(0.9);
  });

  it("ignores bindings whose key is not a positive weight", () => {
    const { broker } = setup();
    broker.declareExchange({ name: "h", type: "x-consistent-hash" });
    queues(broker, ["a"]);
    broker.bind({ source: "h", destination: "a", routingKey: "orders" });
    expect(broker.publish("h", "x").queues).toEqual([]);
  });

  it("can hash a header instead of the routing key", () => {
    const { broker } = setup();
    broker.declareExchange({ name: "h", type: "x-consistent-hash", arguments: { "hash-header": "customer" } });
    queues(broker, ["a", "b", "c", "d"]);
    for (const q of ["a", "b", "c", "d"]) broker.bind({ source: "h", destination: q, routingKey: "5" });
    const target = broker.publish("h", "k1", { headers: { customer: "c-42" } }).queues;
    for (let i = 0; i < 10; i++) expect(broker.publish("h", `other-${i}`, { headers: { customer: "c-42" } }).queues).toEqual(target);
  });
});

describe("local random exchange", () => {
  // https://www.rabbitmq.com/docs/local-random-exchange
  it("exists from 4.0; earlier versions refuse the type", () => {
    expectAmqpError(() => setup("3.13").broker.declareExchange({ name: "r", type: "x-local-random" }), ReplyCode.COMMAND_INVALID);
    expect(() => setup("4.0").broker.declareExchange({ name: "r", type: "x-local-random" })).not.toThrow();
  });

  it("delivers each message to exactly one bound queue, picked at random", () => {
    const { broker } = setup("4.0");
    broker.declareExchange({ name: "r", type: "x-local-random" });
    queues(broker, ["a", "b", "c"]);
    for (const q of ["a", "b", "c"]) broker.bind({ source: "r", destination: q, routingKey: "" });
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const r = broker.publish("r", "anything").queues;
      expect(r).toHaveLength(1);
      seen.add(r[0]!);
    }
    expect(seen).toEqual(new Set(["a", "b", "c"]));
  });

  it("is deterministic for the same seed", () => {
    expect(localRandomRun()).toEqual(localRandomRun());
  });
});

function localRandomRun(): string[] {
  const { broker } = setup("4.0");
  broker.declareExchange({ name: "r", type: "x-local-random" });
  queues(broker, ["a", "b"]);
  for (const q of ["a", "b"]) broker.bind({ source: "r", destination: q, routingKey: "" });
  return Array.from({ length: 20 }, () => broker.publish("r", "").queues[0]!);
}

describe("delayed message exchange (community plugin)", () => {
  // https://github.com/rabbitmq/rabbitmq-delayed-message-exchange#usage
  it("needs x-delayed-type", () => {
    expectAmqpError(() => setup().broker.declareExchange({ name: "d", type: "x-delayed-message" }), ReplyCode.PRECONDITION_FAILED);
  });

  it("holds a message for x-delay ms, then routes it with the delayed type", () => {
    const { broker, events, advance } = setup();
    broker.declareExchange({ name: "d", type: "x-delayed-message", arguments: { "x-delayed-type": "direct" } });
    queues(broker, ["later"]);
    broker.bind({ source: "d", destination: "later", routingKey: "k" });
    const out = broker.publish("d", "k", { headers: { "x-delay": 5000 } }, { mandatory: true });
    expect(out).toMatchObject({ queues: [], returned: false, confirm: "ack" });
    expect(events.some((e) => e.type === "delayed" && e.until === 5000)).toBe(true);
    expect(broker.nextWakeup()).toBe(5000);
    advance(4999);
    expect(broker.queue("later")?.readyCount).toBe(0);
    advance(1);
    expect(broker.queue("later")?.readyCount).toBe(1);
    expect(broker.delayedCount()).toBe(0);
  });

  it("routes at once without a positive x-delay", () => {
    const { broker } = setup();
    broker.declareExchange({ name: "d", type: "x-delayed-message", arguments: { "x-delayed-type": "fanout" } });
    queues(broker, ["q"]);
    broker.bind({ source: "d", destination: "q", routingKey: "" });
    expect(broker.publish("d", "x").queues).toEqual(["q"]);
  });

  it("is deprecated from 4.3, when the plugin was archived", () => {
    expect(featureStatus("plugin.delayedMessage", "4.2")).toBe("available");
    expect(featureStatus("plugin.delayedMessage", "4.3")).toBe("deprecated");
  });
});

describe("max message size", () => {
  // https://www.rabbitmq.com/docs/configure#config-items (max_message_size)
  it("defaults to 16 MiB from 4.0, 128 MiB in 3.8–3.13, none before 3.8", () => {
    expect(effectiveMaxMessageSize("4.0", null)).toBe(16_777_216);
    expect(effectiveMaxMessageSize("3.13", null)).toBe(134_217_728);
    expect(effectiveMaxMessageSize("3.7", 1000)).toBeNull();
    expect(effectiveMaxMessageSize("4.2", 10 ** 12)).toBe(536_870_912);
  });

  it("closes the channel when a message is too large", () => {
    const { broker } = setup("4.0");
    queues(broker, ["q"]);
    expectAmqpError(() => broker.publish("", "q", {}, { bodySize: 16_777_217 }), ReplyCode.PRECONDITION_FAILED);
    expect(broker.publish("", "q", {}, { bodySize: 16_777_216 }).queues).toEqual(["q"]);
  });
});

describe("vhost limits", () => {
  // https://www.rabbitmq.com/docs/vhosts#limits
  it("refuses queues beyond max-queues", () => {
    const { broker } = setup("3.7", { limits: { maxQueues: 2 } });
    queues(broker, ["a", "b"]);
    expectAmqpError(() => broker.declareQueue({ name: "c" }), ReplyCode.PRECONDITION_FAILED);
    expect(() => broker.declareQueue({ name: "a" })).not.toThrow(); // redeclaring is fine
  });

  it("has no limits before 3.7", () => {
    const { broker } = setup("3.6", { limits: { maxQueues: 1 } });
    expect(() => queues(broker, ["a", "b"])).not.toThrow();
  });
});

describe("memory and disk alarms", () => {
  // https://www.rabbitmq.com/docs/alarms
  it("raises the memory alarm at the budget and clears it once consumers drain the queue", () => {
    const { broker, events } = setup("4.2", { limits: { memoryLimit: 3000 } });
    queues(broker, ["q"]);
    broker.publish("", "q", {}, { bodySize: 1000 });
    broker.publish("", "q", {}, { bodySize: 1000 });
    expect(broker.blocked).toBe(false);
    broker.publish("", "q", {}, { bodySize: 1000 });
    expect(broker.blocked).toBe(true);
    expect(events.filter((e) => e.type === "alarm")).toMatchObject([{ resource: "memory", active: true, usage: 3000, limit: 3000 }]);
    const tag = broker.consume("q", { prefetch: 0 });
    expect(broker.blocked).toBe(true); // unacknowledged messages still use memory
    broker.ack(tag, 3, true);
    expect(broker.blocked).toBe(false);
    expect(events.filter((e) => e.type === "alarm").at(-1)).toMatchObject({ resource: "memory", active: false });
  });

  it("counts persistent messages and streams against the disk budget", () => {
    const { broker } = setup("4.2", { limits: { diskLimit: 1500 } });
    queues(broker, ["q"]);
    broker.publish("", "q", { deliveryMode: 1 }, { bodySize: 1000 });
    broker.publish("", "q", { deliveryMode: 1 }, { bodySize: 1000 });
    expect(broker.blocked).toBe(false);
    broker.publish("", "q", { deliveryMode: 2 }, { bodySize: 1000 });
    expect(broker.blocked).toBe(false);
    broker.declareQueue({ name: "s", arguments: { "x-queue-type": "stream" } });
    broker.publish("", "s", {}, { bodySize: 600 });
    expect(broker.resourceUsage().disk).toBe(1600);
    expect(broker.blocked).toBe(true);
  });
});

describe("message interceptors", () => {
  // https://www.rabbitmq.com/docs/configure#message-interceptors
  it("stamp arrival time and routing node from 4.2", () => {
    const { broker, advance } = setup("4.2", { interceptors: { timestamp: true, routingNode: true }, nodeName: "rabbit@a" });
    queues(broker, ["q"]);
    advance(2500);
    broker.publish("", "q");
    const m = broker.get("q", true)?.message;
    expect(m?.properties.headers).toMatchObject({ timestamp_in_ms: 2500, "x-routed-by": "rabbit@a" });
    expect(m?.properties.timestamp).toBe(2);
  });

  it("keep publisher values unless overwrite is set", () => {
    const { broker } = setup("4.2", { interceptors: { timestamp: true } });
    queues(broker, ["q"]);
    broker.publish("", "q", { headers: { timestamp_in_ms: 7 } });
    expect(broker.get("q", true)?.message.properties.headers?.["timestamp_in_ms"]).toBe(7);
  });

  it("do nothing before 4.2", () => {
    const { broker } = setup("4.1", { interceptors: { timestamp: true, routingNode: true } });
    queues(broker, ["q"]);
    broker.publish("", "q");
    expect(broker.get("q", true)?.message.properties.headers).toEqual({});
  });
});

describe("event exchange plugin", () => {
  // https://www.rabbitmq.com/docs/event-exchange
  it("publishes broker events to amq.rabbitmq.event, keyed by event name", () => {
    const { broker } = setup("4.2", { eventExchange: true });
    queues(broker, ["audit", "work"]);
    broker.bind({ source: EVENT_EXCHANGE, destination: "audit", routingKey: "consumer.*" });
    const tag = broker.consume("work", { prefetch: 1 });
    broker.cancel(tag);
    const keys: string[] = [];
    for (let d = broker.get("audit", true); d; d = broker.get("audit", true)) keys.push(d.message.routingKey);
    expect(keys).toEqual(["consumer.created", "consumer.deleted"]);
  });

  it("carries the event details as headers", () => {
    const { broker } = setup("4.2", { eventExchange: true });
    queues(broker, ["audit"]);
    broker.bind({ source: EVENT_EXCHANGE, destination: "audit", routingKey: "queue.#" });
    broker.declareQueue({ name: "orders" });
    expect(broker.get("audit", true)?.message.properties.headers).toMatchObject({ name: "orders", vhost: "/" });
  });

  it("does not exist without the plugin", () => {
    const { broker } = setup("4.2");
    expect(broker.exchange(EVENT_EXCHANGE)).toBeUndefined();
  });
});
