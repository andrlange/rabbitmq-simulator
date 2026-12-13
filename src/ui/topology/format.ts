/** Turns engine codes into localized text. */
import type { TFunction } from "i18next";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { LintHint } from "../../engine/lint";
import type { SimIssue, TraceEvent } from "../../engine/simulation";

const REPLY_CODES = new Set([312, 403, 404, 405, 406, 503, 530, 540]);

export function replyText(t: TFunction, code: number): string {
  return REPLY_CODES.has(code) ? t(`reply.${code}`) : t("reply.other", { code });
}

export function exchangeLabel(t: TFunction, name: string | number | boolean | undefined): string {
  return name === "" || name === undefined ? t("exchange.defaultName") : String(name);
}

function reasonText(t: TFunction, reason: string | number | boolean | undefined): string {
  return t(`reason.${String(reason)}`);
}

export function traceText(t: TFunction, e: TraceEvent): string {
  const p = e.params;
  switch (e.type) {
    case "published":
      if (typeof p["hashed"] === "string") {
        return t("trace.publishedHashed", { producer: p["producer"], exchange: exchangeLabel(t, p["exchange"]), hashed: p["hashed"] === "" ? '""' : p["hashed"], key: p["key"] });
      }
      return t("trace.published", { producer: p["producer"], exchange: exchangeLabel(t, p["exchange"]), key: p["key"] === "" ? '""' : p["key"] });
    case "routed": return t("trace.routed", { queues: p["queues"] });
    case "unroutable": return t("trace.unroutable");
    case "returned": return t("trace.returned");
    case "enqueued": return t("trace.enqueued", { queue: p["queue"] });
    case "publish-rejected": return t("trace.publishRejected", { queue: p["queue"] });
    case "confirm-nack": return t("trace.confirmNack");
    case "delivered":
      if (typeof p["offset"] === "number") return t("trace.deliveredOffset", { queue: p["queue"], consumer: p["consumer"], offset: p["offset"] });
      if (typeof p["count"] === "number" && p["count"] > 0) return t("trace.redeliveredCount", { queue: p["queue"], consumer: p["consumer"], count: p["count"] });
      return t(p["redelivered"] === true ? "trace.redelivered" : "trace.delivered", { queue: p["queue"], consumer: p["consumer"] });
    case "acked": return t("trace.acked", { consumer: p["consumer"] });
    case "nacked":
      if (p["method"] === "released" || p["method"] === "modified" || p["method"] === "rejected") return t(`trace.outcome.${p["method"]}`, { consumer: p["consumer"] });
      if (p["requeue"] !== true) return t("trace.nackedDrop", { consumer: p["consumer"] });
      return t(p["method"] === "reject" ? "trace.rejectedRequeue" : "trace.nackedRequeue", { consumer: p["consumer"] });
    case "requeued": {
      const until = p["until"];
      if (typeof until === "number") return t("trace.requeuedDelayed", { queue: p["queue"], until: (until / 1000).toFixed(1) });
      if (p["cause"] === "lost" || p["cause"] === "timeout") return t("trace.requeuedLost", { queue: p["queue"] });
      return t(p["position"] === "back" ? "trace.requeuedBack" : "trace.requeued", { queue: p["queue"] });
    }
    case "dead-letter-pending": return t("trace.deadLetterPending", { queue: p["queue"], reason: reasonText(t, p["reason"]) });
    case "consumer-timeout":
      return t(p["closed"] === "channel" ? "trace.timeoutChannel" : "trace.timeoutConsumer", { consumer: p["consumer"], queue: p["queue"] });
    case "active-consumer": return t("trace.activeConsumer", { consumer: p["consumer"], queue: p["queue"] });
    case "dead-lettered":
      return t(p["count"] === 0 ? "trace.deadLetteredNowhere" : "trace.deadLettered", {
        queue: p["queue"], reason: reasonText(t, p["reason"]), exchange: exchangeLabel(t, p["exchange"]), targets: p["targets"],
      });
    case "discarded": return t("trace.discarded", { queue: p["queue"], reason: reasonText(t, p["reason"]) });
    case "purged": return t("trace.purged", { queue: p["queue"], count: p["count"] });
    case "publish-error": return t("trace.publishError", { producer: p["producer"], error: replyText(t, Number(p["reply"])) });
    case "consumer-started": return t("trace.consumerStarted", { consumer: p["consumer"], queue: p["queue"] });
    case "consumer-cancelled": return t("trace.consumerCancelled", { consumer: p["consumer"] });
    case "client-dropped": return t("trace.clientDropped", { consumer: p["consumer"], count: p["count"] });
    case "appended": return t("trace.appended", { queue: p["queue"], offset: p["offset"] });
    case "retention": return t("trace.retention", { queue: p["queue"], count: p["count"], offset: p["offset"] });
    case "chunk-skipped": return t("trace.chunkSkipped", { queue: p["queue"], consumer: p["consumer"], count: p["count"], offset: p["offset"] });
    case "client-filtered": return t("trace.clientFiltered", { consumer: p["consumer"], value: p["value"] === "" ? "-" : p["value"] });
    case "delayed": return t("trace.delayed", { exchange: p["exchange"], until: (Number(p["until"]) / 1000).toFixed(1) });
    case "broker-event": return t("trace.brokerEvent", { name: p["name"] });
    case "alarm":
      return t(p["active"] === true ? "trace.alarmSet" : "trace.alarmCleared", { resource: t(`broker.resource.${String(p["resource"])}`) });
    case "connection-refused": return t("trace.connectionRefused", { client: p["client"], limit: p["limit"] });
    case "publisher-blocked": return t("trace.publisherBlocked", { producer: p["producer"] });
    case "publisher-unblocked": return t("trace.publisherUnblocked", { producer: p["producer"] });
    case "unroutable-released": return t("trace.unroutableReleased");
    case "link-transferred": return t("trace.linkTransferred", { link: p["link"], from: p["from"], to: p["to"] });
    case "link-dropped": return t("trace.linkDropped", { link: p["link"], hops: p["hops"] });
    case "link-done": return t("trace.linkDone", { link: p["link"], count: p["count"] });
    case "link-disconnected": return t("trace.linkDisconnected", { link: p["link"] });
    case "link-connected": return t("trace.linkConnected", { link: p["link"] });
    case "wan-disconnected": return t("trace.wanDisconnected", { cluster: p["cluster"] === "" ? t("cluster.main") : p["cluster"] });
    case "wan-connected": return t("trace.wanConnected", { cluster: p["cluster"] === "" ? t("cluster.main") : p["cluster"] });
    case "link-error": return t("trace.linkError", { link: p["link"] });
    case "node-state": return t(`trace.node.${String(p["state"])}`, { node: p["node"], cause: t(`cluster.cause.${String(p["cause"])}`) });
    case "partition": return Number(p["count"]) > 1 ? t("trace.partition", { groups: p["groups"] }) : t("trace.healed");
    case "leader-lost": return t("trace.leaderLost", { queue: p["queue"], node: p["node"], term: p["term"] });
    case "leader-elected": return t("trace.leaderElected", { queue: p["queue"], node: p["node"], term: p["term"] });
    case "quorum-lost": return t("trace.quorumLost", { queue: p["queue"], available: p["available"], needed: p["needed"] });
    case "mirror-promoted": return t(p["synced"] === true ? "trace.mirrorPromoted" : "trace.mirrorPromotedUnsynced", { queue: p["queue"], node: p["node"] });
    case "mirror-added": return t(p["synced"] === true ? "trace.mirrorAdded" : "trace.mirrorAddedUnsynced", { queue: p["queue"], node: p["node"] });
    case "member-added": return t("trace.memberAdded", { queue: p["queue"], node: p["node"] });
    case "member-removed": return t("trace.memberRemoved", { queue: p["queue"], node: p["node"] });
    case "node-restarted": return t("trace.nodeRestarted", { node: p["node"] });
    case "messages-lost": return t(`trace.messagesLost.${String(p["cause"])}`, { queue: p["queue"], count: Number(p["count"]) });
    case "queue-unavailable": return t("trace.queueUnavailable", { queue: p["queue"] });
    case "client-disconnected": return t("trace.clientDisconnected", { client: p["client"], node: p["node"] });
    case "client-reconnected": return t("trace.clientReconnected", { client: p["client"], node: p["node"] });
    case "consumer-waiting": return t("trace.consumerWaiting", { consumer: p["consumer"], queue: p["queue"] });
    case "history-replayed": return t("trace.historyReplayed", { exchange: p["exchange"], queue: p["queue"], count: p["count"] });
    case "deferred": return t("trace.deferred", { queue: p["queue"], token: p["token"] });
    case "deferral-claimed": return t("trace.deferralClaimed", { queue: p["queue"], token: p["token"] });
    case "deferral-expired": return t("trace.deferralExpired", { queue: p["queue"], token: p["token"] });
    case "queue-deleted": return t(`trace.queueDeleted.${String(p["reason"])}`, { queue: p["queue"], count: p["count"] });
    case "queue-redeclared": return t("trace.queueRedeclared", { queue: p["queue"], client: p["client"] });
    case "tx-committed": return t("trace.txCommitted", { producer: p["producer"], count: p["count"] });
    case "tx-rolled-back": return t("trace.txRolledBack", { producer: p["producer"], count: p["count"] });
    case "rpc-reply": return t("trace.rpcReply", { consumer: p["consumer"], to: p["to"] });
    case "rpc-received": return t("trace.rpcReceived", { producer: p["producer"], correlation: p["correlation"] });
    case "subscribed": return t("trace.subscribed", { consumer: p["consumer"], queue: p["queue"], exchange: p["exchange"], filters: p["filters"] });
    default: return e.type;
  }
}

export function issueText(t: TFunction, i: SimIssue, version: string): string {
  if (i.code === "amqp") return `${replyText(t, Number(i.params["reply"]))}: ${String(i.params["detail"])}`;
  return t(`issue.${i.code}`, { ...i.params, version });
}

export function lintText(t: TFunction, h: LintHint): string {
  return t(`lint.${h.code}`, h.params);
}

export interface Formatters {
  num: (n: number) => string;
  /** Virtual time in seconds with one decimal. */
  time: (ms: number) => string;
  ms: (ms: number) => string;
  rate: (perSecond: number) => string;
  bytes: (n: number) => string;
  /** Whole percent: 100 becomes "100 %" in the language's notation. */
  percent: (n: number) => string;
}

export function useFormat(): Formatters {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  return useMemo(() => {
    const int = new Intl.NumberFormat(lang, { maximumFractionDigits: 0 });
    const sec = new Intl.NumberFormat(lang, { style: "unit", unit: "second", minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const msF = new Intl.NumberFormat(lang, { style: "unit", unit: "millisecond", maximumFractionDigits: 0 });
    const rateF = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
    const byteF = new Intl.NumberFormat(lang, { style: "unit", unit: "byte", notation: "compact", unitDisplay: "narrow" });
    const pctF = new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 0 });
    return {
      num: (n) => int.format(n),
      time: (ms) => sec.format(ms / 1000),
      ms: (ms) => (ms >= 10000 ? sec.format(ms / 1000) : msF.format(ms)),
      rate: (r) => rateF.format(r),
      bytes: (n) => byteF.format(n),
      percent: (n) => pctF.format(n / 100),
    };
  }, [lang]);
}
