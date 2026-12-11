import { useTranslation } from "react-i18next";

export function TopologyView() {
  const { t } = useTranslation();
  return (
    <div className="page">
      <div className="page-head"><h1>{t("topology.title")}</h1></div>
      <div className="empty">
        <h2>{t("topology.emptyTitle")}</h2>
        <p>{t("topology.emptyBody")}</p>
        <p>{t("topology.ready")}</p>
      </div>
    </div>
  );
}

export function SimplePlaceholder({ titleKey, bodyKey }: { titleKey: string; bodyKey: string }) {
  const { t } = useTranslation();
  return (
    <div className="page">
      <div className="page-head"><h1>{t(titleKey)}</h1></div>
      <div className="empty"><p>{t(bodyKey)}</p></div>
    </div>
  );
}
