import { describe, expect, it } from "vitest";
import { CATALOG } from "../data/catalog";
import { ScenarioBuilder } from "./builder";
import { fromDefinitions, toDefinitions } from "./definitions";
import { ELECTION_MS } from "./cluster";
import { type PartitionHandling, type Scenario, parseScenario } from "./scenario";
import { Simulation } from "./simulation";
import type { Version } from "./version";

function threeNodes(s: Scenario, handling: PartitionHandling = "pause_minority", azs: Array<string | null> = [null, null, null]): Scenario {
  s.cluster.nodes = azs.map((az, i) => ({ id: `n${i + 1}`, name: `rabbit-${i + 1}`, az }));
  s.cluster.partitionHandling = handling;
  return s;
}

function quorumSetup(version: Version = "4.2", handling: PartitionHandling = "pause_minority") {
  const b = new ScenarioBuilder(version);
  const q = b.queue("orders", { type: "quorum", node: "n1" });
  const p = b.producerTo("shop", q, { pattern: "manual", node: "n2" });
  const c = b.consumer("billing", q, { node: "n2", active: false });
  const sim = new Simulation(threeNodes(b.done(), handling));
  return { sim, q, p, c };
}

const replica = (sim: Simulation, queue: string) => sim.state().cluster?.replicas.find((r) => r.queue === queue);

describe("quorum queues in a cluster", () => {
  // https://www.rabbitmq.com/docs/quorum-queues#leader-election
  it("elect a new leader with a higher term when the leader's node stops", () => {
    const { sim, p } = quorumSetup();
    expect(replica(sim, "orders")).toMatchObject({ leader: "n1", term: 1, members: [{ node: "n1", role: "leader" }, { node: "n2", role: "follower" }, { node: "n3", role: "follower" }] });
    sim.publishOnce(p);
    sim.clusterAction("stop", "n1");
    expect(replica(sim, "orders")?.leader).toBeNull();
    sim.publishOnce(p);
    expect(sim.traceSince(0).some((e) => e.type === "queue-unavailable")).toBe(true);
    sim.advanceTo(ELECTION_MS + 10);
    expect(replica(sim, "orders")).toMatchObject({ leader: "n2", term: 2, available: true });
    sim.publishOnce(p);
    const q = Object.values(sim.state().queues)[0];
    // Nothing committed is lost; only the publish during the election was refused (nack).
    expect(q?.ready).toBe(2);
    expect(sim.state().producers[p]?.nacked).toBe(1);
  });

  // https://www.rabbitmq.com/docs/quorum-queues#availability
  it("become unavailable without a majority and recover when a member returns", () => {
    const { sim, p } = quorumSetup("4.2", "ignore");
    sim.clusterAction("stop", "n1");
    sim.clusterAction("stop", "n3");
    sim.advanceTo(ELECTION_MS * 3);
    expect(replica(sim, "orders")).toMatchObject({ leader: null, available: false });
    expect(sim.traceSince(0).some((e) => e.type === "quorum-lost")).toBe(true);
    sim.publishOnce(p);
    expect(sim.state().producers[p]?.nacked).toBe(1);
    sim.clusterAction("start", "n3");
    sim.advanceTo(ELECTION_MS * 5);
    expect(replica(sim, "orders")?.available).toBe(true);
  });

  it("keep serving on the majority side of a partition while the minority cannot reach the leader", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("orders", { type: "quorum", node: "n1" });
    b.producerTo("shop-1", q, { pattern: "manual", node: "n1" });
    b.producerTo("shop-2", q, { pattern: "manual", node: "n2" });
    const sim = new Simulation(threeNodes(b.done(), "ignore"));
    const [p1, p2] = Object.keys(sim.state().producers);
    sim.clusterAction("isolate", "n1");
    sim.advanceTo(ELECTION_MS + 10);
    expect(replica(sim, "orders")).toMatchObject({ leader: "n2", term: 2 });
    sim.publishOnce(p1!);
    sim.publishOnce(p2!);
    expect(sim.state().producers[p1!]?.nacked).toBe(1);
    expect(sim.state().producers[p2!]?.nacked).toBe(0);
    expect(sim.state().queues[q]?.ready).toBe(1);
  });

  it("place leaders with the balanced locator and spread members over availability zones (4.4)", () => {
    const b = new ScenarioBuilder("4.4");
    for (const name of ["a", "b", "c"]) b.queue(name, { type: "quorum", leaderLocator: "balanced" });
    b.queue("zoned", { type: "quorum", azPlacement: true, node: "n1" });
    const s = b.done();
    s.cluster.nodes = [
      { id: "n1", name: "r1", az: "eu-a" }, { id: "n2", name: "r2", az: "eu-a" },
      { id: "n3", name: "r3", az: "eu-b" }, { id: "n4", name: "r4", az: "eu-c" },
    ];
    const sim = new Simulation(s);
    expect(["a", "b", "c"].map((n) => replica(sim, n)?.leader)).toEqual(["n1", "n2", "n3"]);
    expect(replica(sim, "zoned")?.members.map((m) => m.node)).toEqual(["n1", "n3", "n4"]);
  });

  it("grow, shrink and rebalance change members and leaders", () => {
    const b = new ScenarioBuilder("4.2");
    b.queue("a", { type: "quorum", node: "n1", replicas: 2 });
    b.queue("b", { type: "quorum", node: "n1", replicas: 2 });
    const sim = new Simulation(threeNodes(b.done()));
    sim.clusterAction("grow", "n3");
    expect(replica(sim, "a")?.members.map((m) => m.node)).toEqual(["n1", "n2", "n3"]);
    sim.clusterAction("rebalance", null);
    expect(new Set([replica(sim, "a")?.leader, replica(sim, "b")?.leader]).size).toBe(2);
    sim.clusterAction("shrink", "n3");
    expect(replica(sim, "a")?.members.map((m) => m.node)).not.toContain("n3");
  });
});

describe("partition handling (Mnesia)", () => {
  // https://www.rabbitmq.com/docs/partitions#pause-minority
  it("pause_minority pauses the isolated node; its clients reconnect to the majority", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("jobs", { type: "quorum" });
    const c = b.consumer("worker", q, { node: "n3" });
    const sim = new Simulation(threeNodes(b.done(), "pause_minority"));
    expect(sim.state().consumers[c]?.node).toBe("n3");
    sim.clusterAction("isolate", "n3");
    expect(sim.state().cluster?.nodes.find((n) => n.id === "n3")?.state).toBe("paused");
    expect(sim.state().consumers[c]?.node).toBeNull();
    sim.advanceTo(5000);
    expect(sim.state().consumers[c]).toMatchObject({ node: "n1", active: true });
    sim.clusterAction("heal", null);
    expect(sim.state().cluster?.nodes.every((n) => n.state === "up")).toBe(true);
  });

  // https://www.rabbitmq.com/docs/partitions#autoheal
  it("autoheal restarts the side with fewer clients when the partition heals", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("jobs");
    b.consumer("a", q, { node: "n1" });
    b.consumer("b", q, { node: "n2" });
    b.consumer("lonely", q, { node: "n3" });
    const sim = new Simulation(threeNodes(b.done(), "autoheal"));
    sim.clusterAction("isolate", "n3");
    expect(sim.state().cluster?.nodes.find((n) => n.id === "n3")?.state).toBe("up");
    sim.clusterAction("heal", null);
    const trace = sim.traceSince(0);
    expect(trace.filter((e) => e.type === "node-restarted").map((e) => e.params["node"])).toEqual(["rabbit-3"]);
    expect(trace.some((e) => e.type === "client-disconnected" && e.params["client"] === "lonely")).toBe(true);
  });

  it("does not exist with Khepri: from 4.3 nodes in a minority keep running", () => {
    const { sim } = quorumSetup("4.3", "pause_minority");
    sim.clusterAction("isolate", "n3");
    expect(sim.state().cluster).toMatchObject({ handling: null, metadataStore: "khepri" });
    expect(sim.state().cluster?.nodes.find((n) => n.id === "n3")?.state).toBe("up");
  });

  it("pause_minority pauses the last node when the others are down", () => {
    const { sim } = quorumSetup("4.2", "pause_minority");
    sim.clusterAction("stop", "n1");
    sim.clusterAction("stop", "n2");
    expect(sim.state().cluster?.nodes.find((n) => n.id === "n3")?.state).toBe("paused");
  });
});

describe("classic queues in a cluster", () => {
  // https://www.rabbitmq.com/docs/queues#durability
  it("live on one node: unavailable while it is down, transient messages are lost", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("tasks", { node: "n1" });
    const keep = b.producerTo("durable", q, { pattern: "manual", node: "n2" });
    const lose = b.producerTo("transient", q, { pattern: "manual", node: "n2", persistent: false });
    const sim = new Simulation(threeNodes(b.done(), "ignore"));
    sim.publishOnce(keep);
    sim.publishOnce(lose);
    sim.clusterAction("stop", "n1");
    expect(sim.traceSince(0).some((e) => e.type === "messages-lost" && e.params["count"] === 1)).toBe(true);
    sim.publishOnce(keep);
    expect(sim.state().producers[keep]?.nacked).toBe(1);
    sim.clusterAction("start", "n1");
    expect(sim.state().queues[q]?.ready).toBe(1);
  });
});

function mirrored(version: Version) {
  const b = new ScenarioBuilder(version);
  const q = b.queue("legacy", { node: "n1", mirroring: { mode: "all", count: 2, sync: "manual" } });
  const p = b.producerTo("app", q, { pattern: "manual", node: "n3" });
  const sim = new Simulation(threeNodes(b.done(), "ignore"));
  return { sim, q, p };
}

describe("classic mirrored queues (3.x)", () => {
  // https://www.rabbitmq.com/docs/3.13/ha
  it("promote the oldest synchronised mirror without losing messages", () => {
    const { sim, q, p } = mirrored("3.13");
    sim.publishOnce(p);
    sim.clusterAction("stop", "n1");
    expect(replica(sim, "legacy")).toMatchObject({ kind: "mirrored", leader: "n2" });
    expect(sim.state().queues[q]?.ready).toBe(1);
  });

  it("lose the messages an unsynchronised mirror never received when it is promoted", () => {
    const { sim, q, p } = mirrored("3.13");
    sim.clusterAction("stop", "n2");
    sim.clusterAction("stop", "n3");
    sim.clusterAction("start", "n3");
    sim.advanceTo(4000);
    sim.publishOnce(p);
    sim.publishOnce(p);
    sim.clusterAction("start", "n2");
    expect(replica(sim, "legacy")?.members.find((m) => m.node === "n2")?.role).toBe("unsynced");
    sim.clusterAction("stop", "n1");
    sim.clusterAction("stop", "n3");
    // n2 joined after both messages were published: promoted, it has none of them.
    expect(replica(sim, "legacy")?.leader).toBe("n2");
    expect(sim.state().queues[q]?.ready).toBe(0);
    expect(sim.traceSince(0).some((e) => e.type === "messages-lost" && e.params["cause"] === "unsynced-mirror")).toBe(true);
  });

  it("are gone in 4.0: the queue behaves like a classic queue on one node", () => {
    const { sim } = mirrored("4.0");
    expect(replica(sim, "legacy")?.kind).toBe("classic");
  });
});

describe("streams in a cluster", () => {
  // https://www.rabbitmq.com/docs/streams#leader-election
  it("readers continue from replicas while the leader is re-elected", () => {
    const b = new ScenarioBuilder("4.2");
    const st = b.queue("events", { type: "stream", node: "n1" });
    b.producerTo("source", st, { rate: 5, node: "n2" });
    const c = b.consumer("reader", st, { prefetch: 10, processingMs: 10, offset: "first", node: "n3" });
    const sim = new Simulation(threeNodes(b.done(), "ignore"));
    sim.advanceTo(2000);
    sim.clusterAction("stop", "n1");
    expect(sim.state().consumers[c]?.active).toBe(true);
    sim.advanceTo(6000);
    expect(replica(sim, "events")).toMatchObject({ leader: "n2", term: 2 });
    expect(sim.state().consumers[c]?.delivered).toBeGreaterThan(20);
  });
});

function failoverTrace(): string {
  const { sim, p } = quorumSetup();
  sim.publishOnce(p);
  sim.clusterAction("stop", "n1");
  sim.advanceTo(5000);
  return JSON.stringify(sim.traceSince(0));
}

describe("cluster scenarios", () => {
  it("play scheduled failures and keep the cluster through a round trip", () => {
    const { sim } = quorumSetup();
    expect(sim.state().cluster?.nodes).toHaveLength(3);
    const b = new ScenarioBuilder("4.2");
    b.queue("orders", { type: "quorum" });
    const s = threeNodes(b.done());
    s.cluster.events = [{ at: 1000, action: "stop", node: "n1" }, { at: 8000, action: "start", node: "n1" }];
    const r = parseScenario(JSON.parse(JSON.stringify(s)));
    expect(r.ok && r.scenario.cluster).toEqual(s.cluster);
    const sim2 = new Simulation(s);
    sim2.advanceTo(5000);
    expect(replica(sim2, "orders")?.leader).toBe("n2");
    sim2.advanceTo(9000);
    expect(sim2.state().cluster?.nodes.find((n) => n.id === "n1")?.state).toBe("up");
    expect(replica(sim2, "orders")?.members.find((m) => m.node === "n1")?.role).toBe("follower");
  });

  it("is deterministic", () => {
    expect(failoverTrace()).toBe(failoverTrace());
  });
});

function demo(id: string, v: Version, ms: number): Simulation {
  const sim = new Simulation(CATALOG.find((e) => e.id === id)!.build!(v));
  sim.advanceTo(ms, 500000);
  return sim;
}

describe("cluster demos", () => {
  it("quorum failover: a follower takes over and the old leader rejoins as follower", () => {
    const sim = demo("quorum-failover", "4.2", 20000);
    const trace = sim.traceSince(0);
    expect(trace.some((e) => e.type === "leader-elected" && e.params["term"] === 2)).toBe(true);
    expect(replica(sim, "orders")?.members.find((m) => m.node === "n1")?.role).toBe("follower");
    expect(Object.values(sim.state().consumers)[0]?.acked).toBeGreaterThan(40);
  });

  it("network partition: the minority side fails to publish, the majority keeps going", () => {
    const sim = demo("network-partition", "4.2", 20000);
    const ps = Object.values(sim.state().producers);
    expect(ps[0]?.nacked).toBeGreaterThan(10);
    expect(ps[1]?.nacked).toBeLessThan(ps[0]?.nacked ?? 0);
    expect(sim.traceSince(0).some((e) => e.type === "partition" && e.params["count"] === 1)).toBe(true);
  });

  it("classic mirrored: the synchronised mirror is promoted", () => {
    const sim = demo("classic-mirrored", "3.13", 15000);
    expect(sim.traceSince(0).some((e) => e.type === "mirror-promoted" && e.params["node"] === "rabbit-3" && e.params["synced"] === true)).toBe(true);
    expect(Object.values(sim.state().queues)[0]?.ready).toBe(10);
  });
});

describe("definitions.json and placement", () => {
  // https://www.rabbitmq.com/docs/clustering#replica-placement
  it("round-trips leader locator, group size and ha policies", () => {
    const b = new ScenarioBuilder("3.13");
    b.queue("orders", { type: "quorum", leaderLocator: "balanced", replicas: 5 });
    b.queue("events", { type: "stream", replicas: 2 });
    b.queue("legacy.jobs", { mirroring: { mode: "exactly", count: 2, sync: "automatic" } });
    const defs = toDefinitions(b.done());
    expect(defs["queues"]).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "orders", arguments: expect.objectContaining({ "x-queue-leader-locator": "balanced", "x-quorum-initial-group-size": 5 }) }),
      expect.objectContaining({ name: "events", arguments: expect.objectContaining({ "x-initial-cluster-size": 2 }) }),
    ]));
    expect(defs["policies"]).toEqual([{
      vhost: "/", name: "ha-legacy.jobs", pattern: "^legacy\\.jobs$", "apply-to": "queues", priority: 0,
      definition: { "ha-mode": "exactly", "ha-sync-mode": "automatic", "ha-params": 2 },
    }]);
    const back = fromDefinitions(defs, "3.13");
    const qs = back?.scenario.topology.queues ?? [];
    expect(qs.find((q) => q.name === "orders")).toMatchObject({ leaderLocator: "balanced", replicas: 5, extraArguments: {} });
    expect(qs.find((q) => q.name === "events")).toMatchObject({ replicas: 2 });
    expect(qs.find((q) => q.name === "legacy.jobs")?.mirroring).toEqual({ mode: "exactly", count: 2, sync: "automatic" });
  });
});
