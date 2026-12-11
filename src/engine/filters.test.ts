import { describe, expect, it } from "vitest";
import { SqlError, compileSql, propertyFilterMatches } from "./filters";
import type { Message, MessageProperties } from "./model";
import { ScenarioBuilder } from "./builder";
import { Simulation } from "./simulation";

const msg = (routingKey: string, properties: MessageProperties = {}): Message => ({
  id: 1, exchange: "", routingKey, properties, bodySize: 10, publishedAt: 0,
});

// https://www.rabbitmq.com/blog/2024/12/13/amqp-filter-expressions
describe("property filter expressions", () => {
  const m = msg("order.created", { messageId: "o-17", headers: { region: "emea", amount: 120 } });

  it("match properties and application properties; all entries must match", () => {
    expect(propertyFilterMatches({ subject: "order.created", region: "emea" }, m)).toBe(true);
    expect(propertyFilterMatches({ subject: "order.created", region: "amer" }, m)).toBe(false);
    expect(propertyFilterMatches({ amount: 120 }, m)).toBe(true);
    expect(propertyFilterMatches({ missing: "x" }, m)).toBe(false);
  });

  it("support &p: prefix and &s: suffix matching on strings", () => {
    expect(propertyFilterMatches({ subject: "&p:order." }, m)).toBe(true);
    expect(propertyFilterMatches({ "message-id": "&s:-17" }, m)).toBe(true);
    expect(propertyFilterMatches({ subject: "&p:invoice" }, m)).toBe(false);
  });
});

// https://www.rabbitmq.com/blog/2025/09/23/sql-filter-expressions
describe("SQL filter expressions", () => {
  const m = msg("order.created", { messageId: "o-17", priority: 7, headers: { region: "emea", amount: 120, vip: true } });
  const ok = (sql: string): boolean => compileSql(sql).matches(m, 1000);

  it("compare, combine and do arithmetic", () => {
    expect(ok("region = 'emea' AND amount > 100")).toBe(true);
    expect(ok("region = 'amer' OR amount * 2 = 240")).toBe(true);
    expect(ok("NOT (amount >= 200)")).toBe(true);
    expect(ok("amount + 1 <> 121")).toBe(false);
    expect(ok("vip = TRUE")).toBe(true);
  });

  it("read properties and header fields", () => {
    expect(ok("properties.subject LIKE 'order.%'")).toBe(true);
    expect(ok("p.message_id = 'o-17'")).toBe(true);
    expect(ok("h.priority > 5")).toBe(true);
  });

  it("supports LIKE, IN, IS NULL, brackets and UTC()", () => {
    expect(ok("region LIKE 'e_ea'")).toBe(true);
    expect(ok("region NOT LIKE 'a%'")).toBe(true);
    expect(ok("region IN ('emea', 'apac')")).toBe(true);
    expect(ok("region NOT IN ('emea')")).toBe(false);
    expect(ok("missing IS NULL AND region IS NOT NULL")).toBe(true);
    expect(compileSql("[my-key] = 1").matches(msg("", { headers: { "my-key": 1 } }), 0)).toBe(true);
    expect(ok("UTC() = 1000")).toBe(true);
  });

  it("treats unknown values as no match (three-valued logic)", () => {
    expect(ok("missing = 1")).toBe(false);
    expect(ok("NOT (missing = 1)")).toBe(false);
    expect(ok("missing = 1 OR region = 'emea'")).toBe(true);
    expect(ok("region > 5")).toBe(false);
  });

  it("refuses invalid or oversized expressions", () => {
    expect(() => compileSql("region = ")).toThrow(SqlError);
    expect(() => compileSql("region = 'x")).toThrow(SqlError);
    expect(() => compileSql("a = 1 AND ".repeat(60) + "a = 1")).toThrow(SqlError);
    expect(() => compileSql(`a = '${"x".repeat(5000)}'`)).toThrow(SqlError);
  });
});

function runFiltered(version: "4.0" | "4.1" | "4.2", consumer: Partial<Parameters<ScenarioBuilder["consumer"]>[2]>) {
  const b = new ScenarioBuilder(version);
  const st = b.queue("orders", { type: "stream" });
  b.producerTo("emea-shop", st, { rate: 5, limit: 10, headers: { region: "emea", amount: 50 } });
  b.producerTo("amer-shop", st, { rate: 5, limit: 10, headers: { region: "amer", amount: 500 } });
  const c = b.consumer("reader", st, { protocol: "amqp10", prefetch: 10, offset: "first", processingMs: 1, ...consumer });
  const sim = new Simulation(b.done());
  sim.advanceTo(5000);
  return { st: sim.state(), c };
}

describe("AMQP filter expressions in the simulation", () => {
  it("delivers only matching messages with a property filter (4.1)", () => {
    const { st, c } = runFiltered("4.1", { amqpFilter: "property", propertyFilter: { region: "emea" } });
    expect(st.consumers[c]?.delivered).toBe(10);
    expect(st.consumers[c]?.brokerFiltered).toBe(10);
  });

  it("delivers only matching messages with an SQL filter (4.2)", () => {
    const { st, c } = runFiltered("4.2", { amqpFilter: "sql", sqlFilter: "amount > 100 AND region LIKE 'am%'" });
    expect(st.consumers[c]?.delivered).toBe(10);
  });

  it("does not apply a filter the version lacks or an invalid expression", () => {
    const old = runFiltered("4.1", { amqpFilter: "sql", sqlFilter: "amount > 100" });
    expect(old.st.consumers[old.c]?.delivered).toBe(20);
    expect(old.st.issues.some((i) => i.target === old.c && i.code === "stream.filterNotApplied")).toBe(true);
    const bad = runFiltered("4.2", { amqpFilter: "sql", sqlFilter: "amount >" });
    expect(bad.st.consumers[bad.c]?.delivered).toBe(20);
    expect(bad.st.issues.some((i) => i.target === bad.c && i.code === "stream.sqlInvalid")).toBe(true);
  });
});
