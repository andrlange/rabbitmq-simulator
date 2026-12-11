/**
 * RabbitMQ definitions.json (management export/import), topology only.
 * https://www.rabbitmq.com/docs/definitions
 */
import { autoLayout } from "./layout";
import { type Arguments, EXCHANGE_TYPES, type ExchangeType, isCoreExchangeType } from "./model";
import {
  DEFAULT_EXCHANGE_ID,
  type ExchangeSpec,
  type LinkSpec,
  type QueueSpec,
  SHOVEL_ACK_MODES,
  type Scenario,
  defaultExchange,
  defaultLink,
  defaultQueue,
  emptyScenario,
  exchangeArguments,
  isHeaderValue,
  queueArguments,
  streamArguments,
  scenarioForSite,
  siteHost,
  siteOf,
} from "./scenario";
import { POLICY_APPLY_TO } from "./policies";
import type { Version } from "./version";

const VHOST = "/";

/**
 * A super stream is stored as RabbitMQ stores it: a direct exchange with x-super-stream,
 * one stream per partition and a binding per partition.
 * https://www.rabbitmq.com/docs/streams#super-streams
 */
function superStreamDefinitions(s: Scenario): { queues: Obj[]; exchanges: Obj[]; bindings: Obj[] } {
  const out = { queues: [] as Obj[], exchanges: [] as Obj[], bindings: [] as Obj[] };
  for (const q of s.topology.queues) {
    if (q.type !== "super-stream" || q.name === "") continue;
    out.exchanges.push({ name: q.name, vhost: VHOST, type: "direct", durable: true, auto_delete: false, internal: false, arguments: { "x-super-stream": true } });
    q.partitions.forEach((key, i) => {
      const part = `${q.name}-${key}`;
      out.queues.push({
        name: part, vhost: VHOST, durable: true, auto_delete: false,
        arguments: { ...streamArguments(q), "x-queue-type": "stream", "x-stream-partition-order": i },
      });
      out.bindings.push({
        source: q.name, vhost: VHOST, destination: part, destination_type: "queue", routing_key: key, arguments: { "x-stream-partition-order": i },
      });
    });
  }
  return out;
}

/**
 * Shovels become "shovel" parameters; federation becomes an upstream parameter plus a policy
 * that applies it to the downstream exchange or queue. Both ends point at the same broker
 * (amqp://), as in the simulator.
 * https://www.rabbitmq.com/docs/shovel-dynamic
 * https://www.rabbitmq.com/docs/federation-reference
 */
/** Exact-name policy pattern. */
function escapeRegExp(name: string): string {
  return name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Shovels go with the cluster they consume from; federation is configured on the downstream
 * cluster. A link to another cluster points its URI at that cluster.
 */
function linkDefinitions(s: Scenario, site: string | null): { parameters: Obj[]; policies: Obj[] } {
  const nameOf = (id: string): string | undefined => s.topology.queues.find((q) => q.id === id)?.name ?? s.topology.exchanges.find((x) => x.id === id)?.name;
  const uri = (id: string): string => (siteOf(s, id) === site ? "amqp://" : `amqp://${siteHost(s, siteOf(s, id))}`);
  const parameters: Obj[] = [];
  const policies: Obj[] = [];
  for (const l of s.links) {
    const src = nameOf(l.source);
    const dst = nameOf(l.destination);
    if (src === undefined || dst === undefined) continue;
    if (siteOf(s, l.kind === "shovel" ? l.source : l.destination) !== site) continue;
    if (l.kind === "shovel") {
      const toQueue = s.topology.queues.some((q) => q.id === l.destination);
      parameters.push({
        vhost: VHOST, component: "shovel", name: l.name,
        value: {
          "src-protocol": "amqp091", "src-uri": uri(l.source), "src-queue": src, "src-prefetch-count": l.prefetch,
          "src-delete-after": l.deleteAfter ?? "never",
          "dest-protocol": "amqp091", "dest-uri": uri(l.destination),
          ...(toQueue ? { "dest-queue": dst } : { "dest-exchange": dst, ...(l.routingKey !== null ? { "dest-exchange-key": l.routingKey } : {}) }),
          "ack-mode": l.ackMode, "reconnect-delay": 5,
        },
      });
    } else {
      const queue = l.kind === "federation-queue";
      parameters.push({
        vhost: VHOST, component: "federation-upstream", name: l.name,
        value: { uri: uri(l.source), "prefetch-count": l.prefetch, ...(queue ? { queue: src } : { exchange: src, "max-hops": l.maxHops }) },
      });
      policies.push({
        vhost: VHOST, name: `federate-${l.name}`, pattern: `^${escapeRegExp(dst)}$`, "apply-to": queue ? "queues" : "exchanges",
        definition: { "federation-upstream": l.name }, priority: 0,
      });
    }
  }
  return { parameters, policies };
}

/**
 * Classic queue mirroring is configured by policy (≤3.13).
 * https://www.rabbitmq.com/docs/3.13/ha#mirroring-arguments
 */
function mirrorPolicies(s: Scenario): Obj[] {
  return s.topology.queues.flatMap((q) => {
    if (q.type !== "classic" || q.mirroring === null || q.name === "") return [];
    const definition: Obj = { "ha-mode": q.mirroring.mode, "ha-sync-mode": q.mirroring.sync };
    if (q.mirroring.mode === "exactly") definition["ha-params"] = q.mirroring.count;
    return [{ vhost: VHOST, name: `ha-${q.name}`, pattern: `^${escapeRegExp(q.name)}$`, "apply-to": "queues", priority: 0, definition }];
  });
}

/** Policies and operator policies of the scenario, in the management format. */
function userPolicies(s: Scenario, operator: boolean): Obj[] {
  return s.policies.filter((p) => p.operator === operator).map((p) => ({
    vhost: VHOST, name: p.name, pattern: p.pattern, "apply-to": p.applyTo, priority: p.priority, definition: p.definition,
  }));
}

/** definitions.json of one cluster (site id, or null for the main cluster). */
export function toDefinitions(full: Scenario, site: string | null = null): Record<string, unknown> {
  const s = scenarioForSite(full, site);
  const exName = new Map(s.topology.exchanges.map((x) => [x.id, x.name]));
  const qName = new Map(s.topology.queues.filter((q) => q.type !== "super-stream").map((q) => [q.id, q.name]));
  const supers = superStreamDefinitions(s);
  const links = linkDefinitions(full, site);
  return {
    rabbit_version: `${s.rabbitmqVersion}.0`,
    rabbitmq_version: `${s.rabbitmqVersion}.0`,
    product_name: "RabbitMQ",
    vhosts: [{ name: VHOST }],
    users: [],
    permissions: [],
    topic_permissions: [],
    parameters: links.parameters,
    global_parameters: [],
    policies: [...links.policies, ...mirrorPolicies(s), ...userPolicies(s, false)],
    operator_policies: userPolicies(s, true),
    queues: [
      ...s.topology.queues.filter((q) => q.name !== "" && q.type !== "super-stream").map((q) => ({
        name: q.name, vhost: VHOST, durable: q.durable, auto_delete: q.autoDelete, arguments: queueArguments(s, q),
      })),
      ...supers.queues,
    ],
    exchanges: [
      ...s.topology.exchanges.filter((x) => !x.name.startsWith("amq.")).map((x) => ({
        name: x.name, vhost: VHOST, type: x.type, durable: x.durable, auto_delete: false, internal: x.internal, arguments: exchangeArguments(s, x),
      })),
      ...supers.exchanges,
    ],
    bindings: [...supers.bindings, ...s.topology.bindings.flatMap((b) => {
      const source = exName.get(b.source);
      const toQueue = qName.get(b.destination);
      const destination = toQueue ?? exName.get(b.destination);
      if (source === undefined || destination === undefined) return [];
      return [{
        source, vhost: VHOST, destination, destination_type: toQueue !== undefined ? "queue" : "exchange",
        routing_key: b.routingKey, arguments: b.arguments,
      }];
    })],
  };
}

export interface DefinitionsImport {
  scenario: Scenario;
  /** Vhost that was imported. */
  vhost: string;
  /** Number of objects skipped (other vhosts, unknown exchange types, ...). */
  skipped: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const str = (o: Obj, k: string): string => (typeof o[k] === "string" ? o[k] : "");
const PREDECLARED: Record<string, ExchangeType> = {
  "amq.direct": "direct", "amq.fanout": "fanout", "amq.topic": "topic", "amq.headers": "headers", "amq.match": "headers",
  // Event exchange plugin: a binding to it means the plugin is enabled.
  "amq.rabbitmq.event": "topic",
};

function args(o: Obj): Arguments {
  const out: Arguments = {};
  const a = o["arguments"];
  if (isObj(a)) for (const [k, v] of Object.entries(a)) if (isHeaderValue(v)) out[k] = v;
  return out;
}

function intArg(a: Arguments, k: string): number | null {
  const v = a[k];
  delete a[k];
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}

/** Imports exchanges, queues and bindings of one vhost ("/" if present). Producers and consumers are not part of definitions. */
/** Moves the stream arguments of a declaration into the spec. */
function streamFields(q: QueueSpec, a: Arguments): void {
  q.maxLengthBytes = intArg(a, "x-max-length-bytes");
  const age = a["x-max-age"];
  if (typeof age === "string") { q.maxAge = age; delete a["x-max-age"]; }
  q.maxSegmentSizeBytes = intArg(a, "x-stream-max-segment-size-bytes");
  const io = a["x-stream-initial-offset"];
  if (io === "first" || io === "last" || io === "next") { q.initialOffset = io; delete a["x-stream-initial-offset"]; }
  delete a["x-queue-type"];
  delete a["x-stream-partition-order"];
}

export function fromDefinitions(input: unknown, version: Version): DefinitionsImport | null {
  if (!isObj(input)) return null;
  const queues = objs(input["queues"]);
  const exchanges = objs(input["exchanges"]);
  const bindings = objs(input["bindings"]);
  if (queues.length + exchanges.length + bindings.length === 0 && !Array.isArray(input["queues"])) return null;
  const vhosts = [...new Set([...queues, ...exchanges, ...bindings].map((o) => str(o, "vhost")))];
  const vhost = vhosts.includes(VHOST) ? VHOST : (vhosts[0] ?? VHOST);
  let skipped = 0;
  const inVhost = (o: Obj): boolean => {
    const ok = str(o, "vhost") === vhost || (vhosts.length === 0);
    if (!ok) skipped++;
    return ok;
  };

  const s = emptyScenario(version);
  const exId = new Map<string, string>();
  const qId = new Map<string, string>();
  const exArgs = new Map<string, Arguments>();
  let n = 0;
  const id = (p: string): string => `${p}${++n}`;

  const addExchange = (name: string, type: ExchangeType, o: Obj | null): void => {
    const spec: ExchangeSpec = { ...defaultExchange(id("x"), name), type };
    if (o) {
      spec.durable = o["durable"] !== false;
      spec.internal = o["internal"] === true;
      exArgs.set(spec.id, args(o));
    }
    s.topology.exchanges.push(spec);
    exId.set(name, spec.id);
  };

  // Super streams: an exchange with x-super-stream and its partition streams become one node.
  const superNames = new Set(
    exchanges.filter((o) => str(o, "vhost") === vhost && isObj(o["arguments"]) && o["arguments"]["x-super-stream"] === true).map((o) => str(o, "name")),
  );
  const partitionsOf = new Map<string, Array<{ key: string; queue: string; order: number }>>();
  for (const o of bindings) {
    const src = str(o, "source");
    if (str(o, "vhost") !== vhost || !superNames.has(src)) continue;
    const a = args(o);
    const order = typeof a["x-stream-partition-order"] === "number" ? a["x-stream-partition-order"] : Number.MAX_SAFE_INTEGER;
    partitionsOf.set(src, [...(partitionsOf.get(src) ?? []), { key: str(o, "routing_key"), queue: str(o, "destination"), order }]);
  }
  const partitionQueues = new Set([...partitionsOf.values()].flat().map((p) => p.queue));

  for (const o of exchanges) {
    if (!inVhost(o)) continue;
    const name = str(o, "name");
    if (superNames.has(name)) continue;
    const type = EXCHANGE_TYPES.find((t) => t === o["type"]);
    if (name === "" || name.startsWith("amq.") || type === undefined) { skipped++; continue; }
    addExchange(name, type, o);
  }
  // Bindings may reference predeclared amq.* exchanges.
  for (const o of bindings) {
    const src = str(o, "source");
    const t = PREDECLARED[src];
    if (str(o, "vhost") === vhost && t !== undefined && !exId.has(src)) {
      addExchange(src, t, null);
      if (src === "amq.rabbitmq.event") s.broker.eventExchange = true;
    }
  }
  for (const x of s.topology.exchanges) {
    const a = exArgs.get(x.id) ?? {};
    const ae = a["alternate-exchange"];
    if (typeof ae === "string") x.alternateExchange = exId.get(ae) ?? null;
    if (isCoreExchangeType(a["x-delayed-type"])) x.delayedType = a["x-delayed-type"];
    if (typeof a["hash-header"] === "string") x.hashHeader = a["hash-header"];
    const hl = a["x-recent-history-length"];
    if (typeof hl === "number" && Number.isInteger(hl) && hl > 0) x.historyLength = hl;
    const hp = a["hash-property"];
    if (hp === "message_id" || hp === "correlation_id" || hp === "timestamp") x.hashProperty = hp;
  }


  for (const [name, parts] of partitionsOf) {
    parts.sort((x, y) => x.order - y.order);
    const first = queues.find((o) => str(o, "name") === parts[0]?.queue && str(o, "vhost") === vhost);
    const a = first ? args(first) : {};
    const q: QueueSpec = { ...defaultQueue(id("q"), name), type: "super-stream", partitions: parts.map((p) => p.key) };
    streamFields(q, a);
    q.extraArguments = a;
    s.topology.queues.push(q);
  }

  for (const o of queues) {
    if (!inVhost(o)) continue;
    const name = str(o, "name");
    if (name === "") { skipped++; continue; }
    if (partitionQueues.has(name)) continue;
    const a = args(o);
    if (a["x-queue-type"] === "stream") {
      const q: QueueSpec = { ...defaultQueue(id("q"), name), type: "stream" };
      streamFields(q, a);
      placementFields(q, a);
      q.extraArguments = a;
      s.topology.queues.push(q);
      qId.set(name, q.id);
      continue;
    }
    const q: QueueSpec = { ...defaultQueue(id("q"), name), durable: o["durable"] !== false, autoDelete: o["auto_delete"] === true };
    q.messageTtl = intArg(a, "x-message-ttl");
    const expires = intArg(a, "x-expires");
    q.expires = expires === 0 ? null : expires;
    q.maxLength = intArg(a, "x-max-length");
    q.maxLengthBytes = intArg(a, "x-max-length-bytes");
    q.maxPriority = intArg(a, "x-max-priority");
    const ov = a["x-overflow"];
    if (ov === "drop-head" || ov === "reject-publish" || ov === "reject-publish-dlx") { q.overflow = ov; delete a["x-overflow"]; }
    const dlx = a["x-dead-letter-exchange"];
    if (typeof dlx === "string") {
      const target = dlx === "" ? DEFAULT_EXCHANGE_ID : exId.get(dlx);
      if (target !== undefined) { q.deadLetterExchange = target; delete a["x-dead-letter-exchange"]; }
    }
    const dlrk = a["x-dead-letter-routing-key"];
    if (typeof dlrk === "string") { q.deadLetterRoutingKey = dlrk; delete a["x-dead-letter-routing-key"]; }
    if (a["x-queue-mode"] === "lazy") { q.lazy = true; delete a["x-queue-mode"]; }
    if (a["x-queue-type"] === "quorum" || a["x-queue-type"] === "classic") { q.type = a["x-queue-type"]; delete a["x-queue-type"]; }
    if (a["x-single-active-consumer"] === true) { q.singleActiveConsumer = true; delete a["x-single-active-consumer"]; }
    if (q.type === "quorum") {
      const limit = a["x-delivery-limit"];
      if (typeof limit === "number" && Number.isInteger(limit)) { q.deliveryLimit = limit; delete a["x-delivery-limit"]; }
      if (a["x-dead-letter-strategy"] === "at-least-once") { q.deadLetterStrategy = "at-least-once"; delete a["x-dead-letter-strategy"]; }
      const rt = a["x-delayed-retry-type"];
      const min = intArg(a, "x-delayed-retry-min");
      if ((rt === "all" || rt === "failed" || rt === "returned") && min !== null) {
        q.delayedRetry = { type: rt, min, max: Math.max(min, intArg(a, "x-delayed-retry-max") ?? min) };
        delete a["x-delayed-retry-type"];
      }
      q.consumerTimeout = intArg(a, "x-consumer-timeout");
    }
    placementFields(q, a);
    q.extraArguments = a;
    s.topology.queues.push(q);
    qId.set(name, q.id);
  }

  for (const o of bindings) {
    if (!inVhost(o)) continue;
    if (superNames.has(str(o, "source"))) continue;
    const source = exId.get(str(o, "source"));
    const destination = o["destination_type"] === "exchange" ? exId.get(str(o, "destination")) : qId.get(str(o, "destination"));
    if (source === undefined || destination === undefined) { skipped++; continue; }
    s.topology.bindings.push({ id: id("b"), source, destination, routingKey: str(o, "routing_key"), arguments: args(o) });
  }

  importLinks(input, vhost, s, exId, qId);
  const converted = importMirroring(input, vhost, s);
  importPolicies(input, vhost, s, converted);
  s.layout = autoLayout(s);
  return { scenario: s, vhost, skipped };
}

function placementFields(q: QueueSpec, a: Arguments): void {
  const loc = a["x-queue-leader-locator"];
  if (loc === "balanced" || loc === "client-local") { q.leaderLocator = loc; delete a["x-queue-leader-locator"]; }
  if (q.type !== "quorum" && q.type !== "stream") return;
  const size = intArg(a, q.type === "stream" ? "x-initial-cluster-size" : "x-quorum-initial-group-size");
  if (size !== null && size > 0) q.replicas = size;
}

/** ha-* policies with an exact-name pattern become the queue's mirroring settings. */
function importMirroring(input: Obj, vhost: string, s: Scenario): Set<string> {
  const converted = new Set<string>();
  for (const pol of objs(input["policies"]).filter((p) => str(p, "vhost") === vhost)) {
    const def = isObj(pol["definition"]) ? pol["definition"] : {};
    const mode = def["ha-mode"];
    const m = /^\^(.+)\$$/.exec(str(pol, "pattern"));
    if ((mode !== "all" && mode !== "exactly") || !m?.[1]) continue;
    const name = m[1].replace(/\\(.)/g, "$1");
    const q = s.topology.queues.find((x) => x.name === name && x.type === "classic");
    if (!q) continue;
    q.mirroring = { mode, count: posInt(def["ha-params"], 2), sync: def["ha-sync-mode"] === "automatic" ? "automatic" : "manual" };
    converted.add(str(pol, "name"));
  }
  return converted;
}

/**
 * Remaining policies and the operator policies become scenario policies. Federation
 * policies are links, exact-name ha-* policies are queue mirroring settings.
 */
function importPolicies(input: Obj, vhost: string, s: Scenario, converted: ReadonlySet<string>): void {
  let n = 0;
  for (const [key, operator] of [["policies", false], ["operator_policies", true]] as const) {
    for (const pol of objs(input[key]).filter((p) => str(p, "vhost") === vhost)) {
      const def = isObj(pol["definition"]) ? args({ arguments: pol["definition"] }) : {};
      if (!operator && (def["federation-upstream"] !== undefined || def["federation-upstream-set"] !== undefined || converted.has(str(pol, "name")))) continue;
      const applyTo = POLICY_APPLY_TO.find((a) => a === pol["apply-to"]) ?? "all";
      s.policies.push({
        id: `pol${++n}`, name: str(pol, "name"), pattern: str(pol, "pattern"), applyTo,
        priority: typeof pol["priority"] === "number" ? Math.trunc(pol["priority"]) : 0, definition: def, operator,
      });
    }
  }
}

const posInt = (v: unknown, d: number): number => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : d);

/** Reads shovels and federation upstreams (applied by policies with an exact-name pattern). */
function importLinks(input: Obj, vhost: string, s: Scenario, exId: ReadonlyMap<string, string>, qId: ReadonlyMap<string, string>): void {
  const params = objs(input["parameters"]).filter((p) => str(p, "vhost") === vhost);
  let n = 0;
  const nextLink = (): string => `l${++n}`;
  for (const p of params) {
    const v = isObj(p["value"]) ? p["value"] : {};
    if (str(p, "component") !== "shovel") continue;
    const source = qId.get(str(v, "src-queue"));
    const destination = qId.get(str(v, "dest-queue")) ?? exId.get(str(v, "dest-exchange"));
    if (source === undefined || destination === undefined) continue;
    const l: LinkSpec = defaultLink(nextLink(), "shovel", source, destination);
    l.name = str(p, "name") || l.id;
    l.routingKey = typeof v["dest-exchange-key"] === "string" ? v["dest-exchange-key"] : null;
    const ack = SHOVEL_ACK_MODES.find((m) => m === v["ack-mode"]);
    if (ack) l.ackMode = ack;
    l.prefetch = posInt(v["src-prefetch-count"], l.prefetch);
    l.deleteAfter = typeof v["src-delete-after"] === "number" ? posInt(v["src-delete-after"], 1) : null;
    s.links.push(l);
  }
  const upstreams = new Map(params.filter((p) => str(p, "component") === "federation-upstream").map((p) => [str(p, "name"), isObj(p["value"]) ? p["value"] : {}]));
  for (const pol of objs(input["policies"]).filter((p) => str(p, "vhost") === vhost)) {
    const def = isObj(pol["definition"]) ? pol["definition"] : {};
    const upName = str(def, "federation-upstream");
    const up = upstreams.get(upName);
    const m = /^\^(.+)\$$/.exec(str(pol, "pattern"));
    if (!up || !m?.[1]) continue;
    const target = m[1].replace(/\\(.)/g, "$1");
    const queues = str(pol, "apply-to") === "queues";
    const destination = queues ? qId.get(target) : exId.get(target);
    // An upstream without an explicit name uses the same name as the downstream object.
    const srcName = str(up, queues ? "queue" : "exchange") || target;
    const source = queues ? qId.get(srcName) : exId.get(srcName);
    if (source === undefined || destination === undefined || source === destination) continue;
    const l = defaultLink(nextLink(), queues ? "federation-queue" : "federation-exchange", source, destination);
    l.name = upName;
    l.prefetch = posInt(up["prefetch-count"], l.prefetch);
    l.maxHops = posInt(up["max-hops"], 1);
    s.links.push(l);
  }
}
