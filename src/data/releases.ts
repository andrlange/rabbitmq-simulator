import type { Version } from "../engine/version";

/**
 * Content of the "What's new" info area. Source: docs/rabbitmq-versions.md.
 * English is required; other locales fall back to English when missing.
 */
export type ReleaseArea = "queues" | "streams" | "protocols" | "cluster" | "operations" | "removed";

export interface ReleaseItem {
  area: ReleaseArea;
  text: { en: string } & Partial<Record<"de" | "es" | "it" | "fr" | "nl", string>>;
  /** Not yet confirmed against official release notes. */
  verify?: boolean;
}

export interface Release {
  version: Version;
  /** YYYY-MM of the x.y.0 release. */
  date: string;
  items: ReleaseItem[];
}

export const RELEASES: Release[] = [
  { version: "3.5", date: "2015-03", items: [
    { area: "queues", verify: true, text: { en: "Priority queues in the core broker (x-max-priority)", de: "Priority Queues im Core (x-max-priority)" } },
  ] },
  { version: "3.6", date: "2015-12", items: [
    { area: "queues", text: { en: "Lazy queues (x-queue-mode: lazy)", de: "Lazy Queues (x-queue-mode: lazy)" } },
    { area: "cluster", verify: true, text: { en: "Queue master locator", de: "Queue-Master-Locator" } },
  ] },
  { version: "3.7", date: "2017-11", items: [
    { area: "operations", text: { en: "New rabbitmq.conf format and pluggable peer discovery", de: "Neues rabbitmq.conf-Format und Peer Discovery" } },
    { area: "operations", text: { en: "Operator policies and per-vhost limits", de: "Operator Policies und vhost-Limits" } },
    { area: "queues", text: { en: "x-overflow: reject-publish", de: "x-overflow: reject-publish" } },
    { area: "queues", text: { en: "x-first-death-* headers on dead-lettered messages", de: "x-first-death-*-Header bei Dead Lettering" } },
    { area: "operations", text: { en: "Topic authorisation", de: "Topic-Autorisierung" } },
  ] },
  { version: "3.8", date: "2019-10", items: [
    { area: "queues", text: { en: "Quorum queues (Raft), x-delivery-limit", de: "Quorum Queues (Raft), x-delivery-limit" } },
    { area: "queues", text: { en: "Single active consumer", de: "Single Active Consumer" } },
    { area: "queues", text: { en: "x-overflow: reject-publish-dlx", de: "x-overflow: reject-publish-dlx" } },
    { area: "operations", text: { en: "Feature flags, built-in Prometheus, OAuth 2.0", de: "Feature Flags, Prometheus, OAuth 2.0" } },
  ] },
  { version: "3.9", date: "2021-07", items: [
    { area: "streams", text: { en: "Streams: append-only log, offsets, retention", de: "Streams: Append-only-Log, Offsets, Retention" } },
    { area: "protocols", text: { en: "Stream protocol with sub-entry batching and compression", de: "Stream-Protokoll mit Sub-Entry-Batching und Kompression" } },
    { area: "cluster", text: { en: "Federation for quorum queues", de: "Föderation für Quorum Queues" } },
  ] },
  { version: "3.10", date: "2022-05", items: [
    { area: "queues", text: { en: "Quorum queues: message TTL", de: "Quorum Queues: Message-TTL" } },
    { area: "queues", text: { en: "Quorum queues: at-least-once dead lettering", de: "Quorum Queues: At-least-once Dead Lettering" } },
    { area: "queues", text: { en: "Classic queue storage v2 (opt-in)", de: "Classic Queue Storage v2 (opt-in)" } },
    { area: "queues", text: { en: "Headers exchange: any-with-x / all-with-x", de: "Headers Exchange: any-with-x / all-with-x" } },
  ] },
  { version: "3.11", date: "2022-09", items: [
    { area: "streams", text: { en: "Super streams (partitioned streams)", de: "Super Streams (Partitionen)" } },
    { area: "streams", text: { en: "Single active consumer for streams", de: "Single Active Consumer für Streams" } },
    { area: "operations", text: { en: "Default queue type per vhost", de: "Default-Queue-Typ pro vhost" } },
  ] },
  { version: "3.12", date: "2023-06", items: [
    { area: "protocols", text: { en: "Native MQTT", de: "Native MQTT" } },
    { area: "queues", text: { en: "Consumer timeout per queue and per consumer", de: "Consumer-Timeout pro Queue und Consumer" } },
    { area: "operations", text: { en: "Policies can target queue types", de: "Policies je Queue-Typ" } },
    { area: "queues", text: { en: "Lazy mode has no effect on classic queues v2", de: "Lazy-Modus wirkungslos unter CQv2" } },
  ] },
  { version: "3.13", date: "2024-02", items: [
    { area: "cluster", text: { en: "Khepri metadata store (experimental)", de: "Khepri-Metadaten-Store (experimentell)" } },
    { area: "protocols", text: { en: "MQTT 5", de: "MQTT 5" } },
    { area: "streams", text: { en: "Stream filtering (Bloom filter)", de: "Stream-Filter (Bloom)" } },
    { area: "removed", text: { en: "Deprecated: classic queue mirroring, global QoS", de: "Deprecated: Classic Mirroring, Global QoS" } },
  ] },
  { version: "4.0", date: "2024-09", items: [
    { area: "protocols", text: { en: "AMQP 1.0 as a core protocol", de: "AMQP 1.0 als Core-Protokoll" } },
    { area: "queues", text: { en: "Quorum queues: two priority levels, default delivery-limit 20", de: "Quorum Queues: 2 Prioritätsstufen, delivery-limit 20" } },
    { area: "queues", text: { en: "Local random exchange", de: "Local Random Exchange" } },
    { area: "removed", text: { en: "Removed: classic mirrored queues", de: "Entfernt: Classic Mirrored Queues" } },
  ] },
  { version: "4.1", date: "2025-04", items: [
    { area: "streams", text: { en: "AMQP 1.0 filter expressions for streams", de: "AMQP 1.0 Filter Expressions für Streams" } },
    { area: "queues", text: { en: "Quorum queues: faster log reads", de: "Quorum Queues: schnellere Log-Reads" } },
    { area: "operations", text: { en: "rabbitmqadmin v2", de: "rabbitmqadmin v2" } },
  ] },
  { version: "4.2", date: "2025-10", items: [
    { area: "streams", text: { en: "SQL filter expressions for streams", de: "SQL-Filter für Streams" } },
    { area: "cluster", text: { en: "Khepri is the default metadata store", de: "Khepri ist Default-Metadaten-Store" } },
    { area: "protocols", text: { en: "Direct reply-to for AMQP 1.0", de: "Direct Reply-To für AMQP 1.0" } },
    { area: "operations", text: { en: "Local shovels, message interceptors", de: "Lokale Shovels, Message Interceptors" } },
  ] },
  { version: "4.3", date: "2026-04", items: [
    { area: "queues", text: { en: "Quorum queues: 32 priorities, delayed retries", de: "Quorum Queues: 32 Prioritäten, Delayed Retries" } },
    { area: "queues", text: { en: "x-consumer-timeout for quorum queues", de: "x-consumer-timeout für Quorum Queues" } },
    { area: "cluster", text: { en: "Khepri is the only metadata store", de: "Khepri einziger Metadaten-Store" } },
    { area: "removed", text: { en: "Removed: Mnesia, pause_minority, autoheal, CQv1", de: "Entfernt: Mnesia, pause_minority, autoheal, CQv1" } },
  ] },
  { version: "4.4", date: "2026-10", items: [
    { area: "queues", text: { en: "Quorum queues: delayed and deferred messages", de: "Quorum Queues: verzögerte und Deferred Messages" } },
    { area: "cluster", text: { en: "Availability-zone aware quorum queue placement", de: "AZ-bewusste Platzierung von QQ-Mitgliedern" } },
    { area: "streams", text: { en: "x-stream-initial-offset", de: "x-stream-initial-offset" } },
    { area: "protocols", text: { en: "Native STOMP, AMQP 1.0 connection uniqueness", de: "Native STOMP, AMQP-1.0-Connection-Uniqueness" } },
  ] },
];
