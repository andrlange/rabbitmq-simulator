import { type Language, isLanguage } from "../i18n";

/**
 * Static pages link into the app with the language of the page: `#/learn/exchanges?lang=de`.
 * Returns that language and the address without it; other addresses stay as they are.
 */
export function startLanguage(hash: string): { language: Language | null; hash: string } {
  const at = hash.startsWith("#/") ? hash.indexOf("?") : -1;
  if (at < 0) return { language: null, hash };
  const lang = new URLSearchParams(hash.slice(at + 1)).get("lang") ?? "";
  return { language: isLanguage(lang) ? lang : null, hash: hash.slice(0, at) };
}
