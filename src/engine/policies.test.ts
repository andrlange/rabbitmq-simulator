import { describe, expect, it } from "vitest";
import { ScenarioBuilder } from "./builder";
import { fromDefinitions, toDefinitions } from "./definitions";
import { type PolicySpec, effectiveArguments, matchingPolicy, unknownPolicyKeys } from "./policies";
import { Simulation } from "./simulation";

const pol = (o: Partial<PolicySpec> & { definition: PolicySpec["definition"] }): PolicySpec => ({
  id: o.name ?? "p", name: "p", pattern: ".*", applyTo: "queues", priority: 0, operator: false, ...o,
});

// https://www.rabbitmq.com/docs/policies
describe("policy matching", () => {
  it("applies the matching policy with the highest priority", () => {
    const ps = [pol({ name: "low", pattern: "^orders", priority: 1, definition: {} }), pol({ name: "high", pattern: "\\.dlq$", priority: 5, definition: {} })];
    expect(matchingPolicy(ps, "orders.dlq", { kind: "queue", type: "classic" }, "4.2", false)?.name).toBe("high");
    expect(matchingPolicy(ps, "orders.main", { kind: "queue", type: "classic" }, "4.2", false)?.name).toBe("low");
    expect(matchingPolicy(ps, "audit", { kind: "queue", type: "classic" }, "4.2", false)).toBeNull();
  });

  it("separates queues and exchanges; queue-type targets exist from 3.12", () => {
    const ps = [pol({ name: "x", applyTo: "exchanges", definition: {} }), pol({ name: "qq", applyTo: "quorum_queues", definition: {} })];
    expect(matchingPolicy(ps, "a", { kind: "exchange" }, "4.2", false)?.name).toBe("x");
    expect(matchingPolicy(ps, "a", { kind: "queue", type: "quorum" }, "4.2", false)?.name).toBe("qq");
    expect(matchingPolicy(ps, "a", { kind: "queue", type: "classic" }, "4.2", false)).toBeNull();
    expect(matchingPolicy(ps, "a", { kind: "queue", type: "quorum" }, "3.11", false)).toBeNull();
  });

  it("ignores invalid patterns", () => {
    expect(matchingPolicy([pol({ pattern: "(", definition: {} })], "a", { kind: "queue", type: "classic" }, "4.2", false)).toBeNull();
  });
});

describe("effective arguments", () => {
  // https://www.rabbitmq.com/docs/ttl#message-ttl-using-policy
  it("takes the lower limit from argument and policy, but the argument for other keys", () => {
    const ps = [pol({ definition: { "message-ttl": 5000, "max-length": 100, "dead-letter-exchange": "policy-dlx" } })];
    const e = effectiveArguments(ps, "q", { kind: "queue", type: "classic" }, { "x-message-ttl": 60000, "x-max-length": 10, "x-dead-letter-exchange": "arg-dlx" }, "4.2");
    expect(e.args).toEqual({ "x-message-ttl": 5000, "x-max-length": 10, "x-dead-letter-exchange": "arg-dlx" });
    expect(e.sources["x-message-ttl"]).toEqual({ from: "policy", policy: "p" });
    expect(e.sources["x-max-length"]).toEqual({ from: "argument" });
  });

  // https://www.rabbitmq.com/docs/policies#operator-policies
  it("applies operator policy limits on top (3.7+), only for limit keys", () => {
    const ps = [
      pol({ name: "user", definition: { "max-length": 1000 } }),
      pol({ name: "ops", operator: true, definition: { "max-length": 500, "dead-letter-exchange": "ignored" } }),
    ];
    const e = effectiveArguments(ps, "q", { kind: "queue", type: "classic" }, {}, "4.2");
    expect(e.args).toEqual({ "x-max-length": 500 });
    expect(e.sources["x-max-length"]).toEqual({ from: "operator-policy", policy: "ops" });
    expect(effectiveArguments(ps, "q", { kind: "queue", type: "classic" }, {}, "3.6").args).toEqual({ "x-max-length": 1000 });
  });

  it("ignores keys the queue type does not support", () => {
    const ps = [pol({ definition: { "message-ttl": 1000, "max-age": "1D", "delivery-limit": 3 } })];
    expect(effectiveArguments(ps, "s", { kind: "queue", type: "stream" }, {}, "4.2").args).toEqual({ "x-max-age": "1D" });
    expect(effectiveArguments(ps, "c", { kind: "queue", type: "classic" }, {}, "4.2").args).toEqual({ "x-message-ttl": 1000 });
    expect(effectiveArguments(ps, "q", { kind: "queue", type: "quorum" }, {}, "4.2").args).toEqual({ "x-message-ttl": 1000, "x-delivery-limit": 3 });
  });

  it("reports keys the simulator does not use", () => {
    expect(unknownPolicyKeys(pol({ definition: { "message-ttl": 1, "ha-mode": "all", "queue-master-locator": "x" } }))).toEqual(["queue-master-locator"]);
    expect(unknownPolicyKeys(pol({ operator: true, definition: { "max-length": 1, overflow: "drop-head" } }))).toEqual(["overflow"]);
  });
});

describe("policies in the simulation", () => {
  it("limit a queue by policy and dead-letter through a policy DLX", () => {
    const b = new ScenarioBuilder("4.2");
    const dlx = b.exchange("dlx", "fanout");
    const parked = b.queue("parked");
    b.bind(dlx, parked);
    const q = b.queue("orders");
    b.producerTo("shop", q, { rate: 10, limit: 5 });
    const s = b.done();
    s.policies = [pol({ name: "limits", pattern: "^orders$", definition: { "max-length": 2, "dead-letter-exchange": "dlx" } })];
    const sim = new Simulation(s);
    sim.advanceTo(2000);
    expect(sim.state().queues[q]?.ready).toBe(2);
    expect(sim.state().queues[parked]?.ready).toBe(3);
  });

  it("turns on classic mirroring through an ha-mode policy (3.x cluster)", () => {
    const b = new ScenarioBuilder("3.13");
    b.queue("legacy");
    b.cluster(["a", "b", "c"]);
    const s = b.done();
    s.policies = [pol({ name: "ha-all", definition: { "ha-mode": "all" } })];
    expect(new Simulation(s).state().cluster?.replicas[0]?.kind).toBe("mirrored");
  });

  it("round-trips through definitions.json as policies and operator_policies", () => {
    const b = new ScenarioBuilder("4.2");
    b.queue("orders");
    const s = b.done();
    s.policies = [
      pol({ id: "a", name: "ttl", pattern: "^orders", applyTo: "classic_queues", priority: 3, definition: { "message-ttl": 1000 } }),
      pol({ id: "b", name: "cap", operator: true, applyTo: "queues", definition: { "max-length": 50 } }),
    ];
    const d = toDefinitions(s);
    expect(d["policies"]).toEqual([{ vhost: "/", name: "ttl", pattern: "^orders", "apply-to": "classic_queues", priority: 3, definition: { "message-ttl": 1000 } }]);
    expect(d["operator_policies"]).toEqual([{ vhost: "/", name: "cap", pattern: ".*", "apply-to": "queues", priority: 0, definition: { "max-length": 50 } }]);
    const back = fromDefinitions(d, "4.2")?.scenario.policies ?? [];
    expect(back.map((p) => ({ name: p.name, operator: p.operator, applyTo: p.applyTo, priority: p.priority, definition: p.definition }))).toEqual([
      { name: "ttl", operator: false, applyTo: "classic_queues", priority: 3, definition: { "message-ttl": 1000 } },
      { name: "cap", operator: true, applyTo: "queues", priority: 0, definition: { "max-length": 50 } },
    ]);
  });
});
