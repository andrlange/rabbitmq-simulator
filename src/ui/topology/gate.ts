import type { TFunction } from "i18next";
import { FEATURES, type FeatureId, featureStatus } from "../../engine/features";
import type { Version } from "../../engine/version";

/** Why a feature cannot be used in this version, or null if it can. */
export function gateReason(t: TFunction, id: FeatureId, v: Version): string | null {
  const f: { since: string; removed?: string } = FEATURES[id];
  const st = featureStatus(id, v);
  if (st === "unavailable") return t("gate.since", { version: f.since });
  if (st === "removed") return t("gate.removed", { version: f.removed ?? "" });
  return null;
}
