import { describe, expect, it } from "vitest";
import { ScenarioBuilder } from "./builder";
import { THROUGHPUT_ASSUMPTIONS, simulateThroughput } from "./throughput";

const opts = { horizonMs: 60_000, scale: 1 };
const close = (a: number, b: number, tol = 0.03): boolean => Math.abs(a - b) <= Math.max(1, Math.abs(b) * tol);

function workQueue(rate: number, processingMs: number) {
  const b = new ScenarioBuilder("4.2");
  const q = b.queue("work");
  const p = b.producerTo("api", q, { rate });
  const c = b.consumer("worker", q, { processingMs, prefetch: 10 });
  return { s: b.done(), q, p, c };
}

function streamLoad(subEntrySize: number | null) {
  const b = new ScenarioBuilder("4.2");
  const st = b.queue("log", { type: "stream" });
  const p = b.producerTo("ingest", st, { rate: 200_000, protocol: "stream", subEntrySize, compression: subEntrySize === null ? "none" : "zstd", bodySize: 100 });
  return { r: simulateThroughput(b.done(), { horizonMs: 5000, scale: 1 }), st, p };
}


describe("throughput mode", () => {
  it("keeps up when consumers are faster than producers", () => {
    const { s, q, c } = workQueue(100, 5);
    const r = simulateThroughput(s, opts);
    const qf = r.queues.find((x) => x.id === q);
    expect(qf?.state).toBe("stable");
    expect(close(qf?.outRate ?? 0, 100)).toBe(true);
    expect(close(r.consumers.find((x) => x.id === c)?.utilisation ?? 0, 0.5, 0.05)).toBe(true);
  });

  it("grows when consumers are too slow (Little's law gives the wait)", () => {
    const { s, q, c } = workQueue(100, 20);
    const r = simulateThroughput(s, opts);
    const qf = r.queues.find((x) => x.id === q);
    expect(qf?.state).toBe("growing");
    expect(close(qf?.outRate ?? 0, 50)).toBe(true);
    expect(close(qf?.depthEnd ?? 0, 50 * 60, 0.05)).toBe(true);
    expect(qf?.waitMs).toBeGreaterThan(50_000);
    expect(r.consumers.find((x) => x.id === c)?.utilisation).toBeCloseTo(1, 2);
  });

  it("routes like message mode: a fanout copies to every bound queue", () => {
    const b = new ScenarioBuilder("4.2");
    const x = b.exchange("events", "fanout");
    const q1 = b.queue("a");
    const q2 = b.queue("b");
    b.bind(x, q1);
    b.bind(x, q2);
    b.producer("p", x, { rate: 200 });
    const r = simulateThroughput(b.done(), opts);
    for (const id of [q1, q2]) expect(close(r.queues.find((q) => q.id === id)?.inRate ?? 0, 200)).toBe(true);
  });

  it("reports unroutable shares", () => {
    const b = new ScenarioBuilder("4.2");
    const x = b.exchange("orders", "direct");
    const q = b.queue("eu");
    b.bind(x, q, "eu");
    const p = b.producer("p", x, { rate: 100, routingKeys: ["eu", "us"] });
    const r = simulateThroughput(b.done(), opts);
    expect(close(r.producers.find((y) => y.id === p)?.unroutable ?? 0, 50)).toBe(true);
  });

  // https://www.rabbitmq.com/docs/flow-control
  it("throttles publishers with credit flow when a queue cannot take the load", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("hot", { type: "quorum" });
    const p = b.producerTo("firehose", q, { rate: 10_000 });
    const r = simulateThroughput(b.done(), { horizonMs: 10_000, scale: 3 });
    const pf = r.producers.find((x) => x.id === p);
    expect(pf?.offered).toBeCloseTo(30_000, -2);
    expect(close(pf?.accepted ?? 0, THROUGHPUT_ASSUMPTIONS.queueCapacity.quorum)).toBe(true);
    expect(pf?.flowShare).toBeGreaterThan(0.9);
    expect(r.queues.find((x) => x.id === q)?.flow).toBe(true);
  });

  it("caps the depth with x-max-length and drops the head", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("capped", { maxLength: 500 });
    b.producerTo("p", q, { rate: 100 });
    const r = simulateThroughput(b.done(), opts);
    const qf = r.queues.find((x) => x.id === q);
    expect(qf?.depthEnd).toBeCloseTo(500, 5);
    expect(qf?.state).toBe("limited");
    expect(close(qf?.droppedRate ?? 0, 100)).toBe(true);
  });

  it("expires messages by TTL into the dead-letter queue", () => {
    const b = new ScenarioBuilder("4.2");
    const dlx = b.exchange("dlx", "fanout");
    const dlq = b.queue("dlq");
    b.bind(dlx, dlq);
    const q = b.queue("work", { messageTtl: 5000, deadLetterExchange: dlx });
    b.producerTo("p", q, { rate: 40 });
    const r = simulateThroughput(b.done(), opts);
    expect(close(r.queues.find((x) => x.id === q)?.depthEnd ?? 0, 200, 0.05)).toBe(true);
    expect(close(r.queues.find((x) => x.id === dlq)?.inRate ?? 0, 40)).toBe(true);
  });

  // https://www.rabbitmq.com/docs/stream#sub-entry-batching-and-compression
  it("grows streams by retention; sub-entry batching raises capacity and compression saves disk", () => {
    const plain = streamLoad(null);
    const batched = streamLoad(10);
    const a = plain.r.producers.find((x) => x.id === plain.p)?.accepted ?? 0;
    const bt = batched.r.producers.find((x) => x.id === batched.p)?.accepted ?? 0;
    expect(close(a, THROUGHPUT_ASSUMPTIONS.queueCapacity.stream * THROUGHPUT_ASSUMPTIONS.streamProtocolFactor)).toBe(true);
    expect(bt).toBeGreaterThan(a * 2);
    const plainBytes = (plain.r.queues.find((x) => x.id === plain.st)?.bytesEnd ?? 0) / (plain.r.queues.find((x) => x.id === plain.st)?.depthEnd ?? 1);
    const zBytes = (batched.r.queues.find((x) => x.id === batched.st)?.bytesEnd ?? 0) / (batched.r.queues.find((x) => x.id === batched.st)?.depthEnd ?? 1);
    expect(zBytes).toBeCloseTo(plainBytes * THROUGHPUT_ASSUMPTIONS.compressionRatio.zstd, 5);
  });

  it("keeps a stream within x-max-length-bytes and lets readers keep up", () => {
    const b = new ScenarioBuilder("4.2");
    const st = b.queue("clicks", { type: "stream", maxLengthBytes: 1_000_000 });
    b.producerTo("web", st, { rate: 500, bodySize: 1000 });
    const c = b.consumer("reader", st, { processingMs: 1, prefetch: 100, offset: "first" });
    const r = simulateThroughput(b.done(), opts);
    expect(r.queues.find((x) => x.id === st)?.depthEnd).toBeCloseTo(1000, 0);
    expect(r.consumers.find((x) => x.id === c)?.lag).toBeLessThan(1);
  });

  // https://www.rabbitmq.com/docs/streams#super-streams
  it("splits super stream partitions within a single active consumer group", () => {
    const b = new ScenarioBuilder("4.2");
    const ss = b.queue("invoices", { type: "super-stream", partitions: ["0", "1", "2"] });
    b.producer("api", ss, { rate: 90, routingKeys: Array.from({ length: 30 }, (_, i) => `customer-${i}`) });
    const c1 = b.consumer("billing-1", ss, { processingMs: 1, singleActive: true, group: "billing" });
    const c2 = b.consumer("billing-2", ss, { processingMs: 1, singleActive: true, group: "billing" });
    const audit = b.consumer("audit", ss, { processingMs: 1 });
    const r = simulateThroughput(b.done(), opts);
    const rate = (id: string): number => r.consumers.find((x) => x.id === id)?.rate ?? 0;
    expect(close(rate(c1), 60)).toBe(true);
    expect(close(rate(c2), 30)).toBe(true);
    expect(close(rate(audit), 90)).toBe(true);
  });

  it("blocks publishers while a memory alarm is on", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("q");
    const p = b.producerTo("p", q, { rate: 1000, bodySize: 1000 });
    const s = b.done();
    s.broker.memoryLimit = 1_000_000;
    const r = simulateThroughput(s, opts);
    expect(r.alarm.memory).toBe(true);
    expect(r.producers.find((x) => x.id === p)?.blockedShare).toBeGreaterThan(0.9);
  });

  it("moves messages between clusters with a shovel and pauses during a WAN outage", () => {
    const b = new ScenarioBuilder("4.2");
    const dr = b.site("dr");
    const out = b.queue("outbox");
    b.producerTo("p", out, { rate: 100 });
    const inbox = b.queue("inbox", { site: dr });
    const l = b.link("shovel", out, inbox, {});
    b.wan(50_000, "disconnect", dr);
    const r = simulateThroughput(b.done(), opts);
    expect(r.links.find((x) => x.id === l)?.rate).toBeGreaterThan(30);
    expect(r.queues.find((x) => x.id === out)?.state).toBe("growing");
    expect(r.queues.find((x) => x.id === inbox)?.depthEnd).toBeGreaterThan(4000);
  });

  // https://www.rabbitmq.com/docs/federated-exchanges
  it("federates an exchange to another cluster without counting the messages as unroutable", () => {
    const b = new ScenarioBuilder("4.2");
    const eu = b.site("eu");
    const up = b.exchange("prices", "topic");
    const down = b.exchange("prices", "topic", { site: eu });
    const q = b.queue("eu-desk", { site: eu });
    b.bind(down, q, "eu.#");
    const l = b.link("federation-exchange", up, down, { name: "prices-eu" });
    const p = b.producer("pricing", up, { rate: 100, routingKeys: ["eu.x", "us.x"] });
    const r = simulateThroughput(b.done(), opts);
    expect(close(r.queues.find((x) => x.id === q)?.inRate ?? 0, 50)).toBe(true);
    expect(close(r.links.find((x) => x.id === l)?.rate ?? 0, 50)).toBe(true);
    expect(close(r.producers.find((x) => x.id === p)?.unroutable ?? 0, 50)).toBe(true);
  });

  it("scales the load and is deterministic", () => {
    const { s, q } = workQueue(100, 1);
    const a = simulateThroughput(s, { horizonMs: 30_000, scale: 10 });
    expect(close(a.queues.find((x) => x.id === q)?.inRate ?? 0, 1000)).toBe(true);
    expect(simulateThroughput(s, { horizonMs: 30_000, scale: 10 })).toEqual(a);
  });
});
