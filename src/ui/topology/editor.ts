/** Editor state: the scenario being edited, selection, undo/redo. */
import { create } from "zustand";
import { nextId } from "../../engine/builder";
import { autoLayout } from "../../engine/layout";
import {
  DEFAULT_EXCHANGE_ID,
  type NodeKind,
  type Point,
  type QueueType,
  type Scenario,
  defaultConsumer,
  defaultExchange,
  defaultProducer,
  defaultQueue,
  defaultLink,
  emptyScenario,
  isMqtt,
  type LinkKind,
  nodeKind,
  siteOf,
} from "../../engine/scenario";
import type { Version } from "../../engine/version";

export type Selection =
  | { type: "node"; id: string }
  | { type: "edge"; id: string }
  | { type: "message"; queueId: string; messageId: number }
  | null;

export type ConnectResult = { ok: true; created: Selection } | { ok: false };

const HISTORY = 100;

interface EditorState {
  scenario: Scenario;
  selection: Selection;
  past: Scenario[];
  future: Scenario[];
  /** Id of the demo the scenario came from, if any. */
  origin: string | null;
  /** Counts scenario loads and re-layouts (the canvas fits the view on change). */
  loads: number;
  /** Counts "align" actions (the canvas resets to 100 % zoom on change). */
  aligns: number;
  /** Further selected nodes (multi-select); the inspector shows `selection`. */
  marked: string[];
}

export const useEditor = create<EditorState>(() => ({
  scenario: emptyScenario(),
  selection: null,
  past: [],
  future: [],
  origin: null,
  loads: 0,
  aligns: 0,
  marked: [],
}));

const get = (): EditorState => useEditor.getState();

export function loadScenario(scenario: Scenario, origin: string | null = null): void {
  const s = structuredClone(scenario);
  if (Object.keys(s.layout).length === 0) s.layout = autoLayout(s);
  useEditor.setState((st) => ({ scenario: s, selection: null, marked: [], past: [], future: [], origin, loads: st.loads + 1 }));
}

/** Applies a change to a copy of the scenario. `history: false` for drags and version switches. */
export function update(fn: (draft: Scenario) => void, history = true): void {
  const cur = get().scenario;
  const draft = structuredClone(cur);
  fn(draft);
  useEditor.setState((st) => ({
    scenario: draft,
    past: history ? [...st.past, cur].slice(-HISTORY) : st.past,
    future: history ? [] : st.future,
  }));
}

export function undo(): void {
  const { past, scenario, future } = get();
  const prev = past.at(-1);
  if (!prev) return;
  useEditor.setState({ scenario: prev, past: past.slice(0, -1), future: [scenario, ...future], selection: validSelection(prev, get().selection), marked: [] });
}

export function redo(): void {
  const { past, scenario, future } = get();
  const next = future[0];
  if (!next) return;
  useEditor.setState({ scenario: next, past: [...past, scenario], future: future.slice(1), selection: validSelection(next, get().selection), marked: [] });
}

function validSelection(s: Scenario, sel: Selection): Selection {
  if (sel?.type === "node" && nodeKind(s, sel.id) === null) return null;
  return sel;
}

export function select(selection: Selection): void {
  useEditor.setState({ selection, marked: [] });
}

/** Adds a node to (or removes it from) a multi-selection; the last added one is inspected. */
export function mark(id: string, on: boolean): void {
  const { selection, marked } = get();
  const primary = selection?.type === "node" ? selection.id : null;
  const all = new Set([...marked, ...(primary !== null ? [primary] : [])]);
  if (on) all.add(id);
  else all.delete(id);
  const nextPrimary = on ? id : primary === id ? ([...all].at(-1) ?? null) : primary;
  all.delete(nextPrimary ?? "");
  useEditor.setState({ selection: nextPrimary === null ? null : { type: "node", id: nextPrimary }, marked: [...all] });
}

/** Ids of every selected node. */
export function selectedNodes(st: Pick<EditorState, "selection" | "marked"> = get()): string[] {
  return [...(st.selection?.type === "node" ? [st.selection.id] : []), ...st.marked];
}

function nodeIds(s: Scenario): string[] {
  return [...s.clients.producers, ...s.topology.exchanges, ...s.topology.queues, ...s.clients.consumers].map((x) => x.id);
}

/** Selects every node of the scenario. */
export function selectAll(): void {
  const ids = nodeIds(get().scenario);
  const [first, ...rest] = ids;
  useEditor.setState({ selection: first === undefined ? null : { type: "node", id: first }, marked: rest });
}

export function setVersion(v: Version): void {
  if (get().scenario.rabbitmqVersion !== v) update((d) => { d.rabbitmqVersion = v; }, false);
}

// ----------------------------------------------------------------- nodes

const BASE_NAME: Record<NodeKind, string> = { producer: "producer", exchange: "exchange", queue: "queue", consumer: "consumer" };

function uniqueName(s: Scenario, base: string): string {
  const names = new Set([
    ...s.topology.exchanges.map((x) => x.name), ...s.topology.queues.map((x) => x.name),
    ...s.clients.producers.map((x) => x.name), ...s.clients.consumers.map((x) => x.name),
  ]);
  for (let i = 1; ; i++) {
    const n = `${base}-${i}`;
    if (!names.has(n)) return n;
  }
}

export function addNode(kind: NodeKind, at: Point, queueType: QueueType = "classic"): string {
  let id = "";
  update((d) => {
    const name = uniqueName(d, kind === "queue" && (queueType === "stream" || queueType === "super-stream") ? queueType : BASE_NAME[kind]);
    switch (kind) {
      case "exchange":
        id = nextId(d, "exchange");
        d.topology.exchanges.push(defaultExchange(id, name));
        break;
      case "queue":
        id = nextId(d, "queue");
        d.topology.queues.push({ ...defaultQueue(id, name), type: queueType });
        break;
      case "producer":
        id = nextId(d, "producer");
        d.clients.producers.push(defaultProducer(id, name));
        break;
      case "consumer":
        id = nextId(d, "consumer");
        d.clients.consumers.push(defaultConsumer(id, name));
        break;
      default:
        break;
    }
    if (d.sites.length > 0) {
      const site = siteAt(d, at);
      for (const e of [...d.topology.exchanges, ...d.topology.queues, ...d.clients.producers, ...d.clients.consumers]) if (e.id === id) e.site = site;
    }
    d.layout[id] = { x: Math.round(at.x), y: Math.round(at.y) };
  });
  select({ type: "node", id });
  return id;
}

/** Removes a node and every reference to it. */
export function removeNode(id: string): void {
  removeNodes([id]);
}

/** Removes nodes and every reference to them, as one undo step. */
export function removeNodes(ids: readonly string[]): void {
  if (ids.length === 0) return;
  update((d) => { for (const id of ids) removeFrom(d, id); });
  select(null);
}

function removeFrom(d: Scenario, id: string): void {
  {
    d.topology.exchanges = d.topology.exchanges.filter((x) => x.id !== id);
    d.topology.queues = d.topology.queues.filter((x) => x.id !== id);
    d.clients.producers = d.clients.producers.filter((x) => x.id !== id);
    d.clients.consumers = d.clients.consumers.filter((x) => x.id !== id);
    d.topology.bindings = d.topology.bindings.filter((b) => b.source !== id && b.destination !== id);
    d.links = d.links.filter((l) => l.source !== id && l.destination !== id);
    for (const x of d.topology.exchanges) if (x.alternateExchange === id) x.alternateExchange = null;
    for (const q of d.topology.queues) if (q.deadLetterExchange === id) q.deadLetterExchange = null;
    for (const p of d.clients.producers) if (p.exchange === id) p.exchange = null;
    for (const c of d.clients.consumers) {
      if (c.queue === id) c.queue = null;
      if (c.subscribeTo === id) c.subscribeTo = null;
    }
    delete d.layout[id];
  }
}

/** Removes a connection: binding, or the reference behind a producer/consumer/dead-letter/alternate edge. */
export function removeEdge(edgeId: string): void {
  const [kind, rest = ""] = edgeId.split(/:(.*)/s);
  const ownerId = rest.split(">")[0] ?? "";
  update((d) => {
    if (kind === "b") d.topology.bindings = d.topology.bindings.filter((b) => b.id !== rest);
    else if (kind === "l") d.links = d.links.filter((l) => l.id !== rest);
    else if (kind === "p") for (const p of d.clients.producers) { if (p.id === ownerId) p.exchange = null; }
    else if (kind === "c") for (const c of d.clients.consumers) { if (c.id === ownerId) { c.queue = null; c.subscribeTo = null; } }
    else if (kind === "d") for (const q of d.topology.queues) { if (q.id === ownerId) q.deadLetterExchange = null; }
    else if (kind === "a") for (const x of d.topology.exchanges) { if (x.id === ownerId) x.alternateExchange = null; }
  });
  select(null);
}

export function removeSelection(): void {
  const sel = get().selection;
  if (sel?.type === "node") removeNodes(selectedNodes());
  else if (sel?.type === "edge") removeEdge(sel.id);
}

/** Which link kinds can run from `source` to `target`. */
export function linkKindsFor(s: Scenario, source: string, target: string): LinkKind[] {
  if (source === target) return [];
  const q = (id: string) => s.topology.queues.find((x) => x.id === id);
  const x = (id: string) => s.topology.exchanges.find((e) => e.id === id && e.id !== DEFAULT_EXCHANGE_ID);
  const sq = q(source);
  const queueLike = (v: ReturnType<typeof q>): boolean => v !== undefined && v.type !== "stream" && v.type !== "super-stream";
  const out: LinkKind[] = [];
  if (queueLike(sq) && (queueLike(q(target)) || x(target))) out.push("shovel");
  if (queueLike(sq) && queueLike(q(target))) out.push("federation-queue");
  if (x(source) && x(target)) out.push("federation-exchange");
  return out;
}

/** Adds a shovel or federation link (keyboard and list-view path; the canvas drag creates bindings). */
export function addLink(kind: LinkKind, source: string, destination: string): void {
  let id = "";
  update((d) => {
    id = nextId(d, "link");
    const l = defaultLink(id, kind, source, destination);
    l.name = `${kind === "shovel" ? "shovel" : "federation"}-${id}`;
    d.links.push(l);
  });
  select({ type: "edge", id: `l:${id}` });
}

/** A client not connected to anything yet joins the cluster of whatever it connects to. */
function unconnectedClient(s: Scenario, id: string): boolean {
  const p = s.clients.producers.find((x) => x.id === id);
  if (p) return p.exchange === null;
  const c = s.clients.consumers.find((x) => x.id === id);
  return c !== undefined && c.queue === null && c.subscribeTo === null;
}

/** Cluster of the node nearest to a point (new nodes join the cluster they are dropped into). */
function siteAt(s: Scenario, at: Point): string | null {
  let best: string | null = null;
  let dist = Infinity;
  for (const [id, p] of Object.entries(s.layout)) {
    const d = (p.x - at.x) ** 2 + (p.y - at.y) ** 2;
    if (d < dist) { dist = d; best = id; }
  }
  return best === null ? null : siteOf(s, best);
}

/** Can a drag from `source` to `target` create something meaningful? */
export function canConnect(s: Scenario, source: string, target: string): boolean {
  if (source === target) return false;
  // Separate clusters share nothing: only shovels and federation cross (see linkKindsFor).
  if (s.sites.length > 0 && siteOf(s, source) !== siteOf(s, target) && !unconnectedClient(s, source) && !unconnectedClient(s, target)) return false;
  const a = nodeKind(s, source);
  const b = nodeKind(s, target);
  const typeOf = (id: string): string | undefined => s.topology.queues.find((q) => q.id === id)?.type;
  // Super streams own their exchange and bindings; streams do not dead-letter.
  if (a === "exchange" && b === "queue" && typeOf(target) === "super-stream") return false;
  if (a === "queue" && b === "exchange" && typeOf(source) !== "classic" && typeOf(source) !== "quorum") return false;
  // MQTT subscribers attach to a topic exchange; the plugin creates their queue.
  const mqttConsumer = (id: string): boolean => s.clients.consumers.some((c) => c.id === id && isMqtt(c.protocol));
  const topic = (id: string): boolean => s.topology.exchanges.some((x) => x.id === id && x.type === "topic");
  if ((b === "consumer" && mqttConsumer(target)) || (a === "consumer" && mqttConsumer(source))) {
    return (a === "exchange" && topic(source)) || (b === "exchange" && topic(target));
  }
  return (
    (a === "producer" && (b === "exchange" || b === "queue")) ||
    (a === "exchange" && (b === "exchange" || b === "queue")) ||
    (a === "queue" && (b === "consumer" || b === "exchange")) ||
    (a === "consumer" && b === "queue")
  );
}

/**
 * Connects two nodes with the meaning their kinds imply:
 * producer→exchange (publish to), producer→queue (default exchange),
 * exchange→queue/exchange (binding), queue→consumer (consume),
 * queue→exchange (dead-letter exchange).
 */
export function connect(source: string, target: string): ConnectResult {
  const s = get().scenario;
  if (!canConnect(s, source, target)) return { ok: false };
  const a = nodeKind(s, source);
  const b = nodeKind(s, target);
  let created: Selection = null;
  update((d) => {
    if (a === "producer") {
      const p = d.clients.producers.find((x) => x.id === source);
      if (!p) return;
      const tq = d.topology.queues.find((q) => q.id === target);
      if (b === "exchange" || tq?.type === "super-stream") p.exchange = target;
      else {
        p.exchange = DEFAULT_EXCHANGE_ID;
        p.site = tq?.site ?? null;
        p.routingKeys = [d.topology.queues.find((q) => q.id === target)?.name ?? ""];
      }
      created = { type: "node", id: source };
    } else if ((a === "exchange" && b === "consumer") || (a === "consumer" && b === "exchange")) {
      // MQTT subscription
      const c = d.clients.consumers.find((x) => x.id === (b === "consumer" ? target : source));
      if (c) c.subscribeTo = b === "consumer" ? source : target;
      created = { type: "node", id: c?.id ?? target };
    } else if (a === "exchange") {
      const x = d.topology.exchanges.find((e) => e.id === source);
      const destName = d.topology.queues.find((q) => q.id === target)?.name ?? d.topology.exchanges.find((e) => e.id === target)?.name ?? "";
      const kind = x?.type === "x-delayed-message" ? x.delayedType : x?.type;
      const routingKey = kind === "direct" ? destName : kind === "topic" ? "#" : kind === "x-consistent-hash" ? "10" : "";
      const id = nextId(d, "binding");
      d.topology.bindings.push({ id, source, destination: target, routingKey, arguments: x?.type === "headers" ? { "x-match": "all" } : {} });
      created = { type: "edge", id: `b:${id}` };
    } else if (a === "queue" && b === "consumer") {
      const c = d.clients.consumers.find((x) => x.id === target);
      if (c) c.queue = source;
      created = { type: "node", id: target };
    } else if (a === "consumer") {
      const c = d.clients.consumers.find((x) => x.id === source);
      if (c) c.queue = target;
      created = { type: "node", id: source };
    } else if (a === "queue") {
      const q = d.topology.queues.find((x) => x.id === source);
      if (q) q.deadLetterExchange = target;
      created = { type: "node", id: source };
    }
  });
  select(created);
  return { ok: true, created };
}

/** Renames a queue and keeps default-exchange producers and dead-letter keys pointing at it. */
export function renameQueue(id: string, name: string): void {
  update((d) => {
    const q = d.topology.queues.find((x) => x.id === id);
    if (!q) return;
    const old = q.name;
    q.name = name;
    if (old === "") return;
    for (const p of d.clients.producers) {
      if (p.exchange === DEFAULT_EXCHANGE_ID) p.routingKeys = p.routingKeys.map((k) => (k === old ? name : k));
    }
    for (const other of d.topology.queues) {
      if (other.deadLetterExchange === DEFAULT_EXCHANGE_ID && other.deadLetterRoutingKey === old) other.deadLetterRoutingKey = name;
    }
  });
}

export function arrange(): void {
  update((d) => { d.layout = autoLayout(d); });
  useEditor.setState((st) => ({ loads: st.loads + 1 }));
}

/** Auto layout, then the canvas resets to 100 % zoom (see Canvas). */
export function align(): void {
  update((d) => { d.layout = autoLayout(d); });
  useEditor.setState((st) => ({ aligns: st.aligns + 1 }));
}
