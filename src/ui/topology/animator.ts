/**
 * Moves message capsules along tube paths with one shared animation frame loop.
 * Positions are written straight to the DOM; React only mounts and unmounts.
 */
interface Run {
  path: SVGPathElement;
  el: SVGGElement;
  start: number;
  dur: number;
  len: number;
  done: () => void;
}

/** Time a capsule takes along one tube, in ms. */
export const CAPSULE_DURATION = 650;

const runs = new Set<Run>();
let raf = 0;

function frame(now: number): void {
  for (const r of runs) {
    const p = Math.min(1, (now - r.start) / r.dur);
    const at = r.path.getPointAtLength(p * r.len);
    const ahead = r.path.getPointAtLength(Math.min(r.len, p * r.len + 1));
    const angle = (Math.atan2(ahead.y - at.y, ahead.x - at.x) * 180) / Math.PI;
    r.el.setAttribute("transform", `translate(${at.x} ${at.y}) rotate(${Number.isFinite(angle) ? angle : 0})`);
    r.el.setAttribute("visibility", "visible");
    if (p >= 1) {
      runs.delete(r);
      r.done();
    }
  }
  raf = runs.size > 0 ? requestAnimationFrame(frame) : 0;
}

/** Starts moving `el` along `path`; returns a cancel function. */
export function animateAlong(path: SVGPathElement, el: SVGGElement, durationMs: number, done: () => void): () => void {
  const run: Run = { path, el, start: performance.now(), dur: durationMs, len: path.getTotalLength(), done };
  runs.add(run);
  if (raf === 0) raf = requestAnimationFrame(frame);
  return () => runs.delete(run);
}

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}
