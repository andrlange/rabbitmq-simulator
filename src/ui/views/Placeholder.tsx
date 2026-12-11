import { useTranslation } from "react-i18next";

export function SimplePlaceholder({ titleKey, bodyKey }: { titleKey: string; bodyKey: string }) {
  const { t } = useTranslation();
  return (
    <div className="page">
      <div className="page-head"><h1>{t(titleKey)}</h1></div>
      <div className="empty"><p>{t(bodyKey)}</p></div>
    </div>
  );
}
