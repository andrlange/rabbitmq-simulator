/**
 * Learning path content model. One content tree per language with identical structure
 * (ids, block kinds, demo/diagram/feature references); a test enforces the parity.
 *
 * Inline text supports `code`, **bold** and [links](target): a target starting with
 * "learn:" points to a chapter (learn:streams or learn:streams/offsets), anything else
 * must be an https URL (opened in a new tab).
 */
import type { FeatureId } from "../../engine/features";

export type LearnPart = "basics" | "queues" | "streams" | "cluster" | "appendix";

/** note = general hint, keep = remember this, differs = version or type difference, more = read further. */
export type BoxKind = "note" | "keep" | "differs" | "more";

export type Block =
  | { kind: "p"; text: string }
  | { kind: "list"; items: string[]; ordered?: boolean }
  | { kind: "box"; box: BoxKind; title: string; body: string[]; feature?: FeatureId }
  | { kind: "diagram"; diagram: string; caption: string; text: string; layers?: Record<string, string> }
  | { kind: "demo"; demo: string; text: string }
  | { kind: "quiz"; question: string; options: string[]; answer: number; why: string }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "terms"; terms: Array<[string, string]> };

export interface LearnSection {
  id: string;
  title: string;
  /** Two to four short key points: the slide body in presentation mode. */
  points: string[];
  blocks: Block[];
}

export interface LearnChapter {
  id: string;
  part: LearnPart;
  title: string;
  /** One or two sentences under the chapter title. */
  lead: string;
  minutes: number;
  sections: LearnSection[];
}
