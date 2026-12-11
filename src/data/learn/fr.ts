import type { LearnChapter } from "./types";

/** French learning path: mirrors the structure of en.ts. */
export const FR: LearnChapter[] = [
  {
    id: "intro",
    part: "basics",
    title: "Qu'est-ce que RabbitMQ ?",
    lead: "Une courte orientation : ce qu'est RabbitMQ, quels problèmes il résout, et quand un autre outil convient mieux.",
    minutes: 4,
    sections: [
      {
        id: "what",
        title: "Un message broker",
        points: [
          "RabbitMQ est un message broker open source.",
          "Les applications lui remettent des messages ; il les route, les stocke et les livre.",
          "Il parle plusieurs protocoles et fonctionne sur un seul nœud ou en cluster.",
        ],
        blocks: [
          { kind: "p", text: "RabbitMQ est un **message broker** : un serveur qui accepte les messages de certaines applications et les livre à d'autres. Apparu en 2007, il est écrit en Erlang et distribué en open source sous la Mozilla Public License 2.0. Aujourd'hui, une équipe de Broadcom le maintient avec la communauté." },
          { kind: "p", text: "Les clients se connectent via **AMQP 0-9-1**, son protocole d'origine, et depuis la 4.0 aussi via **AMQP 1.0**. Des plugins ajoutent **MQTT** pour les appareils et **STOMP** pour les clients texte simples, et le **protocole stream** offre un accès rapide aux streams. Il existe des bibliothèques clientes pour pratiquement tous les langages." },
        ],
      },
      {
        id: "why",
        title: "Pourquoi placer un broker entre les deux",
        points: [
          "Émetteurs et destinataires n'ont plus besoin de se connaître ni de s'attendre.",
          "Les queues absorbent les pics de charge ; les consumers travaillent à leur rythme.",
          "Les acquittements et les confirms fiabilisent les transmissions.",
        ],
        blocks: [
          { kind: "p", text: "Sans broker, une boutique en ligne qui enregistre une commande doit appeler directement la facturation, l'expédition et l'envoi d'e-mails, et elle échoue dès que l'un d'eux est indisponible ou lent. Avec un broker, elle publie un seul message, **order.created**, et passe à la suite. Chaque service récupère sa copie quand il est prêt." },
          { kind: "list", items: [
            "**Découplage :** on peut ajouter, remplacer ou redémarrer des services sans toucher à l'émetteur.",
            "**Mise en tampon :** une rafale de messages attend dans une queue au lieu de surcharger les destinataires.",
            "**Répartition du travail :** plusieurs consumers se partagent une queue et montent en charge ensemble.",
            "**Transmission fiable :** un message ne quitte le broker que lorsqu'un consumer l'a acquitté.",
          ] },
          { kind: "demo", demo: "pub-sub", text: "Un message, plusieurs services : chaque abonné reçoit sa propre copie." },
        ],
      },
      {
        id: "models",
        title: "Queues et streams",
        points: [
          "Une queue remet chaque message à un seul consumer, puis l'oublie.",
          "Un stream conserve un journal en ajout seul que chaque consumer peut lire et relire.",
          "La suite de ce parcours couvre les deux, étape par étape.",
        ],
        blocks: [
          { kind: "p", text: "RabbitMQ offre deux façons de conserver les messages. Une **queue** fonctionne comme une liste de tâches : un consumer prend un message, le confirme, et il disparaît. Les classic queues vivent sur un seul nœud ; les **quorum queues** se répliquent sur plusieurs nœuds et sont le choix sûr par défaut pour les données importantes. Un **stream** fonctionne comme un journal de bord : les messages restent jusqu'à ce qu'une limite de rétention les supprime, et chaque consumer lit depuis sa propre position." },
          { kind: "diagram", diagram: "stream", caption: "Un stream : un seul journal, plusieurs lecteurs chacun à sa position.", text: "Un producer ajoute des messages au stream. Deux consumers lisent le même journal indépendamment : l'un depuis le premier offset, l'autre uniquement les nouveaux messages." },
        ],
      },
      {
        id: "limits",
        title: "Quand autre chose convient mieux",
        points: [
          "Un broker fait transiter des messages ; ce n'est pas une base de données.",
          "Les gros fichiers ont leur place dans un stockage ; envoyez plutôt une référence.",
          "Pour l'analyse sur de longs historiques, un stream ou une plateforme de logs aide.",
        ],
        blocks: [
          { kind: "p", text: "Les queues sont conçues pour rester courtes. Si vous devez rechercher, modifier ou conserver des données pendant des mois, utilisez une base de données. Les messages doivent être petits : depuis la 4.0, la limite par défaut est de 16 MiB, et les gros payloads ralentissent tout. Placez le fichier dans un stockage objet et envoyez son adresse." },
          { kind: "box", box: "keep", title: "À retenir", body: ["Une queue saine est courte. Une queue qui grossit signifie que les consumers ne suivent pas, et cela mérite une alerte."] },
        ],
      },
      {
        id: "check",
        title: "Testez-vous",
        points: ["Quelle est la différence entre une queue et un stream ?"],
        blocks: [
          { kind: "quiz", question: "Trois services ont besoin de chaque événement de commande, et un nouveau service de reporting devra plus tard lire aussi tous les événements passés. Quelle solution convient le mieux ?", options: ["Une seule classic queue dont les quatre services consomment.", "Un stream : chaque service lit le même journal à sa propre position, et les nouveaux lecteurs peuvent commencer au début.", "Envoyer chaque événement trois fois depuis la boutique."], answer: 1, why: "Les consumers d'une même queue se disputent les messages : chaque événement n'atteint donc qu'un seul d'entre eux. Un stream conserve les événements et permet à chaque lecteur, y compris les plus tardifs, de commencer où il le souhaite." },
        ],
      },
    ],
  },
  {
    id: "basics",
    part: "basics",
    title: "Le trajet d'un message",
    lead: "Avant que les fonctions aient un sens, suivez un message depuis l'application qui l'envoie jusqu'à celle qui le traite.",
    minutes: 6,
    sections: [
      {
        id: "broker",
        title: "Ce que fait un broker",
        points: [
          "Un broker découple l'émetteur d'un message de ses destinataires.",
          "Émetteurs et destinataires ne connaissent que le broker, pas l'autre partie.",
          "Le broker conserve les messages jusqu'à ce que quelqu'un les ait traités.",
        ],
        blocks: [
          { kind: "p", text: "Un message broker se place entre les applications. D'un côté, on lui remet des messages ; de l'autre, on les récupère quand on a de la capacité. Les deux côtés n'ont pas besoin d'être en ligne au même moment, ni de savoir combien de partenaires existent en face." },
          { kind: "p", text: "RabbitMQ est un tel broker. Son protocole de base est **AMQP 0-9-1** ; depuis la 4.0, il parle aussi nativement AMQP 1.0, et des plugins ajoutent MQTT et STOMP. Ce simulateur modélise d'abord la vue AMQP 0-9-1, car tous les autres protocoles se ramènent aux mêmes briques." },
          { kind: "box", box: "keep", title: "À retenir", body: ["Le broker n'est pas une base de données. Il est conçu pour faire transiter les messages rapidement ; une queue qui grossit sans fin est un signal d'alerte, pas une stratégie de stockage."] },
        ],
      },
      {
        id: "path",
        title: "Producer, exchange, queue, consumer",
        points: [
          "Les producers publient vers un exchange, jamais directement dans une queue.",
          "Les bindings indiquent à l'exchange quelles queues reçoivent une copie.",
          "Les consumers lisent dans les queues et confirment chaque message.",
        ],
        blocks: [
          { kind: "p", text: "Un **producer** publie un message vers un **exchange**. L'exchange ne stocke rien : il examine la routing key du message (et parfois ses headers) et la compare à ses **bindings**. Chaque binding qui correspond place une copie dans la **queue** liée. Un **consumer** abonné à cette queue reçoit le message et l'acquitte une fois le travail terminé." },
          { kind: "diagram", diagram: "path", caption: "Un message en route : publication, routage, livraison.", text: "Le producer checkout publie vers l'exchange orders avec la routing key order.created. Un binding de orders vers la queue billing correspond à cette clé, donc la queue stocke le message. Elle le livre ensuite au consumer invoice-worker." },
          { kind: "p", text: "Même quand un producer semble écrire directement dans une queue, un exchange intervient : l'**exchange par défaut** (son nom est la chaîne vide) possède un binding implicite vers chaque queue, avec le nom de la queue comme routing key." },
          { kind: "demo", demo: "work-queue", text: "Observez un producer et deux consumers se partager le travail d'une même queue." },
        ],
      },
      {
        id: "connections",
        title: "Connexions et channels",
        points: [
          "Une application ouvre une seule connexion TCP vers le broker.",
          "À l'intérieur, des channels légers portent le travail réel.",
          "Prefetch, confirms et consumers appartiennent à un channel.",
        ],
        blocks: [
          { kind: "p", text: "Ouvrir une connexion TCP coûte relativement cher : les applications gardent donc une **connexion** de longue durée et ouvrent plusieurs **channels** à l'intérieur. Chaque channel est une conversation indépendante : un thread publie sur son propre channel pendant qu'un autre consomme sur un second." },
          { kind: "box", box: "note", title: "Dans le simulateur", body: ["Connexions et channels sont implicites : chaque producer et chaque consumer se comporte comme un client avec son propre channel. Les réglages qui dépendent d'un channel, comme le prefetch ou le mode confirm, apparaissent directement sur le producer ou le consumer."] },
        ],
      },
      {
        id: "check",
        title: "Testez-vous",
        points: ["Où va d'abord un message quand un producer le publie ?"],
        blocks: [
          { kind: "quiz", question: "Un producer publie un message avec la routing key `report` et sans nom d'exchange. Que se passe-t-il ?", options: ["Le message est perdu, car aucun exchange n'a été nommé.", "L'exchange par défaut le route vers la queue nommée `report`, si elle existe.", "Le broker crée automatiquement une queue nommée `report`."], answer: 1, why: "Un nom d'exchange vide désigne l'exchange par défaut. Il est lié à chaque queue par son nom : le message atteint donc la queue `report` si elle existe, et sinon il est non routable." },
        ],
      },
    ],
  },
  {
    id: "exchanges",
    part: "basics",
    title: "Exchanges et routage",
    lead: "Le type d'exchange détermine comment routing keys et bindings sont comparés. Quatre types couvrent presque tous les besoins de routage.",
    minutes: 9,
    sections: [
      {
        id: "direct",
        title: "Direct : correspondance exacte",
        points: [
          "Un exchange direct compare la routing key à la binding key caractère par caractère.",
          "Plusieurs queues peuvent utiliser la même binding key ; chacune reçoit une copie.",
          "Une queue peut avoir plusieurs bindings.",
        ],
        blocks: [
          { kind: "p", text: "Un exchange **direct** livre un message à chaque queue dont la binding key est exactement égale à la routing key. C'est le choix naturel quand un message a une catégorie claire, comme un niveau de log ou un code de région." },
          { kind: "diagram", diagram: "direct", caption: "Les niveaux de log comme routing keys.", text: "Le producer logger publie avec la routing key error vers l'exchange direct logs. La queue errors est liée avec la clé error ; la queue all-logs est liée deux fois, avec error et avec info. Les deux queues reçoivent le message." },
          { kind: "demo", demo: "routing-direct", text: "Routez les niveaux de log vers différentes queues." },
        ],
      },
      {
        id: "fanout",
        title: "Fanout : tout le monde reçoit une copie",
        points: [
          "Un exchange fanout ignore la routing key.",
          "Chaque queue liée reçoit chaque message.",
          "Usages typiques : publish/subscribe, invalidation de cache, mises à jour en direct.",
        ],
        blocks: [
          { kind: "p", text: "Un exchange **fanout** copie chaque message vers toutes les queues liées et ignore totalement les routing keys. Ajouter un abonné revient à déclarer une nouvelle queue et à la lier ; le producer ne change pas." },
          { kind: "diagram", diagram: "fanout", caption: "Un cours de bourse, trois abonnés indépendants.", text: "Le producer prices publie vers l'exchange fanout ticks. Les queues dashboard, archive et alerts y sont liées, et chacune reçoit sa propre copie de chaque message." },
          { kind: "demo", demo: "pub-sub", text: "Voyez un message se diffuser vers plusieurs queues." },
        ],
      },
      {
        id: "topic",
        title: "Topic : motifs avec jokers",
        points: [
          "Les routing keys sont des mots séparés par des points, comme `eu.order.created`.",
          "`*` correspond à exactement un mot, `#` à zéro mot ou plus.",
          "Une queue liée avec `#` reçoit tout.",
        ],
        blocks: [
          { kind: "p", text: "Un exchange **topic** traite les routing keys comme des mots séparés par des points et les binding keys comme des motifs. Avec `*` pour exactement un mot et `#` pour un nombre quelconque de mots, les consumers s'abonnent précisément à la tranche de trafic dont ils ont besoin." },
          { kind: "diagram", diagram: "topic", caption: "Trois motifs face à une routing key.", text: "La routing key eu.order.created atteint les trois queues : eu-orders via le motif eu.order.*, all-orders via *.order.*, et audit via #." },
          { kind: "box", box: "keep", title: "À retenir", body: ["`*` représente exactement un mot et ne traverse jamais un point : `eu.*` correspond à `eu.order` mais pas à `eu.order.created`. Utilisez `eu.#` pour tout le sous-arbre."] },
          { kind: "demo", demo: "topics", text: "Expérimentez avec les motifs topic." },
        ],
      },
      {
        id: "headers",
        title: "Headers : correspondance sur les headers du message",
        points: [
          "Un exchange headers ignore la routing key et compare les headers du message.",
          "`x-match: all` exige que tous les headers correspondent, `any` un seul.",
          "Depuis la 3.10, `all-with-x` et `any-with-x` comparent aussi les headers commençant par `x-`.",
        ],
        blocks: [
          { kind: "p", text: "Un exchange **headers** route selon des paires clé-valeur dans les headers du message. Les arguments du binding listent les valeurs attendues, plus `x-match`, qui décide si toutes ou une seule doivent être présentes." },
          { kind: "box", box: "differs", title: "Différence de version", body: ["Les headers dont le nom commence par `x-` sont ignorés par `all` et `any`. Les variantes `all-with-x` et `any-with-x` les prennent en compte ; elles existent depuis RabbitMQ 3.10."], feature: "exchange.headers.withX" },
          { kind: "demo", demo: "headers", text: "Routez selon les headers de format et de région." },
        ],
      },
      {
        id: "unroutable",
        title: "Quand rien ne correspond",
        points: [
          "Un message non routable est supprimé silencieusement par défaut.",
          "Le flag `mandatory` le renvoie au producer à la place.",
          "Un alternate exchange le récupère à l'intérieur du broker.",
        ],
        blocks: [
          { kind: "p", text: "Si aucun binding ne correspond, le message est écarté et le producer ne s'en aperçoit pas. Deux outils évitent cette perte silencieuse. Avec le flag **mandatory**, le broker renvoie le message au producer (`basic.return`). Un **alternate exchange**, configuré sur l'exchange, reçoit chaque message que l'exchange ne sait pas router ; la configuration habituelle est un exchange fanout avec une queue fourre-tout derrière." },
          { kind: "diagram", diagram: "alternate", caption: "Activez la couche pour voir où va le message refund non routable.", layers: { ae: "Alternate exchange" }, text: "Le producer publie avec la routing key refund vers l'exchange payments, qui n'a qu'un binding pour card. Sans alternate exchange, le message est perdu. Avec la couche activée, payments le transmet à son alternate exchange unrouted, un exchange fanout qui le livre à la queue unrouted." },
          { kind: "demo", demo: "alternate-exchange", text: "Récupérez les messages non routables dans un alternate exchange." },
          { kind: "demo", demo: "mandatory", text: "Récupérez les messages non routables avec le flag mandatory." },
        ],
      },
      {
        id: "check",
        title: "Testez-vous",
        points: ["Quel motif correspond à quelle routing key ?"],
        blocks: [
          { kind: "quiz", question: "Un exchange topic a un binding `stock.*.nyse`. Quelle routing key correspond ?", options: ["`stock.nyse`", "`stock.ibm.nyse`", "`stock.ibm.class-a.nyse`"], answer: 1, why: "`*` représente exactement un mot. `stock.ibm.nyse` a un mot à cette position ; la première clé n'en a aucun et la troisième en a deux." },
        ],
      },
    ],
  },
  {
    id: "delivery",
    part: "queues",
    title: "Queues et livraison",
    lead: "Une queue conserve les messages dans l'ordre jusqu'à ce qu'un consumer les prenne. Combien elle en distribue à la fois, et ce qui se passe en cas d'échec du traitement, dépend de vous.",
    minutes: 9,
    sections: [
      {
        id: "queues",
        title: "Ce que promet une queue",
        points: [
          "Une queue est ordonnée : premier entré, premier sorti, sauf si des priorités s'appliquent.",
          "Chaque message va à un seul consumer de la queue.",
          "Plusieurs consumers se partagent le travail en round-robin.",
        ],
        blocks: [
          { kind: "p", text: "Une queue stocke les messages dans l'ordre d'arrivée et remet chacun à exactement un de ses consumers. Avec plusieurs consumers sur la même queue, RabbitMQ répartit les messages entre eux : c'est le pattern classique de **work queue** pour répartir la charge." },
          { kind: "p", text: "Les queues ont des propriétés fixées à la déclaration : les queues **durable** survivent à un redémarrage du broker, les queues **exclusive** appartiennent à une connexion, et les queues **auto-delete** disparaissent quand leur dernier consumer part. Des comportements comme les limites de longueur ou un TTL de message se règlent par des **arguments** (`x-…`) ou, dans un vrai cluster, par des policies." },
          { kind: "box", box: "note", title: "Types de queues", body: ["RabbitMQ propose des classic queues, des quorum queues et des streams. Les classic queues vivent sur un seul node ; les quorum queues sont répliquées ; les streams conservent les messages après leur lecture. Les chapitres suivants détaillent chaque type."] },
        ],
      },
      {
        id: "acks",
        title: "Acquittements",
        points: [
          "Avec un ack manuel, un message reste réservé jusqu'à ce que le consumer le confirme.",
          "`nack` ou `reject` avec requeue le remet dans la queue.",
          "L'auto-ack supprime le message dès son envoi.",
        ],
        blocks: [
          { kind: "p", text: "Un message livré est **non acquitté** jusqu'à ce que le consumer envoie `basic.ack`. Si le consumer plante ou si son channel se ferme avant, le broker remet le message en queue et le livre à nouveau avec le flag `redelivered` positionné. Avec `basic.nack` ou `basic.reject`, le consumer refuse explicitement un message : avec requeue il retourne dans la queue, sans requeue il est supprimé ou dead-lettered." },
          { kind: "diagram", diagram: "ack", caption: "Livraison et acquittement ; activez la couche pour un message refusé.", layers: { nack: "nack avec requeue" }, text: "La queue tasks livre un message au consumer, qui l'acquitte après traitement ; le message est alors supprimé. Avec la couche activée, le consumer répond plutôt par un nack avec requeue, et le message retourne dans la queue." },
          { kind: "box", box: "keep", title: "À retenir", body: ["L'auto-ack est rapide, mais un plantage du consumer perd tous les messages qu'il avait reçus sans les avoir encore traités. Ne l'utilisez que si perdre des messages est acceptable."] },
          { kind: "demo", demo: "auto-ack", text: "Comparez l'auto-ack et les acquittements manuels." },
        ],
      },
      {
        id: "prefetch",
        title: "Prefetch : combien de messages en vol",
        points: [
          "Le prefetch limite les messages non acquittés par consumer.",
          "Un prefetch bas répartit le travail équitablement ; un prefetch élevé augmente le débit.",
          "Sans limite, un consumer peut accaparer toute la queue.",
        ],
        blocks: [
          { kind: "p", text: "Le **prefetch count** (`basic.qos`) plafonne le nombre de messages non acquittés qu'un consumer peut détenir. Quand la limite est atteinte, le broker attend un ack avant d'en envoyer d'autres. Un consumer lent avec un prefetch de 1 ne bloque donc jamais des messages qu'un consumer plus rapide pourrait déjà traiter." },
          { kind: "table", head: ["Prefetch", "Effet"], rows: [["1", "Répartition la plus équitable, débit le plus faible ; adapté aux tâches longues et inégales."], ["10 à 300", "Plage courante pour les charges régulières ; les aller-retour réseau sont masqués."], ["illimité", "Risqué : le premier consumer peut tout recevoir et manquer de mémoire."]] },
          { kind: "demo", demo: "prefetch", text: "Observez un consumer rapide et un consumer lent avec des valeurs de prefetch différentes." },
        ],
      },
      {
        id: "consumers",
        title: "Choisir quel consumer reçoit un message",
        points: [
          "La priorité de consumer favorise certains consumers tant qu'ils ont de la capacité.",
          "Single active consumer ne laisse lire qu'un seul consumer à la fois.",
          "Les deux rendent l'ordre de la queue plus facile à raisonner.",
        ],
        blocks: [
          { kind: "p", text: "Normalement, chaque consumer ayant de la capacité de prefetch libre reçoit des messages à tour de rôle. Avec la **priorité de consumer** (`x-priority`), le broker sert d'abord les consumers prioritaires et ne se rabat sur les autres que lorsqu'ils sont occupés. Avec **single active consumer** sur la queue, exactement un consumer reçoit les messages ; les autres attendent en hot standby et prennent le relais quand il part, ce qui préserve un ordre strict." },
          { kind: "box", box: "differs", title: "Différence de version", body: ["Single active consumer existe pour les classic queues et les quorum queues depuis RabbitMQ 3.8. Depuis la 4.0, les quorum queues choisissent le consumer actif selon la priorité de consumer."], feature: "consumer.singleActive" },
          { kind: "demo", demo: "single-active-consumer", text: "Arrêtez le consumer actif et regardez le standby prendre le relais." },
          { kind: "demo", demo: "consumer-priority", text: "Favorisez un consumer par rapport à un autre." },
        ],
      },
      {
        id: "check",
        title: "Testez-vous",
        points: ["Que deviennent les messages non acquittés quand un consumer disparaît ?"],
        blocks: [
          { kind: "quiz", question: "Un consumer avec un prefetch de 10 détient 10 messages non acquittés et sa connexion tombe. Que deviennent-ils ?", options: ["Ils sont perdus.", "Ils retournent dans la queue et sont livrés à nouveau, marqués comme redelivered.", "Ils restent réservés jusqu'à ce que le même consumer se reconnecte."], answer: 1, why: "Les messages non acquittés ne sont que réservés. Quand le channel se ferme, le broker les remet en queue et la livraison suivante porte le flag redelivered : les consumers doivent donc être idempotents." },
        ],
      },
    ],
  },
  {
    id: "reliability",
    part: "queues",
    title: "Fiabilité",
    lead: "Des messages peuvent se perdre à trois endroits : à l'entrée, dans le broker et à la sortie. Chaque endroit a sa propre protection.",
    minutes: 10,
    sections: [
      {
        id: "confirms",
        title: "Publisher confirms",
        points: [
          "En mode confirm, le broker acquitte chaque message publié.",
          "Un ack signifie que les queues ont pris la responsabilité du message.",
          "Renvoyer les messages non confirmés incombe au producer.",
        ],
        blocks: [
          { kind: "p", text: "Un producer ne peut pas savoir avec le seul `basic.publish` si son message est arrivé. En **mode confirm**, le broker répond à chaque message par `basic.ack` une fois que toutes les queues cibles l'ont accepté (pour les queues durables : écrit de façon sûre), ou par `basic.nack` s'il n'a pas pu. Le producer garde les messages non confirmés et les publie à nouveau après un délai ou une reconnexion." },
          { kind: "diagram", diagram: "confirms", caption: "Activez la couche pour voir le confirm revenir.", layers: { confirm: "Confirm" }, text: "Le producer publie vers l'exchange orders, qui route le message vers la quorum queue orders. Avec la couche activée, le broker renvoie ensuite basic.ack au producer." },
          { kind: "box", box: "keep", title: "À retenir", body: ["Les confirms combinés aux acks manuels du consumer donnent une livraison at-least-once. Des doublons sont possibles après un renvoi : les consumers doivent donc pouvoir traiter deux fois le même message sans dommage."] },
        ],
      },
      {
        id: "ttl",
        title: "Expiration et limites de longueur",
        points: [
          "`x-message-ttl` et la propriété `expiration` font expirer les messages.",
          "`x-max-length` et `x-max-length-bytes` bornent une queue.",
          "`x-overflow` décide : supprimer le plus ancien ou refuser les nouveaux messages.",
        ],
        blocks: [
          { kind: "p", text: "Un **time to live** supprime les messages qui ont attendu trop longtemps, soit pour toute la queue (`x-message-ttl`), soit par message (`expiration`). Une **limite de longueur** plafonne une queue en nombre de messages ou en octets. Quand la limite est atteinte, `x-overflow` décide : `drop-head` supprime le message le plus ancien, `reject-publish` refuse le nouveau (le producer reçoit un nack en mode confirm), et `reject-publish-dlx` dead-lettere en plus le message refusé." },
          { kind: "box", box: "differs", title: "Différence de version", body: ["`reject-publish` existe depuis la 3.7 et `reject-publish-dlx` depuis la 3.8. Les quorum queues gèrent le TTL de message depuis la 3.10."], feature: "queue.overflow.rejectPublishDlx" },
          { kind: "demo", demo: "ttl-expiry", text: "Laissez les messages expirer avant qu'un consumer lent les atteigne." },
          { kind: "demo", demo: "overflow", text: "Remplissez une queue bornée et comparez les modes d'overflow." },
        ],
      },
      {
        id: "dead-letter",
        title: "Dead lettering",
        points: [
          "Les messages rejetés, expirés ou en débordement peuvent être republiés vers un dead-letter exchange.",
          "Le header `x-death` enregistre pourquoi et combien de fois.",
          "Un TTL sur la dead-letter queue transforme cela en boucle de retry.",
        ],
        blocks: [
          { kind: "p", text: "Une queue avec `x-dead-letter-exchange` ne se contente pas de supprimer les messages dont elle se défait. Elle les republie vers cet exchange, éventuellement avec une nouvelle routing key (`x-dead-letter-routing-key`). Les raisons sont `rejected`, `expired`, `maxlen` et, pour les quorum queues, `delivery_limit`. À chaque fois, le header `x-death` reçoit ou met à jour une entrée avec la queue, la raison et le compteur." },
          { kind: "diagram", diagram: "dlx", caption: "Une boucle de retry faite de dead lettering et d'un TTL.", layers: { "dead-letter": "Dead letter", retry: "Retry après TTL" }, text: "Les jobs sont publiés vers l'exchange work et stockés dans la queue work, qui les livre au worker. Si le worker rejette un job sans requeue, la queue le dead-lettere vers work.dlx, qui le stocke dans work.retry. Cette queue a un TTL et dead-lettere les messages expirés vers l'exchange work : le job est donc retenté plus tard." },
          { kind: "box", box: "keep", title: "À retenir", body: ["Sans limite, un job qui échoue toujours boucle indéfiniment. Vérifiez le compteur dans `x-death` côté consumer, ou utilisez une quorum queue dont le delivery limit met fin à la boucle."] },
          { kind: "demo", demo: "retry-dlx", text: "Construisez une boucle de retry avec dead lettering et TTL." },
        ],
      },
      {
        id: "check",
        title: "Testez-vous",
        points: ["Quelle protection couvre quelle partie du trajet ?"],
        blocks: [
          { kind: "quiz", question: "Votre producer doit savoir que chaque commande a atteint une queue durable. De quoi avez-vous besoin ?", options: ["Du flag `mandatory`.", "Des publisher confirms.", "D'un dead-letter exchange."], answer: 1, why: "Seuls les publisher confirms indiquent au producer que le broker a accepté un message. `mandatory` ne signale que les messages non routables, et le dead lettering agit une fois le message déjà dans une queue." },
        ],
      },
    ],
  },
  {
    id: "quorum",
    part: "queues",
    title: "Quorum queues",
    lead: "Une quorum queue garde une copie sur plusieurs nodes et valide chaque changement à la majorité. C'est le choix par défaut quand la sécurité des données compte.",
    minutes: 9,
    sections: [
      {
        id: "raft",
        title: "Réplication à la majorité",
        points: [
          "Chaque quorum queue a un leader et des followers sur des nodes différents.",
          "Un changement compte dès qu'une majorité l'a écrit.",
          "Trois membres tolèrent une panne, cinq en tolèrent deux.",
        ],
        blocks: [
          { kind: "p", text: "Les quorum queues utilisent le protocole de consensus **Raft**. Un membre est le **leader** : il accepte les publications et les livraisons et envoie chaque changement aux **followers**. Un changement est validé quand une majorité de membres l'a écrit : une minorité de nodes en panne ne fait donc perdre aucune donnée. Si le leader tombe, les membres restants en élisent un nouveau." },
          { kind: "diagram", diagram: "quorum", caption: "Un leader, deux followers sur trois nodes.", layers: { replication: "Réplication" }, text: "Trois nodes contiennent chacun un membre de la quorum queue orders. Le membre du node 1 est le leader. Avec la couche activée, il ajoute chaque changement chez les followers des nodes 2 et 3 ; un changement est validé dès que deux des trois membres l'ont." },
          { kind: "box", box: "differs", title: "Différence de version", body: ["Les quorum queues existent depuis RabbitMQ 3.8. Les classic mirrored queues, l'ancienne approche de réplication, ont été supprimées en 4.0."], feature: "queue.quorum" },
        ],
      },
      {
        id: "poison",
        title: "Delivery limit et poison messages",
        points: [
          "Les quorum queues comptent combien de fois un message a été retourné.",
          "Au-delà du delivery limit, il est dead-lettered ou supprimé.",
          "Depuis la 4.0, la limite par défaut est de 20.",
        ],
        blocks: [
          { kind: "p", text: "Un **poison message** fait planter chaque consumer qui le touche et revient sans cesse. Les quorum queues comptent les livraisons échouées et s'arrêtent après `x-delivery-limit` : le message est dead-lettered avec la raison `delivery_limit` ou, sans dead-letter exchange, supprimé." },
          { kind: "box", box: "differs", title: "Différence de version", body: ["Depuis la 4.0, chaque quorum queue a un delivery limit de 20 sauf si vous en définissez un autre. Depuis la 4.3, seuls `basic.reject` et la perte d'un channel ou d'une connexion comptent dans la limite ; `basic.nack` et les consumer timeouts incrémentent plutôt `x-acquired-count`."], feature: "qq.deliveryLimitDefault20" },
          { kind: "demo", demo: "quorum-poison", text: "Regardez un poison message atteindre le delivery limit." },
        ],
      },
      {
        id: "features",
        title: "Ce que les quorum queues font différemment",
        points: [
          "Les messages remis en queue vont à la fin de la queue (depuis la 3.10).",
          "Priorités : deux niveaux depuis la 4.0, 32 niveaux stricts depuis la 4.3.",
          "Depuis la 4.3, les delayed retries font patienter un message retourné avant sa nouvelle livraison.",
        ],
        blocks: [
          { kind: "table", head: ["Aspect", "Classic queue", "Quorum queue"], rows: [["Réplication", "aucune (un seul node)", "Raft, majorité des membres"], ["Position après requeue", "position d'origine", "fin de la queue (depuis la 3.10)"], ["Poison messages", "aucune limite intégrée", "delivery limit, 20 par défaut depuis la 4.0"], ["Priorités", "jusqu'à 255 niveaux via `x-max-priority`", "2 niveaux (4.0), 32 niveaux stricts (4.3)"], ["Non durable, exclusive", "possible", "non pris en charge : toujours durable"]] },
          { kind: "box", box: "note", title: "Quand les classic queues conviennent encore", body: ["Les queues temporaires, exclusives ou de réponse, qui peuvent être perdues lors d'un redémarrage, sont des classic queues. Tout ce qui doit survivre à la panne d'un node relève d'une quorum queue ou d'un stream."] },
          { kind: "demo", demo: "classic-vs-quorum", text: "Exécutez la même topologie avec une classic queue et une quorum queue côte à côte." },
          { kind: "demo", demo: "quorum-delayed-retry", text: "Essayez les delayed retries sur une quorum queue (4.3)." },
        ],
      },
      {
        id: "check",
        title: "Testez-vous",
        points: ["Combien de pannes une quorum queue peut-elle supporter ?"],
        blocks: [
          { kind: "quiz", question: "Une quorum queue a cinq membres. Combien de nodes peuvent tomber avant qu'elle cesse d'accepter des messages ?", options: ["Un", "Deux", "Quatre"], answer: 1, why: "La majorité de cinq est trois. Avec deux membres hors service, il en reste trois qui forment encore une majorité ; avec trois hors service, la queue devient indisponible." },
        ],
      },
    ],
  },
  {
    id: "streams",
    part: "streams",
    title: "Streams",
    lead: "Un stream est un log en ajout seul. La lecture ne supprime rien : de nombreux consumers peuvent donc lire les mêmes messages, chacun à sa propre position.",
    minutes: 9,
    sections: [
      {
        id: "log",
        title: "Un log plutôt qu'une queue",
        points: [
          "Les messages sont ajoutés et reçoivent un offset croissant.",
          "Les consumers lisent sans supprimer les messages.",
          "Les anciennes données ne disparaissent que par la retention.",
        ],
        blocks: [
          { kind: "p", text: "Dans une queue, un message consommé a disparu. Dans un **stream**, il reste : chaque message reçoit un **offset**, un nombre qui ne fait que croître, et les consumers parcourent le log comme des lecteurs un livre. Un nouveau consumer peut démarrer au début et rejouer l'historique, tandis qu'un autre ne suit que les nouveaux messages." },
          { kind: "diagram", diagram: "stream", caption: "Deux consumers, deux positions dans le même log.", text: "Le producer clicks ajoute au stream clickstream. Un consumer démarre à l'offset first et lit l'historique depuis l'offset 0 ; l'autre démarre à next et ne reçoit que les messages ajoutés après son abonnement. Aucun ne supprime quoi que ce soit." },
          { kind: "box", box: "differs", title: "Différence de version", body: ["Les streams existent depuis RabbitMQ 3.9."], feature: "queue.stream" },
        ],
      },
      {
        id: "offsets",
        title: "Où démarre un consumer",
        points: [
          "`first`, `last`, `next`, un offset absolu ou un timestamp.",
          "Le broker peut stocker la position d'un consumer sous son nom.",
          "Depuis la 4.4, un stream peut définir un point de départ par défaut.",
        ],
        blocks: [
          { kind: "p", text: "Un consumer choisit son départ avec `x-stream-offset` : `first` (le plus ancien message conservé), `last` (le début du dernier chunk), `next` (uniquement les nouveaux messages), un nombre, ou un instant. Les consumers qui fournissent un nom peuvent laisser le broker stocker leur offset et reprendre à cet endroit après un redémarrage." },
          { kind: "list", items: ["`first` : rejouer tout ce qui est encore conservé.", "`last` : démarrer près de la fin, en incluant le chunk le plus récent.", "`next` : ignorer l'historique, ne lire que ce qui arrive à partir de maintenant.", "un offset : reprendre exactement là où vous vous étiez arrêté.", "un timestamp : tout ce qui date d'un instant donné, à la granularité d'un chunk."] },
          { kind: "box", box: "differs", title: "Différence de version", body: ["Depuis la 4.4, l'argument `x-stream-initial-offset` définit le départ des consumers qui n'en choisissent pas."], feature: "stream.initialOffset" },
          { kind: "demo", demo: "stream-replay", text: "Rejouez un stream depuis différents offsets." },
        ],
      },
      {
        id: "retention",
        title: "Retention",
        points: [
          "Les streams sont stockés dans des fichiers segment.",
          "`x-max-age` et `x-max-length-bytes` limitent ce qui est conservé.",
          "La retention supprime des segments entiers, jamais des messages isolés.",
        ],
        blocks: [
          { kind: "p", text: "Un stream écrit les messages dans des **segments** de taille maximale fixe (`x-stream-max-segment-size-bytes`). La **retention** limite le total par âge (`x-max-age`, par exemple `7D`) ou par taille (`x-max-length-bytes`). Elle s'applique segment par segment : le plus ancien segment n'est supprimé que lorsqu'il se situe entièrement hors de la limite, si bien qu'un stream conserve en général un peu plus que configuré." },
          { kind: "box", box: "keep", title: "À retenir", body: ["Un stream sans aucune limite de retention grossit jusqu'à saturer le disque. Définissez toujours au moins une limite."] },
          { kind: "demo", demo: "stream-retention", text: "Regardez les segments tourner et les anciens disparaître." },
        ],
      },
      {
        id: "amqp",
        title: "Lire un stream via AMQP 0-9-1",
        points: [
          "Les consumers doivent définir un prefetch et utiliser des acks manuels.",
          "Les acks ne rendent que du crédit ; rien n'est supprimé.",
          "`basic.get` et purge ne sont pas disponibles sur les streams.",
        ],
        blocks: [
          { kind: "p", text: "Les clients AMQP 0-9-1 peuvent consommer un stream comme une queue, avec quelques règles : un prefetch doit être défini, les acquittements doivent être manuels, et le départ se choisit avec l'argument de consumer `x-stream-offset`. Un ack indique seulement au broker que le consumer a de la capacité pour en recevoir davantage ; le message reste dans le log." },
          { kind: "box", box: "more", title: "Pour aller plus loin", body: ["Le protocole stream dédié est plus rapide et offre des fonctions comme le sub-entry batching. Voir la [documentation des streams](https://www.rabbitmq.com/docs/streams)."] },
        ],
      },
      {
        id: "check",
        title: "Testez-vous",
        points: ["Queue ou stream ?"],
        blocks: [
          { kind: "quiz", question: "Trois services doivent chacun traiter chaque événement de commande, et un nouveau service doit pouvoir lire les événements de la semaine dernière. Qu'est-ce qui convient le mieux ?", options: ["Une classic queue avec trois consumers.", "Un stream avec une retention d'au moins sept jours.", "Trois quorum queues derrière un exchange fanout."], answer: 1, why: "Un stream permet à chaque service de lire tous les événements indépendamment et aux nouveaux venus de rejouer l'historique. Trois queues donneraient aussi une copie à chaque service, mais un nouveau service ne pourrait pas voir les événements passés." },
        ],
      },
    ],
  },
  {
    id: "super-streams",
    part: "streams",
    title: "Super streams et filtrage",
    lead: "Quand un seul stream ne suffit pas, un super stream répartit la charge sur des partitions. Les filtres permettent aux consumers d'ignorer les données inutiles.",
    minutes: 8,
    sections: [
      {
        id: "partitions",
        title: "Partitions",
        points: [
          "Un super stream est un ensemble de streams ordinaires derrière un exchange.",
          "Un hash de la routing key choisit la partition.",
          "L'ordre est conservé par partition, pas sur l'ensemble.",
        ],
        blocks: [
          { kind: "p", text: "Un **super stream** est un stream logique composé de plusieurs streams de partition. RabbitMQ le stocke sous forme d'un exchange direct plus un stream par partition. Le client producer calcule le hash d'une routing key, généralement une clé métier comme un identifiant client, pour choisir la partition : tous les messages d'un même client atterrissent donc dans la même partition et gardent leur ordre." },
          { kind: "diagram", diagram: "superstream", caption: "Trois partitions, deux consumers du même groupe.", text: "Le producer calcule le hash de l'identifiant client et publie via le super stream invoices vers l'une des trois partitions, invoices-0 à invoices-2. Deux consumers partagent le nom billing : chaque partition a exactement un consumer actif, donc billing #1 lit les partitions 0 et 2 et billing #2 lit la partition 1." },
          { kind: "box", box: "differs", title: "Différence de version", body: ["Les super streams existent depuis RabbitMQ 3.11."], feature: "stream.superStream" },
        ],
      },
      {
        id: "sac",
        title: "Single active consumer par partition",
        points: [
          "Les consumers portant le même nom forment un groupe.",
          "Chaque partition est lue par exactement un membre du groupe.",
          "Si un membre part, ses partitions passent aux autres.",
        ],
        blocks: [
          { kind: "p", text: "Pour traiter un super stream en parallèle sans perdre l'ordre, les consumers utilisent **single active consumer** avec un nom partagé. Le broker attribue chaque partition à un membre ; les autres restent inactifs pour cette partition. Monter en charge revient à ajouter des membres, jusqu'au nombre de partitions." },
          { kind: "demo", demo: "super-stream", text: "Routez par clé vers les partitions et arrêtez un consumer pour voir le rééquilibrage." },
        ],
      },
      {
        id: "filtering",
        title: "Filtrage",
        points: [
          "Les producers marquent les messages avec une valeur de filtre.",
          "Le broker ignore les chunks qui ne contiennent aucune valeur souhaitée.",
          "Le client écarte encore le reste non correspondant d'un chunk.",
        ],
        blocks: [
          { kind: "p", text: "Les streams envoient les données par **chunks**. Avec le filtrage, le producer joint une valeur de filtre (`x-stream-filter-value`), par exemple une région, et chaque chunk enregistre les valeurs qu'il contient. Un consumer qui demande `eu` ne reçoit que les chunks contenant au moins un message `eu`. Comme un chunk est livré en entier, le client doit écarter lui-même les autres messages." },
          { kind: "box", box: "keep", title: "À retenir", body: ["Le filtrage économise du trafic réseau, il ne garantit pas la justesse : vérifiez toujours aussi la valeur dans le consumer. Le simulateur montre ces rejets côté client dans la trace."] },
          { kind: "box", box: "differs", title: "Différence de version", body: ["Le filtrage de chunks existe depuis la 3.13. Les clients AMQP 1.0 peuvent filtrer sur les propriétés du message depuis la 4.1 et avec des expressions SQL depuis la 4.2."], feature: "stream.filter.bloom" },
          { kind: "demo", demo: "stream-filter", text: "Filtrez un stream par région." },
        ],
      },
      {
        id: "check",
        title: "Testez-vous",
        points: ["Combien de consumers peuvent travailler en même temps sur un super stream ?"],
        blocks: [
          { kind: "quiz", question: "Un super stream a trois partitions et cinq consumers partagent un même nom avec single active consumer. Combien d'entre eux reçoivent des messages ?", options: ["Les cinq", "Trois", "Un"], answer: 1, why: "Chaque partition a exactement un consumer actif : au plus trois membres travaillent donc en même temps. Les deux autres attendent et prennent le relais si un membre actif part." },
        ],
      },
    ],
  },
  {
    id: "cluster",
    part: "cluster",
    title: "Clusters",
    lead: "Un cluster RabbitMQ est un groupe de nodes qui partagent utilisateurs, exchanges et définitions de queues. Les données qui survivent à une panne dépendent du type de queue.",
    minutes: 8,
    sections: [
      {
        id: "nodes",
        title: "Nodes et ce qu'ils partagent",
        points: [
          "Tous les nodes connaissent tous les exchanges, bindings, utilisateurs et policies.",
          "Le contenu des queues ne vit que là où vivent les membres de la queue.",
          "Les clients peuvent se connecter à n'importe quel node.",
        ],
        blocks: [
          { kind: "p", text: "Dans un cluster, les **métadonnées** comme les exchanges, les bindings et les définitions de queues sont répliquées sur chaque node. Les **messages** d'une queue, non : une classic queue vit sur un node, une quorum queue et un stream sur les nodes de leurs membres. Un client connecté à n'importe quel node peut atteindre n'importe quelle queue ; le cluster transmet en interne." },
          { kind: "box", box: "differs", title: "Différence de version", body: ["Le metadata store est passé de Mnesia à Khepri, un store basé sur Raft : expérimental en 3.13, par défaut pour les nouveaux clusters en 4.2 et seul store à partir de la 4.3. Avec Khepri, les stratégies de gestion des partitions de Mnesia ne s'appliquent plus."], feature: "metadata.khepri" },
        ],
      },
      {
        id: "failure",
        title: "Quand un node tombe",
        points: [
          "Les followers remarquent l'absence de heartbeats et élisent un nouveau leader.",
          "Le nouveau leader possède tous les messages validés.",
          "Une classic queue sur le node en panne est indisponible jusqu'à son retour.",
        ],
        blocks: [
          { kind: "p", text: "Les membres d'une quorum queue échangent des heartbeats. Quand le leader cesse de répondre, un follower lance une élection pour un nouveau **term** ; le membre qui obtient la majorité des votes devient leader et poursuit. Les messages qu'une majorité avait écrits ne sont pas perdus. Les classic queues n'ont pas de tel mécanisme : leurs données sont indisponibles tant que leur node est arrêté." },
          { kind: "diagram", diagram: "cluster", caption: "Activez la couche pour faire tomber le node du leader.", layers: { failure: "Le node 1 tombe" }, text: "Normalement, le leader du node 1 envoie des heartbeats aux followers des nodes 2 et 3. Avec la couche activée, le node 1 est arrêté : le follower du node 3 vote pour le node 2, qui devient le nouveau leader et continue à répliquer vers le node 3." },
          { kind: "box", box: "note", title: "Bientôt dans le simulateur", body: ["La simulation de cluster, avec des nodes arrêtables, des partitions réseau et des terms Raft visibles, est en cours de développement. Les démos de cluster seront débloquées lorsqu'elle sera prête."] },
          { kind: "demo", demo: "quorum-failover", text: "Arrêtez le node du leader et regardez l'élection." },
        ],
      },
      {
        id: "partitions",
        title: "Partitions réseau",
        points: [
          "Une partition scinde le cluster en groupes qui ne se voient plus.",
          "Seul le côté majoritaire garde une quorum queue disponible.",
          "Un nombre impair de nodes évite les égalités.",
        ],
        blocks: [
          { kind: "p", text: "Lors d'une **partition réseau**, tous les nodes tournent, mais certains ne peuvent pas joindre les autres. Pour les quorum queues et les streams, la règle est simple : le côté qui détient la majorité des membres d'une queue continue de fonctionner, le côté minoritaire cesse de servir cette queue. C'est pourquoi les clusters ont généralement trois ou cinq nodes, répartis sur des zones de disponibilité." },
          { kind: "demo", demo: "network-partition", text: "Coupez le réseau entre les nodes et voyez quel côté continue de fonctionner." },
        ],
      },
      {
        id: "check",
        title: "Testez-vous",
        points: ["Quelles données survivent à la panne d'un node ?"],
        blocks: [
          { kind: "quiz", question: "Un cluster de trois nodes perd un node. Quelle queue est ensuite indisponible ?", options: ["Une quorum queue avec des membres sur les trois nodes.", "Une classic queue qui vivait sur le node en panne.", "Un stream avec des réplicas sur les trois nodes."], answer: 1, why: "Les quorum queues et les streams ont toujours la majorité de leurs membres. La classic queue n'existait que sur le node en panne." },
        ],
      },
    ],
  },
  {
    id: "glossary",
    part: "appendix",
    title: "Glossaire",
    lead: "Définitions brèves des termes utilisés dans le simulateur et dans ce parcours d'apprentissage.",
    minutes: 4,
    sections: [
      {
        id: "terms",
        title: "Termes",
        points: ["Le vocabulaire de RabbitMQ en un seul endroit."],
        blocks: [
          {
            kind: "terms",
            terms: [
              ["Acknowledgement (ack)", "La confirmation du consumer qu'un message a été traité ; ce n'est qu'alors que la queue le supprime."],
              ["Alternate exchange", "Un exchange qui reçoit les messages qu'un autre exchange ne sait pas router."],
              ["Binding", "Une règle qui relie un exchange à une queue ou à un autre exchange, avec une binding key ou des arguments de headers."],
              ["Channel", "Une session légère à l'intérieur d'une connexion ; prefetch, confirms et consumers lui appartiennent."],
              ["Chunk", "Un lot de messages de stream stocké et livré comme une seule unité."],
              ["Consumer", "Une application abonnée à une queue ou à un stream."],
              ["Dead-letter exchange", "L'exchange vers lequel une queue republie les messages rejetés, expirés ou en débordement."],
              ["Delivery limit", "Le nombre de livraisons échouées après lequel une quorum queue renonce à un message."],
              ["Exchange", "Reçoit les messages publiés et les route vers des queues selon son type et ses bindings."],
              ["Offset", "La position d'un message dans un stream ; elle ne fait que croître."],
              ["Prefetch", "Le nombre maximal de messages non acquittés qu'un consumer peut détenir."],
              ["Producer", "Une application qui publie des messages."],
              ["Publisher confirm", "L'acquittement du broker au producer indiquant qu'un message a été accepté."],
              ["Queue", "Un tampon ordonné dans lequel chaque message va à un seul consumer."],
              ["Quorum queue", "Une queue répliquée qui valide les changements à la majorité (Raft)."],
              ["Retention", "La règle qui décide de la quantité de données qu'un stream conserve, par âge ou par taille."],
              ["Routing key", "Une chaîne que le producer place sur un message ; les exchanges la comparent aux binding keys."],
              ["Single active consumer", "Un seul consumer d'une queue ou d'une partition reçoit les messages ; les autres attendent."],
              ["Stream", "Un log en ajout seul que les consumers lisent sans supprimer les messages."],
              ["Super stream", "Un stream partitionné : plusieurs streams derrière un exchange."],
              ["TTL", "Time to live : la durée pendant laquelle un message peut attendre avant d'expirer."],
            ],
          },
        ],
      },
    ],
  },
];
