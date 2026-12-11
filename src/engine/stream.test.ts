import { describe, expect, it } from "vitest";
import { Broker, type BrokerEvent, type Delivery } from "./broker";
import { AmqpError, ReplyCode } from "./model";
import { parseMaxAge } from "./queues/stream";
import { Rng } from "./rng";
import { Scheduler } from "./scheduler";
import type { Version } from "./version";

function setup(version: Version = "4.2") {
  const scheduler = new Scheduler();
  const broker = new Broker({ version, clock: () => scheduler.now, rng: new Rng(1) });
  const events: BrokerEvent[] = [];
  broker.subscribe((e) => events.push(e));
  const advance = (ms: number): void => {
    scheduler.runUntil(scheduler.now + ms);
    broker.tick();
  };
  return { broker, scheduler, events, advance };
}

const STREAM = { "x-queue-type": "stream" } as const;

function code(fn: () => unknown): number | null {
  try {
    fn();
  } catch (e) {
    if (e instanceof AmqpError) return e.code;
    throw e;
  }
  return null;
}

function publishN(broker: Broker, n: number, headers: (i: number) => Record<string, string> = () => ({})): void {
  for (let i = 0; i < n; i++) broker.publish("", "s", { headers: headers(i) }, { bodySize: 100 });
}

function reader(broker: Broker, opts: Parameters<Broker["consume"]>[1] = {}) {
  const got: Delivery[] = [];
  const tag = broker.consume("s", { prefetch: 100, ...opts, onDelivery: (d) => got.push(d) });
  const offsets = (): number[] => got.map((d) => Number(d.message.properties.headers?.["x-stream-offset"]));
  return { tag, got, offsets };
}

describe("stream declaration", () => {
  // https://www.rabbitmq.com/docs/streams#declaring
  it("exists from 3.9; queue-only arguments are not supported", () => {
    const old = setup("3.8");
    old.broker.declareQueue({ name: "s", arguments: { ...STREAM } });
    expect(old.broker.stream("s")).toBeUndefined();
    const { broker } = setup("3.9");
    const r = broker.declareQueue({ name: "s", arguments: { ...STREAM, "x-message-ttl": 5, "x-max-age": "7D" } });
    expect(broker.stream("s")?.settings.maxAgeMs).toBe(7 * 86_400_000);
    expect(r.warnings).toEqual([{ code: "unsupported-for-type", argument: "x-message-ttl", queueType: "stream" }]);
  });

  it("rejects bad x-max-age, non-durable and server-named streams", () => {
    const { broker } = setup();
    expect(code(() => broker.declareQueue({ name: "a", arguments: { ...STREAM, "x-max-age": "7 days" } }))).toBe(ReplyCode.PRECONDITION_FAILED);
    expect(code(() => broker.declareQueue({ name: "b", durable: false, arguments: { ...STREAM } }))).toBe(ReplyCode.PRECONDITION_FAILED);
    expect(code(() => broker.declareQueue({ name: "", arguments: { ...STREAM } }))).toBe(ReplyCode.PRECONDITION_FAILED);
  });

  it("parses x-max-age units", () => {
    expect(parseMaxAge("10s")).toBe(10_000);
    expect(parseMaxAge("30m")).toBe(1_800_000);
    expect(parseMaxAge("1Y")).toBe(365 * 86_400_000);
    expect(parseMaxAge("10")).toBeNull();
  });
});

describe("stream consumers", () => {
  // https://www.rabbitmq.com/docs/streams#consuming
  it("need manual acks and a prefetch; basic.get and purge are not supported", () => {
    const { broker } = setup();
    broker.declareQueue({ name: "s", arguments: { ...STREAM } });
    expect(code(() => broker.consume("s", { prefetch: 10, autoAck: true }))).toBe(ReplyCode.PRECONDITION_FAILED);
    expect(code(() => broker.consume("s", { prefetch: 0 }))).toBe(ReplyCode.PRECONDITION_FAILED);
    expect(code(() => broker.get("s"))).toBe(ReplyCode.NOT_IMPLEMENTED);
    expect(code(() => broker.purge("s"))).toBe(ReplyCode.NOT_IMPLEMENTED);
  });

  it("keeps messages after acks; every consumer reads the whole log from its offset", () => {
    const { broker, advance } = setup();
    broker.declareQueue({ name: "s", arguments: { ...STREAM } });
    publishN(broker, 3);
    advance(500);
    publishN(broker, 2);
    const first = reader(broker, { stream: { offset: { kind: "first" } } });
    for (const d of first.got) broker.ack(first.tag, d.deliveryTag);
    const again = reader(broker, { stream: { offset: { kind: "first" } } });
    const last = reader(broker, { stream: { offset: { kind: "last" } } });
    const next = reader(broker);
    const abs = reader(broker, { stream: { offset: { kind: "offset", value: 1 } } });
    expect(first.offsets()).toEqual([0, 1, 2, 3, 4]);
    expect(again.offsets()).toEqual([0, 1, 2, 3, 4]);
    // "last" starts at the first message of the last chunk
    expect(last.offsets()).toEqual([3, 4]);
    expect(next.offsets()).toEqual([]);
    expect(abs.offsets()).toEqual([1, 2, 3, 4]);
    publishN(broker, 1);
    expect(next.offsets()).toEqual([5]);
  });

  it("starts at the first chunk written at or after a timestamp", () => {
    const { broker, advance } = setup();
    broker.declareQueue({ name: "s", arguments: { ...STREAM } });
    publishN(broker, 2);
    advance(1000);
    publishN(broker, 2);
    expect(reader(broker, { stream: { offset: { kind: "timestamp", value: 500 } } }).offsets()).toEqual([2, 3]);
  });

  it("prefetch is the credit: acks let the consumer read on", () => {
    const { broker } = setup();
    broker.declareQueue({ name: "s", arguments: { ...STREAM } });
    publishN(broker, 5);
    const r = reader(broker, { prefetch: 2, stream: { offset: { kind: "first" } } });
    expect(r.offsets()).toEqual([0, 1]);
    broker.ack(r.tag, r.got[1]!.deliveryTag, true);
    expect(r.offsets()).toEqual([0, 1, 2, 3]);
    // nack does not requeue on a stream; it only returns the credit
    broker.nack(r.tag, r.got[2]!.deliveryTag, { requeue: true });
    expect(r.offsets()).toEqual([0, 1, 2, 3, 4]);
  });
});

describe("stream retention", () => {
  // https://www.rabbitmq.com/docs/streams#retention
  it("removes whole segments by size, never the active one", () => {
    const { broker, events, advance } = setup();
    broker.declareQueue({ name: "s", arguments: { ...STREAM, "x-max-length-bytes": 500, "x-stream-max-segment-size-bytes": 300 } });
    for (let i = 0; i < 12; i++) {
      publishN(broker, 1);
      advance(200);
    }
    const s = broker.stream("s")!;
    expect(s.firstOffset).toBeGreaterThan(0);
    expect(s.byteCount).toBeLessThanOrEqual(500 + 300);
    expect(events.some((e) => e.type === "retention")).toBe(true);
    // a consumer asking for offset 0 starts at the retention boundary
    expect(reader(broker, { stream: { offset: { kind: "offset", value: 0 } } }).offsets()[0]).toBe(s.firstOffset);
  });

  it("removes segments older than x-max-age when a new segment starts", () => {
    const { broker, advance } = setup();
    broker.declareQueue({ name: "s", arguments: { ...STREAM, "x-max-age": "10s", "x-stream-max-segment-size-bytes": 200 } });
    publishN(broker, 2);
    advance(20_000);
    expect(broker.stream("s")?.firstOffset).toBe(0);
    for (let i = 0; i < 3; i++) {
      publishN(broker, 1);
      advance(200);
    }
    expect(broker.stream("s")?.firstOffset).toBe(2);
  });
});

describe("stream filtering", () => {
  // https://www.rabbitmq.com/docs/stream-filtering
  it("skips chunks without a wanted filter value (from 3.13); a matching chunk is read whole", () => {
    const { broker, events, advance } = setup("3.13");
    broker.declareQueue({ name: "s", arguments: { ...STREAM } });
    publishN(broker, 2, () => ({ "x-stream-filter-value": "emea" }));
    advance(500);
    publishN(broker, 2, (i) => ({ "x-stream-filter-value": i === 0 ? "amer" : "emea" }));
    advance(500);
    publishN(broker, 1);
    const r = reader(broker, { stream: { offset: { kind: "first" }, filters: ["amer"] } });
    expect(r.offsets()).toEqual([2, 3]);
    expect(events.filter((e) => e.type === "chunk-skipped").map((e) => e.type === "chunk-skipped" && e.count)).toEqual([2, 1]);
    const unfiltered = reader(broker, { stream: { offset: { kind: "first" }, filters: ["amer"], matchUnfiltered: true } });
    expect(unfiltered.offsets()).toEqual([2, 3, 4]);
    const old = setup("3.12");
    old.broker.declareQueue({ name: "s", arguments: { ...STREAM } });
    publishN(old.broker, 2, () => ({ "x-stream-filter-value": "emea" }));
    expect(reader(old.broker, { stream: { offset: { kind: "first" }, filters: ["amer"] } }).offsets()).toEqual([0, 1]);
  });
});

describe("stream consumers with a name", () => {
  // https://www.rabbitmq.com/docs/streams#single-active-consumer
  it("single active consumer: one per name reads; the next resumes after the stored offset", () => {
    const { broker } = setup("3.11");
    broker.declareQueue({ name: "s", arguments: { ...STREAM } });
    publishN(broker, 4);
    const opts = { offset: { kind: "first" } as const, name: "app", singleActive: true, trackOffsets: true };
    const a = reader(broker, { prefetch: 2, consumerTag: "a", stream: opts });
    const b = reader(broker, { prefetch: 2, consumerTag: "b", stream: opts });
    expect([a.offsets(), b.offsets()]).toEqual([[0, 1], []]);
    broker.ack("a", a.got[0]!.deliveryTag);
    broker.cancel("a");
    expect(b.offsets()).toEqual([1, 2]);
    expect(broker.stream("s")?.storedOffsets.get("app")).toBe(0);
  });

  it("spreads super stream partitions across the group by partition index", () => {
    const { broker } = setup("3.11");
    for (let i = 0; i < 3; i++) broker.declareQueue({ name: `p-${i}`, arguments: { ...STREAM, "x-stream-partition-order": i } });
    const got = new Map<string, string[]>();
    for (const tag of ["c1", "c2"]) {
      for (let i = 0; i < 3; i++) {
        broker.consume(`p-${i}`, {
          prefetch: 10, consumerTag: `${tag}@${i}`, stream: { offset: { kind: "first" }, name: "g", singleActive: true },
          onDelivery: (d) => got.set(tag, [...(got.get(tag) ?? []), d.queue]),
        });
      }
    }
    for (let i = 0; i < 3; i++) broker.publish("", `p-${i}`);
    expect(got.get("c1")).toEqual(["p-0", "p-2"]);
    expect(got.get("c2")).toEqual(["p-1"]);
  });
});

describe("streams in definitions.json", () => {
  // https://www.rabbitmq.com/docs/definitions, https://www.rabbitmq.com/docs/streams#super-streams
  it("round-trips a stream and a super stream (exchange + partition streams + bindings)", async () => {
    const { ScenarioBuilder } = await import("./builder");
    const { fromDefinitions, toDefinitions } = await import("./definitions");
    const b = new ScenarioBuilder("4.4");
    b.queue("events", { type: "stream", maxAge: "7D", initialOffset: "first" });
    b.queue("orders", { type: "super-stream", partitions: ["eu", "us"], maxLengthBytes: 1000 });
    const defs = toDefinitions(b.done());
    expect(defs["exchanges"]).toContainEqual(expect.objectContaining({ name: "orders", type: "direct", arguments: { "x-super-stream": true } }));
    expect(defs["queues"]).toContainEqual(expect.objectContaining({
      name: "orders-us", arguments: { "x-max-length-bytes": 1000, "x-queue-type": "stream", "x-stream-partition-order": 1 },
    }));
    const back = fromDefinitions(defs, "4.4")!.scenario.topology;
    expect(back.exchanges).toEqual([]);
    expect(back.bindings).toEqual([]);
    expect(back.queues.map((q) => [q.name, q.type, q.partitions, q.maxAge, q.initialOffset, q.maxLengthBytes])).toEqual([
      ["orders", "super-stream", ["eu", "us"], null, null, 1000],
      ["events", "stream", ["0", "1", "2"], "7D", "first", null],
    ]);
  });

  // https://www.rabbitmq.com/docs/streams#initial-offset
  it("x-stream-initial-offset (4.4) sets where consumers without x-stream-offset start", () => {
    const { broker } = setup("4.4");
    broker.declareQueue({ name: "s", arguments: { ...STREAM, "x-stream-initial-offset": "first" } });
    publishN(broker, 3);
    expect(reader(broker).offsets()).toEqual([0, 1, 2]);
    const old = setup("4.3");
    const r = old.broker.declareQueue({ name: "s", arguments: { ...STREAM, "x-stream-initial-offset": "first" } });
    expect(r.warnings).toEqual([{ code: "ignored-in-version", argument: "x-stream-initial-offset" }]);
  });
});
