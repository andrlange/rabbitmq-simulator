/**
 * Texts of the static pages that the app does not have: page titles, navigation and the matching
 * pages of the official documentation. Everything else comes from the learning content, the
 * release list and the locale files.
 */
import de from "../../src/i18n/locales/de.json";
import en from "../../src/i18n/locales/en.json";

export const PAGE_LANGUAGES = ["en", "de"] as const;
export type PageLanguage = (typeof PAGE_LANGUAGES)[number];

export interface DocLink { label: string; url: string }

export interface PageTexts {
  /** App texts reused on the pages. */
  ui: typeof en;
  /** Without the site name; it is appended. */
  titles: { learn: string; versions: string } & Record<string, string>;
  /** Full title of the introduction page (German only; "/" is the app). */
  homeTitle: string;
  learnDescription: string;
  versionsDescription: string;
  versionsIntro: string;
  nav: { main: string; learn: string; versions: string; app: string; breadcrumb: string; footer: string; skip: string };
  /** Link to the same page in the other language, written in that language. */
  otherLanguage: string;
  openChapter: string;
  openDemo: string;
  officialDocs: string;
  /** Caption of the drawing with all layers on. */
  withLayers: (names: string[]) => string;
  /** Replaces captions that ask to switch on a layer, by diagram id. */
  captions: Record<string, string>;
  showAnswer: string;
  answer: string;
  licences: string;
}

export const PAGE_TEXTS: Record<PageLanguage, PageTexts> = {
  en: {
    ui: en,
    homeTitle: "RabbitMQ Simulator: queues, streams and clusters in the browser",
    titles: {
      learn: "Learn RabbitMQ step by step",
      intro: "What is RabbitMQ?",
      basics: "How a RabbitMQ message travels",
      exchanges: "RabbitMQ exchanges and routing explained",
      delivery: "RabbitMQ queues, prefetch and acknowledgements",
      reliability: "RabbitMQ reliability: confirms, acks, dead letters",
      quorum: "RabbitMQ quorum queues explained",
      streams: "RabbitMQ streams: offsets and retention",
      "super-streams": "RabbitMQ super streams and filtering",
      cluster: "RabbitMQ clusters, failures and partitions",
      glossary: "RabbitMQ glossary",
      versions: "What's new in RabbitMQ 3.5 to 4.4",
    },
    learnDescription: "Ten short chapters from the first message to clusters: exchanges, queues, reliability, quorum queues and streams, with diagrams, quizzes and demos to try.",
    versionsDescription: "New, changed and removed features in every RabbitMQ version from 3.5 to 4.4: queues, streams, protocols, clusters and operations at a glance.",
    versionsIntro: "The features each RabbitMQ version added or removed, newest first. In the simulator you can switch between these versions and see what changes for your topology.",
    nav: { main: "Main", learn: "Learn", versions: "Versions", app: "Open the simulator", breadcrumb: "You are here", footer: "More", skip: "Skip to content" },
    otherLanguage: "English",
    openChapter: "Open this chapter in the simulator",
    openDemo: "Run it from this chapter in the simulator",
    officialDocs: "Official RabbitMQ documentation",
    withLayers: (names) => `With the ${names.length === 1 ? "layer" : "layers"} ${names.map((n) => `“${n}”`).join(", ")} switched on`,
    captions: {
      alternate: "The routing key refund matches no binding, so the message is lost.",
      ack: "Deliver, process and acknowledge.",
      confirms: "Without confirms the producer does not know whether the message arrived.",
      cluster: "The leader on node 1 sends heartbeats to its followers.",
    },
    showAnswer: "Show the answer",
    answer: "Answer:",
    licences: "Licences",
  },
  de: {
    ui: de,
    homeTitle: "RabbitMQ Simulator: Queues, Streams und Cluster im Browser",
    titles: {
      learn: "RabbitMQ Schritt für Schritt lernen",
      intro: "Was ist RabbitMQ?",
      basics: "Der Weg einer Nachricht durch RabbitMQ",
      exchanges: "RabbitMQ Exchanges und Routing erklärt",
      delivery: "RabbitMQ Queues, Prefetch und Acknowledgements",
      reliability: "RabbitMQ Zuverlässigkeit: Confirms, Acks, Dead Letters",
      quorum: "RabbitMQ Quorum Queues erklärt",
      streams: "RabbitMQ Streams: Offsets und Retention",
      "super-streams": "RabbitMQ Super Streams und Filter",
      cluster: "RabbitMQ Cluster, Ausfälle und Partitionen",
      glossary: "RabbitMQ Glossar",
      versions: "Neu in RabbitMQ 3.5 bis 4.4",
    },
    learnDescription: "Zehn kurze Kapitel von der ersten Nachricht bis zum Cluster: Exchanges, Queues, Zuverlässigkeit, Quorum Queues und Streams, mit Diagrammen, Quizfragen und Demos.",
    versionsDescription: "Neue, geänderte und entfernte Funktionen jeder RabbitMQ-Version von 3.5 bis 4.4: Queues, Streams, Protokolle, Cluster und Betrieb auf einen Blick.",
    versionsIntro: "Was jede RabbitMQ-Version gebracht oder entfernt hat, die neueste zuerst. Im Simulator kannst du zwischen diesen Versionen wechseln und sehen, was sich für deine Topologie ändert.",
    nav: { main: "Hauptnavigation", learn: "Lernen", versions: "Versionen", app: "Simulator öffnen", breadcrumb: "Du bist hier", footer: "Mehr", skip: "Zum Inhalt springen" },
    otherLanguage: "Deutsch",
    openChapter: "Dieses Kapitel im Simulator öffnen",
    openDemo: "Im Simulator aus diesem Kapitel starten",
    officialDocs: "Offizielle RabbitMQ-Dokumentation",
    withLayers: (names) => `Mit ${names.length === 1 ? "eingeschaltetem Layer" : "eingeschalteten Layern"} ${names.map((n) => `„${n}“`).join(", ")}`,
    captions: {
      alternate: "Der Routing Key refund passt zu keinem Binding, die Nachricht geht verloren.",
      ack: "Ausliefern, verarbeiten und bestätigen.",
      confirms: "Ohne Confirms weiß der Producer nicht, ob die Nachricht angekommen ist.",
      cluster: "Der Leader auf Node 1 sendet Heartbeats an seine Follower.",
    },
    showAnswer: "Antwort zeigen",
    answer: "Antwort:",
    licences: "Lizenzen",
  },
};

const DOCS = "https://www.rabbitmq.com/docs";

/** Pages of the official documentation per chapter. Page names stay English, as on rabbitmq.com. */
export const DOC_LINKS: Record<string, DocLink[]> = {
  intro: [{ label: "Tutorials", url: "https://www.rabbitmq.com/tutorials" }, { label: "Documentation", url: DOCS }],
  basics: [{ label: "Publishers", url: `${DOCS}/publishers` }, { label: "Consumers", url: `${DOCS}/consumers` }],
  exchanges: [{ label: "Exchanges", url: `${DOCS}/exchanges` }, { label: "Alternate Exchanges", url: `${DOCS}/ae` }],
  delivery: [{ label: "Queues", url: `${DOCS}/queues` }, { label: "Consumer Prefetch", url: `${DOCS}/consumer-prefetch` }, { label: "Time-to-Live", url: `${DOCS}/ttl` }],
  reliability: [{ label: "Reliability Guide", url: `${DOCS}/reliability` }, { label: "Acknowledgements and Confirms", url: `${DOCS}/confirms` }, { label: "Dead Letter Exchanges", url: `${DOCS}/dlx` }],
  quorum: [{ label: "Quorum Queues", url: `${DOCS}/quorum-queues` }],
  streams: [{ label: "Streams", url: `${DOCS}/streams` }],
  "super-streams": [{ label: "Stream Filtering", url: `${DOCS}/stream-filtering` }, { label: "Streams", url: `${DOCS}/streams` }],
  cluster: [{ label: "Clustering Guide", url: `${DOCS}/clustering` }, { label: "Network Partitions", url: `${DOCS}/partitions` }],
  glossary: [{ label: "Documentation", url: DOCS }],
  versions: [{ label: "Release Information", url: "https://www.rabbitmq.com/release-information" }],
};
