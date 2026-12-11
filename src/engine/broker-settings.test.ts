import { describe, expect, it } from "vitest";
import { ScenarioBuilder } from "./builder";
import { parseScenario } from "./scenario";
import { Simulation } from "./simulation";

describe("scenario broker settings in a run", () => {
  // https://www.rabbitmq.com/docs/alarms
  it("a memory alarm blocks producers until consumers drain the queue", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("tasks");
    const p = b.producerTo("prod", q, { rate: 10, bodySize: 1000 });
    b.consumer("slow", q, { prefetch: 1, processingMs: 300, active: false });
    const s = b.done();
    s.broker.memoryLimit = 5000;
    const sim = new Simulation(s);
    sim.advanceTo(2000);
    let st = sim.state();
    expect(st.broker.alarms).toEqual(["memory"]);
    expect(st.producers[p]?.blocked).toBe(true);
    expect(st.producers[p]?.published).toBe(5);
    expect(sim.traceSince(0).filter((e) => e.type === "publisher-blocked")).toHaveLength(1);

    sim.setConsumerActive(Object.keys(st.consumers)[0]!, true);
    sim.advanceTo(4000);
    st = sim.state();
    expect(sim.traceSince(0).some((e) => e.type === "alarm" && e.params["active"] === false)).toBe(true);
    expect(sim.traceSince(0).some((e) => e.type === "publisher-unblocked")).toBe(true);
    expect(st.producers[p]?.published).toBeGreaterThan(5);
  });

  // https://www.rabbitmq.com/docs/vhosts#limits
  it("refuses connections beyond max-connections", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("tasks");
    const c1 = b.consumer("c1", q);
    const c2 = b.consumer("c2", q);
    const p = b.producerTo("prod", q, { rate: 1 });
    const s = b.done();
    s.broker.maxConnections = 2;
    const sim = new Simulation(s);
    sim.advanceTo(1000);
    const st = sim.state();
    expect(st.consumers[c1]?.active).toBe(true);
    expect(st.consumers[c2]?.active).toBe(true);
    expect(st.producers[p]?.published).toBe(0);
    expect(st.issues.some((i) => i.target === p && i.code === "connection.limit")).toBe(true);
  });

  // https://github.com/rabbitmq/rabbitmq-delayed-message-exchange#usage
  it("the producer delay becomes x-delay on a delayed-message exchange", () => {
    const b = new ScenarioBuilder("4.2");
    const x = b.exchange("later", "x-delayed-message", { delayedType: "fanout" });
    const q = b.queue("q");
    b.bind(x, q);
    b.producer("prod", x, { pattern: "manual", delayMs: 3000 });
    const sim = new Simulation(b.done());
    sim.publishOnce(Object.keys(sim.state().producers)[0]!);
    expect(Object.values(sim.state().broker.delayed)).toEqual([1]);
    sim.advanceTo(2999);
    expect(sim.state().queues[q]?.ready).toBe(0);
    sim.advanceTo(3000);
    expect(sim.state().queues[q]?.ready).toBe(1);
    expect(sim.traceSince(0).map((e) => e.type)).toContain("delayed");
  });

  // https://www.rabbitmq.com/docs/event-exchange
  it("the event exchange reports consumers starting and stopping", () => {
    const b = new ScenarioBuilder("4.2");
    const ev = b.exchange("amq.rabbitmq.event", "topic");
    const audit = b.queue("audit");
    b.bind(ev, audit, "consumer.#");
    const work = b.queue("work");
    const c = b.consumer("worker", work);
    const s = b.done();
    s.broker.eventExchange = true;
    const sim = new Simulation(s);
    expect(sim.state().issues).toEqual([]);
    expect(sim.state().queues[audit]?.ready).toBe(1);
    sim.setConsumerActive(c, false);
    expect(sim.state().queues[audit]?.ready).toBe(2);
    expect(sim.traceSince(0).filter((e) => e.type === "broker-event").map((e) => e.params["name"])).toContain("consumer.deleted");
  });

  it("keeps broker settings through export and import", () => {
    const s = new ScenarioBuilder("4.2").done();
    s.broker = { ...s.broker, maxMessageSize: 1024, memoryLimit: 10, eventExchange: true, interceptors: { timestamp: true, routingNode: false, overwrite: true } };
    const r = parseScenario(JSON.parse(JSON.stringify(s)));
    expect(r.ok && r.scenario.broker).toEqual(s.broker);
  });
});
