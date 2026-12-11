import { describe, expect, it } from "vitest";
import { headersMatch } from "./headers";

// https://www.rabbitmq.com/docs/exchanges#headers
describe("headersMatch", () => {
  const h = { format: "pdf", type: "report", "x-tenant": "a" };

  it("all requires every argument", () => {
    expect(headersMatch({ "x-match": "all", format: "pdf", type: "report" }, h)).toBe(true);
    expect(headersMatch({ "x-match": "all", format: "pdf", type: "log" }, h)).toBe(false);
  });

  it("defaults to all", () => {
    expect(headersMatch({ format: "pdf", type: "log" }, h)).toBe(false);
  });

  it("any requires one argument", () => {
    expect(headersMatch({ "x-match": "any", format: "zip", type: "report" }, h)).toBe(true);
    expect(headersMatch({ "x-match": "any", format: "zip" }, h)).toBe(false);
  });

  it("ignores x- arguments unless *-with-x", () => {
    expect(headersMatch({ "x-match": "all", "x-tenant": "b", format: "pdf" }, h)).toBe(true);
    expect(headersMatch({ "x-match": "all-with-x", "x-tenant": "b", format: "pdf" }, h)).toBe(false);
    expect(headersMatch({ "x-match": "any-with-x", "x-tenant": "a" }, h)).toBe(true);
  });

  it("null binding value only checks presence", () => {
    expect(headersMatch({ format: null }, h)).toBe(true);
    expect(headersMatch({ missing: null }, h)).toBe(false);
  });

  it("with no comparable arguments all matches and any does not", () => {
    expect(headersMatch({ "x-match": "all" }, h)).toBe(true);
    expect(headersMatch({ "x-match": "any" }, h)).toBe(false);
  });

  it("compares arrays deeply", () => {
    expect(headersMatch({ tags: ["a", "b"] }, { tags: ["a", "b"] })).toBe(true);
    expect(headersMatch({ tags: ["a", "b"] }, { tags: ["b", "a"] })).toBe(false);
  });
});
