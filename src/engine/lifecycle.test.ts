import { describe, expect, it } from "vitest";
import { Broker, type BrokerEvent } from "./broker";
import { ScenarioBuilder } from "./builder";
import { Simulation } from "./simulation";
import { AmqpError, ReplyCode } from "./model";
import { Rng } from "./rng";
import { Scheduler } from "./scheduler";

function broker(): { b: Broker & { advance: (ms: number) => void }; events: BrokerEvent[] } {
  const scheduler = new Scheduler();
  const raw = new Broker({ version: "4.2", clock: () => scheduler.now, rng: new Rng(1) });
  const events: BrokerEvent[] = [];
  raw.subscribe((e) => events.push(e));
  const b = Object.assign(raw, {
    advance: (ms: number): void => {
      scheduler.runUntil(scheduler.now + ms);
      raw.tick();
    },
  });
  return { b, events };
}

const code = (fn: () => unknown): number | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof AmqpError ? e.code : -1;
  }
};

// https://www.rabbitmq.com/docs/ttl#queue-ttl
describe("x-expires", () => {
  it("deletes a queue unused for the period, with its messages", () => {
    const { b, events } = broker();
    b.declareQueue({ name: "tmp", arguments: { "x-expires": 1000 } });
    b.publish("", "tmp", {});
    b.advance(999);
    expect(b.queue("tmp")).toBeDefined();
    b.advance(1);
    expect(b.queue("tmp")).toBeUndefined();
    expect(events.find((e) => e.type === "queue-deleted")).toMatchObject({ queue: "tmp", reason: "expired", messages: 1 });
  });

  it("does not expire while a consumer exists, and counts from the last use", () => {
    const { b } = broker();
    b.declareQueue({ name: "tmp", arguments: { "x-expires": 1000 } });
    const tag = b.consume("tmp", { autoAck: true });
    b.advance(5000);
    expect(b.queue("tmp")).toBeDefined();
    b.cancel(tag);
    b.advance(600);
    b.get("tmp");
    b.advance(600);
    expect(b.queue("tmp")).toBeDefined();
    b.advance(400);
    expect(b.queue("tmp")).toBeUndefined();
  });

  it("must be a positive integer", () => {
    const { b } = broker();
    expect(code(() => b.declareQueue({ name: "a", arguments: { "x-expires": 0 } }))).toBe(ReplyCode.PRECONDITION_FAILED);
    expect(code(() => b.declareQueue({ name: "b", arguments: { "x-expires": "1s" } }))).toBe(ReplyCode.PRECONDITION_FAILED);
  });

  it("applies to quorum queues as well", () => {
    const { b } = broker();
    b.declareQueue({ name: "q", arguments: { "x-queue-type": "quorum", "x-expires": 100 } });
    b.advance(100);
    expect(b.queue("q")).toBeUndefined();
  });
});

// https://www.rabbitmq.com/docs/queues#properties
describe("auto-delete", () => {
  it("deletes the queue when its last consumer is cancelled", () => {
    const { b, events } = broker();
    b.declareQueue({ name: "ad", autoDelete: true });
    const t1 = b.consume("ad", {});
    const t2 = b.consume("ad", {});
    b.cancel(t1);
    expect(b.queue("ad")).toBeDefined();
    b.cancel(t2);
    expect(b.queue("ad")).toBeUndefined();
    expect(events.find((e) => e.type === "queue-deleted")).toMatchObject({ reason: "auto-delete" });
  });

  it("stays until it had a consumer", () => {
    const { b } = broker();
    b.declareQueue({ name: "ad", autoDelete: true });
    b.advance(60000);
    expect(b.queue("ad")).toBeDefined();
  });

  it("is refused for quorum queues", () => {
    const { b } = broker();
    expect(code(() => b.declareQueue({ name: "q", autoDelete: true, arguments: { "x-queue-type": "quorum" } }))).toBe(ReplyCode.PRECONDITION_FAILED);
  });
});

// https://www.rabbitmq.com/docs/queues#exclusive-queues
describe("exclusive queues", () => {
  it("belong to the declaring connection", () => {
    const { b } = broker();
    b.declareQueue({ name: "ex", exclusive: true }, "conn-a");
    expect(code(() => b.consume("ex", { connection: "conn-b" }))).toBe(ReplyCode.RESOURCE_LOCKED);
    expect(code(() => b.get("ex", false, "conn-b"))).toBe(ReplyCode.RESOURCE_LOCKED);
    expect(code(() => b.declareQueue({ name: "ex", exclusive: true }, "conn-b"))).toBe(ReplyCode.RESOURCE_LOCKED);
    expect(code(() => b.consume("ex", { connection: "conn-a" }))).toBeNull();
  });

  it("accept publishes from any connection and disappear with their connection", () => {
    const { b, events } = broker();
    b.declareQueue({ name: "ex", exclusive: true }, "conn-a");
    b.publish("", "ex", {});
    expect(b.queue("ex")?.readyCount).toBe(1);
    b.closeConnection("conn-a");
    expect(b.queue("ex")).toBeUndefined();
    expect(events.find((e) => e.type === "queue-deleted")).toMatchObject({ reason: "exclusive-owner-closed", messages: 1 });
  });
});

// https://www.rabbitmq.com/docs/consumers#exclusivity
describe("exclusive consumers", () => {
  it("refuse other consumers while they exist", () => {
    const { b } = broker();
    b.declareQueue({ name: "q" });
    const tag = b.consume("q", { exclusive: true });
    expect(code(() => b.consume("q", {}))).toBe(ReplyCode.ACCESS_REFUSED);
    b.cancel(tag);
    expect(code(() => b.consume("q", {}))).toBeNull();
  });

  it("cannot join a queue that already has consumers", () => {
    const { b } = broker();
    b.declareQueue({ name: "q" });
    b.consume("q", {});
    expect(code(() => b.consume("q", { exclusive: true }))).toBe(ReplyCode.ACCESS_REFUSED);
  });
});

describe("queue lifecycle in the simulation", () => {
  it("deletes an auto-delete queue when its consumer stops and declares it again on restart", () => {
    const b = new ScenarioBuilder("4.2");
    const x = b.exchange("events", "fanout");
    const q = b.queue("", { autoDelete: true, durable: false });
    b.bind(x, q);
    b.producer("p", x, { rate: 10 });
    const c = b.consumer("c", q, { processingMs: 10 });
    const sim = new Simulation(b.done());
    sim.advanceTo(1000);
    sim.setConsumerActive(c, false);
    sim.advanceTo(1100);
    expect(sim.state().deletedQueues[q]).toBe("auto-delete");
    expect(sim.state().queues[q]).toBeUndefined();
    sim.setConsumerActive(c, true);
    sim.advanceTo(2500);
    const st = sim.state();
    expect(st.deletedQueues[q]).toBeUndefined();
    expect(st.consumers[c]?.acked).toBeGreaterThan(15);
    expect(sim.traceSince(0).some((t) => t.type === "queue-redeclared")).toBe(true);
  });

  it("locks an exclusive queue to its first consumer's connection", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("private", { exclusive: true, durable: false });
    const first = b.consumer("owner", q);
    const second = b.consumer("intruder", q);
    const sim = new Simulation(b.done());
    sim.advanceTo(10);
    expect(sim.state().consumers[first]?.active).toBe(true);
    expect(sim.state().consumers[second]?.active).toBe(false);
    expect(sim.state().issues.some((i) => i.target === second && i.code === "amqp")).toBe(true);
    sim.setConsumerActive(first, false);
    expect(sim.state().deletedQueues[q]).toBe("exclusive-owner-closed");
  });

  it("expires an unused queue (x-expires)", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("idle", { expires: 2000 });
    b.producerTo("p", q, { rate: 1, limit: 1 });
    const sim = new Simulation(b.done());
    sim.advanceTo(1999);
    expect(sim.state().queues[q]?.ready).toBe(1);
    sim.advanceTo(2001);
    expect(sim.state().deletedQueues[q]).toBe("expired");
  });

  it("refuses a second consumer next to an exclusive consumer", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("jobs");
    b.consumer("solo", q, { exclusive: true });
    const other = b.consumer("other", q);
    const sim = new Simulation(b.done());
    sim.advanceTo(10);
    expect(sim.state().consumers[other]?.active).toBe(false);
  });
});

// https://www.rabbitmq.com/docs/semantics#tx
describe("transactions", () => {
  it("hold messages until tx.commit", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("orders");
    b.producerTo("p", q, { rate: 10, txSize: 5, limit: 12 });
    const sim = new Simulation(b.done());
    sim.advanceTo(350);
    expect(sim.state().queues[q]?.ready).toBe(0);
    sim.advanceTo(450);
    expect(sim.state().queues[q]?.ready).toBe(5);
    sim.advanceTo(2000);
    // The last, partial transaction is committed when the producer stops.
    expect(sim.state().queues[q]?.ready).toBe(12);
    expect(sim.traceSince(0).filter((e) => e.type === "tx-committed")).toHaveLength(3);
  });

  it("drop rolled back messages and turn off confirms", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("orders");
    const p = b.producerTo("p", q, { rate: 100, txSize: 2, txRollback: 1, limit: 10, confirms: true });
    const sim = new Simulation(b.done());
    sim.advanceTo(1000);
    expect(sim.state().queues[q]?.ready).toBe(0);
    expect(sim.state().producers[p]?.published).toBe(0);
    expect(sim.traceSince(0).filter((e) => e.type === "tx-rolled-back")).toHaveLength(5);
  });

  it("refuses global QoS on quorum queues", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("qq", { type: "quorum" });
    const c = b.consumer("c", q, { globalQos: true });
    const sim = new Simulation(b.done());
    expect(sim.state().consumers[c]?.active).toBe(false);
    expect(sim.state().issues.some((i) => i.target === c && i.code === "amqp")).toBe(true);
  });

  it("warns that global QoS is deprecated from 3.13", () => {
    const b = new ScenarioBuilder("3.13");
    const q = b.queue("cq");
    const c = b.consumer("c", q, { globalQos: true });
    const sim = new Simulation(b.done());
    expect(sim.state().consumers[c]?.active).toBe(true);
    expect(sim.state().issues.some((i) => i.target === c && i.code === "consumer.globalQosDeprecated")).toBe(true);
  });
});

function deferSetup(version: "4.3" | "4.4" = "4.4", type: "quorum" | "classic" = "quorum") {
  const scheduler = new Scheduler();
  const b = new Broker({ version, clock: () => scheduler.now, rng: new Rng(1) });
  const events: BrokerEvent[] = [];
  b.subscribe((e) => events.push(e));
  b.declareQueue({ name: "q", arguments: type === "quorum" ? { "x-queue-type": "quorum" } : {} });
  const advance = (ms: number): void => {
    scheduler.runUntil(scheduler.now + ms);
    b.tick();
  };
  return { b, events, advance };
}

// https://www.rabbitmq.com/docs/quorum-queues#deferred-messages
describe("deferred messages (quorum queues 4.4)", () => {
  it("hold a deferred message back until it is claimed, then deliver it first", () => {
    const { b, events } = deferSetup();
    for (const id of ["a", "b", "c"]) b.publish("", "q", { messageId: id });
    const got: string[] = [];
    let tag = "";
    tag = b.consume("q", { prefetch: 1, onDelivery: (d) => got.push(d.message.properties.messageId ?? "") });
    expect(b.defer(tag, 1, "a", 10000)).toBe(true);
    expect(b.queue("q")?.deferredCount).toBe(1);
    expect(got).toEqual(["a", "b"]);
    expect(b.claimDeferred(tag, ["a"])).toBe(1);
    b.ack(tag, 2);
    expect(got).toEqual(["a", "b", "a"]);
    expect(events.some((e) => e.type === "deferral-claimed")).toBe(true);
  });

  it("make an unclaimed message available to every consumer at the deadline", () => {
    const { b, events, advance } = deferSetup();
    b.publish("", "q", { messageId: "a" });
    const tag = b.consume("q", { prefetch: 1 });
    b.defer(tag, 1, "a", 5000);
    advance(4999);
    expect(b.queue("q")?.readyCount).toBe(0);
    advance(1);
    expect(events.find((e) => e.type === "deferral-expired")).toMatchObject({ token: "a" });
    expect(b.unackedCount("q")).toBe(1);
  });

  it("count toward the queue length", () => {
    const { b } = deferSetup();
    b.publish("", "q", {});
    const tag = b.consume("q", { prefetch: 1 });
    b.defer(tag, 1, "x", 5000);
    expect(b.queue("q")?.totalCount).toBe(1);
  });

  it("are a plain modified outcome before 4.4 and on classic queues", () => {
    for (const [v, type] of [["4.3", "quorum"], ["4.4", "classic"]] as const) {
      const { b } = deferSetup(v, type);
      b.publish("", "q", {});
      const tag = b.consume("q", { prefetch: 1 });
      expect(b.defer(tag, 1, "x", 5000)).toBe(false);
      expect(b.queue("q")?.deferredCount).toBe(0);
    }
  });
});

describe("deferred messages in the simulation", () => {
  it("are claimed by the deferring AMQP 1.0 consumer", () => {
    const b = new ScenarioBuilder("4.4");
    const q = b.queue("payments", { type: "quorum" });
    b.producerTo("shop", q, { rate: 1, limit: 3 });
    b.consumer("worker", q, { protocol: "amqp10", failureRate: 1, onFailure: "defer", deferMs: 10000, claimAfterMs: 2000, prefetch: 1, processingMs: 100 });
    const sim = new Simulation(b.done());
    sim.advanceTo(4000);
    const trace = sim.traceSince(0);
    expect(trace.some((e) => e.type === "deferred")).toBe(true);
    expect(trace.some((e) => e.type === "deferral-claimed")).toBe(true);
    expect(trace.some((e) => e.type === "deferral-expired")).toBe(false);
  });
});

// https://github.com/rabbitmq/rabbitmq-server/tree/main/deps/rabbitmq_recent_history_exchange
describe("recent history exchange", () => {
  it("routes like fanout and gives a newly bound queue the last messages", () => {
    const { b, events } = broker();
    b.declareExchange({ name: "chat", type: "x-recent-history", arguments: { "x-recent-history-length": 3 } });
    b.declareQueue({ name: "early" });
    b.bind({ source: "chat", destination: "early", routingKey: "ignored" });
    for (let i = 1; i <= 5; i++) b.publish("chat", "any", { messageId: `m${i}` });
    expect(b.queue("early")?.readyCount).toBe(5);
    b.declareQueue({ name: "late" });
    b.bind({ source: "chat", destination: "late", routingKey: "" });
    expect(b.queue("late")?.list(10).map((qm) => qm.message.properties.messageId)).toEqual(["m3", "m4", "m5"]);
    expect(events.find((e) => e.type === "history-replayed")).toMatchObject({ exchange: "chat", queue: "late", count: 3 });
  });

  it("keeps 20 by default and skips x-recent-history-no-store", () => {
    const { b } = broker();
    b.declareExchange({ name: "h", type: "x-recent-history" });
    for (let i = 0; i < 25; i++) b.publish("h", "", { headers: { "x-recent-history-no-store": i === 24 } });
    expect(b.historyOf("h")).toHaveLength(20);
    expect(b.historyOf("h").at(-1)?.properties.headers?.["x-recent-history-no-store"]).toBe(false);
  });

  it("replays the history to a temporary queue declared when its consumer starts", () => {
    const sb = new ScenarioBuilder("4.2");
    const x = sb.exchange("room", "x-recent-history", { historyLength: 5 });
    sb.producer("speaker", x, { rate: 2 });
    const q = sb.queue("", { exclusive: true, autoDelete: true, durable: false });
    sb.bind(x, q);
    const c = sb.consumer("late-listener", q, { active: false, processingMs: 10 });
    const sim = new Simulation(sb.done());
    sim.advanceTo(4000);
    expect(sim.state().deletedQueues[q]).toBe("not-declared");
    expect(sim.state().issues.filter((i) => i.target !== c)).toEqual([]);
    sim.setConsumerActive(c, true);
    sim.advanceTo(4200);
    expect(sim.traceSince(0).find((e) => e.type === "history-replayed")?.params["count"]).toBe(5);
    expect(sim.state().consumers[c]?.delivered).toBeGreaterThanOrEqual(5);
  });
});

describe("redeclaring in a cluster", () => {
  it("places only the redeclared queue and keeps the other leaders", () => {
    const sb = new ScenarioBuilder("4.2");
    const qq = sb.queue("orders", { type: "quorum" });
    const tmp = sb.queue("tmp", { autoDelete: true, durable: false });
    const c = sb.consumer("c", tmp);
    sb.consumer("o", qq);
    sb.cluster(["a", "b", "c"]);
    const sim = new Simulation(sb.done());
    sim.advanceTo(100);
    sim.clusterAction("stop", "n1");
    sim.advanceTo(5000);
    const before = sim.state().cluster?.replicas.find((r) => r.queueId === qq);
    sim.setConsumerActive(c, false);
    sim.setConsumerActive(c, true);
    const after = sim.state().cluster?.replicas.find((r) => r.queueId === qq);
    expect(after?.leader).toBe(before?.leader);
    expect(after?.term).toBe(before?.term);
  });
});

function mqttScenario(version: "3.12" | "4.2", consumer: Partial<Parameters<ScenarioBuilder["consumer"]>[2]>) {
  const b = new ScenarioBuilder(version);
  const x = b.exchange("amq.topic", "topic");
  b.producer("sensor", x, { protocol: version === "4.2" ? "mqtt5" : "mqtt311", routingKeys: ["home/temp"], rate: 2 });
  const c = b.consumer("dash", null, { protocol: version === "4.2" ? "mqtt5" : "mqtt311", subscribeTo: x, topicFilters: ["home/#"], ...consumer });
  return { sim: new Simulation(b.done()), c };
}

// https://www.rabbitmq.com/docs/mqtt
describe("MQTT sessions and transports", () => {
  it("subscribes again after a QoS 0 subscription queue went away with its client", () => {
    const { sim, c } = mqttScenario("4.2", { mqttQos: 0, processingMs: 10 });
    sim.advanceTo(1000);
    sim.setConsumerActive(c, false);
    sim.setConsumerActive(c, true);
    sim.advanceTo(3000);
    expect(sim.state().issues.filter((i) => i.target === c)).toEqual([]);
    expect(sim.state().consumers[c]?.active).toBe(true);
  });

  it("turns the MQTT 5 session expiry into x-expires on the subscription queue", () => {
    const { sim, c } = mqttScenario("4.2", { sessionExpirySec: 5, processingMs: 10 });
    sim.advanceTo(1000);
    sim.setConsumerActive(c, false);
    sim.advanceTo(7000);
    expect(sim.traceSince(0).some((e) => e.type === "queue-deleted" && e.params["reason"] === "expired")).toBe(true);
  });

  it("refuses shared subscriptions", () => {
    const { sim, c } = mqttScenario("4.2", { topicFilters: ["$share/g/home/#"] });
    expect(sim.state().issues.some((i) => i.target === c && i.code === "protocol.mqttSharedUnsupported")).toBe(true);
  });

  it("needs the Web-MQTT plugin for MQTT over WebSocket", () => {
    const b = new ScenarioBuilder("3.5");
    const x = b.exchange("amq.topic", "topic");
    const p = b.producer("browser", x, { protocol: "mqtt311", webSocket: true });
    const sim = new Simulation(b.done());
    expect(sim.state().issues.some((i) => i.target === p && i.code === "protocol.unavailable")).toBe(true);
  });
});
