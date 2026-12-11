import { type BindingDef, type CoreExchangeType, type ExchangeDef, type Headers, type MessageProperties, isCoreExchangeType } from "../model";
import { headersMatch } from "./headers";
import { murmur3 } from "./murmur3";
import { topicMatches } from "./topic";

export interface RoutingTopology {
  exchanges: ReadonlyMap<string, ExchangeDef>;
  queues: ReadonlySet<string>;
  /** Bindings grouped by source exchange. */
  bindingsBySource: ReadonlyMap<string, readonly BindingDef[]>;
}

export interface RouteResult {
  /** Destination queues, each at most once, in discovery order. */
  queues: string[];
  /** Exchanges the message passed through (including alternate exchanges). */
  exchanges: string[];
  /** Alternate exchanges that were used because an exchange could not route. */
  alternates: string[];
  /** Bindings the message travelled through (for visualisation). */
  bindings: BindingDef[];
}

export interface RouteContext {
  /** Message properties (consistent hash on a property). */
  properties?: MessageProperties;
  /** Uniform random integer in [0, n) (local random exchange); must be deterministic. */
  random?: (n: number) => number;
}

function bindingMatches(type: CoreExchangeType, b: BindingDef, routingKeys: readonly string[], headers: Headers | undefined): boolean {
  switch (type) {
    case "fanout":
      return true;
    case "direct":
      return routingKeys.includes(b.routingKey);
    case "topic":
      return routingKeys.some((rk) => topicMatches(b.routingKey, rk));
    case "headers":
      return headersMatch(b.arguments, headers);
    default:
      return false;
  }
}

/** Routing type of a delayed-message exchange once the delay is over (x-delayed-type). */
export function delayedType(ex: ExchangeDef): CoreExchangeType {
  const t = ex.arguments["x-delayed-type"];
  return isCoreExchangeType(t) ? t : "direct";
}

/** Weight of a consistent-hash binding: its routing key as a positive integer, else 0. */
export function hashWeight(routingKey: string): number {
  return /^[1-9]\d{0,5}$/.test(routingKey) ? Number(routingKey) : 0;
}

/** What the consistent-hash exchange hashes: a header, a property, or the routing key. */
export function hashInput(ex: ExchangeDef, routingKey: string, headers: Headers | undefined, properties: MessageProperties | undefined): string {
  const header = ex.arguments["hash-header"];
  if (typeof header === "string" && header !== "") {
    const v = headers?.[header];
    return v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v);
  }
  const prop = ex.arguments["hash-property"];
  if (prop === "message_id") return properties?.messageId ?? "";
  if (prop === "correlation_id") return properties?.correlationId ?? "";
  if (prop === "timestamp") return properties?.timestamp === undefined ? "" : String(properties.timestamp);
  return routingKey;
}

/**
 * Consistent hashing: every binding puts `weight` points on a ring; a message goes to the
 * binding owning the first point at or after the hash of its input. Each destination gets a
 * share proportional to its weight, and adding a binding moves only part of the keys. The
 * simulator uses its own hash, so the queue chosen for one key can differ from RabbitMQ.
 * https://github.com/rabbitmq/rabbitmq-server/tree/main/deps/rabbitmq_consistent_hash_exchange
 */
export function consistentHashPick(candidates: readonly BindingDef[], input: string): BindingDef | null {
  const ring: Array<[number, BindingDef]> = [];
  for (const b of candidates) {
    const w = hashWeight(b.routingKey);
    for (let i = 0; i < w; i++) ring.push([murmur3(`${b.destinationType}:${b.destination}:${i}`, 0), b]);
  }
  if (ring.length === 0) return null;
  ring.sort((a, b) => a[0] - b[0]);
  const h = murmur3(input, 0);
  return (ring.find(([p]) => p >= h) ?? ring[0]!)[1];
}

/**
 * Routes a message through exchanges, exchange-to-exchange bindings and
 * alternate exchanges. The default exchange ("") delivers to the queue named
 * like the routing key. Every exchange is visited at most once (cycle-safe).
 * An exchange that matches no binding hands the message to its
 * "alternate-exchange", if that exists.
 */
export function route(
  topo: RoutingTopology,
  exchangeName: string,
  routingKeys: readonly string[],
  headers: Headers | undefined,
  ctx: RouteContext = {},
): RouteResult {
  const result: RouteResult = { queues: [], exchanges: [], alternates: [], bindings: [] };
  const queueSet = new Set<string>();
  const visited = new Set<string>();
  const work: string[] = [exchangeName];

  const addQueue = (q: string): void => {
    if (topo.queues.has(q) && !queueSet.has(q)) {
      queueSet.add(q);
      result.queues.push(q);
    }
  };

  while (work.length > 0) {
    const name = work.shift()!;
    if (visited.has(name)) continue;
    visited.add(name);
    result.exchanges.push(name);

    if (name === "") {
      for (const rk of routingKeys) addQueue(rk);
      continue;
    }
    const ex = topo.exchanges.get(name);
    if (!ex) continue;

    const candidates = (topo.bindingsBySource.get(name) ?? []).filter((b) =>
      b.destinationType === "queue" ? topo.queues.has(b.destination) : topo.exchanges.has(b.destination),
    );
    let selected: BindingDef[];
    if (ex.type === "x-consistent-hash") {
      const pick = consistentHashPick(candidates, hashInput(ex, routingKeys[0] ?? "", headers, ctx.properties));
      selected = pick ? [pick] : [];
    } else if (ex.type === "x-local-random") {
      // One random local queue; on a single node every bound queue is local.
      // https://www.rabbitmq.com/docs/local-random-exchange
      const queues = candidates.filter((b) => b.destinationType === "queue");
      const i = queues.length > 0 ? (ctx.random?.(queues.length) ?? 0) : -1;
      selected = i >= 0 && queues[i] ? [queues[i]] : [];
    } else {
      // The recent history exchange routes like fanout.
      // https://github.com/rabbitmq/rabbitmq-server/tree/main/deps/rabbitmq_recent_history_exchange
      const type = ex.type === "x-delayed-message" ? delayedType(ex) : ex.type === "x-recent-history" ? "fanout" : ex.type;
      selected = candidates.filter((b) => bindingMatches(type, b, routingKeys, headers));
    }

    for (const b of selected) {
      result.bindings.push(b);
      if (b.destinationType === "queue") addQueue(b.destination);
      else work.push(b.destination);
    }

    const ae = ex.arguments["alternate-exchange"];
    if (selected.length === 0 && typeof ae === "string" && topo.exchanges.has(ae) && !visited.has(ae)) {
      result.alternates.push(ae);
      work.push(ae);
    }
  }
  return result;
}
