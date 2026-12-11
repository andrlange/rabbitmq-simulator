/** Learning-path diagram ("Leitbild"): shapes like the canvas, optional layers, capsule animation and a text version. */
import { useId, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { DIAGRAMS } from "../../data/learn";
import type { Diagram, DiagramEdge, DiagramNode } from "../../data/learn/diagrams";

const HALF: Record<DiagramNode["kind"], [number, number]> = {
  producer: [62, 24], consumer: [62, 24], exchange: [26, 26], queue: [70, 20], quorum: [70, 20], stream: [85, 20], broker: [0, 0],
};
const HOP = 1.1;
const PAUSE = 1.4;

const reducedQuery = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
function subscribeReduced(cb: () => void): () => void {
  reducedQuery?.addEventListener("change", cb);
  return () => reducedQuery?.removeEventListener("change", cb);
}
function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, () => reducedQuery?.matches ?? false, () => false);
}

function visible(item: { layer?: string; unless?: string }, on: ReadonlySet<string>): boolean {
  if (item.layer !== undefined && !on.has(item.layer)) return false;
  if (item.unless !== undefined && on.has(item.unless)) return false;
  return true;
}

/** Point where the ray from the centre towards (tx, ty) leaves the node's box. */
function exit(n: DiagramNode, tx: number, ty: number): [number, number] {
  const [hw, hh] = HALF[n.kind];
  const dx = tx - n.x;
  const dy = ty - n.y;
  if (dx === 0 && dy === 0) return [n.x, n.y];
  const s = Math.min(dx === 0 ? Infinity : hw / Math.abs(dx), dy === 0 ? Infinity : hh / Math.abs(dy));
  return [n.x + dx * s, n.y + dy * s];
}

interface Geometry { d: string; lx: number; ly: number }

function edgeGeometry(a: DiagramNode, b: DiagramNode, bend: number): Geometry {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  // Perpendicular offset of the control point; positive bends to the left of the direction a→b.
  const cx = mx + (-(b.y - a.y) / len) * bend * 2;
  const cy = my + ((b.x - a.x) / len) * bend * 2;
  const [sx, sy] = exit(a, bend === 0 ? b.x : cx, bend === 0 ? b.y : cy);
  const [ex, ey] = exit(b, bend === 0 ? a.x : cx, bend === 0 ? a.y : cy);
  const gap = 6;
  const el = Math.hypot(ex - (bend === 0 ? sx : cx), ey - (bend === 0 ? sy : cy)) || 1;
  const tx = ex - ((ex - (bend === 0 ? sx : cx)) / el) * gap;
  const ty = ey - ((ey - (bend === 0 ? sy : cy)) / el) * gap;
  if (bend === 0) return { d: `M${sx},${sy} L${tx},${ty}`, lx: (sx + tx) / 2, ly: (sy + ty) / 2 - 8 };
  // Point of the quadratic curve at t = 0.5.
  const lx = 0.25 * sx + 0.5 * cx + 0.25 * tx;
  const ly = 0.25 * sy + 0.5 * cy + 0.25 * ty;
  return { d: `M${sx},${sy} Q${cx},${cy} ${tx},${ty}`, lx, ly: ly + (bend < 0 ? -8 : 14) };
}

function NodeShape({ n }: { n: DiagramNode }) {
  const cls = `ld-node ld-${n.kind}${n.mark ? ` ld-${n.mark}` : ""}`;
  if (n.kind === "broker") {
    return (
      <g className={cls}>
        <rect x={n.x} y={n.y} width={n.w ?? 200} height={n.h ?? 120} rx={6} />
        <text x={n.x + 10} y={n.y + 18} className="ld-mono">{n.label}</text>
      </g>
    );
  }
  if (n.kind === "producer" || n.kind === "consumer") {
    return (
      <g className={cls}>
        <rect x={n.x - 62} y={n.y - 24} width={124} height={48} rx={6} />
        <text x={n.x} y={n.sub ? n.y - 3 : n.y + 4} textAnchor="middle">{n.label}</text>
        {n.sub && <text x={n.x} y={n.y + 13} textAnchor="middle" className="ld-mono ld-sub">{n.sub}</text>}
      </g>
    );
  }
  if (n.kind === "exchange") {
    return (
      <g className={cls}>
        <path d={`M${n.x},${n.y - 26} L${n.x + 26},${n.y} L${n.x},${n.y + 26} L${n.x - 26},${n.y} Z`} />
        <text x={n.x} y={n.y + 42} textAnchor="middle">{n.label}</text>
        {n.sub && <text x={n.x} y={n.y + 56} textAnchor="middle" className="ld-mono ld-sub">{n.sub}</text>}
      </g>
    );
  }
  if (n.kind === "stream") {
    const ticks = Array.from({ length: 9 }, (_, i) => n.x - 85 + 17 * (i + 1));
    return (
      <g className={cls}>
        <rect x={n.x - 85} y={n.y - 20} width={170} height={40} rx={4} />
        {ticks.map((x) => <path key={x} d={`M${x},${n.y - 20} v40`} className="ld-tick" />)}
        <text x={n.x} y={n.y - 28} textAnchor="middle">{n.label}</text>
        {n.sub && <text x={n.x} y={n.y + 36} textAnchor="middle" className="ld-mono ld-sub">{n.sub}</text>}
      </g>
    );
  }
  // queue and quorum: a tube with a few stacked capsules
  return (
    <g className={cls}>
      <rect x={n.x - 70} y={n.y - 20} width={140} height={40} rx={20} />
      {n.kind === "quorum" && <rect x={n.x - 65} y={n.y - 15} width={130} height={30} rx={15} className="ld-inner" />}
      {[0, 1, 2].map((i) => <rect key={i} x={n.x + 30 - i * 20} y={n.y - 5} width={16} height={10} rx={5} className="ld-capsule" />)}
      <text x={n.x} y={n.y - 28} textAnchor="middle">{n.label}</text>
      {n.sub && <text x={n.x} y={n.y + 36} textAnchor="middle" className="ld-mono ld-sub">{n.sub}</text>}
      {n.mark === "leader" && <circle cx={n.x + 62} cy={n.y - 18} r={6} className="ld-leader-dot" />}
    </g>
  );
}

function Capsules({ edges, nodes }: { edges: DiagramEdge[]; nodes: Map<string, DiagramNode> }) {
  const steps = [...new Set(edges.flatMap((e) => (e.flow === undefined ? [] : [e.flow])))].toSorted((a, b) => a - b);
  if (steps.length === 0) return null;
  const cycle = steps.length * HOP + PAUSE;
  return (
    <g aria-hidden="true">
      {edges.map((e, i) => {
        const a = nodes.get(e.from);
        const b = nodes.get(e.to);
        if (e.flow === undefined || !a || !b) return null;
        const g = edgeGeometry(a, b, e.bend ?? 0);
        const start = (steps.indexOf(e.flow) * HOP + 0.05) / cycle;
        const end = (steps.indexOf(e.flow) * HOP + HOP - 0.15) / cycle;
        return (
          <rect key={i} x={-8} y={-5} width={16} height={10} rx={5} className="ld-capsule ld-moving" opacity={0}>
            <animateMotion dur={`${cycle}s`} repeatCount="indefinite" path={g.d} rotate="auto"
              keyPoints="0;0;1;1" keyTimes={`0;${start.toFixed(4)};${end.toFixed(4)};1`} calcMode="linear" />
            <animate attributeName="opacity" dur={`${cycle}s`} repeatCount="indefinite" calcMode="discrete"
              values="0;1;0" keyTimes={`0;${start.toFixed(4)};${end.toFixed(4)}`} />
          </rect>
        );
      })}
    </g>
  );
}

function DiagramSvg({ spec, layers, labelledBy, animate, svgRef }: {
  spec: Diagram; layers: ReadonlySet<string>; labelledBy: string; animate: boolean; svgRef?: React.Ref<SVGSVGElement>;
}) {
  const markerId = useId().replace(/:/g, "");
  const nodes = spec.nodes.filter((n) => visible(n, layers));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = spec.edges.filter((e) => visible(e, layers) && byId.has(e.from) && byId.has(e.to));
  // Brokers first so that the queues inside them are drawn on top.
  const ordered = [...nodes.filter((n) => n.kind === "broker"), ...nodes.filter((n) => n.kind !== "broker")];
  return (
    <svg ref={svgRef} className="ld-svg" viewBox={`0 0 ${spec.w} ${spec.h}`} role="img" aria-labelledby={labelledBy}>
      <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" className="ld-arrow" />
        </marker>
      </defs>
      {ordered.filter((n) => n.kind === "broker").map((n) => <NodeShape key={n.id} n={n} />)}
      {edges.map((e, i) => {
        const a = byId.get(e.from);
        const b = byId.get(e.to);
        if (!a || !b) return null;
        const g = edgeGeometry(a, b, e.bend ?? 0);
        return (
          <g key={i} className={`ld-edge${e.dashed ? " ld-dashed" : ""}`}>
            <path d={g.d} markerEnd={`url(#${markerId})`} />
            {e.label && <text x={g.lx} y={g.ly} textAnchor="middle" className="ld-mono ld-elabel">{e.label}</text>}
          </g>
        );
      })}
      {ordered.filter((n) => n.kind !== "broker").map((n) => <NodeShape key={n.id} n={n} />)}
      {animate && <Capsules edges={edges} nodes={byId} />}
    </svg>
  );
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
