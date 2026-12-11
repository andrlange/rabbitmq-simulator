import type { LearnChapter } from "./types";

/** Spanish learning path: mirrors the structure of en.ts. */
export const ES: LearnChapter[] = [
  {
    id: "intro",
    part: "basics",
    title: "¿Qué es RabbitMQ?",
    lead: "Una orientación breve: qué es RabbitMQ, qué problemas resuelve y cuándo encaja mejor otra herramienta.",
    minutes: 4,
    sections: [
      {
        id: "what",
        title: "Un message broker",
        points: [
          "RabbitMQ es un message broker de código abierto.",
          "Las aplicaciones le entregan mensajes; él los enruta, los guarda y los entrega.",
          "Habla varios protocolos y funciona como un solo nodo o como un cluster.",
        ],
        blocks: [
          { kind: "p", text: "RabbitMQ es un **message broker**: un servidor que acepta mensajes de unas aplicaciones y los entrega a otras. Apareció en 2007, está escrito en Erlang y es de código abierto bajo la Mozilla Public License 2.0. Hoy lo mantiene un equipo de Broadcom junto con la comunidad." },
          { kind: "p", text: "Los clientes se conectan mediante **AMQP 0-9-1**, su protocolo original, y desde la 4.0 también mediante **AMQP 1.0**. Los plugins añaden **MQTT** para dispositivos y **STOMP** para clientes de texto sencillos, y el **protocolo stream** da acceso rápido a los streams. Hay bibliotecas cliente para prácticamente cualquier lenguaje." },
        ],
      },
      {
        id: "why",
        title: "Por qué poner un broker en medio",
        points: [
          "Emisores y receptores ya no necesitan conocerse ni esperarse.",
          "Las queues absorben los picos de carga; los consumers trabajan a su propio ritmo.",
          "Los acknowledgements y los confirms hacen fiables las entregas.",
        ],
        blocks: [
          { kind: "p", text: "Sin un broker, una tienda online que registra un pedido tiene que llamar directamente a facturación, envíos y correo electrónico, y falla cuando uno de ellos está caído o va lento. Con un broker publica un único mensaje, **order.created**, y sigue adelante. Cada servicio recoge su copia cuando está listo." },
          { kind: "list", items: [
            "**Desacoplamiento:** los servicios se pueden añadir, sustituir o reiniciar sin tocar al emisor.",
            "**Búfer:** una ráfaga de mensajes espera en una queue en lugar de sobrecargar a los receptores.",
            "**Reparto de trabajo:** varios consumers comparten una queue y escalan juntos.",
            "**Entrega fiable:** un mensaje sale del broker solo cuando un consumer lo ha confirmado.",
          ] },
          { kind: "demo", demo: "pub-sub", text: "Un mensaje, varios servicios: cada suscriptor recibe su propia copia." },
        ],
      },
      {
        id: "models",
        title: "Queues y streams",
        points: [
          "Una queue entrega cada mensaje a un consumer y después lo olvida.",
          "Un stream guarda un log de solo anexado que cada consumer puede leer y reproducir.",
          "El resto de este recorrido trata ambos, paso a paso.",
        ],
        blocks: [
          { kind: "p", text: "RabbitMQ ofrece dos formas de guardar mensajes. Una **queue** funciona como una lista de tareas: un consumer toma un mensaje, lo confirma y desaparece. Las classic queues viven en un nodo; las **quorum queues** se replican en varios nodos y son la opción segura por defecto para datos importantes. Un **stream** funciona como un cuaderno de bitácora: los mensajes permanecen hasta que un límite de retención los elimina, y cada consumer lee desde su propia posición." },
          { kind: "diagram", diagram: "stream", caption: "Un stream: un log, varios lectores cada uno en su posición.", text: "Un producer añade mensajes al stream. Dos consumers leen el mismo log de forma independiente: uno desde el primer offset, otro solo los mensajes nuevos." },
        ],
      },
      {
        id: "limits",
        title: "Cuándo encaja mejor otra cosa",
        points: [
          "Un broker mueve mensajes; no es una base de datos.",
          "Los archivos grandes van a un almacenamiento; envía una referencia.",
          "Para análisis sobre historiales largos, ayuda un stream o una plataforma de logs.",
        ],
        blocks: [
          { kind: "p", text: "Las queues están pensadas para ser cortas. Si necesitas buscar, actualizar o guardar datos durante meses, usa una base de datos. Los mensajes deben ser pequeños: desde la 4.0 el límite por defecto es de 16 MiB, y las cargas grandes lo ralentizan todo. Guarda el archivo en un almacenamiento de objetos y envía su dirección." },
          { kind: "box", box: "keep", title: "Ten presente", body: ["Una queue sana es corta. Una queue que crece significa que los consumers no dan abasto, y eso merece una alerta."] },
        ],
      },
      {
        id: "check",
        title: "Ponte a prueba",
        points: ["¿Cuál es la diferencia entre una queue y un stream?"],
        blocks: [
          { kind: "quiz", question: "Tres servicios necesitan cada evento de pedido, y más adelante un nuevo servicio de informes también debe leer todos los eventos pasados. ¿Qué encaja mejor?", options: ["Una classic queue de la que consumen los cuatro servicios.", "Un stream: cada servicio lee el mismo log desde su propia posición, y los nuevos lectores pueden empezar desde el principio.", "Enviar cada evento tres veces desde la tienda."], answer: 1, why: "Los consumers de una misma queue compiten por los mensajes, así que cada evento llega solo a uno de ellos. Un stream conserva los eventos y permite que cada lector, incluidos los posteriores, empiece donde quiera." },
        ],
      },
    ],
  },
  {
    id: "basics",
    part: "basics",
    title: "Cómo viaja un mensaje",
    lead: "Antes de que cualquier función tenga sentido, sigue un mensaje desde la aplicación que lo envía hasta la aplicación que lo procesa.",
    minutes: 6,
    sections: [
      {
        id: "broker",
        title: "Qué hace un broker",
        points: [
          "Un broker desacopla al emisor de un mensaje de sus receptores.",
          "Emisores y receptores solo conocen al broker, no se conocen entre sí.",
          "El broker guarda los mensajes hasta que alguien los ha procesado.",
        ],
        blocks: [
          { kind: "p", text: "Un message broker se sitúa entre aplicaciones. Un lado entrega mensajes y el otro los recoge cuando tiene capacidad. Ninguno tiene que estar en línea al mismo tiempo, y ninguno necesita saber cuántos interlocutores hay al otro lado." },
          { kind: "p", text: "RabbitMQ es un broker de este tipo. Su protocolo principal es **AMQP 0-9-1**; desde la 4.0 también habla AMQP 1.0 de forma nativa, y los plugins añaden MQTT y STOMP. Este simulador modela primero la vista de AMQP 0-9-1, porque todos los demás protocolos se asignan a los mismos bloques básicos." },
          { kind: "box", box: "keep", title: "Ten presente", body: ["El broker no es una base de datos. Está pensado para mover mensajes con rapidez; una queue que crece sin parar es una señal de alarma, no una estrategia de almacenamiento."] },
        ],
      },
      {
        id: "path",
        title: "Producer, exchange, queue, consumer",
        points: [
          "Los producers publican en un exchange, nunca directamente en una queue.",
          "Los bindings indican al exchange qué queues reciben una copia.",
          "Los consumers leen de las queues y confirman cada mensaje.",
        ],
        blocks: [
          { kind: "p", text: "Un **producer** publica un mensaje en un **exchange**. El exchange no almacena nada: mira la routing key del mensaje (y a veces sus headers) y la compara con sus **bindings**. Cada binding que coincide deja una copia en la **queue** enlazada. Un **consumer** suscrito a esa queue recibe el mensaje y lo confirma cuando termina el trabajo." },
          { kind: "diagram", diagram: "path", caption: "Un mensaje en camino: publicar, enrutar, entregar.", text: "El producer checkout publica en el exchange orders con la routing key order.created. Un binding de orders a la queue billing coincide con esa clave, así que la queue almacena el mensaje. Después la queue lo entrega al consumer invoice-worker." },
          { kind: "p", text: "Incluso cuando parece que un producer escribe directamente en una queue, hay un exchange de por medio: el **default exchange** (su nombre es la cadena vacía) tiene un binding implícito con cada queue, que usa el nombre de la queue como routing key." },
          { kind: "demo", demo: "work-queue", text: "Observa cómo un producer y dos consumers se reparten el trabajo de una sola queue." },
        ],
      },
      {
        id: "connections",
        title: "Conexiones y canales",
        points: [
          "Una aplicación abre una conexión TCP con el broker.",
          "Dentro de ella, canales ligeros llevan el trabajo real.",
          "Prefetch, confirms y consumers pertenecen a un canal.",
        ],
        blocks: [
          { kind: "p", text: "Abrir una conexión TCP es relativamente costoso, así que las aplicaciones mantienen una **conexión** de larga duración y abren varios **canales** dentro de ella. Cada canal es una conversación independiente: un hilo publica en su propio canal mientras otro consume en un segundo canal." },
          { kind: "box", box: "note", title: "En el simulador", body: ["Las conexiones y los canales están implícitos: cada producer y consumer se comporta como un cliente con su propio canal. Los ajustes que viven en un canal, como el prefetch o el modo confirm, aparecen directamente en el producer o el consumer."] },
        ],
      },
      {
        id: "check",
        title: "Ponte a prueba",
        points: ["¿Adónde va primero un mensaje cuando un producer lo publica?"],
        blocks: [
          { kind: "quiz", question: "Un producer publica un mensaje con la routing key `report` y sin nombre de exchange. ¿Qué ocurre?", options: ["El mensaje se descarta porque no se indicó ningún exchange.", "El default exchange lo enruta a la queue llamada `report`, si esa queue existe.", "El broker crea automáticamente una queue llamada `report`."], answer: 1, why: "El nombre de exchange vacío significa el default exchange. Está enlazado a cada queue por su nombre, así que el mensaje llega a la queue `report` si existe; en caso contrario no es enrutable." },
        ],
      },
    ],
  },
  {
    id: "exchanges",
    part: "basics",
    title: "Exchanges y enrutamiento",
    lead: "El tipo de exchange decide cómo se comparan las routing keys y los bindings. Cuatro tipos cubren casi cualquier necesidad de enrutamiento.",
    minutes: 9,
    sections: [
      {
        id: "direct",
        title: "Direct: coincidencia exacta",
        points: [
          "Un exchange direct compara la routing key con la binding key carácter por carácter.",
          "Varias queues pueden usar la misma binding key; cada una recibe una copia.",
          "Una queue puede tener varios bindings.",
        ],
        blocks: [
          { kind: "p", text: "Un exchange **direct** entrega un mensaje a cada queue cuya binding key sea exactamente igual a la routing key. Es la opción natural cuando un mensaje tiene una categoría clara, como un nivel de log o un código de región." },
          { kind: "diagram", diagram: "direct", caption: "Niveles de log como routing keys.", text: "El producer logger publica con la routing key error en el exchange direct logs. La queue errors está enlazada con la clave error; la queue all-logs está enlazada dos veces, con error y con info. Ambas queues reciben el mensaje." },
          { kind: "demo", demo: "routing-direct", text: "Enruta niveles de log a distintas queues." },
        ],
      },
      {
        id: "fanout",
        title: "Fanout: todos reciben una copia",
        points: [
          "Un exchange fanout ignora la routing key.",
          "Cada queue enlazada recibe todos los mensajes.",
          "Uso típico: publicación/suscripción, invalidación de caché, actualizaciones en vivo.",
        ],
        blocks: [
          { kind: "p", text: "Un exchange **fanout** copia cada mensaje a todas las queues enlazadas e ignora por completo las routing keys. Añadir un suscriptor significa declarar una nueva queue y enlazarla; el producer no cambia." },
          { kind: "diagram", diagram: "fanout", caption: "Un tick de precio, tres suscriptores independientes.", text: "El producer prices publica en el exchange fanout ticks. Las queues dashboard, archive y alerts están enlazadas a él, y cada una recibe su propia copia de cada mensaje." },
          { kind: "demo", demo: "pub-sub", text: "Mira cómo un mensaje se reparte entre varias queues." },
        ],
      },
      {
        id: "topic",
        title: "Topic: patrones con comodines",
        points: [
          "Las routing keys son palabras separadas por puntos, como `eu.order.created`.",
          "`*` coincide con exactamente una palabra, `#` con cero o más palabras.",
          "Una queue enlazada con `#` recibe todo.",
        ],
        blocks: [
          { kind: "p", text: "Un exchange **topic** trata las routing keys como palabras separadas por puntos y las binding keys como patrones. Con `*` para exactamente una palabra y `#` para cualquier número de palabras, los consumers pueden suscribirse justo a la porción de tráfico que necesitan." },
          { kind: "diagram", diagram: "topic", caption: "Tres patrones frente a una routing key.", text: "La routing key eu.order.created llega a las tres queues: eu-orders mediante el patrón eu.order.*, all-orders mediante *.order.* y audit mediante #." },
          { kind: "box", box: "keep", title: "Ten presente", body: ["`*` representa exactamente una palabra y nunca cruza un punto: `eu.*` coincide con `eu.order`, pero no con `eu.order.created`. Usa `eu.#` para todo el subárbol."] },
          { kind: "demo", demo: "topics", text: "Experimenta con patrones topic." },
        ],
      },
      {
        id: "headers",
        title: "Headers: coincidencia por headers del mensaje",
        points: [
          "Un exchange headers ignora la routing key y compara los headers del mensaje.",
          "`x-match: all` exige que coincidan todos los headers, `any` solo uno.",
          "Desde la 3.10, `all-with-x` y `any-with-x` también comparan los headers que empiezan por `x-`.",
        ],
        blocks: [
          { kind: "p", text: "Un exchange **headers** enruta según pares clave-valor de los headers del mensaje. Los argumentos del binding enumeran los valores esperados más `x-match`, que decide si deben estar presentes todos o basta con uno." },
          { kind: "box", box: "differs", title: "Diferencia entre versiones", body: ["Los headers cuyo nombre empieza por `x-` se ignoran con `all` y `any`. Las variantes `all-with-x` y `any-with-x` los incluyen; existen desde RabbitMQ 3.10."], feature: "exchange.headers.withX" },
          { kind: "demo", demo: "headers", text: "Enruta por los headers de formato y región." },
        ],
      },
      {
        id: "unroutable",
        title: "Cuando nada coincide",
        points: [
          "Por defecto, un mensaje no enrutable se descarta en silencio.",
          "El flag `mandatory` lo devuelve al producer.",
          "Un alternate exchange lo recoge dentro del broker.",
        ],
        blocks: [
          { kind: "p", text: "Si ningún binding coincide, el mensaje se descarta y el producer no se entera. Dos herramientas evitan esa pérdida silenciosa. Con el flag **mandatory**, el broker devuelve el mensaje al producer (`basic.return`). Un **alternate exchange**, configurado en el exchange, recibe todos los mensajes que ese exchange no puede enrutar; lo habitual es un exchange fanout con una queue que lo recoge todo detrás." },
          { kind: "diagram", diagram: "alternate", caption: "Activa la capa para ver adónde va el refund no enrutable.", layers: { ae: "Alternate exchange" }, text: "El producer publica con la routing key refund en el exchange payments, que solo tiene un binding para card. Sin un alternate exchange, el mensaje se pierde. Con la capa activada, payments lo reenvía a su alternate exchange unrouted, un exchange fanout que lo entrega a la queue unrouted." },
          { kind: "demo", demo: "alternate-exchange", text: "Recoge mensajes no enrutables en un alternate exchange." },
          { kind: "demo", demo: "mandatory", text: "Recupera los mensajes no enrutables con el flag mandatory." },
        ],
      },
      {
        id: "check",
        title: "Ponte a prueba",
        points: ["¿Qué patrón coincide con qué routing key?"],
        blocks: [
          { kind: "quiz", question: "Un exchange topic tiene un binding `stock.*.nyse`. ¿Qué routing key coincide?", options: ["`stock.nyse`", "`stock.ibm.nyse`", "`stock.ibm.class-a.nyse`"], answer: 1, why: "`*` representa exactamente una palabra. `stock.ibm.nyse` tiene una palabra en esa posición; la primera clave no tiene ninguna y la tercera tiene dos." },
        ],
      },
    ],
  },
  {
    id: "delivery",
    part: "queues",
    title: "Queues y entrega",
    lead: "Una queue guarda los mensajes en orden hasta que un consumer los recoge. Cuántos entrega a la vez y qué ocurre cuando falla el procesamiento depende de ti.",
    minutes: 9,
    sections: [
      {
        id: "queues",
        title: "Qué promete una queue",
        points: [
          "Una queue está ordenada: el primero en entrar es el primero en salir, salvo que haya prioridades.",
          "Cada mensaje va a un consumer de la queue.",
          "Varios consumers se reparten el trabajo por turnos (round-robin).",
        ],
        blocks: [
          { kind: "p", text: "Una queue almacena los mensajes en orden de llegada y entrega cada uno a exactamente uno de sus consumers. Con varios consumers en la misma queue, RabbitMQ reparte los mensajes entre ellos; es el patrón clásico de **work queue** para repartir carga." },
          { kind: "p", text: "Las queues tienen propiedades que se fijan al declararlas: las queues **durable** sobreviven a un reinicio del broker, las queues **exclusive** pertenecen a una conexión y las queues **auto-delete** desaparecen cuando se va su último consumer. Comportamientos como los límites de longitud o un TTL de mensaje se configuran mediante **argumentos** (`x-…`) o, en un cluster real, mediante policies." },
          { kind: "box", box: "note", title: "Tipos de queue", body: ["RabbitMQ ofrece classic queues, quorum queues y streams. Las classic queues viven en un node; las quorum queues están replicadas; los streams conservan los mensajes después de leerlos. Los capítulos siguientes tratan cada tipo."] },
        ],
      },
      {
        id: "acks",
        title: "Acknowledgements",
        points: [
          "Con ack manual, un mensaje queda reservado hasta que el consumer lo confirma.",
          "`nack` o `reject` con requeue lo devuelve a la queue.",
          "El auto-ack elimina el mensaje en el momento en que se envía.",
        ],
        blocks: [
          { kind: "p", text: "Un mensaje entregado está **sin confirmar** hasta que el consumer envía `basic.ack`. Si el consumer se cae o su canal se cierra antes, el broker devuelve el mensaje a la queue y lo entrega de nuevo con el flag `redelivered` activado. Con `basic.nack` o `basic.reject`, el consumer rechaza un mensaje de forma explícita: con requeue vuelve a la queue; sin requeue se descarta o pasa a dead letter." },
          { kind: "diagram", diagram: "ack", caption: "Entrega y confirmación; activa la capa para ver un mensaje rechazado.", layers: { nack: "nack con requeue" }, text: "La queue tasks entrega un mensaje al consumer, que lo confirma tras procesarlo; el mensaje se elimina. Con la capa activada, el consumer responde en cambio con nack y requeue, y el mensaje vuelve a la queue." },
          { kind: "box", box: "keep", title: "Ten presente", body: ["El auto-ack es rápido, pero si el consumer se cae pierde todos los mensajes que había recibido y aún no había procesado. Úsalo solo cuando perder mensajes sea aceptable."] },
          { kind: "demo", demo: "auto-ack", text: "Compara el auto-ack con los acknowledgements manuales." },
        ],
      },
      {
        id: "prefetch",
        title: "Prefetch: cuánto está en vuelo",
        points: [
          "El prefetch limita los mensajes sin confirmar por consumer.",
          "Un prefetch bajo reparte el trabajo con equidad; uno alto aumenta el throughput.",
          "Sin límite, un consumer puede acaparar toda la queue.",
        ],
        blocks: [
          { kind: "p", text: "El **prefetch count** (`basic.qos`) limita cuántos mensajes sin confirmar puede tener un consumer. Cuando se alcanza el límite, el broker espera un ack antes de enviar más. Así, un consumer lento con prefetch 1 nunca bloquea mensajes en los que un consumer más rápido ya podría estar trabajando." },
          { kind: "table", head: ["Prefetch", "Efecto"], rows: [["1", "Reparto más equitativo y menor throughput; adecuado para tareas largas y desiguales."], ["10 a 300", "Rango habitual para cargas estables; oculta las idas y vueltas de red."], ["sin límite", "Arriesgado: el primer consumer puede recibirlo todo y quedarse sin memoria."]] },
          { kind: "demo", demo: "prefetch", text: "Observa un consumer rápido y otro lento con distintos valores de prefetch." },
        ],
      },
      {
        id: "consumers",
        title: "Elegir qué consumer recibe un mensaje",
        points: [
          "La prioridad de consumer prefiere a algunos consumers mientras tengan capacidad.",
          "Single active consumer permite que lea un solo consumer a la vez.",
          "Ambas opciones hacen más fácil razonar sobre el orden de la queue.",
        ],
        blocks: [
          { kind: "p", text: "Normalmente cada consumer con capacidad de prefetch libre recibe mensajes por turnos. Con la **prioridad de consumer** (`x-priority`), el broker sirve primero a los consumers de mayor prioridad y solo pasa a los demás cuando están ocupados. Con **single active consumer** en la queue, exactamente un consumer recibe mensajes; los otros esperan como respaldo en caliente y toman el relevo cuando ese se va, lo que mantiene un orden estricto." },
          { kind: "box", box: "differs", title: "Diferencia entre versiones", body: ["Single active consumer existe para classic queues y quorum queues desde RabbitMQ 3.8. Desde la 4.0, las quorum queues eligen el consumer activo según la prioridad de consumer."], feature: "consumer.singleActive" },
          { kind: "demo", demo: "single-active-consumer", text: "Detén el consumer activo y observa cómo el de respaldo toma el relevo." },
          { kind: "demo", demo: "consumer-priority", text: "Da preferencia a un consumer sobre otro." },
        ],
      },
      {
        id: "check",
        title: "Ponte a prueba",
        points: ["¿Qué ocurre con los mensajes sin confirmar cuando un consumer desaparece?"],
        blocks: [
          { kind: "quiz", question: "Un consumer con prefetch 10 tiene 10 mensajes sin confirmar y su conexión se cae. ¿Qué pasa con ellos?", options: ["Se pierden.", "Vuelven a la queue y se entregan de nuevo, marcados como redelivered.", "Siguen reservados hasta que el mismo consumer se reconecte."], answer: 1, why: "Los mensajes sin confirmar solo están reservados. Cuando el canal se cierra, el broker los devuelve a la queue y la siguiente entrega lleva el flag redelivered, por lo que los consumers deben ser idempotentes." },
        ],
      },
    ],
  },
  {
    id: "reliability",
    part: "queues",
    title: "Fiabilidad",
    lead: "Los mensajes pueden perderse en tres puntos: a la entrada, dentro del broker y a la salida. Cada punto tiene su propia salvaguarda.",
    minutes: 10,
    sections: [
      {
        id: "confirms",
        title: "Publisher confirms",
        points: [
          "En modo confirm, el broker confirma cada mensaje publicado.",
          "Un ack significa que las queues se han hecho responsables del mensaje.",
          "Reenviar los mensajes sin confirmar es cosa del producer.",
        ],
        blocks: [
          { kind: "p", text: "Un producer no puede saber solo con `basic.publish` si su mensaje llegó. En **modo confirm**, el broker responde a cada mensaje con `basic.ack` cuando todas las queues de destino lo han aceptado (en queues durable: lo han escrito de forma segura), o con `basic.nack` si no pudo. El producer conserva los mensajes sin confirmar y los publica de nuevo tras un timeout o una reconexión." },
          { kind: "diagram", diagram: "confirms", caption: "Activa la capa para ver cómo vuelve el confirm.", layers: { confirm: "Confirm" }, text: "El producer publica en el exchange orders, que enruta el mensaje a la quorum queue orders. Con la capa activada, el broker envía después basic.ack de vuelta al producer." },
          { kind: "box", box: "keep", title: "Ten presente", body: ["Los confirms junto con los acks manuales del consumer dan entrega at-least-once. Tras un reenvío son posibles los duplicados, así que los consumers deben poder procesar el mismo mensaje dos veces sin problemas."] },
        ],
      },
      {
        id: "ttl",
        title: "Caducidad y límites de longitud",
        points: [
          "`x-message-ttl` y la propiedad `expiration` hacen que los mensajes caduquen.",
          "`x-max-length` y `x-max-length-bytes` acotan una queue.",
          "`x-overflow` decide: descartar el más antiguo o rechazar los nuevos.",
        ],
        blocks: [
          { kind: "p", text: "Un **time to live** elimina los mensajes que esperaron demasiado, ya sea para toda la queue (`x-message-ttl`) o por mensaje (`expiration`). Un **límite de longitud** acota una queue por número de mensajes o por bytes. Cuando se alcanza el límite, `x-overflow` decide qué ocurre: `drop-head` descarta el mensaje más antiguo, `reject-publish` rechaza el nuevo (el producer recibe un nack en modo confirm) y `reject-publish-dlx` además envía a dead letter el mensaje rechazado." },
          { kind: "box", box: "differs", title: "Diferencia entre versiones", body: ["`reject-publish` existe desde la 3.7 y `reject-publish-dlx` desde la 3.8. Las quorum queues admiten TTL de mensaje desde la 3.10."], feature: "queue.overflow.rejectPublishDlx" },
          { kind: "demo", demo: "ttl-expiry", text: "Deja que los mensajes caduquen antes de que los alcance un consumer lento." },
          { kind: "demo", demo: "overflow", text: "Llena una queue acotada y compara los modos de overflow." },
        ],
      },
      {
        id: "dead-letter",
        title: "Dead lettering",
        points: [
          "Los mensajes rechazados, caducados o desbordados pueden republicarse en un dead-letter exchange.",
          "El header `x-death` registra por qué y cuántas veces.",
          "Un TTL en la dead-letter queue convierte esto en un bucle de reintentos.",
        ],
        blocks: [
          { kind: "p", text: "Una queue con `x-dead-letter-exchange` no se limita a descartar los mensajes de los que desiste. Los republica en ese exchange, opcionalmente con una nueva routing key (`x-dead-letter-routing-key`). Los motivos son `rejected`, `expired`, `maxlen` y, en las quorum queues, `delivery_limit`. Cada vez que ocurre, el header `x-death` añade o actualiza una entrada con la queue, el motivo y el contador." },
          { kind: "diagram", diagram: "dlx", caption: "Un bucle de reintentos formado por dead lettering y un TTL.", layers: { "dead-letter": "Dead letter", retry: "Reintento tras el TTL" }, text: "Los jobs se publican en el exchange work y se almacenan en la queue work, que los entrega al worker. Si el worker rechaza un job sin requeue, la queue lo envía a dead letter hacia work.dlx, que lo almacena en work.retry. Esa queue tiene un TTL y envía a dead letter los mensajes caducados de vuelta al exchange work, de modo que el job se intenta de nuevo más tarde." },
          { kind: "box", box: "keep", title: "Ten presente", body: ["Sin un límite, un job que siempre falla entra en un bucle infinito. Comprueba el contador de `x-death` en el consumer, o usa una quorum queue cuyo delivery limit corte el bucle."] },
          { kind: "demo", demo: "retry-dlx", text: "Construye un bucle de reintentos con dead lettering y un TTL." },
        ],
      },
      {
        id: "check",
        title: "Ponte a prueba",
        points: ["¿Qué salvaguarda cubre qué tramo del recorrido?"],
        blocks: [
          { kind: "quiz", question: "Tu producer necesita saber que cada pedido llegó a una queue durable. ¿Qué necesitas?", options: ["El flag `mandatory`.", "Publisher confirms.", "Un dead-letter exchange."], answer: 1, why: "Solo los publisher confirms informan al producer de que el broker aceptó un mensaje. `mandatory` solo avisa de los mensajes no enrutables, y el dead lettering actúa cuando el mensaje ya estaba en una queue." },
        ],
      },
    ],
  },
  {
    id: "quorum",
    part: "queues",
    title: "Quorum queues",
    lead: "Una quorum queue mantiene una copia en varios nodes y acuerda cada cambio por mayoría. Es la opción por defecto cuando importa la seguridad de los datos.",
    minutes: 9,
    sections: [
      {
        id: "raft",
        title: "Replicación por mayoría",
        points: [
          "Cada quorum queue tiene un leader y followers en distintos nodes.",
          "Un cambio cuenta cuando una mayoría lo ha escrito.",
          "Tres miembros toleran un fallo, cinco toleran dos.",
        ],
        blocks: [
          { kind: "p", text: "Las quorum queues usan el protocolo de consenso **Raft**. Un miembro es el **leader**: acepta publicaciones y entregas y envía cada cambio a los **followers**. Un cambio se confirma (commit) cuando una mayoría de miembros lo ha escrito, así que una minoría de nodes caídos no pierde datos. Si falla el leader, los miembros restantes eligen uno nuevo." },
          { kind: "diagram", diagram: "quorum", caption: "Un leader y dos followers en tres nodes.", layers: { replication: "Replicación" }, text: "Tres nodes guardan cada uno un miembro de la quorum queue orders. El miembro del node 1 es el leader. Con la capa activada, añade cada cambio a los followers del node 2 y del node 3; un cambio se confirma cuando dos de los tres miembros lo tienen." },
          { kind: "box", box: "differs", title: "Diferencia entre versiones", body: ["Las quorum queues existen desde RabbitMQ 3.8. Las classic mirrored queues, el enfoque de replicación anterior, se eliminaron en la 4.0."], feature: "queue.quorum" },
        ],
      },
      {
        id: "poison",
        title: "Delivery limit y mensajes envenenados",
        points: [
          "Las quorum queues cuentan cuántas veces se devolvió un mensaje.",
          "Al superar el delivery limit se envía a dead letter o se descarta.",
          "Desde la 4.0 el límite por defecto es 20.",
        ],
        blocks: [
          { kind: "p", text: "Un **mensaje envenenado** (poison message) hace caer a todos los consumers que lo tocan y vuelve una y otra vez. Las quorum queues cuentan las entregas fallidas y se detienen tras `x-delivery-limit`: el mensaje pasa a dead letter con el motivo `delivery_limit` o, sin dead-letter exchange, se descarta." },
          { kind: "box", box: "differs", title: "Diferencia entre versiones", body: ["Desde la 4.0, cada quorum queue tiene un delivery limit de 20 salvo que establezcas otro. Desde la 4.3, solo cuentan para el límite `basic.reject` y la pérdida de un canal o una conexión; `basic.nack` y los consumer timeouts incrementan `x-acquired-count`."], feature: "qq.deliveryLimitDefault20" },
          { kind: "demo", demo: "quorum-poison", text: "Observa cómo un mensaje envenenado alcanza el delivery limit." },
        ],
      },
      {
        id: "features",
        title: "En qué se diferencian las quorum queues",
        points: [
          "Los mensajes devueltos con requeue van al final de la queue (desde la 3.10).",
          "Prioridades: dos niveles desde la 4.0, 32 niveles estrictos desde la 4.3.",
          "Desde la 4.3, los reintentos con retardo esperan antes de volver a entregar un mensaje devuelto.",
        ],
        blocks: [
          { kind: "table", head: ["Aspecto", "Classic queue", "Quorum queue"], rows: [["Replicación", "ninguna (un node)", "Raft, mayoría de miembros"], ["Posición tras el requeue", "posición original", "final de la queue (desde la 3.10)"], ["Mensajes envenenados", "sin límite integrado", "delivery limit, 20 por defecto desde la 4.0"], ["Prioridades", "hasta 255 niveles con `x-max-priority`", "2 niveles (4.0), 32 niveles estrictos (4.3)"], ["No durable, exclusive", "posible", "no admitido: siempre durable"]] },
          { kind: "box", box: "note", title: "Cuándo siguen encajando las classic queues", body: ["Las queues temporales, exclusive o de respuesta que pueden perderse en un reinicio son classic queues. Todo lo que deba sobrevivir al fallo de un node pertenece a una quorum queue o a un stream."] },
          { kind: "demo", demo: "classic-vs-quorum", text: "Ejecuta la misma topología con una classic queue y una quorum queue lado a lado." },
          { kind: "demo", demo: "quorum-delayed-retry", text: "Prueba los reintentos con retardo en una quorum queue (4.3)." },
        ],
      },
      {
        id: "check",
        title: "Ponte a prueba",
        points: ["¿Cuántos fallos puede soportar una quorum queue?"],
        blocks: [
          { kind: "quiz", question: "Una quorum queue tiene cinco miembros. ¿Cuántos nodes pueden fallar antes de que deje de aceptar mensajes?", options: ["Uno", "Dos", "Cuatro"], answer: 1, why: "La mayoría de cinco es tres. Con dos miembros caídos quedan tres, que aún forman mayoría; con tres caídos, la queue deja de estar disponible." },
        ],
      },
    ],
  },
  {
    id: "streams",
    part: "streams",
    title: "Streams",
    lead: "Un stream es un log de solo anexado. Leer no elimina nada, así que muchos consumers pueden leer los mismos mensajes, cada uno en su propia posición.",
    minutes: 9,
    sections: [
      {
        id: "log",
        title: "Un log en lugar de una queue",
        points: [
          "Los mensajes se anexan y reciben un offset creciente.",
          "Los consumers leen sin eliminar mensajes.",
          "Los datos antiguos desaparecen solo por la retention.",
        ],
        blocks: [
          { kind: "p", text: "En una queue, un mensaje consumido desaparece. En un **stream** permanece: cada mensaje recibe un **offset**, un número que solo crece, y los consumers avanzan por el log como lectores por un libro. Un consumer nuevo puede empezar por el principio y reproducir el historial, mientras otro sigue solo los mensajes nuevos." },
          { kind: "diagram", diagram: "stream", caption: "Dos consumers, dos posiciones en el mismo log.", text: "El producer clicks anexa mensajes al stream clickstream. Un consumer empieza en el offset first y lee el historial desde el offset 0; el otro empieza en next y recibe solo los mensajes anexados después de suscribirse. Ninguno elimina nada." },
          { kind: "box", box: "differs", title: "Diferencia entre versiones", body: ["Los streams existen desde RabbitMQ 3.9."], feature: "queue.stream" },
        ],
      },
      {
        id: "offsets",
        title: "Dónde empieza un consumer",
        points: [
          "`first`, `last`, `next`, un offset absoluto o una marca de tiempo.",
          "El broker puede guardar por nombre la posición de un consumer.",
          "Desde la 4.4, un stream puede definir un punto de inicio por defecto.",
        ],
        blocks: [
          { kind: "p", text: "Un consumer elige su inicio con `x-stream-offset`: `first` (el mensaje retenido más antiguo), `last` (el inicio del último chunk), `next` (solo mensajes nuevos), un número o un instante. Los consumers que pasan un nombre pueden dejar que el broker guarde su offset y retomar desde ahí tras un reinicio." },
          { kind: "list", items: ["`first`: reproduce todo lo que aún se retiene.", "`last`: empieza cerca del final, incluido el chunk más reciente.", "`next`: ignora el historial y lee solo lo que llegue a partir de ahora.", "un offset: continúa exactamente donde lo dejaste.", "una marca de tiempo: todo desde un instante, con granularidad de chunk."] },
          { kind: "box", box: "differs", title: "Diferencia entre versiones", body: ["Desde la 4.4, el argumento `x-stream-initial-offset` fija el inicio para los consumers que no eligen uno."], feature: "stream.initialOffset" },
          { kind: "demo", demo: "stream-replay", text: "Reproduce un stream desde distintos offsets." },
        ],
      },
      {
        id: "retention",
        title: "Retention",
        points: [
          "Los streams se almacenan en archivos de segment.",
          "`x-max-age` y `x-max-length-bytes` limitan lo que se conserva.",
          "La retention elimina segments enteros, nunca mensajes sueltos.",
        ],
        blocks: [
          { kind: "p", text: "Un stream escribe los mensajes en **segments** de un tamaño máximo fijo (`x-stream-max-segment-size-bytes`). La **retention** limita el total por antigüedad (`x-max-age`, por ejemplo `7D`) o por tamaño (`x-max-length-bytes`). Se aplica segment a segment: el segment más antiguo se elimina solo cuando queda completamente fuera del límite, por lo que un stream suele conservar algo más de lo configurado." },
          { kind: "box", box: "keep", title: "Ten presente", body: ["Un stream sin ningún límite de retention crece hasta llenar el disco. Establece siempre al menos un límite."] },
          { kind: "demo", demo: "stream-retention", text: "Observa cómo se encadenan los segments y desaparecen los antiguos." },
        ],
      },
      {
        id: "amqp",
        title: "Leer un stream con AMQP 0-9-1",
        points: [
          "Los consumers deben fijar un prefetch y usar acks manuales.",
          "Los acks solo devuelven crédito; no se elimina nada.",
          "`basic.get` y purge no están disponibles en los streams.",
        ],
        blocks: [
          { kind: "p", text: "Los clientes AMQP 0-9-1 pueden consumir de un stream como de una queue, con unas pocas reglas: hay que fijar un prefetch, los acknowledgements deben ser manuales y el inicio se elige con el argumento de consumer `x-stream-offset`. Un ack solo indica al broker que el consumer tiene capacidad para más; el mensaje permanece en el log." },
          { kind: "box", box: "more", title: "Para saber más", body: ["El protocolo stream dedicado es más rápido y ofrece funciones como el batching de sub-entries. Consulta la [documentación de streams](https://www.rabbitmq.com/docs/streams)."] },
        ],
      },
      {
        id: "check",
        title: "Ponte a prueba",
        points: ["¿Queue o stream?"],
        blocks: [
          { kind: "quiz", question: "Tres servicios deben procesar cada evento de pedido, y un servicio nuevo debe poder leer los eventos de la semana pasada. ¿Qué encaja mejor?", options: ["Una classic queue con tres consumers.", "Un stream con una retention de al menos siete días.", "Tres quorum queues detrás de un exchange fanout."], answer: 1, why: "Un stream permite que cada servicio lea todos los eventos de forma independiente y que los recién llegados reproduzcan el historial. Tres queues también darían una copia a cada servicio, pero un servicio nuevo no podría ver los eventos pasados." },
        ],
      },
    ],
  },
  {
    id: "super-streams",
    part: "streams",
    title: "Super streams y filtrado",
    lead: "Cuando un solo stream no basta, un super stream reparte la carga entre partitions. Los filtros permiten a los consumers saltarse los datos que no necesitan.",
    minutes: 8,
    sections: [
      {
        id: "partitions",
        title: "Partitions",
        points: [
          "Un super stream es un conjunto de streams normales detrás de un exchange.",
          "Un hash de la routing key elige la partition.",
          "El orden se mantiene por partition, no entre todas.",
        ],
        blocks: [
          { kind: "p", text: "Un **super stream** es un stream lógico formado por varios streams de partition. RabbitMQ lo almacena como un exchange direct más un stream por partition. El cliente producer calcula el hash de una routing key, normalmente una clave de negocio como un id de cliente, para elegir la partition, de modo que todos los mensajes de un cliente caen en la misma partition y conservan su orden." },
          { kind: "diagram", diagram: "superstream", caption: "Tres partitions, dos consumers del mismo grupo.", text: "El producer calcula el hash del id de cliente y publica a través del super stream invoices en una de tres partitions, de invoices-0 a invoices-2. Dos consumers comparten el nombre billing: cada partition tiene exactamente un consumer activo, así que billing #1 lee las partitions 0 y 2 y billing #2 lee la partition 1." },
          { kind: "box", box: "differs", title: "Diferencia entre versiones", body: ["Los super streams existen desde RabbitMQ 3.11."], feature: "stream.superStream" },
        ],
      },
      {
        id: "sac",
        title: "Single active consumer por partition",
        points: [
          "Los consumers con el mismo nombre forman un grupo.",
          "Cada partition la lee exactamente un miembro del grupo.",
          "Si un miembro se va, sus partitions pasan a los demás.",
        ],
        blocks: [
          { kind: "p", text: "Para procesar un super stream en paralelo sin perder el orden, los consumers usan **single active consumer** con un nombre compartido. El broker asigna cada partition a un miembro; los demás permanecen inactivos para esa partition. Escalar significa añadir miembros hasta el número de partitions." },
          { kind: "demo", demo: "super-stream", text: "Enruta por clave a las partitions y detén un consumer para ver el rebalanceo." },
        ],
      },
      {
        id: "filtering",
        title: "Filtrado",
        points: [
          "Los producers etiquetan los mensajes con un valor de filtro.",
          "El broker se salta los chunks que no contienen ningún valor deseado.",
          "El cliente sigue descartando el resto no coincidente de un chunk.",
        ],
        blocks: [
          { kind: "p", text: "Los streams envían los datos en **chunks**. Con el filtrado, el producer adjunta un valor de filtro (`x-stream-filter-value`), como una región, y cada chunk registra qué valores contiene. Un consumer que pide `eu` solo recibe los chunks que contienen al menos un mensaje `eu`. Como un chunk se entrega entero, el cliente debe descartar por sí mismo los demás mensajes." },
          { kind: "box", box: "keep", title: "Ten presente", body: ["El filtrado ahorra tráfico de red, no garantiza la corrección: comprueba siempre el valor también en el consumer. El simulador muestra en el trace estos descartes del lado del cliente."] },
          { kind: "box", box: "differs", title: "Diferencia entre versiones", body: ["El filtrado por chunk existe desde la 3.13. Los clientes AMQP 1.0 pueden filtrar por propiedades del mensaje desde la 4.1 y con expresiones SQL desde la 4.2."], feature: "stream.filter.bloom" },
          { kind: "demo", demo: "stream-filter", text: "Filtra un stream por región." },
        ],
      },
      {
        id: "check",
        title: "Ponte a prueba",
        points: ["¿Cuántos consumers pueden trabajar a la vez en un super stream?"],
        blocks: [
          { kind: "quiz", question: "Un super stream tiene tres partitions y cinco consumers comparten un nombre con single active consumer. ¿Cuántos de ellos reciben mensajes?", options: ["Los cinco", "Tres", "Uno"], answer: 1, why: "Cada partition tiene exactamente un consumer activo, así que como máximo tres miembros trabajan a la vez. Los otros dos esperan y toman el relevo si se va uno activo." },
        ],
      },
    ],
  },
  {
    id: "cluster",
    part: "cluster",
    title: "Clusters",
    lead: "Un cluster de RabbitMQ es un grupo de nodes que comparten usuarios, exchanges y definiciones de queues. Qué datos sobreviven a un fallo depende del tipo de queue.",
    minutes: 8,
    sections: [
      {
        id: "nodes",
        title: "Nodes y qué comparten",
        points: [
          "Todos los nodes conocen todos los exchanges, bindings, usuarios y policies.",
          "El contenido de las queues vive solo donde viven los miembros de la queue.",
          "Los clientes pueden conectarse a cualquier node.",
        ],
        blocks: [
          { kind: "p", text: "En un cluster, los **metadatos** como exchanges, bindings y definiciones de queues se replican en cada node. Los **mensajes** de una queue no: una classic queue vive en un node, y una quorum queue y un stream viven en los nodes de sus miembros. Un cliente conectado a cualquier node puede llegar a cualquier queue; el cluster reenvía internamente." },
          { kind: "box", box: "differs", title: "Diferencia entre versiones", body: ["El almacén de metadatos pasó de Mnesia a Khepri, un almacén basado en Raft: experimental en la 3.13, por defecto para clusters nuevos en la 4.2 y el único almacén desde la 4.3. Con Khepri dejan de aplicarse las estrategias de gestión de particiones de Mnesia."], feature: "metadata.khepri" },
        ],
      },
      {
        id: "failure",
        title: "Cuando falla un node",
        points: [
          "Los followers detectan la falta de heartbeats y eligen un nuevo leader.",
          "El nuevo leader tiene todos los mensajes confirmados.",
          "Una classic queue en el node caído no está disponible hasta que vuelve.",
        ],
        blocks: [
          { kind: "p", text: "Los miembros de una quorum queue intercambian heartbeats. Cuando el leader deja de responder, un follower inicia una elección para un nuevo **term**; el miembro que obtiene la mayoría de votos se convierte en leader y continúa. Los mensajes que una mayoría había escrito no se pierden. Las classic queues no tienen un mecanismo así: sus datos no están disponibles mientras su node está caído." },
          { kind: "diagram", diagram: "cluster", caption: "Activa la capa para hacer fallar el node del leader.", layers: { failure: "Falla el node 1" }, text: "Normalmente el leader del node 1 envía heartbeats a los followers del node 2 y del node 3. Con la capa activada, el node 1 está caído: el follower del node 3 vota por el node 2, que se convierte en el nuevo leader y sigue replicando al node 3." },
          { kind: "box", box: "note", title: "Próximamente en el simulador", body: ["Se está construyendo la simulación de cluster, con nodes que se pueden detener, particiones de red y terms de Raft visibles. Las demos de cluster se desbloquearán cuando esté lista."] },
          { kind: "demo", demo: "quorum-failover", text: "Detén el node del leader y observa la elección." },
        ],
      },
      {
        id: "partitions",
        title: "Particiones de red",
        points: [
          "Una partición divide el cluster en grupos que no se ven entre sí.",
          "Solo el lado con mayoría mantiene disponible una quorum queue.",
          "Los tamaños impares evitan los empates.",
        ],
        blocks: [
          { kind: "p", text: "En una **partición de red** todos los nodes están en marcha, pero algunos no pueden alcanzar a otros. Para las quorum queues y los streams la regla es sencilla: el lado que tiene la mayoría de los miembros de una queue sigue funcionando, y el lado minoritario deja de servir esa queue. Por eso los clusters suelen tener tres o cinco nodes repartidos en zonas de disponibilidad." },
          { kind: "demo", demo: "network-partition", text: "Corta la red entre nodes y mira qué lado sigue funcionando." },
        ],
      },
      {
        id: "check",
        title: "Ponte a prueba",
        points: ["¿Qué datos sobreviven al fallo de un node?"],
        blocks: [
          { kind: "quiz", question: "Un cluster de tres nodes pierde un node. ¿Qué queue deja de estar disponible?", options: ["Una quorum queue con miembros en los tres nodes.", "Una classic queue que vivía en el node caído.", "Un stream con réplicas en los tres nodes."], answer: 1, why: "Las quorum queues y los streams siguen teniendo una mayoría de sus miembros. La classic queue solo existía en el node caído." },
        ],
      },
    ],
  },
  {
    id: "glossary",
    part: "appendix",
    title: "Glosario",
    lead: "Definiciones breves de los términos usados en el simulador y en esta ruta de aprendizaje.",
    minutes: 4,
    sections: [
      {
        id: "terms",
        title: "Términos",
        points: ["El vocabulario de RabbitMQ en un solo lugar."],
        blocks: [
          {
            kind: "terms",
            terms: [
              ["Ack (acknowledgement)", "La confirmación del consumer de que un mensaje se procesó; solo entonces la queue lo elimina."],
              ["Alternate exchange", "Un exchange que recibe los mensajes que otro exchange no puede enrutar."],
              ["Binding", "Una regla que conecta un exchange con una queue u otro exchange, mediante una binding key o argumentos de headers."],
              ["Canal", "Una sesión ligera dentro de una conexión; el prefetch, los confirms y los consumers pertenecen a ella."],
              ["Chunk", "Un lote de mensajes de un stream que se almacena y entrega como una unidad."],
              ["Consumer", "Una aplicación suscrita a una queue o a un stream."],
              ["Dead-letter exchange", "El exchange en el que una queue republica los mensajes rechazados, caducados o desbordados."],
              ["Delivery limit", "El número de entregas fallidas tras el cual una quorum queue desiste de un mensaje."],
              ["Exchange", "Recibe los mensajes publicados y los enruta a queues según su tipo y sus bindings."],
              ["Offset", "La posición de un mensaje en un stream; solo crece."],
              ["Prefetch", "El número máximo de mensajes sin confirmar que puede tener un consumer."],
              ["Producer", "Una aplicación que publica mensajes."],
              ["Publisher confirm", "La confirmación del broker a un producer de que un mensaje fue aceptado."],
              ["Queue", "Un buffer ordenado del que cada mensaje va a un consumer."],
              ["Quorum queue", "Una queue replicada que acuerda los cambios por mayoría (Raft)."],
              ["Retention", "La regla que decide cuántos datos conserva un stream, por antigüedad o por tamaño."],
              ["Routing key", "Una cadena que el producer fija en un mensaje; los exchanges la comparan con las binding keys."],
              ["Single active consumer", "Solo un consumer de una queue o partition recibe mensajes; los demás esperan."],
              ["Stream", "Un log de solo anexado que los consumers leen sin eliminar mensajes."],
              ["Super stream", "Un stream particionado: varios streams detrás de un exchange."],
              ["TTL", "Time to live: cuánto tiempo puede esperar un mensaje antes de caducar."],
            ],
          },
        ],
      },
    ],
  },
];
