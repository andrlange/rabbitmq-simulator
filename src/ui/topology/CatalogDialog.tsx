/** Demo catalog and scenarios saved in the browser. */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CATALOG, type CatalogArea, type CatalogEntry, catalogText } from "../../data/catalog";
import { parseScenario } from "../../engine/scenario";
import { type StoredScenario, deleteScenario, listScenarios, storeScenario } from "../../persistence/db";
import { announce } from "../announce";
import { usePrefs } from "../prefs";
import { useEditor } from "./editor";
import { gateReason } from "./gate";
import { loadDemo, openCatalog, openScenario, useSession } from "./session";

const AREAS: CatalogArea[] = ["queues", "streams", "integration", "cluster"];
const close = (): void => openCatalog(false);

function Entry({ e, onLoaded }: { e: CatalogEntry; onLoaded: () => void }) {
  const { t } = useTranslation();
  const version = usePrefs((s) => s.version);
  const language = usePrefs((s) => s.language);
  const origin = useEditor((s) => s.origin);
  const gate = e.requires.map((f) => gateReason(t, f, version)).find((r) => r !== null) ?? null;
  const reason = e.plannedFor !== undefined ? t(`catalog.planned${e.plannedFor}`) : gate !== null ? t("catalog.needsVersion", { reason: gate, version }) : null;
  return (
    <li className={`cat-entry${reason ? " disabled" : ""}`}>
      <div>
        <h4 id={`cat-${e.id}`}>{catalogText(e.title, language)}{origin === e.id && <span className="badge">{t("catalog.loaded")}</span>}</h4>
        <p>{catalogText(e.summary, language)}</p>
        <p className="muted"><span className="watch">{t("catalog.watch")}</span> {catalogText(e.watch, language)}</p>
        {reason && <p className="reason">{reason}</p>}
      </div>
      <button
        type="button" className="ctl primary" disabled={reason !== null} aria-describedby={`cat-${e.id}`}
        onClick={() => { if (loadDemo(e.id)) { announce(t("announce.demoLoaded", { name: catalogText(e.title, language) })); onLoaded(); } }}
      >
        {t("catalog.load")}
      </button>
    </li>
  );
}

function Saved({ onLoaded }: { onLoaded: () => void }) {
  const { t, i18n } = useTranslation();
  const storage = useSession((s) => s.storage);
  const scenario = useEditor((s) => s.scenario);
  const [items, setItems] = useState<StoredScenario[]>([]);
  const [name, setName] = useState(scenario.name);
  const refresh = (): void => void listScenarios().then(setItems, () => setItems([]));
  useEffect(refresh, []);
  const dateFmt = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="saved">
      {storage === "memory" && <p className="note">{t("notice.memoryOnly")}</p>}
      <form className="save-form" onSubmit={(e) => {
        e.preventDefault();
        const n = name.trim() || t("scenario.untitled");
        void storeScenario(`s-${Date.now()}`, n, { ...scenario, name: n }, Date.now()).then(() => { refresh(); announce(t("announce.saved", { name: n })); });
      }}>
        <label htmlFor="save-name">{t("saved.nameLabel")}</label>
        <input id="save-name" className="inp" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="ctl primary">{t("saved.save")}</button>
      </form>
      {items.length === 0 ? <p className="muted">{t("saved.empty")}</p> : (
        <ul className="saved-list">
          {items.map((it) => (
            <li key={it.id}>
              <span><strong>{it.name}</strong> <span className="muted">{dateFmt.format(new Date(it.updatedAt))}</span></span>
              <button type="button" className="ctl small" onClick={() => {
                const r = parseScenario(it.data);
                if (r.ok) { openScenario(r.scenario); announce(t("announce.opened", { name: it.name })); onLoaded(); }
              }}>{t("saved.open")}<span className="sr-only"> {it.name}</span></button>
              <button type="button" className="ctl small danger" onClick={() => void deleteScenario(it.id).then(refresh)}>
                {t("saved.delete")}<span className="sr-only"> {it.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function CatalogDialog() {
  const { t } = useTranslation();
  const open = useSession((s) => s.catalogOpen);
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<"demos" | "saved">("demos");
  const [area, setArea] = useState<CatalogArea | "all">("all");

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  const shown = AREAS.filter((a) => area === "all" || area === a);

  return (
    <dialog ref={ref} className="dialog catalog" aria-labelledby="catalog-title" onClose={close}>
      <div className="dialog-head">
        <h2 id="catalog-title">{t("catalog.title")}</h2>
        <button type="button" className="ctl icon small" onClick={close} aria-label={t("dialog.close")}>×</button>
      </div>
      <div className="seg" role="group" aria-label={t("catalog.title")}>
        <button type="button" aria-pressed={tab === "demos"} onClick={() => setTab("demos")}>{t("catalog.demos")}</button>
        <button type="button" aria-pressed={tab === "saved"} onClick={() => setTab("saved")}>{t("catalog.saved")}</button>
      </div>
      {tab === "demos" ? (
        <>
          <p className="muted">{t("catalog.intro")}</p>
          <div className="chips" role="group" aria-label={t("catalog.filter")}>
            {(["all", ...AREAS] as const).map((a) => (
              <button key={a} type="button" className="chip" aria-pressed={area === a} onClick={() => setArea(a)}>
                {a === "all" ? t("versions.all") : t(`catalog.area.${a}`)}
              </button>
            ))}
          </div>
          <div className="dialog-scroll">
            {shown.map((a) => (
              <section key={a} aria-labelledby={`area-${a}`}>
                <h3 id={`area-${a}`}>{t(`catalog.area.${a}`)}</h3>
                <ul className="cat-list">
                  {CATALOG.filter((e) => e.area === a).map((e) => <Entry key={e.id} e={e} onLoaded={close} />)}
                </ul>
              </section>
            ))}
          </div>
        </>
      ) : (
        <div className="dialog-scroll"><Saved onLoaded={close} /></div>
      )}
    </dialog>
  );
}

