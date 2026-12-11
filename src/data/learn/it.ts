import type { LearnChapter } from "./types";

/** Percorso di apprendimento in italiano: rispecchia la struttura di en.ts. */
export const IT: LearnChapter[] = [
  {
    id: "intro",
    part: "basics",
    title: "Che cos'è RabbitMQ?",
    lead: "Un breve orientamento: che cos'è RabbitMQ, quali problemi risolve e quando conviene un altro strumento.",
    minutes: 4,
    sections: [
      {
        id: "what",
        title: "Un message broker",
        points: [
          "RabbitMQ è un message broker open source.",
          "Le applicazioni gli consegnano messaggi; lui li instrada, li conserva e li recapita.",
          "Parla diversi protocolli e funziona come singolo nodo o come cluster.",
        ],
        blocks: [
          { kind: "p", text: "RabbitMQ è un **message broker**: un server che accetta messaggi da alcune applicazioni e li consegna ad altre. È nato nel 2007, è scritto in Erlang ed è open source con licenza Mozilla Public License 2.0. Oggi lo mantiene un team di Broadcom insieme alla community." },
          { kind: "p", text: "I client si collegano tramite **AMQP 0-9-1**, il suo protocollo originale, e dalla 4.0 anche tramite **AMQP 1.0**. I plugin aggiungono **MQTT** per i dispositivi e **STOMP** per semplici client testuali, e il **protocollo stream** offre un accesso veloce agli stream. Esistono librerie client per praticamente ogni linguaggio." },
        ],
      },
      {
        id: "why",
        title: "Perché mettere un broker in mezzo",
        points: [
          "Mittenti e destinatari non devono più conoscersi né aspettarsi a vicenda.",
          "Le queue assorbono i picchi di carico; i consumer lavorano al proprio ritmo.",
          "Ack e confirm rendono affidabili i passaggi di consegna.",
        ],
        blocks: [
          { kind: "p", text: "Senza un broker, un negozio online che registra un ordine deve chiamare direttamente fatturazione, spedizione ed e-mail, e fallisce quando uno di questi servizi è giù o lento. Con un broker pubblica un solo messaggio, **order.created**, e prosegue. Ogni servizio prende la propria copia quando è pronto." },
          { kind: "list", items: [
            "**Disaccoppiamento:** i servizi si possono aggiungere, sostituire o riavviare senza toccare il mittente.",
            "**Buffer:** una raffica di messaggi aspetta in una queue invece di sovraccaricare i destinatari.",
            "**Distribuzione del lavoro:** più consumer condividono una queue e scalano insieme.",
            "**Consegna affidabile:** un messaggio lascia il broker solo quando un consumer lo ha confermato.",
          ] },
          { kind: "demo", demo: "pub-sub", text: "Un messaggio, più servizi: ogni subscriber riceve la propria copia." },
        ],
      },
      {
        id: "models",
        title: "Queue e stream",
        points: [
          "Una queue consegna ogni messaggio a un solo consumer e poi lo dimentica.",
          "Uno stream mantiene un log append-only che ogni consumer può leggere e rileggere.",
          "Il resto di questo percorso tratta entrambi, passo dopo passo.",
        ],
        blocks: [
          { kind: "p", text: "RabbitMQ offre due modi per conservare i messaggi. Una **queue** funziona come una lista di cose da fare: un consumer prende un messaggio, lo conferma e il messaggio sparisce. Le classic queue vivono su un nodo; le **quorum queue** si replicano su più nodi e sono la scelta sicura predefinita per i dati importanti. Uno **stream** funziona come un registro: i messaggi restano finché un limite di retention non li rimuove, e ogni consumer legge dalla propria posizione." },
          { kind: "diagram", diagram: "stream", caption: "Uno stream: un log, più lettori ciascuno alla propria posizione.", text: "Un producer aggiunge messaggi allo stream. Due consumer leggono lo stesso log in modo indipendente: uno dal primo offset, uno solo i messaggi nuovi." },
        ],
      },
      {
        id: "limits",
        title: "Quando conviene qualcos'altro",
        points: [
          "Un broker sposta messaggi; non è un database.",
          "I file grandi vanno in uno storage; invia invece un riferimento.",
          "Per analisi su storici lunghi aiuta uno stream o una piattaforma di log.",
        ],
        blocks: [
          { kind: "p", text: "Le queue sono pensate per restare corte. Se devi cercare, aggiornare o conservare dati per mesi, usa un database. I messaggi dovrebbero essere piccoli: dalla 4.0 il limite predefinito è 16 MiB, e i payload grandi rallentano tutto. Metti il file in un object storage e invia il suo indirizzo." },
          { kind: "box", box: "keep", title: "Da ricordare", body: ["Una queue in salute è corta. Una queue che cresce significa che i consumer non riescono a stare al passo, e questo merita un alert."] },
        ],
      },
      {
        id: "check",
        title: "Mettiti alla prova",
        points: ["Qual è la differenza tra una queue e uno stream?"],
        blocks: [
          { kind: "quiz", question: "Tre servizi hanno bisogno di ogni evento d'ordine, e un nuovo servizio di reportistica dovrà in seguito leggere anche tutti gli eventi passati. Cosa è più adatto?", options: ["Una classic queue da cui consumano tutti e quattro i servizi.", "Uno stream: ogni servizio legge lo stesso log dalla propria posizione, e i nuovi lettori possono partire dall'inizio.", "Inviare ogni evento tre volte dal negozio."], answer: 1, why: "I consumer di una stessa queue si contendono i messaggi, quindi ogni evento raggiunge solo uno di loro. Uno stream conserva gli eventi e permette a ogni lettore, anche a quelli successivi, di partire da dove vuole." },
        ],
      },
    ],
  },
  {
    id: "basics",
    part: "basics",
    title: "Il viaggio di un messaggio",
    lead: "Prima che qualsiasi funzione abbia senso, segui un messaggio dall'applicazione che lo invia a quella che lo elabora.",
    minutes: 6,
    sections: [
      {
        id: "broker",
        title: "Cosa fa un broker",
        points: [
          "Un broker disaccoppia chi invia un messaggio da chi lo riceve.",
          "Chi invia e chi riceve conoscono solo il broker, non si conoscono tra loro.",
          "Il broker conserva i messaggi finché qualcuno non li ha elaborati.",
        ],
        blocks: [
          { kind: "p", text: "Un message broker sta tra le applicazioni. Un lato consegna i messaggi, l'altro li prende quando ha capacità. Nessuno dei due deve essere online nello stesso momento e nessuno deve sapere quanti partner ci siano dall'altra parte." },
          { kind: "p", text: "RabbitMQ è un broker di questo tipo. Il suo protocollo principale è **AMQP 0-9-1**; dalla 4.0 parla nativamente anche AMQP 1.0, e i plugin aggiungono MQTT e STOMP. Questo simulatore modella prima di tutto la vista AMQP 0-9-1, perché ogni altro protocollo si riconduce agli stessi elementi di base." },
          { kind: "box", box: "keep", title: "Da ricordare", body: ["Il broker non è un database. È pensato per far passare i messaggi rapidamente: una queue che cresce all'infinito è un segnale di allarme, non una strategia di archiviazione."] },
        ],
      },
      {
        id: "path",
        title: "Producer, exchange, queue, consumer",
        points: [
          "I producer pubblicano su un exchange, mai direttamente in una queue.",
          "I binding dicono all'exchange quali queue ricevono una copia.",
          "I consumer leggono dalle queue e confermano ogni messaggio.",
        ],
        blocks: [
          { kind: "p", text: "Un **producer** pubblica un messaggio su un **exchange**. L'exchange non memorizza nulla: guarda la routing key del messaggio (a volte anche gli header) e la confronta con i suoi **binding**. Ogni binding che corrisponde mette una copia nella **queue** collegata. Un **consumer** iscritto a quella queue riceve il messaggio e lo conferma (ack) quando ha finito il lavoro." },
          { kind: "diagram", diagram: "path", caption: "Un messaggio in viaggio: pubblicazione, routing, consegna.", text: "Il producer checkout pubblica sull'exchange orders con la routing key order.created. Un binding da orders alla queue billing corrisponde a quella chiave, quindi la queue memorizza il messaggio. Poi la queue lo consegna al consumer invoice-worker." },
          { kind: "p", text: "Anche quando sembra che un producer scriva direttamente in una queue, c'è di mezzo un exchange: il **default exchange** (il suo nome è la stringa vuota) ha un binding implicito con ogni queue, che usa il nome della queue come routing key." },
          { kind: "demo", demo: "work-queue", text: "Guarda un producer e due consumer dividersi il lavoro di una sola queue." },
        ],
      },
      {
        id: "connections",
        title: "Connessioni e canali",
        points: [
          "Un'applicazione apre una sola connessione TCP verso il broker.",
          "Al suo interno, canali leggeri svolgono il lavoro vero e proprio.",
          "Prefetch, confirm e consumer appartengono a un canale.",
        ],
        blocks: [
          { kind: "p", text: "Aprire una connessione TCP è relativamente costoso, quindi le applicazioni mantengono una **connessione** di lunga durata e aprono più **canali** al suo interno. Ogni canale è una conversazione indipendente: un thread pubblica sul proprio canale mentre un altro consuma su un secondo canale." },
          { kind: "box", box: "note", title: "Nel simulatore", body: ["Connessioni e canali sono impliciti: ogni producer e consumer si comporta come un client con il proprio canale. Le impostazioni che vivono su un canale, come il prefetch o la modalità confirm, compaiono direttamente sul producer o sul consumer."] },
        ],
      },
      {
        id: "check",
        title: "Mettiti alla prova",
        points: ["Dove va per primo un messaggio quando un producer lo pubblica?"],
        blocks: [
          { kind: "quiz", question: "Un producer pubblica un messaggio con la routing key `report` e senza nome di exchange. Cosa succede?", options: ["Il messaggio viene scartato perché non è stato indicato nessun exchange.", "Il default exchange lo instrada alla queue chiamata `report`, se esiste.", "Il broker crea automaticamente una queue chiamata `report`."], answer: 1, why: "Il nome di exchange vuoto indica il default exchange. È collegato a ogni queue tramite il nome, quindi il messaggio arriva alla queue `report` se esiste, altrimenti è non instradabile." },
        ],
      },
    ],
  },
  {
    id: "exchanges",
    part: "basics",
    title: "Exchange e routing",
    lead: "Il tipo di exchange decide come vengono confrontate routing key e binding. Quattro tipi coprono quasi ogni esigenza di routing.",
    minutes: 9,
    sections: [
      {
        id: "direct",
        title: "Direct: corrispondenza esatta",
        points: [
          "Un exchange direct confronta la routing key con la binding key carattere per carattere.",
          "Più queue possono usare la stessa binding key; ognuna riceve una copia.",
          "Una queue può avere più binding.",
        ],
        blocks: [
          { kind: "p", text: "Un exchange **direct** consegna un messaggio a ogni queue la cui binding key è esattamente uguale alla routing key. È la scelta naturale quando un messaggio ha una sola categoria chiara, come un livello di log o un codice regione." },
          { kind: "diagram", diagram: "direct", caption: "I livelli di log come routing key.", text: "Il producer logger pubblica con la routing key error sull'exchange direct logs. La queue errors è collegata con la chiave error; la queue all-logs è collegata due volte, con error e con info. Entrambe le queue ricevono il messaggio." },
          { kind: "demo", demo: "routing-direct", text: "Instrada i livelli di log verso queue diverse." },
        ],
      },
      {
        id: "fanout",
        title: "Fanout: tutti ricevono una copia",
        points: [
          "Un exchange fanout ignora la routing key.",
          "Ogni queue collegata riceve ogni messaggio.",
          "Uso tipico: publish/subscribe, invalidazione della cache, aggiornamenti live.",
        ],
        blocks: [
          { kind: "p", text: "Un exchange **fanout** copia ogni messaggio in tutte le queue collegate e ignora del tutto le routing key. Aggiungere un subscriber significa dichiarare una nuova queue e collegarla; il producer non cambia." },
          { kind: "diagram", diagram: "fanout", caption: "Un tick di prezzo, tre subscriber indipendenti.", text: "Il producer prices pubblica sull'exchange fanout ticks. Le queue dashboard, archive e alerts sono collegate ad esso, e ognuna riceve la propria copia di ogni messaggio." },
          { kind: "demo", demo: "pub-sub", text: "Guarda un messaggio distribuirsi su più queue." },
        ],
      },
      {
        id: "topic",
        title: "Topic: pattern con wildcard",
        points: [
          "Le routing key sono parole separate da punti, come `eu.order.created`.",
          "`*` corrisponde a esattamente una parola, `#` a zero o più parole.",
          "Una queue collegata con `#` riceve tutto.",
        ],
        blocks: [
          { kind: "p", text: "Un exchange **topic** tratta le routing key come parole separate da punti e le binding key come pattern. Con `*` per esattamente una parola e `#` per un numero qualsiasi di parole, i consumer possono iscriversi proprio alla porzione di traffico che serve loro." },
          { kind: "diagram", diagram: "topic", caption: "Tre pattern contro una routing key.", text: "La routing key eu.order.created raggiunge tutte e tre le queue: eu-orders tramite il pattern eu.order.*, all-orders tramite *.order.* e audit tramite #." },
          { kind: "box", box: "keep", title: "Da ricordare", body: ["`*` sta per esattamente una parola e non attraversa mai un punto: `eu.*` corrisponde a `eu.order` ma non a `eu.order.created`. Usa `eu.#` per l'intero sottoalbero."] },
          { kind: "demo", demo: "topics", text: "Sperimenta con i pattern topic." },
        ],
      },
      {
        id: "headers",
        title: "Headers: corrispondenza sugli header del messaggio",
        points: [
          "Un exchange headers ignora la routing key e confronta gli header del messaggio.",
          "`x-match: all` richiede che ogni header corrisponda, `any` ne richiede uno.",
          "Dalla 3.10, `all-with-x` e `any-with-x` confrontano anche gli header che iniziano con `x-`.",
        ],
        blocks: [
          { kind: "p", text: "Un exchange **headers** instrada in base a coppie chiave-valore negli header del messaggio. Gli argomenti del binding elencano i valori attesi più `x-match`, che decide se devono essere presenti tutti o ne basta uno." },
          { kind: "box", box: "differs", title: "Differenza di versione", body: ["Gli header i cui nomi iniziano con `x-` sono ignorati da `all` e `any`. Le varianti `all-with-x` e `any-with-x` li includono; esistono da RabbitMQ 3.10."], feature: "exchange.headers.withX" },
          { kind: "demo", demo: "headers", text: "Instrada in base agli header di formato e regione." },
        ],
      },
      {
        id: "unroutable",
        title: "Quando nulla corrisponde",
        points: [
          "Per impostazione predefinita un messaggio non instradabile viene scartato in silenzio.",
          "Il flag `mandatory` lo restituisce invece al producer.",
          "Un alternate exchange lo raccoglie all'interno del broker.",
        ],
        blocks: [
          { kind: "p", text: "Se nessun binding corrisponde, il messaggio viene scartato e il producer non se ne accorge. Due strumenti evitano questa perdita silenziosa. Con il flag **mandatory** il broker rimanda il messaggio al producer (`basic.return`). Un **alternate exchange**, configurato sull'exchange, riceve ogni messaggio che l'exchange non sa instradare; la configurazione tipica è un exchange fanout con una queue catch-all dietro." },
          { kind: "diagram", diagram: "alternate", caption: "Attiva il livello per vedere dove finisce il messaggio refund non instradabile.", layers: { ae: "Alternate exchange" }, text: "Il producer pubblica con la routing key refund sull'exchange payments, che ha un binding solo per card. Senza alternate exchange il messaggio va perso. Con il livello attivo, payments lo inoltra al suo alternate exchange unrouted, un exchange fanout che lo consegna alla queue unrouted." },
          { kind: "demo", demo: "alternate-exchange", text: "Raccogli i messaggi non instradabili in un alternate exchange." },
          { kind: "demo", demo: "mandatory", text: "Riprendi i messaggi non instradabili con il flag mandatory." },
        ],
      },
      {
        id: "check",
        title: "Mettiti alla prova",
        points: ["Quale pattern corrisponde a quale routing key?"],
        blocks: [
          { kind: "quiz", question: "Un exchange topic ha un binding `stock.*.nyse`. Quale routing key corrisponde?", options: ["`stock.nyse`", "`stock.ibm.nyse`", "`stock.ibm.class-a.nyse`"], answer: 1, why: "`*` sta per esattamente una parola. `stock.ibm.nyse` ha una parola in quella posizione; la prima chiave non ne ha nessuna e la terza ne ha due." },
        ],
      },
    ],
  },
  {
    id: "delivery",
    part: "queues",
    title: "Queue e consegna",
    lead: "Una queue conserva i messaggi in ordine finché un consumer non li prende. Quanti ne consegna per volta e cosa succede quando l'elaborazione fallisce dipende da te.",
    minutes: 9,
    sections: [
      {
        id: "queues",
        title: "Cosa promette una queue",
        points: [
          "Una queue è ordinata: first in, first out, salvo l'uso delle priorità.",
          "Ogni messaggio va a un solo consumer della queue.",
          "Più consumer si dividono il lavoro a turno (round-robin).",
        ],
        blocks: [
          { kind: "p", text: "Una queue memorizza i messaggi in ordine di arrivo e consegna ognuno a esattamente uno dei suoi consumer. Con più consumer sulla stessa queue, RabbitMQ distribuisce i messaggi tra loro: è il classico pattern **work queue** per ripartire il carico." },
          { kind: "p", text: "Le queue hanno proprietà fissate alla dichiarazione: le queue **durable** sopravvivono al riavvio del broker, le queue **exclusive** appartengono a una sola connessione e le queue **auto-delete** spariscono quando se ne va l'ultimo consumer. Comportamenti come i limiti di lunghezza o il TTL dei messaggi si impostano con gli **argomenti** (`x-…`) oppure, in un cluster reale, con le policy." },
          { kind: "box", box: "note", title: "Tipi di queue", body: ["RabbitMQ offre classic queue, quorum queue e stream. Le classic queue vivono su un solo node; le quorum queue sono replicate; gli stream conservano i messaggi anche dopo la lettura. I capitoli seguenti trattano ciascun tipo."] },
        ],
      },
      {
        id: "acks",
        title: "Acknowledgement",
        points: [
          "Con l'ack manuale un messaggio resta riservato finché il consumer non lo conferma.",
          "`nack` o `reject` con requeue lo rimette nella queue.",
          "L'auto-ack rimuove il messaggio nel momento in cui viene inviato.",
        ],
        blocks: [
          { kind: "p", text: "Un messaggio consegnato è **unacknowledged** finché il consumer non invia `basic.ack`. Se il consumer va in crash o il suo canale si chiude prima, il broker rimette il messaggio in coda e lo consegna di nuovo con il flag `redelivered` impostato. Con `basic.nack` o `basic.reject` il consumer rifiuta esplicitamente un messaggio: con requeue torna nella queue, senza requeue viene scartato o inviato in dead letter." },
          { kind: "diagram", diagram: "ack", caption: "Consegna e acknowledgement; attiva il livello per vedere un messaggio rifiutato.", layers: { nack: "nack con requeue" }, text: "La queue tasks consegna un messaggio al consumer, che lo conferma dopo l'elaborazione; il messaggio viene poi rimosso. Con il livello attivo, il consumer risponde invece con nack e requeue, e il messaggio torna nella queue." },
          { kind: "box", box: "keep", title: "Da ricordare", body: ["L'auto-ack è veloce, ma un crash del consumer fa perdere tutti i messaggi che aveva ricevuto e non ancora elaborato. Usalo solo quando perdere messaggi è accettabile."] },
          { kind: "demo", demo: "auto-ack", text: "Confronta l'auto-ack con gli acknowledgement manuali." },
        ],
      },
      {
        id: "prefetch",
        title: "Prefetch: quanto è in volo",
        points: [
          "Il prefetch limita i messaggi unacknowledged per consumer.",
          "Un prefetch basso distribuisce il lavoro in modo equo; uno alto aumenta il throughput.",
          "Senza limite, un consumer può accaparrarsi l'intera queue.",
        ],
        blocks: [
          { kind: "p", text: "Il **prefetch count** (`basic.qos`) limita quanti messaggi unacknowledged un consumer può tenere. Quando il limite è raggiunto, il broker aspetta un ack prima di inviarne altri. Un consumer lento con prefetch 1 non blocca quindi messaggi su cui un consumer più veloce potrebbe già lavorare." },
          { kind: "table", head: ["Prefetch", "Effetto"], rows: [["1", "Distribuzione più equa, throughput più basso; adatto a job lunghi e irregolari."], ["da 10 a 300", "Intervallo comune per carichi costanti; i round trip di rete vengono nascosti."], ["illimitato", "Rischioso: il primo consumer può ricevere tutto e andare in out of memory."]] },
          { kind: "demo", demo: "prefetch", text: "Guarda un consumer veloce e uno lento con valori di prefetch diversi." },
        ],
      },
      {
        id: "consumers",
        title: "Scegliere quale consumer riceve un messaggio",
        points: [
          "La consumer priority privilegia alcuni consumer finché hanno capacità.",
          "Il single active consumer lascia leggere un solo consumer alla volta.",
          "Entrambi rendono più semplice ragionare sull'ordine della queue.",
        ],
        blocks: [
          { kind: "p", text: "Normalmente ogni consumer con capacità di prefetch libera riceve messaggi a turno. Con la **consumer priority** (`x-priority`) il broker serve prima i consumer ad alta priorità e passa agli altri solo quando sono occupati. Con **single active consumer** sulla queue, un solo consumer riceve i messaggi; gli altri restano in attesa come hot standby e subentrano quando se ne va, il che mantiene un ordine rigoroso." },
          { kind: "box", box: "differs", title: "Differenza di versione", body: ["Il single active consumer esiste per classic queue e quorum queue da RabbitMQ 3.8. Dalla 4.0, le quorum queue scelgono il consumer attivo in base alla consumer priority."], feature: "consumer.singleActive" },
          { kind: "demo", demo: "single-active-consumer", text: "Ferma il consumer attivo e guarda lo standby subentrare." },
          { kind: "demo", demo: "consumer-priority", text: "Privilegia un consumer rispetto a un altro." },
        ],
      },
      {
        id: "check",
        title: "Mettiti alla prova",
        points: ["Cosa succede ai messaggi unacknowledged quando un consumer scompare?"],
        blocks: [
          { kind: "quiz", question: "Un consumer con prefetch 10 tiene 10 messaggi unacknowledged e la sua connessione cade. Cosa succede a quei messaggi?", options: ["Vanno persi.", "Tornano nella queue e vengono consegnati di nuovo, contrassegnati come redelivered.", "Restano riservati finché lo stesso consumer non si riconnette."], answer: 1, why: "I messaggi unacknowledged sono solo riservati. Quando il canale si chiude, il broker li rimette in coda e la consegna successiva porta il flag redelivered, quindi i consumer dovrebbero essere idempotenti." },
        ],
      },
    ],
  },
  {
    id: "reliability",
    part: "queues",
    title: "Affidabilità",
    lead: "I messaggi possono andare persi in tre punti: all'ingresso, dentro il broker e all'uscita. Ogni punto ha la sua protezione.",
    minutes: 10,
    sections: [
      {
        id: "confirms",
        title: "Publisher confirms",
        points: [
          "In modalità confirm il broker conferma ogni messaggio pubblicato.",
          "Un ack significa che le queue si sono prese la responsabilità del messaggio.",
          "I messaggi non confermati vanno rinviati dal producer.",
        ],
        blocks: [
          { kind: "p", text: "Da `basic.publish` da solo un producer non può sapere se il suo messaggio è arrivato. In **modalità confirm** il broker risponde a ogni messaggio con `basic.ack` quando tutte le queue di destinazione lo hanno accettato (per le queue durable: scritto in modo sicuro), oppure con `basic.nack` se non è stato possibile. Il producer conserva i messaggi non confermati e li ripubblica dopo un timeout o una riconnessione." },
          { kind: "diagram", diagram: "confirms", caption: "Attiva il livello per vedere il confirm tornare indietro.", layers: { confirm: "Confirm" }, text: "Il producer pubblica sull'exchange orders, che instrada il messaggio alla quorum queue orders. Con il livello attivo, il broker rimanda poi basic.ack al producer." },
          { kind: "box", box: "keep", title: "Da ricordare", body: ["Confirm più ack manuali del consumer garantiscono una consegna at-least-once. Dopo un nuovo invio sono possibili duplicati, quindi i consumer devono poter gestire lo stesso messaggio due volte senza danni."] },
        ],
      },
      {
        id: "ttl",
        title: "Scadenza e limiti di lunghezza",
        points: [
          "`x-message-ttl` e la proprietà `expiration` fanno scadere i messaggi.",
          "`x-max-length` e `x-max-length-bytes` pongono un limite alla queue.",
          "`x-overflow` decide: scartare il più vecchio o rifiutare i nuovi messaggi.",
        ],
        blocks: [
          { kind: "p", text: "Un **time to live** rimuove i messaggi che hanno aspettato troppo, per l'intera queue (`x-message-ttl`) o per singolo messaggio (`expiration`). Un **limite di lunghezza** pone un tetto alla queue per numero di messaggi o per byte. Quando il limite è raggiunto, `x-overflow` decide cosa succede: `drop-head` scarta il messaggio più vecchio, `reject-publish` rifiuta quello nuovo (in modalità confirm il producer riceve un nack) e `reject-publish-dlx` invia inoltre il messaggio rifiutato in dead letter." },
          { kind: "box", box: "differs", title: "Differenza di versione", body: ["`reject-publish` esiste dalla 3.7 e `reject-publish-dlx` dalla 3.8. Le quorum queue supportano il TTL dei messaggi dalla 3.10."], feature: "queue.overflow.rejectPublishDlx" },
          { kind: "demo", demo: "ttl-expiry", text: "Lascia scadere i messaggi prima che li raggiunga un consumer lento." },
          { kind: "demo", demo: "overflow", text: "Riempi una queue con limite e confronta le modalità di overflow." },
        ],
      },
      {
        id: "dead-letter",
        title: "Dead lettering",
        points: [
          "I messaggi rifiutati, scaduti o in overflow possono essere ripubblicati su un dead-letter exchange.",
          "L'header `x-death` registra perché e quante volte.",
          "Un TTL sulla dead-letter queue trasforma tutto in un ciclo di retry.",
        ],
        blocks: [
          { kind: "p", text: "Una queue con `x-dead-letter-exchange` non si limita a scartare i messaggi a cui rinuncia. Li ripubblica su quell'exchange, eventualmente con una nuova routing key (`x-dead-letter-routing-key`). I motivi sono `rejected`, `expired`, `maxlen` e, per le quorum queue, `delivery_limit`. Ogni volta che succede, l'header `x-death` guadagna o aggiorna una voce con queue, motivo e conteggio." },
          { kind: "diagram", diagram: "dlx", caption: "Un ciclo di retry fatto di dead lettering e TTL.", layers: { "dead-letter": "Dead letter", retry: "Retry dopo il TTL" }, text: "I job vengono pubblicati sull'exchange work e memorizzati nella queue work, che li consegna al worker. Se il worker rifiuta un job senza requeue, la queue lo invia in dead letter a work.dlx, che lo memorizza in work.retry. Quella queue ha un TTL e invia in dead letter i messaggi scaduti di nuovo all'exchange work, così il job viene ritentato più tardi." },
          { kind: "box", box: "keep", title: "Da ricordare", body: ["Senza un limite, un job che fallisce sempre gira all'infinito. Controlla il conteggio in `x-death` nel consumer, oppure usa una quorum queue il cui delivery limit interrompe il ciclo."] },
          { kind: "demo", demo: "retry-dlx", text: "Costruisci un ciclo di retry con dead lettering e TTL." },
        ],
      },
      {
        id: "check",
        title: "Mettiti alla prova",
        points: ["Quale protezione copre quale parte del percorso?"],
        blocks: [
          { kind: "quiz", question: "Il tuo producer deve sapere che ogni ordine è arrivato in una queue durable. Cosa ti serve?", options: ["Il flag `mandatory`.", "I publisher confirms.", "Un dead-letter exchange."], answer: 1, why: "Solo i publisher confirms dicono al producer che il broker ha accettato un messaggio. `mandatory` segnala solo i messaggi non instradabili, e il dead lettering interviene dopo che un messaggio era già in una queue." },
        ],
      },
    ],
  },
  {
    id: "quorum",
    part: "queues",
    title: "Quorum queue",
    lead: "Una quorum queue mantiene una copia su più node e concorda ogni modifica a maggioranza. È la scelta predefinita quando conta la sicurezza dei dati.",
    minutes: 9,
    sections: [
      {
        id: "raft",
        title: "Replica a maggioranza",
        points: [
          "Ogni quorum queue ha un leader e dei follower su node diversi.",
          "Una modifica vale quando la maggioranza l'ha scritta.",
          "Tre membri tollerano un guasto, cinque ne tollerano due.",
        ],
        blocks: [
          { kind: "p", text: "Le quorum queue usano il protocollo di consenso **Raft**. Un membro è il **leader**: accetta pubblicazioni e consegne e invia ogni modifica ai **follower**. Una modifica è confermata (committed) quando la maggioranza dei membri l'ha scritta, quindi una minoranza di node guasti non causa perdita di dati. Se il leader si guasta, i membri rimasti ne eleggono uno nuovo." },
          { kind: "diagram", diagram: "quorum", caption: "Un leader, due follower su tre node.", layers: { replication: "Replica" }, text: "Tre node ospitano ciascuno un membro della quorum queue orders. Il membro sul node 1 è il leader. Con il livello attivo, accoda ogni modifica ai follower sul node 2 e sul node 3; una modifica è committed quando due membri su tre l'hanno ricevuta." },
          { kind: "box", box: "differs", title: "Differenza di versione", body: ["Le quorum queue esistono da RabbitMQ 3.8. Le classic mirrored queue, il vecchio approccio alla replica, sono state rimosse nella 4.0."], feature: "queue.quorum" },
        ],
      },
      {
        id: "poison",
        title: "Delivery limit e poison message",
        points: [
          "Le quorum queue contano quante volte un messaggio è stato restituito.",
          "Oltre il delivery limit viene inviato in dead letter o scartato.",
          "Dalla 4.0 il limite predefinito è 20.",
        ],
        blocks: [
          { kind: "p", text: "Un **poison message** manda in crash ogni consumer che lo tocca e ritorna ancora e ancora. Le quorum queue contano le consegne fallite e si fermano dopo `x-delivery-limit`: il messaggio viene inviato in dead letter con motivo `delivery_limit` oppure, senza dead-letter exchange, scartato." },
          { kind: "box", box: "differs", title: "Differenza di versione", body: ["Dalla 4.0 ogni quorum queue ha un delivery limit di 20, salvo che tu ne imposti un altro. Dalla 4.3 contano verso il limite solo `basic.reject` e la perdita di un canale o di una connessione; `basic.nack` e i consumer timeout aumentano invece `x-acquired-count`."], feature: "qq.deliveryLimitDefault20" },
          { kind: "demo", demo: "quorum-poison", text: "Guarda un poison message raggiungere il delivery limit." },
        ],
      },
      {
        id: "features",
        title: "Cosa fanno di diverso le quorum queue",
        points: [
          "I messaggi rimessi in coda vanno in fondo alla queue (dalla 3.10).",
          "Priorità: due livelli dalla 4.0, 32 livelli rigorosi dalla 4.3.",
          "Dalla 4.3, i delayed retry fanno attendere un messaggio restituito prima di consegnarlo di nuovo.",
        ],
        blocks: [
          { kind: "table", head: ["Aspetto", "Classic queue", "Quorum queue"], rows: [["Replica", "nessuna (un solo node)", "Raft, maggioranza dei membri"], ["Posizione dopo il requeue", "posizione originale", "in fondo alla queue (dalla 3.10)"], ["Poison message", "nessun limite integrato", "delivery limit, predefinito 20 dalla 4.0"], ["Priorità", "fino a 255 livelli con `x-max-priority`", "2 livelli (4.0), 32 livelli rigorosi (4.3)"], ["Non durable, exclusive", "possibile", "non supportato: sempre durable"]] },
          { kind: "box", box: "note", title: "Quando le classic queue vanno ancora bene", body: ["Le queue temporanee, exclusive o di risposta che possono andare perse al riavvio sono classic queue. Tutto ciò che deve sopravvivere al guasto di un node va in una quorum queue o in uno stream."] },
          { kind: "demo", demo: "classic-vs-quorum", text: "Esegui la stessa topologia con una classic queue e una quorum queue affiancate." },
          { kind: "demo", demo: "quorum-delayed-retry", text: "Prova i delayed retry su una quorum queue (4.3)." },
        ],
      },
      {
        id: "check",
        title: "Mettiti alla prova",
        points: ["Quanti guasti può sopportare una quorum queue?"],
        blocks: [
          { kind: "quiz", question: "Una quorum queue ha cinque membri. Quanti node possono guastarsi prima che smetta di accettare messaggi?", options: ["Uno", "Due", "Quattro"], answer: 1, why: "La maggioranza di cinque è tre. Con due membri fuori uso ne restano tre, che formano ancora una maggioranza; con tre fuori uso, la queue diventa non disponibile." },
        ],
      },
    ],
  },
  {
    id: "streams",
    part: "streams",
    title: "Stream",
    lead: "Uno stream è un log append-only. La lettura non rimuove nulla, quindi molti consumer possono leggere gli stessi messaggi, ciascuno alla propria posizione.",
    minutes: 9,
    sections: [
      {
        id: "log",
        title: "Un log al posto di una queue",
        points: [
          "I messaggi vengono aggiunti e ricevono un offset crescente.",
          "I consumer leggono senza rimuovere i messaggi.",
          "I dati vecchi spariscono solo tramite la retention.",
        ],
        blocks: [
          { kind: "p", text: "In una queue un messaggio consumato sparisce. In uno **stream** resta: ogni messaggio riceve un **offset**, un numero che cresce soltanto, e i consumer scorrono il log come lettori in un libro. Un nuovo consumer può partire dall'inizio e rileggere la storia, mentre un altro segue solo i messaggi nuovi." },
          { kind: "diagram", diagram: "stream", caption: "Due consumer, due posizioni nello stesso log.", text: "Il producer clicks aggiunge messaggi allo stream clickstream. Un consumer parte dall'offset first e legge la storia dall'offset 0; l'altro parte da next e riceve solo i messaggi aggiunti dopo la sua iscrizione. Nessuno dei due rimuove nulla." },
          { kind: "box", box: "differs", title: "Differenza di versione", body: ["Gli stream esistono da RabbitMQ 3.9."], feature: "queue.stream" },
        ],
      },
      {
        id: "offsets",
        title: "Da dove parte un consumer",
        points: [
          "`first`, `last`, `next`, un offset assoluto o un timestamp.",
          "Il broker può memorizzare la posizione di un consumer in base al nome.",
          "Dalla 4.4 uno stream può definire un punto di partenza predefinito.",
        ],
        blocks: [
          { kind: "p", text: "Un consumer sceglie il proprio inizio con `x-stream-offset`: `first` (il messaggio più vecchio ancora conservato), `last` (l'inizio dell'ultimo chunk), `next` (solo i messaggi nuovi), un numero oppure un istante nel tempo. I consumer che passano un nome possono far memorizzare al broker il proprio offset e riprendere da lì dopo un riavvio." },
          { kind: "list", items: ["`first`: rileggi tutto ciò che è ancora conservato.", "`last`: parti vicino alla fine, includendo il chunk più recente.", "`next`: ignora la storia, leggi solo ciò che arriva da ora in poi.", "un offset: riprendi esattamente da dove avevi lasciato.", "un timestamp: tutto da un certo istante in poi, con la granularità del chunk."] },
          { kind: "box", box: "differs", title: "Differenza di versione", body: ["Dalla 4.4 l'argomento `x-stream-initial-offset` imposta l'inizio per i consumer che non ne scelgono uno."], feature: "stream.initialOffset" },
          { kind: "demo", demo: "stream-replay", text: "Rileggi uno stream da offset diversi." },
        ],
      },
      {
        id: "retention",
        title: "Retention",
        points: [
          "Gli stream sono memorizzati in file di segment.",
          "`x-max-age` e `x-max-length-bytes` limitano ciò che viene conservato.",
          "La retention rimuove segment interi, mai singoli messaggi.",
        ],
        blocks: [
          { kind: "p", text: "Uno stream scrive i messaggi in **segment** di dimensione massima fissa (`x-stream-max-segment-size-bytes`). La **retention** limita il totale per età (`x-max-age`, per esempio `7D`) o per dimensione (`x-max-length-bytes`). Viene applicata segment per segment: il segment più vecchio viene eliminato solo quando è completamente fuori dal limite, quindi uno stream di solito conserva un po' più di quanto configurato." },
          { kind: "box", box: "keep", title: "Da ricordare", body: ["Uno stream senza alcun limite di retention cresce fino a riempire il disco. Imposta sempre almeno un limite."] },
          { kind: "demo", demo: "stream-retention", text: "Guarda i segment ruotare e quelli vecchi sparire." },
        ],
      },
      {
        id: "amqp",
        title: "Leggere uno stream via AMQP 0-9-1",
        points: [
          "I consumer devono impostare un prefetch e usare ack manuali.",
          "Gli ack restituiscono solo credito; non viene rimosso nulla.",
          "`basic.get` e il purge non sono disponibili sugli stream.",
        ],
        blocks: [
          { kind: "p", text: "I client AMQP 0-9-1 possono consumare da uno stream come da una queue, con poche regole: va impostato un prefetch, gli acknowledgement devono essere manuali e l'inizio si sceglie con l'argomento del consumer `x-stream-offset`. Un ack dice solo al broker che il consumer ha capacità per altri messaggi; il messaggio resta nel log." },
          { kind: "box", box: "more", title: "Per approfondire", body: ["Il protocollo stream dedicato è più veloce e offre funzioni come il sub-entry batching. Vedi la [documentazione sugli stream](https://www.rabbitmq.com/docs/streams)."] },
        ],
      },
      {
        id: "check",
        title: "Mettiti alla prova",
        points: ["Queue o stream?"],
        blocks: [
          { kind: "quiz", question: "Tre servizi devono elaborare ciascuno ogni evento di ordine, e un nuovo servizio deve poter leggere gli eventi della settimana scorsa. Cosa è più adatto?", options: ["Una classic queue con tre consumer.", "Uno stream con una retention di almeno sette giorni.", "Tre quorum queue dietro un exchange fanout."], answer: 1, why: "Uno stream permette a ogni servizio di leggere tutti gli eventi in modo indipendente e ai nuovi arrivati di rileggere la storia. Anche tre queue darebbero una copia a ogni servizio, ma un nuovo servizio non potrebbe vedere gli eventi passati." },
        ],
      },
    ],
  },
  {
    id: "super-streams",
    part: "streams",
    title: "Super stream e filtri",
    lead: "Quando un solo stream non basta, un super stream distribuisce il carico su più partition. I filtri permettono ai consumer di saltare i dati che non servono.",
    minutes: 8,
    sections: [
      {
        id: "partitions",
        title: "Partition",
        points: [
          "Un super stream è un insieme di stream normali dietro un unico exchange.",
          "Un hash della routing key sceglie la partition.",
          "L'ordine è mantenuto per partition, non su tutte.",
        ],
        blocks: [
          { kind: "p", text: "Un **super stream** è uno stream logico composto da più stream di partition. RabbitMQ lo memorizza come un exchange direct più uno stream per ogni partition. Il client producer calcola l'hash di una routing key, di solito una chiave di business come l'id di un cliente, per scegliere la partition: così tutti i messaggi di un cliente finiscono nella stessa partition e mantengono l'ordine." },
          { kind: "diagram", diagram: "superstream", caption: "Tre partition, due consumer dello stesso gruppo.", text: "Il producer calcola l'hash dell'id cliente e pubblica tramite il super stream invoices in una di tre partition, da invoices-0 a invoices-2. Due consumer condividono il nome billing: ogni partition ha esattamente un consumer attivo, quindi billing #1 legge le partition 0 e 2 e billing #2 legge la partition 1." },
          { kind: "box", box: "differs", title: "Differenza di versione", body: ["I super stream esistono da RabbitMQ 3.11."], feature: "stream.superStream" },
        ],
      },
      {
        id: "sac",
        title: "Single active consumer per partition",
        points: [
          "I consumer con lo stesso nome formano un gruppo.",
          "Ogni partition è letta da esattamente un membro del gruppo.",
          "Se un membro se ne va, le sue partition passano agli altri.",
        ],
        blocks: [
          { kind: "p", text: "Per elaborare un super stream in parallelo senza perdere l'ordine, i consumer usano il **single active consumer** con un nome condiviso. Il broker assegna ogni partition a un membro; gli altri restano inattivi per quella partition. Scalare significa aggiungere membri fino al numero di partition." },
          { kind: "demo", demo: "super-stream", text: "Instrada per chiave nelle partition e ferma un consumer per vedere il ribilanciamento." },
        ],
      },
      {
        id: "filtering",
        title: "Filtri",
        points: [
          "I producer etichettano i messaggi con un valore di filtro.",
          "Il broker salta i chunk che non contengono nessun valore richiesto.",
          "Il client scarta comunque il resto non corrispondente di un chunk.",
        ],
        blocks: [
          { kind: "p", text: "Gli stream inviano i dati in **chunk**. Con il filtro, il producer allega un valore di filtro (`x-stream-filter-value`), per esempio una regione, e ogni chunk registra quali valori contiene. Un consumer che chiede `eu` riceve solo i chunk che contengono almeno un messaggio `eu`. Poiché un chunk viene consegnato per intero, il client deve scartare da solo gli altri messaggi." },
          { kind: "box", box: "keep", title: "Da ricordare", body: ["Il filtro risparmia traffico di rete, non garantisce la correttezza: controlla sempre il valore anche nel consumer. Il simulatore mostra questi scarti lato client nella trace."] },
          { kind: "box", box: "differs", title: "Differenza di versione", body: ["Il filtro sui chunk esiste dalla 3.13. I client AMQP 1.0 possono filtrare sulle proprietà del messaggio dalla 4.1 e con espressioni SQL dalla 4.2."], feature: "stream.filter.bloom" },
          { kind: "demo", demo: "stream-filter", text: "Filtra uno stream per regione." },
        ],
      },
      {
        id: "check",
        title: "Mettiti alla prova",
        points: ["Quanti consumer possono lavorare contemporaneamente su un super stream?"],
        blocks: [
          { kind: "quiz", question: "Un super stream ha tre partition e cinque consumer condividono un nome con single active consumer. Quanti di loro ricevono messaggi?", options: ["Tutti e cinque", "Tre", "Uno"], answer: 1, why: "Ogni partition ha esattamente un consumer attivo, quindi lavorano al massimo tre membri contemporaneamente. Gli altri due aspettano e subentrano se un consumer attivo se ne va." },
        ],
      },
    ],
  },
  {
    id: "cluster",
    part: "cluster",
    title: "Cluster",
    lead: "Un cluster RabbitMQ è un gruppo di node che condividono utenti, exchange e definizioni delle queue. Quali dati sopravvivono a un guasto dipende dal tipo di queue.",
    minutes: 8,
    sections: [
      {
        id: "nodes",
        title: "I node e cosa condividono",
        points: [
          "Tutti i node conoscono tutti gli exchange, i binding, gli utenti e le policy.",
          "Il contenuto delle queue vive solo dove vivono i membri della queue.",
          "I client possono connettersi a qualsiasi node.",
        ],
        blocks: [
          { kind: "p", text: "In un cluster, i **metadati** come exchange, binding e definizioni delle queue sono replicati su ogni node. I **messaggi** di una queue no: una classic queue vive su un solo node, una quorum queue e uno stream sui node dei loro membri. Un client connesso a un node qualsiasi può raggiungere qualsiasi queue; il cluster inoltra internamente." },
          { kind: "box", box: "differs", title: "Differenza di versione", body: ["Lo store dei metadati è passato da Mnesia a Khepri, uno store basato su Raft: sperimentale nella 3.13, predefinito per i nuovi cluster nella 4.2 e unico store dalla 4.3. Con Khepri le strategie di gestione delle partizioni di Mnesia non si applicano più."], feature: "metadata.khepri" },
        ],
      },
      {
        id: "failure",
        title: "Quando un node si guasta",
        points: [
          "I follower notano la mancanza di heartbeat ed eleggono un nuovo leader.",
          "Il nuovo leader ha ogni messaggio committed.",
          "Una classic queue sul node guasto non è disponibile finché non torna.",
        ],
        blocks: [
          { kind: "p", text: "I membri di una quorum queue si scambiano heartbeat. Quando il leader smette di rispondere, un follower avvia un'elezione per un nuovo **term**; il membro che ottiene la maggioranza dei voti diventa leader e prosegue. I messaggi che la maggioranza aveva scritto non vanno persi. Le classic queue non hanno un meccanismo simile: i loro dati sono non disponibili finché il loro node è fermo." },
          { kind: "diagram", diagram: "cluster", caption: "Attiva il livello per far guastare il node del leader.", layers: { failure: "Il node 1 si guasta" }, text: "Normalmente il leader sul node 1 invia heartbeat ai follower sul node 2 e sul node 3. Con il livello attivo, il node 1 è fermo: il follower sul node 3 vota per il node 2, che diventa il nuovo leader e continua a replicare sul node 3." },
          { kind: "box", box: "note", title: "In arrivo nel simulatore", body: ["La simulazione del cluster con node arrestabili, partizioni di rete e term Raft visibili è in costruzione. Le demo sul cluster si sbloccheranno quando sarà pronta."] },
          { kind: "demo", demo: "quorum-failover", text: "Ferma il node del leader e guarda l'elezione." },
        ],
      },
      {
        id: "partitions",
        title: "Partizioni di rete",
        points: [
          "Una partizione divide il cluster in gruppi che non si vedono tra loro.",
          "Solo il lato con la maggioranza mantiene disponibile una quorum queue.",
          "Un numero dispari di node evita i pareggi.",
        ],
        blocks: [
          { kind: "p", text: "In una **partizione di rete** tutti i node sono attivi, ma alcuni non riescono a raggiungere gli altri. Per le quorum queue e gli stream la regola è semplice: il lato che detiene la maggioranza dei membri di una queue continua a lavorare, il lato di minoranza smette di servire quella queue. Per questo i cluster di solito hanno tre o cinque node distribuiti su più availability zone." },
          { kind: "demo", demo: "network-partition", text: "Taglia la rete tra i node e guarda quale lato continua a funzionare." },
        ],
      },
      {
        id: "check",
        title: "Mettiti alla prova",
        points: ["Quali dati sopravvivono al guasto di un node?"],
        blocks: [
          { kind: "quiz", question: "Un cluster di tre node perde un node. Quale queue non è più disponibile?", options: ["Una quorum queue con membri su tutti e tre i node.", "Una classic queue che viveva sul node guasto.", "Uno stream con repliche su tutti e tre i node."], answer: 1, why: "Le quorum queue e gli stream hanno ancora la maggioranza dei loro membri. La classic queue esisteva solo sul node guasto." },
        ],
      },
    ],
  },
  {
    id: "glossary",
    part: "appendix",
    title: "Glossario",
    lead: "Brevi definizioni dei termini usati nel simulatore e in questo percorso di apprendimento.",
    minutes: 4,
    sections: [
      {
        id: "terms",
        title: "Termini",
        points: ["Il vocabolario di RabbitMQ in un unico posto."],
        blocks: [
          {
            kind: "terms",
            terms: [
              ["Acknowledgement (ack)", "La conferma del consumer che un messaggio è stato elaborato; solo allora la queue lo rimuove."],
              ["Alternate exchange", "Un exchange che riceve i messaggi che un altro exchange non sa instradare."],
              ["Binding", "Una regola che collega un exchange a una queue o a un altro exchange, con una binding key o argomenti sugli header."],
              ["Canale", "Una sessione leggera all'interno di una connessione; prefetch, confirm e consumer appartengono ad essa."],
              ["Chunk", "Un gruppo di messaggi di uno stream che viene memorizzato e consegnato come un'unità."],
              ["Consumer", "Un'applicazione iscritta a una queue o a uno stream."],
              ["Dead-letter exchange", "L'exchange su cui una queue ripubblica i messaggi rifiutati, scaduti o in overflow."],
              ["Delivery limit", "Il numero di consegne fallite dopo il quale una quorum queue rinuncia a un messaggio."],
              ["Exchange", "Riceve i messaggi pubblicati e li instrada alle queue in base al suo tipo e ai binding."],
              ["Offset", "La posizione di un messaggio in uno stream; cresce soltanto."],
              ["Prefetch", "Il numero massimo di messaggi unacknowledged che un consumer può tenere."],
              ["Producer", "Un'applicazione che pubblica messaggi."],
              ["Publisher confirm", "La conferma del broker a un producer che un messaggio è stato accettato."],
              ["Queue", "Un buffer ordinato da cui ogni messaggio va a un solo consumer."],
              ["Quorum queue", "Una queue replicata che concorda le modifiche a maggioranza (Raft)."],
              ["Retention", "La regola che decide quanti dati conserva uno stream, per età o dimensione."],
              ["Routing key", "Una stringa che il producer imposta su un messaggio; gli exchange la confrontano con le binding key."],
              ["Single active consumer", "Un solo consumer di una queue o di una partition riceve i messaggi; gli altri aspettano."],
              ["Stream", "Un log append-only che i consumer leggono senza rimuovere i messaggi."],
              ["Super stream", "Uno stream partizionato: più stream dietro un unico exchange."],
              ["TTL", "Time to live: quanto a lungo un messaggio può attendere prima di scadere."],
            ],
          },
        ],
      },
    ],
  },
];
