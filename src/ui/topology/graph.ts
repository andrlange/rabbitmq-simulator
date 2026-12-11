/** Visual connections derived from a scenario (canvas edges and list view). */
import { DEFAULT_EXCHANGE_ID, type ExchangeSpec, type Scenario, isMqtt } from "../../engine/scenario";
import { edgeIds, formatHeaderValue } from "../../engine/simulation";

export type EdgeVariant = "producer" | "direct" | "binding" | "consumer" | "deadLetter" | "alternate" | "shovel" | "federation";

export interface EdgeModel {
  id: string;
  source: string;
  target: string;
  variant: EdgeVariant;
  /** Label shown on the tube (routing key, header match), already formatted. */
  label: string | null;
  bindingId: string | null;
}

export function bindingLabel(x: ExchangeSpec | undefined, routingKey: string, args: Record<string, unknown>): string | null {
  if (!x || x.type === "fanout") return null;
  if (x.type === "headers") {
    const match = typeof args["x-match"] === "string" ? args["x-match"] : "all";
    const pairs = Object.entries(args)
      .filter(([k]) => k !== "x-match")
      .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`);
    return `${match}: ${pairs.join(", ") || "*"}`;
  }
  return routingKey === "" ? '""' : routingKey;
}

export function buildEdges(s: Scenario): EdgeModel[] {
  const out: EdgeModel[] = [];
  const exById = new Map(s.topology.exchanges.map((x) => [x.id, x]));
  // The default exchange routes by queue name within one cluster.
  const queueByName = (site: string | null, name: string): string | undefined => s.topology.queues.find((q) => q.site === site && q.name === name)?.id;

  for (const p of s.clients.producers) {
    if (p.exchange === null) continue;
    if (p.exchange === DEFAULT_EXCHANGE_ID) {
      for (const key of new Set(p.routingKeys)) {
        const q = queueByName(p.site, key);
        if (q !== undefined) out.push({ id: edgeIds.producerDirect(p.id, q), source: p.id, target: q, variant: "direct", label: null, bindingId: null });
      }
    } else if (exById.has(p.exchange) || s.topology.queues.some((q) => q.id === p.exchange && q.type === "super-stream")) {
      out.push({ id: edgeIds.producer(p.id), source: p.id, target: p.exchange, variant: "producer", label: null, bindingId: null });
    }
  }
  for (const b of s.topology.bindings) {
    const args: Record<string, unknown> = { ...b.arguments };
    out.push({
      id: edgeIds.binding(b.id), source: b.source, target: b.destination, variant: "binding",
      label: bindingLabel(exById.get(b.source), b.routingKey, args), bindingId: b.id,
    });
  }
  for (const x of s.topology.exchanges) {
    if (x.alternateExchange !== null && exById.has(x.alternateExchange)) {
      out.push({ id: edgeIds.alternate(x.id), source: x.id, target: x.alternateExchange, variant: "alternate", label: null, bindingId: null });
    }
  }
  for (const q of s.topology.queues) {
    if (q.deadLetterExchange === null) continue;
    let target: string | undefined;
    if (q.deadLetterExchange !== DEFAULT_EXCHANGE_ID) target = exById.has(q.deadLetterExchange) ? q.deadLetterExchange : undefined;
    else if (q.deadLetterRoutingKey !== null) target = queueByName(q.site, q.deadLetterRoutingKey);
    if (target !== undefined) out.push({ id: edgeIds.deadLetter(q.id), source: q.id, target, variant: "deadLetter", label: q.deadLetterRoutingKey, bindingId: null });
  }
  for (const c of s.clients.consumers) {
    // MQTT subscribers bind a plugin-made queue to a topic exchange: drawn as exchange → consumer.
    if (isMqtt(c.protocol)) {
      if (c.subscribeTo !== null && exById.has(c.subscribeTo)) {
        out.push({ id: edgeIds.consumer(c.id), source: c.subscribeTo, target: c.id, variant: "consumer", label: c.topicFilters.join(" "), bindingId: null });
      }
    } else if (c.queue !== null) out.push({ id: edgeIds.consumer(c.id), source: c.queue, target: c.id, variant: "consumer", label: null, bindingId: null });
  }
  const nodes = new Set([...exById.keys(), ...s.topology.queues.map((q) => q.id)]);
  for (const l of s.links) {
    if (!nodes.has(l.source) || !nodes.has(l.destination)) continue;
    out.push({ id: edgeIds.link(l.id), source: l.source, target: l.destination, variant: l.kind === "shovel" ? "shovel" : "federation", label: l.name, bindingId: null });
  }
  return out;
}

export { formatHeaderValue };
