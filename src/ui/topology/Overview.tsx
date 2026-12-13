/** Overview map of the whole topology and the zoom level, both on top of the canvas. */
import { MiniMap, type MiniMapNodeProps, Panel, useReactFlow, useViewport } from "@xyflow/react";
import { useTranslation } from "react-i18next";
import { announce } from "../announce";
import { PHONE, useMedia } from "../useMedia";
import { prefersReducedMotion } from "./animator";
import { useFormat } from "./format";
import type { TopoNode } from "./nodes";
import { BASE_ZOOM, zoomPercent } from "./zoom";

/** Same shapes as on the canvas: exchange = diamond, queue = tube, clients = rectangle. */
function MapNode({ x, y, width, height, className, selected }: MiniMapNodeProps) {
  const cls = `map-node ${className ?? ""}${selected ? " sel" : ""}`;
  if (className === "exchange") {
    const cx = x + width / 2;
    const r = Math.min(width, height) / 2;
    const cy = y + r;
    return <path className={cls} d={`M${cx} ${cy - r}l${r} ${r}l${-r} ${r}l${-r} ${-r}z`} />;
  }
  if (className === "queue") {
    const h = Math.min(height, 44);
    return <rect className={cls} x={x} y={y + (height - h) / 2} width={width} height={h} rx={h / 2} />;
  }
  return <rect className={cls} x={x} y={y} width={width} height={height} rx={6} />;
}

export function OverviewMap() {
  const phone = useMedia(PHONE);
  return (
    <MiniMap<TopoNode>
      className="overview" position={phone ? "top-right" : "bottom-right"} pannable zoomable
      style={phone ? { width: 128, height: 88 } : { width: 184, height: 116 }}
      maskStrokeWidth={2} nodeClassName={(n) => n.type ?? ""} nodeComponent={MapNode}
    />
  );
}

/** Shown only while the zoom differs from 100 %; a click returns to 100 %. */
export function ZoomBadge() {
  const { t } = useTranslation();
  const f = useFormat();
  const flow = useReactFlow();
  const phone = useMedia(PHONE);
  const percent = zoomPercent(useViewport().zoom);
  if (percent === 100) return null;
  const reset = (): void => {
    void flow.zoomTo(BASE_ZOOM, { duration: prefersReducedMotion() ? 0 : 200 });
    announce(t("flow.zoomWasReset", { zoom: f.percent(100) }));
    // The badge disappears at 100 %: hand the focus to its neighbour.
    document.querySelector<HTMLElement>(".react-flow__controls-fitview")?.focus();
  };
  return (
    <Panel position={phone ? "top-left" : "bottom-left"} className="zoom-panel">
      <button type="button" className="ctl small zoom-badge" onClick={reset} title={t("flow.zoomReset", { zoom: f.percent(100) })}
        aria-label={`${f.percent(percent)}. ${t("flow.zoomReset", { zoom: f.percent(100) })}`}>
        {f.percent(percent)}
      </button>
    </Panel>
  );
}
