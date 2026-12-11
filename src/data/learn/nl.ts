import type { LearnChapter } from "./types";

/** Dutch learning path: mirrors the structure of en.ts. */
export const NL: LearnChapter[] = [
  {
    id: "intro",
    part: "basics",
    title: "Wat is RabbitMQ?",
    lead: "Een korte oriëntatie: wat RabbitMQ is, welke problemen het oplost en wanneer een ander hulpmiddel beter past.",
    minutes: 4,
    sections: [
      {
        id: "what",
        title: "Een message broker",
        points: [
          "RabbitMQ is een open-source message broker.",
          "Applicaties geven hem messages; hij routeert, bewaart en levert ze af.",
          "Hij spreekt meerdere protocollen en draait als losse node of als cluster.",
        ],
        blocks: [
          { kind: "p", text: "RabbitMQ is een **message broker**: een server die messages van de ene applicatie aanneemt en ze aan andere aflevert. Hij verscheen in 2007, is geschreven in Erlang en is open source onder de Mozilla Public License 2.0. Tegenwoordig onderhoudt een team bij Broadcom hem samen met de community." },
          { kind: "p", text: "Clients verbinden via **AMQP 0-9-1**, het oorspronkelijke protocol, en sinds 4.0 ook via **AMQP 1.0**. Plugins voegen **MQTT** voor apparaten en **STOMP** voor eenvoudige tekstclients toe, en het **stream-protocol** geeft snelle toegang tot streams. Er zijn clientbibliotheken voor vrijwel elke programmeertaal." },
        ],
      },
      {
        id: "why",
        title: "Waarom een broker ertussen",
        points: [
          "Afzenders en ontvangers hoeven elkaar niet meer te kennen of op elkaar te wachten.",
          "Queues vangen piekbelasting op; consumers werken in hun eigen tempo.",
          "Acknowledgements en confirms maken overdrachten betrouwbaar.",
        ],
        blocks: [
          { kind: "p", text: "Zonder broker moet een webshop die een bestelling plaatst rechtstreeks facturatie, verzending en e-mail aanroepen, en dat mislukt als een van die diensten uitvalt of traag is. Met een broker publiceert de shop één message, **order.created**, en gaat verder. Elke dienst haalt zijn kopie op zodra hij er klaar voor is." },
          { kind: "list", items: [
            "**Ontkoppeling:** diensten kunnen worden toegevoegd, vervangen of herstart zonder de afzender aan te passen.",
            "**Buffering:** een golf messages wacht in een queue in plaats van de ontvangers te overbelasten.",
            "**Werkverdeling:** meerdere consumers delen één queue en schalen samen op.",
            "**Betrouwbare overdracht:** een message verlaat de broker pas als een consumer hem heeft bevestigd.",
          ] },
          { kind: "demo", demo: "pub-sub", text: "Eén message, meerdere diensten: elke abonnee krijgt een eigen kopie." },
        ],
      },
      {
        id: "models",
        title: "Queues en streams",
        points: [
          "Een queue geeft elke message aan één consumer en vergeet hem daarna.",
          "Een stream houdt een append-only log bij die elke consumer kan lezen en opnieuw afspelen.",
          "De rest van dit leerpad behandelt beide, stap voor stap.",
        ],
        blocks: [
          { kind: "p", text: "RabbitMQ biedt twee manieren om messages te bewaren. Een **queue** werkt als een takenlijst: een consumer pakt een message, bevestigt hem en weg is hij. Classic queues staan op één node; **quorum queues** repliceren naar meerdere nodes en zijn de veilige standaard voor belangrijke gegevens. Een **stream** werkt als een logboek: messages blijven staan tot een retentielimiet ze verwijdert, en elke consumer leest vanaf zijn eigen positie." },
          { kind: "diagram", diagram: "stream", caption: "Een stream: één log, meerdere lezers op hun eigen positie.", text: "Een producer voegt messages toe aan de stream. Twee consumers lezen onafhankelijk dezelfde log: de een vanaf de eerste offset, de ander alleen nieuwe messages." },
        ],
      },
      {
        id: "limits",
        title: "Wanneer iets anders beter past",
        points: [
          "Een broker verplaatst messages; hij is geen database.",
          "Grote bestanden horen in opslag; stuur in plaats daarvan een verwijzing.",
          "Voor analyses over een lange geschiedenis helpt een stream of een logplatform.",
        ],
        blocks: [
          { kind: "p", text: "Queues zijn gemaakt om kort te blijven. Als je gegevens wilt doorzoeken, bijwerken of maandenlang bewaren, gebruik dan een database. Messages horen klein te zijn: vanaf 4.0 is de standaardlimiet 16 MiB, en grote payloads vertragen alles. Zet het bestand in object storage en stuur het adres." },
          { kind: "box", box: "keep", title: "Onthoud", body: ["Een gezonde queue is kort. Een groeiende queue betekent dat de consumers het niet bijhouden, en dat is een alert waard."] },
        ],
      },
      {
        id: "check",
        title: "Test jezelf",
        points: ["Wat is het verschil tussen een queue en een stream?"],
        blocks: [
          { kind: "quiz", question: "Drie diensten hebben elk order-event nodig, en een nieuwe rapportagedienst moet later ook alle eerdere events lezen. Wat past het best?", options: ["Eén classic queue waaruit alle vier de diensten consumeren.", "Een stream: elke dienst leest dezelfde log op zijn eigen positie, en nieuwe lezers kunnen bij het begin starten.", "Elk event drie keer vanuit de shop versturen."], answer: 1, why: "Consumers van één queue concurreren om messages, dus elk event bereikt maar één van hen. Een stream bewaart de events en laat elke lezer, ook latere, beginnen waar hij wil." },
        ],
      },
    ],
  },
  {
    id: "basics",
    part: "basics",
    title: "Hoe een message reist",
    lead: "Voordat een feature zin heeft, volg je één message van de applicatie die hem verstuurt naar de applicatie die hem verwerkt.",
    minutes: 6,
    sections: [
      {
        id: "broker",
        title: "Wat een broker doet",
        points: [
          "Een broker ontkoppelt de afzender van een message van de ontvangers.",
          "Afzenders en ontvangers kennen alleen de broker, niet elkaar.",
          "De broker bewaart messages tot iemand ze heeft verwerkt.",
        ],
        blocks: [
          { kind: "p", text: "Een message broker staat tussen applicaties in. De ene kant levert messages af, de andere kant haalt ze op als daar ruimte voor is. Beide kanten hoeven niet tegelijk online te zijn en hoeven niet te weten hoeveel partners er aan de andere kant zijn." },
          { kind: "p", text: "RabbitMQ is zo'n broker. Het kernprotocol is **AMQP 0-9-1**; sinds 4.0 spreekt hij ook native AMQP 1.0 en plugins voegen MQTT en STOMP toe. Deze simulator modelleert eerst het AMQP 0-9-1-beeld, omdat elk ander protocol op dezelfde bouwstenen wordt afgebeeld." },
          { kind: "box", box: "keep", title: "Onthoud", body: ["De broker is geen database. Hij is gebouwd om messages snel door te geven; een queue die eindeloos groeit is een waarschuwingssignaal, geen opslagstrategie."] },
        ],
      },
      {
        id: "path",
        title: "Producer, exchange, queue, consumer",
        points: [
          "Producers publiceren naar een exchange, nooit rechtstreeks in een queue.",
          "Bindings bepalen welke queues een kopie krijgen.",
          "Consumers lezen uit queues en bevestigen elke message.",
        ],
        blocks: [
          { kind: "p", text: "Een **producer** publiceert een message naar een **exchange**. De exchange slaat niets op: hij kijkt naar de routing key van de message (soms ook naar de headers) en vergelijkt die met zijn **bindings**. Elke binding die past, zet een kopie in de gebonden **queue**. Een **consumer** die op die queue is geabonneerd ontvangt de message en bevestigt hem zodra het werk klaar is." },
          { kind: "diagram", diagram: "path", caption: "Eén message onderweg: publiceren, routeren, afleveren.", text: "De producer checkout publiceert naar de exchange orders met de routing key order.created. Een binding van orders naar de queue billing past bij die key, dus de queue slaat de message op. Daarna levert de queue hem af bij de consumer invoice-worker." },
          { kind: "p", text: "Ook als het lijkt alsof een producer rechtstreeks in een queue schrijft, is er een exchange in het spel: de **default exchange** (met de lege string als naam) heeft een impliciete binding naar elke queue, met de queuenaam als routing key." },
          { kind: "demo", demo: "work-queue", text: "Zie hoe één producer en twee consumers het werk van één queue delen." },
        ],
      },
      {
        id: "connections",
        title: "Connections en channels",
        points: [
          "Een applicatie opent één TCP-connection naar de broker.",
          "Daarbinnen dragen lichtgewicht channels het eigenlijke werk.",
          "Prefetch, confirms en consumers horen bij een channel.",
        ],
        blocks: [
          { kind: "p", text: "Een TCP-connection openen is relatief duur, dus applicaties houden één langlevende **connection** aan en openen daarbinnen meerdere **channels**. Elk channel is een zelfstandig gesprek: de ene thread publiceert op zijn eigen channel terwijl een andere op een tweede channel consumeert." },
          { kind: "box", box: "note", title: "In de simulator", body: ["Connections en channels zijn impliciet: elke producer en consumer gedraagt zich als een client met een eigen channel. Instellingen die bij een channel horen, zoals prefetch of confirm mode, staan direct bij de producer of consumer."] },
        ],
      },
      {
        id: "check",
        title: "Test jezelf",
        points: ["Waar gaat een message eerst heen als een producer hem publiceert?"],
        blocks: [
          { kind: "quiz", question: "Een producer publiceert een message met de routing key `report` en zonder exchangenaam. Wat gebeurt er?", options: ["De message wordt weggegooid omdat er geen exchange is opgegeven.", "De default exchange routeert hem naar de queue met de naam `report`, als die queue bestaat.", "De broker maakt automatisch een queue met de naam `report` aan."], answer: 1, why: "De lege exchangenaam betekent de default exchange. Die is op naam aan elke queue gebonden, dus de message komt in de queue `report` als die bestaat en is anders unroutable." },
        ],
      },
    ],
  },
  {
    id: "exchanges",
    part: "basics",
    title: "Exchanges en routing",
    lead: "Het exchange-type bepaalt hoe routing keys en bindings worden vergeleken. Vier types dekken bijna elke routingbehoefte.",
    minutes: 9,
    sections: [
      {
        id: "direct",
        title: "Direct: exacte match",
        points: [
          "Een direct exchange vergelijkt de routing key teken voor teken met de binding key.",
          "Meerdere queues mogen dezelfde binding key gebruiken; elke queue krijgt een kopie.",
          "Een queue mag meerdere bindings hebben.",
        ],
        blocks: [
          { kind: "p", text: "Een **direct** exchange levert een message af bij elke queue waarvan de binding key exact gelijk is aan de routing key. Het is de logische keuze als een message één duidelijke categorie heeft, zoals een logniveau of een regiocode." },
          { kind: "diagram", diagram: "direct", caption: "Logniveaus als routing keys.", text: "De producer logger publiceert met de routing key error naar de direct exchange logs. De queue errors is gebonden met de key error; de queue all-logs is twee keer gebonden, met error en met info. Beide queues ontvangen de message." },
          { kind: "demo", demo: "routing-direct", text: "Routeer logniveaus naar verschillende queues." },
        ],
      },
      {
        id: "fanout",
        title: "Fanout: iedereen krijgt een kopie",
        points: [
          "Een fanout exchange negeert de routing key.",
          "Elke gebonden queue ontvangt elke message.",
          "Typisch gebruik: publish/subscribe, cache-invalidatie, live-updates.",
        ],
        blocks: [
          { kind: "p", text: "Een **fanout** exchange kopieert elke message naar alle gebonden queues en negeert routing keys volledig. Een abonnee toevoegen betekent een nieuwe queue declareren en binden; de producer verandert niet." },
          { kind: "diagram", diagram: "fanout", caption: "Eén koersupdate, drie onafhankelijke abonnees.", text: "De producer prices publiceert naar de fanout exchange ticks. De queues dashboard, archive en alerts zijn eraan gebonden en elk ontvangt een eigen kopie van elke message." },
          { kind: "demo", demo: "pub-sub", text: "Zie hoe één message zich verspreidt naar meerdere queues." },
        ],
      },
      {
        id: "topic",
        title: "Topic: patronen met wildcards",
        points: [
          "Routing keys zijn woorden gescheiden door punten, zoals `eu.order.created`.",
          "`*` komt overeen met precies één woord, `#` met nul of meer woorden.",
          "Een queue die met `#` is gebonden ontvangt alles.",
        ],
        blocks: [
          { kind: "p", text: "Een **topic** exchange behandelt routing keys als woorden gescheiden door punten en binding keys als patronen. Met `*` voor precies één woord en `#` voor een willekeurig aantal woorden kunnen consumers zich abonneren op precies het stuk verkeer dat ze nodig hebben." },
          { kind: "diagram", diagram: "topic", caption: "Drie patronen tegen één routing key.", text: "De routing key eu.order.created bereikt alle drie de queues: eu-orders via het patroon eu.order.*, all-orders via *.order.* en audit via #." },
          { kind: "box", box: "keep", title: "Onthoud", body: ["`*` staat voor precies één woord en overspant nooit een punt: `eu.*` past bij `eu.order` maar niet bij `eu.order.created`. Gebruik `eu.#` voor de hele deelboom."] },
          { kind: "demo", demo: "topics", text: "Experimenteer met topic-patronen." },
        ],
      },
      {
        id: "headers",
        title: "Headers: matchen op message headers",
        points: [
          "Een headers exchange negeert de routing key en vergelijkt message headers.",
          "`x-match: all` vereist dat elke header past, `any` er één.",
          "Vanaf 3.10 vergelijken `all-with-x` en `any-with-x` ook headers die met `x-` beginnen.",
        ],
        blocks: [
          { kind: "p", text: "Een **headers** exchange routeert op key-valuepaar in de message headers. De binding arguments noemen de verwachte waarden plus `x-match`, dat bepaalt of ze allemaal of slechts één ervan aanwezig moeten zijn." },
          { kind: "box", box: "differs", title: "Versieverschil", body: ["Headers waarvan de naam met `x-` begint worden door `all` en `any` genegeerd. De varianten `all-with-x` en `any-with-x` nemen ze wel mee; ze bestaan vanaf RabbitMQ 3.10."], feature: "exchange.headers.withX" },
          { kind: "demo", demo: "headers", text: "Routeer op format- en region-headers." },
        ],
      },
      {
        id: "unroutable",
        title: "Als niets past",
        points: [
          "Een unroutable message wordt standaard stilletjes weggegooid.",
          "De `mandatory` flag stuurt hem in plaats daarvan terug naar de producer.",
          "Een alternate exchange vangt hem op binnen de broker.",
        ],
        blocks: [
          { kind: "p", text: "Als geen enkele binding past, wordt de message weggegooid en merkt de producer daar niets van. Twee middelen voorkomen dat stille verlies. Met de **mandatory** flag stuurt de broker de message terug naar de producer (`basic.return`). Een **alternate exchange**, ingesteld op de exchange, ontvangt elke message die de exchange niet kan routeren; een fanout exchange met een catch-all queue erachter is de gebruikelijke opzet." },
          { kind: "diagram", diagram: "alternate", caption: "Zet de laag aan om te zien waar de unroutable refund heen gaat.", layers: { ae: "Alternate exchange" }, text: "De producer publiceert met de routing key refund naar de exchange payments, die alleen een binding voor card heeft. Zonder alternate exchange gaat de message verloren. Met de laag aan stuurt payments hem door naar zijn alternate exchange unrouted, een fanout exchange die hem aflevert bij de queue unrouted." },
          { kind: "demo", demo: "alternate-exchange", text: "Vang unroutable messages op in een alternate exchange." },
          { kind: "demo", demo: "mandatory", text: "Krijg unroutable messages terug met de mandatory flag." },
        ],
      },
      {
        id: "check",
        title: "Test jezelf",
        points: ["Welk patroon past bij welke routing key?"],
        blocks: [
          { kind: "quiz", question: "Een topic exchange heeft een binding `stock.*.nyse`. Welke routing key past?", options: ["`stock.nyse`", "`stock.ibm.nyse`", "`stock.ibm.class-a.nyse`"], answer: 1, why: "`*` staat voor precies één woord. `stock.ibm.nyse` heeft op die plek één woord; de eerste key heeft er geen en de derde twee." },
        ],
      },
    ],
  },
  {
    id: "delivery",
    part: "queues",
    title: "Queues en aflevering",
    lead: "Een queue bewaart messages op volgorde tot een consumer ze ophaalt. Hoeveel hij er tegelijk uitgeeft en wat er gebeurt als de verwerking mislukt, bepaal jij.",
    minutes: 9,
    sections: [
      {
        id: "queues",
        title: "Wat een queue belooft",
        points: [
          "Een queue is geordend: first in, first out, tenzij priorities gelden.",
          "Elke message gaat naar één consumer van de queue.",
          "Meerdere consumers delen het werk round-robin.",
        ],
        blocks: [
          { kind: "p", text: "Een queue bewaart messages in volgorde van binnenkomst en geeft elke message aan precies één van zijn consumers. Met meerdere consumers op dezelfde queue verdeelt RabbitMQ de messages onder hen. Dat is het klassieke **work queue**-patroon om belasting te spreiden." },
          { kind: "p", text: "Queues hebben eigenschappen die bij het declareren vastliggen: **durable** queues overleven een herstart van de broker, **exclusive** queues horen bij één connection en **auto-delete** queues verdwijnen als hun laatste consumer weggaat. Gedrag zoals lengtelimieten of een message TTL stel je in via **arguments** (`x-…`) of, in een echt cluster, via policies." },
          { kind: "box", box: "note", title: "Queuetypes", body: ["RabbitMQ kent classic queues, quorum queues en streams. Classic queues leven op één node; quorum queues zijn gerepliceerd; streams bewaren messages ook nadat ze gelezen zijn. De volgende hoofdstukken behandelen elk type."] },
        ],
      },
      {
        id: "acks",
        title: "Acknowledgements",
        points: [
          "Bij manual ack blijft een message gereserveerd tot de consumer hem bevestigt.",
          "`nack` of `reject` met requeue zet hem terug in de queue.",
          "Auto-ack verwijdert de message op het moment dat hij wordt verstuurd.",
        ],
        blocks: [
          { kind: "p", text: "Een afgeleverde message is **unacknowledged** tot de consumer `basic.ack` stuurt. Crasht de consumer of sluit zijn channel eerder, dan zet de broker de message terug en levert hem opnieuw af met de `redelivered` flag gezet. Met `basic.nack` of `basic.reject` weigert de consumer een message expliciet: met requeue gaat hij terug naar de queue, zonder requeue wordt hij weggegooid of dead-lettered." },
          { kind: "diagram", diagram: "ack", caption: "Afleveren en bevestigen; zet de laag aan voor een geweigerde message.", layers: { nack: "nack met requeue" }, text: "De queue tasks levert een message af bij de consumer, die hem na verwerking bevestigt; daarna wordt de message verwijderd. Met de laag aan antwoordt de consumer in plaats daarvan met nack en requeue, en gaat de message terug naar de queue." },
          { kind: "box", box: "keep", title: "Onthoud", body: ["Auto-ack is snel, maar als een consumer crasht, verliest hij elke message die hij had ontvangen en nog niet had verwerkt. Gebruik het alleen als het verlies van messages acceptabel is."] },
          { kind: "demo", demo: "auto-ack", text: "Vergelijk auto-ack met manual acknowledgements." },
        ],
      },
      {
        id: "prefetch",
        title: "Prefetch: hoeveel er onderweg is",
        points: [
          "Prefetch begrenst het aantal unacknowledged messages per consumer.",
          "Lage prefetch verdeelt het werk eerlijk; hoge prefetch verhoogt de throughput.",
          "Zonder limiet kan één consumer de hele queue naar zich toe trekken.",
        ],
        blocks: [
          { kind: "p", text: "De **prefetch count** (`basic.qos`) bepaalt hoeveel unacknowledged messages een consumer maximaal mag vasthouden. Is de limiet bereikt, dan wacht de broker op een ack voordat hij meer stuurt. Een trage consumer met prefetch 1 houdt zo nooit messages tegen waar een snellere consumer al mee bezig kan zijn." },
          { kind: "table", head: ["Prefetch", "Effect"], rows: [["1", "Eerlijkste verdeling, laagste throughput; goed voor lange, ongelijke taken."], ["10 tot 300", "Gangbaar bereik voor een gestage belasting; netwerk-round-trips worden verborgen."], ["unlimited", "Riskant: de eerste consumer kan alles ontvangen en zonder geheugen komen te zitten."]] },
          { kind: "demo", demo: "prefetch", text: "Zie een snelle en een trage consumer met verschillende prefetch-waarden." },
        ],
      },
      {
        id: "consumers",
        title: "Kiezen welke consumer een message krijgt",
        points: [
          "Consumer priority geeft de voorkeur aan bepaalde consumers zolang ze ruimte hebben.",
          "Single active consumer laat steeds maar één consumer lezen.",
          "Beide maken de volgorde van de queue gemakkelijker te doorgronden.",
        ],
        blocks: [
          { kind: "p", text: "Normaal krijgt elke consumer met vrije prefetch-ruimte om de beurt messages. Met **consumer priority** (`x-priority`) bedient de broker consumers met hoge priority eerst en valt hij pas terug op de anderen als die bezet zijn. Met **single active consumer** op de queue ontvangt precies één consumer messages; de rest wacht als hot standby en neemt over als die ene vertrekt, wat de strikte volgorde bewaart." },
          { kind: "box", box: "differs", title: "Versieverschil", body: ["Single active consumer bestaat voor classic en quorum queues vanaf RabbitMQ 3.8. Vanaf 4.0 kiezen quorum queues de actieve consumer op basis van consumer priority."], feature: "consumer.singleActive" },
          { kind: "demo", demo: "single-active-consumer", text: "Stop de actieve consumer en zie hoe de standby overneemt." },
          { kind: "demo", demo: "consumer-priority", text: "Geef de ene consumer de voorkeur boven de andere." },
        ],
      },
      {
        id: "check",
        title: "Test jezelf",
        points: ["Wat gebeurt er met unacknowledged messages als een consumer verdwijnt?"],
        blocks: [
          { kind: "quiz", question: "Een consumer met prefetch 10 houdt 10 unacknowledged messages vast en zijn connection valt weg. Wat gebeurt er met die messages?", options: ["Ze gaan verloren.", "Ze gaan terug naar de queue en worden opnieuw afgeleverd, gemarkeerd als redelivered.", "Ze blijven gereserveerd tot dezelfde consumer opnieuw verbindt."], answer: 1, why: "Unacknowledged messages zijn alleen gereserveerd. Sluit het channel, dan zet de broker ze terug in de queue en draagt de volgende aflevering de redelivered flag. Consumers moeten dus idempotent zijn." },
        ],
      },
    ],
  },
  {
    id: "reliability",
    part: "queues",
    title: "Betrouwbaarheid",
    lead: "Messages kunnen op drie plekken verloren gaan: op weg naar binnen, in de broker en op weg naar buiten. Elke plek heeft zijn eigen waarborg.",
    minutes: 10,
    sections: [
      {
        id: "confirms",
        title: "Publisher confirms",
        points: [
          "In confirm mode bevestigt de broker elke gepubliceerde message.",
          "Een ack betekent dat de queues de verantwoordelijkheid hebben overgenomen.",
          "Onbevestigde messages moet de producer opnieuw versturen.",
        ],
        blocks: [
          { kind: "p", text: "Aan `basic.publish` alleen kan een producer niet zien of zijn message is aangekomen. In **confirm mode** antwoordt de broker op elke message met `basic.ack` zodra alle doelqueues hem hebben geaccepteerd (bij durable queues: veilig hebben weggeschreven), of met `basic.nack` als dat niet lukte. De producer bewaart onbevestigde messages en publiceert ze opnieuw na een timeout of reconnect." },
          { kind: "diagram", diagram: "confirms", caption: "Zet de laag aan om de confirm terug te zien reizen.", layers: { confirm: "Confirm" }, text: "De producer publiceert naar de exchange orders, die de message routeert naar de quorum queue orders. Met de laag aan stuurt de broker daarna basic.ack terug naar de producer." },
          { kind: "box", box: "keep", title: "Onthoud", body: ["Confirms plus manual consumer acks geven at-least-once delivery. Na een nieuwe verzending zijn duplicaten mogelijk, dus consumers moeten dezelfde message twee keer kunnen verwerken zonder schade."] },
        ],
      },
      {
        id: "ttl",
        title: "Verlopen en lengtelimieten",
        points: [
          "`x-message-ttl` en de property `expiration` laten messages verlopen.",
          "`x-max-length` en `x-max-length-bytes` begrenzen een queue.",
          "`x-overflow` bepaalt: de oudste weggooien of nieuwe messages weigeren.",
        ],
        blocks: [
          { kind: "p", text: "Een **time to live** verwijdert messages die te lang hebben gewacht, voor de hele queue (`x-message-ttl`) of per message (`expiration`). Een **lengtelimiet** begrenst een queue op aantal of bytes. Is de limiet bereikt, dan bepaalt `x-overflow` wat er gebeurt: `drop-head` gooit de oudste message weg, `reject-publish` weigert de nieuwe (de producer krijgt in confirm mode een nack) en `reject-publish-dlx` dead-lettert de geweigerde message bovendien." },
          { kind: "box", box: "differs", title: "Versieverschil", body: ["`reject-publish` bestaat vanaf 3.7 en `reject-publish-dlx` vanaf 3.8. Quorum queues ondersteunen message TTL vanaf 3.10."], feature: "queue.overflow.rejectPublishDlx" },
          { kind: "demo", demo: "ttl-expiry", text: "Laat messages verlopen voordat een trage consumer ze bereikt." },
          { kind: "demo", demo: "overflow", text: "Vul een begrensde queue en vergelijk de overflow-modi." },
        ],
      },
      {
        id: "dead-letter",
        title: "Dead lettering",
        points: [
          "Geweigerde, verlopen of overlopende messages kunnen opnieuw worden gepubliceerd naar een dead-letter exchange.",
          "De header `x-death` legt vast waarom en hoe vaak.",
          "Een TTL op de dead-letter queue maakt hier een retry-lus van.",
        ],
        blocks: [
          { kind: "p", text: "Een queue met `x-dead-letter-exchange` gooit de messages die hij opgeeft niet gewoon weg. Hij publiceert ze opnieuw naar die exchange, eventueel met een nieuwe routing key (`x-dead-letter-routing-key`). De redenen zijn `rejected`, `expired`, `maxlen` en, bij quorum queues, `delivery_limit`. Elke keer krijgt de header `x-death` een nieuw item of wordt een bestaand item bijgewerkt, met queue, reden en aantal." },
          { kind: "diagram", diagram: "dlx", caption: "Een retry-lus van dead lettering en een TTL.", layers: { "dead-letter": "Dead letter", retry: "Opnieuw na TTL" }, text: "Jobs worden gepubliceerd naar de exchange work en opgeslagen in de queue work, die ze aflevert bij de worker. Weigert de worker een job zonder requeue, dan dead-lettert de queue hem naar work.dlx, dat hem opslaat in work.retry. Die queue heeft een TTL en dead-lettert verlopen messages terug naar de exchange work, zodat de job later opnieuw wordt geprobeerd." },
          { kind: "box", box: "keep", title: "Onthoud", body: ["Zonder limiet blijft een job die steeds mislukt eindeloos lussen. Controleer in de consumer het aantal in `x-death`, of gebruik een quorum queue waarvan de delivery limit de lus beëindigt."] },
          { kind: "demo", demo: "retry-dlx", text: "Bouw een retry-lus met dead lettering en een TTL." },
        ],
      },
      {
        id: "check",
        title: "Test jezelf",
        points: ["Welke waarborg dekt welk deel van de reis?"],
        blocks: [
          { kind: "quiz", question: "Je producer moet weten dat elke order in een durable queue is aangekomen. Wat heb je nodig?", options: ["De `mandatory` flag.", "Publisher confirms.", "Een dead-letter exchange."], answer: 1, why: "Alleen publisher confirms vertellen de producer dat de broker een message heeft geaccepteerd. `mandatory` meldt alleen unroutable messages en dead lettering werkt pas nadat een message al in een queue stond." },
        ],
      },
    ],
  },
  {
    id: "quorum",
    part: "queues",
    title: "Quorum queues",
    lead: "Een quorum queue bewaart een kopie op meerdere nodes en komt over elke wijziging bij meerderheid overeen. Het is de standaardkeuze als gegevensveiligheid telt.",
    minutes: 9,
    sections: [
      {
        id: "raft",
        title: "Replicatie bij meerderheid",
        points: [
          "Elke quorum queue heeft een leader en followers op verschillende nodes.",
          "Een wijziging telt zodra een meerderheid hem heeft weggeschreven.",
          "Drie members verdragen één uitval, vijf verdragen er twee.",
        ],
        blocks: [
          { kind: "p", text: "Quorum queues gebruiken het consensusprotocol **Raft**. Eén member is de **leader**: hij accepteert publishes en deliveries en stuurt elke wijziging naar de **followers**. Een wijziging is gecommit zodra een meerderheid van de members hem heeft weggeschreven, dus een minderheid van uitgevallen nodes verliest geen data. Valt de leader uit, dan kiezen de overgebleven members een nieuwe." },
          { kind: "diagram", diagram: "quorum", caption: "Eén leader, twee followers op drie nodes.", layers: { replication: "Replicatie" }, text: "Drie nodes bevatten elk een member van de quorum queue orders. De member op node 1 is de leader. Met de laag aan voegt hij elke wijziging toe aan de followers op node 2 en node 3; een wijziging is gecommit zodra twee van de drie members hem hebben." },
          { kind: "box", box: "differs", title: "Versieverschil", body: ["Quorum queues bestaan vanaf RabbitMQ 3.8. Classic mirrored queues, de oudere aanpak voor replicatie, zijn in 4.0 verwijderd."], feature: "queue.quorum" },
        ],
      },
      {
        id: "poison",
        title: "Delivery limit en poison messages",
        points: [
          "Quorum queues tellen hoe vaak een message is teruggegeven.",
          "Voorbij de delivery limit wordt hij dead-lettered of weggegooid.",
          "Vanaf 4.0 is de standaardlimiet 20.",
        ],
        blocks: [
          { kind: "p", text: "Een **poison message** laat elke consumer crashen die hem aanraakt en komt steeds terug. Quorum queues tellen mislukte deliveries en stoppen na `x-delivery-limit`: de message wordt dead-lettered met reden `delivery_limit` of, zonder dead-letter exchange, weggegooid." },
          { kind: "box", box: "differs", title: "Versieverschil", body: ["Vanaf 4.0 heeft elke quorum queue een delivery limit van 20, tenzij je een andere instelt. Vanaf 4.3 tellen alleen `basic.reject` en een verloren channel of connection mee voor de limiet; `basic.nack` en consumer timeouts verhogen in plaats daarvan `x-acquired-count`."], feature: "qq.deliveryLimitDefault20" },
          { kind: "demo", demo: "quorum-poison", text: "Zie hoe een poison message de delivery limit bereikt." },
        ],
      },
      {
        id: "features",
        title: "Wat quorum queues anders doen",
        points: [
          "Opnieuw in de queue gezette messages gaan naar achteren (vanaf 3.10).",
          "Priorities: twee niveaus vanaf 4.0, 32 strikte niveaus vanaf 4.3.",
          "Vanaf 4.3 laten delayed retries een teruggegeven message wachten voordat hij opnieuw wordt afgeleverd.",
        ],
        blocks: [
          { kind: "table", head: ["Aspect", "Classic queue", "Quorum queue"], rows: [["Replicatie", "geen (één node)", "Raft, meerderheid van de members"], ["Positie bij requeue", "oorspronkelijke positie", "achteraan de queue (vanaf 3.10)"], ["Poison messages", "geen ingebouwde limiet", "delivery limit, standaard 20 vanaf 4.0"], ["Priorities", "tot 255 niveaus via `x-max-priority`", "2 niveaus (4.0), 32 strikte niveaus (4.3)"], ["Non-durable, exclusive", "mogelijk", "niet ondersteund: altijd durable"]] },
          { kind: "box", box: "note", title: "Wanneer classic queues nog passen", body: ["Tijdelijke, exclusive of reply-queues die bij een herstart verloren mogen gaan, zijn classic queues. Alles wat een node-uitval moet overleven hoort in een quorum queue of een stream."] },
          { kind: "demo", demo: "classic-vs-quorum", text: "Draai dezelfde topologie naast elkaar met een classic en een quorum queue." },
          { kind: "demo", demo: "quorum-delayed-retry", text: "Probeer delayed retries op een quorum queue (4.3)." },
        ],
      },
      {
        id: "check",
        title: "Test jezelf",
        points: ["Hoeveel uitvallen kan een quorum queue overleven?"],
        blocks: [
          { kind: "quiz", question: "Een quorum queue heeft vijf members. Hoeveel nodes kunnen uitvallen voordat hij geen messages meer accepteert?", options: ["Eén", "Twee", "Vier"], answer: 1, why: "Een meerderheid van vijf is drie. Met twee members uitgevallen blijven er drie over, die nog steeds een meerderheid vormen; bij drie uitgevallen is de queue niet meer beschikbaar." },
        ],
      },
    ],
  },
  {
    id: "streams",
    part: "streams",
    title: "Streams",
    lead: "Een stream is een append-only log. Lezen verwijdert niets, dus veel consumers kunnen dezelfde messages lezen, elk op zijn eigen positie.",
    minutes: 9,
    sections: [
      {
        id: "log",
        title: "Een log in plaats van een queue",
        points: [
          "Messages worden toegevoegd en krijgen een oplopende offset.",
          "Consumers lezen zonder messages te verwijderen.",
          "Oude data verdwijnt alleen door retention.",
        ],
        blocks: [
          { kind: "p", text: "In een queue is een geconsumeerde message weg. In een **stream** blijft hij staan: elke message krijgt een **offset**, een getal dat alleen maar oploopt, en consumers bewegen door de log zoals lezers door een boek. Een nieuwe consumer kan aan het begin beginnen en de geschiedenis opnieuw afspelen, terwijl een andere alleen nieuwe messages volgt." },
          { kind: "diagram", diagram: "stream", caption: "Twee consumers, twee posities in dezelfde log.", text: "De producer clicks voegt toe aan de stream clickstream. Eén consumer begint bij offset first en leest de geschiedenis vanaf offset 0; de ander begint bij next en ontvangt alleen messages die na zijn abonnement zijn toegevoegd. Geen van beiden verwijdert iets." },
          { kind: "box", box: "differs", title: "Versieverschil", body: ["Streams bestaan vanaf RabbitMQ 3.9."], feature: "queue.stream" },
        ],
      },
      {
        id: "offsets",
        title: "Waar een consumer begint",
        points: [
          "`first`, `last`, `next`, een absolute offset of een timestamp.",
          "De broker kan de positie van een consumer op naam opslaan.",
          "Vanaf 4.4 kan een stream een standaard startpunt definiëren.",
        ],
        blocks: [
          { kind: "p", text: "Een consumer kiest zijn start met `x-stream-offset`: `first` (oudste bewaarde message), `last` (het begin van de laatste chunk), `next` (alleen nieuwe messages), een getal of een tijdstip. Consumers die een naam meegeven kunnen hun offset door de broker laten opslaan en na een herstart daar hervatten." },
          { kind: "list", items: ["`first`: speel alles opnieuw af wat nog bewaard is.", "`last`: begin dicht bij het einde, inclusief de meest recente chunk.", "`next`: negeer de geschiedenis, lees alleen wat vanaf nu binnenkomt.", "een offset: ga precies verder waar je gebleven was.", "een timestamp: alles sinds een tijdstip, met chunk als granulariteit."] },
          { kind: "box", box: "differs", title: "Versieverschil", body: ["Vanaf 4.4 bepaalt het argument `x-stream-initial-offset` de start voor consumers die er zelf geen kiezen."], feature: "stream.initialOffset" },
          { kind: "demo", demo: "stream-replay", text: "Speel een stream opnieuw af vanaf verschillende offsets." },
        ],
      },
      {
        id: "retention",
        title: "Retention",
        points: [
          "Streams worden opgeslagen in segmentbestanden.",
          "`x-max-age` en `x-max-length-bytes` beperken wat bewaard blijft.",
          "Retention verwijdert hele segments, nooit losse messages.",
        ],
        blocks: [
          { kind: "p", text: "Een stream schrijft messages weg in **segments** met een vaste maximale grootte (`x-stream-max-segment-size-bytes`). **Retention** begrenst het totaal op leeftijd (`x-max-age`, bijvoorbeeld `7D`) of grootte (`x-max-length-bytes`). Het wordt segment voor segment toegepast: het oudste segment wordt pas verwijderd als het volledig buiten de limiet valt, dus een stream bewaart meestal iets meer dan ingesteld." },
          { kind: "box", box: "keep", title: "Onthoud", body: ["Een stream zonder retention-limiet groeit tot de schijf vol is. Stel altijd minstens één limiet in."] },
          { kind: "demo", demo: "stream-retention", text: "Zie hoe segments doorrollen en oude verdwijnen." },
        ],
      },
      {
        id: "amqp",
        title: "Een stream lezen via AMQP 0-9-1",
        points: [
          "Consumers moeten een prefetch instellen en manual acks gebruiken.",
          "Acks geven alleen credit terug; er wordt niets verwijderd.",
          "`basic.get` en purge zijn niet beschikbaar op streams.",
        ],
        blocks: [
          { kind: "p", text: "AMQP 0-9-1-clients kunnen uit een stream consumeren zoals uit een queue, met een paar regels: er moet een prefetch zijn ingesteld, acknowledgements moeten manual zijn en de start kies je met het consumer-argument `x-stream-offset`. Een ack vertelt de broker alleen dat de consumer ruimte heeft voor meer; de message blijft in de log." },
          { kind: "box", box: "more", title: "Lees verder", body: ["Het speciale stream-protocol is sneller en biedt features zoals sub-entry batching. Zie de [streams-documentatie](https://www.rabbitmq.com/docs/streams)."] },
        ],
      },
      {
        id: "check",
        title: "Test jezelf",
        points: ["Queue of stream?"],
        blocks: [
          { kind: "quiz", question: "Drie services moeten elk order-event allemaal verwerken en een nieuwe service moet de events van vorige week kunnen lezen. Wat past het best?", options: ["Eén classic queue met drie consumers.", "Een stream met een retention van minstens zeven dagen.", "Drie quorum queues achter een fanout exchange."], answer: 1, why: "Met een stream leest elke service alle events onafhankelijk en kunnen nieuwkomers de geschiedenis opnieuw afspelen. Drie queues geven elke service ook een kopie, maar een nieuwe service zou eerdere events niet kunnen zien." },
        ],
      },
    ],
  },
  {
    id: "super-streams",
    part: "streams",
    title: "Super streams en filtering",
    lead: "Als één stream niet genoeg is, verdeelt een super stream de belasting over partitions. Met filters slaan consumers data over die ze niet nodig hebben.",
    minutes: 8,
    sections: [
      {
        id: "partitions",
        title: "Partitions",
        points: [
          "Een super stream is een verzameling gewone streams achter één exchange.",
          "Een hash van de routing key kiest de partition.",
          "De volgorde blijft per partition behouden, niet over alle samen.",
        ],
        blocks: [
          { kind: "p", text: "Een **super stream** is een logische stream die uit meerdere partition-streams bestaat. RabbitMQ slaat hem op als een direct exchange plus één stream per partition. De producer-client hasht een routing key, meestal een zakelijke sleutel zoals een klant-id, om de partition te kiezen, zodat alle messages van één klant in dezelfde partition belanden en hun volgorde behouden." },
          { kind: "diagram", diagram: "superstream", caption: "Drie partitions, twee consumers van dezelfde groep.", text: "De producer hasht het klant-id en publiceert via de super stream invoices naar een van drie partitions, invoices-0 tot invoices-2. Twee consumers delen de naam billing: elke partition heeft precies één actieve consumer, dus billing #1 leest partitions 0 en 2 en billing #2 leest partition 1." },
          { kind: "box", box: "differs", title: "Versieverschil", body: ["Super streams bestaan vanaf RabbitMQ 3.11."], feature: "stream.superStream" },
        ],
      },
      {
        id: "sac",
        title: "Single active consumer per partition",
        points: [
          "Consumers met dezelfde naam vormen een groep.",
          "Elke partition wordt gelezen door precies één member van de groep.",
          "Vertrekt een member, dan gaan zijn partitions naar de anderen.",
        ],
        blocks: [
          { kind: "p", text: "Om een super stream parallel te verwerken zonder de volgorde te verliezen, gebruiken consumers **single active consumer** met een gedeelde naam. De broker wijst elke partition aan één member toe; de anderen blijven voor die partition inactief. Opschalen betekent members toevoegen tot het aantal partitions." },
          { kind: "demo", demo: "super-stream", text: "Routeer op key naar partitions en stop een consumer om de rebalance te zien." },
        ],
      },
      {
        id: "filtering",
        title: "Filtering",
        points: [
          "Producers voorzien messages van een filterwaarde.",
          "De broker slaat chunks over die geen gewenste waarde bevatten.",
          "De client gooit de rest van een chunk die niet past zelf nog weg.",
        ],
        blocks: [
          { kind: "p", text: "Streams versturen data in **chunks**. Bij filtering voegt de producer een filterwaarde toe (`x-stream-filter-value`), zoals een regio, en elke chunk legt vast welke waarden hij bevat. Een consumer die om `eu` vraagt, ontvangt alleen chunks met minstens één `eu`-message. Omdat een chunk in zijn geheel wordt afgeleverd, moet de client de overige messages zelf weggooien." },
          { kind: "box", box: "keep", title: "Onthoud", body: ["Filtering bespaart netwerkverkeer, geen correctheid: controleer de waarde altijd ook in de consumer. De simulator toont deze client-side drops in de trace."] },
          { kind: "box", box: "differs", title: "Versieverschil", body: ["Chunk-filtering bestaat vanaf 3.13. AMQP 1.0-clients kunnen vanaf 4.1 filteren op message properties en vanaf 4.2 met SQL-expressies."], feature: "stream.filter.bloom" },
          { kind: "demo", demo: "stream-filter", text: "Filter een stream op regio." },
        ],
      },
      {
        id: "check",
        title: "Test jezelf",
        points: ["Hoeveel consumers kunnen tegelijk aan een super stream werken?"],
        blocks: [
          { kind: "quiz", question: "Een super stream heeft drie partitions en vijf consumers delen één naam met single active consumer. Hoeveel van hen ontvangen messages?", options: ["Alle vijf", "Drie", "Eén"], answer: 1, why: "Elke partition heeft precies één actieve consumer, dus maximaal drie members werken tegelijk. De andere twee wachten en nemen over als een actieve vertrekt." },
        ],
      },
    ],
  },
  {
    id: "cluster",
    part: "cluster",
    title: "Clusters",
    lead: "Een RabbitMQ-cluster is een groep nodes die gebruikers, exchanges en queuedefinities delen. Welke data een uitval overleeft, hangt af van het queuetype.",
    minutes: 8,
    sections: [
      {
        id: "nodes",
        title: "Nodes en wat ze delen",
        points: [
          "Alle nodes kennen alle exchanges, bindings, gebruikers en policies.",
          "De inhoud van queues leeft alleen waar de members van de queue leven.",
          "Clients mogen met elke node verbinden.",
        ],
        blocks: [
          { kind: "p", text: "In een cluster wordt **metadata** zoals exchanges, bindings en queuedefinities naar elke node gerepliceerd. De **messages** van een queue niet: een classic queue leeft op één node, een quorum queue en een stream op de nodes van hun members. Een client die met een willekeurige node verbonden is, kan elke queue bereiken; het cluster stuurt intern door." },
          { kind: "box", box: "differs", title: "Versieverschil", body: ["De metadata store veranderde van Mnesia naar Khepri, een op Raft gebaseerde store: experimenteel in 3.13, standaard voor nieuwe clusters in 4.2 en de enige store vanaf 4.3. Met Khepri gelden de strategieën van Mnesia voor het afhandelen van partitions niet meer."], feature: "metadata.khepri" },
        ],
      },
      {
        id: "failure",
        title: "Als een node uitvalt",
        points: [
          "Followers merken ontbrekende heartbeats op en kiezen een nieuwe leader.",
          "De nieuwe leader heeft elke gecommitte message.",
          "Een classic queue op de uitgevallen node is niet beschikbaar tot hij terugkomt.",
        ],
        blocks: [
          { kind: "p", text: "Members van een quorum queue wisselen heartbeats uit. Als de leader niet meer antwoordt, start een follower een verkiezing voor een nieuwe **term**; de member die een meerderheid van de stemmen krijgt, wordt leader en gaat verder. Messages die een meerderheid had weggeschreven gaan niet verloren. Classic queues hebben zo'n mechanisme niet: hun data is niet beschikbaar zolang hun node uit de lucht is." },
          { kind: "diagram", diagram: "cluster", caption: "Zet de laag aan om de node van de leader uit te laten vallen.", layers: { failure: "Node 1 valt uit" }, text: "Normaal stuurt de leader op node 1 heartbeats naar de followers op node 2 en node 3. Met de laag aan is node 1 uitgevallen: de follower op node 3 stemt op node 2, die de nieuwe leader wordt en blijft repliceren naar node 3." },
          { kind: "box", box: "note", title: "Komt naar de simulator", body: ["De clustersimulatie met stopbare nodes, network partitions en zichtbare Raft-terms is in de maak. De cluster-demo's worden ontgrendeld zodra die klaar is."] },
          { kind: "demo", demo: "quorum-failover", text: "Stop de node van de leader en zie de verkiezing." },
        ],
      },
      {
        id: "partitions",
        title: "Network partitions",
        points: [
          "Een partition splitst het cluster in groepen die elkaar niet zien.",
          "Alleen de kant met een meerderheid houdt een quorum queue beschikbaar.",
          "Een oneven clustergrootte voorkomt gelijkspel.",
        ],
        blocks: [
          { kind: "p", text: "Bij een **network partition** draaien alle nodes, maar sommige kunnen de andere niet bereiken. Voor quorum queues en streams is de regel eenvoudig: de kant met een meerderheid van de members van een queue blijft werken, de minderheid stopt met het bedienen van die queue. Daarom hebben clusters meestal drie of vijf nodes, verdeeld over availability zones." },
          { kind: "demo", demo: "network-partition", text: "Knip het netwerk tussen nodes door en zie welke kant blijft werken." },
        ],
      },
      {
        id: "check",
        title: "Test jezelf",
        points: ["Welke data overleeft een node-uitval?"],
        blocks: [
          { kind: "quiz", question: "Een cluster met drie nodes verliest één node. Welke queue is daarna niet beschikbaar?", options: ["Een quorum queue met members op alle drie de nodes.", "Een classic queue die op de uitgevallen node leefde.", "Een stream met replica's op alle drie de nodes."], answer: 1, why: "Quorum queues en streams hebben nog een meerderheid van hun members. De classic queue bestond alleen op de uitgevallen node." },
        ],
      },
    ],
  },
  {
    id: "glossary",
    part: "appendix",
    title: "Woordenlijst",
    lead: "Korte definities van de termen die in de simulator en in dit leerpad worden gebruikt.",
    minutes: 4,
    sections: [
      {
        id: "terms",
        title: "Termen",
        points: ["De woordenschat van RabbitMQ op één plek."],
        blocks: [
          {
            kind: "terms",
            terms: [
              ["Alternate exchange", "Een exchange die de messages ontvangt die een andere exchange niet kan routeren."],
              ["Bevestiging (ack)", "De bevestiging van de consumer dat een message is verwerkt; pas dan verwijdert de queue hem."],
              ["Binding", "Een regel die een exchange verbindt met een queue of een andere exchange, met een binding key of header-arguments."],
              ["Channel", "Een lichtgewicht sessie binnen een connection; prefetch, confirms en consumers horen erbij."],
              ["Chunk", "Een batch stream-messages die als één eenheid wordt opgeslagen en afgeleverd."],
              ["Consumer", "Een applicatie die op een queue of stream is geabonneerd."],
              ["Dead-letter exchange", "De exchange waarnaar een queue geweigerde, verlopen of overlopende messages opnieuw publiceert."],
              ["Delivery limit", "Het aantal mislukte deliveries waarna een quorum queue een message opgeeft."],
              ["Exchange", "Ontvangt gepubliceerde messages en routeert ze naar queues volgens zijn type en bindings."],
              ["Offset", "De positie van een message in een stream; hij loopt alleen maar op."],
              ["Prefetch", "Het maximale aantal unacknowledged messages dat een consumer mag vasthouden."],
              ["Producer", "Een applicatie die messages publiceert."],
              ["Publisher confirm", "De bevestiging van de broker aan een producer dat een message is geaccepteerd."],
              ["Queue", "Een geordende buffer waaruit elke message naar één consumer gaat."],
              ["Quorum queue", "Een gerepliceerde queue die bij meerderheid (Raft) over wijzigingen beslist."],
              ["Retention", "De regel die bepaalt hoeveel data een stream bewaart, op leeftijd of grootte."],
              ["Routing key", "Een string die de producer op een message zet; exchanges vergelijken hem met binding keys."],
              ["Single active consumer", "Slechts één consumer van een queue of partition ontvangt messages; de anderen wachten."],
              ["Stream", "Een append-only log die consumers lezen zonder messages te verwijderen."],
              ["Super stream", "Een gepartitioneerde stream: meerdere streams achter één exchange."],
              ["TTL", "Time to live: hoe lang een message mag wachten voordat hij verloopt."],
            ],
          },
        ],
      },
    ],
  },
];
