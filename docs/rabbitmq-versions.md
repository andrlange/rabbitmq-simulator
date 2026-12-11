# RabbitMQ versions 3.5 – 4.4: features per version

Source for the simulator's version guide (`src/data/releases.ts`) and for version gating in the
engine (`src/engine/features.ts`, with `since` / `deprecated` / `removed`).

Researched on 2026-12-11. Entries marked **(verify)** come from secondary sources or memory and
must be checked against the official release notes. Tanzu-only (commercial) features are marked
**[T]** and are **not** simulated (at most mentioned in the version guide).

Gating granularity: the simulator distinguishes **minor versions** (3.8, 3.9 …) because RabbitMQ
almost always introduces features in x.y.0. The major version (3.x / 4.x) is only a grouping.

---

## 3.x

### 3.5 (March 2015, verify)
- Priority queues in the core broker (`x-max-priority`) (verify)

### 3.6 (December 2015, verify)
- Lazy queues (`x-queue-mode: lazy`): messages are moved to disk early
- Queue master locator (`x-queue-master-locator`: `min-masters`, `client-local`, `random`) (verify)

### 3.7 (November 2017, verify)
- New configuration format `rabbitmq.conf` (sysctl style)
- Pluggable peer discovery (classic config, DNS, AWS, Consul, etcd, Kubernetes)
- Operator policies
- Per-vhost limits (max connections, max queues)
- Overflow behaviour for length-limited queues: `x-overflow: reject-publish`
- Topic authorisation (permissions on routing keys)
- `x-first-death-queue`, `x-first-death-reason`, `x-first-death-exchange` headers

### 3.8 (October 2019)
- **Quorum queues** (`x-queue-type: quorum`, Raft based, `x-delivery-limit`, `x-quorum-initial-group-size`)
- Feature flags
- Single active consumer (`x-single-active-consumer`)
- `x-overflow: reject-publish-dlx`
- Built-in Prometheus plugin, OAuth 2.0 (JWT) auth backend
- Consumer delivery timeout (default 30 min) arrived with patch 3.8.15 (verify)

### 3.9 (July 2021)
- **Streams** (`x-queue-type: stream`): append-only log, non-destructive reads
  - Retention: `x-max-age`, `x-max-length-bytes`, `x-stream-max-segment-size-bytes`
  - Consumer offset: `x-stream-offset` (`first`, `last`, `next`, offset, timestamp)
- Stream binary protocol (plugin `rabbitmq_stream`), with sub-entry batching and compression
  (gzip, snappy, lz4, zstd) in the clients
- Quorum queues can be federated
- JSON logging (Erlang logger instead of Lager)
- Deprecation of classic mirrored queues announced (verify)

### 3.10 (May 2022)
- Quorum queues: message TTL
- Quorum queues: at-least-once dead lettering (`dead-letter-strategy: at-least-once`, requires `overflow: reject-publish`)
- Quorum queues: requeue to the back of the queue (behaviour change)
- Classic queue storage v2 (CQv2), opt-in (`x-queue-version: 2`)
- Headers exchange: `x-match: any-with-x` / `all-with-x`
- MQTT: durable subscriptions optionally backed by quorum queues

### 3.11 (September 2022)
- **Super streams** (partitioned streams)
- Single active consumer for streams
- Default queue type per vhost
- Feature flags introduced in 3.8 become mandatory

### 3.12 (June 2023)
- Native MQTT (much less memory per connection)
- Consumer timeout configurable per queue (policy) and per consumer
- Policies can target queue types (`--apply-to quorum_queues|classic_queues|streams`)
- At-most-once dead lettering into streams
- Classic queues: lazy/non-lazy mode has no effect under CQv2
- Limits for shovel/federation links and number of vhosts

### 3.13 (February 2024)
- Khepri as alternative metadata store (experimental, feature flag `khepri_db`)
- MQTT 5
- Stream filtering (Bloom filter, `x-stream-filter-value` on publish, filter on the consumer)
- CQv2 recommended for new clusters
- Internal message format switched to an AMQP 1.0 message container
- Deprecated features subsystem (including classic queue mirroring, global QoS, transient non-exclusive queues, RAM nodes)
- Plugins can register their own queue types

---

## 4.x

### 4.0 (September 2024)
- AMQP 1.0 as a core protocol (always enabled), topology management over AMQP 1.0
- Quorum queues: priorities (two levels: normal 0–4, high ≥ 5, ratio 2:1)
- Quorum queues: default `delivery-limit` = 20 (breaking change)
- Quorum queues: single active consumer honours consumer priority; faster recovery through checkpoints
- New exchange type: local random exchange (`x-local-random`)
- AMQP 1.0: consumer priorities and stream filtering
- **Removed:** classic queue mirroring (ha-* policies have no effect)
- **Removed:** CQv1 as configurable default (`classic_queue.default_version = 1` prevents boot)
- Default max message size 16 MiB (was 128 MiB); `x-death` is no longer interpreted on publish
- Deprecated: `queue_master_locator` (replaced by `queue_leader_locator`)

### 4.1 (April 2025)
- AMQP 1.0 filter expressions for streams (`properties`, `application-properties`)
- Quorum queues: log reads offloaded to channels (throughput)
- rabbitmqadmin v2
- Redesigned Kubernetes peer discovery
- Compatibility: AMQP 0-9-1 initial `frame_max` 8192; MQTT max packet size 16 MiB
- [T] AMQP 1.0 over WebSocket

### 4.2 (October 2025)
- SQL filter expressions for streams (AMQP 1.0; `=`, `AND`, `OR`, `NOT`, `LIKE`, `IN`, `IS NULL`, `UTC()`)
- Khepri is the default metadata store for new clusters
- Direct reply-to for AMQP 1.0 and across protocols
- Local shovels (`local` protocol within one cluster)
- Message interceptors (AMQP 1.0, AMQP 0-9-1, MQTT)
- Individual queue types can be disabled; `cluster_exchange_limit`
- Gradual leadership transfer for quorum queues; faster fanout routing
- Breaking: AMQP 1.0 `durable` header defaults to `false`

### 4.3 (April 2026)
- Quorum queues: 32 strict priority levels (replaces the two-level model from 4.0)
- Quorum queues: delayed retries (`x-delayed-retry-type`: `disabled|all|returned|failed`,
  `x-delayed-retry-min`, `x-delayed-retry-max`; policy keys without `x-`)
- Quorum queues: `acquired-count`; `delivery-count` only counts failed deliveries
- Consumer timeout as queue/consumer argument `x-consumer-timeout`, policy `consumer-timeout`
  (classic queues and streams no longer evaluate consumer timeouts)
- **Khepri is the only metadata store**: Mnesia removed, and with it the partition strategies
  `pause_minority`, `pause_if_all_down`, `autoheal`
- Quorum queues: per-message memory overhead halved (≤ 32 KiB)
- **Removed:** CQv1 storage; deprecated features disabled by default
- Deprecated/archived: community plugin `rabbitmq-delayed-message-exchange`
- [T] JMS queue type, message scheduler, stream browser UI

### 4.4 (October 2026)
- Quorum queues: delayed messages via `x-opt-delivery-time` (AMQP 1.0)
- Quorum queues: deferred messages (`x-opt-deferral-token`, retrieval through a flow property)
- AZ-aware placement of quorum queue members (`node_tags.az`, policy `member-placement-tag`,
  argument `x-member-placement-tag`)
- Streams: start at offset ≠ 0 (`x-stream-initial-offset`)
- Native STOMP; per-protocol connection limits (streams, MQTT, STOMP)
- AMQP 1.0 connection uniqueness per container ID (`refuse-connection` or close the existing one)
- Post-quantum TLS (`x25519mlkem768`), Erlang/OTP 29, Unix domain socket listeners
- Breaking according to release notes (verify): `connection_max`/`channel_max` → `max_connections`/`max_channels`;
  some AMQP 0-9-1 `x-basic-*` headers removed
- [T] Automatic quorum queue leader migration, JMS topics, exchange federation v2

---

## Simulator model notes

How the simulator maps these features, and where it simplifies. The UI shows the same notes as
hints next to the options.

**Quorum queues (M2)**
- Always durable; exclusive and auto-delete declarations fail with `PRECONDITION_FAILED`.
- Not supported (warning, argument ignored): `x-overflow: reject-publish-dlx`, `x-queue-mode`,
  `x-max-priority` (4.0+ uses message priorities without it).
- Delivery count: before 4.3 every return (nack, reject, consumer loss) increments it; from 4.3
  only `basic.reject`, channel or connection loss do, while `basic.nack` and consumer timeouts
  increment `x-acquired-count` only. A message past the delivery limit is dead-lettered with
  reason `delivery_limit` (or dropped without a dead-letter exchange).
- Requeue goes to the back of the queue from 3.10, to the head before.
- Priorities: none before 4.0; 4.0–4.2 two buckets (priority > 4 is high, missing counts as 4,
  two high messages per normal one when both wait); from 4.3 32 strict levels, values clamped
  to 0–31, missing counts as 4.
- At-least-once dead lettering needs `x-overflow: reject-publish` and a dead-letter exchange,
  otherwise RabbitMQ falls back to at-most-once (warning). A dead letter that no target queue
  accepts stays in the source queue (counts toward its length) and is retried every second.
- Delayed retry (4.3): `delay = min(min × count, max)`, where count is the delivery count for
  failed returns and the acquired count otherwise.
- Consumer timeout: the global 30-minute default applies to every queue type before 4.3 (the
  broker closes the channel, all unacked messages return). From 4.3 only quorum queues
  evaluate it; they cancel just that consumer. `x-consumer-timeout` exists from 4.3.
- Delayed messages (4.4): the simulator reads `x-opt-delivery-time` from the message headers
  (in RabbitMQ it is an AMQP 1.0 message annotation).
- Deferred messages (4.4): an AMQP 1.0 consumer settles with modified plus `x-opt-deferral-token`
  and `x-opt-delivery-time`. The message waits (counted in the length limits) until a consumer
  claims the token through the flow property `rabbitmq:deferral-tokens` and gets it ahead of the
  backlog, or until the deadline makes it available to every consumer. Tokens are at most 256
  bytes. On classic queues and before 4.4 the outcome is a plain modified. In the simulator the
  token is the message id and the deferring consumer claims after a set time (or never). Sources:
  https://www.rabbitmq.com/docs/quorum-queues and the 4.4 release highlights.
- Without a simulated cluster a quorum queue behaves like a single healthy Raft group; with one,
  see "Cluster (M5)" below.

**Queue lifecycle, exclusive consumers, global QoS, transactions**
- `x-expires` (positive integer ms) deletes a classic or quorum queue that had no consumer, no
  basic.get and no redeclaration for that long; its messages go with it (not dead-lettered).
- Auto-delete queues are deleted when their last consumer is cancelled; a queue that never had a
  consumer stays. Quorum queues and streams refuse exclusive and auto-delete.
- Exclusive queues belong to the declaring connection (others get RESOURCE_LOCKED 405 on declare,
  consume and basic.get; publishing works from anywhere) and are deleted when it closes. The
  simulator models one connection per client; an exclusive queue belongs to its first consumer,
  and a consumer that starts declares a deleted queue again (server-named queues get a new name).
- Exclusive consumers (basic.consume exclusive): ACCESS_REFUSED 403 for any other consumer.
- Global QoS: every simulated consumer has its own channel, so it behaves like the per-consumer
  prefetch; quorum queues and streams refuse it with a channel error (code 540 in the simulator,
  verify). Deprecated since 3.13.
- Transactions (tx.select/commit/rollback): messages are routed at commit and dropped on
  rollback; a transactional channel cannot use publisher confirms. AMQP 0-9-1 only.

**Policies**
- Per object the matching policy with the highest priority applies, plus at most one operator
  policy (≥3.7). For message-ttl, expires, max-length, max-length-bytes and delivery-limit the
  lowest value of argument, policy and operator policy wins; for other keys the declaration
  argument wins. Operator policies accept only those limit keys. `apply-to` values for queue
  types (classic_queues, quorum_queues, streams) exist from 3.12; earlier they match nothing.
- `ha-*` policies turn on classic mirroring (≤3.13); federation policies become links.

**Direct reply-to and RPC**
- A client with reply_to `amq.rabbitmq.reply-to` consumes from the pseudo-queue with automatic
  acknowledgements (manual acks fail with PRECONDITION_FAILED); the broker rewrites reply_to to
  `amq.rabbitmq.reply-to.<token>` and delivers replies to that consumer without a queue. A reply
  to a client that is gone is unroutable. Modelled for AMQP 0-9-1 clients only.
- An RPC server answers after successful processing on the default exchange with the request's
  reply_to and correlation id; a reply queue can be used instead of direct reply-to.

**Streams (M3)**
- A stream is a log of chunks inside segments. Messages published within 100 ms of virtual time
  (at most 64) share a chunk; a segment rolls over at `x-stream-max-segment-size-bytes`
  (default 500 MB). Retention (`x-max-length-bytes`, `x-max-age`) is evaluated when a segment
  rolls over and removes whole segments, oldest first, never the active one.
- Streams are durable, need a name and reject TTL, length limits, overflow, dead lettering,
  priorities, delivery limits and `x-single-active-consumer` (warning, argument ignored).
  `basic.get` and purge are not supported.
- AMQP 0-9-1 consumers need manual acknowledgements and a prefetch; the prefetch is the credit.
  Acks and nacks only return credit; nothing is requeued or removed. Deliveries carry
  `x-stream-offset`.
- `x-stream-offset`: `first`, `last` (first message of the last chunk), `next`, an absolute
  offset (an offset before the retention boundary starts at the boundary) or a timestamp
  (first chunk written at or after it). `x-stream-initial-offset` (4.4) sets the default.
- Filtering (3.13): the broker skips chunks whose filter values contain none of the wanted
  values (exact, not a probabilistic Bloom filter); a matching chunk is delivered whole and the
  client drops the rest (shown as "dropped by filter"). AMQP 1.0 property filters (4.1) and SQL
  filters (4.2) need AMQP 1.0 clients and come with the protocol profiles (M4).
- Consumer name, single active consumer and offset tracking are stream protocol features; the
  simulator offers them on every stream consumer. Single active consumer: the first registered
  consumer of a name reads; on a super stream partition `i` the active one is
  `members[i mod n]`, so partitions are shared out. A new active consumer resumes after the
  stored offset when offset tracking is on.
- Super streams (3.11) are modelled as RabbitMQ stores them: a direct exchange with
  `x-super-stream`, one stream per partition named `<super stream>-<key>` and a binding per
  partition. Hash routing uses murmur3 (seed 104729) of the routing key modulo the partition
  count, like the stream clients; key routing uses the routing key as the binding key.
- Sub-entry batching and compression (feature `stream.subEntryBatching`, 3.9) change throughput and
  disk use only: message mode ignores them, throughput mode raises the stream's ingest capacity by the
  batch size (up to 4×) and shrinks the bytes kept by an assumed compression ratio.
- AMQP 1.0 filter expressions (4.1: property filters; 4.2: SQL filters) run on the broker for AMQP
  1.0 stream consumers, one kind per consumer; only matching messages are sent (no client-side
  filtering). Property filters: all entries match, `&p:` prefix and `&s:` suffix on strings. SQL
  subset: comparisons, arithmetic, AND/OR/NOT, LIKE, IN, IS NULL, UTC(), three-valued logic;
  longer than 4096 characters or more than 200 tokens: not applied. A filter the version or the
  parser cannot apply is left out and the consumer gets everything (the attach does not echo it).
  The routing key stands in for the AMQP 1.0 subject. Sources:
  https://www.rabbitmq.com/blog/2024/12/13/amqp-filter-expressions,
  https://www.rabbitmq.com/blog/2025/09/23/sql-filter-expressions

### Protocols and plugins (M4)
- Protocols are client profiles on producers and consumers, not real wire protocols. MQTT topics
  swap `/` and `.` and turn `+` into `*`; each MQTT subscriber gets a queue
  `mqtt-subscription-<client>qos<n>` bound to a topic exchange (QoS 1: durable, classic or quorum per
  `mqtt.durable_queue_type`; QoS 0: auto-delete). MQTT subscribers always acknowledge (no nack in MQTT).
  QoS 2 is not offered (RabbitMQ downgrades it to 1). AMQP 1.0 (core from 4.0) settles failures as
  released (no delivery count), modified with delivery-failed (counts) or rejected (dead letter); it
  has no mandatory flag, so unroutable messages are released. STOMP behaves like AMQP 0-9-1; the
  inspector shows the matching destination. Stream protocol clients need a stream (3.9+), always
  confirm and are never auto-ack.
- Web-MQTT (3.6+) and Web-STOMP carry the same protocols over WebSocket; only the plugin gating differs.
  MQTT 5 message expiry is the per-message TTL (MQTT 3.1.1 has none); the MQTT 5 session expiry
  interval becomes `x-expires` on the subscription queue, capped by
  `mqtt.max_session_expiry_interval_seconds` (86400). Shared subscriptions (`$share/…`) are not
  supported by RabbitMQ and are refused. A client whose subscription queue is gone (QoS 0 auto-delete,
  expired session) subscribes again when it starts. https://www.rabbitmq.com/docs/mqtt
- Consistent hash exchange: a hash ring with `weight` points per binding (weight = binding key),
  hashing the routing key, a header (`hash-header`) or a property (`hash-property`). The simulator
  uses its own murmur3 ring, so the queue chosen for a key may differ from RabbitMQ; the stickiness
  and weight ratios match.
- Delayed message exchange (community plugin, archived with 4.3): messages wait for `x-delay` ms in
  the exchange, are confirmed at once and cannot be returned (mandatory has no effect).
- Recent history exchange (plugin `rabbitmq_recent_history_exchange`): routes like fanout, keeps the
  last `x-recent-history-length` messages (default 20) unless `x-recent-history-no-store` is true,
  and hands them to every queue bound later. Gated from 3.5 like the other shipped plugins
  (Khepri support of the plugin: verify).
- Alarms: memory = bytes of ready, unacknowledged and delayed messages; disk = persistent bytes in
  durable queues and streams. These are model values; a real node also counts connections, indexes
  and the runtime. While an alarm is active, publishers are blocked; consumers continue.
- Shovels and federation are modelled inside one vhost. A transfer takes `latencyMs`; on-confirm and
  on-publish both acknowledge right after the republish because confirms are synchronous in the
  model. Exchange federation binds an internal queue to the upstream exchange with the downstream
  exchange's bindings (nothing is federated without them) and adds `x-received-from`; `max-hops`
  stops a message that already crossed that many links. A federated queue fetches only while it has
  active consumers.

### Cluster (M5)
- The cluster is a model: nodes are up, stopped or paused; a partition is a set of node groups. An
  election takes 1.5 s of simulated time (Raft and the stream coordinator alike); a client reconnects
  after 3 s, first to its own node. Real timings depend on heartbeats and client libraries.
- Quorum queues and streams need a majority of their members on the leader's side. A new leader is the
  first reachable member in member order, with term + 1. Streams keep serving readers from any
  reachable replica while writes wait for a leader. Committed messages are never lost; publishes during
  an election or without quorum are refused (confirm nack).
- Classic queues live on one node. When it stops, the queue is unavailable; transient messages and
  non-durable queues lose their messages, persistent messages in durable queues come back.
- Classic mirrored queues (≤3.13): members are ordered by age; when the master fails, the oldest running
  mirror is promoted (`ha-promote-on-failure: always`). A mirror that rejoins with `ha-sync-mode: manual`
  is unsynchronised until the older messages are consumed; promoting it drops them. Mirroring is
  removed in 4.0: the queue then behaves like a plain classic queue.
- Several clusters side by side: each further cluster is a separate broker with its own nodes, names and
  message ids; bindings cannot cross clusters. Shovels run in the source cluster, exchange and queue
  federation are configured on the downstream cluster (the upstream queue lives in the upstream cluster
  and names the downstream side). A WAN outage stops every link of the cut-off cluster; the source keeps
  the messages and the link catches up when the WAN returns. Simplification (shown in the UI): all
  clusters share the scenario's version, broker settings and policies. `definitions.json` is exported
  per cluster, with `amqp://<cluster>` URIs for links to other clusters.
- Partition handling (Mnesia, ≤4.2): `pause_minority` pauses nodes that see half the cluster or less;
  `autoheal` restarts the nodes outside the partition with the most client connections when the network
  heals. With Khepri (forced from 4.3) the strategy is ignored: Raft keeps the majority working.
- Default member counts: quorum queues min(3, nodes) (`x-quorum-initial-group-size`), streams all nodes
  (`x-initial-cluster-size`) (verify the stream default per version). `balanced` leader placement picks the
  node with the fewest leaders. AZ placement (4.4) spreads members over zones first (in RabbitMQ:
  `node_tags.az` plus `x-member-placement-tag` or the `member-placement-tag` policy; the
  simulator has a checkbox and does not export the argument).

## Sources
- https://www.rabbitmq.com/release-information
- https://www.rabbitmq.com/blog/2026/10/20/rabbitmq-4.4-release
- https://www.rabbitmq.com/blog/2026/04/23/rabbitmq-4.3-release
- https://github.com/rabbitmq/rabbitmq-server/releases/tag/v4.2.0
- https://www.rabbitmq.com/blog/2025/09/23/sql-filter-expressions
- https://www.rabbitmq.com/blog/2025/04/15/rabbitmq-4.1.0-is-released
- https://www.rabbitmq.com/blog/2024/08/28/quorum-queues-in-4.0
- GitHub release notes v3.8.0 – v3.13.0, `release-notes/3.6.0.md`, `release-notes/3.7.0.md`
