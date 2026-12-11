import { describe, expect, it } from "vitest";
import { Broker, type BrokerEvent, type Delivery } from "./broker";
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

describe("routing through the broker", () => {
  // https://www.rabbitmq.com/tutorials/amqp-concepts#exchange-default
  it("default exchange routes by queue name", () => {
    const { broker } = setup();
    broker.declareQueue({ name: "orders" });
    expect(broker.publish("", "orders").queues).toEqual(["orders"]);
    expect(broker.publish("", "missing").queues).toEqual([]);
  });

  it("direct, fanout and topic exchanges", () => {
    const { broker } = setup();
    broker.declareExchange({ name: "d", type: "direct" });
    broker.declareExchange({ name: "f", type: "fanout" });
    broker.declareExchange({ name: "t", type: "topic" });
    for (const q of ["q1", "q2", "q3"]) broker.declareQueue({ name: q });
    broker.bind({ source: "d", destination: "q1", routingKey: "info" });
    broker.bind({ source: "f", destination: "q1", routingKey: "" });
    broker.bind({ source: "f", destination: "q2", routingKey: "ignored" });
    broker.bind({ source: "t", destination: "q3", routingKey: "order.*.created" });
    expect(broker.publish("d", "info").queues).toEqual(["q1"]);
    expect(broker.publish("d", "warn").queues).toEqual([]);
    expect(broker.publish("f", "x").queues).toEqual(["q1", "q2"]);
    expect(broker.publish("t", "order.eu.created").queues).toEqual(["q3"]);
  });

  // https://www.rabbitmq.com/docs/e2e
  it("follows exchange-to-exchange bindings and delivers each queue once", () => {
    const { broker } = setup();
    broker.declareExchange({ name: "a", type: "fanout" });
    broker.declareExchange({ name: "b", type: "fanout" });
    broker.declareQueue({ name: "q" });
    broker.bind({ source: "a", destination: "b", destinationType: "exchange", routingKey: "" });
    broker.bind({ source: "b", destination: "a", destinationType: "exchange", routingKey: "" }); // cycle
    broker.bind({ source: "a", destination: "q", routingKey: "" });
    broker.bind({ source: "b", destination: "q", routingKey: "" });
    expect(broker.publish("a", "").queues).toEqual(["q"]);
    expect(broker.queue("q")!.readyCount).toBe(1);
  });

  // https://www.rabbitmq.com/docs/ae
  it("uses the alternate exchange for unroutable messages", () => {
    const { broker, events } = setup();
    broker.declareExchange({ name: "unrouted", type: "fanout" });
    broker.declareExchange({ name: "main", type: "direct", arguments: { "alternate-exchange": "unrouted" } });
    broker.declareQueue({ name: "lost" });
    broker.bind({ source: "unrouted", destination: "lost", routingKey: "" });
    const out = broker.publish("main", "nobody", {}, { mandatory: true });
    expect(out.queues).toEqual(["lost"]);
    expect(out.returned).toBe(false);
    expect(events.find((e) => e.type === "routed")).toMatchObject({ alternates: ["unrouted"] });
  });

  // https://www.rabbitmq.com/docs/publishers#unroutable
  it("returns unroutable mandatory messages and still confirms them", () => {
    const { broker } = setup();
    broker.declareExchange({ name: "x", type: "direct" });
    expect(broker.publish("x", "k", {}, { mandatory: true })).toMatchObject({ returned: true, confirm: "ack", queues: [] });
    expect(broker.publish("x", "k")).toMatchObject({ returned: false, confirm: "ack" });
  });

  // https://www.rabbitmq.com/docs/sender-selected
  it("routes CC/BCC keys and strips BCC", () => {
    const { broker } = setup();
    broker.declareExchange({ name: "x", type: "direct" });
    for (const q of ["a", "b", "c"]) {
      broker.declareQueue({ name: q });
      broker.bind({ source: "x", destination: q, routingKey: q });
    }
    const out = broker.publish("x", "a", { headers: { CC: ["b"], BCC: ["c"] } });
    expect(out.queues).toEqual(["a", "b", "c"]);
    const d = broker.get("c", true)!;
    expect(d.message.properties.headers).toEqual({ CC: ["b"] });
  });

  it("headers exchange honours x-match and version gating of *-with-x", () => {
    const { broker } = setup("3.9");
    broker.declareExchange({ name: "h", type: "headers" });
    broker.declareQueue({ name: "q" });
    broker.bind({ source: "h", destination: "q", routingKey: "", arguments: { "x-match": "any", a: 1, b: 2 } });
    expect(broker.publish("h", "", { headers: { b: 2 } }).queues).toEqual(["q"]);
    expectAmqpError(
      () => broker.bind({ source: "h", destination: "q", routingKey: "", arguments: { "x-match": "all-with-x" } }),
      ReplyCode.PRECONDITION_FAILED,
    );
    const v310 = setup("3.10").broker;
    v310.declareExchange({ name: "h", type: "headers" });
    v310.declareQueue({ name: "q" });
    expect(() => v310.bind({ source: "h", destination: "q", routingKey: "", arguments: { "x-match": "all-with-x" } })).not.toThrow();
  });

  it("rejects publishing to internal or missing exchanges and reserved names", () => {
    const { broker } = setup();
    broker.declareExchange({ name: "int", type: "fanout", internal: true });
    expectAmqpError(() => broker.publish("int", ""), ReplyCode.ACCESS_REFUSED);
    expectAmqpError(() => broker.publish("nope", ""), ReplyCode.NOT_FOUND);
    expectAmqpError(() => broker.declareQueue({ name: "amq.mine" }), ReplyCode.ACCESS_REFUSED);
    expectAmqpError(() => broker.bind({ source: "", destination: "q", routingKey: "q" }), ReplyCode.ACCESS_REFUSED);
  });

  it("fails on inequivalent redeclaration", () => {
    const { broker } = setup();
    broker.declareQueue({ name: "q", arguments: { "x-max-length": 5 } });
    expect(() => broker.declareQueue({ name: "q", arguments: { "x-max-length": 5 } })).not.toThrow();
    expectAmqpError(() => broker.declareQueue({ name: "q", arguments: { "x-max-length": 6 } }), ReplyCode.PRECONDITION_FAILED);
  });

  it("creates server-named queues deterministically", () => {
    const a = setup().broker.declareQueue().name;
    const b = setup().broker.declareQueue().name;
    expect(a).toMatch(/^amq\.gen-[a-z0-9]{22}$/);
    expect(a).toBe(b);
  });
});

describe("consumers", () => {
  // https://www.rabbitmq.com/docs/consumer-prefetch
  it("respects prefetch and round-robins between consumers", () => {
    const { broker } = setup();
    broker.declareQueue({ name: "work" });
    const got: Record<string, Delivery[]> = { a: [], b: [] };
    broker.consume("work", { consumerTag: "a", prefetch: 2, onDelivery: (d) => got.a!.push(d) });
    broker.consume("work", { consumerTag: "b", prefetch: 1, onDelivery: (d) => got.b!.push(d) });
    for (let i = 0; i < 6; i++) broker.publish("", "work");
    expect(got.a!.length).toBe(2);
    expect(got.b!.length).toBe(1);
    expect(broker.queue("work")!.readyCount).toBe(3);
    broker.ack("b", got.b![0]!.deliveryTag);
    expect(got.b!.length).toBe(2);
    expect(broker.queue("work")!.readyCount).toBe(2);
  });

  it("ack multiple, and errors on unknown delivery tags", () => {
    const { broker } = setup();
    broker.declareQueue({ name: "q" });
    broker.consume("q", { consumerTag: "c", prefetch: 0 });
    for (let i = 0; i < 3; i++) broker.publish("", "q");
    expect(broker.unackedCount("q")).toBe(3);
    broker.ack("c", 2, true);
    expect(broker.unackedCount("q")).toBe(1);
    expectAmqpError(() => broker.ack("c", 2), ReplyCode.PRECONDITION_FAILED);
  });

  // https://www.rabbitmq.com/docs/confirms#consumer-nacks-requeue
  it("requeued messages return to the head and are redelivered", () => {
    const { broker } = setup();
    broker.declareQueue({ name: "q" });
    broker.publish("", "q", { messageId: "first" });
    broker.publish("", "q", { messageId: "second" });
    const d = broker.get("q")!;
    expect(d.message.properties.messageId).toBe("first");
    broker.nack(d.consumerTag, d.deliveryTag, { requeue: true });
    const again = broker.get("q", true)!;
    expect(again.message.properties.messageId).toBe("first");
    expect(again.redelivered).toBe(true);
  });

  it("cancel requeues unacked deliveries in order", () => {
    const { broker } = setup();
    broker.declareQueue({ name: "q" });
    broker.consume("q", { consumerTag: "c" });
    broker.publish("", "q", { messageId: "1" });
    broker.publish("", "q", { messageId: "2" });
    broker.cancel("c");
    expect(broker.get("q", true)!.message.properties.messageId).toBe("1");
    expect(broker.get("q", true)!.message.properties.messageId).toBe("2");
  });
});

describe("queue limits, TTL, priorities", () => {
  // https://www.rabbitmq.com/docs/maxlength
  it("drop-head drops the oldest ready message", () => {
    const { broker, events } = setup();
    broker.declareQueue({ name: "q", arguments: { "x-max-length": 2 } });
    for (const id of ["1", "2", "3"]) broker.publish("", "q", { messageId: id });
    expect(broker.get("q", true)!.message.properties.messageId).toBe("2");
    expect(events.some((e) => e.type === "discarded" && e.reason === "maxlen")).toBe(true);
  });

  it("reject-publish nacks the confirm; reject-publish-dlx also dead-letters", () => {
    const { broker } = setup();
    broker.declareQueue({ name: "dlq" });
    broker.declareQueue({ name: "a", arguments: { "x-max-length": 1, "x-overflow": "reject-publish" } });
    broker.declareQueue({
      name: "b",
      arguments: { "x-max-length": 1, "x-overflow": "reject-publish-dlx", "x-dead-letter-exchange": "", "x-dead-letter-routing-key": "dlq" },
    });
    expect(broker.publish("", "a").confirm).toBe("ack");
    expect(broker.publish("", "a").confirm).toBe("nack");
    expect(broker.queue("a")!.readyCount).toBe(1);
    broker.publish("", "b");
    expect(broker.publish("", "b").confirm).toBe("nack");
    expect(broker.queue("dlq")!.readyCount).toBe(1);
  });

  it("gates x-overflow values by version", () => {
    expect(setup("3.6").broker.declareQueue({ name: "q", arguments: { "x-overflow": "reject-publish" } }).warnings).toEqual([
      { code: "ignored-in-version", argument: "x-overflow" },
    ]);
    expectAmqpError(
      () => setup("3.7").broker.declareQueue({ name: "q", arguments: { "x-overflow": "reject-publish-dlx" } }),
      ReplyCode.PRECONDITION_FAILED,
    );
    expect(setup("3.8").broker.declareQueue({ name: "q", arguments: { "x-overflow": "reject-publish-dlx" } }).warnings).toEqual([]);
  });

  it("warns that x-queue-mode has no effect from 3.12 and that x-queue-type is ignored before 3.8", () => {
    expect(setup("3.12").broker.declareQueue({ name: "q", arguments: { "x-queue-mode": "lazy" } }).warnings[0]!.code).toBe("no-effect-in-version");
    expect(setup("3.11").broker.declareQueue({ name: "q", arguments: { "x-queue-mode": "lazy" } }).warnings).toEqual([]);
    expect(setup("3.7").broker.declareQueue({ name: "q", arguments: { "x-queue-type": "quorum" } }).warnings[0]!.code).toBe("ignored-in-version");
  });

  // https://www.rabbitmq.com/docs/ttl
  it("expires messages at the head after the queue TTL", () => {
    const { broker, advance } = setup();
    broker.declareQueue({ name: "q", arguments: { "x-message-ttl": 1000 } });
    broker.publish("", "q");
    advance(999);
    expect(broker.queue("q")!.readyCount).toBe(1);
    advance(1);
    expect(broker.queue("q")!.readyCount).toBe(0);
  });

  it("per-message TTL only expires at the head (classic queue semantics)", () => {
    const { broker, advance } = setup();
    broker.declareQueue({ name: "q" });
    broker.publish("", "q", { expiration: "10000" });
    broker.publish("", "q", { expiration: "100" });
    advance(500);
    expect(broker.queue("q")!.readyCount).toBe(2);
    advance(10_000);
    expect(broker.queue("q")!.readyCount).toBe(0);
  });

  it("TTL 0 delivers to a waiting consumer, otherwise expires immediately", () => {
    const { broker } = setup();
    broker.declareQueue({ name: "q", arguments: { "x-message-ttl": 0 } });
    broker.publish("", "q");
    expect(broker.queue("q")!.readyCount).toBe(0);
    const got: Delivery[] = [];
    broker.consume("q", { onDelivery: (d) => got.push(d) });
    broker.publish("", "q");
    expect(got.length).toBe(1);
  });

  // https://www.rabbitmq.com/docs/priority
  it("delivers higher priorities first, capped at x-max-priority", () => {
    const { broker } = setup();
    broker.declareQueue({ name: "q", arguments: { "x-max-priority": 5 } });
    broker.publish("", "q", { priority: 1, messageId: "low" });
    broker.publish("", "q", { priority: 200, messageId: "capped" });
    broker.publish("", "q", { priority: 5, messageId: "high" });
    const order = [0, 1, 2].map(() => broker.get("q", true)!.message.properties.messageId);
    expect(order).toEqual(["capped", "high", "low"]);
  });
});

// https://www.rabbitmq.com/docs/dlx
function dlxSetup(version: Version = "4.2") {
  const s = setup(version);
  s.broker.declareExchange({ name: "dlx", type: "fanout" });
  s.broker.declareQueue({ name: "dlq" });
  s.broker.bind({ source: "dlx", destination: "dlq", routingKey: "" });
  s.broker.declareQueue({ name: "work", arguments: { "x-dead-letter-exchange": "dlx" } });
  return s;
}

describe("dead lettering", () => {
  // https://www.rabbitmq.com/docs/dlx

  it("dead-letters rejected messages with x-death and first-death headers", () => {
    const { broker, scheduler } = dlxSetup();
    scheduler.runUntil(5000);
    broker.publish("", "work", { expiration: "60000", headers: { CC: ["other"] } });
    const d = broker.get("work")!;
    broker.nack(d.consumerTag, d.deliveryTag, { requeue: false });
    const dead = broker.get("dlq", true)!.message;
    const headers = dead.properties.headers!;
    expect(dead.properties.expiration).toBeUndefined();
    expect(headers["x-death"]).toEqual([
      { count: 1, reason: "rejected", queue: "work", time: 5000, exchange: "", "routing-keys": ["work", "other"], "original-expiration": "60000" },
    ]);
    expect(headers["x-first-death-reason"]).toBe("rejected");
    expect(headers["x-first-death-queue"]).toBe("work");
  });

  it("omits first-death headers before 3.7", () => {
    const { broker } = dlxSetup("3.6");
    broker.publish("", "work");
    const d = broker.get("work")!;
    broker.reject(d.consumerTag, d.deliveryTag, false);
    expect(broker.get("dlq", true)!.message.properties.headers!["x-first-death-reason"]).toBeUndefined();
  });

  it("drops automatic dead-letter cycles but allows cycles that include a rejection", () => {
    const { broker, advance, events } = setup();
    // expired messages from q go back to q: cycle without rejection -> dropped
    broker.declareQueue({ name: "q", arguments: { "x-message-ttl": 10, "x-dead-letter-exchange": "", "x-dead-letter-routing-key": "q" } });
    broker.publish("", "q");
    advance(20);
    expect(broker.queue("q")!.readyCount).toBe(0);
    expect(events.some((e) => e.type === "discarded" && e.reason === "dead-letter-cycle")).toBe(true);
  });

  it("retry loop: reject -> wait queue with TTL -> back to work, counting x-death", () => {
    const { broker, advance } = setup();
    broker.declareQueue({ name: "work", arguments: { "x-dead-letter-exchange": "", "x-dead-letter-routing-key": "wait" } });
    broker.declareQueue({ name: "wait", arguments: { "x-message-ttl": 1000, "x-dead-letter-exchange": "", "x-dead-letter-routing-key": "work" } });
    broker.publish("", "work");
    for (let attempt = 0; attempt < 2; attempt++) {
      const d = broker.get("work")!;
      broker.nack(d.consumerTag, d.deliveryTag, { requeue: false });
      expect(broker.queue("wait")!.readyCount).toBe(1);
      advance(1000);
    }
    expect(broker.get("work", true)!.message.properties.headers!["x-death"]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ queue: "work", reason: "rejected", count: 2 }),
        expect.objectContaining({ queue: "wait", reason: "expired", count: 2 }),
      ]),
    );
  });

  it("discards when no dead-letter exchange is configured or it does not exist", () => {
    const { broker, events } = setup();
    broker.declareQueue({ name: "q", arguments: { "x-dead-letter-exchange": "missing" } });
    broker.publish("", "q");
    const d = broker.get("q")!;
    broker.nack(d.consumerTag, d.deliveryTag, { requeue: false });
    expect(events.at(-1)).toMatchObject({ type: "discarded", reason: "rejected" });
  });
});
