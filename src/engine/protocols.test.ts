import { describe, expect, it } from "vitest";
import { ScenarioBuilder } from "./builder";
import { Simulation, mqttSubscriptionQueue, mqttToRoutingKey } from "./simulation";

const firstId = (o: Record<string, unknown>): string => Object.keys(o)[0] ?? "";

describe("MQTT topic translation", () => {
  // https://www.rabbitmq.com/docs/mqtt#topic-level-separator-and-wildcards
  it("swaps / and . and turns + into *", () => {
    expect(mqttToRoutingKey("sensors/kitchen/temp")).toBe("sensors.kitchen.temp");
    expect(mqttToRoutingKey("v1.2/state")).toBe("v1/2.state");
    expect(mqttToRoutingKey("sensors/+/temp", true)).toBe("sensors.*.temp");
    expect(mqttToRoutingKey("sensors/#", true)).toBe("sensors.#");
  });

  it("names the subscription queue after client id and QoS", () => {
    expect(mqttSubscriptionQueue("dev1", 1)).toBe("mqtt-subscription-dev1qos1");
  });
});

function iot(qos: 0 | 1, version: "3.13" | "4.2" | "3.12" = "4.2") {
  const b = new ScenarioBuilder(version);
  const x = b.exchange("amq.topic", "topic");
  b.producer("sensor", x, { protocol: "mqtt311", routingKeys: ["home/kitchen/temp"], pattern: "manual", mqttQos: qos });
  const c = b.consumer("dashboard", null, { protocol: "mqtt311", subscribeTo: x, topicFilters: ["home/+/temp"], mqttQos: qos });
  return { s: b.done(), c };
}
describe("MQTT clients", () => {


  // https://www.rabbitmq.com/docs/mqtt#how-it-works
  it("a subscription declares a queue bound to the topic exchange with the translated filter", () => {
    const { s, c } = iot(1);
    const sim = new Simulation(s);
    const st = sim.state();
    expect(st.consumers[c]?.subscription).toBe("mqtt-subscription-dashboardqos1");
    expect(sim.traceSince(0).some((e) => e.type === "subscribed")).toBe(true);
    sim.publishOnce(firstId(st.producers));
    sim.advanceTo(1000);
    expect(sim.state().consumers[c]?.acked).toBe(1);
  });

  // https://www.rabbitmq.com/docs/mqtt#durability
  it("QoS 0 subscribers get deliveries without acknowledgements", () => {
    const { s, c } = iot(0);
    const sim = new Simulation(s);
    sim.publishOnce(firstId(sim.state().producers));
    sim.advanceTo(1000);
    const v = sim.state().consumers[c];
    expect(v?.delivered).toBe(1);
    expect(v?.acked).toBe(0);
  });

  it("QoS 1 messages are persistent, QoS 0 messages are not", () => {
    for (const qos of [0, 1] as const) {
      const { s } = iot(qos);
      for (const c of s.clients.consumers) c.active = false;
      const sim = new Simulation(s);
      sim.publishOnce(firstId(sim.state().producers));
      const q = sim.broker.queue(`mqtt-subscription-dashboardqos${qos}`);
      expect(q?.peek()?.message.properties.deliveryMode).toBe(qos === 1 ? 2 : 1);
    }
  });

  it("uses quorum queues for QoS 1 when mqtt.durable_queue_type is quorum", () => {
    const { s } = iot(1);
    s.broker.mqttDurableQueueType = "quorum";
    const sim = new Simulation(s);
    expect(sim.state().issues).toEqual([]);
    expect(sim.broker.queue("mqtt-subscription-dashboardqos1")?.type).toBe("quorum");
  });

  it("MQTT 5 needs RabbitMQ 3.13", () => {
    const b = new ScenarioBuilder("3.12");
    const x = b.exchange("amq.topic", "topic");
    const p = b.producer("sensor", x, { protocol: "mqtt5", routingKeys: ["a/b"] });
    const sim = new Simulation(b.done());
    expect(sim.state().issues.some((i) => i.target === p && i.code === "protocol.unavailable")).toBe(true);
  });

  it("an MQTT publisher needs a topic exchange", () => {
    const b = new ScenarioBuilder("4.2");
    const x = b.exchange("orders", "direct");
    const p = b.producer("sensor", x, { protocol: "mqtt311", routingKeys: ["a/b"] });
    const sim = new Simulation(b.done());
    expect(sim.state().issues.some((i) => i.target === p && i.code === "protocol.mqttNeedsTopic")).toBe(true);
  });

  it("MQTT subscribers never nack, even with a failure rate", () => {
    const b = new ScenarioBuilder("4.2");
    const x = b.exchange("amq.topic", "topic");
    b.producer("sensor", x, { protocol: "mqtt311", routingKeys: ["t"], pattern: "manual" });
    const c = b.consumer("sub", null, { protocol: "mqtt311", subscribeTo: x, topicFilters: ["#"], failureRate: 1 });
    const sim = new Simulation(b.done());
    sim.publishOnce(firstId(sim.state().producers));
    sim.advanceTo(1000);
    expect(sim.state().consumers[c]?.acked).toBe(1);
    expect(sim.state().consumers[c]?.requeued).toBe(0);
  });
});

function amqp10(onFailure: "released" | "modified" | "reject") {
  const b = new ScenarioBuilder("4.2");
  const q = b.queue("jobs", { type: "quorum", deliveryLimit: 2 });
  b.producerTo("app", q, { protocol: "amqp10", pattern: "manual" });
  const c = b.consumer("worker", q, { protocol: "amqp10", failureRate: 1, onFailure, processingMs: 10 });
  const sim = new Simulation(b.done());
  sim.publishOnce(firstId(sim.state().producers));
  return { sim, c, q };
}
describe("AMQP 1.0 outcomes", () => {


  // https://www.rabbitmq.com/docs/amqp#outcomes
  it("released returns the message without counting a failed delivery", () => {
    const { sim, c, q } = amqp10("released");
    sim.advanceTo(200);
    expect(sim.state().consumers[c]?.requeued).toBeGreaterThan(3);
    expect(sim.state().queues[q]?.deadLettered ?? 0).toBe(0);
  });

  it("modified (delivery-failed) counts towards the delivery limit", () => {
    const { sim, c } = amqp10("modified");
    sim.advanceTo(200);
    // Two returns stay under the limit of 2; the third exceeds it and the message leaves the queue.
    expect(sim.state().consumers[c]?.requeued).toBe(3);
    expect(sim.traceSince(0).some((e) => e.type === "discarded" || e.type === "dead-lettered")).toBe(true);
  });

  it("rejected dead-letters the message at once", () => {
    const { sim, c } = amqp10("reject");
    sim.advanceTo(200);
    expect(sim.state().consumers[c]?.rejected).toBe(1);
    expect(sim.state().consumers[c]?.requeued).toBe(0);
  });

  it("an unroutable AMQP 1.0 message is settled as released, not returned", () => {
    const b = new ScenarioBuilder("4.2");
    const x = b.exchange("nowhere", "direct");
    b.producer("app", x, { protocol: "amqp10", routingKeys: ["x"], pattern: "manual", mandatory: true });
    const sim = new Simulation(b.done());
    sim.publishOnce(firstId(sim.state().producers));
    expect(sim.traceSince(0).some((e) => e.type === "unroutable-released")).toBe(true);
  });

  it("AMQP 1.0 clients need RabbitMQ 4.0", () => {
    const b = new ScenarioBuilder("3.13");
    const q = b.queue("jobs");
    const p = b.producerTo("app", q, { protocol: "amqp10" });
    const sim = new Simulation(b.done());
    expect(sim.state().issues.some((i) => i.target === p && i.code === "protocol.unavailable")).toBe(true);
  });
});

describe("stream protocol clients", () => {
  // https://www.rabbitmq.com/docs/stream
  it("only work with streams", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("jobs");
    const c = b.consumer("reader", q, { protocol: "stream" });
    const sim = new Simulation(b.done());
    expect(sim.state().issues.some((i) => i.target === c && i.code === "protocol.streamOnly")).toBe(true);
  });

  it("read a stream with confirms and acknowledgements implied", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("events", { type: "stream" });
    b.producerTo("app", q, { protocol: "stream", pattern: "manual", persistent: false });
    const c = b.consumer("reader", q, { protocol: "stream", offset: "first", autoAck: true, prefetch: 10 });
    const sim = new Simulation(b.done());
    sim.publishOnce(firstId(sim.state().producers));
    sim.advanceTo(1000);
    expect(sim.state().issues).toEqual([]);
    expect(sim.state().consumers[c]?.delivered).toBe(1);
  });
});
