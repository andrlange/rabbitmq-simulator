import { describe, expect, it } from "vitest";
import { isAvailable } from "../engine/features";
import { lint } from "../engine/lint";
import { parseScenario } from "../engine/scenario";
import { Simulation } from "../engine/simulation";
import { VERSIONS } from "../engine/version";
import { CATALOG } from "./catalog";

const runnable = CATALOG.filter((e) => e.build !== undefined && e.plannedFor === undefined);

describe("demo catalog", () => {
  it("has unique ids and covers queues, streams and cluster", () => {
    expect(new Set(CATALOG.map((e) => e.id)).size).toBe(CATALOG.length);
    expect(new Set(CATALOG.map((e) => e.area))).toEqual(new Set(["queues", "streams", "cluster"]));
    for (const e of CATALOG) expect(e.build !== undefined || e.plannedFor !== undefined).toBe(true);
  });

  for (const entry of runnable) {
    it(`${entry.id} runs without issues in every version that supports it`, () => {
      for (const v of VERSIONS) {
        if (!entry.requires.every((f) => isAvailable(f, v))) continue;
        const s = entry.build!(v);
        expect(parseScenario(JSON.parse(JSON.stringify(s)))).toEqual({ ok: true, scenario: s });
        const sim = new Simulation(s);
        expect(sim.issues, `${entry.id} @ ${v}`).toEqual([]);
        expect(sim.advanceTo(20000, 200000)).toBe(true);
        const st = sim.state();
        const published = Object.values(st.producers).reduce((n, p) => n + p.published, 0);
        expect(published, `${entry.id} @ ${v}`).toBeGreaterThan(0);
      }
    });
  }

  // Collecting queues without consumers are intentional: messages stay there to be inspected.
  it("only demos with collecting queues carry lint hints", () => {
    const hinted = runnable.filter((e) => lint(e.build!("4.4")).length > 0).map((e) => e.id);
    expect(hinted).toEqual(["alternate-exchange", "overflow-dlx", "ttl-expiry"]);
  });
});
