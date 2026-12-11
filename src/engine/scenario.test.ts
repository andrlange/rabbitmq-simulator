import { describe, expect, it } from "vitest";
import { ScenarioBuilder, nextId } from "./builder";
import { fromDefinitions, toDefinitions } from "./definitions";
import { LAYOUT, autoLayout } from "./layout";
import { lint } from "./lint";
import { DEFAULT_EXCHANGE_ID, parseScenario, queueArguments } from "./scenario";

function sample() {
  const b = new ScenarioBuilder("4.4", "sample", 7);
  const dlx = b.exchange("dlx", "fanout");
  const x = b.exchange("orders", "topic", { alternateExchange: dlx });
  const q = b.queue("orders.eu", { messageTtl: 1000, maxLength: 5, overflow: "reject-publish", deadLetterExchange: dlx, maxPriority: 3 });
  const dead = b.queue("dead");
  b.bind(x, q, "eu.#");
  b.bind(dlx, dead);
  b.producer("shop", x, { routingKeys: ["eu.a", "us.b"], headers: { region: "eu" } });
  b.consumer("w", q);
  return b.done();
}

describe("scenario format", () => {
  it("round-trips through JSON and parseScenario", () => {
    const s = sample();
    const r = parseScenario(JSON.parse(JSON.stringify(s)));
    expect(r).toEqual({ ok: true, scenario: s });
  });

  it("rejects unknown format and versions", () => {
    expect(parseScenario({ formatVersion: 2, rabbitmqVersion: "4.4" }).ok).toBe(false);
    expect(parseScenario({ formatVersion: 1, rabbitmqVersion: "2.8" }).ok).toBe(false);
    expect(parseScenario("nope").ok).toBe(false);
  });

  it("drops dangling references and invalid values", () => {
    const r = parseScenario({
      formatVersion: 1, rabbitmqVersion: "3.8",
      topology: {
        exchanges: [{ id: "x1", name: "x", type: "bogus", alternateExchange: "missing" }],
        queues: [{ id: "q1", name: "q", deadLetterExchange: "missing", messageTtl: -5 }, { id: "q1", name: "dup id" }],
        bindings: [{ id: "b1", source: "x1", destination: "nowhere" }, { id: "b2", source: "x1", destination: "q1", arguments: { f: () => 1 } }],
      },
      clients: { producers: [{ id: "p1", exchange: DEFAULT_EXCHANGE_ID, rate: 1e9 }], consumers: [{ id: "c1", queue: "zzz" }] },
      layout: { q1: { x: 5, y: "a" }, ghost: { x: 1, y: 1 } },
    });
    if (!r.ok) throw new Error(r.error);
    const s = r.scenario;
    expect(s.topology.exchanges[0]).toMatchObject({ type: "direct", alternateExchange: null });
    expect(s.topology.queues).toHaveLength(1);
    expect(s.topology.queues[0]).toMatchObject({ deadLetterExchange: null, messageTtl: null });
    expect(s.topology.bindings.map((b) => b.id)).toEqual(["b2"]);
    expect(s.topology.bindings[0]?.arguments).toEqual({});
    expect(s.clients.producers[0]).toMatchObject({ exchange: DEFAULT_EXCHANGE_ID, rate: 10000, routingKeys: [""] });
    expect(s.clients.consumers[0]?.queue).toBeNull();
    expect(s.layout).toEqual({ q1: { x: 5, y: 0 } });
  });

  it("builds queue arguments from typed fields", () => {
    const s = sample();
    expect(queueArguments(s, s.topology.queues[0]!)).toEqual({
      "x-message-ttl": 1000, "x-max-length": 5, "x-overflow": "reject-publish", "x-max-priority": 3, "x-dead-letter-exchange": "dlx",
    });
  });

  it("generates unused ids", () => {
    const s = sample();
    expect(nextId(s, "queue")).toBe("q3");
    expect(nextId(s, "exchange")).toBe("x3");
  });
});

describe("auto layout", () => {
  it("places producers left of exchanges, queues and consumers", () => {
    const s = sample();
    const l = autoLayout(s);
    const x = (id: string): number => l[id]?.x ?? NaN;
    expect(x("p1")).toBeLessThan(x("x2"));
    expect(x("x2")).toBeLessThan(x("q1"));
    expect(x("q1")).toBeLessThan(x("c1"));
    expect(Object.keys(l)).toHaveLength(6);
  });

  it("survives dead-letter cycles", () => {
    const b = new ScenarioBuilder("4.4");
    const a = b.exchange("a", "direct");
    const c = b.exchange("c", "direct");
    const q1 = b.queue("q1", { deadLetterExchange: c });
    const q2 = b.queue("q2", { deadLetterExchange: a });
    b.bind(a, q1);
    b.bind(c, q2);
    b.producer("p", a);
    const l = b.done().layout;
    expect(l[q1]!.x).toBeLessThan(l[q2]!.x);
  });

  it("puts a consumer right after its queue, even when dead lettering continues further right", () => {
    const b = new ScenarioBuilder("4.4");
    const work = b.exchange("work", "direct");
    const retry = b.exchange("retry", "direct");
    const q = b.queue("work.q", { deadLetterExchange: retry });
    const wait = b.queue("retry.wait", { messageTtl: 3000, deadLetterExchange: work });
    b.bind(work, q, "task");
    b.bind(retry, wait, "task");
    b.producer("api", work, { routingKeys: ["task"] });
    const c = b.consumer("worker", q);
    const l = b.done().layout;
    expect(l[c]!.x).toBe(l[q]!.x + LAYOUT.colGap);
    expect(l[wait]!.x).toBeGreaterThan(l[c]!.x);
  });

  it("stacks nodes of one column without overlap", () => {
    const b = new ScenarioBuilder("4.4");
    const x = b.exchange("fan", "fanout");
    b.producer("p", x);
    for (const name of ["a", "b", "c"]) {
      const q = b.queue(name);
      b.bind(x, q);
      b.consumer(`c-${name}`, q);
    }
    const s = b.done();
    const consumers = s.clients.consumers.map((cs) => s.layout[cs.id]!).toSorted((m, n) => m.y - n.y);
    for (let i = 1; i < consumers.length; i++) expect(consumers[i]!.y - consumers[i - 1]!.y).toBeGreaterThanOrEqual(175);
  });
});

describe("lint", () => {
  it("flags unbounded queues, dead-end exchanges and unroutable keys", () => {
    const b = new ScenarioBuilder("4.4");
    const x = b.exchange("x", "direct");
    const dead = b.exchange("dead-end", "fanout");
    const q = b.queue("q");
    b.bind(x, q, "a");
    const p1 = b.producer("p1", x, { routingKeys: ["b"] });
    b.producer("p2", dead);
    const c = b.consumer("c", null, { prefetch: 0 });
    const codes = lint(b.done()).map((h) => `${h.target}:${h.code}`);
    expect(codes).toEqual([`${q}:queue.unbounded`, `${dead}:exchange.noRoute`, `${p1}:producer.keyUnroutable`, `${c}:consumer.unlimitedPrefetch`]);
  });

  it("accepts a healthy topology", () => {
    const b = new ScenarioBuilder("4.4");
    const x = b.exchange("x", "topic");
    const q = b.queue("q");
    b.bind(x, q, "a.*");
    b.producer("p", x, { routingKeys: ["a.b"] });
    b.consumer("c", q);
    expect(lint(b.done())).toEqual([]);
  });
});

describe("definitions.json", () => {
  it("exports the topology in management format", () => {
    const d = toDefinitions(sample());
    expect(d["queues"]).toContainEqual({
      name: "dead", vhost: "/", durable: true, auto_delete: false, arguments: {},
    });
    expect(d["exchanges"]).toContainEqual({
      name: "orders", vhost: "/", type: "topic", durable: true, auto_delete: false, internal: false, arguments: { "alternate-exchange": "dlx" },
    });
    expect(d["bindings"]).toContainEqual({
      source: "orders", vhost: "/", destination: "orders.eu", destination_type: "queue", routing_key: "eu.#", arguments: {},
    });
  });

  it("imports what it exported (topology only)", () => {
    const s = sample();
    const r = fromDefinitions(JSON.parse(JSON.stringify(toDefinitions(s))), "4.4");
    if (!r) throw new Error("import failed");
    expect(r.skipped).toBe(0);
    const t = r.scenario.topology;
    expect(t.exchanges.map((x) => [x.name, x.type])).toEqual([["dlx", "fanout"], ["orders", "topic"]]);
    expect(t.queues.find((q) => q.name === "orders.eu")).toMatchObject({
      messageTtl: 1000, maxLength: 5, overflow: "reject-publish", maxPriority: 3, extraArguments: {},
      deadLetterExchange: t.exchanges.find((x) => x.name === "dlx")?.id,
    });
    expect(t.exchanges.find((x) => x.name === "orders")?.alternateExchange).toBe(t.exchanges.find((x) => x.name === "dlx")?.id);
    expect(t.bindings).toHaveLength(2);
  });

  it("keeps unknown arguments, adds referenced amq.* exchanges and skips other vhosts", () => {
    const r = fromDefinitions({
      queues: [
        { name: "qq", vhost: "/", durable: true, arguments: { "x-queue-type": "quorum", "x-delivery-limit": 5, "x-quorum-initial-group-size": 3 } },
        { name: "other", vhost: "/b", durable: true, arguments: {} },
      ],
      exchanges: [],
      bindings: [{ source: "amq.topic", vhost: "/", destination: "qq", destination_type: "queue", routing_key: "#", arguments: {} }],
    }, "4.4");
    expect(r?.skipped).toBe(1);
    expect(r?.scenario.topology.queues[0]?.type).toBe("quorum");
    expect(r?.scenario.topology.queues[0]?.deliveryLimit).toBe(5);
    // The initial group size is a placement field; other unknown arguments stay as they are.
    expect(r?.scenario.topology.queues[0]).toMatchObject({ replicas: 3, extraArguments: {} });
    expect(r?.scenario.topology.exchanges.map((x) => x.name)).toEqual(["amq.topic"]);
    expect(r?.scenario.topology.bindings).toHaveLength(1);
  });

  it("returns null for files that are not definitions", () => {
    expect(fromDefinitions({ hello: 1 }, "4.4")).toBeNull();
    expect(fromDefinitions([], "4.4")).toBeNull();
  });
});
