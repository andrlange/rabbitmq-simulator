import type { BindingDef, ExchangeDef, Headers } from "../model";
import { headersMatch } from "./headers";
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

function bindingMatches(ex: ExchangeDef, b: BindingDef, routingKeys: readonly string[], headers: Headers | undefined): boolean {
  switch (ex.type) {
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

    let matched = 0;
    for (const b of topo.bindingsBySource.get(name) ?? []) {
      if (!bindingMatches(ex, b, routingKeys, headers)) continue;
      if (b.destinationType === "queue") {
        if (topo.queues.has(b.destination)) {
          matched++;
          result.bindings.push(b);
          addQueue(b.destination);
        }
      } else if (topo.exchanges.has(b.destination)) {
        matched++;
        result.bindings.push(b);
        work.push(b.destination);
      }
    }

    const ae = ex.arguments["alternate-exchange"];
    if (matched === 0 && typeof ae === "string" && topo.exchanges.has(ae) && !visited.has(ae)) {
      result.alternates.push(ae);
      work.push(ae);
    }
  }
  return result;
}
