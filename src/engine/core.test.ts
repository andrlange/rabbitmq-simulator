import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURES, type FeatureInfo, featureStatus, isAvailable } from "./features";
import { Rng } from "./rng";
import { Scheduler } from "./scheduler";
import { VERSIONS, versionNumber } from "./version";

describe("versions and features", () => {
  it("orders versions numerically (3.10 > 3.9)", () => {
    expect(versionNumber("3.10")).toBeGreaterThan(versionNumber("3.9"));
    const nums = VERSIONS.map(versionNumber);
    expect(nums.toSorted((a, b) => a - b)).toEqual(nums);
  });

  it("gates features by since / deprecated / removed", () => {
    expect(featureStatus("queue.quorum", "3.7")).toBe("unavailable");
    expect(featureStatus("queue.quorum", "3.8")).toBe("available");
    expect(featureStatus("queue.classic.mirroring", "3.13")).toBe("deprecated");
    expect(isAvailable("queue.classic.mirroring", "3.13")).toBe(true);
    expect(featureStatus("queue.classic.mirroring", "4.0")).toBe("removed");
    expect(isAvailable("qq.priorities2", "4.3")).toBe(false);
    expect(isAvailable("qq.priorities32", "4.3")).toBe(true);
  });

  it("only references known versions", () => {
    const all: FeatureInfo[] = Object.values(FEATURES);
    for (const f of all) {
      for (const v of [f.since, f.removed, f.deprecated]) {
        if (v !== undefined) expect(VERSIONS).toContain(v);
      }
    }
  });
});

describe("Rng", () => {
  it("is deterministic per seed", () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const c = new Rng(43);
    const sa = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(sa);
    expect(Array.from({ length: 5 }, () => c.next())).not.toEqual(sa);
    expect(sa.every((x) => x >= 0 && x < 1)).toBe(true);
  });
});

describe("Scheduler", () => {
  it("runs events in time order, ties in insertion order", () => {
    const s = new Scheduler();
    const out: string[] = [];
    s.at(20, () => out.push("c"));
    s.at(10, () => out.push("a"));
    s.at(10, () => out.push("b"));
    const x = s.at(15, () => out.push("cancelled"));
    s.cancel(x);
    s.runUntil(100);
    expect(out).toEqual(["a", "b", "c"]);
    expect(s.now).toBe(100);
  });

  it("lets events schedule follow-ups", () => {
    const s = new Scheduler();
    const times: number[] = [];
    const tick = (): void => {
      times.push(s.now);
      if (times.length < 3) s.after(5, tick);
    };
    s.at(0, tick);
    s.runUntil(50);
    expect(times).toEqual([0, 5, 10]);
  });
});

describe("engine purity", () => {
  // Determinism guard: the engine must not read wall-clock time or global randomness.
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) files.push(p);
    }
  };
  walk(join(import.meta.dirname, "."));

  it.each(files)("%s uses no Math.random / Date.now / performance.now", (file) => {
    const src = readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(src).not.toMatch(/Math\.random|Date\.now|performance\.now|new Date\(/);
  });
});

describe("murmur3", () => {
  // Reference values of MurmurHash3_x86_32 (seed 0) from the original implementation.
  it("matches the reference implementation", async () => {
    const { murmur3 } = await import("./routing/murmur3");
    expect(murmur3("", 0)).toBe(0);
    expect(murmur3("", 1)).toBe(0x514e28b7);
    expect(murmur3("hello", 0)).toBe(0x248bfa47);
    expect(murmur3("Hello, world!", 0)).toBe(0xc0363e43);
  });
});
