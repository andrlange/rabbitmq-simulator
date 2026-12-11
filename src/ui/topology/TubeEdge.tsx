import { BaseEdge, type Edge, EdgeLabelRenderer, type EdgeProps, getBezierPath } from "@xyflow/react";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { Pulse } from "../../engine/simulation";
import { onPulse } from "../simStore";
import { CAPSULE_DURATION, animateAlong, prefersReducedMotion } from "./animator";
import type { EdgeVariant } from "./graph";

export type TubeEdgeType = Edge<{ variant: EdgeVariant; label: string | null; hits: number | null }, "tube">;

/** How far a backwards tube dips below its two ends. */
const LOOP_DEPTH = 130;

/**
 * Tube path. Forward connections are a plain curve; connections that run backwards
 * (target left of source, e.g. a dead-letter retry loop) dip below both nodes and
 * come back, instead of cutting straight through everything in between.
 */
function tubePath(p: EdgeProps<TubeEdgeType>): [string, number, number] {
  const { sourceX: sx, sourceY: sy, targetX: tx, targetY: ty } = p;
  if (tx >= sx - 20) {
    const [path, lx, ly] = getBezierPath(p);
    return [path, lx, ly];
  }
  const by = Math.max(sy, ty) + LOOP_DEPTH;
  const r = 40;
  const path = `M ${sx},${sy} C ${sx + r * 2},${sy} ${sx + r * 2},${by} ${sx},${by} L ${tx},${by} C ${tx - r * 2},${by} ${tx - r * 2},${ty} ${tx},${ty}`;
  return [path, (sx + tx) / 2, by];
}
const MAX_IN_FLIGHT = 8;
let nextKey = 1;

/** One message capsule travelling once along the tube. */
function Capsule({ pathRef, id, kind, onDone }: { pathRef: RefObject<SVGPathElement | null>; id: number; kind: Pulse["kind"]; onDone: (id: number) => void }) {
  const ref = useRef<SVGGElement>(null);
  useEffect(() => {
    const path = pathRef.current;
    if (!path || !ref.current) { onDone(id); return undefined; }
    return animateAlong(path, ref.current, CAPSULE_DURATION, () => onDone(id));
  }, [pathRef, id, onDone]);
  return (
    <g ref={ref} className={`capsule ${kind}`} visibility="hidden">
      <rect x="-8" y="-3.5" width="16" height="7" rx="3.5" />
    </g>
  );
}

export function TubeEdge(props: EdgeProps<TubeEdgeType>) {
  const { id, data, selected, markerEnd } = props;
  const [path, lx, ly] = tubePath(props);
  const pathRef = useRef<SVGPathElement>(null);
  const [inFlight, setInFlight] = useState<Array<{ key: number; kind: Pulse["kind"] }>>([]);
  const [flash, setFlash] = useState(false);
  const remove = useCallback((key: number) => setInFlight((cur) => cur.filter((x) => x.key !== key)), []);

  useEffect(() => {
    const reduced = prefersReducedMotion();
    let timer = 0;
    const off = onPulse(id, (kind) => {
      if (reduced) {
        setFlash(true);
        clearTimeout(timer);
        timer = window.setTimeout(() => setFlash(false), 300);
        return;
      }
      setInFlight((cur) => (cur.length >= MAX_IN_FLIGHT ? cur : [...cur, { key: nextKey++, kind }]));
    });
    return () => { off(); clearTimeout(timer); };
  }, [id]);

  const variant = data?.variant ?? "binding";
  return (
    <>
      <g className={`tube v-${variant}${selected ? " sel" : ""}${flash ? " flash" : ""}`}>
        <path ref={pathRef} className="tube-o" d={path} markerEnd={markerEnd} />
        <path className="tube-i" d={path} />
        {inFlight.map((c) => <Capsule key={c.key} id={c.key} pathRef={pathRef} kind={c.kind} onDone={remove} />)}
      </g>
      <BaseEdge id={id} path={path} interactionWidth={18} className="tube-hit" />
      {data?.label !== null && data?.label !== undefined && (
        <EdgeLabelRenderer>
          <div className={`tube-label v-${variant}${selected ? " sel" : ""}`} style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}>
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
