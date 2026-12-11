import { useState } from "react";
import { useTranslation } from "react-i18next";
import { RELEASES, type ReleaseArea, type ReleaseItem } from "../../data/releases";
import { versionNumber } from "../../engine/version";
import type { Language } from "../../i18n";
import { usePrefs } from "../prefs";

const AREAS: ReleaseArea[] = ["queues", "streams", "protocols", "cluster", "operations", "removed"];

function itemText(item: ReleaseItem, lang: Language): string {
  return lang === "en" ? item.text.en : (item.text[lang] ?? item.text.en);
}

export function VersionsView() {
  const { t } = useTranslation();
  const { version, language } = usePrefs();
  const [filter, setFilter] = useState<ReleaseArea | "all">("all");
  const monthFmt = new Intl.DateTimeFormat(language, { year: "numeric", month: "long" });

  // Newest first.
  const releases = RELEASES.toReversed().map((r) => ({ ...r, items: r.items.filter((i) => filter === "all" || i.area === filter) })).filter(
    (r) => r.items.length > 0,
  );

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t("versions.title")}</h1>
        <p>{t("versions.subtitle")}</p>
      </div>
      <div className="chips" role="group" aria-label={t("versions.filter")}>
        {(["all", ...AREAS] as const).map((a) => (
          <button key={a} type="button" className="chip" aria-pressed={filter === a} onClick={() => setFilter(a)}>
            {a === "all" ? t("versions.all") : t(`area.${a}`)}
          </button>
        ))}
      </div>
      <div className="vlayout">
        <nav className="vindex" aria-label={t("versions.index")}>
          <ol>
            {releases.map((r) => (
              <li key={r.version}>
                <a href={`#/versions`} className={r.version === version ? "current" : undefined}
                  onClick={(e) => { e.preventDefault(); document.getElementById(`v-${r.version}`)?.scrollIntoView(); }}>
                  {r.version}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <div>
          {releases.map((r) => {
            const future = versionNumber(r.version) > versionNumber(version);
            const [y, m] = r.date.split("-").map(Number);
            return (
              <section key={r.version} id={`v-${r.version}`} className={`vsec${future ? " future" : ""}`} aria-labelledby={`vh-${r.version}`}>
                <header>
                  <h2 id={`vh-${r.version}`}>{r.version}</h2>
                  <time dateTime={r.date}>{monthFmt.format(new Date(y ?? 2000, (m ?? 1) - 1, 1))}</time>
                  {r.version === version && <span className="selected">{t("versions.selected")}</span>}
                </header>
                <ul className="vlist">
                  {r.items.map((item) => (
                    <li key={item.text.en}>
                      <span className={`area${item.area === "removed" ? " removed" : ""}`}>{t(`area.${item.area}`)}</span>
                      <span>
                        {itemText(item, language)}
                        {item.verify && <span className="verify">({t("versions.verify")})</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
