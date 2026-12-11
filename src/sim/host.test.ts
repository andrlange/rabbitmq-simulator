import { describe, expect, it } from "vitest";
import { ScenarioBuilder } from "../engine/builder";
import { SimHost } from "./host";
import { type HostSnapshot, type SimCommand, isSimCommand } from "./protocol";

/** A host on a fake clock: `run(ms)` lets wall time pass and fires the host's timer. */
function harness() {
  let now = 0;
  let timer: (() => void) | null = null;
  let last: HostSnapshot | null = null;
  const host = new SimHost({
    now: () => now,
    setTimer: (fn) => { timer = fn; return () => { timer = null; }; },
    post: (m) => { if (m.type === "snapshot") last = m.snapshot; },
  });
  const run = (ms: number): void => {
    for (let t = 0; t < ms; t += 33) {
      now += 33;
      const fn = timer;
      timer = null;
      fn?.();
    }
  };
  const snap = (): HostSnapshot => {
    if (last === null) throw new Error("no snapshot");
    return last;
  };
  return { host, run, snap };
}

function scenario() {
  const b = new ScenarioBuilder("4.2");
  const q = b.queue("work");
  const p = b.producerTo("api", q, { rate: 20, pattern: "poisson" });
  const c = b.consumer("worker", q, { processingMs: 80, failureRate: 0.2, processing: "exponential" });
  return { s: b.done(), p, c, q };
}

/** The parts of a snapshot that describe the simulated world. */
function world(x: HostSnapshot) {
  return { time: x.time, queues: x.queues, producers: x.producers, consumers: x.consumers, bindings: x.bindings };
}

describe("simulation host", () => {
  it("accepts every command type from the UI thread", () => {
    const all: SimCommand[] = [
      { type: "play" }, { type: "pause" }, { type: "step" }, { type: "reset" }, { type: "speed", speed: 2 },
      { type: "publish", producerId: "p1" }, { type: "consumer", consumerId: "c1", active: false }, { type: "purge", queueId: "q1" },
      { type: "cluster", action: "stop", node: "n1" }, { type: "seek", time: 0 },
    ];
    for (const c of all) expect(isSimCommand(c)).toBe(true);
    expect(isSimCommand({ type: "nope" })).toBe(false);
  });

  it("travels back in time and replays the same run, user actions included", () => {
    const { s, p, c } = scenario();
    const { host, run, snap } = harness();
    host.handle({ type: "load", scenario: s });
    host.handle({ type: "play" });
    run(3000);
    host.handle({ type: "publish", producerId: p });
    host.handle({ type: "consumer", consumerId: c, active: false });
    run(2000);
    host.handle({ type: "pause" });
    const end = world(snap());
    expect(snap().horizon).toBe(end.time);

    host.handle({ type: "seek", time: 1000 });
    expect(snap().time).toBe(1000);
    expect(snap().producers[p]?.published).toBeLessThan(end.producers[p]?.published ?? 0);
    host.handle({ type: "seek", time: end.time });
    expect(world(snap())).toEqual(end);
  });

  it("drops the recorded future when the user acts after travelling back", () => {
    const { s, p } = scenario();
    const { host, run, snap } = harness();
    host.handle({ type: "load", scenario: s });
    host.handle({ type: "play" });
    run(2000);
    host.handle({ type: "pause" });
    for (let i = 0; i < 5; i++) host.handle({ type: "publish", producerId: p });
    const t = snap().time;
    const original = snap().producers[p]?.published ?? 0;
    host.handle({ type: "seek", time: 500 });
    host.handle({ type: "publish", producerId: p });
    host.handle({ type: "seek", time: t });
    // The five manual publishes at 2 s were replaced by one at 0.5 s.
    expect(snap().producers[p]?.published).toBe(original - 4);
    // Reset forgets the journal and the seek range.
    host.handle({ type: "reset" });
    host.handle({ type: "seek", time: t });
    expect(snap().time).toBe(0);
  });
});
