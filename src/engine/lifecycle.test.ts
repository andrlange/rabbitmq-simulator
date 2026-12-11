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
