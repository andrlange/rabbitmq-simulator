/** Small fluent helper to write scenarios in code (demo catalog, tests). */
import type { ExchangeType } from "./model";
import { autoLayout } from "./layout";
import {
  type BindingSpec,
  type ConsumerSpec,
  DEFAULT_EXCHANGE_ID,
  type ExchangeSpec,
  type LinkKind,
  type LinkSpec,
  type ProducerSpec,
  type QueueSpec,
  type Scenario,
  defaultConsumer,
  defaultExchange,
  defaultLink,
  defaultProducer,
  defaultQueue,
  defaultCluster,
  emptyScenario, type ClusterSpec, type WanAction } from "./scenario";
import type { Version } from "./version";

const PREFIX = { exchange: "x", queue: "q", binding: "b", producer: "p", consumer: "c", link: "l" } as const;

/** First unused id with the given prefix, e.g. "q3". */
export function nextId(s: Scenario, kind: keyof typeof PREFIX): string {
  const used = new Set<string>([
    ...s.topology.exchanges.map((x) => x.id), ...s.topology.queues.map((x) => x.id), ...s.topology.bindings.map((x) => x.id),
    ...s.clients.producers.map((x) => x.id), ...s.clients.consumers.map((x) => x.id), ...s.links.map((x) => x.id),
  ]);
  for (let i = 1; ; i++) {
    const id = `${PREFIX[kind]}${i}`;
    if (!used.has(id)) return id;
  }
}

export class ScenarioBuilder {
  readonly s: Scenario;

  constructor(version: Version, name = "", seed = 1) {
    this.s = emptyScenario(version);
    this.s.name = name;
    this.s.seed = seed;
  }

  exchange(name: string, type: ExchangeType, opts: Partial<Omit<ExchangeSpec, "id" | "name" | "type">> = {}): string {
    const id = nextId(this.s, "exchange");
    this.s.topology.exchanges.push({ ...defaultExchange(id, name), type, ...opts });
    return id;
  }

  queue(name: string, opts: Partial<Omit<QueueSpec, "id" | "name">> = {}): string {
    const id = nextId(this.s, "queue");
    this.s.topology.queues.push({ ...defaultQueue(id, name), ...opts });
    return id;
  }

  bind(source: string, destination: string, routingKey = "", args: BindingSpec["arguments"] = {}): string {
    const id = nextId(this.s, "binding");
    this.s.topology.bindings.push({ id, source, destination, routingKey, arguments: args });
    return id;
  }

  /** `exchange` may be an exchange id or DEFAULT_EXCHANGE_ID. */
  producer(name: string, exchange: string | null, opts: Partial<Omit<ProducerSpec, "id" | "name" | "exchange">> = {}): string {
    const id = nextId(this.s, "producer");
    this.s.clients.producers.push({ ...defaultProducer(id, name), exchange, ...opts });
    return id;
  }

  /** Producer that publishes through the default exchange straight to a queue. */
  producerTo(name: string, queueId: string, opts: Partial<Omit<ProducerSpec, "id" | "name" | "exchange">> = {}): string {
    const q = this.s.topology.queues.find((x) => x.id === queueId);
    return this.producer(name, DEFAULT_EXCHANGE_ID, { routingKeys: [q?.name ?? ""], site: q?.site ?? null, ...opts });
  }

  consumer(name: string, queue: string | null, opts: Partial<Omit<ConsumerSpec, "id" | "name" | "queue">> = {}): string {
    const id = nextId(this.s, "consumer");
    this.s.clients.consumers.push({ ...defaultConsumer(id, name), queue, ...opts });
    return id;
  }

  /** Turns the scenario into a cluster; returns the node ids (n1, n2, …). */
  cluster(azs: Array<string | null>, opts: Partial<Omit<ClusterSpec, "nodes">> = {}): string[] {
    this.s.cluster = {
      ...this.s.cluster, ...opts,
      nodes: azs.map((az, i) => ({ id: `n${i + 1}`, name: `rabbit-${i + 1}`, az })),
    };
    return this.s.cluster.nodes.map((n) => n.id);
  }

  /** Adds a further cluster with nodes (one per AZ entry; none for a single broker); returns its id. */
  site(name: string, azs: Array<string | null> = []): string {
    const id = `site${this.s.sites.length + 1}`;
    const prefix = name.replace(/[^a-z0-9-]/gi, "").toLowerCase() || id;
    this.s.sites.push({ id, name, cluster: { ...defaultCluster(), nodes: azs.map((az, i) => ({ id: `${id}-n${i + 1}`, name: `${prefix}-${i + 1}`, az })) } });
    return id;
  }

  /** Cuts or restores the WAN of a cluster at a fixed time. */
  wan(at: number, action: WanAction, site: string | null): void {
    this.s.wanEvents.push({ at, action, site });
  }

  link(kind: LinkKind, source: string, destination: string, opts: Partial<Omit<LinkSpec, "id" | "kind" | "source" | "destination">> = {}): string {
    const id = nextId(this.s, "link");
    this.s.links.push({ ...defaultLink(id, kind, source, destination), ...opts });
    return id;
  }

  done(description = ""): Scenario {
    this.s.description = description;
    this.s.layout = autoLayout(this.s);
    return this.s;
  }
}
