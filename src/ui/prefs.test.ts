import { afterEach, describe, expect, it, vi } from "vitest";

/** A fresh preference store in a browser with this `localStorage`. */
async function prefsWith(localStorage: unknown) {
  vi.resetModules();
  vi.stubGlobal("window", { localStorage });
  return (await import("./prefs")).usePrefs;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("preferences without working storage", () => {
  // The app sets the language from the address before it renders: an exception there stops the start.
  it("applies a change when the browser refuses to store it", async () => {
    const prefs = await prefsWith({
      getItem: () => null,
      setItem: () => { throw new DOMException("full", "QuotaExceededError"); },
      removeItem: () => {},
    });
    expect(() => prefs.getState().setLanguage("de")).not.toThrow();
    expect(prefs.getState().language).toBe("de");
  });

  it("applies a change when there is no storage at all", async () => {
    const prefs = await prefsWith(null);
    expect(() => prefs.getState().setLanguage("de")).not.toThrow();
    expect(prefs.getState().language).toBe("de");
  });

  it("still stores and restores preferences when storage works", async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
      removeItem: (k: string) => { data.delete(k); },
    };
    (await prefsWith(storage)).getState().setLanguage("fr");
    expect((await prefsWith(storage)).getState().language).toBe("fr");
  });
});
