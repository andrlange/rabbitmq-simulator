import { describe, expect, it } from "vitest";
import { BASE_ZOOM, MAX_ZOOM, MIN_ZOOM, ZOOM_STEP, zoomPercent } from "./zoom";

describe("canvas zoom scale", () => {
  it("shows the base zoom as 100 %, one step further out than scale 1", () => {
    expect(zoomPercent(BASE_ZOOM)).toBe(100);
    expect(BASE_ZOOM * ZOOM_STEP).toBeCloseTo(1);
    expect(zoomPercent(1)).toBe(120);
  });

  it("returns to exactly 100 % after zooming in and out again", () => {
    let z = BASE_ZOOM;
    for (let i = 0; i < 4; i++) z *= ZOOM_STEP;
    for (let i = 0; i < 4; i++) z /= ZOOM_STEP;
    expect(zoomPercent(z)).toBe(100);
  });

  it("keeps the base inside the zoom limits", () => {
    expect(MIN_ZOOM).toBeLessThan(BASE_ZOOM);
    expect(MAX_ZOOM).toBeGreaterThan(BASE_ZOOM);
  });
});
