/**
 * Training mode: tasks with a starting scenario and goals that are checked automatically, against
 * the topology (what the learner built) and the running simulation (what happened).
 * English is required; other locales fall back to English when missing.
 */
import { ScenarioBuilder } from "../engine/builder";
import type { FeatureId } from "../engine/features";
import { LAYOUT } from "../engine/layout";
import { topicMatches } from "../engine/routing/topic";
import type { QueueSpec, Scenario } from "../engine/scenario";
import type { SimState } from "../engine/simulation";
import type { Version } from "../engine/version";
import type { CatalogArea, Localized } from "./catalog";

/** Values a goal remembers while a task runs (for "after X happened" conditions). */
export type GoalMemo = Record<string, number>;

export interface TrainingGoal {
  text: Localized;
  check: (s: Scenario, st: SimState | null, memo: GoalMemo) => boolean;
}

export interface TrainingTask {
  id: string;
  area: CatalogArea;
  requires: FeatureId[];
  title: Localized;
  brief: Localized;
  goals: TrainingGoal[];
  hint: Localized;
  build: (v: Version) => Scenario;
}

const queueNamed = (s: Scenario, name: string): QueueSpec | undefined => s.topology.queues.find((q) => q.name === name);
const view = (s: Scenario, st: SimState | null, name: string) => {
  const q = queueNamed(s, name);
  return q === undefined ? undefined : st?.queues[q.id];
};
/** Messages that reached any queue other than `name`. */
const elsewhere = (s: Scenario, st: SimState | null, name: string): number =>
  s.topology.queues.filter((q) => q.name !== name).reduce((n, q) => n + (st?.queues[q.id]?.enqueued ?? 0), 0);

/** Routing keys reaching queue `queue` from exchange `exchange` through topic bindings. */
function topicReaches(s: Scenario, exchange: string, queue: string, key: string): boolean {
  const x = s.topology.exchanges.find((e) => e.name === exchange);
  const q = queueNamed(s, queue);
  if (!x || !q) return false;
  return s.topology.bindings.some((b) => b.source === x.id && b.destination === q.id && topicMatches(b.routingKey, key));
}

export const TRAINING: TrainingTask[] = [
  {
    id: "first-delivery", area: "queues", requires: [],
    title: { en: "First delivery", de: "Erste Zustellung", es: "Primera entrega", it: "Prima consegna", fr: "Première livraison", nl: "Eerste aflevering" },
    brief: {
      en: "A producer, a queue and a consumer are on the canvas, but nothing is connected. Wire them up so that orders reach billing.",
      de: "Ein Producer, eine Queue und ein Consumer stehen auf dem Canvas, aber nichts ist verbunden. Verbinde sie, damit Bestellungen bei billing ankommen.",
      es: "Hay un producer, una queue y un consumer en el canvas, pero nada está conectado. Conéctalos para que orders llegue a billing.",
      it: "Sul canvas ci sono un producer, una queue e un consumer, ma nulla è collegato. Collegali in modo che orders arrivi a billing.",
      fr: "Un producer, une queue et un consumer sont sur le canvas, mais rien n'est connecté. Reliez-les pour que orders arrive chez billing.",
      nl: "Op het canvas staan een producer, een queue en een consumer, maar niets is verbonden. Verbind ze zodat orders bij billing aankomen.",
    },
    goals: [
      { text: { en: "The producer publishes into the queue orders.", de: "Der Producer veröffentlicht in die Queue orders.", es: "El producer publica en la queue orders.", it: "Il producer pubblica nella queue orders.", fr: "Le producer publie dans la queue orders.", nl: "De producer publiceert naar de queue orders." }, check: (s, st) => (view(s, st, "orders")?.enqueued ?? 0) > 0 },
      { text: { en: "The consumer billing reads from orders.", de: "Der Consumer billing liest aus orders.", es: "El consumer billing lee de orders.", it: "Il consumer billing legge da orders.", fr: "Le consumer billing lit depuis orders.", nl: "De consumer billing leest uit orders." }, check: (s) => s.clients.consumers.some((c) => c.name === "billing" && c.queue === queueNamed(s, "orders")?.id) },
      { text: { en: "20 orders are acknowledged.", de: "20 Bestellungen sind bestätigt.", es: "20 pedidos están confirmados.", it: "20 ordini sono confermati.", fr: "20 commandes sont acquittées.", nl: "20 bestellingen zijn bevestigd." }, check: (s, st) => (view(s, st, "orders")?.acked ?? 0) >= 20 },
    ],
    hint: {
      en: "Drag from the right edge of a node to the left edge of the next one, or use the inspector: the producer needs a target, the consumer a queue. Then start the simulation.",
      de: "Ziehe vom rechten Rand eines Nodes zum linken Rand des nächsten oder nutze den Inspector: Der Producer braucht ein Ziel, der Consumer eine Queue. Starte dann die Simulation.",
      es: "Arrastra desde el borde derecho de un node hasta el borde izquierdo del siguiente, o usa el inspector: el producer necesita un destino, el consumer una queue. Después inicia la simulación.",
      it: "Trascina dal bordo destro di un node al bordo sinistro del successivo, oppure usa l'inspector: il producer ha bisogno di una destinazione, il consumer di una queue. Poi avvia la simulazione.",
      fr: "Faites glisser depuis le bord droit d'un node jusqu'au bord gauche du suivant, ou utilisez l'inspector : le producer a besoin d'une cible, le consumer d'une queue. Lancez ensuite la simulation.",
      nl: "Sleep van de rechterrand van een node naar de linkerrand van de volgende, of gebruik de inspector: de producer heeft een doel nodig, de consumer een queue. Start daarna de simulatie.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Training: first delivery");
      const p = b.producer("orders-api", null, { rate: 5 });
      const q = b.queue("orders");
      const c = b.consumer("billing", null, { processingMs: 100 });
      const s = b.done();
      // Nothing is connected yet: lay the chain out left to right, as it will run.
      s.layout = { [p]: { x: LAYOUT.x0, y: LAYOUT.y0 }, [q]: { x: LAYOUT.x0 + LAYOUT.colGap, y: LAYOUT.y0 + 30 }, [c]: { x: LAYOUT.x0 + LAYOUT.colGap * 2, y: LAYOUT.y0 } };
      return s;
    },
  },
  {
    id: "topic-errors", area: "queues", requires: [],
    title: { en: "Only the errors", de: "Nur die Fehler", es: "Solo los errores", it: "Solo gli errori", fr: "Seulement les erreurs", nl: "Alleen de fouten" },
    brief: {
      en: "The services publish logs to the topic exchange logs with routing keys like shop.error or db.info. The on-call pager should get every error and nothing else.",
      de: "Die Services veröffentlichen Logs an den Topic Exchange logs mit Routing Keys wie shop.error oder db.info. Der Pager der Bereitschaft soll jeden Fehler bekommen und sonst nichts.",
      es: "Los servicios publican logs en el topic exchange logs con routing keys como shop.error o db.info. El pager de guardia debe recibir todos los errores y nada más.",
      it: "I servizi pubblicano log sul topic exchange logs con routing key come shop.error o db.info. Il pager di reperibilità deve ricevere tutti gli errori e nient'altro.",
      fr: "Les services publient des logs sur le topic exchange logs avec des routing keys comme shop.error ou db.info. Le pager d'astreinte doit recevoir toutes les erreurs et rien d'autre.",
      nl: "De services publiceren logs naar de topic exchange logs met routing keys zoals shop.error of db.info. De pager van de storingsdienst moet elke fout krijgen en niets anders.",
    },
    goals: [
      { text: { en: "Every *.error message reaches the queue errors.", de: "Jede *.error-Nachricht erreicht die Queue errors.", es: "Todo mensaje *.error llega a la queue errors.", it: "Ogni messaggio *.error raggiunge la queue errors.", fr: "Chaque message *.error atteint la queue errors.", nl: "Elk *.error-bericht bereikt de queue errors." }, check: (s) => ["shop.error", "db.error"].every((k) => topicReaches(s, "logs", "errors", k)) },
      { text: { en: "No *.info message reaches errors.", de: "Keine *.info-Nachricht erreicht errors.", es: "Ningún mensaje *.info llega a errors.", it: "Nessun messaggio *.info raggiunge errors.", fr: "Aucun message *.info n'atteint errors.", nl: "Geen *.info-bericht bereikt errors." }, check: (s) => ["shop.info", "db.info"].every((k) => !topicReaches(s, "logs", "errors", k)) && ["shop.error"].some((k) => topicReaches(s, "logs", "errors", k)) },
      { text: { en: "The pager has handled 10 errors.", de: "Der Pager hat 10 Fehler bearbeitet.", es: "El pager ha gestionado 10 errores.", it: "Il pager ha gestito 10 errori.", fr: "Le pager a traité 10 erreurs.", nl: "De pager heeft 10 fouten afgehandeld." }, check: (s, st) => (view(s, st, "errors")?.acked ?? 0) >= 10 },
    ],
    hint: {
      en: "Bind errors to logs with a binding key: * matches exactly one word, # matches zero or more words.",
      de: "Binde errors mit einem Binding Key an logs: * passt auf genau ein Wort, # auf null oder mehr Wörter.",
      es: "Enlaza errors a logs con una binding key: * coincide con exactamente una palabra, # con cero o más palabras.",
      it: "Collega errors a logs con una binding key: * corrisponde esattamente a una parola, # a zero o più parole.",
      fr: "Liez errors à logs avec une binding key : * correspond à exactement un mot, # à zéro mot ou plus.",
      nl: "Bind errors aan logs met een binding key: * komt overeen met precies één woord, # met nul of meer woorden.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Training: only the errors");
      const x = b.exchange("logs", "topic");
      b.producer("services", x, { rate: 8, routingKeys: ["shop.error", "shop.info", "db.error", "db.info"] });
      const q = b.queue("errors");
      b.consumer("pager", q, { processingMs: 50 });
      return b.done();
    },
  },
  {
    id: "dead-letters", area: "queues", requires: [],
    title: { en: "Keep the failed payments", de: "Fehlgeschlagene Zahlungen aufheben", es: "Conservar los pagos fallidos", it: "Conservare i pagamenti falliti", fr: "Conserver les paiements échoués", nl: "De mislukte betalingen bewaren" },
    brief: {
      en: "The processor rejects about a third of all payments, and RabbitMQ drops them. Keep them in a queue of their own so that someone can look at them later.",
      de: "Der Processor lehnt etwa ein Drittel aller Zahlungen ab, und RabbitMQ verwirft sie. Bewahre sie in einer eigenen Queue auf, damit sie später jemand ansehen kann.",
      es: "El procesador rechaza aproximadamente un tercio de los pagos y RabbitMQ los descarta. Guárdalos en una queue propia para que alguien pueda revisarlos más tarde.",
      it: "Il processore rifiuta circa un terzo dei pagamenti e RabbitMQ li scarta. Conservali in una queue dedicata, così che qualcuno possa esaminarli più tardi.",
      fr: "Le processeur rejette environ un tiers des paiements et RabbitMQ les supprime. Conservez-les dans une queue dédiée pour que quelqu'un puisse les examiner plus tard.",
      nl: "De processor weigert ongeveer een derde van alle betalingen en RabbitMQ gooit ze weg. Bewaar ze in een eigen queue zodat iemand ze later kan bekijken.",
    },
    goals: [
      { text: { en: "payments has a dead-letter exchange.", de: "payments hat einen Dead-Letter-Exchange.", es: "payments tiene un dead-letter exchange.", it: "payments ha un dead-letter exchange.", fr: "payments a un dead-letter exchange.", nl: "payments heeft een dead-letter exchange." }, check: (s) => queueNamed(s, "payments")?.deadLetterExchange != null },
      { text: { en: "5 rejected payments are dead-lettered.", de: "5 abgelehnte Zahlungen sind dead-lettered.", es: "5 pagos rechazados están dead-lettered.", it: "5 pagamenti rifiutati sono dead-lettered.", fr: "5 paiements rejetés sont dead-lettered.", nl: "5 geweigerde betalingen zijn dead-lettered." }, check: (s, st) => (view(s, st, "payments")?.deadLettered ?? 0) >= 5 },
      { text: { en: "They arrive in another queue.", de: "Sie kommen in einer anderen Queue an.", es: "Llegan a otra queue.", it: "Arrivano in un'altra queue.", fr: "Ils arrivent dans une autre queue.", nl: "Ze komen aan in een andere queue." }, check: (s, st) => elsewhere(s, st, "payments") >= 5 },
    ],
    hint: {
      en: "Add an exchange (fanout is simplest) and a queue bound to it, then pick the exchange as dead-letter exchange in the inspector of payments.",
      de: "Füge einen Exchange (Fanout ist am einfachsten) und eine daran gebundene Queue hinzu und wähle den Exchange im Inspector von payments als Dead-Letter-Exchange.",
      es: "Añade un exchange (fanout es lo más simple) y una queue enlazada a él, y luego elige ese exchange como dead-letter exchange en el inspector de payments.",
      it: "Aggiungi un exchange (fanout è il più semplice) e una queue collegata, poi scegli l'exchange come dead-letter exchange nell'inspector di payments.",
      fr: "Ajoutez un exchange (fanout est le plus simple) et une queue liée à celui-ci, puis choisissez cet exchange comme dead-letter exchange dans l'inspector de payments.",
      nl: "Voeg een exchange toe (fanout is het eenvoudigst) en een queue die eraan gebonden is, en kies die exchange als dead-letter exchange in de inspector van payments.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Training: dead letters");
      const q = b.queue("payments");
      b.producerTo("checkout", q, { rate: 4 });
      b.consumer("processor", q, { processingMs: 150, failureRate: 0.33, onFailure: "reject" });
      return b.done();
    },
  },
  {
    id: "backlog", area: "queues", requires: [],
    title: { en: "Clear the backlog", de: "Den Rückstau abbauen", es: "Reducir la acumulación", it: "Smaltire l'arretrato", fr: "Résorber l'arriéré", nl: "De achterstand wegwerken" },
    brief: {
      en: "Jobs arrive four times faster than the single worker can handle them, so the queue grows. Change the setup so the queue stays short.",
      de: "Jobs kommen viermal schneller an, als der einzige Worker sie bearbeiten kann, deshalb wächst die Queue. Ändere den Aufbau so, dass die Queue kurz bleibt.",
      es: "Los jobs llegan cuatro veces más rápido de lo que el único worker puede procesarlos, así que la queue crece. Cambia la configuración para que la queue se mantenga corta.",
      it: "I job arrivano quattro volte più velocemente di quanto l'unico worker riesca a elaborarli, quindi la queue cresce. Modifica la configurazione in modo che la queue resti corta.",
      fr: "Les jobs arrivent quatre fois plus vite que l'unique worker ne peut les traiter, donc la queue grossit. Modifiez la configuration pour que la queue reste courte.",
      nl: "Jobs komen vier keer sneller binnen dan de enige worker ze kan verwerken, dus de queue groeit. Pas de opzet aan zodat de queue kort blijft.",
    },
    goals: [
      { text: { en: "The simulation has run for 30 seconds.", de: "Die Simulation ist 30 Sekunden gelaufen.", es: "La simulación ha funcionado durante 30 segundos.", it: "La simulazione è in esecuzione da 30 secondi.", fr: "La simulation a tourné pendant 30 secondes.", nl: "De simulatie heeft 30 seconden gedraaid." }, check: (_s, st) => (st?.time ?? 0) >= 30_000 },
      { text: { en: "After 30 seconds, fewer than 20 jobs wait in jobs.", de: "Nach 30 Sekunden warten weniger als 20 Jobs in jobs.", es: "Después de 30 segundos, menos de 20 jobs esperan en jobs.", it: "Dopo 30 secondi, meno di 20 job attendono in jobs.", fr: "Après 30 secondes, moins de 20 jobs attendent dans jobs.", nl: "Na 30 seconden wachten minder dan 20 jobs in jobs." }, check: (s, st) => (st?.time ?? 0) >= 30_000 && (view(s, st, "jobs")?.ready ?? Infinity) < 20 },
    ],
    hint: {
      en: "Competing consumers share a queue: add workers (or make each one faster). Prefetch alone does not make a worker faster.",
      de: "Konkurrierende Consumer teilen sich eine Queue: Füge Worker hinzu (oder mache jeden schneller). Prefetch allein macht einen Worker nicht schneller.",
      es: "Los competing consumers comparten una queue: añade workers (o haz cada uno más rápido). El prefetch por sí solo no hace más rápido a un worker.",
      it: "I competing consumer condividono una queue: aggiungi worker (o rendi ciascuno più veloce). Il prefetch da solo non rende più veloce un worker.",
      fr: "Des competing consumers partagent une queue : ajoutez des workers (ou rendez chacun plus rapide). Le prefetch seul ne rend pas un worker plus rapide.",
      nl: "Competing consumers delen een queue: voeg workers toe (of maak elk sneller). Prefetch alleen maakt een worker niet sneller.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Training: backlog");
      const q = b.queue("jobs");
      b.producerTo("scheduler", q, { rate: 20 });
      b.consumer("worker", q, { processingMs: 200, prefetch: 1 });
      return b.done();
    },
  },
  {
    id: "overflow", area: "queues", requires: ["queue.overflow.rejectPublish"],
    title: { en: "Push back instead of growing", de: "Zurückweisen statt wachsen", es: "Rechazar en vez de crecer", it: "Rifiutare invece di crescere", fr: "Refuser plutôt que grossir", nl: "Terugduwen in plaats van groeien" },
    brief: {
      en: "Nobody consumes the inbox yet, so it grows without limit. Limit it to 100 messages and make RabbitMQ refuse new ones, so the publisher notices.",
      de: "Noch liest niemand die inbox, also wächst sie ohne Grenze. Begrenze sie auf 100 Nachrichten und lass RabbitMQ neue ablehnen, damit der Publisher es merkt.",
      es: "Nadie consume aún la inbox, así que crece sin límite. Limítala a 100 mensajes y haz que RabbitMQ rechace los nuevos, para que el publisher se entere.",
      it: "Nessun consumer legge ancora la inbox, quindi cresce senza limite. Limitala a 100 messaggi e fai in modo che RabbitMQ rifiuti i nuovi, così che il publisher se ne accorga.",
      fr: "Personne ne consomme encore la inbox, elle grossit donc sans limite. Limitez-la à 100 messages et faites en sorte que RabbitMQ refuse les nouveaux, afin que le publisher s'en aperçoive.",
      nl: "Niemand consumeert de inbox nog, dus hij groeit zonder grens. Beperk hem tot 100 berichten en laat RabbitMQ nieuwe weigeren, zodat de publisher het merkt.",
    },
    goals: [
      { text: { en: "inbox holds at most 100 messages.", de: "inbox hält höchstens 100 Nachrichten.", es: "inbox contiene como máximo 100 mensajes.", it: "inbox contiene al massimo 100 messaggi.", fr: "inbox contient au plus 100 messages.", nl: "inbox bevat maximaal 100 berichten." }, check: (s) => { const q = queueNamed(s, "inbox"); return q?.maxLength != null && q.maxLength <= 100; } },
      { text: { en: "Overflow rejects new messages.", de: "Overflow lehnt neue Nachrichten ab.", es: "Overflow rechaza los mensajes nuevos.", it: "L'overflow rifiuta i nuovi messaggi.", fr: "L'overflow refuse les nouveaux messages.", nl: "Overflow weigert nieuwe berichten." }, check: (s) => { const o = queueNamed(s, "inbox")?.overflow; return o === "reject-publish" || o === "reject-publish-dlx"; } },
      { text: { en: "The publisher has received a negative confirm.", de: "Der Publisher hat ein negatives Confirm erhalten.", es: "El publisher ha recibido un negative confirm.", it: "Il publisher ha ricevuto un negative confirm.", fr: "Le publisher a reçu un negative confirm.", nl: "De publisher heeft een negative confirm ontvangen." }, check: (s, st) => s.clients.producers.some((p) => (st?.producers[p.id]?.nacked ?? 0) > 0) },
    ],
    hint: {
      en: "Set x-max-length and x-overflow in the queue inspector. Negative confirms only reach publishers that use publisher confirms.",
      de: "Setze x-max-length und x-overflow im Inspector der Queue. Negative Confirms erreichen nur Publisher, die Publisher Confirms nutzen.",
      es: "Define x-max-length y x-overflow en el inspector de la queue. Los negative confirms solo llegan a los publishers que usan publisher confirms.",
      it: "Imposta x-max-length e x-overflow nell'inspector della queue. I negative confirm raggiungono solo i publisher che usano i publisher confirms.",
      fr: "Définissez x-max-length et x-overflow dans l'inspector de la queue. Les negative confirms n'atteignent que les publishers qui utilisent les publisher confirms.",
      nl: "Stel x-max-length en x-overflow in in de inspector van de queue. Negative confirms bereiken alleen publishers die publisher confirms gebruiken.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Training: overflow");
      const q = b.queue("inbox");
      b.producerTo("sensor-gateway", q, { rate: 10, confirms: true });
      return b.done();
    },
  },
  {
    id: "poison", area: "queues", requires: ["queue.quorum"],
    title: { en: "Stop the poison message", de: "Die Giftnachricht stoppen", es: "Detener el mensaje venenoso", it: "Fermare il messaggio velenoso", fr: "Arrêter le message empoisonné", nl: "Het gifbericht stoppen" },
    brief: {
      en: "The consumer fails on every order and requeues it, so the same messages circle forever. Make the quorum queue give up after a few attempts and keep the messages.",
      de: "Der Consumer scheitert an jeder Bestellung und stellt sie zurück, also kreisen dieselben Nachrichten endlos. Lass die Quorum Queue nach wenigen Versuchen aufgeben und bewahre die Nachrichten auf.",
      es: "El consumer falla con cada pedido y lo vuelve a encolar, así que los mismos mensajes giran sin fin. Haz que la quorum queue se rinda tras unos pocos intentos y conserve los mensajes.",
      it: "Il consumer fallisce con ogni ordine e lo rimette in coda, quindi gli stessi messaggi girano all'infinito. Fai in modo che la quorum queue si arrenda dopo pochi tentativi e conservi i messaggi.",
      fr: "Le consumer échoue sur chaque commande et la remet en file, donc les mêmes messages tournent indéfiniment. Faites en sorte que la quorum queue abandonne après quelques tentatives et conserve les messages.",
      nl: "De consumer faalt bij elke bestelling en zet die terug, dus dezelfde berichten blijven eindeloos rondgaan. Laat de quorum queue na een paar pogingen opgeven en de berichten bewaren.",
    },
    goals: [
      { text: { en: "orders has a delivery limit of at most 5.", de: "orders hat ein Delivery Limit von höchstens 5.", es: "orders tiene un delivery limit de como máximo 5.", it: "orders ha un delivery limit di al massimo 5.", fr: "orders a un delivery limit d'au plus 5.", nl: "orders heeft een delivery limit van maximaal 5." }, check: (s) => { const q = queueNamed(s, "orders"); return q?.deliveryLimit != null && q.deliveryLimit <= 5; } },
      { text: { en: "orders has a dead-letter exchange.", de: "orders hat einen Dead-Letter-Exchange.", es: "orders tiene un dead-letter exchange.", it: "orders ha un dead-letter exchange.", fr: "orders a un dead-letter exchange.", nl: "orders heeft een dead-letter exchange." }, check: (s) => queueNamed(s, "orders")?.deadLetterExchange != null },
      { text: { en: "3 poison messages are kept in another queue.", de: "3 Giftnachrichten liegen in einer anderen Queue.", es: "3 mensajes venenosos se conservan en otra queue.", it: "3 messaggi velenosi sono conservati in un'altra queue.", fr: "3 messages empoisonnés sont conservés dans une autre queue.", nl: "3 gifberichten worden in een andere queue bewaard." }, check: (s, st) => (view(s, st, "orders")?.deadLettered ?? 0) >= 3 && elsewhere(s, st, "orders") >= 3 },
    ],
    hint: {
      en: "Quorum queues count deliveries. Set the delivery limit in the inspector, then add a dead-letter exchange with a bound queue.",
      de: "Quorum Queues zählen Zustellungen. Setze das Delivery Limit im Inspector und füge dann einen Dead-Letter-Exchange mit gebundener Queue hinzu.",
      es: "Las quorum queues cuentan las entregas. Define el delivery limit en el inspector y luego añade un dead-letter exchange con una queue enlazada.",
      it: "Le quorum queue contano le consegne. Imposta il delivery limit nell'inspector, poi aggiungi un dead-letter exchange con una queue collegata.",
      fr: "Les quorum queues comptent les livraisons. Définissez le delivery limit dans l'inspector, puis ajoutez un dead-letter exchange avec une queue liée.",
      nl: "Quorum queues tellen afleveringen. Stel de delivery limit in de inspector in en voeg dan een dead-letter exchange met een gebonden queue toe.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Training: poison message");
      const q = b.queue("orders", { type: "quorum" });
      b.producerTo("shop", q, { rate: 2 });
      b.consumer("fulfilment", q, { processingMs: 200, failureRate: 1, onFailure: "requeue" });
      return b.done();
    },
  },
  {
    id: "replay", area: "streams", requires: ["queue.stream"],
    title: { en: "Replay the history", de: "Die Geschichte nachspielen", es: "Reproducir el historial", it: "Riprodurre la cronologia", fr: "Rejouer l'historique", nl: "De geschiedenis afspelen" },
    brief: {
      en: "The stream events keeps every click. A new analytics service starts later and must see all events from the beginning, not just new ones.",
      de: "Der Stream events behält jeden Klick. Ein neuer Analytics-Service startet später und muss alle Events von Anfang an sehen, nicht nur neue.",
      es: "El stream events conserva cada clic. Un nuevo servicio de analítica arranca más tarde y debe ver todos los eventos desde el principio, no solo los nuevos.",
      it: "Lo stream events conserva ogni clic. Un nuovo servizio di analytics parte più tardi e deve vedere tutti gli eventi dall'inizio, non solo i nuovi.",
      fr: "Le stream events conserve chaque clic. Un nouveau service d'analytique démarre plus tard et doit voir tous les événements depuis le début, pas seulement les nouveaux.",
      nl: "De stream events bewaart elke klik. Een nieuwe analyticsservice start later en moet alle events vanaf het begin zien, niet alleen de nieuwe.",
    },
    goals: [
      { text: { en: "A second consumer reads events from the first offset.", de: "Ein zweiter Consumer liest events ab dem ersten Offset.", es: "Un segundo consumer lee events desde el primer offset.", it: "Un secondo consumer legge events dal primo offset.", fr: "Un second consumer lit events depuis le premier offset.", nl: "Een tweede consumer leest events vanaf de eerste offset." }, check: (s) => { const q = queueNamed(s, "events"); return q !== undefined && s.clients.consumers.some((c) => c.queue === q.id && c.offset === "first"); } },
      { text: { en: "It has received 50 events.", de: "Er hat 50 Events erhalten.", es: "Ha recibido 50 eventos.", it: "Ha ricevuto 50 eventi.", fr: "Il a reçu 50 événements.", nl: "Hij heeft 50 events ontvangen." }, check: (s, st) => { const q = queueNamed(s, "events"); return q !== undefined && s.clients.consumers.some((c) => c.queue === q.id && c.offset === "first" && (st?.consumers[c.id]?.delivered ?? 0) >= 50); } },
    ],
    hint: {
      en: "Add a consumer, connect it to events and set its start offset to first. Stream consumers need a prefetch and manual acknowledgements.",
      de: "Füge einen Consumer hinzu, verbinde ihn mit events und setze seinen Start-Offset auf first. Stream-Consumer brauchen einen Prefetch und manuelle Bestätigungen.",
      es: "Añade un consumer, conéctalo a events y pon su offset inicial en first. Los consumers de stream necesitan un prefetch y confirmaciones manuales.",
      it: "Aggiungi un consumer, collegalo a events e imposta il suo offset iniziale su first. I consumer di stream richiedono un prefetch e conferme manuali.",
      fr: "Ajoutez un consumer, connectez-le à events et réglez son offset de départ sur first. Les consumers de stream ont besoin d'un prefetch et d'acquittements manuels.",
      nl: "Voeg een consumer toe, verbind hem met events en zet zijn start-offset op first. Stream-consumers hebben een prefetch en handmatige bevestigingen nodig.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Training: replay");
      const st = b.queue("events", { type: "stream", maxAge: "1D" });
      b.producerTo("web-tracker", st, { rate: 6 });
      b.consumer("live-dashboard", st, { processingMs: 20, prefetch: 50, offset: "next" });
      return b.done();
    },
  },
  {
    id: "failover", area: "cluster", requires: ["queue.quorum"],
    title: { en: "Survive a node failure", de: "Einen Node-Ausfall überstehen", es: "Sobrevivir al fallo de un node", it: "Sopravvivere al guasto di un node", fr: "Survivre à la panne d'un node", nl: "Een node-uitval overleven" },
    brief: {
      en: "orders is a classic queue on node 1 of a three-node cluster. When that node stops, orders stops too. Make orders survive the loss of a node, then prove it by stopping one.",
      de: "orders ist eine Classic Queue auf Node 1 eines Clusters mit drei Nodes. Wenn dieser Node stoppt, steht auch orders. Sorge dafür, dass orders den Ausfall eines Nodes übersteht, und beweise es, indem du einen stoppst.",
      es: "orders es una classic queue en el node 1 de un cluster de tres nodes. Cuando ese node se detiene, orders también se detiene. Haz que orders sobreviva a la pérdida de un node y demuéstralo deteniendo uno.",
      it: "orders è una classic queue sul node 1 di un cluster di tre node. Quando quel node si ferma, si ferma anche orders. Fai in modo che orders sopravviva alla perdita di un node e dimostralo fermandone uno.",
      fr: "orders est une classic queue sur le node 1 d'un cluster de trois nodes. Quand ce node s'arrête, orders s'arrête aussi. Faites en sorte qu'orders survive à la perte d'un node, puis prouvez-le en en arrêtant un.",
      nl: "orders is een classic queue op node 1 van een cluster met drie nodes. Als die node stopt, stopt orders ook. Zorg dat orders het verlies van een node overleeft en bewijs het door er een te stoppen.",
    },
    goals: [
      { text: { en: "orders is a quorum queue.", de: "orders ist eine Quorum Queue.", es: "orders es una quorum queue.", it: "orders è una quorum queue.", fr: "orders est une quorum queue.", nl: "orders is een quorum queue." }, check: (s) => queueNamed(s, "orders")?.type === "quorum" },
      { text: { en: "A node is stopped while the simulation runs.", de: "Ein Node ist gestoppt, während die Simulation läuft.", es: "Un node se detiene mientras la simulación está en marcha.", it: "Un node viene fermato mentre la simulazione è in esecuzione.", fr: "Un node est arrêté pendant l'exécution de la simulation.", nl: "Een node wordt gestopt terwijl de simulatie draait." }, check: (_s, st) => st?.cluster?.nodes.some((n) => n.state === "down") ?? false },
      {
        text: { en: "billing acknowledges 10 more orders while that node is down.", de: "billing bestätigt 10 weitere Bestellungen, während der Node aus ist.", es: "billing confirma 10 pedidos más mientras ese node está caído.", it: "billing conferma altri 10 ordini mentre quel node è inattivo.", fr: "billing acquitte 10 commandes de plus pendant que ce node est arrêté.", nl: "billing bevestigt 10 extra bestellingen terwijl die node uit is." },
        check: (s, st, memo) => {
          const down = st?.cluster?.nodes.some((n) => n.state === "down") ?? false;
          const c = s.clients.consumers.find((x) => x.name === "billing");
          const acked = c === undefined ? 0 : (st?.consumers[c.id]?.acked ?? 0);
          if (!down) { delete memo["ackedAtFailure"]; return false; }
          memo["ackedAtFailure"] ??= acked;
          return acked - (memo["ackedAtFailure"] ?? acked) >= 10;
        },
      },
    ],
    hint: {
      en: "Change the queue type to quorum in the inspector: its members spread over the nodes and elect a new leader. Stop a node in the cluster view.",
      de: "Ändere den Queue-Typ im Inspector auf quorum: Die Mitglieder verteilen sich auf die Nodes und wählen einen neuen Leader. Stoppe einen Node in der Cluster-Ansicht.",
      es: "Cambia el tipo de queue a quorum en el inspector: sus miembros se reparten entre los nodes y eligen un nuevo leader. Detén un node en la vista del cluster.",
      it: "Cambia il tipo di queue in quorum nell'inspector: i suoi membri si distribuiscono sui node ed eleggono un nuovo leader. Ferma un node nella vista del cluster.",
      fr: "Changez le type de queue en quorum dans l'inspector : ses membres se répartissent sur les nodes et élisent un nouveau leader. Arrêtez un node dans la vue du cluster.",
      nl: "Wijzig het queue-type in de inspector naar quorum: de leden verdelen zich over de nodes en kiezen een nieuwe leader. Stop een node in de clusterweergave.",
    },
    build: (v) => {
      const b = new ScenarioBuilder(v, "Training: failover");
      const [n1, n2, n3] = b.cluster([null, null, null]);
      const q = b.queue("orders", { node: n1 ?? null });
      b.producerTo("shop", q, { rate: 4, node: n2 ?? null });
      b.consumer("billing", q, { processingMs: 100, node: n3 ?? null });
      return b.done();
    },
  },
];

/** Which goals are met right now. */
export function checkGoals(task: TrainingTask, s: Scenario, st: SimState | null, memo: GoalMemo): boolean[] {
  return task.goals.map((g) => {
    try {
      return g.check(s, st, memo);
    } catch {
      return false;
    }
  });
}
