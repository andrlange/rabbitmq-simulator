import { describe, expect, it } from "vitest";
import { startLanguage } from "./startLanguage";

describe("language in the address (links from the static pages)", () => {
  it("reads the language and removes it from the address", () => {
    expect(startLanguage("#/learn/exchanges?lang=de")).toEqual({ language: "de", hash: "#/learn/exchanges" });
  });

  it("ignores unknown languages but still cleans the address", () => {
    expect(startLanguage("#/learn?lang=xx")).toEqual({ language: null, hash: "#/learn" });
  });

  it("leaves share links and other addresses alone", () => {
    for (const hash of ["", "#/learn/exchanges", "#s=abc?lang=de", "#workspace"]) expect(startLanguage(hash)).toEqual({ language: null, hash });
  });
});
