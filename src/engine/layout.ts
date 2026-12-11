/**
 * Automatic left-to-right layout: producers on the left, consumers on the
 * right, everything else ranked by the longest path through the message flow.
 * Back edges (dead-letter loops, retry cycles) are ignored for ranking.
 */
import { DEFAULT_EXCHANGE_ID, type NodeKind, type Point, type Scenario, nodeKind, isMqtt } from "./scenario";

export const LAYOUT = { colGap: 300, rowGap: 130, gap: 36, x0: 40, y0: 40 } as const;

/** Approximate rendered height of each node kind, so stacked nodes never overlap. */
const NODE_HEIGHT: Record<NodeKind, number> = { producer: 150, exchange: 100, queue: 100, consumer: 175 };

/** Directed message-flow edges between node ids (deduplicated). */
export function flowEdges(s: Scenario): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const queueByName = new Map(s.topology.queues.map((q) => [q.name, q.id]));
  for (const p of s.clients.producers) {
    if (p.exchange === null) continue;
    if (p.exchange === DEFAULT_EXCHANGE_ID) {
      for (const k of new Set(p.routingKeys)) {
        const q = queueByName.get(k);
        if (q !== undefined) out.push([p.id, q]);
      }
    } else out.push([p.id, p.exchange]);
  }
  for (const b of s.topology.bindings) out.push([b.source, b.destination]);
  for (const x of s.topology.exchanges) if (x.alternateExchange !== null) out.push([x.id, x.alternateExchange]);
  for (const q of s.topology.queues) {
    if (q.deadLetterExchange === null) continue;
    if (q.deadLetterExchange !== DEFAULT_EXCHANGE_ID) out.push([q.id, q.deadLetterExchange]);
    else if (q.deadLetterRoutingKey !== null) {
      const t = queueByName.get(q.deadLetterRoutingKey);
      if (t !== undefined) out.push([q.id, t]);
    }
  }
  for (const c of s.clients.consumers) {
    const from = isMqtt(c.protocol) ? c.subscribeTo : c.queue;
    if (from !== null) out.push([from, c.id]);
  }
  for (const l of s.links) out.push([l.source, l.destination]);
  const seen = new Set<string>();
  return out.filter(([a, b]) => {
    const k = `${a}\u0000${b}`;
    if (seen.has(k) || a === b) return false;
    seen.add(k);
    return true;
  });
}

export function autoLayout(s: Scenario): Record<string, Point> {
  const nodes = [
    ...s.clients.producers.map((x) => x.id),
    ...s.topology.exchanges.map((x) => x.id),
    ...s.topology.queues.map((x) => x.id),
    ...s.clients.consumers.map((x) => x.id),
  ];
  const succ = new Map<string, string[]>(nodes.map((n) => [n, []]));
  for (const [a, b] of flowEdges(s)) succ.get(a)?.push(b);

  // DFS from producers first, then from any node not reached yet; drop back edges.
  const state = new Map<string, 1 | 2>();
  const forward: Array<[string, string]> = [];
  const order: string[] = [];
  const visit = (n: string): void => {
    state.set(n, 1);
    for (const m of succ.get(n) ?? []) {
      const st = state.get(m);
      if (st === 1) continue; // back edge
      forward.push([n, m]);
      if (st === undefined) visit(m);
    }
    state.set(n, 2);
    order.push(n);
  };
  for (const n of nodes) if (!state.has(n)) visit(n);
  order.reverse(); // topological order of the forward graph

  const rank = new Map<string, number>(nodes.map((n) => [n, 0]));
  const preds = new Map<string, string[]>(nodes.map((n) => [n, []]));
  for (const [a, b] of forward) preds.get(b)?.push(a);
  for (const n of order) {
    for (const p of preds.get(n) ?? []) rank.set(n, Math.max(rank.get(n) ?? 0, (rank.get(p) ?? 0) + 1));
  }
  // Consumers sit right after the queue they read from, so each chain reads left to right
  // and dead-letter detours get their own row instead of pushing consumers to the far edge.

  // Order nodes in each column by the average row of their predecessors.
  const columns = new Map<number, string[]>();
  for (const n of nodes) {
    const r = rank.get(n) ?? 0;
    const col = columns.get(r);
    if (col) col.push(n);
    else columns.set(r, [n]);
  }
  const row = new Map<string, number>();
  const ranks = [...columns.keys()].toSorted((a, b) => a - b);
  for (const r of ranks) {
    const col = columns.get(r) ?? [];
    const key = (n: string): number => {
      const ps = (preds.get(n) ?? []).filter((p) => row.has(p));
      return ps.length === 0 ? col.indexOf(n) : ps.reduce((sum, p) => sum + (row.get(p) ?? 0), 0) / ps.length;
    };
    const sorted = col.map((n) => [n, key(n)] as const).toSorted((a, b) => a[1] - b[1]).map(([n]) => n);
    sorted.forEach((n, i) => row.set(n, i));
    columns.set(r, sorted);
  }
  const height = (n: string): number => NODE_HEIGHT[nodeKind(s, n) ?? "queue"];
  const columnHeight = (col: string[]): number => col.reduce((sum, n) => sum + height(n), 0) + Math.max(0, col.length - 1) * LAYOUT.gap;
  const tallest = Math.max(0, ...[...columns.values()].map(columnHeight));
  const out: Record<string, Point> = {};
  for (const [r, col] of columns) {
    // Centre each column vertically against the tallest one.
    let y = LAYOUT.y0 + (tallest - columnHeight(col)) / 2;
    for (const n of col) {
      out[n] = { x: LAYOUT.x0 + r * LAYOUT.colGap, y: Math.round(y) };
      y += height(n) + LAYOUT.gap;
    }
  }
  return out;
}
