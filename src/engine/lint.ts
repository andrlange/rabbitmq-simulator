/**
 * Static hints about a topology: things that work, but probably not as intended.
 * Codes are mapped to text by the UI (lint.<code>).
 */
import { isAvailable } from "./features";
import { flowEdges } from "./layout";
import { DEFAULT_EXCHANGE_ID, type Scenario, isMqtt } from "./scenario";
import { topicMatches } from "./routing/topic";

export interface LintHint {
  target: string;
  code:
    | "queue.unbounded" | "exchange.noRoute" | "producer.keyUnroutable" | "consumer.unlimitedPrefetch" | "consumer.autoAckFailures"
    | "consumer.nackLoop" | "queue.classicPoison" | "stream.noRetention" | "consumer.streamAutoAck";
  params: Record<string, string>;
}

export function lint(s: Scenario): LintHint[] {
  const hints: LintHint[] = [];
  const incoming = new Set(flowEdges(s).map(([, b]) => b));

  for (const q of s.topology.queues) {
    if (q.type === "stream" || q.type === "super-stream") {
      // Consumers never remove messages from a stream: only retention does.
      // https://www.rabbitmq.com/docs/streams#retention
      if (q.maxLengthBytes === null && q.maxAge === null) hints.push({ target: q.id, code: "stream.noRetention", params: { name: q.name } });
      continue;
    }
    // Shovels drain their source queue; a stopping shovel (delete-after) does not count.
    const consumed = s.clients.consumers.some((c) => c.queue === q.id && c.active)
      || s.links.some((l) => l.kind === "shovel" && l.source === q.id && l.deleteAfter === null);
    // x-expires deletes an unused queue with its messages, so it cannot grow forever either.
    // An exclusive queue lives only while its consumer's connection is open.
    const bounded = q.messageTtl !== null || q.maxLength !== null || q.maxLengthBytes !== null || q.expires !== null
      || (q.exclusive && s.clients.consumers.some((c) => c.queue === q.id));
    if (incoming.has(q.id) && !consumed && !bounded) hints.push({ target: q.id, code: "queue.unbounded", params: { name: q.name } });
  }

  for (const x of s.topology.exchanges) {
    // MQTT subscriptions and federation links create their bindings at run time.
    const routes = s.topology.bindings.some((b) => b.source === x.id) || x.alternateExchange !== null
      || s.clients.consumers.some((c) => isMqtt(c.protocol) && c.subscribeTo === x.id)
      || s.links.some((l) => l.kind === "federation-exchange" && l.source === x.id);
    if (incoming.has(x.id) && !routes) hints.push({ target: x.id, code: "exchange.noRoute", params: { name: x.name } });
  }

  const queueNames = new Set(s.topology.queues.map((q) => q.name));
  for (const p of s.clients.producers) {
    if (p.exchange === null) continue;
    if (p.exchange === DEFAULT_EXCHANGE_ID) {
      if (!p.routingKeys.some((k) => queueNames.has(k))) hints.push({ target: p.id, code: "producer.keyUnroutable", params: { name: p.name } });
      continue;
    }
    const x = s.topology.exchanges.find((e) => e.id === p.exchange);
    if (!x || x.alternateExchange !== null || (x.type !== "direct" && x.type !== "topic")) continue;
    if (s.clients.consumers.some((c) => isMqtt(c.protocol) && c.subscribeTo === x.id)) continue;
    if (s.links.some((l) => l.kind === "federation-exchange" && l.source === x.id)) continue;
    const keys = s.topology.bindings.filter((b) => b.source === x.id).map((b) => b.routingKey);
    if (keys.length === 0) continue; // reported as exchange.noRoute
    const matches = (k: string): boolean => keys.some((bk) => (x.type === "direct" ? bk === k : topicMatches(bk, k)));
    if (!p.routingKeys.some(matches)) hints.push({ target: p.id, code: "producer.keyUnroutable", params: { name: p.name } });
  }

  for (const c of s.clients.consumers) {
    if (!c.autoAck && c.prefetch === 0) hints.push({ target: c.id, code: "consumer.unlimitedPrefetch", params: { name: c.name } });
    if (c.autoAck && c.failureRate > 0) hints.push({ target: c.id, code: "consumer.autoAckFailures", params: { name: c.name } });
    const q = s.topology.queues.find((x) => x.id === c.queue);
    if (q && (q.type === "stream" || q.type === "super-stream") && (c.autoAck || c.prefetch === 0)) {
      hints.push({ target: c.id, code: "consumer.streamAutoAck", params: { name: c.name } });
    }
    if (!q || c.autoAck || c.failureRate === 0 || c.onFailure === "reject") continue;
    // https://www.rabbitmq.com/docs/quorum-queues#when-is-delivery-count-incremented
    if (q.type === "quorum" && c.onFailure === "requeue" && isAvailable("qq.acquiredCount", s.rabbitmqVersion) && q.delayedRetry === null) {
      hints.push({ target: c.id, code: "consumer.nackLoop", params: { name: c.name } });
    }
    // Classic queues have no delivery limit: a message that always fails is redelivered forever.
    if (q.type === "classic" && c.failureRate >= 1) hints.push({ target: c.id, code: "queue.classicPoison", params: { name: c.name } });
  }
  return hints;
}
