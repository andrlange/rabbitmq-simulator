import { describe, expect, it } from "vitest";
import { ScenarioBuilder } from "./builder";
import { DEFAULT_EXCHANGE_ID } from "./scenario";
import { Simulation, edgeIds } from "./simulation";

function randomScenario() {
  const b = new ScenarioBuilder("4.4", "", 42);
  const q = b.queue("tasks");
  b.producerTo("prod", q, { rate: 20, pattern: "poisson" });
  b.consumer("w1", q, { processingMs: 80, processing: "exponential", failureRate: 0.2 });
  b.consumer("w2", q, { processingMs: 120, processing: "exponential" });
  return b.done();
}

function traceOf5s(): string {
  const sim = new Simulation(randomScenario());
  sim.advanceTo(5000);
  return JSON.stringify(sim.traceSince(0));
}

describe("Simulation", () => {
  it("publishes at a constant rate and consumers ack after processing", () => {
    const b = new ScenarioBuilder("4.4");
    const q = b.queue("tasks");
    const p = b.producerTo("prod", q, { rate: 10 });
    const c = b.consumer("worker", q, { prefetch: 1, processingMs: 50 });
    const sim = new Simulation(b.done());
    sim.advanceTo(1000);
    const st = sim.state();
    // t = 0, 100, ..., 1000 => 11 messages
    expect(st.producers[p]?.published).toBe(11);
    expect(st.consumers[c]?.acked).toBe(10);
    expect(st.queues[q]?.ready).toBe(0);
    expect(st.issues).toEqual([]);
  });

  it("is deterministic for the same scenario and seed", () => {
    expect(traceOf5s()).toBe(traceOf5s());
  });

  it("limits unacked deliveries by prefetch", () => {
    const b = new ScenarioBuilder("4.4");
    const q = b.queue("q");
    b.producerTo("p", q, { pattern: "burst", burstSize: 10, burstIntervalMs: 100000 });
    const c = b.consumer("c", q, { prefetch: 3, processingMs: 1000 });
    const sim = new Simulation(b.done());
    sim.advanceTo(10);
    expect(sim.state().consumers[c]?.unacked).toBe(3);
    expect(sim.state().queues[q]?.ready).toBe(7);
  });

  it("auto-ack consumers buffer deliveries in the client and lose them when cancelled", () => {
    const b = new ScenarioBuilder("4.4");
    const q = b.queue("q");
    b.producerTo("p", q, { pattern: "burst", burstSize: 5, burstIntervalMs: 100000 });
    const c = b.consumer("c", q, { autoAck: true, processingMs: 1000 });
    const sim = new Simulation(b.done());
    sim.advanceTo(10);
    expect(sim.state().queues[q]?.ready).toBe(0);
    expect(sim.state().consumers[c]?.buffered).toBe(4);
    sim.setConsumerActive(c, false);
    const dropped = sim.traceSince(0).find((e) => e.type === "client-dropped");
    expect(dropped?.params["count"]).toBe(5);
  });

  it("expires messages through scheduled TTL events and dead-letters them", () => {
    const b = new ScenarioBuilder("4.4");
    const dlx = b.exchange("dlx", "fanout");
    const q = b.queue("short", { messageTtl: 1000, deadLetterExchange: dlx });
    const dead = b.queue("dead");
    b.bind(dlx, dead);
    b.producerTo("p", q, { limit: 3, rate: 10 });
    const sim = new Simulation(b.done());
    sim.advanceTo(999);
    expect(sim.state().queues[q]?.ready).toBe(3);
    sim.advanceTo(1300);
    expect(sim.state().queues[q]?.ready).toBe(0);
    expect(sim.state().queues[dead]?.ready).toBe(3);
    expect(sim.state().queues[q]?.deadLettered).toBe(3);
  });

  it("retries rejected messages through a TTL wait queue", () => {
    const b = new ScenarioBuilder("4.4", "", 3);
    const work = b.exchange("work", "direct");
    const retry = b.exchange("retry", "direct");
    const q = b.queue("work.q", { deadLetterExchange: retry });
    const wait = b.queue("retry.wait", { messageTtl: 500, deadLetterExchange: work });
    b.bind(work, q, "task");
    b.bind(retry, wait, "task");
    b.producer("p", work, { routingKeys: ["task"], limit: 1 });
    b.consumer("c", q, { processingMs: 10, failureRate: 1, onFailure: "reject" });
    const sim = new Simulation(b.done());
    sim.advanceTo(2000);
    const deaths = sim.traceSince(0).filter((e) => e.type === "dead-lettered");
    // rejected -> expired -> rejected -> expired ... the loop continues because of the rejections
    expect(deaths.length).toBeGreaterThanOrEqual(6);
    expect(sim.state().issues).toEqual([]);
  });

  it("emits pulses along producer, binding and consumer edges", () => {
    const b = new ScenarioBuilder("4.4");
    const x = b.exchange("x", "direct");
    const q = b.queue("q");
    const bind = b.bind(x, q, "k");
    const p = b.producer("p", x, { routingKeys: ["k"], limit: 1 });
    const c = b.consumer("c", q);
    const sim = new Simulation(b.done());
    sim.advanceTo(1);
    const edges = sim.drain(0).pulses.map((pl) => pl.edge);
    expect(edges).toEqual([edgeIds.producer(p), edgeIds.binding(bind), edgeIds.consumer(c)]);
    expect(sim.state().bindings[bind]).toBe(1);
  });

  it("pulses the direct producer edge for the default exchange", () => {
    const b = new ScenarioBuilder("4.4");
    const q = b.queue("q");
    const p = b.producer("p", DEFAULT_EXCHANGE_ID, { routingKeys: ["q"], limit: 1 });
    const sim = new Simulation(b.done());
    sim.advanceTo(1);
    expect(sim.drain(0).pulses.map((pl) => pl.edge)).toEqual([edgeIds.producerDirect(p, q)]);
  });

  it("reports declaration problems as issues instead of failing", () => {
    const b = new ScenarioBuilder("3.6");
    const q = b.queue("q", { overflow: "reject-publish" });
    b.queue("q");
    const x = b.exchange("", "direct");
    const sim = new Simulation(b.done());
    expect(sim.issues.map((i) => [i.target, i.code])).toEqual([
      [x, "name.empty"],
      [q, "declare.ignored-in-version"],
      ["q2", "name.duplicate"],
    ]);
  });

  it("stops a producer whose channel is closed by an error", () => {
    const b = new ScenarioBuilder("4.4");
    const x = b.exchange("internal-x", "fanout", { internal: true });
    const p = b.producer("p", x, { rate: 10 });
    const sim = new Simulation(b.done());
    sim.advanceTo(1000);
    expect(sim.state().producers[p]?.stopped).toBe(true);
    expect(sim.issues.find((i) => i.target === p)?.params["reply"]).toBe(403);
  });

  it("publishes once on demand for manual producers", () => {
    const b = new ScenarioBuilder("4.4");
    const q = b.queue("q");
    const p = b.producerTo("p", q, { pattern: "manual" });
    const sim = new Simulation(b.done());
    sim.advanceTo(5000);
    expect(sim.state().queues[q]?.ready).toBe(0);
    sim.publishOnce(p);
    expect(sim.state().queues[q]?.ready).toBe(1);
  });

  it("respects the event budget when advancing", () => {
    const b = new ScenarioBuilder("4.4");
    const q = b.queue("q");
    b.producerTo("p", q, { rate: 1000 });
    const sim = new Simulation(b.done());
    expect(sim.advanceTo(10000, 50)).toBe(false);
    expect(sim.now).toBeLessThan(10000);
  });
});

describe("animation stages", () => {
  it("orders the hops of one message: publish, binding, delivery", () => {
    const b = new ScenarioBuilder("4.4");
    const x = b.exchange("jobs", "fanout");
    const q1 = b.queue("a");
    const q2 = b.queue("b");
    b.bind(x, q1);
    b.bind(x, q2);
    const prod = b.producer("prod", x, { pattern: "manual" });
    b.consumer("c1", q1);
    b.consumer("c2", q2);
    const sim = new Simulation(b.done());
    sim.advanceTo(10);
    sim.drain(0);
    sim.publishOnce(prod);
    const pulses = sim.drain(0).pulses.filter((p) => p.message !== null);
    const stages = pulses.map((p) => [p.edge.split(":")[0], p.stage]);
    // producer edge first, both bindings together, then both deliveries
    expect(stages).toEqual([["p", 0], ["b", 1], ["b", 1], ["c", 2], ["c", 2]]);
  });
});
