/**
 * RabbitMQ definitions.json (management export/import), topology only.
 * https://www.rabbitmq.com/docs/definitions
 */
import { autoLayout } from "./layout";
import type { Arguments, ExchangeType } from "./model";
import {
  DEFAULT_EXCHANGE_ID,
  type ExchangeSpec,
  type QueueSpec,
  type Scenario,
  defaultExchange,
  defaultQueue,
  emptyScenario,
  exchangeArguments,
  isHeaderValue,
  queueArguments,
  streamArguments,
} from "./scenario";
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

export function toDefinitions(s: Scenario): Record<string, unknown> {
  const exName = new Map(s.topology.exchanges.map((x) => [x.id, x.name]));
  const qName = new Map(s.topology.queues.filter((q) => q.type !== "super-stream").map((q) => [q.id, q.name]));
  const supers = superStreamDefinitions(s);
  return {
    rabbit_version: `${s.rabbitmqVersion}.0`,
    rabbitmq_version: `${s.rabbitmqVersion}.0`,
    product_name: "RabbitMQ",
    vhosts: [{ name: VHOST }],
    users: [],
    permissions: [],
    topic_permissions: [],
    parameters: [],
    global_parameters: [],
    policies: [],
    queues: [
      ...s.topology.queues.filter((q) => q.name !== "" && q.type !== "super-stream").map((q) => ({
        name: q.name, vhost: VHOST, durable: q.durable, auto_delete: false, arguments: queueArguments(s, q),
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
const EXCHANGE_TYPES: readonly ExchangeType[] = ["direct", "fanout", "topic", "headers"];
const PREDECLARED: Record<string, ExchangeType> = {
  "amq.direct": "direct", "amq.fanout": "fanout", "amq.topic": "topic", "amq.headers": "headers", "amq.match": "headers",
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
    if (str(o, "vhost") === vhost && t !== undefined && !exId.has(src)) addExchange(src, t, null);
  }
  for (const x of s.topology.exchanges) {
    const ae = exArgs.get(x.id)?.["alternate-exchange"];
    if (typeof ae === "string") x.alternateExchange = exId.get(ae) ?? null;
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
      q.extraArguments = a;
      s.topology.queues.push(q);
      qId.set(name, q.id);
      continue;
    }
    const q: QueueSpec = { ...defaultQueue(id("q"), name), durable: o["durable"] !== false };
    q.messageTtl = intArg(a, "x-message-ttl");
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

  s.layout = autoLayout(s);
  return { scenario: s, vhost, skipped };
}
