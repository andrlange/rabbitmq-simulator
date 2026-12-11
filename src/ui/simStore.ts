/** Latest simulation snapshot for the UI, coalesced to one update per animation frame. */
import { create } from "zustand";
import type { Pulse, SimIssue, TraceEvent } from "../engine/simulation";
import { type SimConnection, connectSimulation } from "../sim/client";
import type { HostSnapshot, SimCommand, SimMessage } from "../sim/protocol";
import { CAPSULE_DURATION } from "./topology/animator";

const TRACE_LIMIT = 1000;
const RATE_SMOOTHING = 0.3;

export interface Rate {
  in: number;
  out: number;
}

interface SimStore {
  snap: HostSnapshot | null;
  trace: TraceEvent[];
  /** Messages per (virtual) second per queue id, smoothed. */
  rates: Record<string, Rate>;
  mode: SimConnection["mode"];
  error: string | null;
  /** Build issues; replaced only when they change, so selectors stay stable. */
  issues: SimIssue[];
}

export const useSim = create<SimStore>(() => ({ snap: null, trace: [], rates: {}, mode: "worker", error: null, issues: [] }));

// ------------------------------------------------------------------ pulses

type PulseListener = (kind: Pulse["kind"]) => void;
const pulseListeners = new Map<string, Set<PulseListener>>();

/**
 * Hop timing per message: when each stage's capsules arrive (performance.now). A hop
 * starts once every earlier hop of the same message has arrived; hops of one stage
 * (fanout to several queues) start together.
 */
const arrivals = new Map<number, Map<number, number>>();
const ARRIVAL_MEMORY = 2000;

function firePulse(pl: Pulse): void {
  for (const l of pulseListeners.get(pl.edge) ?? []) l(pl.kind);
}

function schedulePulse(pl: Pulse, now: number): void {
  if (pl.message === null) { firePulse(pl); return; }
  let stages = arrivals.get(pl.message);
  if (!stages) {
    stages = new Map();
    arrivals.set(pl.message, stages);
    if (arrivals.size > ARRIVAL_MEMORY) {
      const oldest = arrivals.keys().next();
      if (oldest.done !== true) arrivals.delete(oldest.value);
    }
  }
  let start = now;
  for (const [stage, end] of stages) if (stage < pl.stage && end > start) start = end;
  stages.set(pl.stage, Math.max(stages.get(pl.stage) ?? 0, start + CAPSULE_DURATION));
  if (start <= now) firePulse(pl);
  else window.setTimeout(() => firePulse(pl), start - now);
}

export function onPulse(edgeId: string, listener: PulseListener): () => void {
  let set = pulseListeners.get(edgeId);
  if (!set) pulseListeners.set(edgeId, (set = new Set()));
  set.add(listener);
  return () => set.delete(listener);
}

// ------------------------------------------------------------ connection

let conn: SimConnection | null = null;
let pending: { snap: HostSnapshot; events: TraceEvent[]; pulses: Pulse[] } | null = null;
let frame = 0;

function flush(): void {
  frame = 0;
  const p = pending;
  pending = null;
  if (!p) return;
  const now = performance.now();
  // A restart numbers messages from 1 again: forget the old journeys.
  if (useSim.getState().snap?.generation !== p.snap.generation) arrivals.clear();
  for (const pl of p.pulses) schedulePulse(pl, now);
  useSim.setState((s) => {
    const fresh = s.snap === null || s.snap.generation !== p.snap.generation;
    const trace = fresh ? p.events : [...s.trace, ...p.events];
    const rates: Record<string, Rate> = {};
    const dt = fresh || !s.snap ? 0 : p.snap.time - s.snap.time;
    for (const [id, q] of Object.entries(p.snap.queues)) {
      const prevQ = s.snap?.queues[id];
      const prevR = fresh ? undefined : s.rates[id];
      if (dt > 0 && prevQ) {
        const inst = { in: ((q.enqueued - prevQ.enqueued) / dt) * 1000, out: ((q.delivered - prevQ.delivered) / dt) * 1000 };
        rates[id] = prevR
          ? { in: prevR.in + RATE_SMOOTHING * (inst.in - prevR.in), out: prevR.out + RATE_SMOOTHING * (inst.out - prevR.out) }
          : inst;
      } else rates[id] = prevR ?? { in: 0, out: 0 };
    }
    const issues = JSON.stringify(s.issues) === JSON.stringify(p.snap.issues) ? s.issues : p.snap.issues;
    return { snap: p.snap, trace: trace.length > TRACE_LIMIT ? trace.slice(-TRACE_LIMIT) : trace, rates, error: null, issues };
  });
}

function onMessage(m: SimMessage): void {
  if (m.type === "error") {
    useSim.setState({ error: m.message });
    return;
  }
  const s = m.snapshot;
  if (pending && pending.snap.generation === s.generation) {
    pending = { snap: s, events: [...pending.events, ...s.events], pulses: [...pending.pulses, ...s.pulses] };
  } else {
    pending = { snap: s, events: s.events, pulses: s.pulses };
  }
  if (frame === 0) frame = requestAnimationFrame(flush);
}

export function simSend(cmd: SimCommand): void {
  conn ??= connectSimulation(onMessage, (mode) => useSim.setState({ mode }));
  conn.send(cmd);
}
