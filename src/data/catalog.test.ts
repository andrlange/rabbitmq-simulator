import { describe, expect, it } from "vitest";
import { isAvailable } from "../engine/features";
import { lint } from "../engine/lint";
import { parseScenario } from "../engine/scenario";
import { Simulation } from "../engine/simulation";
import { VERSIONS } from "../engine/version";
import { CATALOG } from "./catalog";

const runnable = CATALOG.filter((e) => e.build !== undefined && e.plannedFor === undefined);

describe("demo catalog", () => {
  it("has unique ids and covers queues, streams, integration and cluster", () => {
    expect(new Set(CATALOG.map((e) => e.id)).size).toBe(CATALOG.length);
    expect(new Set(CATALOG.map((e) => e.area))).toEqual(new Set(["queues", "streams", "integration", "cluster"]));
    for (const e of CATALOG) expect(e.build !== undefined || e.plannedFor !== undefined).toBe(true);
  });

  for (const entry of runnable) {
    it(`${entry.id} runs without issues in every version that supports it`, () => {
      for (const v of VERSIONS) {
        if (!entry.requires.every((f) => isAvailable(f, v))) continue;
        const s = entry.build!(v);
        expect(parseScenario(JSON.parse(JSON.stringify(s)))).toEqual({ ok: true, scenario: s });
        const sim = new Simulation(s);
        expect(sim.issues, `${entry.id} @ ${v}`).toEqual([]);
        expect(sim.advanceTo(20000, 200000)).toBe(true);
        const st = sim.state();
        const published = Object.values(st.producers).reduce((n, p) => n + p.published, 0);
        expect(published, `${entry.id} @ ${v}`).toBeGreaterThan(0);
      }
    });
  }

  // Collecting queues without consumers are intentional: messages stay there to be inspected.
  it("only demos with collecting queues carry lint hints", () => {
    const hinted = runnable.filter((e) => lint(e.build!("4.4")).length > 0).map((e) => e.id);
    expect(hinted).toEqual([
      "alternate-exchange", "overflow-dlx", "ttl-expiry", "quorum-poison", "classic-vs-quorum", "quorum-delayed-retry",
      "stream-replay", "super-stream", "stream-filter", "amqp10-outcomes", "event-exchange", "shovel", "classic-mirrored", "stream-replicas",
    ]);
    for (const e of hinted) {
      const codes = new Set(lint(CATALOG.find((x) => x.id === e)!.build!("4.4")).map((h) => h.code));
      expect([...codes].every((c) => c === "queue.unbounded" || c === "stream.noRetention"), e).toBe(true);
    }
  });
});

function runDemo(id: string, v: "4.2" | "4.3", ms = 60000) {
  const sim = new Simulation(CATALOG.find((e) => e.id === id)!.build!(v));
  sim.advanceTo(ms, 500000);
  const queues = Object.values(sim.state().queues);
  return { sim, byName: (n: string) => queues.find((q) => q.name === n) };
}

describe("quorum demos", () => {
  // https://www.rabbitmq.com/docs/quorum-queues#poison-message-handling
  it("quorum-poison parks messages past the delivery limit; the classic queue never does", () => {
    const run = runDemo;
    for (const v of ["4.2", "4.3"] as const) {
      const poison = run("quorum-poison", v);
      expect(poison.byName("orders.parking-lot")?.ready, v).toBeGreaterThan(0);
      const cmp = run("classic-vs-quorum", v);
      expect(cmp.byName("events.classic")?.deadLettered, v).toBe(0);
      expect(cmp.byName("events.quorum")?.deadLettered, v).toBeGreaterThan(0);
    }
  });
});

describe("stream demos", () => {
  // https://www.rabbitmq.com/docs/streams#retention
  it("stream-retention moves the retention boundary", () => {
    const { byName } = runDemo("stream-retention", "4.2");
    const st = byName("metrics")!.streams[0]!;
    expect(st.first).toBeGreaterThan(0);
    expect(st.bytes).toBeLessThanOrEqual(25_000);
  });

  // https://www.rabbitmq.com/docs/stream-filtering
  it("stream-filter skips chunks on the broker and drops false positives in the client", () => {
    const { sim } = runDemo("stream-filter", "4.2", 20000);
    const trace = sim.traceSince(0);
    expect(trace.some((e) => e.type === "chunk-skipped")).toBe(true);
    const st = sim.state();
    const analytics = Object.entries(st.consumers).find(([id]) => sim.scenarioConsumerName(id) === "amer-analytics")?.[1];
    expect(analytics?.filteredOut).toBeGreaterThan(0);
    expect(trace.some((e) => e.type === "client-filtered")).toBe(true);
  });

  // https://www.rabbitmq.com/docs/streams#super-streams
  it("super-stream routes each key to one partition and shares partitions in the group", () => {
    const { sim, byName } = runDemo("super-stream", "4.2", 30000);
    const parts = byName("invoices")!.streams;
    expect(parts.map((p) => p.name)).toEqual(["invoices-0", "invoices-1", "invoices-2"]);
    expect(parts.reduce((n, p) => n + p.messages, 0)).toBeGreaterThan(50);
    const delivered = Object.values(sim.state().consumers).map((c) => c.delivered);
    expect(delivered.every((n) => n > 0)).toBe(true);
  });
});
