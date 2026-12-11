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

  {
    id: "consumer-priority", area: "queues", requires: [],
    title: { en: "Consumer priority", de: "Consumer-Priorität" },
    summary: { en: "Two consumers on one queue; the one with x-priority 10 gets messages first.", de: "Zwei Consumer an einer Queue; der mit x-priority 10 bekommt zuerst Nachrichten." },
    watch: { en: "The low-priority consumer only works while the high-priority one is at its prefetch limit.", de: "Der niedrig priorisierte Consumer arbeitet nur, solange der hohe sein Prefetch-Limit erreicht hat." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Consumer priority");
      const q = b.queue("jobs");
      b.producerTo("scheduler", q, { pattern: "burst", burstSize: 12, burstIntervalMs: 6000 });
      b.consumer("primary", q, { priority: 10, prefetch: 2, processingMs: 500 });
      b.consumer("overflow", q, { priority: 0, prefetch: 2, processingMs: 500 });
      return b.done();
    },
  },
  {
    id: "single-active-consumer", area: "queues", requires: ["consumer.singleActive"],
    title: { en: "Single active consumer", de: "Single Active Consumer" },
    summary: { en: "Two consumers, but only one receives; the other is a hot standby.", de: "Zwei Consumer, aber nur einer empfängt; der andere ist Hot Standby." },
    watch: { en: "Stop the active consumer: the standby takes over and the order is kept.", de: "Stoppe den aktiven Consumer: der Standby übernimmt, die Reihenfolge bleibt erhalten." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Single active consumer");
      const q = b.queue("orders.sequenced", { singleActiveConsumer: true });
      b.producerTo("order-service", q, { rate: 2 });
      b.consumer("instance-a", q, { prefetch: 5, processingMs: 300 });
      b.consumer("instance-b", q, { prefetch: 5, processingMs: 300 });
      return b.done();
    },
  },
  {
    id: "quorum-poison", area: "queues", requires: ["queue.quorum"],
    title: { en: "Poison messages (quorum queue)", de: "Giftnachrichten (Quorum Queue)" },
    summary: { en: "A quorum queue with delivery limit 3 parks messages that keep failing.", de: "Eine Quorum Queue mit Delivery Limit 3 parkt Nachrichten, die immer wieder scheitern." },
    watch: { en: "Messages with delivery count 3 that fail again go to the parking lot (reason delivery_limit).", de: "Nachrichten mit Delivery Count 3, die erneut scheitern, landen im Parking Lot (Grund delivery_limit)." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Poison messages");
      const dlx = b.exchange("parking", "fanout");
      const parked = b.queue("orders.parking-lot");
      b.bind(dlx, parked);
      const q = b.queue("orders", { type: "quorum", deliveryLimit: 3, deadLetterExchange: dlx });
      b.producerTo("shop", q, { rate: 2 });
      b.consumer("fulfilment", q, { prefetch: 5, processingMs: 300, failureRate: 0.4, onFailure: "reject-requeue" });
      return b.done();
    },
  },
  {
    id: "classic-vs-quorum", area: "queues", requires: ["queue.quorum"],
    title: { en: "Classic vs. quorum queue", de: "Classic vs. Quorum Queue" },
    summary: { en: "The same failing consumer behind a classic and a quorum queue.", de: "Derselbe scheiternde Consumer hinter einer Classic und einer Quorum Queue." },
    watch: { en: "The classic queue redelivers forever; the quorum queue parks poison messages after the delivery limit.", de: "Die Classic Queue stellt endlos neu zu; die Quorum Queue parkt Giftnachrichten nach dem Delivery Limit." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Classic vs. quorum");
      const x = b.exchange("events", "fanout");
      const dlx = b.exchange("events.dlx", "fanout");
      const parked = b.queue("events.parked");
      b.bind(dlx, parked);
      const classic = b.queue("events.classic", { deadLetterExchange: dlx });
      const quorum = b.queue("events.quorum", { type: "quorum", deliveryLimit: 5, deadLetterExchange: dlx });
      b.bind(x, classic);
      b.bind(x, quorum);
      b.producer("emitter", x, { rate: 1, priority: null });
      b.consumer("classic-worker", classic, { prefetch: 5, processingMs: 250, failureRate: 0.5, onFailure: "reject-requeue" });
      b.consumer("quorum-worker", quorum, { prefetch: 5, processingMs: 250, failureRate: 0.5, onFailure: "reject-requeue" });
      return b.done();
    },
  },
  {
    id: "quorum-priority", area: "queues", requires: ["qq.priority"],
    title: { en: "Quorum queue priorities", de: "Prioritäten in Quorum Queues" },
    summary: { en: "Urgent and normal messages in one quorum queue, no x-max-priority needed.", de: "Dringende und normale Nachrichten in einer Quorum Queue, ohne x-max-priority." },
    watch: { en: "4.0–4.2: high and normal share 2:1. From 4.3: 32 strict levels, urgent always first.", de: "4.0–4.2: hoch und normal teilen sich 2:1. Ab 4.3: 32 strikte Stufen, dringend immer zuerst." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Quorum priorities");
      const q = b.queue("tickets", { type: "quorum" });
      b.producerTo("normal-tickets", q, { rate: 3, priority: 1 });
      b.producerTo("urgent-tickets", q, { rate: 1, priority: 8 });
      b.consumer("support", q, { prefetch: 1, processingMs: 400 });
      return b.done();
    },
  },
  {
    id: "quorum-delayed-retry", area: "queues", requires: ["qq.delayedRetry"],
    title: { en: "Delayed retry (quorum queue)", de: "Verzögerte Wiederholung (Quorum Queue)" },
    summary: { en: "Rejected messages come back after 1 s, 2 s, 3 s … (capped at 5 s).", de: "Abgelehnte Nachrichten kommen nach 1 s, 2 s, 3 s … zurück (höchstens 5 s)." },
    watch: { en: "The delayed counter on the queue; the trace shows when each message is held back.", de: "Der Zähler „verzögert“ an der Queue; der Trace zeigt, bis wann jede Nachricht zurückgehalten wird." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Delayed retry");
      const dlx = b.exchange("payments.dlx", "fanout");
      const parked = b.queue("payments.failed");
      b.bind(dlx, parked);
      const q = b.queue("payments", {
        type: "quorum", deliveryLimit: 4, deadLetterExchange: dlx, delayedRetry: { type: "failed", min: 1000, max: 5000 },
      });
      b.producerTo("gateway", q, { rate: 1 });
      b.consumer("psp-client", q, { prefetch: 5, processingMs: 200, failureRate: 0.6, onFailure: "reject-requeue" });
      return b.done();
    },
  },

  // ------------------------------------------------------------ streaming
  {
    id: "stream-replay", area: "streams", requires: ["queue.stream"],
    title: { en: "Stream with replay", de: "Stream mit Replay" },
    summary: { en: "An append-only log; consumers start at next, first or an absolute offset.", de: "Ein Append-only-Log; Consumer starten bei next, first oder einem absoluten Offset." },
    watch: { en: "Acks do not remove anything. Start the stopped replay consumer: it reads the whole log from offset 0.", de: "Acks entfernen nichts. Starte den gestoppten Replay-Consumer: Er liest das ganze Log ab Offset 0." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Stream with replay");
      const st = b.queue("events", { type: "stream" });
      b.producerTo("event-source", st, { rate: 2 });
      b.consumer("live-dashboard", st, { prefetch: 20, processingMs: 100, offset: "next" });
      b.consumer("audit-from-10", st, { prefetch: 20, processingMs: 100, offset: "offset", offsetValue: 10 });
      b.consumer("replay", st, { prefetch: 20, processingMs: 50, offset: "first", active: false });
      return b.done();
    },
  },
  {
    id: "stream-retention", area: "streams", requires: ["queue.stream"],
    title: { en: "Stream retention", de: "Stream-Retention" },
    summary: { en: "x-max-length-bytes 20 kB with 5 kB segments: old segments are removed as a whole.", de: "x-max-length-bytes 20 kB mit 5-kB-Segmenten: Alte Segmente werden als Ganzes entfernt." },
    watch: { en: "The retention boundary (first offset) jumps by a segment; the slow reader skips what was removed.", de: "Die Retention-Grenze (erster Offset) springt um ein Segment; der langsame Leser überspringt, was entfernt wurde." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Stream retention");
      const st = b.queue("metrics", { type: "stream", maxLengthBytes: 20_000, maxSegmentSizeBytes: 5_000 });
      b.producerTo("sensor", st, { rate: 5, bodySize: 500 });
      b.consumer("slow-reader", st, { prefetch: 1, processingMs: 800, offset: "first" });
      return b.done();
    },
  },
  {
    id: "super-stream", area: "streams", requires: ["stream.superStream", "stream.singleActiveConsumer"],
    title: { en: "Super stream with partitions", de: "Super Stream mit Partitionen" },
    summary: { en: "Three partitions, hash routing, two consumers of the group billing with single active consumer.", de: "Drei Partitionen, Hash-Routing, zwei Consumer der Gruppe billing mit Single Active Consumer." },
    watch: { en: "Each customer key always lands on the same partition; the partitions are shared between the two instances. Stop one: the other takes over at the stored offset.", de: "Jeder Kunden-Key landet immer auf derselben Partition; die Partitionen teilen sich die beiden Instanzen. Stoppe eine: Die andere übernimmt beim gespeicherten Offset." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Super stream");
      const ss = b.queue("invoices", { type: "super-stream", partitions: ["0", "1", "2"] });
      b.producer("billing-api", ss, { rate: 3, routingKeys: ["customer-1", "customer-2", "customer-3", "customer-4", "customer-5", "customer-6"] });
      const sac = { prefetch: 10, processingMs: 200, offset: "first", group: "billing", singleActive: true, trackOffsets: true } as const;
      b.consumer("billing-1", ss, sac);
      b.consumer("billing-2", ss, sac);
      return b.done();
    },
  },
  {
    id: "stream-filter", area: "streams", requires: ["stream.filter.bloom"],
    title: { en: "Stream filtering", de: "Stream-Filter" },
    summary: { en: "Messages carry a filter value (emea or amer); one consumer only wants amer.", de: "Nachrichten tragen einen Filterwert (emea oder amer); ein Consumer will nur amer." },
    watch: { en: "The broker skips chunks without amer (trace: chunks skipped). Chunks that contain amer are delivered whole; the client drops the emea messages in them.", de: "Der Broker überspringt Chunks ohne amer (Trace: Chunks übersprungen). Chunks mit amer kommen ganz an; die emea-Nachrichten darin verwirft der Client." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Stream filtering");
      const st = b.queue("orders", { type: "stream" });
      b.producerTo("emea-shop", st, { rate: 8, filterValues: ["emea"] });
      b.producerTo("amer-shop", st, { pattern: "burst", burstSize: 5, burstIntervalMs: 4000, filterValues: ["amer"] });
      b.consumer("amer-analytics", st, { prefetch: 50, processingMs: 20, offset: "first", filters: ["amer"] });
      b.consumer("all-orders", st, { prefetch: 50, processingMs: 20, offset: "first" });
      return b.done();
    },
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
