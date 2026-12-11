import { describe, expect, it } from "vitest";
import { ScenarioBuilder } from "./builder";
import { isEmptyDiff, versionDiff } from "./versionDiff";

describe("version change diff", () => {
  it("is empty for a plain work queue", () => {
    const b = new ScenarioBuilder("4.2");
    const q = b.queue("work");
    b.producerTo("p", q, { rate: 1 });
    b.consumer("c", q);
    expect(isEmptyDiff(versionDiff(b.done(), "4.2", "3.8"))).toBe(true);
  });

  // https://www.rabbitmq.com/docs/streams
  it("reports a stream that a version before 3.9 cannot declare, and the way back", () => {
    const b = new ScenarioBuilder("4.2");
    const st = b.queue("log", { type: "stream", maxAge: "1D" });
    b.producerTo("p", st, { rate: 1 });
    const s = b.done();
    const down = versionDiff(s, "4.2", "3.8");
    expect(down.added.length).toBeGreaterThan(0);
    expect(down.added.some((i) => i.target === st)).toBe(true);
    const up = versionDiff({ ...s, rabbitmqVersion: "3.8" }, "3.8", "4.2");
    expect(up.resolved.some((i) => i.target === st)).toBe(true);
  });

  // https://www.rabbitmq.com/docs/quorum-queues#poison-message-handling
  it("names the delivery limit default of quorum queues when crossing 4.0", () => {
    const b = new ScenarioBuilder("3.13");
    b.queue("orders", { type: "quorum" });
    const d = versionDiff(b.done(), "3.13", "4.0");
    expect(d.behaviour).toEqual([{ feature: "qq.deliveryLimitDefault20", from: "unavailable", to: "available" }]);
  });

  it("does not name the delivery limit default when the queue sets its own", () => {
    const b = new ScenarioBuilder("3.13");
    b.queue("orders", { type: "quorum", deliveryLimit: 5 });
    expect(versionDiff(b.done(), "3.13", "4.0").behaviour).toEqual([]);
  });

  // https://www.rabbitmq.com/docs/metadata-store
  it("names the metadata store change for clustered scenarios", () => {
    const b = new ScenarioBuilder("4.1");
    b.cluster([null, null, null]);
    b.queue("q", { type: "quorum", deliveryLimit: 5 });
    const d = versionDiff(b.done(), "4.1", "4.2");
    expect(d.behaviour.map((x) => x.feature)).toContain("metadata.khepriDefault");
  });
});
