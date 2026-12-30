import { describe, expect, it } from "vitest";
import { parseInline, plain } from "./markup";

const TEXT = "Use `a<b` and **now** [x](learn:streams/offsets).";

describe("inline markup of the learning content", () => {
  it("splits text into code, bold, links and plain text", () => {
    expect(parseInline(TEXT)).toEqual([
      { kind: "text", text: "Use " },
      { kind: "code", text: "a<b" },
      { kind: "text", text: " and " },
      { kind: "bold", text: "now" },
      { kind: "text", text: " " },
      { kind: "link", text: "x", target: "learn:streams/offsets" },
      { kind: "text", text: "." },
    ]);
  });

  it("returns the plain text without markup", () => {
    expect(plain(TEXT)).toBe("Use a<b and now x.");
  });
});
