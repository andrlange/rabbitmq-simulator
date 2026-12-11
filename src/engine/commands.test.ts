import { describe, expect, it } from "vitest";
import { ScenarioBuilder } from "./builder";
import { shellQuote, toCommands, toPolicyJson } from "./commands";

function scenario() {
  const b = new ScenarioBuilder("4.2");
  const x = b.exchange("orders", "topic");
  const q = b.queue("it's orders", { type: "quorum", deliveryLimit: 5 });
  b.bind(x, q, "order.#");
  b.producer("p", x, { routingKeys: ["order.new"] });
  const s = b.done();
  s.policies.push({ id: "pol1", name: "ttl", pattern: "^orders", applyTo: "queues", priority: 2, definition: { "message-ttl": 60000 }, operator: false });
  s.policies.push({ id: "pol2", name: "cap", pattern: ".*", applyTo: "queues", priority: 0, definition: { "max-length": 100000 }, operator: true });
  return s;
}

describe("command export", () => {
  it("quotes shell values safely", () => {
    expect(shellQuote("orders")).toBe("orders");
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
    expect(shellQuote('{"a":1}')).toBe(`'{"a":1}'`);
    expect(shellQuote("a b")).toBe("'a b'");
  });

  // https://www.rabbitmq.com/docs/management-cli
  it("declares exchanges, queues and bindings with rabbitmqadmin", () => {
    const sh = toCommands(scenario());
    expect(sh.startsWith("#!/bin/sh\n")).toBe(true);
    expect(sh).toContain("rabbitmqadmin --vhost=/ declare exchange name=orders type=topic durable=true auto_delete=false internal=false");
    expect(sh).toContain(`rabbitmqadmin --vhost=/ declare queue 'name=it'\\''s orders' durable=true auto_delete=false 'arguments={"x-queue-type":"quorum","x-delivery-limit":5}'`);
    expect(sh).toContain(`declare binding source=orders 'destination=it'\\''s orders' destination_type=queue 'routing_key=order.#'`);
  });

  // https://www.rabbitmq.com/docs/parameters#policies
  it("sets policies and operator policies with rabbitmqctl", () => {
    const sh = toCommands(scenario());
    expect(sh).toContain(`rabbitmqctl set_policy -p / --priority 2 --apply-to queues ttl '^orders' '{"message-ttl":60000}'`);
    expect(sh).toContain(`rabbitmqctl set_operator_policy -p / --priority 0 --apply-to queues cap '.*' '{"max-length":100000}'`);
  });

  it("exports policies as JSON", () => {
    const j: unknown = JSON.parse(toPolicyJson(scenario()));
    expect(j).toMatchObject({ policies: [{ name: "ttl" }], operator_policies: [{ name: "cap" }] });
  });
});
