import { describe, expect, it } from "vitest";
import { ScenarioBuilder } from "./builder";
import { parseScenario } from "./scenario";
import { Simulation } from "./simulation";

const firstId = (o: Record<string, unknown>): string => Object.keys(o)[0] ?? "";

describe("shovels", () => {
  // https://www.rabbitmq.com/docs/shovel
  it("move messages from a queue to an exchange and mark them x-shovelled", () => {
    const b = new ScenarioBuilder("4.2");
    const src = b.queue("outbox");
    const x = b.exchange("archive", "fanout");
    const dst = b.queue("archived");
    b.bind(x, dst);
    b.producerTo("app", src, { pattern: "manual" });
    const l = b.link("shovel", src, x, { latencyMs: 10 });
    const sim = new Simulation(b.done());
    sim.publishOnce(firstId(sim.state().producers));
    sim.advanceTo(100);
    const st = sim.state();
    expect(st.queues[src]?.ready).toBe(0);
    expect(st.queues[dst]?.ready).toBe(1);
    expect(st.links[l]?.transferred).toBe(1);
    const m = st.queues[dst]?.messages[0];
    expect(Array.isArray(m?.properties.headers?.["x-shovelled"])).toBe(true);
  });

  it("can publish straight into a queue and stop after N messages", () => {
    const b = new ScenarioBuilder("4.2");
    const src = b.queue("old");
    const dst = b.queue("new");
    b.producerTo("app", src, { pattern: "burst", burstSize: 5, burstIntervalMs: 100000 });
    const l = b.link("shovel", src, dst, { deleteAfter: 3, latencyMs: 1 });
    const sim = new Simulation(b.done());
    sim.advanceTo(1000);
    const st = sim.state();
    expect(st.queues[dst]?.ready).toBe(3);
    expect(st.queues[src]?.ready).toBe(2);
    expect(st.links[l]?.done).toBe(true);
    expect(sim.traceSince(0).some((e) => e.type === "link-done")).toBe(true);
  });

  it("does not exist before the plugin is available", () => {
    const b = new ScenarioBuilder("3.5");
    const src = b.queue("a");
    const dst = b.queue("b");
    b.link("shovel", src, dst);
    expect(new Simulation(b.done()).state().issues).toEqual([]);
  });
});

describe("federation", () => {
  // https://www.rabbitmq.com/docs/federated-exchanges
  it("copies what the upstream exchange routes to the downstream exchange's bindings", () => {
    const b = new ScenarioBuilder("4.2");
    const up = b.exchange("orders-eu", "topic");
    const down = b.exchange("orders-us", "topic");
    const q = b.queue("us-billing");
    b.bind(down, q, "order.*");
    b.producer("shop", up, { routingKeys: ["order.created"], pattern: "manual" });
    const l = b.link("federation-exchange", up, down);
    const sim = new Simulation(b.done());
    sim.publishOnce(firstId(sim.state().producers));
    sim.advanceTo(200);
    const st = sim.state();
    expect(st.queues[q]?.ready).toBe(1);
    expect(st.links[l]?.transferred).toBe(1);
    const h = st.queues[q]?.messages[0]?.properties.headers?.["x-received-from"];
    expect(Array.isArray(h) && h.length === 1).toBe(true);
  });

  it("forwards nothing when no binding downstream wants the key", () => {
    const b = new ScenarioBuilder("4.2");
    const up = b.exchange("up", "direct");
    const down = b.exchange("down", "direct");
    const q = b.queue("q");
    b.bind(down, q, "wanted");
    b.producer("shop", up, { routingKeys: ["other"], pattern: "manual" });
    const l = b.link("federation-exchange", up, down);
    const sim = new Simulation(b.done());
    sim.publishOnce(firstId(sim.state().producers));
    sim.advanceTo(200);
    expect(sim.state().links[l]?.transferred).toBe(0);
  });

  it("max-hops stops messages that already crossed a link", () => {
    const b = new ScenarioBuilder("4.2");
    const a = b.exchange("a", "fanout");
    const c = b.exchange("c", "fanout");
    const d = b.exchange("d", "fanout");
    const q = b.queue("q");
    b.bind(c, q);
    b.bind(d, q);
    b.producer("shop", a, { pattern: "manual" });
    b.link("federation-exchange", a, c);
    // c → d would be a second hop; with max-hops 1 the message stops at c.
    const second = b.link("federation-exchange", c, d, { maxHops: 1 });
    const sim = new Simulation(b.done());
    sim.publishOnce(firstId(sim.state().producers));
    sim.advanceTo(500);
    expect(sim.state().queues[q]?.ready).toBe(1);
    expect(sim.state().links[second]?.transferred).toBe(0);
    expect(sim.traceSince(0).some((e) => e.type === "link-dropped")).toBe(true);
  });

  // https://www.rabbitmq.com/docs/federated-queues
  it("a federated queue fetches from upstream only while it has consumers", () => {
    const b = new ScenarioBuilder("4.2");
    const up = b.queue("jobs-eu");
    const down = b.queue("jobs-us");
    b.producerTo("app", up, { pattern: "burst", burstSize: 4, burstIntervalMs: 100000 });
    const c = b.consumer("worker", down, { active: false, processingMs: 5 });
    b.link("federation-queue", up, down, { latencyMs: 1 });
    const sim = new Simulation(b.done());
    sim.advanceTo(500);
    expect(sim.state().queues[up]?.ready).toBe(4);
    sim.setConsumerActive(c, true);
    sim.advanceTo(1500);
    expect(sim.state().queues[up]?.ready).toBe(0);
    expect(sim.state().consumers[c]?.acked).toBe(4);
  });

  it("links survive a scenario round trip", () => {
    const b = new ScenarioBuilder("4.2");
    const a = b.queue("a");
    const x = b.exchange("x", "direct");
    b.link("shovel", a, x, { routingKey: "k", ackMode: "on-publish", deleteAfter: 5 });
    const s = b.done();
    const r = parseScenario(JSON.parse(JSON.stringify(s)));
    expect(r.ok && r.scenario.links).toEqual(s.links);
  });
});

describe("links in definitions.json", () => {
  // https://www.rabbitmq.com/docs/definitions
  it("export shovels as parameters and federation as upstream plus policy, and import them back", async () => {
    const { toDefinitions, fromDefinitions } = await import("./definitions");
    const b = new ScenarioBuilder("4.2");
    const out = b.queue("out.box");
    const x = b.exchange("archive", "fanout");
    const up = b.exchange("orders-eu", "topic");
    const down = b.exchange("orders-us", "topic");
    const qa = b.queue("jobs-eu");
    const qb = b.queue("jobs-us");
    b.link("shovel", out, x, { name: "archiver", routingKey: "k", deleteAfter: 10, ackMode: "on-publish" });
    b.link("federation-exchange", up, down, { name: "eu", maxHops: 2 });
    b.link("federation-queue", qa, qb, { name: "eu-jobs" });
    const defs = toDefinitions(b.done());
    expect(defs["parameters"]).toHaveLength(3);
    expect(defs["policies"]).toHaveLength(2);
    const back = fromDefinitions(JSON.parse(JSON.stringify(defs)), "4.2");
    const links = back?.scenario.links ?? [];
    expect(links.map((l) => [l.kind, l.name])).toEqual([["shovel", "archiver"], ["federation-exchange", "eu"], ["federation-queue", "eu-jobs"]]);
    expect(links[0]).toMatchObject({ routingKey: "k", deleteAfter: 10, ackMode: "on-publish" });
    expect(links[1]?.maxHops).toBe(2);
  });
});
