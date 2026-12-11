import type { Language } from "../../i18n";
import { DE } from "./de";
import { EN } from "./en";
import { ES } from "./es";
import { FR } from "./fr";
import { IT } from "./it";
import { NL } from "./nl";
import type { LearnChapter, LearnPart } from "./types";

export type { Block, BoxKind, LearnChapter, LearnPart, LearnSection } from "./types";
export { DIAGRAMS } from "./diagrams";

export const LEARN: Record<Language, LearnChapter[]> = { en: EN, de: DE, es: ES, it: IT, fr: FR, nl: NL };

export const LEARN_PARTS: LearnPart[] = ["basics", "queues", "streams", "cluster", "appendix"];

export function learnChapters(lang: Language): LearnChapter[] {
  return LEARN[lang];
}
