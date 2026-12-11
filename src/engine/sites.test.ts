import { describe, expect, it } from "vitest";
import { ScenarioBuilder } from "./builder";
import { parseScenario } from "./scenario";
import { Simulation } from "./simulation";

/**
 * Several clusters side by side. Separate clusters share nothing; only shovels and federation
 * connect them, over a WAN that can fail.
 * https://www.rabbitmq.com/docs/shovel, https://www.rabbitmq.com/docs/federation
 */
function twoClusters(opts: { cutAt?: number; restoreAt?: number } = {}) {
  const b = new ScenarioBuilder("4.2", "Two clusters");
  const dr = b.site("dr");
  const outbox = b.queue("orders", {});
  b.producerTo("shop", outbox, { rate: 10, limit: 40 });
  const inbox = b.queue("orders", { site: dr });
  const c = b.consumer("dr-worker", inbox, { processingMs: 1, prefetch: 50 });
  const link = b.link("shovel", outbox, inbox, { latencyMs: 30 });
  if (opts.cutAt !== undefined) b.wan(opts.cutAt, "disconnect", dr);
  if (opts.restoreAt !== undefined) b.wan(opts.restoreAt, "connect", dr);
  return { scenario: b.done(), dr, outbox, inbox, c, link };
}

describe("several clusters", () => {
  it("shovels messages into another cluster; equal names do not collide", () => {
    const { scenario, inbox, c, link } = twoClusters();
    const sim = new Simulation(scenario);
    sim.advanceTo(10_000);
    const st = sim.state();
    expect(sim.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(st.links[link]?.transferred).toBe(40);
    expect(st.consumers[c]?.acked).toBe(40);
    expect(st.queues[inbox]?.name).toBe("orders");
    const remote = sim.traceSince(0).filter((e) => e.site !== undefined);
    expect(remote.some((e) => e.type === "delivered")).toBe(true);
    expect(remote.find((e) => e.type === "published")?.params["producer"]).toBe(scenario.links[0]?.name);
  });

  it("keeps message ids apart between clusters", () => {
    const { scenario } = twoClusters();
    const sim = new Simulation(scenario);
    sim.advanceTo(10_000);
    const trace = sim.traceSince(0);
    const main = new Set(trace.filter((e) => e.site === undefined && e.messageId !== null).map((e) => e.messageId));
    const dr = trace.filter((e) => e.site !== undefined && e.messageId !== null).map((e) => e.messageId);
    expect(dr.length).toBeGreaterThan(0);
    expect(dr.some((id) => main.has(id))).toBe(false);
  });

  it("stops links during a WAN outage; the source queue keeps the messages until it ends", () => {
    const { scenario, outbox, c, link } = twoClusters({ cutAt: 1000, restoreAt: 6000 });
    const sim = new Simulation(scenario);
    sim.advanceTo(5000);
    let st = sim.state();
    expect(st.disconnected).toEqual(["site1"]);
    expect(st.links[link]?.running).toBe(false);
    expect(st.queues[outbox]?.ready).toBeGreaterThan(20);
    sim.advanceTo(12_000);
    st = sim.state();
    expect(st.disconnected).toEqual([]);
    expect(st.consumers[c]?.acked).toBe(40);
    const types = sim.traceSince(0).map((e) => e.type);
    expect(types).toContain("wan-disconnected");
    expect(types).toContain("link-disconnected");
    expect(types).toContain("link-connected");
  });

  it("refuses bindings between clusters", () => {
    const b = new ScenarioBuilder("4.2");
    const dr = b.site("dr");
    const x = b.exchange("events", "fanout");
    const q = b.queue("remote", { site: dr });
    const binding = b.bind(x, q);
    const sim = new Simulation(b.done());
    expect(sim.issues.some((i) => i.target === binding && i.code === "binding.crossCluster")).toBe(true);
  });

  it("federates an exchange into another cluster with the downstream bindings", () => {
    const b = new ScenarioBuilder("4.2");
    const eu = b.site("eu");
    const up = b.exchange("prices", "topic");
    b.producer("feed", up, { routingKeys: ["eu.fx", "us.fx"], rate: 10, limit: 20 });
    const down = b.exchange("prices", "topic", { site: eu });
    const q = b.queue("eu-prices", { site: eu });
    b.bind(down, q, "eu.#");
    const c = b.consumer("eu-desk", q, { processingMs: 1 });
    b.link("federation-exchange", up, down, {});
    const sim = new Simulation(b.done());
    sim.advanceTo(10_000);
    expect(sim.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(sim.state().consumers[c]?.acked).toBe(10);
  });

  it("gives each downstream cluster its own upstream queue, even with equal exchange names", () => {
    const b = new ScenarioBuilder("4.2");
    const up = b.exchange("prices", "topic");
    b.producer("feed", up, { routingKeys: ["eu.fx", "us.fx"], rate: 10, limit: 20 });
    const consumers: string[] = [];
    for (const region of ["eu", "us"]) {
      const site = b.site(region);
      const down = b.exchange("prices", "topic", { site });
      const q = b.queue(`${region}-desk`, { site });
      b.bind(down, q, `${region}.#`);
      consumers.push(b.consumer(`${region}-traders`, q, { processingMs: 1 }));
      b.link("federation-exchange", up, down, {});
    }
    const sim = new Simulation(b.done());
    sim.advanceTo(10_000);
    const st = sim.state();
    expect(consumers.map((c) => st.consumers[c]?.acked)).toEqual([10, 10]);
    expect(sim.traceSince(0).some((e) => e.type === "unroutable" && e.site !== undefined)).toBe(false);
  });

  it("federates a queue only while the downstream queue has consumers", () => {
    const b = new ScenarioBuilder("4.2");
    const eu = b.site("eu");
    const up = b.queue("jobs");
    b.producerTo("api", up, { rate: 10, limit: 20 });
    const down = b.queue("jobs", { site: eu });
    const c = b.consumer("eu-worker", down, { processingMs: 1, active: false });
    const link = b.link("federation-queue", up, down, {});
    const sim = new Simulation(b.done());
    sim.advanceTo(5000);
    expect(sim.state().links[link]?.transferred).toBe(0);
    expect(sim.state().queues[up]?.ready).toBe(20);
    sim.setConsumerActive(c, true);
    sim.advanceTo(10_000);
    expect(sim.state().consumers[c]?.acked).toBe(20);
  });

  it("runs node actions in the cluster they name", () => {
    const b = new ScenarioBuilder("4.2");
    b.cluster(["a", "b", "c"]);
    const dr = b.site("dr", ["a", "b", "c"]);
    b.queue("q", { type: "quorum", site: dr });
    const sim = new Simulation(b.done());
    sim.clusterAction("stop", `${dr}-n1`, dr);
    const st = sim.state();
    expect(st.sites[dr]?.cluster?.nodes.find((n) => n.id === `${dr}-n1`)?.state).toBe("down");
    expect(st.cluster?.nodes.every((n) => n.state === "up")).toBe(true);
  });

  it("round-trips sites, entity clusters and WAN events through the scenario format", () => {
    const { scenario, dr, inbox } = twoClusters({ cutAt: 1000 });
    const r = parseScenario(JSON.parse(JSON.stringify(scenario)));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.scenario.sites.map((x) => x.id)).toEqual([dr]);
    expect(r.scenario.topology.queues.find((q) => q.id === inbox)?.site).toBe(dr);
    expect(r.scenario.wanEvents).toEqual([{ at: 1000, action: "disconnect", site: dr }]);
  });
});

function names(d: Record<string, unknown>, k: string): unknown[] {
  const v = d[k];
  return Array.isArray(v) ? v.map((x: { name?: unknown }) => x.name) : [];
}

// https://www.rabbitmq.com/docs/shovel-dynamic, https://www.rabbitmq.com/docs/federation-reference
describe("definitions.json of several clusters", () => {
  it("exports each cluster on its own; shovels with the source, federation with the downstream", async () => {
    const { toDefinitions } = await import("./definitions");
    const b = new ScenarioBuilder("4.2");
    const dr = b.site("DR site");
    const out = b.queue("outbox");
    const inbox = b.queue("inbox", { site: dr });
    b.link("shovel", out, inbox, { name: "to-dr" });
    const up = b.exchange("prices", "topic", { site: dr });
    const down = b.exchange("prices", "topic");
    b.link("federation-exchange", up, down, { name: "from-dr" });
    const s = b.done();
    const main = toDefinitions(s, null);
    const remote = toDefinitions(s, dr);
    expect(names(main, "queues")).toEqual(["outbox"]);
    expect(names(remote, "queues")).toEqual(["inbox"]);
    expect(JSON.stringify(main["parameters"])).toContain('"dest-uri":"amqp://dr-site"');
    expect(JSON.stringify(main["parameters"])).toContain('"uri":"amqp://dr-site"');
    expect(names(remote, "parameters")).toEqual([]);
  });
});
