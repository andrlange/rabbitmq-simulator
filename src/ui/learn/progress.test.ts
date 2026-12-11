import { describe, expect, it } from "vitest";
import { PROGRESS_FORMAT, progressExport, useLearnProgress } from "./progress";

describe("learning progress export", () => {
  it("round-trips through the file format", () => {
    const file = progressExport(["basics"], { "basics/check": true });
    useLearnProgress.getState().reset();
    expect(useLearnProgress.getState().load(JSON.parse(JSON.stringify(file)))).toBe(true);
    expect(useLearnProgress.getState().done).toEqual(["basics"]);
    expect(useLearnProgress.getState().quiz).toEqual({ "basics/check": true });
  });

  it("rejects other files and keeps the current progress", () => {
    useLearnProgress.getState().load(progressExport(["streams"], {}));
    for (const bad of [null, [], { formatVersion: 1 }, { format: PROGRESS_FORMAT, done: [1], quiz: {} }, { format: PROGRESS_FORMAT, done: [], quiz: { a: "yes" } }]) {
      expect(useLearnProgress.getState().load(bad)).toBe(false);
    }
    expect(useLearnProgress.getState().done).toEqual(["streams"]);
  });
});
