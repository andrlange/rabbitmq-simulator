/**
 * Editor actions for the simulated clusters: nodes, partition handling, scheduled failures, and
 * further clusters with their WAN. `site` is a site id, or null for the main cluster.
 */
import { type ClusterEventSpec, type ClusterSpec, type NodeSpec, type Scenario, type WanEventSpec, defaultCluster, siteOf } from "../../engine/scenario";
import { update } from "../topology/editor";

const AZS = ["eu-a", "eu-b", "eu-c"];

/** The cluster spec of the main cluster or of a site. */
export function clusterSpecOf(s: Scenario, site: string | null): ClusterSpec | undefined {
  return site === null ? s.cluster : s.sites.find((x) => x.id === site)?.cluster;
}

/** Display name of a cluster; null for the main cluster (the UI names it). */
export function siteName(s: Scenario, site: string | null): string | null {
  return site === null ? null : (s.sites.find((x) => x.id === site)?.name ?? site);
}

function nextNodeId(c: ClusterSpec): string {
  for (let i = 1; ; i++) if (!c.nodes.some((n) => n.id === `n${i}`)) return `n${i}`;
}

function newNode(c: ClusterSpec, prefix: string): NodeSpec {
  const id = nextNodeId(c);
  const index = Number(id.slice(1));
  return { id, name: `${prefix}-${index}`, az: AZS[(index - 1) % AZS.length] ?? null };
}

function prefixOf(s: Scenario, site: string | null): string {
  const name = siteName(s, site);
  if (name === null) return "rabbit";
  return name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "rabbit";
}

export function setCluster(site: string | null, fn: (c: ClusterSpec) => void): void {
  update((d) => {
    const c = clusterSpecOf(d, site);
    if (c) fn(c);
  });
}

/** Turns a single broker into a cluster of `size` nodes (one per availability zone). */
export function createCluster(site: string | null, size = 3): void {
  update((d) => {
    const c = clusterSpecOf(d, site);
    if (!c) return;
    c.nodes = [];
    for (let i = 0; i < size; i++) c.nodes.push(newNode(c, prefixOf(d, site)));
  });
}

export function addClusterNode(site: string | null): void {
  update((d) => {
    const c = clusterSpecOf(d, site);
    if (c) c.nodes.push(newNode(c, prefixOf(d, site)));
  });
}

/** Removes a node and every reference to it (placement, client connections, scheduled events). */
export function removeClusterNode(site: string | null, id: string): void {
  update((d) => {
    const c = clusterSpecOf(d, site);
    if (!c) return;
    c.nodes = c.nodes.filter((n) => n.id !== id);
    c.events = c.events.filter((e) => e.node !== id);
    clearRefs(d, site, id);
  });
}

/** Back to a single broker. */
export function removeCluster(site: string | null): void {
  update((d) => {
    const c = clusterSpecOf(d, site);
    if (!c) return;
    for (const n of c.nodes) clearRefs(d, site, n.id);
    c.nodes = [];
    c.events = [];
  });
}

function clearRefs(d: Scenario, site: string | null, id: string): void {
  const mine = (x: { id: string }): boolean => siteOf(d, x.id) === site;
  for (const q of d.topology.queues) if (q.node === id && mine(q)) q.node = null;
  for (const p of d.clients.producers) if (p.node === id && mine(p)) p.node = null;
  for (const c of d.clients.consumers) if (c.node === id && mine(c)) c.node = null;
}

export function setNode(site: string | null, id: string, fn: (n: NodeSpec) => void): void {
  setCluster(site, (c) => { const n = c.nodes.find((x) => x.id === id); if (n) fn(n); });
}

export function addClusterEvent(site: string | null): void {
  setCluster(site, (c) => {
    const last = c.events.at(-1);
    const node = c.nodes[0]?.id ?? null;
    c.events.push({ at: (last?.at ?? 0) + 5000, action: "stop", node });
  });
}

export function setClusterEvent(site: string | null, index: number, fn: (e: ClusterEventSpec) => void): void {
  setCluster(site, (c) => {
    const e = c.events[index];
    if (!e) return;
    fn(e);
    if (e.action === "heal") e.node = null;
    else e.node ??= c.nodes[0]?.id ?? null;
    c.events.sort((a, b) => a.at - b.at);
  });
}

export function removeClusterEvent(site: string | null, index: number): void {
  setCluster(site, (c) => { c.events.splice(index, 1); });
}

// ------------------------------------------------------------ further clusters

/** Adds a further cluster (a single broker until it gets nodes); returns its id. */
export function addSite(name: string): string {
  let id = "";
  update((d) => {
    for (let i = 1; ; i++) {
      if (!d.sites.some((x) => x.id === `site${i}`)) { id = `site${i}`; break; }
    }
    d.sites.push({ id, name, cluster: defaultCluster() });
  });
  return id;
}

export function renameSite(id: string, name: string): void {
  update((d) => {
    const x = d.sites.find((e) => e.id === id);
    if (x && name.trim() !== "") x.name = name.trim();
  });
}

/** Removes a cluster with everything in it (undo brings it back). */
export function removeSite(id: string): void {
  update((d) => {
    const gone = new Set<string>([
      ...d.topology.exchanges.filter((x) => x.site === id).map((x) => x.id),
      ...d.topology.queues.filter((x) => x.site === id).map((x) => x.id),
      ...d.clients.producers.filter((x) => siteOf(d, x.id) === id).map((x) => x.id),
      ...d.clients.consumers.filter((x) => siteOf(d, x.id) === id).map((x) => x.id),
    ]);
    d.topology.exchanges = d.topology.exchanges.filter((x) => !gone.has(x.id));
    d.topology.queues = d.topology.queues.filter((x) => !gone.has(x.id));
    d.clients.producers = d.clients.producers.filter((x) => !gone.has(x.id));
    d.clients.consumers = d.clients.consumers.filter((x) => !gone.has(x.id));
    d.topology.bindings = d.topology.bindings.filter((b) => !gone.has(b.source) && !gone.has(b.destination));
    d.links = d.links.filter((l) => !gone.has(l.source) && !gone.has(l.destination));
    for (const x of d.topology.exchanges) if (x.alternateExchange !== null && gone.has(x.alternateExchange)) x.alternateExchange = null;
    for (const q of d.topology.queues) if (q.deadLetterExchange !== null && gone.has(q.deadLetterExchange)) q.deadLetterExchange = null;
    for (const g of gone) delete d.layout[g];
    d.sites = d.sites.filter((x) => x.id !== id);
    d.wanEvents = d.wanEvents.filter((e) => e.site !== id);
  });
}

export function addWanEvent(site: string | null): void {
  update((d) => {
    const mine = d.wanEvents.filter((e) => e.site === site);
    const last = mine.at(-1);
    d.wanEvents.push({ at: (last?.at ?? 0) + 5000, action: last?.action === "disconnect" ? "connect" : "disconnect", site });
    d.wanEvents.sort((a, b) => a.at - b.at);
  });
}

/** `index` counts the cluster's own WAN events. */
export function setWanEvent(site: string | null, index: number, fn: (e: WanEventSpec) => void): void {
  update((d) => {
    const e = d.wanEvents.filter((x) => x.site === site)[index];
    if (!e) return;
    fn(e);
    d.wanEvents.sort((a, b) => a.at - b.at);
  });
}

export function removeWanEvent(site: string | null, index: number): void {
  update((d) => {
    const e = d.wanEvents.filter((x) => x.site === site)[index];
    d.wanEvents = d.wanEvents.filter((x) => x !== e);
  });
}
