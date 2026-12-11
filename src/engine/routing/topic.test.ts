import { describe, expect, it } from "vitest";
import { topicMatches } from "./topic";

// https://www.rabbitmq.com/tutorials/tutorial-five-python (topic exchange semantics)
describe("topicMatches", () => {
  it.each([
    ["order.*.created", "order.eu.created", true],
    ["order.*.created", "order.eu.x.created", false],
    ["order.#", "order", true],
    ["order.#", "order.eu.created", true],
    ["#", "", true],
    ["#", "anything.at.all", true],
    ["*", "", true],
    ["*", "a.b", false],
    ["#.created", "created", true],
    ["#.created", "order.eu.created", true],
    ["a.#.b", "a.b", true],
    ["a.#.b", "a.x.y.b", true],
    ["a.#.#.b", "a.b", true],
    ["a.*.#", "a", false],
    ["a.*.#", "a.b", true],
    ["a..b", "a..b", true],
    ["a.*.b", "a..b", true],
    ["", "", true],
    ["", "a", false],
    ["order.eu", "order.eu", true],
  ])("%s ~ %s => %s", (pattern, key, expected) => {
    expect(topicMatches(pattern, key)).toBe(expected);
  });
});
