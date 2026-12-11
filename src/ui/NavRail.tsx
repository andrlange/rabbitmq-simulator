import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { IconCluster, IconLearn, IconStream, IconThroughput, IconTopology, IconVersions } from "./Icons";
import type { Route } from "./useHashRoute";

const ITEMS: Array<[Route, string, ReactNode]> = [
  ["topology", "nav.topology", <IconTopology key="t" />],
  ["streams", "nav.streams", <IconStream key="s" />],
  ["cluster", "nav.cluster", <IconCluster key="c" />],
  ["throughput", "nav.throughput", <IconThroughput key="p" />],
  ["learn", "nav.learn", <IconLearn key="l" />],
  ["versions", "nav.versions", <IconVersions key="v" />],
];

export function NavRail({ route }: { route: Route }) {
  const { t } = useTranslation();
  return (
    <nav className="rail" aria-label={t("nav.label")}>
      {ITEMS.map(([r, key, icon]) => (
        <a key={r} href={`#/${r}`} aria-current={route === r ? "page" : undefined}>
          {icon}
          <span>{t(key)}</span>
        </a>
      ))}
    </nav>
  );
}
