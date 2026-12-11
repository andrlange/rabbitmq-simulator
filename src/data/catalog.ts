/**
 * Demo catalog: ready-made scenarios to load with one click.
 * English is required; other locales fall back to English when missing.
 */
import { DIRECT_REPLY_TO } from "../engine/broker";
import { ScenarioBuilder } from "../engine/builder";
import type { FeatureId } from "../engine/features";
import type { Scenario } from "../engine/scenario";
import type { Version } from "../engine/version";

export type Localized = { en: string } & Partial<Record<"de" | "es" | "it" | "fr" | "nl", string>>;
export type CatalogArea = "queues" | "streams" | "integration" | "cluster";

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

  {
    id: "rpc", area: "queues", requires: ["amqp.directReplyTo"],
    title: { en: "RPC with direct reply-to", de: "RPC mit Direct Reply-to" },
    summary: {
      en: "A client sends requests with reply_to amq.rabbitmq.reply-to; a server answers each one on the default exchange.",
      de: "Ein Client sendet Anfragen mit reply_to amq.rabbitmq.reply-to; ein Server beantwortet jede über den Default Exchange.",
    },
    watch: {
      en: "Replies reach the client without any reply queue. The client's inspector shows replies and the round trip time.",
      de: "Antworten erreichen den Client ganz ohne Reply-Queue. Der Inspector des Clients zeigt Antworten und Antwortzeit.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "RPC with direct reply-to");
      const q = b.queue("rpc.requests");
      b.producerTo("rpc-client", q, { rate: 2, replyTo: DIRECT_REPLY_TO, persistent: false });
      b.consumer("rpc-server", q, { reply: true, prefetch: 1, processingMs: 250 });
      return b.done();
    },
  },

  {
    id: "quorum-deferred", area: "queues", requires: ["qq.deferredMessages"],
    title: { en: "Deferred messages (quorum queue)", de: "Deferred Messages (Quorum Queue)" },
    summary: {
      en: "Two AMQP 1.0 workers set some payments aside under a token: one claims them after 2 s, the other never does.",
      de: "Zwei AMQP-1.0-Worker legen manche Zahlungen unter einem Token zurück: Einer holt sie nach 2 s ab, der andere nie.",
    },
    watch: {
      en: "Claimed messages are delivered ahead of the backlog. Messages nobody claims become available to every consumer at their 6 s deadline.",
      de: "Abgeholte Nachrichten werden vor dem Rückstau zugestellt. Nachrichten, die niemand abholt, werden zur Deadline nach 6 s wieder für alle Consumer verfügbar.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Deferred messages");
      const q = b.queue("payments", { type: "quorum" });
      b.producerTo("checkout", q, { rate: 3 });
      const common = { protocol: "amqp10" as const, onFailure: "defer" as const, failureRate: 0.3, deferMs: 6000, prefetch: 2, processingMs: 300 };
      b.consumer("claiming-worker", q, { ...common, claimAfterMs: 2000 });
      b.consumer("forgetful-worker", q, { ...common, claimAfterMs: null });
      return b.done();
    },
  },
  {
    id: "temporary-queues", area: "queues", requires: ["queue.exclusive", "queue.autoDelete", "queue.expires"],
    title: { en: "Temporary queues", de: "Temporäre Queues" },
    summary: {
      en: "Each subscriber of a fanout exchange declares its own server-named, exclusive, auto-delete queue; a third queue expires when unused.",
      de: "Jeder Subscriber eines Fanout Exchange deklariert seine eigene servergenannte, exklusive Auto-delete-Queue; eine dritte Queue verfällt, wenn sie ungenutzt bleibt.",
    },
    watch: {
      en: "Stop a subscriber: its queue disappears with its messages. Start it again: it declares a new queue. The late-joiner queue is deleted after 8 s without a consumer.",
      de: "Stoppe einen Subscriber: Seine Queue verschwindet mit ihren Nachrichten. Starte ihn wieder: Er deklariert eine neue Queue. Die Queue late-joiner wird nach 8 s ohne Consumer gelöscht.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Temporary queues");
      const x = b.exchange("news", "fanout");
      b.producer("newsroom", x, { rate: 2, persistent: false });
      for (const name of ["reader-a", "reader-b"]) {
        const q = b.queue("", { durable: false, exclusive: true, autoDelete: true });
        b.bind(x, q);
        b.consumer(name, q, { processingMs: 100 });
      }
      const late = b.queue("late-joiner", { durable: false, expires: 8000 });
      b.bind(x, late);
      b.consumer("late-reader", late, { active: false, processingMs: 100 });
      return b.done();
    },
  },
  {
    id: "transactions", area: "queues", requires: ["amqp.transactions"],
    title: { en: "Transactions", de: "Transaktionen" },
    summary: {
      en: "A producer publishes in transactions of five messages; one in five transactions is rolled back.",
      de: "Ein Producer publiziert in Transaktionen zu je fünf Nachrichten; jede fünfte Transaktion wird zurückgerollt.",
    },
    watch: {
      en: "Messages reach the queue in groups of five at tx.commit; rolled back messages never arrive. Compare with publisher confirms, the faster way to publish safely.",
      de: "Nachrichten erreichen die Queue in Fünfergruppen beim tx.commit; zurückgerollte kommen nie an. Vergleiche mit Publisher Confirms, dem schnelleren Weg zum sicheren Publizieren.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Transactions");
      const q = b.queue("ledger");
      b.producerTo("bookkeeper", q, { rate: 5, txSize: 5, txRollback: 0.2 });
      b.consumer("auditor", q, { processingMs: 150 });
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
  {
    id: "stream-sql-filter", area: "streams", requires: ["stream.filter.sql"],
    title: { en: "SQL filter on a stream", de: "SQL-Filter auf einem Stream" },
    summary: {
      en: "Two shops append orders with region and amount; AMQP 1.0 consumers filter on the broker with an SQL and a property filter expression.",
      de: "Zwei Shops hängen Bestellungen mit Region und Betrag an; AMQP-1.0-Consumer filtern auf dem Broker mit einem SQL- und einem Property-Filterausdruck.",
    },
    watch: {
      en: "Unlike the Bloom filter, the broker sends only matching messages: compare delivered and filtered on the broker in each consumer's inspector.",
      de: "Anders als beim Bloom-Filter schickt der Broker nur passende Nachrichten: Vergleiche zugestellt und auf dem Broker gefiltert im Inspector jedes Consumers.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "SQL filter on a stream");
      const st = b.queue("orders", { type: "stream", maxAge: "1D" });
      b.producerTo("emea-shop", st, { rate: 4, headers: { region: "emea", amount: 80 }, protocol: "amqp10" });
      b.producerTo("amer-shop", st, { rate: 2, headers: { region: "amer", amount: 400 }, protocol: "amqp10" });
      const common = { protocol: "amqp10" as const, prefetch: 20, processingMs: 20, offset: "first" as const };
      b.consumer("big-orders", st, { ...common, amqpFilter: "sql", sqlFilter: "amount >= 100 AND region IN ('amer', 'apac')" });
      b.consumer("emea-only", st, { ...common, amqpFilter: "property", propertyFilter: { region: "emea" } });
      return b.done();
    },
  },

  // ------------------------------------------------------- protocols and plugins
  {
    id: "consistent-hash", area: "integration", requires: ["plugin.consistentHash"],
    title: { en: "Consistent hash exchange", de: "Consistent Hash Exchange" },
    summary: { en: "Orders of eight customers spread over three queues with weights 10, 10 and 20.", de: "Bestellungen von acht Kunden verteilt auf drei Queues mit den Gewichten 10, 10 und 20." },
    watch: { en: "Each customer always lands in the same queue, so its orders stay in order. The queue with weight 20 gets about half.", de: "Jeder Kunde landet immer in derselben Queue, seine Bestellungen bleiben also in Reihenfolge. Die Queue mit Gewicht 20 bekommt etwa die Hälfte." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Consistent hash exchange");
      const x = b.exchange("orders", "x-consistent-hash");
      for (const [name, weight] of [["orders.a", "10"], ["orders.b", "10"], ["orders.c", "20"]] as const) {
        const q = b.queue(name);
        b.bind(x, q, weight);
        b.consumer(`${name.slice(-1)}-worker`, q, { processingMs: 150 });
      }
      b.producer("shop", x, { rate: 6, routingKeys: Array.from({ length: 8 }, (_, i) => `customer-${i + 1}`) });
      return b.done();
    },
  },
  {
    id: "delayed-exchange", area: "integration", requires: ["plugin.delayedMessage"],
    title: { en: "Delayed message exchange", de: "Delayed Message Exchange" },
    summary: { en: "Reminders wait 5 s in the exchange (x-delay) before they are routed like a direct exchange.", de: "Erinnerungen warten 5 s im Exchange (x-delay), bevor sie wie bei einem Direct Exchange geroutet werden." },
    watch: { en: "The exchange shows held messages; the queue stays empty for 5 s. From 4.3 the plugin is archived: compare with the quorum queue delayed messages demo.", de: "Der Exchange zeigt gehaltene Nachrichten; die Queue bleibt 5 s leer. Ab 4.3 ist das Plugin archiviert: Vergleiche mit den Delayed Messages der Quorum Queue." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Delayed message exchange");
      const x = b.exchange("reminders", "x-delayed-message", { delayedType: "direct" });
      const q = b.queue("reminders.email");
      b.bind(x, q, "email");
      b.producer("scheduler", x, { rate: 1, routingKeys: ["email"], delayMs: 5000 });
      b.consumer("mailer", q, { processingMs: 200 });
      return b.done();
    },
  },
  {
    id: "mqtt-iot", area: "integration", requires: [],
    title: { en: "MQTT sensors", de: "MQTT-Sensoren" },
    summary: { en: "Two MQTT sensors publish to amq.topic; a dashboard subscribes to home/+/temp with QoS 1, an alarm to home/garage/# with QoS 0.", de: "Zwei MQTT-Sensoren publizieren an amq.topic; ein Dashboard abonniert home/+/temp mit QoS 1, ein Alarm home/garage/# mit QoS 0." },
    watch: { en: "The trace shows the subscription queues the plugin creates and how / becomes . in routing keys. QoS 0 messages are not acknowledged.", de: "Der Trace zeigt die Subscription-Queues, die das Plugin anlegt, und wie aus / im Routing Key ein . wird. QoS-0-Nachrichten werden nicht bestätigt." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "MQTT sensors");
      const x = b.exchange("amq.topic", "topic");
      b.producer("kitchen-sensor", x, { protocol: "mqtt311", rate: 1, routingKeys: ["home/kitchen/temp"] });
      b.producer("garage-sensor", x, { protocol: "mqtt311", rate: 1, routingKeys: ["home/garage/temp", "home/garage/door"], mqttQos: 0 });
      b.consumer("dashboard", null, { protocol: "mqtt311", subscribeTo: x, topicFilters: ["home/+/temp"], mqttQos: 1, processingMs: 100 });
      b.consumer("garage-alarm", null, { protocol: "mqtt311", subscribeTo: x, topicFilters: ["home/garage/#"], mqttQos: 0, processingMs: 50 });
      return b.done();
    },
  },
  {
    id: "amqp10-outcomes", area: "integration", requires: ["protocol.amqp10.core", "queue.quorum"],
    title: { en: "AMQP 1.0 outcomes", de: "AMQP-1.0-Outcomes" },
    summary: { en: "Two AMQP 1.0 workers on a quorum queue with delivery limit 3; one releases failed messages, the other settles them as modified.", de: "Zwei AMQP-1.0-Worker an einer Quorum Queue mit Delivery Limit 3; einer gibt fehlgeschlagene Nachrichten mit released zurück, der andere mit modified." },
    watch: { en: "released does not count towards the delivery limit, modified does: only the modified messages end up in the dead-letter queue.", de: "released zählt nicht zum Delivery Limit, modified schon: Nur die modified-Nachrichten landen in der Dead-Letter-Queue." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "AMQP 1.0 outcomes");
      const dlx = b.exchange("jobs.dlx", "fanout");
      const dlq = b.queue("jobs.failed");
      b.bind(dlx, dlq);
      const q = b.queue("jobs", { type: "quorum", deliveryLimit: 3, deadLetterExchange: dlx });
      b.producerTo("app", q, { protocol: "amqp10", rate: 2 });
      b.consumer("releasing-worker", q, { protocol: "amqp10", failureRate: 0.4, onFailure: "released", processingMs: 300 });
      b.consumer("modifying-worker", q, { protocol: "amqp10", failureRate: 0.4, onFailure: "modified", processingMs: 300 });
      return b.done();
    },
  },
  {
    id: "memory-alarm", area: "integration", requires: [],
    title: { en: "Memory alarm and flow control", de: "Memory Alarm und Flow Control" },
    summary: { en: "A fast producer, a slow consumer and a memory budget of 20 kB.", de: "Ein schneller Producer, ein langsamer Consumer und ein Memory-Budget von 20 kB." },
    watch: { en: "When the queue holds 20 kB the alarm fires and the producer is blocked (connection.blocked). The consumer drains the queue, the alarm clears and publishing resumes.", de: "Hält die Queue 20 kB, löst der Alarm aus und der Producer wird blockiert (connection.blocked). Der Consumer leert die Queue, der Alarm endet und das Publishing geht weiter." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Memory alarm");
      const q = b.queue("uploads");
      b.producerTo("uploader", q, { rate: 8, bodySize: 1000 });
      b.consumer("processor", q, { prefetch: 1, processingMs: 250 });
      const s = b.done();
      s.broker.memoryLimit = 20_000;
      return s;
    },
  },
  {
    id: "recent-history", area: "integration", requires: ["plugin.recentHistory", "queue.exclusive"],
    title: { en: "Recent history exchange", de: "Recent History Exchange" },
    summary: {
      en: "A chat room on a recent history exchange that keeps the last 10 messages; a late listener joins with a temporary queue.",
      de: "Ein Chatraum auf einem Recent History Exchange, der die letzten 10 Nachrichten behält; ein später Zuhörer kommt mit einer temporären Queue dazu.",
    },
    watch: {
      en: "Start the late listener: its queue is declared and bound, and the exchange hands it the last 10 messages at once.",
      de: "Starte den späten Zuhörer: Seine Queue wird deklariert und gebunden, und der Exchange übergibt ihr sofort die letzten 10 Nachrichten.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Recent history exchange");
      const x = b.exchange("chat.room", "x-recent-history", { historyLength: 10 });
      b.producer("speaker", x, { rate: 1, persistent: false });
      for (const [name, active] of [["listener", true], ["late-listener", false]] as const) {
        const q = b.queue("", { durable: false, exclusive: true, autoDelete: true });
        b.bind(x, q);
        b.consumer(name, q, { active, processingMs: 50 });
      }
      return b.done();
    },
  },
  {
    id: "event-exchange", area: "integration", requires: ["plugin.eventExchange"],
    title: { en: "Event exchange", de: "Event Exchange" },
    summary: { en: "The event exchange plugin reports consumers and queues; an audit queue listens on amq.rabbitmq.event.", de: "Das Event-Exchange-Plugin meldet Consumer und Queues; eine Audit-Queue hört auf amq.rabbitmq.event." },
    watch: { en: "Start and stop the worker: consumer.created and consumer.deleted arrive in the audit queue.", de: "Starte und stoppe den Worker: consumer.created und consumer.deleted kommen in der Audit-Queue an." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Event exchange");
      const ev = b.exchange("amq.rabbitmq.event", "topic");
      const audit = b.queue("audit");
      b.bind(ev, audit, "consumer.#");
      b.bind(ev, audit, "queue.#");
      const q = b.queue("work");
      b.producerTo("app", q, { rate: 1 });
      b.consumer("worker", q, { processingMs: 300 });
      const s = b.done();
      s.broker.eventExchange = true;
      return s;
    },
  },
  {
    id: "shovel", area: "integration", requires: ["plugin.shovel"],
    title: { en: "Shovel: move a backlog", de: "Shovel: Rückstand verschieben" },
    summary: { en: "A legacy queue without consumers; a shovel moves its messages to the new exchange and stops after 20.", de: "Eine Legacy-Queue ohne Consumer; eine Shovel verschiebt ihre Nachrichten zum neuen Exchange und stoppt nach 20." },
    watch: { en: "Moved messages carry the x-shovelled header. After 20 the shovel finishes and the legacy queue grows again.", de: "Verschobene Nachrichten tragen den Header x-shovelled. Nach 20 ist die Shovel fertig und die Legacy-Queue wächst wieder." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Shovel");
      const old = b.queue("orders.legacy");
      const x = b.exchange("orders.v2", "fanout");
      const q = b.queue("orders.v2.billing");
      b.bind(x, q);
      b.producerTo("old-shop", old, { rate: 3 });
      b.consumer("billing", q, { processingMs: 200 });
      b.link("shovel", old, x, { name: "migrate-orders", deleteAfter: 20, latencyMs: 50 });
      return b.done();
    },
  },
  {
    id: "federation", area: "integration", requires: ["plugin.federation"],
    title: { en: "Exchange federation", de: "Exchange-Federation" },
    summary: { en: "Orders published in the EU are federated to the US exchange; only the keys bound there cross over.", de: "In der EU publizierte Bestellungen werden an den US-Exchange föderiert; nur die dort gebundenen Keys gehen hinüber." },
    watch: { en: "order.created reaches the US billing queue with an x-received-from header; order.audit stays in the EU because nobody in the US binds it.", de: "order.created erreicht die US-Billing-Queue mit dem Header x-received-from; order.audit bleibt in der EU, weil in den USA niemand es bindet." },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Exchange federation");
      const eu = b.exchange("orders.eu", "topic");
      const us = b.exchange("orders.us", "topic");
      const euAudit = b.queue("eu.audit");
      b.bind(eu, euAudit, "order.#");
      b.consumer("eu-auditor", euAudit, { processingMs: 100 });
      const usBilling = b.queue("us.billing");
      b.bind(us, usBilling, "order.created");
      b.producer("eu-shop", eu, { rate: 2, routingKeys: ["order.created", "order.audit"] });
      b.consumer("us-billing", usBilling, { processingMs: 200 });
      b.link("federation-exchange", eu, us, { name: "eu-upstream", latencyMs: 80 });
      return b.done();
    },
  },

  // ------------------------------------------------------------ cluster
  {
    id: "quorum-failover", area: "cluster", requires: ["queue.quorum"],
    title: { en: "Quorum queue failover", de: "Quorum-Queue-Failover" },
    summary: {
      en: "A quorum queue on three nodes. At 6 s the leader's node stops, at 16 s it comes back.",
      de: "Eine Quorum Queue auf drei Nodes. Bei 6 s stoppt der Node des Leaders, bei 16 s kommt er zurück.",
    },
    watch: {
      en: "During the election publishes are nacked; then a follower leads with a higher term and no committed message is lost. Open the cluster view.",
      de: "Während der Wahl werden Publishes genackt; dann führt ein Follower mit höherem Term, und keine bestätigte Nachricht geht verloren. Öffne die Cluster-Ansicht.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Quorum queue failover");
      const [n1, n2, n3] = b.cluster(["eu-a", "eu-b", "eu-c"], { events: [{ at: 6000, action: "stop", node: "n1" }, { at: 16000, action: "start", node: "n1" }] });
      const q = b.queue("orders", { type: "quorum", node: n1 ?? null });
      b.producerTo("shop", q, { rate: 4, node: n2 ?? null });
      b.consumer("billing", q, { processingMs: 150, node: n3 ?? null });
      return b.done();
    },
  },
  {
    id: "network-partition", area: "cluster", requires: ["queue.quorum"],
    title: { en: "Network partition", de: "Netzwerkpartition" },
    summary: {
      en: "rabbit-1 is cut off from the other two nodes at 5 s; the network heals at 15 s. A producer on each side.",
      de: "rabbit-1 wird bei 5 s von den anderen zwei Nodes getrennt; bei 15 s heilt das Netz. Auf jeder Seite ein Producer.",
    },
    watch: {
      en: "The majority elects a new leader and keeps working; the minority's publishes fail. Up to 4.2 try pause_minority, autoheal and ignore; from 4.3 Khepri needs no strategy.",
      de: "Die Mehrheit wählt einen neuen Leader und arbeitet weiter; die Publishes der Minderheit scheitern. Bis 4.2 pause_minority, autoheal und ignore ausprobieren; ab 4.3 braucht Khepri keine Strategie.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Network partition");
      const [n1, n2, n3] = b.cluster(["eu-a", "eu-b", "eu-c"], {
        partitionHandling: "ignore",
        events: [{ at: 5000, action: "isolate", node: "n1" }, { at: 15000, action: "heal", node: null }],
      });
      const q = b.queue("payments", { type: "quorum", node: n1 ?? null });
      b.producerTo("pos-minority", q, { rate: 2, node: n1 ?? null, reconnect: false });
      b.producerTo("pos-majority", q, { rate: 2, node: n2 ?? null });
      b.consumer("ledger", q, { processingMs: 150, node: n3 ?? null });
      return b.done();
    },
  },
  {
    id: "classic-node-failure", area: "cluster", requires: [],
    title: { en: "Classic queue on a failed node", de: "Classic Queue auf ausgefallenem Node" },
    summary: {
      en: "A classic queue lives on rabbit-1 only. Persistent and transient messages; the node stops at 6 s and returns at 14 s.",
      de: "Eine Classic Queue liegt nur auf rabbit-1. Persistente und transiente Nachrichten; der Node stoppt bei 6 s und kommt bei 14 s zurück.",
    },
    watch: {
      en: "While the node is down the queue is unavailable and the transient messages are gone; persistent ones come back with the node.",
      de: "Solange der Node weg ist, ist die Queue nicht verfügbar und die transienten Nachrichten sind verloren; persistente kommen mit dem Node zurück.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Classic queue on a failed node");
      const [n1, n2] = b.cluster(["eu-a", "eu-b", "eu-c"], { partitionHandling: "ignore", events: [{ at: 6000, action: "stop", node: "n1" }, { at: 14000, action: "start", node: "n1" }] });
      const q = b.queue("reports", { node: n1 ?? null });
      b.producerTo("persistent-app", q, { rate: 1, node: n2 ?? null });
      b.producerTo("transient-app", q, { rate: 1, persistent: false, node: n2 ?? null });
      b.consumer("slow-reader", q, { processingMs: 2500, prefetch: 1, node: n2 ?? null });
      return b.done();
    },
  },
  {
    id: "classic-mirrored", area: "cluster", requires: ["queue.classic.mirroring"],
    title: { en: "Classic mirrored queue (3.x)", de: "Classic Mirrored Queue (3.x)" },
    summary: {
      en: "ha-mode all with manual sync. rabbit-2 restarts and rejoins empty; later the master's node fails.",
      de: "ha-mode all mit manuellem Sync. rabbit-2 startet neu und kommt leer zurück; später fällt der Node des Masters aus.",
    },
    watch: {
      en: "rabbit-3 (synchronised) is promoted. Stop rabbit-3 too and the unsynchronised mirror takes over: the old messages are lost. Removed in 4.0.",
      de: "rabbit-3 (synchronisiert) wird befördert. Stoppe auch rabbit-3, dann übernimmt der unsynchronisierte Mirror: Die alten Nachrichten sind verloren. In 4.0 entfernt.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Classic mirrored queue");
      const [n1, n2, n3] = b.cluster(["eu-a", "eu-b", "eu-c"], {
        partitionHandling: "ignore",
        events: [{ at: 3000, action: "stop", node: "n2" }, { at: 6000, action: "start", node: "n2" }, { at: 12000, action: "stop", node: "n1" }],
      });
      const q = b.queue("legacy.jobs", { node: n1 ?? null, mirroring: { mode: "all", count: 2, sync: "manual" } });
      b.producerTo("legacy-app", q, { rate: 1, limit: 10, node: n3 ?? null });
      b.consumer("batch-worker", q, { node: n2 ?? null, active: false });
      return b.done();
    },
  },
  {
    id: "stream-replicas", area: "cluster", requires: ["queue.stream"],
    title: { en: "Stream with replicas", de: "Stream mit Replikaten" },
    summary: {
      en: "A stream on three nodes with a reader on rabbit-3. The leader's node stops at 5 s.",
      de: "Ein Stream auf drei Nodes mit einem Leser auf rabbit-3. Der Node des Leaders stoppt bei 5 s.",
    },
    watch: {
      en: "The reader keeps reading from its replica; writes pause until a new leader is elected.",
      de: "Der Leser liest weiter von seinem Replikat; Schreiben pausiert, bis ein neuer Leader gewählt ist.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Stream with replicas");
      const [n1, n2, n3] = b.cluster(["eu-a", "eu-b", "eu-c"], { partitionHandling: "ignore", events: [{ at: 5000, action: "stop", node: "n1" }] });
      const st = b.queue("clicks", { type: "stream", node: n1 ?? null });
      b.producerTo("web", st, { rate: 3, node: n2 ?? null });
      b.consumer("analytics", st, { prefetch: 20, processingMs: 100, offset: "first", node: n3 ?? null });
      return b.done();
    },
  },
  {
    id: "dr-shovel", area: "cluster", requires: ["plugin.shovel", "queue.quorum"],
    title: { en: "Disaster recovery site with a shovel", de: "Ausweich-Rechenzentrum mit Shovel" },
    summary: {
      en: "A fanout exchange in the main cluster feeds local processing and an outbox; a shovel moves the outbox into a second cluster in another data centre. The WAN between them fails from 6 s to 14 s.",
      de: "Ein Fanout Exchange im Hauptcluster versorgt die lokale Verarbeitung und eine Outbox; eine Shovel bringt die Outbox in einen zweiten Cluster in einem anderen Rechenzentrum. Das WAN dazwischen fällt von 6 s bis 14 s aus.",
    },
    watch: {
      en: "During the outage the shovel stops and the outbox grows; afterwards it catches up. Both clusters have their own nodes (cluster view) and their own queue named orders.",
      de: "Während des Ausfalls stoppt die Shovel und die Outbox wächst; danach holt sie auf. Beide Cluster haben eigene Nodes (Cluster-Ansicht) und eine eigene Queue namens orders.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Disaster recovery site with a shovel");
      b.cluster(["dc1-a", "dc1-b", "dc1-c"]);
      const dr = b.site("dc2", ["dc2-a", "dc2-b", "dc2-c"]);
      const orders = b.exchange("orders", "fanout");
      b.producer("shop", orders, { rate: 4 });
      const work = b.queue("orders", { type: "quorum" });
      b.bind(orders, work);
      b.consumer("fulfilment", work, { processingMs: 150, prefetch: 10 });
      const outbox = b.queue("dr-outbox", { type: "quorum" });
      b.bind(orders, outbox);
      const replica = b.queue("orders", { type: "quorum", site: dr });
      b.consumer("dr-archive", replica, { processingMs: 50, prefetch: 20 });
      b.link("shovel", outbox, replica, { name: "orders-to-dc2", latencyMs: 40 });
      b.wan(6000, "disconnect", dr);
      b.wan(14000, "connect", dr);
      return b.done();
    },
  },
  {
    id: "federated-regions", area: "cluster", requires: ["plugin.federation"],
    title: { en: "Regional clusters with federation", de: "Regionale Cluster mit Federation" },
    summary: {
      en: "A central cluster publishes price updates; clusters in two regions federate the exchange and only receive the routing keys their own bindings ask for.",
      de: "Ein zentraler Cluster veröffentlicht Preisänderungen; Cluster in zwei Regionen föderieren den Exchange und bekommen nur die Routing Keys, die ihre eigenen Bindings verlangen.",
    },
    watch: {
      en: "Each region gets only its own prices (eu.# or us.#). The upstream queues of the federation live in the central cluster; when the WAN of eu fails at 5 s, they buffer until it is back at 10 s.",
      de: "Jede Region bekommt nur ihre eigenen Preise (eu.# oder us.#). Die Upstream-Queues der Federation liegen im zentralen Cluster; fällt das WAN von eu bei 5 s aus, puffern sie, bis es bei 10 s zurück ist.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Regional clusters with federation");
      const eu = b.site("eu");
      const us = b.site("us");
      const prices = b.exchange("prices", "topic");
      b.producer("pricing", prices, { routingKeys: ["eu.fx", "us.fx", "eu.rates", "us.rates"], rate: 4 });
      for (const [site, region] of [[eu, "eu"], [us, "us"]] as const) {
        const local = b.exchange("prices", "topic", { site });
        const q = b.queue(`${region}-desk`, { site });
        b.bind(local, q, `${region}.#`);
        b.consumer(`${region}-traders`, q, { processingMs: 100, prefetch: 10 });
        b.link("federation-exchange", prices, local, { name: `prices-${region}`, latencyMs: 60 });
      }
      b.wan(5000, "disconnect", eu);
      b.wan(10000, "connect", eu);
      return b.done();
    },
  },
];

export function catalogText(text: Localized, lang: "en" | "de" | "es" | "it" | "fr" | "nl"): string {
  return lang === "en" ? text.en : (text[lang] ?? text.en);
}
