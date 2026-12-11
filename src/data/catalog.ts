/**
 * Demo catalog: ready-made scenarios to load with one click.
 * English is required; other locales fall back to English when missing.
 */
import { ScenarioBuilder } from "../engine/builder";
import type { FeatureId } from "../engine/features";
import type { Scenario } from "../engine/scenario";
import type { Version } from "../engine/version";

export type Localized = { en: string } & Partial<Record<"de" | "es" | "it" | "fr" | "nl", string>>;
export type CatalogArea = "queues" | "streams" | "cluster";

export interface CatalogEntry {
  id: string;
  area: CatalogArea;
  title: Localized;
  summary: Localized;
  /** What to look at or try once it runs. */
  watch: Localized;
  /** Features the scenario needs in the selected version. */
  requires: FeatureId[];
  /** Set while the engine cannot run this kind of scenario yet (milestone number). */
  plannedFor?: 3 | 5;
  build?: (v: Version) => Scenario;
}

export const CATALOG: CatalogEntry[] = [
  // ------------------------------------------------------------ queueing
  {
    id: "work-queue", area: "queues", requires: [],
    title: { en: "Work queue", de: "Work Queue" },
    summary: { en: "One producer, one queue, two competing consumers with prefetch 1.", de: "Ein Producer, eine Queue, zwei konkurrierende Consumer mit Prefetch 1." },
    watch: { en: "The faster worker takes more messages: fair dispatch through prefetch.", de: "Der schnellere Worker bekommt mehr Nachrichten: faire Verteilung durch Prefetch." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Work queue");
      const q = b.queue("tasks");
      b.producerTo("task-producer", q, { rate: 3 });
      b.consumer("worker-fast", q, { prefetch: 1, processingMs: 300 });
      b.consumer("worker-slow", q, { prefetch: 1, processingMs: 1200 });
      return b.done();
    },
  },
  {
    id: "pub-sub", area: "queues", requires: [],
    title: { en: "Publish/subscribe (fanout)", de: "Publish/Subscribe (Fanout)" },
    summary: { en: "A fanout exchange copies every message into three queues.", de: "Ein Fanout Exchange kopiert jede Nachricht in drei Queues." },
    watch: { en: "Every queue receives every message, independent of the routing key.", de: "Jede Queue erhält jede Nachricht, unabhängig vom Routing Key." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Publish/subscribe");
      const x = b.exchange("logs", "fanout");
      for (const name of ["logs.audit", "logs.archive", "logs.alerts"]) {
        const q = b.queue(name);
        b.bind(x, q);
        b.consumer(`${name.split(".")[1] ?? name}-service`, q, { processingMs: 400 });
      }
      b.producer("app", x, { rate: 2 });
      return b.done();
    },
  },
  {
    id: "routing-direct", area: "queues", requires: [],
    title: { en: "Routing (direct)", de: "Routing (Direct)" },
    summary: { en: "Log levels as routing keys; one queue takes only errors, one takes everything.", de: "Log-Level als Routing Keys; eine Queue nimmt nur Fehler, eine alles." },
    watch: { en: "A queue can have several bindings; the errors queue only sees key error.", de: "Eine Queue kann mehrere Bindings haben; die Fehler-Queue sieht nur den Key error." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Routing");
      const x = b.exchange("logs.direct", "direct");
      const errors = b.queue("errors");
      const all = b.queue("all-levels");
      b.bind(x, errors, "error");
      for (const k of ["info", "warning", "error"]) b.bind(x, all, k);
      b.producer("app", x, { rate: 3, routingKeys: ["info", "info", "warning", "error"] });
      b.consumer("pager", errors, { processingMs: 300 });
      b.consumer("log-store", all, { processingMs: 200 });
      return b.done();
    },
  },
  {
    id: "topics", area: "queues", requires: [],
    title: { en: "Topics", de: "Topics" },
    summary: { en: "Topic exchange with wildcards: * matches one word, # matches zero or more.", de: "Topic Exchange mit Wildcards: * passt auf ein Wort, # auf null oder mehr." },
    watch: { en: "order.eu.created lands in three queues, payment.us.failed only in everything.", de: "order.eu.created landet in drei Queues, payment.us.failed nur in everything." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Topics");
      const x = b.exchange("orders", "topic");
      const eu = b.queue("eu-orders");
      const created = b.queue("created");
      const all = b.queue("everything");
      b.bind(x, eu, "order.eu.*");
      b.bind(x, created, "*.*.created");
      b.bind(x, all, "#");
      b.producer("shop", x, { rate: 2, routingKeys: ["order.eu.created", "order.us.created", "order.eu.cancelled", "payment.us.failed"] });
      b.consumer("eu-team", eu, { processingMs: 400 });
      b.consumer("fulfilment", created, { processingMs: 400 });
      b.consumer("analytics", all, { processingMs: 150 });
      return b.done();
    },
  },
  {
    id: "headers", area: "queues", requires: [],
    title: { en: "Headers exchange", de: "Headers Exchange" },
    summary: { en: "Routing on message headers with x-match all and any.", de: "Routing über Message-Header mit x-match all und any." },
    watch: { en: "pdf-reports needs both headers (all), archives needs one of them (any).", de: "pdf-reports braucht beide Header (all), archives einen davon (any)." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Headers exchange");
      const x = b.exchange("documents", "headers");
      const pdf = b.queue("pdf-reports");
      const arc = b.queue("archives");
      b.bind(x, pdf, "", { "x-match": "all", format: "pdf", type: "report" });
      b.bind(x, arc, "", { "x-match": "any", format: "zip", type: "backup" });
      b.producer("reporting", x, { rate: 1, headers: { format: "pdf", type: "report" } });
      b.producer("backup-job", x, { rate: 0.5, headers: { format: "zip", type: "log" } });
      b.consumer("printer", pdf, { processingMs: 500 });
      b.consumer("archiver", arc, { processingMs: 500 });
      return b.done();
    },
  },
  {
    id: "retry-dlx", area: "queues", requires: [],
    title: { en: "Retry with dead lettering and TTL", de: "Retry mit Dead Lettering und TTL" },
    summary: { en: "Rejected messages wait 3 s in a TTL queue, then return to the work queue.", de: "Abgelehnte Nachrichten warten 3 s in einer TTL-Queue und kehren dann zur Work Queue zurück." },
    watch: { en: "Open a message in retry.wait: the x-death header counts rejections and expiries.", de: "Öffne eine Nachricht in retry.wait: der x-death-Header zählt Ablehnungen und Abläufe." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Retry with dead lettering");
      const work = b.exchange("work", "direct");
      const retry = b.exchange("retry", "direct");
      const q = b.queue("work.q", { deadLetterExchange: retry });
      const wait = b.queue("retry.wait", { messageTtl: 3000, deadLetterExchange: work });
      b.bind(work, q, "task");
      b.bind(retry, wait, "task");
      b.producer("api", work, { rate: 1, routingKeys: ["task"] });
      b.consumer("worker", q, { processingMs: 300, failureRate: 0.4, onFailure: "reject" });
      return b.done();
    },
  },
  {
    id: "alternate-exchange", area: "queues", requires: [],
    title: { en: "Alternate exchange", de: "Alternate Exchange" },
    summary: { en: "Messages no binding matches go to an alternate exchange instead of being dropped.", de: "Nachrichten ohne passendes Binding gehen an einen Alternate Exchange statt verloren." },
    watch: { en: "Key refunded has no binding and ends up in unrouted.", de: "Der Key refunded hat kein Binding und landet in unrouted." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Alternate exchange");
      const ae = b.exchange("unrouted", "fanout");
      const x = b.exchange("orders", "direct", { alternateExchange: ae });
      const created = b.queue("orders.created");
      const shipped = b.queue("orders.shipped");
      const lost = b.queue("unrouted.q");
      b.bind(x, created, "created");
      b.bind(x, shipped, "shipped");
      b.bind(ae, lost);
      b.producer("shop", x, { rate: 2, routingKeys: ["created", "shipped", "refunded"] });
      b.consumer("billing", created, { processingMs: 300 });
      b.consumer("logistics", shipped, { processingMs: 300 });
      return b.done();
    },
  },
  {
    id: "overflow", area: "queues", requires: ["queue.overflow.rejectPublish"],
    title: { en: "Length limit: drop-head vs. reject-publish", de: "Längenlimit: drop-head vs. reject-publish" },
    summary: { en: "Bursts of 20 messages hit two queues limited to 10 messages each.", de: "Bursts von 20 Nachrichten treffen zwei Queues mit je 10 Nachrichten Limit." },
    watch: { en: "drop-head discards the oldest messages; reject-publish refuses new ones and the publisher gets nacks.", de: "drop-head verwirft die ältesten Nachrichten; reject-publish lehnt neue ab und der Publisher bekommt Nacks." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Length limit");
      const x = b.exchange("ingest", "fanout");
      const drop = b.queue("limited.drop-head", { maxLength: 10 });
      const reject = b.queue("limited.reject", { maxLength: 10, overflow: "reject-publish" });
      b.bind(x, drop);
      b.bind(x, reject);
      b.producer("importer", x, { pattern: "burst", burstSize: 20, burstIntervalMs: 6000, confirms: true });
      b.consumer("slow-a", drop, { processingMs: 500, prefetch: 1 });
      b.consumer("slow-b", reject, { processingMs: 500, prefetch: 1 });
      return b.done();
    },
  },
  {
    id: "overflow-dlx", area: "queues", requires: ["queue.overflow.rejectPublishDlx"],
    title: { en: "Overflow into a dead letter queue", de: "Überlauf in eine Dead Letter Queue" },
    summary: { en: "reject-publish-dlx refuses new messages and dead-letters them.", de: "reject-publish-dlx lehnt neue Nachrichten ab und leitet sie per Dead Lettering weiter." },
    watch: { en: "Refused messages appear in overflow.q with reason maxlen.", de: "Abgelehnte Nachrichten erscheinen in overflow.q mit Grund maxlen." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Overflow into DLQ");
      const dlx = b.exchange("overflow", "fanout");
      const q = b.queue("bounded", { maxLength: 5, overflow: "reject-publish-dlx", deadLetterExchange: dlx });
      const dlq = b.queue("overflow.q");
      b.bind(dlx, dlq);
      b.producerTo("sensor", q, { rate: 4 });
      b.consumer("processor", q, { processingMs: 600, prefetch: 1 });
      return b.done();
    },
  },
  {
    id: "priority", area: "queues", requires: ["queue.classic.priority"],
    title: { en: "Priority queue", de: "Priority Queue" },
    summary: { en: "Urgent messages with priority 9 overtake batch messages with priority 1.", de: "Dringende Nachrichten mit Priorität 9 überholen Batch-Nachrichten mit Priorität 1." },
    watch: { en: "Look at the queue contents: priority 9 messages sit at the head.", de: "Schau in den Queue-Inhalt: Nachrichten mit Priorität 9 stehen vorne." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Priority queue");
      const q = b.queue("jobs", { maxPriority: 10 });
      b.producerTo("batch", q, { rate: 3, priority: 1 });
      b.producerTo("urgent", q, { rate: 0.5, priority: 9 });
      b.consumer("worker", q, { processingMs: 800, prefetch: 1 });
      return b.done();
    },
  },
  {
    id: "ttl-expiry", area: "queues", requires: [],
    title: { en: "Message TTL and expiry", de: "Message TTL und Ablauf" },
    summary: { en: "Nobody consumes: after 5 s messages expire and are dead-lettered.", de: "Niemand konsumiert: nach 5 s laufen Nachrichten ab und werden weitergeleitet." },
    watch: { en: "Switch the consumer on in the inspector and expiries stop.", de: "Schalte den Consumer im Inspector ein und es läuft nichts mehr ab." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Message TTL");
      const dlx = b.exchange("expired", "fanout");
      const q = b.queue("notifications", { messageTtl: 5000, deadLetterExchange: dlx });
      const dead = b.queue("expired.q");
      b.bind(dlx, dead);
      b.producerTo("notifier", q, { rate: 1 });
      b.consumer("mobile-push", q, { processingMs: 300, active: false });
      return b.done();
    },
  },
  {
    id: "prefetch", area: "queues", requires: [],
    title: { en: "Prefetch: fair vs. greedy", de: "Prefetch: fair vs. gierig" },
    summary: { en: "Same fast and slow consumers, once with prefetch 1, once with prefetch 50.", de: "Gleiche schnelle und langsame Consumer, einmal mit Prefetch 1, einmal mit Prefetch 50." },
    watch: { en: "With prefetch 50 the slow consumer hoards unacknowledged messages.", de: "Mit Prefetch 50 hortet der langsame Consumer unbestätigte Nachrichten." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Prefetch");
      const x = b.exchange("images", "fanout");
      const fair = b.queue("resize.prefetch-1");
      const greedy = b.queue("resize.prefetch-50");
      b.bind(x, fair);
      b.bind(x, greedy);
      b.producer("uploads", x, { rate: 4 });
      b.consumer("fast-1", fair, { prefetch: 1, processingMs: 150 });
      b.consumer("slow-1", fair, { prefetch: 1, processingMs: 1500 });
      b.consumer("fast-50", greedy, { prefetch: 50, processingMs: 150 });
      b.consumer("slow-50", greedy, { prefetch: 50, processingMs: 1500 });
      return b.done();
    },
  },
  {
    id: "auto-ack", area: "queues", requires: [],
    title: { en: "Auto-ack risk", de: "Risiko Auto-Ack" },
    summary: { en: "An auto-ack consumer receives everything at once and buffers it in the client.", de: "Ein Auto-Ack-Consumer bekommt alles sofort und puffert es im Client." },
    watch: { en: "The queue stays empty while the client buffer grows; stopping the consumer loses the buffer.", de: "Die Queue bleibt leer, der Client-Puffer wächst; stoppt der Consumer, ist der Puffer verloren." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Auto-ack");
      const q = b.queue("events");
      b.producerTo("tracker", q, { rate: 5 });
      b.consumer("analytics", q, { autoAck: true, processingMs: 400 });
      return b.done();
    },
  },
  {
    id: "exchange-to-exchange", area: "queues", requires: [],
    title: { en: "Exchange-to-exchange bindings", de: "Exchange-to-Exchange-Bindings" },
    summary: { en: "A global topic exchange forwards to a regional exchange and an audit fanout.", de: "Ein globaler Topic Exchange leitet an einen regionalen Exchange und einen Audit-Fanout weiter." },
    watch: { en: "Messages pass through several exchanges before they reach a queue.", de: "Nachrichten laufen durch mehrere Exchanges, bevor sie eine Queue erreichen." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Exchange-to-exchange");
      const global = b.exchange("global", "topic");
      const eu = b.exchange("region.eu", "topic");
      const audit = b.exchange("audit", "fanout");
      const euOrders = b.queue("eu.orders");
      const auditQ = b.queue("audit.log");
      b.bind(global, eu, "eu.#");
      b.bind(global, audit, "#");
      b.bind(eu, euOrders, "eu.orders.*");
      b.bind(audit, auditQ);
      b.producer("gateway", global, { rate: 2, routingKeys: ["eu.orders.new", "us.orders.new", "eu.users.new"] });
      b.consumer("eu-orders", euOrders, { processingMs: 300 });
      b.consumer("auditor", auditQ, { processingMs: 200 });
      return b.done();
    },
  },
  {
    id: "mandatory", area: "queues", requires: [],
    title: { en: "Mandatory flag and publisher confirms", de: "Mandatory-Flag und Publisher Confirms" },
    summary: { en: "Unroutable mandatory messages are returned to the publisher.", de: "Nicht routbare Mandatory-Nachrichten gehen an den Publisher zurück." },
    watch: { en: "Key crypto has no binding: the trace shows returned messages.", de: "Der Key crypto hat kein Binding: der Trace zeigt zurückgegebene Nachrichten." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Mandatory");
      const x = b.exchange("payments", "direct");
      const card = b.queue("payments.card");
      const invoice = b.queue("payments.invoice");
      b.bind(x, card, "card");
      b.bind(x, invoice, "invoice");
      b.producer("checkout", x, { rate: 1.5, routingKeys: ["card", "invoice", "crypto"], mandatory: true, confirms: true });
      b.consumer("psp", card, { processingMs: 300 });
      b.consumer("accounting", invoice, { processingMs: 300 });
      return b.done();
    },
  },

  // ------------------------------------------------------------ streaming
  {
    id: "stream-replay", area: "streams", requires: ["queue.stream"], plannedFor: 3,
    title: { en: "Stream with replay", de: "Stream mit Replay" },
    summary: { en: "An append-only log; consumers start at first, last, next or an offset.", de: "Ein Append-only-Log; Consumer starten bei first, last, next oder einem Offset." },
    watch: { en: "Several consumers read the same messages at their own pace.", de: "Mehrere Consumer lesen dieselben Nachrichten im eigenen Tempo." },
  },
  {
    id: "stream-retention", area: "streams", requires: ["queue.stream"], plannedFor: 3,
    title: { en: "Stream retention", de: "Stream-Retention" },
    summary: { en: "Segments are removed by x-max-age and x-max-length-bytes.", de: "Segmente werden über x-max-age und x-max-length-bytes entfernt." },
    watch: { en: "The retention boundary moves; old offsets are gone.", de: "Die Retention-Grenze wandert; alte Offsets sind weg." },
  },
  {
    id: "super-stream", area: "streams", requires: ["stream.superStream", "stream.singleActiveConsumer"], plannedFor: 3,
    title: { en: "Super stream with partitions", de: "Super Stream mit Partitionen" },
    summary: { en: "Three partitions, hash routing, single active consumer per partition.", de: "Drei Partitionen, Hash-Routing, Single Active Consumer pro Partition." },
    watch: { en: "Messages with the same key stay in order on one partition.", de: "Nachrichten mit gleichem Key bleiben auf einer Partition in Reihenfolge." },
  },
  {
    id: "stream-filter", area: "streams", requires: ["stream.filter.bloom"], plannedFor: 3,
    title: { en: "Stream filtering", de: "Stream-Filter" },
    summary: { en: "Bloom filter on x-stream-filter-value skips chunks on the broker side.", de: "Bloom-Filter auf x-stream-filter-value überspringt Chunks schon im Broker." },
    watch: { en: "The consumer reads fewer chunks; false positives are filtered in the client.", de: "Der Consumer liest weniger Chunks; False Positives filtert der Client." },
  },

  // ------------------------------------------------------------ cluster
  {
    id: "quorum-failover", area: "cluster", requires: ["queue.quorum"], plannedFor: 5,
    title: { en: "Quorum queue failover", de: "Quorum-Queue-Failover" },
    summary: { en: "A quorum queue on three nodes; stop the leader node.", de: "Eine Quorum Queue auf drei Nodes; stoppe den Leader-Node." },
    watch: { en: "A follower wins the election (new Raft term); publishing continues.", de: "Ein Follower gewinnt die Wahl (neuer Raft-Term); Publishing läuft weiter." },
  },
  {
    id: "network-partition", area: "cluster", requires: ["queue.quorum"], plannedFor: 5,
    title: { en: "Network partition", de: "Netzwerkpartition" },
    summary: { en: "Split a three-node cluster 2:1 and compare the minority and majority side.", de: "Teile einen Cluster mit drei Nodes 2:1 und vergleiche Minderheit und Mehrheit." },
    watch: { en: "Only the majority keeps the quorum queue available.", de: "Nur die Mehrheit hält die Quorum Queue verfügbar." },
  },
];

export function catalogText(text: Localized, lang: "en" | "de" | "es" | "it" | "fr" | "nl"): string {
  return lang === "en" ? text.en : (text[lang] ?? text.en);
}
