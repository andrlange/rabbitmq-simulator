import { type Version, versionNumber } from "./version";

/**
 * Single source of truth for version gating. Every version-dependent rule in the
 * engine and every gated control in the UI refers to one of these ids.
 * Keep in sync with docs/rabbitmq-versions.md.
 */
export interface FeatureInfo {
  /** First minor version where the feature exists. */
  since: string;
  /** First minor version where it is deprecated (still works). */
  deprecated?: string;
  /** First minor version where it no longer exists / has no effect. */
  removed?: string;
}

export const FEATURES = {
  // classic queues
  "queue.classic.priority": { since: "3.5" },
  "queue.classic.lazyMode": { since: "3.6", removed: "3.12" },
  "queue.classic.v2": { since: "3.10" },
  "queue.classic.v1": { since: "3.5", removed: "4.3" },
  "queue.classic.mirroring": { since: "3.5", deprecated: "3.13", removed: "4.0" },
  "queue.overflow.rejectPublish": { since: "3.7" },
  "queue.overflow.rejectPublishDlx": { since: "3.8" },
  "deadLetter.firstDeathHeaders": { since: "3.7" },
  // exchanges
  "exchange.headers.withX": { since: "3.10" },
  "exchange.localRandom": { since: "4.0" },
  // plugins (shipped unless noted)
  "plugin.consistentHash": { since: "3.5" },
  // Community plugin rabbitmq-delayed-message-exchange; archived and deprecated with 4.3.
  "plugin.delayedMessage": { since: "3.5", deprecated: "4.3" },
  "plugin.eventExchange": { since: "3.6" },
  "plugin.recentHistory": { since: "3.5" },
  "plugin.shovel": { since: "3.5" },
  "plugin.federation": { since: "3.5" },
  // broker limits and flow control
  "broker.alarms": { since: "3.5" },
  "broker.vhostLimits": { since: "3.7" },
  "broker.maxMessageSize": { since: "3.8" },
  "broker.maxMessageSize16MiB": { since: "4.0" },
  "broker.interceptors": { since: "4.2" },
  // queue lifecycle and channel modes
  "queue.exclusive": { since: "3.5" },
  "queue.autoDelete": { since: "3.5" },
  "queue.expires": { since: "3.5" },
  "consumer.exclusive": { since: "3.5" },
  "amqp.transactions": { since: "3.5" },
  // policies
  "policy.operator": { since: "3.7" },
  "policy.applyToQueueType": { since: "3.12" },
  // RPC
  "amqp.directReplyTo": { since: "3.5" },
  // consumers
  "consumer.globalQos": { since: "3.5", deprecated: "3.13" },
  "consumer.priority": { since: "3.5" },
  "consumer.singleActive": { since: "3.8" },
  // Global consumer timeout (30 min default; arrived in a 3.8 patch release). From 4.3 only
  // quorum queues evaluate it.
  "consumer.timeout": { since: "3.8" },
  "consumer.timeoutClassic": { since: "3.8", removed: "4.3" },
  // quorum queues
  "queue.quorum": { since: "3.8" },
  "qq.messageTtl": { since: "3.10" },
  "qq.atLeastOnceDeadLetter": { since: "3.10" },
  "qq.requeueToBack": { since: "3.10" },
  "qq.deliveryLimitDefault20": { since: "4.0" },
  "qq.sacPriority": { since: "4.0" },
  "qq.acquiredCount": { since: "4.3" },
  "qq.priority": { since: "4.0" },
  "qq.priorities2": { since: "4.0", removed: "4.3" },
  "qq.priorities32": { since: "4.3" },
  "qq.delayedRetry": { since: "4.3" },
  "qq.consumerTimeoutArg": { since: "4.3" },
  "qq.delayedMessages": { since: "4.4" },
  "qq.deferredMessages": { since: "4.4" },
  "qq.memberPlacementTag": { since: "4.4" },
  // streams
  "queue.stream": { since: "3.9" },
  "stream.superStream": { since: "3.11" },
  "stream.singleActiveConsumer": { since: "3.11" },
  "stream.subEntryBatching": { since: "3.9" },
  "stream.filter.bloom": { since: "3.13" },
  "stream.filter.amqp": { since: "4.1" },
  "stream.filter.sql": { since: "4.2" },
  "stream.initialOffset": { since: "4.4" },
  // protocols (MQTT and STOMP are plugins shipped with every version)
  "protocol.mqtt5": { since: "3.13" },
  "protocol.mqttQuorum": { since: "3.10" },
  "protocol.mqttQos0Queue": { since: "3.12" },
  "protocol.amqp10.core": { since: "4.0" },
  "protocol.stream": { since: "3.9" },
  "plugin.webStomp": { since: "3.5" },
  "plugin.webMqtt": { since: "3.6" },
  // cluster
  "queue.leaderLocator": { since: "3.10" },
  "qq.azPlacement": { since: "4.4" },
  "metadata.khepri": { since: "3.13" },
  "metadata.khepriDefault": { since: "4.2" },
  "metadata.mnesia": { since: "3.5", removed: "4.3" },
  "partition.pauseMinority": { since: "3.5", removed: "4.3" },
  "partition.autoheal": { since: "3.5", removed: "4.3" },
} as const satisfies Record<string, FeatureInfo>;

export type FeatureId = keyof typeof FEATURES;

export type FeatureStatus = "unavailable" | "available" | "deprecated" | "removed";

export function featureStatus(id: FeatureId, version: Version): FeatureStatus {
  const f: FeatureInfo = FEATURES[id];
  const v = versionNumber(version);
  if (v < versionNumber(f.since)) return "unavailable";
  if (f.removed !== undefined && v >= versionNumber(f.removed)) return "removed";
  if (f.deprecated !== undefined && v >= versionNumber(f.deprecated)) return "deprecated";
  return "available";
}

/** True if the feature works in this version (deprecated features still work). */
export function isAvailable(id: FeatureId, version: Version): boolean {
  const s = featureStatus(id, version);
  return s === "available" || s === "deprecated";
}
