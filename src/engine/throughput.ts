/**
 * Throughput mode: rates and depths as flows (fluid approximation) for capacity planning.
 *
 * Routing is exact: every producer (and every link into an exchange) is probed against a real
 * broker built from the scenario, so exchange types, bindings, alternate exchanges, consistent
 * hashing and super stream partitions give the same fan-out as in message mode. Everything else is
 * a model with stated assumptions (THROUGHPUT_ASSUMPTIONS): per-queue ingest capacity, consumer
 * capacity from processing time, overflow, TTL, dead lettering, stream retention, links and WAN
 * outages, memory and disk alarms.
 *
 * Credit flow: RabbitMQ slows a publishing connection down when a queue it feeds cannot keep up
 * (internal back pressure, the connection shows state "flow"). Here a producer is throttled to the
 * share the slowest queue it feeds can take in.
 * https://www.rabbitmq.com/docs/flow-control
 *
 * Sub-entry batching (stream protocol): a producer packs several messages into one log entry,
 * optionally compressed. It raises the stream's ingest capacity and lowers disk use; message mode
 * does not simulate it. https://www.rabbitmq.com/docs/stream#sub-entry-batching-and-compression
 *
 * Deterministic: no clocks, no randomness (probing uses the scenario seed).
 */
import { isAvailable } from "./features";
import {
  type Compression,
  type ConsumerSpec,
  DEFAULT_EXCHANGE_ID,
  type ProducerSpec,
  type QueueSpec,
  type Scenario,
  isMqtt,
  scenarioForSite,
  siteOf,
} from "./scenario";
import { ClusterSimulation, mqttSubscriptionQueue } from "./simulation";

/** Model assumptions, shown next to every result. */
export const THROUGHPUT_ASSUMPTIONS = {
  /** Messages per second one queue takes in (its Erlang process, replication for quorum). */
  queueCapacity: { classic: 25_000, quorum: 12_000, stream: 40_000 },
  /** Bytes per second one queue takes in. */
  queueBandwidth: { classic: 400e6, quorum: 200e6, stream: 500e6 },
  /** The stream protocol is a binary protocol built for streams. */
  streamProtocolFactor: 2,
  /** Sub-entry batching multiplies stream ingest capacity by min(batch size, this). */
  maxBatchFactor: 4,
  /** Size after compression, as a share of the original (text-like payloads). */
  compressionRatio: { none: 1, gzip: 0.35, snappy: 0.55, lz4: 0.55, zstd: 0.3 } satisfies Record<Compression, number>,
  /** Probe messages per routing key. */
  probesPerKey: 8,
} as const;

export interface ThroughputOptions {
  /** Simulated time span in ms. */
  horizonMs: number;
  /** Multiplies every producer's rate, burst size and limit (capacity planning: "what at 10×?"). */
  scale: number;
}

export const DEFAULT_THROUGHPUT_OPTIONS: ThroughputOptions = { horizonMs: 60_000, scale: 1 };

/** Number of samples in each time series. */
const SAMPLES = 120;

export type QueueState = "idle" | "stable" | "growing" | "limited";

export interface QueueFlow {
  id: string;
  name: string;
  site: string | null;
  kind: QueueSpec["type"] | "federation";
  /** Rates in msg/s, averaged over the last quarter of the horizon (steady state). */
  inRate: number;
  outRate: number;
  droppedRate: number;
  rejectedRate: number;
  expiredRate: number;
  deadLetteredRate: number;
  depthEnd: number;
  depthPeak: number;
  bytesEnd: number;
  /** Little's law: depth / outflow, in ms; null if nothing flows out while messages wait. */
  waitMs: number | null;
  state: QueueState;
  /** Credit flow throttled publishers into this queue. */
  flow: boolean;
  /** Ingest capacity in msg/s. */
  capacity: number;
  depth: number[];
}

export interface ProducerFlow {
  id: string;
  name: string;
  offered: number;
  accepted: number;
  /** Share of the time credit flow throttled it. */
  flowShare: number;
  /** Share of the time a resource alarm blocked it. */
  blockedShare: number;
  unroutable: number;
}

export interface ConsumerFlow {
  id: string;
  name: string;
  rate: number;
  capacity: number;
  utilisation: number;
  /** Streams: messages behind the end of the log at the end. */
  lag: number | null;
}

export interface LinkFlow {
  id: string;
  name: string;
  rate: number;
  capacity: number;
}

export interface ThroughputResult {
  times: number[];
  queues: QueueFlow[];
  producers: ProducerFlow[];
  consumers: ConsumerFlow[];
  links: LinkFlow[];
  memory: number[];
  disk: number[];
  alarm: { memory: boolean; disk: boolean };
}

// ------------------------------------------------------------------ routing probes

/** A broker built from one cluster's part of the scenario, used only to learn where messages go. */
class Prober {
  private readonly sim: ClusterSimulation;
  private hits: string[] = [];
  /** message id + queue: streams report a message as enqueued and appended. */
  private readonly seen = new Set<string>();
  /** Share of the last probe's messages that reached no queue. */
  lastMiss = 0;

  constructor(part: Scenario) {
    const probe: Scenario = {
      ...part,
      topology: {
        ...part.topology,
        queues: part.topology.queues.map((q) => ({ ...q, messageTtl: null, expires: null, maxLength: null, maxLengthBytes: null, exclusive: false })),
      },
      clients: {
        producers: part.clients.producers.map((p) => ({ ...p, pattern: "manual" as const, delayMs: null, limit: null, node: null, txSize: null })),
        consumers: part.clients.consumers.map((c) => ({ ...c, active: false, node: null })),
      },
      links: [],
      broker: { ...part.broker, memoryLimit: null, diskLimit: null, maxConnections: null },
      cluster: { ...part.cluster, nodes: [], events: [] },
      wanEvents: [],
    };
    this.sim = new ClusterSimulation(probe);
    this.sim.broker.subscribe((e) => {
      if (e.type !== "enqueued" && e.type !== "appended") return;
      const key = `${e.messageId}\u0000${e.queue}`;
      if (this.seen.has(key)) return;
      this.seen.add(key);
      this.hits.push(e.queue);
    });
  }

  private collect(n: number, publish: () => void, idOf: (name: string) => string | undefined): Map<string, number> {
    this.hits = [];
    let misses = 0;
    for (let i = 0; i < n; i++) {
      const before = this.hits.length;
      publish();
      if (this.hits.length === before) misses++;
    }
    this.lastMiss = misses / n;
    const out = new Map<string, number>();
    for (const name of this.hits) {
      const id = idOf(name);
      if (id !== undefined) out.set(id, (out.get(id) ?? 0) + 1 / n);
    }
    return out;
  }

  /** Queue id -> messages per published message, for one producer over all its routing keys. */
  producer(p: ProducerSpec, idOf: (name: string) => string | undefined): Map<string, number> {
    const n = Math.max(1, p.routingKeys.length) * THROUGHPUT_ASSUMPTIONS.probesPerKey;
    return this.collect(n, () => this.sim.publishOnce(p.id), idOf);
  }

  /** Fan-out of a message published straight to an exchange (links into an exchange). */
  exchange(name: string, routingKey: string, idOf: (name: string) => string | undefined): Map<string, number> {
    return this.collect(1, () => {
      try {
        this.sim.broker.publish(name, routingKey, { deliveryMode: 2 }, { bodySize: 0 });
      } catch {
        // An exchange that does not exist routes nothing.
      }
    }, idOf);
  }

  queueIdOf(name: string): string | undefined {
    return this.sim.queueIdOf(name);
  }
}

// ------------------------------------------------------------------ model

interface QNode {
  id: string;
  name: string;
  site: string | null;
  kind: QueueFlow["kind"];
  stream: boolean;
  spec: QueueSpec | null;
  capacity: number;
  bandwidth: number;
  depth: number;
  bytes: number;
  /** Persistent share of the bytes (disk). */
  persistent: number;
  /** Stream: total appended and the oldest offset kept. */
  appended: number;
  first: number;
  /** Stream retention: append time of each sample, for x-max-age. */
  history: Array<{ t: number; at: number }>;
  /** Dead-letter fan-out: queue id -> share. */
  dlx: Map<string, number>;
  avgBody: number;
  acc: { in: number; out: number; dropped: number; rejected: number; expired: number; dl: number; flowSteps: number };
  peak: number;
  series: number[];
  pending: number;
}

interface PNode {
  spec: ProducerSpec;
  fanout: Map<string, number>;
  /** Share of its messages that reach no queue. */
  miss: number;
  rate: number;
  sent: number;
  limit: number | null;
  acc: { offered: number; accepted: number; flowSteps: number; blockedSteps: number; unroutable: number };
}

interface CNode {
  spec: ConsumerSpec;
  queue: string;
  capacity: number;
  /** Stream readers: offset read so far, within their share of the log. */
  pos: number;
  /** Share of the log this reader gets: super stream partitions are split within a single active consumer group. */
  share: number;
  acc: { served: number };
}

interface LNode {
  id: string;
  name: string;
  from: string;
  targets: Map<string, number>;
  capacity: number;
  fromSite: string | null;
  toSite: string | null;
  /** Queue federation only fetches while the downstream queue has consumers. */
  needsConsumer: string | null;
  acc: { moved: number };
}

function parseAge(v: string | null): number | null {
  if (v === null) return null;
  const m = /^(\d+)(Y|M|D|h|m|s)$/.exec(v);
  if (!m) return null;
  const unit: Record<string, number> = { Y: 31_536_000_000, M: 2_592_000_000, D: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 };
  return Number(m[1]) * (unit[m[2] ?? "s"] ?? 1000);
}

/** Messages per second one consumer can process. */
function consumerCapacity(c: ConsumerSpec): number {
  if (!c.active) return 0;
  return 1000 / Math.max(c.processingMs, 0.01);
}

/** Runs the flow model for a scenario. */
export function simulateThroughput(s: Scenario, options: ThroughputOptions = DEFAULT_THROUGHPUT_OPTIONS): ThroughputResult {
  const A = THROUGHPUT_ASSUMPTIONS;
  const scale = Math.max(0, options.scale);
  const horizon = Math.max(1000, options.horizonMs);
  const steps = Math.max(SAMPLES, Math.min(20_000, Math.round(horizon / 50)));
  const dt = horizon / steps / 1000;
  const sampleEvery = Math.max(1, Math.floor(steps / SAMPLES));
  const v = s.rabbitmqVersion;

  const sites = [null, ...s.sites.map((x) => x.id)];
  const probers = new Map<string | null, Prober>(sites.map((site) => [site, new Prober(scenarioForSite(s, site))]));
  const prober = (site: string | null): Prober => probers.get(site) ?? new Prober(scenarioForSite(s, site));

  // Queues (super streams are one queue: their partitions map to the super stream id).
  const queues = new Map<string, QNode>();
  const newQueue = (id: string, name: string, site: string | null, kind: QNode["kind"], spec: QueueSpec | null): QNode => {
    const stream = kind === "stream" || kind === "super-stream";
    const k = stream ? "stream" : kind === "quorum" ? "quorum" : "classic";
    const parts = kind === "super-stream" ? Math.max(1, spec?.partitions.length ?? 1) : 1;
    return {
      id, name, site, kind, stream, spec, capacity: A.queueCapacity[k] * parts, bandwidth: A.queueBandwidth[k] * parts,
      depth: 0, bytes: 0, persistent: 0, appended: 0, first: 0, history: [], dlx: new Map(), avgBody: 0,
      acc: { in: 0, out: 0, dropped: 0, rejected: 0, expired: 0, dl: 0, flowSteps: 0 }, peak: 0, series: [], pending: 0,
    };
  };
  for (const q of s.topology.queues) queues.set(q.id, newQueue(q.id, q.name, q.site, q.type, q));

  // MQTT subscribers read from a queue the plugin declares for them.
  const idOfIn = (site: string | null) => (name: string): string | undefined => {
    const id = prober(site).queueIdOf(name);
    if (id !== undefined) return id;
    const c = s.clients.consumers.find((x) => isMqtt(x.protocol) && siteOf(s, x.id) === site && mqttSubscriptionQueue(x.name, x.mqttQos) === name);
    if (!c) return undefined;
    const key = `mqtt:${c.id}`;
    if (!queues.has(key)) queues.set(key, newQueue(key, name, site, "classic", null));
    return key;
  };

  // Producers and their fan-out.
  const producers: PNode[] = s.clients.producers.map((p) => {
    const site = siteOf(s, p.id);
    const connected = p.exchange !== null && p.pattern !== "manual";
    const fanout = connected ? prober(site).producer(p, idOfIn(site)) : new Map<string, number>();
    const miss = connected ? prober(site).lastMiss : 0;
    const rate = !connected ? 0 : p.pattern === "burst" ? 0 : p.rate * scale;
    return {
      spec: p, fanout, miss, rate, sent: 0, limit: p.limit === null ? null : p.limit * scale,
      acc: { offered: 0, accepted: 0, flowSteps: 0, blockedSteps: 0, unroutable: 0 },
    };
  });
  for (const p of producers) {
    for (const [qid, share] of p.fanout) {
      const q = queues.get(qid);
      if (!q) continue;
      // Average body size of what flows in, weighted by the offered rate.
      const w = (p.spec.pattern === "burst" ? p.spec.burstSize * 1000 / p.spec.burstIntervalMs : p.spec.rate) * share;
      q.avgBody = (q.avgBody * q.pending + p.spec.bodySize * w) / Math.max(q.pending + w, 1e-9);
      q.pending += w;
      if (p.spec.persistent) q.persistent = 1;
      // Stream protocol producers, with sub-entry batching, fill a stream faster.
      if (q.stream && p.spec.protocol === "stream") {
        const batch = isAvailable("stream.subEntryBatching", v) && p.spec.subEntrySize !== null ? Math.min(p.spec.subEntrySize, A.maxBatchFactor) : 1;
        q.capacity = Math.max(q.capacity, A.queueCapacity.stream * A.streamProtocolFactor * batch);
      }
    }
  }
  for (const q of queues.values()) q.pending = 0;

  // Dead-letter routes.
  for (const q of queues.values()) {
    const spec = q.spec;
    if (!spec || spec.deadLetterExchange === null || q.stream) continue;
    const exName = spec.deadLetterExchange === DEFAULT_EXCHANGE_ID ? "" : s.topology.exchanges.find((x) => x.id === spec.deadLetterExchange)?.name;
    if (exName === undefined) continue;
    const feeder = producers.find((p) => p.fanout.has(q.id));
    const key = spec.deadLetterRoutingKey ?? feeder?.spec.routingKeys[0] ?? spec.name;
    q.dlx = prober(q.site).exchange(exName, key, idOfIn(q.site));
    q.dlx.delete(q.id);
  }

  // Consumers.
  const consumers: CNode[] = [];
  for (const c of s.clients.consumers) {
    const queue = isMqtt(c.protocol) ? `mqtt:${c.id}` : c.queue;
    if (queue === null) continue;
    const q = queues.get(queue);
    consumers.push({ spec: c, queue, capacity: consumerCapacity(c), pos: q?.stream && c.offset !== "first" ? -1 : 0, share: 1, acc: { served: 0 } });
  }
  // Single active consumer: only the first consumer of the queue works.
  for (const q of queues.values()) {
    if (!q.spec?.singleActiveConsumer) continue;
    let first = true;
    for (const c of consumers) {
      if (c.queue !== q.id || c.capacity === 0) continue;
      if (!first) c.capacity = 0;
      first = false;
    }
  }

  // Super streams: the consumers of one single active consumer group split the partitions, one
  // active consumer per partition; consumers beyond the partition count stay idle.
  // https://www.rabbitmq.com/docs/streams#super-streams
  for (const q of queues.values()) {
    if (q.kind !== "super-stream") continue;
    const parts = Math.max(1, q.spec?.partitions.length ?? 1);
    const groups = new Map<string, CNode[]>();
    for (const c of consumers) {
      if (c.queue !== q.id || !c.spec.singleActive || c.capacity === 0) continue;
      const g = c.spec.group ?? c.spec.name;
      groups.set(g, [...(groups.get(g) ?? []), c]);
    }
    for (const members of groups.values()) {
      const active = Math.min(members.length, parts);
      members.forEach((c, i) => {
        // Partitions are spread round-robin: some members may get one more than others.
        const mine = i < active ? Math.floor(parts / active) + (i < parts % active ? 1 : 0) : 0;
        c.share = mine / parts;
      });
    }
  }

  // Links: shovels and queue federation drain their source queue; exchange federation buffers in
  // an upstream queue fed by the upstream exchange's producers.
  const links: LNode[] = [];
  for (const l of s.links) {
    const feature = l.kind === "shovel" ? "plugin.shovel" : "plugin.federation";
    if (!isAvailable(feature, v)) continue;
    const toSite = siteOf(s, l.destination);
    const fromSite = siteOf(s, l.source);
    const capacity = l.prefetch * 1000 / Math.max(l.latencyMs, 1);
    const destQueue = s.topology.queues.find((q) => q.id === l.destination);
    const destEx = s.topology.exchanges.find((x) => x.id === l.destination);
    let from = l.source;
    let targets = new Map<string, number>();
    if (l.kind === "federation-exchange") {
      if (!destEx) continue;
      from = `federation:${l.id}`;
      const buffer = newQueue(from, l.name, fromSite, "federation", null);
      const srcName = s.topology.exchanges.find((x) => x.id === l.source)?.name ?? "";
      buffer.capacity = A.queueCapacity.classic;
      queues.set(from, buffer);
      for (const p of producers) {
        if (p.spec.exchange !== l.source) continue;
        const keys = p.spec.routingKeys.length > 0 ? p.spec.routingKeys : [""];
        for (const k of keys) {
          const fan = prober(toSite).exchange(destEx.name, k, idOfIn(toSite));
          if (fan.size === 0) continue;
          p.fanout.set(from, (p.fanout.get(from) ?? 0) + 1 / keys.length);
          // A key that only the federation link wants is routed, not lost.
          if (prober(fromSite).exchange(srcName, k, idOfIn(fromSite)).size === 0) p.miss = Math.max(0, p.miss - 1 / keys.length);
          for (const [qid, share] of fan) targets.set(qid, (targets.get(qid) ?? 0) + share / keys.length);
          buffer.avgBody = p.spec.bodySize;
          if (p.spec.persistent) buffer.persistent = 1;
        }
      }
      const total = [...targets.values()].reduce((a, b) => a + b, 0);
      const matched = [...producers].reduce((a, p) => a + (p.fanout.get(from) ?? 0), 0);
      if (total > 0 && matched > 0) targets = new Map([...targets].map(([k, x]) => [k, x / matched]));
    } else if (destQueue) {
      targets.set(destQueue.id, 1);
    } else if (destEx) {
      targets = prober(toSite).exchange(destEx.name, l.routingKey ?? "", idOfIn(toSite));
    }
    if (!queues.has(from)) continue;
    links.push({
      id: l.id, name: l.name, from, targets, capacity, fromSite, toSite,
      needsConsumer: l.kind === "federation-queue" ? l.destination : null, acc: { moved: 0 },
    });
  }

  // WAN outages per cluster, as intervals.
  const wanDown = (site: string | null, t: number): boolean => {
    let down = false;
    for (const e of s.wanEvents) {
      if (e.at > t) break;
      if (e.site === site) down = e.action === "disconnect";
    }
    return down;
  };

  const memLimit = s.broker.memoryLimit;
  const diskLimit = s.broker.diskLimit;
  const times: number[] = [];
  const memory: number[] = [];
  const disk: number[] = [];
  let blocked = false;
  let alarmMem = false;
  let alarmDisk = false;
  const steadyFrom = Math.floor(steps * 0.75);
  const inflow = new Map<string, number>();

  for (let step = 0; step < steps; step++) {
    const t = step * dt * 1000;
    const steady = step >= steadyFrom;
    inflow.clear();

    // Offered load.
    const offered = new Map<PNode, number>();
    for (const p of producers) {
      let n = p.rate * dt;
      const sp = p.spec;
      if (sp.pattern === "burst" && sp.exchange !== null) {
        const every = sp.burstIntervalMs;
        if (Math.floor(t / every) !== Math.floor((t - dt * 1000) / every) || step === 0) n = sp.burstSize * scale;
      }
      if (p.limit !== null) n = Math.max(0, Math.min(n, p.limit - p.sent));
      offered.set(p, n);
    }

    // Credit flow: each queue takes in at most its capacity; producers feeding it slow down.
    const demand = new Map<string, number>();
    for (const p of producers) for (const [qid, share] of p.fanout) demand.set(qid, (demand.get(qid) ?? 0) + (offered.get(p) ?? 0) * share);
    const factor = new Map<string, number>();
    for (const [qid, d] of demand) {
      const q = queues.get(qid);
      if (!q || d <= 0) continue;
      const bw = q.avgBody > 0 ? q.bandwidth / q.avgBody : Infinity;
      const cap = Math.min(q.capacity, bw) * dt;
      factor.set(qid, Math.min(1, cap / d));
    }
    for (const p of producers) {
      const o = offered.get(p) ?? 0;
      let k = blocked ? 0 : 1;
      let throttled = false;
      for (const qid of p.fanout.keys()) {
        const f = factor.get(qid) ?? 1;
        if (f < 1) throttled = true;
        k = Math.min(k, f);
      }
      const accepted = o * k;
      p.sent += accepted;
      if (steady) {
        p.acc.offered += o;
        p.acc.accepted += accepted;
        p.acc.unroutable += accepted * p.miss;
      }
      if (throttled && !blocked && o > 0) p.acc.flowSteps++;
      if (blocked && o > 0) p.acc.blockedSteps++;
      for (const [qid, share] of p.fanout) inflow.set(qid, (inflow.get(qid) ?? 0) + accepted * share);
      if (throttled) for (const qid of p.fanout.keys()) if ((factor.get(qid) ?? 1) < 1) { const q = queues.get(qid); if (q) q.acc.flowSteps++; }
    }

    // Arrivals from links and dead lettering of the previous step.
    for (const q of queues.values()) {
      if (q.pending > 0) inflow.set(q.id, (inflow.get(q.id) ?? 0) + q.pending);
      q.pending = 0;
    }

    // Queues.
    let mem = 0;
    let dsk = 0;
    for (const q of queues.values()) {
      const arrived = inflow.get(q.id) ?? 0;
      const body = q.avgBody;
      if (steady) q.acc.in += arrived;
      const readers = consumers.filter((c) => c.queue === q.id);
      if (q.stream) {
        q.appended += arrived;
        q.history.push({ t, at: q.appended });
        // Retention by size and age.
        const spec = q.spec;
        const maxBytes = spec?.maxLengthBytes ?? null;
        if (maxBytes !== null && body > 0) q.first = Math.max(q.first, q.appended - maxBytes / body);
        const age = parseAge(spec?.maxAge ?? null);
        if (age !== null) {
          while (q.history.length > 1 && (q.history[0]?.t ?? t) < t - age) q.history.shift();
          q.first = Math.max(q.first, q.history[0]?.at ?? 0);
        }
        q.depth = q.appended - q.first;
        for (const c of readers) {
          const end = q.appended * c.share;
          if (c.pos < 0) c.pos = (q.appended - arrived) * c.share;
          c.pos = Math.max(c.pos, q.first * c.share);
          const read = Math.min(end - c.pos, c.capacity * dt);
          c.pos += read;
          if (steady) c.acc.served += read;
        }
        dsk += q.depth * body;
      } else {
        q.depth += arrived;
        const spec = q.spec;
        // Overflow.
        const maxLen = spec?.maxLength ?? null;
        const maxBytes = spec?.maxLengthBytes ?? null;
        const limit = Math.min(maxLen ?? Infinity, maxBytes !== null && body > 0 ? maxBytes / body : Infinity);
        let dlOut = 0;
        if (q.depth > limit) {
          const excess = q.depth - limit;
          q.depth = limit;
          const mode = spec?.overflow ?? "drop-head";
          if (mode === "drop-head") { if (steady) q.acc.dropped += excess; dlOut += excess; }
          else { if (steady) q.acc.rejected += excess; if (mode === "reject-publish-dlx") dlOut += excess; }
        }
        // TTL: messages older than the TTL expire.
        const ttl = spec?.messageTtl ?? null;
        if (ttl !== null) {
          const cap = (arrived / dt) * (ttl / 1000);
          if (q.depth > cap) {
            const expired = q.depth - cap;
            q.depth = cap;
            if (steady) q.acc.expired += expired;
            dlOut += expired;
          }
        }
        // Consumers and links drain the queue.
        const drainers: Array<{ cap: number; take: (n: number) => void }> = [];
        for (const c of readers) {
          const f = c.spec.failureRate;
          const requeue = c.spec.onFailure === "requeue";
          // A requeued failure goes back to the queue: only successes leave.
          const eff = c.capacity * (requeue ? 1 - f : 1);
          drainers.push({
            cap: eff * dt,
            take: (n) => {
              if (steady) c.acc.served += requeue ? n / Math.max(1 - f, 1e-9) : n;
              if (!requeue) dlOut += n * f;
            },
          });
        }
        for (const l of links) {
          if (l.from !== q.id) continue;
          const down = wanDown(l.fromSite, t) || wanDown(l.toSite, t);
          const waiting = l.needsConsumer !== null && !consumers.some((c) => c.queue === l.needsConsumer && c.capacity > 0);
          if (down || waiting) continue;
          drainers.push({
            cap: l.capacity * dt,
            take: (n) => {
              if (steady) l.acc.moved += n;
              for (const [qid, share] of l.targets) { const tq = queues.get(qid); if (tq) { tq.pending += n * share; if (tq.avgBody === 0) tq.avgBody = body; } }
            },
          });
        }
        const total = drainers.reduce((a, d) => a + d.cap, 0);
        const out = Math.min(q.depth, total);
        if (total > 0) for (const d of drainers) d.take(out * (d.cap / total));
        q.depth -= out;
        if (steady) q.acc.out += out;
        // Dead lettering.
        if (dlOut > 0 && q.dlx.size > 0) {
          if (steady) q.acc.dl += dlOut;
          for (const [qid, share] of q.dlx) { const tq = queues.get(qid); if (tq) { tq.pending += dlOut * share; if (tq.avgBody === 0) tq.avgBody = body; } }
        }
        mem += q.depth * body;
        dsk += q.depth * body * q.persistent;
      }
      q.bytes = q.depth * body;
      q.peak = Math.max(q.peak, q.depth);
      if (step % sampleEvery === 0) q.series.push(q.depth);
    }

    // Resource alarms block every publisher until usage drops below the limit.
    const memAlarm = memLimit !== null && mem >= memLimit;
    const diskAlarm = diskLimit !== null && dsk >= diskLimit;
    alarmMem ||= memAlarm;
    alarmDisk ||= diskAlarm;
    blocked = memAlarm || diskAlarm;
    if (step % sampleEvery === 0) {
      times.push(t);
      memory.push(mem);
      disk.push(dsk);
    }
  }

  // Results.
  const span = (steps - steadyFrom) * dt;
  const compressionOf = (qid: string): number => {
    let ratio = 1;
    for (const p of producers) {
      if (!p.fanout.has(qid) || p.spec.protocol !== "stream" || p.spec.subEntrySize === null) continue;
      ratio = Math.min(ratio, A.compressionRatio[p.spec.compression]);
    }
    return ratio;
  };
  const queueFlows: QueueFlow[] = [...queues.values()].map((q) => {
    const inRate = q.acc.in / span;
    const outRate = q.acc.out / span;
    const quarter = q.series[Math.floor(q.series.length * 0.75)] ?? 0;
    const end = q.depth;
    const limited = q.acc.dropped + q.acc.rejected > 0;
    const state: QueueState = inRate === 0 && end < 1 ? "idle" : limited ? "limited" : end > quarter + Math.max(1, quarter * 0.02) ? "growing" : "stable";
    const ratio = q.stream ? compressionOf(q.id) : 1;
    return {
      id: q.id, name: q.name, site: q.site, kind: q.kind, inRate, outRate,
      droppedRate: q.acc.dropped / span, rejectedRate: q.acc.rejected / span, expiredRate: q.acc.expired / span, deadLetteredRate: q.acc.dl / span,
      depthEnd: end, depthPeak: q.peak, bytesEnd: q.bytes * ratio,
      waitMs: q.stream ? null : outRate > 0 ? (end / outRate) * 1000 : end < 1 ? 0 : null,
      state, flow: q.acc.flowSteps > 0, capacity: q.capacity, depth: q.series,
    };
  });
  // Sub-entry compression shrinks what streams keep on disk.
  const streamSaving = queueFlows.filter((q) => q.kind === "stream" || q.kind === "super-stream")
    .reduce((a, q) => a + (queues.get(q.id)?.bytes ?? 0) - q.bytesEnd, 0);
  const last = disk.length - 1;
  if (last >= 0) disk[last] = Math.max(0, (disk[last] ?? 0) - streamSaving);

  return {
    times,
    queues: queueFlows,
    producers: producers.map((p) => ({
      id: p.spec.id, name: p.spec.name, offered: p.acc.offered / span, accepted: p.acc.accepted / span,
      flowShare: p.acc.flowSteps / steps, blockedShare: p.acc.blockedSteps / steps, unroutable: p.acc.unroutable / span,
    })),
    consumers: consumers.map((c) => {
      const q = queues.get(c.queue);
      const rate = c.acc.served / span;
      return {
        id: c.spec.id, name: c.spec.name, rate, capacity: c.capacity,
        utilisation: c.capacity > 0 ? Math.min(1, rate / c.capacity) : 0,
        lag: q?.stream ? Math.max(0, q.appended * c.share - c.pos) : null,
      };
    }),
    links: links.map((l) => ({ id: l.id, name: l.name, rate: l.acc.moved / span, capacity: l.capacity })),
    memory,
    disk,
    alarm: { memory: alarmMem, disk: alarmDisk },
  };
}
