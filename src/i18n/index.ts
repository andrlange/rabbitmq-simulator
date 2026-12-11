import { type i18n as I18n, createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import de from "./locales/de.json";
import en from "./locales/en.json";
import es from "./locales/es.json";
import fr from "./locales/fr.json";
import it from "./locales/it.json";
import nl from "./locales/nl.json";

export const LANGUAGES = ["en", "de", "es", "it", "fr", "nl"] as const;
export type Language = (typeof LANGUAGES)[number];

export function isLanguage(v: string): v is Language {
  return (LANGUAGES as readonly string[]).includes(v);
}

/** First supported language from the browser preferences, else English. */
export function detectLanguage(): Language {
  for (const tag of navigator.languages) {
    const base = tag.toLowerCase().split("-")[0] ?? "";
    if (isLanguage(base)) return base;
  }
  return "en";
}

export function initI18n(language: Language): I18n {
  const i18n = createInstance();
  void i18n.use(initReactI18next).init({
    resources: {
      en: { translation: en }, de: { translation: de }, es: { translation: es },
      it: { translation: it }, fr: { translation: fr }, nl: { translation: nl },
    },
    lng: language,
    fallbackLng: "en",
    keySeparator: false,
    interpolation: { escapeValue: false },
  });
  return i18n;
}
