import { describe, expect, it } from "vitest";
import { LANGUAGES } from "../../i18n";
import { CATALOG } from "../catalog";
import { DIAGRAMS, LEARN, LEARN_PARTS } from ".";
import type { Block, LearnChapter } from "./types";

const EN = LEARN.en;

/** Language-independent fingerprint of a block: everything except the translated text. */
function shape(b: Block): unknown {
  switch (b.kind) {
    case "p": return { kind: b.kind };
    case "list": return { kind: b.kind, n: b.items.length, ordered: b.ordered ?? false };
    case "box": return { kind: b.kind, box: b.box, n: b.body.length, feature: b.feature ?? null };
    case "diagram": return { kind: b.kind, diagram: b.diagram, layers: Object.keys(b.layers ?? {}).toSorted() };
    case "demo": return { kind: b.kind, demo: b.demo };
    case "quiz": return { kind: b.kind, n: b.options.length, answer: b.answer };
    case "table": return { kind: b.kind, head: b.head.length, rows: b.rows.map((r) => r.length) };
    case "terms": return { kind: b.kind, n: b.terms.length };
    default: return null;
  }
}

function texts(c: LearnChapter): string[] {
  return c.sections.flatMap((s) => [s.title, ...s.points, ...s.blocks.flatMap((b): string[] => {
    switch (b.kind) {
      case "p": return [b.text];
      case "list": return b.items;
      case "box": return [b.title, ...b.body];
      case "diagram": return [b.caption, b.text];
      case "demo": return [b.text];
      case "quiz": return [b.question, ...b.options, b.why];
      case "table": return [...b.head, ...b.rows.flat()];
      case "terms": return b.terms.flat();
      default: return [];
    }
  })]);
}

const codeSpans = (c: LearnChapter): string[] => texts(c).flatMap((t) => t.match(/`[^`]*`/g) ?? []).toSorted();

describe("learning path content", () => {
  it("has the same structure in every language", () => {
    for (const lang of LANGUAGES) {
      const other = LEARN[lang];
      expect(other.map((c) => [c.id, c.part, c.minutes]), lang).toEqual(EN.map((c) => [c.id, c.part, c.minutes]));
      EN.forEach((c, i) => {
        const o = other[i];
        expect(o?.sections.map((s) => [s.id, s.points.length, s.blocks.map(shape)]), `${lang}/${c.id}`).toEqual(
          c.sections.map((s) => [s.id, s.points.length, s.blocks.map(shape)]),
        );
        // Values in backticks (routing keys, arguments) are never translated.
        if (o) expect(codeSpans(o), `${lang}/${c.id}`).toEqual(codeSpans(c));
      });
    }
  });

  it("uses unique chapter and section ids and known parts", () => {
    expect(new Set(EN.map((c) => c.id)).size).toBe(EN.length);
    for (const c of EN) {
      expect(LEARN_PARTS).toContain(c.part);
      expect(new Set(c.sections.map((s) => s.id)).size, c.id).toBe(c.sections.length);
    }
  });

  it("references existing demos, diagrams and diagram layers", () => {
    for (const c of EN) {
      for (const s of c.sections) {
        for (const b of s.blocks) {
          if (b.kind === "demo") expect(CATALOG.some((e) => e.id === b.demo), b.demo).toBe(true);
          if (b.kind === "diagram") {
            const d = DIAGRAMS[b.diagram];
            expect(d, b.diagram).toBeDefined();
            expect(Object.keys(b.layers ?? {}).toSorted(), b.diagram).toEqual((d?.layers ?? []).toSorted());
          }
          if (b.kind === "quiz") expect(b.answer >= 0 && b.answer < b.options.length, `${c.id}/${s.id}`).toBe(true);
        }
      }
    }
  });

  it("has diagram edges between existing nodes", () => {
    for (const [id, d] of Object.entries(DIAGRAMS)) {
      const nodes = new Set(d.nodes.map((n) => n.id));
      for (const e of d.edges) expect(nodes.has(e.from) && nodes.has(e.to), `${id}: ${e.from}→${e.to}`).toBe(true);
      for (const item of [...d.nodes, ...d.edges]) {
        for (const l of [item.layer, item.unless]) if (l !== undefined) expect(d.layers, id).toContain(l);
      }
    }
  });

  it("links only to existing chapters or https pages", () => {
    const sections = new Set(EN.flatMap((c) => [c.id, ...c.sections.map((s) => `${c.id}/${s.id}`)]));
    for (const lang of LANGUAGES) {
      for (const c of LEARN[lang]) {
        for (const t of texts(c)) {
          for (const m of t.matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g)) {
            const target = m[1] ?? "";
            if (target.startsWith("learn:")) expect(sections.has(target.slice(6)), `${lang}: ${target}`).toBe(true);
            else expect(target.startsWith("https://www.rabbitmq.com/"), `${lang}: ${target}`).toBe(true);
          }
        }
      }
    }
  });
});
