/** Editor actions for the simulated cluster (nodes, partition handling, scheduled failures). */
import type { ClusterEventSpec, ClusterSpec, NodeSpec, Scenario } from "../../engine/scenario";
import { update } from "../topology/editor";

const AZS = ["eu-a", "eu-b", "eu-c"];

function nextNodeId(c: ClusterSpec): string {
  for (let i = 1; ; i++) if (!c.nodes.some((n) => n.id === `n${i}`)) return `n${i}`;
}

function newNode(c: ClusterSpec): NodeSpec {
  const id = nextNodeId(c);
  const index = Number(id.slice(1));
  return { id, name: `rabbit-${index}`, az: AZS[(index - 1) % AZS.length] ?? null };
}

export function setCluster(fn: (c: ClusterSpec) => void): void {
  update((d) => fn(d.cluster));
}

/** Turns the single broker into a cluster of `size` nodes (one per availability zone). */
export function createCluster(size = 3): void {
  setCluster((c) => {
    c.nodes = [];
    for (let i = 0; i < size; i++) c.nodes.push(newNode(c));
  });
}

export function addClusterNode(): void {
  setCluster((c) => { c.nodes.push(newNode(c)); });
}

/** Removes a node and every reference to it (placement, client connections, scheduled events). */
export function removeClusterNode(id: string): void {
  update((d) => {
    d.cluster.nodes = d.cluster.nodes.filter((n) => n.id !== id);
    d.cluster.events = d.cluster.events.filter((e) => e.node !== id);
    clearRefs(d, id);
  });
}

/** Back to a single broker. */
export function removeCluster(): void {
  update((d) => {
    for (const n of d.cluster.nodes) clearRefs(d, n.id);
    d.cluster.nodes = [];
    d.cluster.events = [];
  });
}

function clearRefs(d: Scenario, id: string): void {
  for (const q of d.topology.queues) if (q.node === id) q.node = null;
  for (const p of d.clients.producers) if (p.node === id) p.node = null;
  for (const c of d.clients.consumers) if (c.node === id) c.node = null;
}

export function setNode(id: string, fn: (n: NodeSpec) => void): void {
  setCluster((c) => { const n = c.nodes.find((x) => x.id === id); if (n) fn(n); });
}

export function addClusterEvent(): void {
  setCluster((c) => {
    const last = c.events.at(-1);
    const node = c.nodes[0]?.id ?? null;
    c.events.push({ at: (last?.at ?? 0) + 5000, action: "stop", node });
  });
}

export function setClusterEvent(index: number, fn: (e: ClusterEventSpec) => void): void {
  setCluster((c) => {
    const e = c.events[index];
    if (!e) return;
    fn(e);
    if (e.action === "heal") e.node = null;
    else e.node ??= c.nodes[0]?.id ?? null;
    c.events.sort((a, b) => a.at - b.at);
  });
}

export function removeClusterEvent(index: number): void {
  setCluster((c) => { c.events.splice(index, 1); });
}
