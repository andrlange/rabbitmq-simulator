/**
 * "What changes for this scenario?" when the RabbitMQ version changes: problems that appear or
 * go away (the simulation's own declaration and gating checks, run under both versions) and
 * behaviour whose default changes between the two versions for something the scenario uses.
 */
import { type FeatureId, type FeatureStatus, featureStatus } from "./features";
import { DEFAULT_CONSUMER_TIMEOUT } from "./broker";
import type { Scenario } from "./scenario";
import { Simulation, type SimIssue } from "./simulation";
import type { Version } from "./version";

export interface BehaviourChange {
  feature: FeatureId;
  from: FeatureStatus;
  to: FeatureStatus;
}

export interface VersionDiff {
  /** Problems the new version reports that the old one did not. */
  added: SimIssue[];
  /** Problems of the old version that the new one no longer reports. */
  resolved: SimIssue[];
  /** Defaults and semantics that change for parts of this scenario. */
  behaviour: BehaviourChange[];
}

/**
 * Behaviour that changes with the version without making anything invalid, and when a scenario is
 * affected. Each feature has the text `vdiff.<feature>` in every locale.
 */
const BEHAVIOUR: Array<[FeatureId, (s: Scenario) => boolean]> = [
  // https://www.rabbitmq.com/docs/quorum-queues#poison-message-handling
  ["qq.deliveryLimitDefault20", (s) => s.topology.queues.some((q) => q.type === "quorum" && q.deliveryLimit === null)],
  // https://www.rabbitmq.com/docs/quorum-queues#repeated-requeues
  ["qq.requeueToBack", (s) => s.topology.queues.some((q) => q.type === "quorum" && s.clients.consumers.some((c) => c.queue === q.id && c.onFailure === "requeue" && c.failureRate > 0))],
  // https://www.rabbitmq.com/docs/quorum-queues#priorities
  ["qq.priorities32", (s) => s.topology.queues.some((q) => q.type === "quorum")
    && s.clients.producers.some((p) => p.priority !== null)],
  // https://www.rabbitmq.com/docs/configure#config-items (max_message_size)
  ["broker.maxMessageSize16MiB", (s) => s.broker.maxMessageSize === null && s.clients.producers.some((p) => p.bodySize > 16 * 1024 * 1024)],
  // https://www.rabbitmq.com/docs/consumers#acknowledgement-timeout
  // Only consumers slow enough to reach the 30 minute default notice it.
  ["consumer.timeoutClassic", (s) => s.topology.queues.some((q) => q.type === "classic"
    && s.clients.consumers.some((c) => c.queue === q.id && !c.autoAck && c.processingMs >= DEFAULT_CONSUMER_TIMEOUT))],
  // https://www.rabbitmq.com/docs/metadata-store
  ["metadata.khepriDefault", (s) => s.cluster.nodes.length > 0 || s.sites.length > 0],
  // https://www.rabbitmq.com/docs/consumer-prefetch
  ["consumer.globalQos", (s) => s.clients.consumers.some((c) => c.globalQos)],
];

function key(i: SimIssue): string {
  return `${i.target}\u0000${i.code}\u0000${JSON.stringify(i.params)}`;
}

function issuesAt(s: Scenario, v: Version): SimIssue[] {
  try {
    return new Simulation({ ...s, rabbitmqVersion: v }).issues;
  } catch {
    return [];
  }
}

export function versionDiff(s: Scenario, from: Version, to: Version): VersionDiff {
  const before = issuesAt(s, from);
  const after = issuesAt(s, to);
  const had = new Set(before.map(key));
  const has = new Set(after.map(key));
  const behaviour: BehaviourChange[] = [];
  for (const [feature, affects] of BEHAVIOUR) {
    const a = featureStatus(feature, from);
    const b = featureStatus(feature, to);
    if (a !== b && affects(s)) behaviour.push({ feature, from: a, to: b });
  }
  return {
    added: after.filter((i) => !had.has(key(i))),
    resolved: before.filter((i) => !has.has(key(i))),
    behaviour,
  };
}

export function isEmptyDiff(d: VersionDiff): boolean {
  return d.added.length === 0 && d.resolved.length === 0 && d.behaviour.length === 0;
}
