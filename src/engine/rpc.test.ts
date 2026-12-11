import { describe, expect, it } from "vitest";
import { Broker, type BrokerEvent, type Delivery, DIRECT_REPLY_TO } from "./broker";
import { ScenarioBuilder } from "./builder";
import { AmqpError, ReplyCode } from "./model";
import { Rng } from "./rng";
import { Scheduler } from "./scheduler";
import { Simulation } from "./simulation";

function setup() {
  const scheduler = new Scheduler();
  const broker = new Broker({ version: "4.2", clock: () => scheduler.now, rng: new Rng(1) });
  const events: BrokerEvent[] = [];
  broker.subscribe((e) => events.push(e));
  return { broker, events };
}

function code(fn: () => unknown): number | null {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof AmqpError ? e.code : -1;
  }
}

// https://www.rabbitmq.com/docs/direct-reply-to
describe("direct reply-to", () => {
  it("requires automatic acknowledgements on the reply consumer", () => {
    const { broker } = setup();
    expect(code(() => broker.consume(DIRECT_REPLY_TO, { autoAck: false }))).toBe(ReplyCode.PRECONDITION_FAILED);
  });

  it("refuses reply_to amq.rabbitmq.reply-to without a reply consumer on the channel", () => {
    const { broker } = setup();
    expect(code(() => broker.publish("", "rpc", { replyTo: DIRECT_REPLY_TO }))).toBe(ReplyCode.PRECONDITION_FAILED);
  });

  it("rewrites reply_to to the consumer's address and delivers the reply without a queue", () => {
    const { broker, events } = setup();
    broker.declareQueue({ name: "rpc" });
    const replies: Delivery[] = [];
    const tag = broker.consume(DIRECT_REPLY_TO, { autoAck: true, onDelivery: (d) => replies.push(d) });
    broker.publish("", "rpc", { replyTo: DIRECT_REPLY_TO, correlationId: "c1" }, { replyConsumer: tag });
    const request = broker.get("rpc", true);
    const address = request?.message.properties.replyTo ?? "";
    expect(address).toBe(broker.directReplyAddress(tag));
    expect(address.startsWith(`${DIRECT_REPLY_TO}.`)).toBe(true);
    broker.publish("", address, { correlationId: "c1" });
    expect(replies).toHaveLength(1);
    expect(replies[0]?.message.properties.correlationId).toBe("c1");
    expect(events.some((e) => e.type === "reply-delivered")).toBe(true);
  });

  it("makes a reply unroutable once the requester is gone (returned with mandatory)", () => {
    const { broker } = setup();
    const tag = broker.consume(DIRECT_REPLY_TO, { autoAck: true });
    const address = broker.directReplyAddress(tag) ?? "";
    broker.cancel(tag);
    expect(broker.publish("", address, {}, { mandatory: true })).toMatchObject({ queues: [], returned: true });
  });
});

describe("RPC in the simulation", () => {
  it("a server answers every request through direct reply-to; the client measures the round trip", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("rpc.requests");
    const client = b.producerTo("client", q, { rate: 2, replyTo: DIRECT_REPLY_TO, limit: 10 });
    b.consumer("server", q, { reply: true, processingMs: 200, prefetch: 1 });
    const sim = new Simulation(b.done());
    sim.advanceTo(10000);
    const v = sim.state().producers[client];
    expect(v?.replies).toBe(10);
    expect(v?.replyLatency).toBeCloseTo(200, 0);
    expect(sim.traceSince(0).filter((e) => e.type === "rpc-received")).toHaveLength(10);
  });

  it("replies to a reply queue when reply_to names one", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("rpc.requests");
    const replies = b.queue("client.replies");
    b.producerTo("client", q, { rate: 2, replyTo: replies, limit: 4 });
    b.consumer("server", q, { reply: true, processingMs: 100 });
    const sim = new Simulation(b.done());
    sim.advanceTo(5000);
    expect(sim.state().queues[replies]?.ready).toBe(4);
  });

  it("does not reply without reply_to", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("jobs");
    b.producerTo("app", q, { rate: 2, limit: 3 });
    b.consumer("worker", q, { reply: true, processingMs: 100 });
    const sim = new Simulation(b.done());
    sim.advanceTo(5000);
    expect(sim.traceSince(0).some((e) => e.type === "rpc-reply")).toBe(false);
  });
});
