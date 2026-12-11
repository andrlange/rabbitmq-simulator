import type { LearnChapter } from "./types";

/** Deutscher Lernpfad: spiegelt die Struktur von EN. */
export const DE: LearnChapter[] = [
  {
    id: "intro",
    part: "basics",
    title: "Was ist RabbitMQ?",
    lead: "Eine kurze Orientierung: was RabbitMQ ist, welche Probleme es löst und wann ein anderes Werkzeug besser passt.",
    minutes: 4,
    sections: [
      {
        id: "what",
        title: "Ein Message Broker",
        points: [
          "RabbitMQ ist ein Open-Source-Message-Broker.",
          "Anwendungen übergeben ihm Nachrichten; er routet, speichert und stellt sie zu.",
          "Er spricht mehrere Protokolle und läuft als einzelner Node oder als Cluster.",
        ],
        blocks: [
          { kind: "p", text: "RabbitMQ ist ein **Message Broker**: ein Server, der Nachrichten von einigen Anwendungen annimmt und sie an andere zustellt. Er erschien 2007, ist in Erlang geschrieben und steht als Open Source unter der Mozilla Public License 2.0. Heute pflegt ihn ein Team bei Broadcom gemeinsam mit der Community." },
          { kind: "p", text: "Clients verbinden sich über **AMQP 0-9-1**, sein ursprüngliches Protokoll, und seit 4.0 auch über **AMQP 1.0**. Plugins ergänzen **MQTT** für Geräte und **STOMP** für einfache Text-Clients, und das **Stream-Protokoll** bietet schnellen Zugriff auf Streams. Client-Bibliotheken gibt es für praktisch jede Sprache." },
        ],
      },
      {
        id: "why",
        title: "Warum ein Broker dazwischen",
        points: [
          "Sender und Empfänger müssen einander nicht mehr kennen und nicht aufeinander warten.",
          "Queues fangen Lastspitzen ab; Consumer arbeiten in ihrem eigenen Tempo.",
          "Bestätigungen und Confirms machen Übergaben zuverlässig.",
        ],
        blocks: [
          { kind: "p", text: "Ohne Broker muss ein Webshop, der eine Bestellung anlegt, Abrechnung, Versand und E-Mail direkt aufrufen, und er scheitert, wenn einer davon ausgefallen oder langsam ist. Mit einem Broker veröffentlicht er eine Nachricht, **order.created**, und macht weiter. Jeder Dienst holt seine Kopie ab, sobald er bereit ist." },
          { kind: "list", items: [
            "**Entkopplung:** Dienste lassen sich hinzufügen, ersetzen oder neu starten, ohne den Sender anzufassen.",
            "**Pufferung:** Ein Schwall von Nachrichten wartet in einer Queue, statt die Empfänger zu überlasten.",
            "**Arbeitsverteilung:** Mehrere Consumer teilen sich eine Queue und skalieren gemeinsam.",
            "**Zuverlässige Übergabe:** Eine Nachricht verlässt den Broker erst, wenn ein Consumer sie bestätigt hat.",
          ] },
          { kind: "demo", demo: "pub-sub", text: "Eine Nachricht, mehrere Dienste: Jeder Subscriber bekommt seine eigene Kopie." },
        ],
      },
      {
        id: "models",
        title: "Queues und Streams",
        points: [
          "Eine Queue übergibt jede Nachricht an einen Consumer und vergisst sie dann.",
          "Ein Stream führt ein Append-only-Log, das jeder Consumer lesen und erneut abspielen kann.",
          "Der Rest dieses Lernpfads behandelt beides, Schritt für Schritt.",
        ],
        blocks: [
          { kind: "p", text: "RabbitMQ bietet zwei Arten, Nachrichten aufzubewahren. Eine **Queue** funktioniert wie eine To-do-Liste: Ein Consumer nimmt eine Nachricht, bestätigt sie, und sie ist weg. Classic Queues liegen auf einem Node; **Quorum Queues** replizieren auf mehrere Nodes und sind die sichere Wahl für wichtige Daten. Ein **Stream** funktioniert wie ein Logbuch: Nachrichten bleiben, bis ein Retention-Limit sie entfernt, und jeder Consumer liest ab seiner eigenen Position." },
          { kind: "diagram", diagram: "stream", caption: "Ein Stream: ein Log, mehrere Leser an ihrer eigenen Position.", text: "Ein Producer hängt Nachrichten an den Stream an. Zwei Consumer lesen dasselbe Log unabhängig voneinander: einer ab dem ersten Offset, einer nur neue Nachrichten." },
        ],
      },
      {
        id: "limits",
        title: "Wenn etwas anderes besser passt",
        points: [
          "Ein Broker bewegt Nachrichten; er ist keine Datenbank.",
          "Große Dateien gehören in einen Speicher; sende stattdessen einen Verweis.",
          "Für Auswertungen über lange Zeiträume hilft ein Stream oder eine Log-Plattform.",
        ],
        blocks: [
          { kind: "p", text: "Queues sind dafür gebaut, kurz zu bleiben. Wenn du Daten durchsuchen, ändern oder monatelang aufbewahren musst, nimm eine Datenbank. Nachrichten sollten klein sein: Ab 4.0 liegt das Standardlimit bei 16 MiB, und große Payloads bremsen alles aus. Lege die Datei in einen Object Storage und sende ihre Adresse." },
          { kind: "box", box: "keep", title: "Merke", body: ["Eine gesunde Queue ist kurz. Eine wachsende Queue heißt, dass die Consumer nicht hinterherkommen, und das ist einen Alarm wert."] },
        ],
      },
      {
        id: "check",
        title: "Teste dich",
        points: ["Was ist der Unterschied zwischen einer Queue und einem Stream?"],
        blocks: [
          { kind: "quiz", question: "Drei Dienste brauchen jedes Bestell-Ereignis, und ein neuer Reporting-Dienst soll später auch alle vergangenen Ereignisse lesen. Was passt am besten?", options: ["Eine Classic Queue, aus der alle vier Dienste konsumieren.", "Ein Stream: Jeder Dienst liest dasselbe Log an seiner eigenen Position, und neue Leser können am Anfang beginnen.", "Jedes Ereignis dreimal aus dem Shop senden."], answer: 1, why: "Die Consumer einer Queue konkurrieren um die Nachrichten, jedes Ereignis erreicht also nur einen von ihnen. Ein Stream behält die Ereignisse und lässt jeden Leser, auch spätere, dort beginnen, wo er möchte." },
        ],
      },
    ],
  },
  {
    id: "basics",
    part: "basics",
    title: "Der Weg einer Nachricht",
    lead: "Bevor einzelne Features Sinn ergeben, verfolge eine Nachricht von der Anwendung, die sie sendet, bis zur Anwendung, die sie verarbeitet.",
    minutes: 6,
    sections: [
      {
        id: "broker",
        title: "Was ein Broker tut",
        points: [
          "Ein Broker entkoppelt den Sender einer Nachricht von ihren Empfängern.",
          "Sender und Empfänger kennen nur den Broker, nicht einander.",
          "Der Broker behält Nachrichten, bis jemand sie verarbeitet hat.",
        ],
        blocks: [
          { kind: "p", text: "Ein Message Broker sitzt zwischen Anwendungen. Die eine Seite übergibt Nachrichten, die andere holt sie ab, wenn sie Kapazität hat. Beide müssen nicht gleichzeitig online sein, und keine muss wissen, wie viele Partner es auf der anderen Seite gibt." },
          { kind: "p", text: "RabbitMQ ist ein solcher Broker. Sein Kernprotokoll ist **AMQP 0-9-1**; seit 4.0 spricht er außerdem nativ AMQP 1.0, und Plugins ergänzen MQTT und STOMP. Der Simulator zeigt zuerst die AMQP-0-9-1-Sicht, weil sich alle anderen Protokolle auf dieselben Bausteine abbilden lassen." },
          { kind: "box", box: "keep", title: "Merke", body: ["Der Broker ist keine Datenbank. Er ist dafür gebaut, Nachrichten schnell durchzureichen; eine Queue, die ewig wächst, ist ein Warnsignal und keine Speicherstrategie."] },
        ],
      },
      {
        id: "path",
        title: "Producer, Exchange, Queue, Consumer",
        points: [
          "Producer veröffentlichen an einen Exchange, nie direkt in eine Queue.",
          "Bindings sagen dem Exchange, welche Queues eine Kopie bekommen.",
          "Consumer lesen aus Queues und bestätigen jede Nachricht.",
        ],
        blocks: [
          { kind: "p", text: "Ein **Producer** veröffentlicht eine Nachricht an einen **Exchange**. Der Exchange speichert nichts: Er schaut auf den Routing Key der Nachricht (manchmal auch auf ihre Header) und vergleicht ihn mit seinen **Bindings**. Jedes passende Binding legt eine Kopie in die gebundene **Queue**. Ein **Consumer**, der diese Queue abonniert hat, erhält die Nachricht und bestätigt sie, sobald die Arbeit erledigt ist." },
          { kind: "diagram", diagram: "path", caption: "Eine Nachricht unterwegs: veröffentlichen, routen, ausliefern.", text: "Der Producer checkout veröffentlicht an den Exchange orders mit dem Routing Key order.created. Ein Binding von orders auf die Queue billing passt zu diesem Key, also speichert die Queue die Nachricht. Danach liefert die Queue sie an den Consumer invoice-worker aus." },
          { kind: "p", text: "Selbst wenn es so aussieht, als schriebe ein Producer direkt in eine Queue, ist ein Exchange beteiligt: Der **Default Exchange** (sein Name ist der leere String) hat zu jeder Queue ein implizites Binding, mit dem Queue-Namen als Routing Key." },
          { kind: "demo", demo: "work-queue", text: "Sieh zu, wie ein Producer und zwei Consumer sich die Arbeit einer einzigen Queue teilen." },
        ],
      },
      {
        id: "connections",
        title: "Connections und Channels",
        points: [
          "Eine Anwendung öffnet eine TCP-Verbindung zum Broker.",
          "Darin tragen leichtgewichtige Channels die eigentliche Arbeit.",
          "Prefetch, Confirms und Consumer gehören zu einem Channel.",
        ],
        blocks: [
          { kind: "p", text: "Eine TCP-Verbindung zu öffnen ist vergleichsweise teuer. Anwendungen halten deshalb eine langlebige **Connection** und öffnen darin mehrere **Channels**. Jeder Channel ist ein eigenständiges Gespräch: Ein Thread veröffentlicht auf seinem Channel, während ein anderer auf einem zweiten konsumiert." },
          { kind: "box", box: "note", title: "Im Simulator", body: ["Connections und Channels sind implizit: Jeder Producer und Consumer verhält sich wie ein Client mit eigenem Channel. Einstellungen, die an einem Channel hängen, etwa Prefetch oder der Confirm-Modus, erscheinen direkt am Producer oder Consumer."] },
        ],
      },
      {
        id: "check",
        title: "Teste dich",
        points: ["Wohin geht eine Nachricht zuerst, wenn ein Producer sie veröffentlicht?"],
        blocks: [
          { kind: "quiz", question: "Ein Producer veröffentlicht eine Nachricht mit dem Routing Key `report` und ohne Exchange-Namen. Was passiert?", options: ["Die Nachricht wird verworfen, weil kein Exchange genannt wurde.", "Der Default Exchange routet sie in die Queue namens `report`, falls es sie gibt.", "Der Broker legt automatisch eine Queue namens `report` an."], answer: 1, why: "Der leere Exchange-Name steht für den Default Exchange. Er ist über den Namen an jede Queue gebunden, die Nachricht erreicht also die Queue `report`, wenn sie existiert, und ist sonst nicht routbar." },
        ],
      },
    ],
  },
  {
    id: "exchanges",
    part: "basics",
    title: "Exchanges und Routing",
    lead: "Der Exchange-Typ bestimmt, wie Routing Keys und Bindings verglichen werden. Vier Typen decken fast jeden Routing-Bedarf ab.",
    minutes: 9,
    sections: [
      {
        id: "direct",
        title: "Direct: exakter Treffer",
        points: [
          "Ein Direct Exchange vergleicht Routing Key und Binding Key Zeichen für Zeichen.",
          "Mehrere Queues dürfen denselben Binding Key nutzen; jede bekommt eine Kopie.",
          "Eine Queue kann mehrere Bindings haben.",
        ],
        blocks: [
          { kind: "p", text: "Ein **direct** Exchange liefert eine Nachricht an jede Queue, deren Binding Key exakt dem Routing Key entspricht. Er ist die natürliche Wahl, wenn eine Nachricht eine klare Kategorie hat, etwa ein Log-Level oder einen Regionscode." },
          { kind: "diagram", diagram: "direct", caption: "Log-Level als Routing Keys.", text: "Der Producer logger veröffentlicht mit dem Routing Key error an den Direct Exchange logs. Die Queue errors ist mit dem Key error gebunden; die Queue all-logs ist zweimal gebunden, mit error und mit info. Beide Queues erhalten die Nachricht." },
          { kind: "demo", demo: "routing-direct", text: "Route Log-Level in verschiedene Queues." },
        ],
      },
      {
        id: "fanout",
        title: "Fanout: alle bekommen eine Kopie",
        points: [
          "Ein Fanout Exchange ignoriert den Routing Key.",
          "Jede gebundene Queue erhält jede Nachricht.",
          "Typische Nutzung: Publish/Subscribe, Cache-Invalidierung, Live-Updates.",
        ],
        blocks: [
          { kind: "p", text: "Ein **fanout** Exchange kopiert jede Nachricht in alle gebundenen Queues und ignoriert Routing Keys vollständig. Einen Subscriber hinzuzufügen heißt, eine neue Queue zu deklarieren und zu binden; der Producer ändert sich nicht." },
          { kind: "diagram", diagram: "fanout", caption: "Ein Kurs-Tick, drei unabhängige Subscriber.", text: "Der Producer prices veröffentlicht an den Fanout Exchange ticks. Die Queues dashboard, archive und alerts sind daran gebunden, und jede erhält ihre eigene Kopie jeder Nachricht." },
          { kind: "demo", demo: "pub-sub", text: "Sieh, wie sich eine Nachricht auf mehrere Queues auffächert." },
        ],
      },
      {
        id: "topic",
        title: "Topic: Muster mit Wildcards",
        points: [
          "Routing Keys sind durch Punkte getrennte Wörter, etwa `eu.order.created`.",
          "`*` passt auf genau ein Wort, `#` auf null oder mehr Wörter.",
          "Eine mit `#` gebundene Queue erhält alles.",
        ],
        blocks: [
          { kind: "p", text: "Ein **topic** Exchange behandelt Routing Keys als durch Punkte getrennte Wörter und Binding Keys als Muster. Da `*` für genau ein Wort steht und `#` für beliebig viele, können Consumer genau den Ausschnitt des Verkehrs abonnieren, den sie brauchen." },
          { kind: "diagram", diagram: "topic", caption: "Drei Muster gegen einen Routing Key.", text: "Der Routing Key eu.order.created erreicht alle drei Queues: eu-orders über das Muster eu.order.*, all-orders über *.order.* und audit über #." },
          { kind: "box", box: "keep", title: "Merke", body: ["`*` steht für genau ein Wort und überspringt nie einen Punkt: `eu.*` passt auf `eu.order`, aber nicht auf `eu.order.created`. Für den ganzen Teilbaum nimmst du `eu.#`."] },
          { kind: "demo", demo: "topics", text: "Experimentiere mit Topic-Mustern." },
        ],
      },
      {
        id: "headers",
        title: "Headers: Treffer über Message-Header",
        points: [
          "Ein Headers Exchange ignoriert den Routing Key und vergleicht Message-Header.",
          "`x-match: all` verlangt, dass jeder Header passt, `any` nur einen.",
          "Ab 3.10 vergleichen `all-with-x` und `any-with-x` auch Header, die mit `x-` beginnen.",
        ],
        blocks: [
          { kind: "p", text: "Ein **headers** Exchange routet nach Schlüssel-Wert-Paaren in den Message-Headern. Die Binding-Argumente listen die erwarteten Werte plus `x-match` auf, das festlegt, ob alle oder nur einer davon vorhanden sein müssen." },
          { kind: "box", box: "differs", title: "Versionsunterschied", body: ["Header, deren Name mit `x-` beginnt, werden von `all` und `any` ignoriert. Die Varianten `all-with-x` und `any-with-x` beziehen sie ein; es gibt sie seit RabbitMQ 3.10."], feature: "exchange.headers.withX" },
          { kind: "demo", demo: "headers", text: "Route nach Format- und Region-Headern." },
        ],
      },
      {
        id: "unroutable",
        title: "Wenn nichts passt",
        points: [
          "Eine nicht routbare Nachricht wird standardmäßig stillschweigend verworfen.",
          "Das `mandatory`-Flag schickt sie stattdessen an den Producer zurück.",
          "Ein Alternate Exchange fängt sie im Broker auf.",
        ],
        blocks: [
          { kind: "p", text: "Passt kein Binding, wird die Nachricht verworfen, und der Producer merkt nichts davon. Zwei Mittel verhindern diesen stillen Verlust. Mit dem **mandatory**-Flag schickt der Broker die Nachricht an den Producer zurück (`basic.return`). Ein **Alternate Exchange**, der am Exchange konfiguriert wird, erhält jede Nachricht, die der Exchange nicht routen kann; üblich ist ein Fanout Exchange mit einer Catch-all-Queue dahinter." },
          { kind: "diagram", diagram: "alternate", caption: "Schalte den Layer ein, um zu sehen, wohin die nicht routbare refund-Nachricht geht.", layers: { ae: "Alternate Exchange" }, text: "Der Producer veröffentlicht mit dem Routing Key refund an den Exchange payments, der nur ein Binding für card hat. Ohne Alternate Exchange geht die Nachricht verloren. Bei eingeschaltetem Layer leitet payments sie an seinen Alternate Exchange unrouted weiter, einen Fanout Exchange, der sie an die Queue unrouted ausliefert." },
          { kind: "demo", demo: "alternate-exchange", text: "Fange nicht routbare Nachrichten in einem Alternate Exchange auf." },
          { kind: "demo", demo: "mandatory", text: "Hole nicht routbare Nachrichten mit dem mandatory-Flag zurück." },
        ],
      },
      {
        id: "check",
        title: "Teste dich",
        points: ["Welches Muster passt auf welchen Routing Key?"],
        blocks: [
          { kind: "quiz", question: "Ein Topic Exchange hat ein Binding `stock.*.nyse`. Welcher Routing Key passt?", options: ["`stock.nyse`", "`stock.ibm.nyse`", "`stock.ibm.class-a.nyse`"], answer: 1, why: "`*` steht für genau ein Wort. `stock.ibm.nyse` hat an dieser Stelle ein Wort; der erste Key hat keins und der dritte zwei." },
        ],
      },
    ],
  },
  {
    id: "delivery",
    part: "queues",
    title: "Queues und Auslieferung",
    lead: "Eine Queue hält Nachrichten der Reihe nach, bis ein Consumer sie abholt. Wie viele sie auf einmal herausgibt und was bei einem Fehler passiert, legst du fest.",
    minutes: 9,
    sections: [
      {
        id: "queues",
        title: "Was eine Queue verspricht",
        points: [
          "Eine Queue ist geordnet: first in, first out, sofern keine Prioritäten gelten.",
          "Jede Nachricht geht an einen Consumer der Queue.",
          "Mehrere Consumer teilen sich die Arbeit reihum.",
        ],
        blocks: [
          { kind: "p", text: "Eine Queue speichert Nachrichten in der Reihenfolge ihres Eintreffens und gibt jede an genau einen ihrer Consumer weiter. Bei mehreren Consumern an derselben Queue verteilt RabbitMQ die Nachrichten auf sie. Das ist das klassische **Work-Queue**-Muster, um Last zu verteilen." },
          { kind: "p", text: "Queues haben Eigenschaften, die bei der Deklaration feststehen: **durable** Queues überleben einen Broker-Neustart, **exclusive** Queues gehören zu einer Connection, und **auto-delete** Queues verschwinden, wenn ihr letzter Consumer geht. Verhalten wie Längenlimits oder eine Message-TTL stellst du über **Argumente** (`x-…`) ein oder, in einem echten Cluster, über Policies." },
          { kind: "box", box: "note", title: "Queue-Typen", body: ["RabbitMQ bietet Classic Queues, Quorum Queues und Streams. Classic Queues leben auf einem Node; Quorum Queues sind repliziert; Streams behalten Nachrichten auch nach dem Lesen. Die folgenden Kapitel behandeln jeden Typ."] },
        ],
      },
      {
        id: "acks",
        title: "Bestätigungen",
        points: [
          "Bei manuellem Ack bleibt eine Nachricht reserviert, bis der Consumer sie bestätigt.",
          "`nack` oder `reject` mit Requeue legt sie zurück in die Queue.",
          "Auto-ack entfernt die Nachricht in dem Moment, in dem sie gesendet wird.",
        ],
        blocks: [
          { kind: "p", text: "Eine ausgelieferte Nachricht ist **unacknowledged**, bis der Consumer `basic.ack` sendet. Stürzt der Consumer vorher ab oder schließt sein Channel, legt der Broker die Nachricht zurück und liefert sie erneut aus, mit gesetztem `redelivered`-Flag. Mit `basic.nack` oder `basic.reject` lehnt der Consumer eine Nachricht ausdrücklich ab: Mit Requeue geht sie zurück in die Queue, ohne Requeue wird sie verworfen oder dead-lettered." },
          { kind: "diagram", diagram: "ack", caption: "Ausliefern und bestätigen; schalte den Layer für eine abgelehnte Nachricht ein.", layers: { nack: "nack mit Requeue" }, text: "Die Queue tasks liefert eine Nachricht an den Consumer aus, der sie nach der Verarbeitung bestätigt; danach wird die Nachricht entfernt. Bei eingeschaltetem Layer antwortet der Consumer stattdessen mit nack und Requeue, und die Nachricht kehrt in die Queue zurück." },
          { kind: "box", box: "keep", title: "Merke", body: ["Auto-ack ist schnell, aber ein Consumer-Absturz verliert jede Nachricht, die er erhalten und noch nicht verarbeitet hatte. Nutze es nur, wenn Nachrichtenverlust akzeptabel ist."] },
          { kind: "demo", demo: "auto-ack", text: "Vergleiche Auto-ack mit manuellen Bestätigungen." },
        ],
      },
      {
        id: "prefetch",
        title: "Prefetch: wie viel ist unterwegs",
        points: [
          "Prefetch begrenzt die unbestätigten Nachrichten pro Consumer.",
          "Niedriger Prefetch verteilt fair; hoher Prefetch steigert den Durchsatz.",
          "Ohne Limit kann ein Consumer die ganze Queue an sich reißen.",
        ],
        blocks: [
          { kind: "p", text: "Der **Prefetch-Count** (`basic.qos`) begrenzt, wie viele unbestätigte Nachrichten ein Consumer halten darf. Ist das Limit erreicht, wartet der Broker auf ein Ack, bevor er mehr sendet. Ein langsamer Consumer mit Prefetch 1 blockiert so keine Nachrichten, an denen ein schnellerer Consumer schon arbeiten könnte." },
          { kind: "table", head: ["Prefetch", "Wirkung"], rows: [["1", "Fairste Verteilung, niedrigster Durchsatz; gut für lange, ungleiche Jobs."], ["10 bis 300", "Üblicher Bereich für gleichmäßige Last; Netzwerk-Roundtrips werden verdeckt."], ["unlimited", "Riskant: Der erste Consumer bekommt womöglich alles und läuft aus dem Speicher."]] },
          { kind: "demo", demo: "prefetch", text: "Sieh einen schnellen und einen langsamen Consumer mit unterschiedlichem Prefetch." },
        ],
      },
      {
        id: "consumers",
        title: "Welcher Consumer bekommt eine Nachricht",
        points: [
          "Consumer-Priorität bevorzugt manche Consumer, solange sie Kapazität haben.",
          "Single active consumer lässt nur einen Consumer gleichzeitig lesen.",
          "Beides macht die Reihenfolge der Queue leichter nachvollziehbar.",
        ],
        blocks: [
          { kind: "p", text: "Normalerweise bekommt jeder Consumer mit freier Prefetch-Kapazität der Reihe nach Nachrichten. Mit **Consumer-Priorität** (`x-priority`) bedient der Broker zuerst Consumer mit hoher Priorität und weicht erst auf andere aus, wenn diese ausgelastet sind. Mit **single active consumer** an der Queue erhält genau ein Consumer Nachrichten; die anderen warten als Hot Standby und übernehmen, wenn er geht. So bleibt die Reihenfolge strikt." },
          { kind: "box", box: "differs", title: "Versionsunterschied", body: ["Single active consumer gibt es für Classic und Quorum Queues seit RabbitMQ 3.8. Ab 4.0 wählen Quorum Queues den aktiven Consumer nach Consumer-Priorität."], feature: "consumer.singleActive" },
          { kind: "demo", demo: "single-active-consumer", text: "Stoppe den aktiven Consumer und sieh zu, wie der Standby übernimmt." },
          { kind: "demo", demo: "consumer-priority", text: "Bevorzuge einen Consumer gegenüber einem anderen." },
        ],
      },
      {
        id: "check",
        title: "Teste dich",
        points: ["Was passiert mit unbestätigten Nachrichten, wenn ein Consumer verschwindet?"],
        blocks: [
          { kind: "quiz", question: "Ein Consumer mit Prefetch 10 hält 10 unbestätigte Nachrichten, und seine Connection bricht ab. Was passiert mit ihnen?", options: ["Sie gehen verloren.", "Sie kehren in die Queue zurück und werden erneut ausgeliefert, als redelivered markiert.", "Sie bleiben reserviert, bis derselbe Consumer sich wieder verbindet."], answer: 1, why: "Unbestätigte Nachrichten sind nur reserviert. Schließt der Channel, legt der Broker sie zurück, und die nächste Auslieferung trägt das redelivered-Flag. Consumer sollten deshalb idempotent sein." },
        ],
      },
    ],
  },
  {
    id: "reliability",
    part: "queues",
    title: "Zuverlässigkeit",
    lead: "Nachrichten können an drei Stellen verloren gehen: auf dem Weg hinein, im Broker und auf dem Weg hinaus. Jede Stelle hat ihre eigene Absicherung.",
    minutes: 10,
    sections: [
      {
        id: "confirms",
        title: "Publisher confirms",
        points: [
          "Im Confirm-Modus bestätigt der Broker jede veröffentlichte Nachricht.",
          "Ein Ack heißt: Die Queues haben die Verantwortung übernommen.",
          "Unbestätigte Nachrichten muss der Producer erneut senden.",
        ],
        blocks: [
          { kind: "p", text: "Ein Producer kann allein an `basic.publish` nicht erkennen, ob seine Nachricht angekommen ist. Im **Confirm-Modus** antwortet der Broker auf jede Nachricht mit `basic.ack`, sobald alle Ziel-Queues sie angenommen haben (bei durable Queues: sicher geschrieben), oder mit `basic.nack`, wenn das nicht klappte. Der Producer behält unbestätigte Nachrichten und veröffentlicht sie nach einem Timeout oder Reconnect erneut." },
          { kind: "diagram", diagram: "confirms", caption: "Schalte den Layer ein, um die Bestätigung zurückkommen zu sehen.", layers: { confirm: "Confirm" }, text: "Der Producer veröffentlicht an den Exchange orders, der die Nachricht in die Quorum Queue orders routet. Bei eingeschaltetem Layer sendet der Broker anschließend basic.ack an den Producer zurück." },
          { kind: "box", box: "keep", title: "Merke", body: ["Confirms plus manuelle Consumer-Acks ergeben at-least-once-Zustellung. Nach einem erneuten Senden sind Duplikate möglich, deshalb sollten Consumer dieselbe Nachricht ohne Schaden zweimal verarbeiten können."] },
        ],
      },
      {
        id: "ttl",
        title: "Ablauf und Längenlimits",
        points: [
          "`x-message-ttl` und die Property `expiration` lassen Nachrichten ablaufen.",
          "`x-max-length` und `x-max-length-bytes` begrenzen eine Queue.",
          "`x-overflow` entscheidet: älteste verwerfen oder neue ablehnen.",
        ],
        blocks: [
          { kind: "p", text: "Eine **Time to live** entfernt Nachrichten, die zu lange gewartet haben, entweder für die ganze Queue (`x-message-ttl`) oder pro Nachricht (`expiration`). Ein **Längenlimit** begrenzt eine Queue nach Anzahl oder Bytes. Ist das Limit erreicht, entscheidet `x-overflow`: `drop-head` verwirft die älteste Nachricht, `reject-publish` lehnt die neue ab (der Producer bekommt im Confirm-Modus ein nack), und `reject-publish-dlx` dead-lettert die abgelehnte Nachricht zusätzlich." },
          { kind: "box", box: "differs", title: "Versionsunterschied", body: ["`reject-publish` gibt es seit 3.7 und `reject-publish-dlx` seit 3.8. Quorum Queues unterstützen Message-TTL ab 3.10."], feature: "queue.overflow.rejectPublishDlx" },
          { kind: "demo", demo: "ttl-expiry", text: "Lass Nachrichten ablaufen, bevor ein langsamer Consumer sie erreicht." },
          { kind: "demo", demo: "overflow", text: "Fülle eine begrenzte Queue und vergleiche die Overflow-Modi." },
        ],
      },
      {
        id: "dead-letter",
        title: "Dead lettering",
        points: [
          "Abgelehnte, abgelaufene oder überlaufende Nachrichten lassen sich an einen Dead-Letter-Exchange weiterveröffentlichen.",
          "Der Header `x-death` hält fest, warum und wie oft.",
          "Eine TTL auf der Dead-Letter-Queue macht daraus eine Retry-Schleife.",
        ],
        blocks: [
          { kind: "p", text: "Eine Queue mit `x-dead-letter-exchange` verwirft Nachrichten, die sie aufgibt, nicht einfach. Sie veröffentlicht sie an diesen Exchange weiter, auf Wunsch mit neuem Routing Key (`x-dead-letter-routing-key`). Die Gründe sind `rejected`, `expired`, `maxlen` und, bei Quorum Queues, `delivery_limit`. Jedes Mal erhält der Header `x-death` einen Eintrag mit Queue, Grund und Zähler oder aktualisiert ihn." },
          { kind: "diagram", diagram: "dlx", caption: "Eine Retry-Schleife aus Dead lettering und TTL.", layers: { "dead-letter": "Dead letter", retry: "Retry nach TTL" }, text: "Jobs werden an den Exchange work veröffentlicht und in der Queue work gespeichert, die sie an den Worker ausliefert. Lehnt der Worker einen Job ohne Requeue ab, dead-lettert die Queue ihn an work.dlx, der ihn in work.retry speichert. Diese Queue hat eine TTL und dead-lettert abgelaufene Nachrichten zurück an den Exchange work, sodass der Job später erneut versucht wird." },
          { kind: "box", box: "keep", title: "Merke", body: ["Ohne Limit läuft ein Job, der immer fehlschlägt, endlos im Kreis. Prüfe im Consumer den Zähler in `x-death` oder nimm eine Quorum Queue, deren Delivery Limit die Schleife beendet."] },
          { kind: "demo", demo: "retry-dlx", text: "Baue eine Retry-Schleife aus Dead lettering und TTL." },
        ],
      },
      {
        id: "check",
        title: "Teste dich",
        points: ["Welche Absicherung deckt welchen Teil des Weges ab?"],
        blocks: [
          { kind: "quiz", question: "Dein Producer muss wissen, dass jede Bestellung eine durable Queue erreicht hat. Was brauchst du?", options: ["Das `mandatory`-Flag.", "Publisher confirms.", "Einen Dead-Letter-Exchange."], answer: 1, why: "Nur Publisher confirms sagen dem Producer, dass der Broker eine Nachricht angenommen hat. `mandatory` meldet nur nicht routbare Nachrichten, und Dead lettering wirkt erst, nachdem eine Nachricht schon in einer Queue war." },
        ],
      },
    ],
  },
  {
    id: "quorum",
    part: "queues",
    title: "Quorum Queues",
    lead: "Eine Quorum Queue hält eine Kopie auf mehreren Nodes und einigt sich per Mehrheit auf jede Änderung. Sie ist die Standardwahl, wenn Datensicherheit zählt.",
    minutes: 9,
    sections: [
      {
        id: "raft",
        title: "Replikation per Mehrheit",
        points: [
          "Jede Quorum Queue hat einen Leader und Follower auf verschiedenen Nodes.",
          "Eine Änderung zählt, sobald eine Mehrheit sie geschrieben hat.",
          "Drei Mitglieder vertragen einen Ausfall, fünf vertragen zwei.",
        ],
        blocks: [
          { kind: "p", text: "Quorum Queues nutzen das Konsensprotokoll **Raft**. Ein Mitglied ist der **Leader**: Er nimmt Publishes und Auslieferungen an und schickt jede Änderung an die **Follower**. Eine Änderung ist committed, wenn eine Mehrheit der Mitglieder sie geschrieben hat; eine Minderheit ausgefallener Nodes verliert also keine Daten. Fällt der Leader aus, wählen die übrigen Mitglieder einen neuen." },
          { kind: "diagram", diagram: "quorum", caption: "Ein Leader, zwei Follower auf drei Nodes.", layers: { replication: "Replikation" }, text: "Drei Nodes halten je ein Mitglied der Quorum Queue orders. Das Mitglied auf Node 1 ist der Leader. Bei eingeschaltetem Layer hängt er jede Änderung an die Follower auf Node 2 und Node 3 an; eine Änderung ist committed, sobald zwei der drei Mitglieder sie haben." },
          { kind: "box", box: "differs", title: "Versionsunterschied", body: ["Quorum Queues gibt es seit RabbitMQ 3.8. Classic Mirrored Queues, der ältere Replikationsansatz, wurden in 4.0 entfernt."], feature: "queue.quorum" },
        ],
      },
      {
        id: "poison",
        title: "Delivery limit und Poison Messages",
        points: [
          "Quorum Queues zählen, wie oft eine Nachricht zurückgegeben wurde.",
          "Jenseits des Delivery limit wird sie dead-lettered oder verworfen.",
          "Ab 4.0 liegt das Standardlimit bei 20.",
        ],
        blocks: [
          { kind: "p", text: "Eine **Poison Message** bringt jeden Consumer zum Absturz, der sie anfasst, und kommt immer wieder zurück. Quorum Queues zählen fehlgeschlagene Auslieferungen und hören nach `x-delivery-limit` auf: Die Nachricht wird mit dem Grund `delivery_limit` dead-lettered oder, ohne Dead-Letter-Exchange, verworfen." },
          { kind: "box", box: "differs", title: "Versionsunterschied", body: ["Ab 4.0 hat jede Quorum Queue ein Delivery limit von 20, sofern du kein anderes setzt. Ab 4.3 zählen nur `basic.reject` und ein verlorener Channel oder eine verlorene Connection zum Limit; `basic.nack` und Consumer-Timeouts erhöhen stattdessen `x-acquired-count`."], feature: "qq.deliveryLimitDefault20" },
          { kind: "demo", demo: "quorum-poison", text: "Sieh zu, wie eine Poison Message das Delivery limit erreicht." },
        ],
      },
      {
        id: "features",
        title: "Was Quorum Queues anders machen",
        points: [
          "Zurückgelegte Nachrichten landen hinten in der Queue (ab 3.10).",
          "Prioritäten: zwei Stufen ab 4.0, 32 strikte Stufen ab 4.3.",
          "Ab 4.3 warten Delayed Retries, bevor eine zurückgegebene Nachricht erneut ausgeliefert wird.",
        ],
        blocks: [
          { kind: "table", head: ["Aspekt", "Classic Queue", "Quorum Queue"], rows: [["Replikation", "keine (ein Node)", "Raft, Mehrheit der Mitglieder"], ["Position beim Requeue", "ursprüngliche Position", "hinten in der Queue (ab 3.10)"], ["Poison Messages", "kein eingebautes Limit", "Delivery limit, Standard 20 ab 4.0"], ["Prioritäten", "bis zu 255 Stufen über `x-max-priority`", "2 Stufen (4.0), 32 strikte Stufen (4.3)"], ["Nicht durable, exclusive", "möglich", "nicht unterstützt: immer durable"]] },
          { kind: "box", box: "note", title: "Wann Classic Queues weiter passen", body: ["Temporäre, exclusive oder Reply-Queues, die einen Neustart nicht überleben müssen, sind Classic Queues. Alles, was einen Node-Ausfall überstehen muss, gehört in eine Quorum Queue oder einen Stream."] },
          { kind: "demo", demo: "classic-vs-quorum", text: "Lass dieselbe Topologie mit einer Classic und einer Quorum Queue nebeneinander laufen." },
          { kind: "demo", demo: "quorum-delayed-retry", text: "Probiere Delayed Retries an einer Quorum Queue aus (4.3)." },
        ],
      },
      {
        id: "check",
        title: "Teste dich",
        points: ["Wie viele Ausfälle übersteht eine Quorum Queue?"],
        blocks: [
          { kind: "quiz", question: "Eine Quorum Queue hat fünf Mitglieder. Wie viele Nodes dürfen ausfallen, bevor sie keine Nachrichten mehr annimmt?", options: ["Einer", "Zwei", "Vier"], answer: 1, why: "Eine Mehrheit von fünf ist drei. Fallen zwei Mitglieder aus, bleiben drei und bilden weiterhin eine Mehrheit; fallen drei aus, ist die Queue nicht mehr verfügbar." },
        ],
      },
    ],
  },
  {
    id: "streams",
    part: "streams",
    title: "Streams",
    lead: "Ein Stream ist ein Append-only-Log. Lesen entfernt nichts, daher können viele Consumer dieselben Nachrichten lesen, jeder an seiner eigenen Position.",
    minutes: 9,
    sections: [
      {
        id: "log",
        title: "Ein Log statt einer Queue",
        points: [
          "Nachrichten werden angehängt und bekommen einen wachsenden Offset.",
          "Consumer lesen, ohne Nachrichten zu entfernen.",
          "Alte Daten verschwinden nur durch Retention.",
        ],
        blocks: [
          { kind: "p", text: "In einer Queue ist eine konsumierte Nachricht weg. In einem **Stream** bleibt sie: Jede Nachricht bekommt einen **Offset**, eine Zahl, die nur wächst, und Consumer wandern durch das Log wie Leser durch ein Buch. Ein neuer Consumer kann am Anfang beginnen und die Historie wiedergeben, während ein anderer nur neue Nachrichten verfolgt." },
          { kind: "diagram", diagram: "stream", caption: "Zwei Consumer, zwei Positionen im selben Log.", text: "Der Producer clicks hängt an den Stream clickstream an. Ein Consumer startet bei Offset first und liest die Historie ab Offset 0; der andere startet bei next und erhält nur Nachrichten, die nach seinem Abonnement angehängt wurden. Keiner entfernt etwas." },
          { kind: "box", box: "differs", title: "Versionsunterschied", body: ["Streams gibt es seit RabbitMQ 3.9."], feature: "queue.stream" },
        ],
      },
      {
        id: "offsets",
        title: "Wo ein Consumer startet",
        points: [
          "`first`, `last`, `next`, ein absoluter Offset oder ein Zeitstempel.",
          "Der Broker kann die Position eines Consumers unter seinem Namen speichern.",
          "Ab 4.4 kann ein Stream einen Standard-Startpunkt festlegen.",
        ],
        blocks: [
          { kind: "p", text: "Ein Consumer wählt seinen Start mit `x-stream-offset`: `first` (älteste noch vorhandene Nachricht), `last` (Beginn des letzten Chunks), `next` (nur neue Nachrichten), eine Zahl oder ein Zeitpunkt. Consumer, die einen Namen mitgeben, können den Broker ihren Offset speichern lassen und nach einem Neustart dort weitermachen." },
          { kind: "list", items: ["`first`: alles wiedergeben, was noch aufbewahrt wird.", "`last`: nahe am Ende starten, inklusive des jüngsten Chunks.", "`next`: Historie ignorieren, nur lesen, was ab jetzt eintrifft.", "ein Offset: genau dort weitermachen, wo du aufgehört hast.", "ein Zeitstempel: alles seit einem Zeitpunkt, auf Chunk-Ebene."] },
          { kind: "box", box: "differs", title: "Versionsunterschied", body: ["Ab 4.4 legt das Argument `x-stream-initial-offset` den Start für Consumer fest, die keinen wählen."], feature: "stream.initialOffset" },
          { kind: "demo", demo: "stream-replay", text: "Gib einen Stream ab verschiedenen Offsets wieder." },
        ],
      },
      {
        id: "retention",
        title: "Retention",
        points: [
          "Streams werden in Segment-Dateien gespeichert.",
          "`x-max-age` und `x-max-length-bytes` begrenzen, was behalten wird.",
          "Retention entfernt ganze Segmente, nie einzelne Nachrichten.",
        ],
        blocks: [
          { kind: "p", text: "Ein Stream schreibt Nachrichten in **Segmente** mit fester Maximalgröße (`x-stream-max-segment-size-bytes`). **Retention** begrenzt die Gesamtmenge nach Alter (`x-max-age`, zum Beispiel `7D`) oder Größe (`x-max-length-bytes`). Sie greift segmentweise: Das älteste Segment wird erst gelöscht, wenn es vollständig außerhalb des Limits liegt, ein Stream behält also meist etwas mehr als konfiguriert." },
          { kind: "box", box: "keep", title: "Merke", body: ["Ein Stream ohne jedes Retention-Limit wächst, bis die Platte voll ist. Setze immer mindestens ein Limit."] },
          { kind: "demo", demo: "stream-retention", text: "Sieh zu, wie Segmente wechseln und alte verschwinden." },
        ],
      },
      {
        id: "amqp",
        title: "Einen Stream über AMQP 0-9-1 lesen",
        points: [
          "Consumer müssen einen Prefetch setzen und manuelle Acks nutzen.",
          "Acks geben nur Credit zurück; nichts wird entfernt.",
          "`basic.get` und Purge gibt es bei Streams nicht.",
        ],
        blocks: [
          { kind: "p", text: "AMQP-0-9-1-Clients können einen Stream wie eine Queue konsumieren, mit ein paar Regeln: Ein Prefetch muss gesetzt sein, Bestätigungen müssen manuell erfolgen, und der Start wird mit dem Consumer-Argument `x-stream-offset` gewählt. Ein Ack sagt dem Broker nur, dass der Consumer Kapazität für mehr hat; die Nachricht bleibt im Log." },
          { kind: "box", box: "more", title: "Weiterlesen", body: ["Das eigene Stream-Protokoll ist schneller und bietet Funktionen wie Sub-Entry-Batching. Siehe die [Streams-Dokumentation](https://www.rabbitmq.com/docs/streams)."] },
        ],
      },
      {
        id: "check",
        title: "Teste dich",
        points: ["Queue oder Stream?"],
        blocks: [
          { kind: "quiz", question: "Drei Services müssen jedes Bestell-Event verarbeiten, und ein neuer Service muss die Events der letzten Woche lesen können. Was passt am besten?", options: ["Eine Classic Queue mit drei Consumern.", "Ein Stream mit einer Retention von mindestens sieben Tagen.", "Drei Quorum Queues hinter einem Fanout Exchange."], answer: 1, why: "Ein Stream lässt jeden Service alle Events unabhängig lesen und erlaubt Neulingen, die Historie wiederzugeben. Drei Queues würden zwar jedem Service eine Kopie geben, aber ein neuer Service könnte vergangene Events nicht sehen." },
        ],
      },
    ],
  },
  {
    id: "super-streams",
    part: "streams",
    title: "Super Streams und Filter",
    lead: "Reicht ein Stream nicht aus, verteilt ein Super Stream die Last auf Partitions. Filter lassen Consumer Daten überspringen, die sie nicht brauchen.",
    minutes: 8,
    sections: [
      {
        id: "partitions",
        title: "Partitions",
        points: [
          "Ein Super Stream ist eine Menge gewöhnlicher Streams hinter einem Exchange.",
          "Ein Hash des Routing Key wählt die Partition.",
          "Die Reihenfolge bleibt pro Partition erhalten, nicht über alle hinweg.",
        ],
        blocks: [
          { kind: "p", text: "Ein **Super Stream** ist ein logischer Stream aus mehreren Partition-Streams. RabbitMQ speichert ihn als Direct Exchange plus einen Stream pro Partition. Der Producer-Client hasht einen Routing Key, meist einen fachlichen Schlüssel wie eine Kunden-ID, um die Partition zu wählen. Alle Nachrichten eines Kunden landen so in derselben Partition und behalten ihre Reihenfolge." },
          { kind: "diagram", diagram: "superstream", caption: "Drei Partitions, zwei Consumer derselben Gruppe.", text: "Der Producer hasht die Kunden-ID und veröffentlicht über den Super Stream invoices in eine von drei Partitions, invoices-0 bis invoices-2. Zwei Consumer teilen sich den Namen billing: Jede Partition hat genau einen aktiven Consumer, also liest billing #1 die Partitions 0 und 2 und billing #2 die Partition 1." },
          { kind: "box", box: "differs", title: "Versionsunterschied", body: ["Super Streams gibt es seit RabbitMQ 3.11."], feature: "stream.superStream" },
        ],
      },
      {
        id: "sac",
        title: "Single active consumer pro Partition",
        points: [
          "Consumer mit demselben Namen bilden eine Gruppe.",
          "Jede Partition wird von genau einem Mitglied der Gruppe gelesen.",
          "Geht ein Mitglied, wandern seine Partitions zu den anderen.",
        ],
        blocks: [
          { kind: "p", text: "Um einen Super Stream parallel zu verarbeiten, ohne die Reihenfolge zu verlieren, nutzen Consumer **single active consumer** mit einem gemeinsamen Namen. Der Broker weist jede Partition einem Mitglied zu; die anderen bleiben für diese Partition untätig. Skalieren heißt, Mitglieder hinzuzufügen, höchstens so viele wie Partitions." },
          { kind: "demo", demo: "super-stream", text: "Route per Key in Partitions und stoppe einen Consumer, um die Neuverteilung zu sehen." },
        ],
      },
      {
        id: "filtering",
        title: "Filtern",
        points: [
          "Producer versehen Nachrichten mit einem Filterwert.",
          "Der Broker überspringt Chunks, die keinen gewünschten Wert enthalten.",
          "Der Client verwirft den nicht passenden Rest eines Chunks trotzdem selbst.",
        ],
        blocks: [
          { kind: "p", text: "Streams senden Daten in **Chunks**. Beim Filtern hängt der Producer einen Filterwert (`x-stream-filter-value`) an, etwa eine Region, und jeder Chunk vermerkt, welche Werte er enthält. Ein Consumer, der `eu` anfragt, erhält nur Chunks mit mindestens einer `eu`-Nachricht. Da ein Chunk als Ganzes ausgeliefert wird, muss der Client die übrigen Nachrichten selbst verwerfen." },
          { kind: "box", box: "keep", title: "Merke", body: ["Filtern spart Netzwerkverkehr, garantiert aber keine Korrektheit: Prüfe den Wert immer auch im Consumer. Der Simulator zeigt diese clientseitigen Verwürfe im Trace."] },
          { kind: "box", box: "differs", title: "Versionsunterschied", body: ["Chunk-Filterung gibt es seit 3.13. AMQP-1.0-Clients können ab 4.1 nach Message-Properties und ab 4.2 mit SQL-Ausdrücken filtern."], feature: "stream.filter.bloom" },
          { kind: "demo", demo: "stream-filter", text: "Filtere einen Stream nach Region." },
        ],
      },
      {
        id: "check",
        title: "Teste dich",
        points: ["Wie viele Consumer können gleichzeitig an einem Super Stream arbeiten?"],
        blocks: [
          { kind: "quiz", question: "Ein Super Stream hat drei Partitions, und fünf Consumer teilen sich einen Namen mit single active consumer. Wie viele von ihnen erhalten Nachrichten?", options: ["Alle fünf", "Drei", "Einer"], answer: 1, why: "Jede Partition hat genau einen aktiven Consumer, also arbeiten höchstens drei Mitglieder gleichzeitig. Die anderen zwei warten und übernehmen, falls ein aktiver geht." },
        ],
      },
    ],
  },
  {
    id: "cluster",
    part: "cluster",
    title: "Cluster",
    lead: "Ein RabbitMQ-Cluster ist eine Gruppe von Nodes, die Benutzer, Exchanges und Queue-Definitionen teilen. Welche Daten einen Ausfall überstehen, hängt vom Queue-Typ ab.",
    minutes: 8,
    sections: [
      {
        id: "nodes",
        title: "Nodes und was sie teilen",
        points: [
          "Alle Nodes kennen alle Exchanges, Bindings, Benutzer und Policies.",
          "Der Inhalt einer Queue liegt nur dort, wo ihre Mitglieder liegen.",
          "Clients dürfen sich mit jedem Node verbinden.",
        ],
        blocks: [
          { kind: "p", text: "In einem Cluster werden **Metadaten** wie Exchanges, Bindings und Queue-Definitionen auf jeden Node repliziert. Die **Nachrichten** einer Queue nicht: Eine Classic Queue lebt auf einem Node, eine Quorum Queue und ein Stream auf den Nodes ihrer Mitglieder. Ein Client, der mit irgendeinem Node verbunden ist, erreicht jede Queue; der Cluster leitet intern weiter." },
          { kind: "box", box: "differs", title: "Versionsunterschied", body: ["Der Metadaten-Store wechselte von Mnesia zu Khepri, einem Raft-basierten Store: experimentell in 3.13, Standard für neue Cluster in 4.2 und ab 4.3 der einzige Store. Mit Khepri gelten die Strategien von Mnesia zum Umgang mit Partitionen nicht mehr."], feature: "metadata.khepri" },
        ],
      },
      {
        id: "failure",
        title: "Wenn ein Node ausfällt",
        points: [
          "Follower bemerken fehlende Heartbeats und wählen einen neuen Leader.",
          "Der neue Leader hat jede committed Nachricht.",
          "Eine Classic Queue auf dem ausgefallenen Node ist nicht verfügbar, bis er zurückkehrt.",
        ],
        blocks: [
          { kind: "p", text: "Die Mitglieder einer Quorum Queue tauschen Heartbeats aus. Antwortet der Leader nicht mehr, startet ein Follower eine Wahl für einen neuen **Term**; das Mitglied mit der Stimmenmehrheit wird Leader und macht weiter. Nachrichten, die eine Mehrheit geschrieben hatte, gehen nicht verloren. Classic Queues haben keinen solchen Mechanismus: Ihre Daten sind nicht verfügbar, solange ihr Node ausgefallen ist." },
          { kind: "diagram", diagram: "cluster", caption: "Schalte den Layer ein, um den Node des Leaders ausfallen zu lassen.", layers: { failure: "Node 1 fällt aus" }, text: "Normalerweise sendet der Leader auf Node 1 Heartbeats an die Follower auf Node 2 und Node 3. Bei eingeschaltetem Layer ist Node 1 ausgefallen: Der Follower auf Node 3 stimmt für Node 2, der neuer Leader wird und weiter zu Node 3 repliziert." },
          { kind: "box", box: "note", title: "Kommt in den Simulator", body: ["Die Cluster-Simulation mit stoppbaren Nodes, Netzwerk-Partitionen und sichtbaren Raft-Terms ist in Arbeit. Die Cluster-Demos werden freigeschaltet, sobald sie fertig ist."] },
          { kind: "demo", demo: "quorum-failover", text: "Stoppe den Node des Leaders und sieh dir die Wahl an." },
        ],
      },
      {
        id: "partitions",
        title: "Netzwerk-Partitionen",
        points: [
          "Eine Partition teilt den Cluster in Gruppen, die sich nicht sehen.",
          "Nur die Seite mit Mehrheit hält eine Quorum Queue verfügbar.",
          "Ungerade Cluster-Größen vermeiden Patt-Situationen.",
        ],
        blocks: [
          { kind: "p", text: "Bei einer **Netzwerk-Partition** laufen alle Nodes, aber manche erreichen die anderen nicht. Für Quorum Queues und Streams gilt eine einfache Regel: Die Seite mit der Mehrheit der Mitglieder einer Queue arbeitet weiter, die Minderheit bedient diese Queue nicht mehr. Deshalb haben Cluster meist drei oder fünf Nodes und verteilen sie auf Availability Zones." },
          { kind: "demo", demo: "network-partition", text: "Trenne das Netzwerk zwischen Nodes und sieh, welche Seite weiterarbeitet." },
        ],
      },
      {
        id: "check",
        title: "Teste dich",
        points: ["Welche Daten überstehen einen Node-Ausfall?"],
        blocks: [
          { kind: "quiz", question: "Ein Cluster mit drei Nodes verliert einen Node. Welche Queue ist danach nicht verfügbar?", options: ["Eine Quorum Queue mit Mitgliedern auf allen drei Nodes.", "Eine Classic Queue, die auf dem ausgefallenen Node lag.", "Ein Stream mit Replikas auf allen drei Nodes."], answer: 1, why: "Quorum Queues und Streams haben noch eine Mehrheit ihrer Mitglieder. Die Classic Queue existierte nur auf dem ausgefallenen Node." },
        ],
      },
    ],
  },
  {
    id: "glossary",
    part: "appendix",
    title: "Glossar",
    lead: "Kurze Definitionen der Begriffe, die im Simulator und in diesem Lernpfad vorkommen.",
    minutes: 4,
    sections: [
      {
        id: "terms",
        title: "Begriffe",
        points: ["Das Vokabular von RabbitMQ an einem Ort."],
        blocks: [
          {
            kind: "terms",
            terms: [
              ["Ack (Acknowledgement)", "Die Bestätigung des Consumers, dass eine Nachricht verarbeitet wurde; erst dann entfernt die Queue sie."],
              ["Alternate exchange", "Ein Exchange, der die Nachrichten erhält, die ein anderer Exchange nicht routen kann."],
              ["Binding", "Eine Regel, die einen Exchange mit einer Queue oder einem anderen Exchange verbindet, mit einem Binding Key oder Header-Argumenten."],
              ["Channel", "Eine leichtgewichtige Sitzung innerhalb einer Connection; Prefetch, Confirms und Consumer gehören dazu."],
              ["Chunk", "Ein Bündel von Stream-Nachrichten, das als eine Einheit gespeichert und ausgeliefert wird."],
              ["Consumer", "Eine Anwendung, die eine Queue oder einen Stream abonniert hat."],
              ["Dead-letter exchange", "Der Exchange, an den eine Queue abgelehnte, abgelaufene oder überlaufende Nachrichten weiterveröffentlicht."],
              ["Delivery limit", "Die Zahl fehlgeschlagener Auslieferungen, nach der eine Quorum Queue eine Nachricht aufgibt."],
              ["Exchange", "Nimmt veröffentlichte Nachrichten entgegen und routet sie nach Typ und Bindings in Queues."],
              ["Offset", "Die Position einer Nachricht in einem Stream; sie wächst nur."],
              ["Prefetch", "Die maximale Zahl unbestätigter Nachrichten, die ein Consumer halten darf."],
              ["Producer", "Eine Anwendung, die Nachrichten veröffentlicht."],
              ["Publisher confirm", "Die Bestätigung des Brokers an einen Producer, dass eine Nachricht angenommen wurde."],
              ["Queue", "Ein geordneter Puffer, aus dem jede Nachricht an einen Consumer geht."],
              ["Quorum queue", "Eine replizierte Queue, die sich per Mehrheit (Raft) auf Änderungen einigt."],
              ["Retention", "Die Regel, die bestimmt, wie viele Daten ein Stream behält, nach Alter oder Größe."],
              ["Routing key", "Ein String, den der Producer an eine Nachricht setzt; Exchanges vergleichen ihn mit Binding Keys."],
              ["Single active consumer", "Nur ein Consumer einer Queue oder Partition erhält Nachrichten; die anderen warten."],
              ["Stream", "Ein Append-only-Log, das Consumer lesen, ohne Nachrichten zu entfernen."],
              ["Super stream", "Ein partitionierter Stream: mehrere Streams hinter einem Exchange."],
              ["TTL", "Time to live: wie lange eine Nachricht warten darf, bevor sie abläuft."],
            ],
          },
        ],
      },
    ],
  },
];
