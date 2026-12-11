import { describe, expect, it } from "vitest";
import { CATALOG } from "../data/catalog";
import { decodeShare, encodeShare, isShareHash } from "./share";

describe("share links", () => {
  it("round-trips a scenario through the URL fragment", async () => {
    const s = CATALOG.find((e) => e.id === "topics")!.build!("4.4");
    const hash = await encodeShare(s);
    expect(isShareHash(hash)).toBe(true);
    expect(hash).toMatch(/^#s=[A-Za-z0-9_-]+$/);
    expect(await decodeShare(hash)).toEqual({ ok: true, scenario: s });
  });

  it("reports broken links", async () => {
    expect((await decodeShare("#s=!!!")).ok).toBe(false);
  });
});
