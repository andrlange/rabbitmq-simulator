import { describe, expect, it } from "vitest";
import de from "./locales/de.json";
import en from "./locales/en.json";
import es from "./locales/es.json";
import fr from "./locales/fr.json";
import it_ from "./locales/it.json";
import nl from "./locales/nl.json";

// Every UI string must exist in all six languages.
describe("locales", () => {
  const reference = Object.keys(en).toSorted();
  it.each(Object.entries({ de, es, fr, it: it_, nl }))("%s has the same keys as en", (_lang, dict) => {
    expect(Object.keys(dict).toSorted()).toEqual(reference);
    for (const v of Object.values(dict)) expect(v.trim()).not.toBe("");
  });
});
