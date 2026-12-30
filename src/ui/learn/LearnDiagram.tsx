/** Learning-path diagram ("Leitbild"): shapes like the canvas, optional layers, capsule animation and a text version. */
import { useId, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { DIAGRAMS } from "../../data/learn";
import { DiagramSvg, visible } from "./DiagramSvg";

const reducedQuery = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
function subscribeReduced(cb: () => void): () => void {
  reducedQuery?.addEventListener("change", cb);
  return () => reducedQuery?.removeEventListener("change", cb);
}
function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, () => reducedQuery?.matches ?? false, () => false);
}

export function LearnDiagram({ id, caption, text, layerNames, compact = false }: {
  id: string; caption: string; text: string; layerNames?: Record<string, string>; compact?: boolean;
}) {
  const { t } = useTranslation();
  const spec = DIAGRAMS[id];
  const capId = useId();
  const reduced = useReducedMotion();
  const [layers, setLayers] = useState<ReadonlySet<string>>(new Set());
  const [paused, setPaused] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  if (!spec) return null;
  const hasFlow = spec.edges.some((e) => e.flow !== undefined && visible(e, layers));
  const animate = hasFlow && !reduced;
  const toggleLayer = (l: string): void => {
    const next = new Set(layers);
    if (next.has(l)) next.delete(l);
    else next.add(l);
    setLayers(next);
  };
  const togglePause = (): void => {
    if (paused) svg.current?.unpauseAnimations();
    else svg.current?.pauseAnimations();
    setPaused(!paused);
  };
  return (
    <figure className={`ld${compact ? " compact" : ""}`}>
      {(spec.layers?.length || animate) && (
        <div className="ld-tools" role="group" aria-label={t("learn.diagramControls")}>
          {spec.layers?.map((l) => (
            <button key={l} type="button" className="chip" aria-pressed={layers.has(l)} onClick={() => toggleLayer(l)}>
              {layerNames?.[l] ?? l}
            </button>
          ))}
          {animate && (
            <button type="button" className="ctl small" aria-pressed={paused} onClick={togglePause}>
              {paused ? t("learn.playAnimation") : t("learn.pauseAnimation")}
            </button>
          )}
        </div>
      )}
      {/* Remount on layer change so the capsule timing restarts with the visible hops. */}
      <DiagramSvg key={[...layers].join(",")} spec={spec} layers={layers} labelledBy={capId} animate={animate} svgRef={svg} />
      <figcaption id={capId}>{caption}</figcaption>
      {!compact && (
        <details className="ld-text">
          <summary>{t("learn.textVersion")}</summary>
          <p>{text}</p>
        </details>
      )}
    </figure>
  );
}
