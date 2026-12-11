import type { LearnChapter } from "./types";

/** English learning path: the reference every other language mirrors. Original text, no copied documentation. */
export const EN: LearnChapter[] = [
  {
    id: "intro",
    part: "basics",
    title: "What is RabbitMQ?",
    lead: "A short orientation: what RabbitMQ is, which problems it solves, and when another tool fits better.",
    minutes: 4,
    sections: [
      {
        id: "what",
        title: "A message broker",
        points: [
          "RabbitMQ is an open-source message broker.",
          "Applications hand it messages; it routes, stores and delivers them.",
          "It speaks several protocols and runs as a single node or a cluster.",
        ],
        blocks: [
          { kind: "p", text: "RabbitMQ is a **message broker**: a server that accepts messages from some applications and delivers them to others. It appeared in 2007, is written in Erlang and is open source under the Mozilla Public License 2.0. Today a team at Broadcom maintains it together with the community." },
          { kind: "p", text: "Clients connect over **AMQP 0-9-1**, its original protocol, and over **AMQP 1.0**, which is built in since 4.0 (before, it was a plugin). Plugins add **MQTT** for devices and **STOMP** for simple text clients, and the **stream protocol** gives fast access to streams. Client libraries exist for practically every language." },
        ],
      },
      {
        id: "why",
        title: "Why put a broker in between",
        points: [
          "Senders and receivers no longer need to know or wait for each other.",
          "Queues absorb load peaks; consumers work at their own pace.",
          "Acknowledgements and confirms make hand-overs reliable.",
        ],
        blocks: [
          { kind: "p", text: "Without a broker, a web shop that places an order has to call billing, shipping and e-mail directly, and fails when one of them is down or slow. With a broker it publishes one message, **order.created**, and moves on. Each service picks up its copy when it is ready." },
          { kind: "list", items: [
            "**Decoupling:** services can be added, replaced or restarted without touching the sender.",
            "**Buffering:** a burst of messages waits in a queue instead of overloading the receivers.",
            "**Work distribution:** several consumers share one queue and scale out together.",
            "**Reliable hand-over:** a message leaves the broker only when a consumer has acknowledged it.",
          ] },
          { kind: "demo", demo: "pub-sub", text: "One message, several services: every subscriber gets its own copy." },
        ],
      },
      {
        id: "models",
        title: "Queues and streams",
        points: [
          "A queue hands each message to one consumer and then forgets it.",
          "A stream keeps an append-only log that every consumer can read and replay.",
          "The rest of this path covers both, step by step.",
        ],
        blocks: [
          { kind: "p", text: "RabbitMQ offers two ways to keep messages. A **queue** works like a to-do list: a consumer takes a message, confirms it, and it is gone. Classic queues live on one node; **quorum queues** replicate to several nodes and are the safe default for important data. A **stream** works like a log book: messages stay until a retention limit removes them, and each consumer reads from its own position." },
          { kind: "diagram", diagram: "stream", caption: "A stream: one log, several readers at their own position.", text: "A producer appends to the stream. Two consumers read the same log independently: one from the first offset, one only new messages." },
        ],
      },
      {
        id: "limits",
        title: "When something else fits better",
        points: [
          "A broker moves messages; it is not a database.",
          "Large files belong in storage; send a reference instead.",
          "For analytics over long histories, a stream or a log platform helps.",
        ],
        blocks: [
          { kind: "p", text: "Queues are built to stay short. If you need to search, update or keep data for months, use a database. Messages should be small: from 4.0 the default limit is 16 MiB, and large payloads slow everything down. Put the file in object storage and send its address." },
          { kind: "box", box: "keep", title: "Keep in mind", body: ["A healthy queue is short. A growing queue means consumers cannot keep up, and that is worth an alert."] },
        ],
      },
      {
        id: "check",
        title: "Check yourself",
        points: ["What is the difference between a queue and a stream?"],
        blocks: [
          { kind: "quiz", question: "Three services need every order event, and a new reporting service should later read all past events too. What fits best?", options: ["One classic queue that all four services consume from.", "A stream: every service reads the same log at its own position, and new readers can start at the beginning.", "Sending each event three times from the shop."], answer: 1, why: "Consumers of one queue compete for messages, so each event reaches only one of them. A stream keeps the events and lets every reader, including later ones, start where it wants." },
        ],
      },
    ],
  },
  {
    id: "basics",
    part: "basics",
    title: "How a message travels",
    lead: "Before any feature makes sense, follow one message from the application that sends it to the application that handles it.",
    minutes: 6,
    sections: [
      {
        id: "broker",
        title: "What a broker does",
        points: [
          "A broker decouples the sender of a message from its receivers.",
          "Senders and receivers only know the broker, not each other.",
          "The broker keeps messages until someone has handled them.",
        ],
        blocks: [
          { kind: "p", text: "A message broker sits between applications. One side hands over messages, the other side takes them when it has capacity. Neither side has to be online at the same moment, and neither has to know how many partners exist on the other side." },
          { kind: "p", text: "RabbitMQ is such a broker. Its core protocol is **AMQP 0-9-1**; since 4.0 it also speaks AMQP 1.0 natively, and plugins add MQTT and STOMP. This simulator models the AMQP 0-9-1 view first, because every other protocol maps onto the same building blocks." },
          { kind: "box", box: "keep", title: "Keep in mind", body: ["The broker is not a database. It is built to move messages through quickly; a queue that grows forever is a warning sign, not a storage strategy."] },
        ],
      },
      {
        id: "path",
        title: "Producer, exchange, queue, consumer",
        points: [
          "Producers publish to an exchange, never directly into a queue.",
          "Bindings tell the exchange which queues get a copy.",
          "Consumers read from queues and confirm each message.",
        ],
        blocks: [
          { kind: "p", text: "A **producer** publishes a message to an **exchange**. The exchange does not store anything: it looks at the message's routing key (and sometimes its headers) and compares it with its **bindings**. Every binding that matches puts a copy into the bound **queue**. A **consumer** subscribed to that queue receives the message and acknowledges it once the work is done." },
          { kind: "diagram", diagram: "path", caption: "One message on its way: publish, route, deliver.", text: "The producer checkout publishes to the exchange orders with the routing key order.created. A binding from orders to the queue billing matches that key, so the queue stores the message. The queue then delivers it to the consumer invoice-worker." },
          { kind: "p", text: "Even when it looks like a producer writes straight into a queue, an exchange is involved: the **default exchange** (its name is the empty string) has an implicit binding to every queue, using the queue name as routing key." },
          { kind: "demo", demo: "work-queue", text: "Watch one producer and two consumers share the work of a single queue." },
        ],
      },
      {
        id: "connections",
        title: "Connections and channels",
        points: [
          "An application opens one TCP connection to the broker.",
          "Inside it, lightweight channels carry the actual work.",
          "Prefetch, confirms and consumers belong to a channel.",
        ],
        blocks: [
          { kind: "p", text: "Opening a TCP connection is comparatively expensive, so applications keep one long-lived **connection** and open several **channels** inside it. Each channel is an independent conversation: one thread publishes on its own channel while another consumes on a second one." },
          { kind: "box", box: "note", title: "In the simulator", body: ["Connections and channels are implied: every producer and consumer behaves like a client with its own channel. Settings that live on a channel, such as prefetch or confirm mode, appear directly on the producer or consumer."] },
        ],
      },
      {
        id: "check",
        title: "Check yourself",
        points: ["Where does a message go first when a producer publishes it?"],
        blocks: [
          { kind: "quiz", question: "A producer publishes a message with the routing key `report` and no exchange name. What happens?", options: ["The message is dropped because no exchange was named.", "The default exchange routes it to the queue named `report`, if that queue exists.", "The broker creates a queue named `report` automatically."], answer: 1, why: "The empty exchange name means the default exchange. It is bound to every queue by name, so the message reaches the queue `report` if it exists and is otherwise unroutable." },
        ],
      },
    ],
  },
  {
    id: "exchanges",
    part: "basics",
    title: "Exchanges and routing",
    lead: "The exchange type decides how routing keys and bindings are compared. Four types cover almost every routing need.",
    minutes: 9,
    sections: [
      {
        id: "direct",
        title: "Direct: exact match",
        points: [
          "A direct exchange compares the routing key with the binding key character by character.",
          "Several queues may use the same binding key; each gets a copy.",
          "One queue may have several bindings.",
        ],
        blocks: [
          { kind: "p", text: "A **direct** exchange delivers a message to every queue whose binding key equals the routing key exactly. It is the natural choice when a message has one clear category, such as a log level or a region code." },
          { kind: "diagram", diagram: "direct", caption: "Log levels as routing keys.", text: "The producer logger publishes with the routing key error to the direct exchange logs. The queue errors is bound with the key error; the queue all-logs is bound twice, with error and with info. Both queues receive the message." },
          { kind: "demo", demo: "routing-direct", text: "Route log levels to different queues." },
        ],
      },
      {
        id: "fanout",
        title: "Fanout: everyone gets a copy",
        points: [
          "A fanout exchange ignores the routing key.",
          "Every bound queue receives every message.",
          "Typical use: publish/subscribe, cache invalidation, live updates.",
        ],
        blocks: [
          { kind: "p", text: "A **fanout** exchange copies each message to all bound queues and ignores routing keys completely. Adding a subscriber means declaring a new queue and binding it; the producer does not change." },
          { kind: "diagram", diagram: "fanout", caption: "One price tick, three independent subscribers.", text: "The producer prices publishes to the fanout exchange ticks. The queues dashboard, archive and alerts are bound to it, and each receives its own copy of every message." },
          { kind: "demo", demo: "pub-sub", text: "See one message fan out to several queues." },
        ],
      },
      {
        id: "topic",
        title: "Topic: patterns with wildcards",
        points: [
          "Routing keys are words separated by dots, such as `eu.order.created`.",
          "`*` matches exactly one word, `#` matches zero or more words.",
          "A queue bound with `#` receives everything.",
        ],
        blocks: [
          { kind: "p", text: "A **topic** exchange treats routing keys as dot-separated words and binding keys as patterns. With `*` standing for exactly one word and `#` for any number of words, consumers can subscribe to exactly the slice of traffic they need." },
          { kind: "diagram", diagram: "topic", caption: "Three patterns against one routing key.", text: "The routing key eu.order.created reaches all three queues: eu-orders through the pattern eu.order.*, all-orders through *.order.*, and audit through #." },
          { kind: "box", box: "keep", title: "Keep in mind", body: ["`*` stands for exactly one word and never spans a dot: `eu.*` matches `eu.order` but not `eu.order.created`. Use `eu.#` for the whole subtree."] },
          { kind: "demo", demo: "topics", text: "Experiment with topic patterns." },
        ],
      },
      {
        id: "headers",
        title: "Headers: match on message headers",
        points: [
          "A headers exchange ignores the routing key and compares message headers.",
          "`x-match: all` needs every header to match, `any` needs one.",
          "From 3.10, `all-with-x` and `any-with-x` also compare headers starting with `x-`.",
        ],
        blocks: [
          { kind: "p", text: "A **headers** exchange routes on key-value pairs in the message headers. The binding arguments list the expected values plus `x-match`, which decides whether all of them or any one of them must be present." },
          { kind: "box", box: "differs", title: "Version difference", body: ["Headers whose names start with `x-` are ignored by `all` and `any`. The variants `all-with-x` and `any-with-x` include them; they exist from RabbitMQ 3.10."], feature: "exchange.headers.withX" },
          { kind: "demo", demo: "headers", text: "Route by format and region headers." },
        ],
      },
      {
        id: "unroutable",
        title: "When nothing matches",
        points: [
          "An unroutable message is dropped silently by default.",
          "The `mandatory` flag returns it to the producer instead.",
          "An alternate exchange catches it inside the broker.",
        ],
        blocks: [
          { kind: "p", text: "If no binding matches, the message is discarded and the producer does not notice. Two tools prevent that silent loss. With the **mandatory** flag the broker sends the message back to the producer (`basic.return`). An **alternate exchange**, configured on the exchange, receives every message the exchange cannot route; a fanout exchange with a catch-all queue behind it is the usual setup." },
          { kind: "diagram", diagram: "alternate", caption: "Switch on the layer to see where the unroutable refund goes.", layers: { ae: "Alternate exchange" }, text: "The producer publishes with the routing key refund to the exchange payments, which only has a binding for card. Without an alternate exchange the message is lost. With the layer switched on, payments forwards it to its alternate exchange unrouted, a fanout exchange that delivers it to the queue unrouted." },
          { kind: "demo", demo: "alternate-exchange", text: "Catch unroutable messages in an alternate exchange." },
          { kind: "demo", demo: "mandatory", text: "Get unroutable messages back with the mandatory flag." },
        ],
      },
      {
        id: "check",
        title: "Check yourself",
        points: ["Which pattern matches which routing key?"],
        blocks: [
          { kind: "quiz", question: "A topic exchange has a binding `stock.*.nyse`. Which routing key matches?", options: ["`stock.nyse`", "`stock.ibm.nyse`", "`stock.ibm.class-a.nyse`"], answer: 1, why: "`*` stands for exactly one word. `stock.ibm.nyse` has one word in that position; the first key has none and the third has two." },
        ],
      },
    ],
  },
  {
    id: "delivery",
    part: "queues",
    title: "Queues and delivery",
    lead: "A queue holds messages in order until a consumer takes them. How many it hands out at once, and what happens when processing fails, is up to you.",
    minutes: 9,
    sections: [
      {
        id: "queues",
        title: "What a queue promises",
        points: [
          "A queue is ordered: first in, first out, unless priorities apply.",
          "Each message goes to one consumer of the queue.",
          "Several consumers share the work round-robin.",
        ],
        blocks: [
          { kind: "p", text: "A queue stores messages in arrival order and hands each one to exactly one of its consumers. With several consumers on the same queue, RabbitMQ distributes messages between them, which is the classic **work queue** pattern for spreading load." },
          { kind: "p", text: "Queues have properties that are fixed at declaration: **durable** queues survive a broker restart, **exclusive** queues belong to one connection, and **auto-delete** queues disappear when their last consumer leaves. Behaviour such as length limits or a message TTL is set through **arguments** (`x-…`) or, in a real cluster, through policies." },
          { kind: "box", box: "note", title: "Queue types", body: ["RabbitMQ offers classic queues, quorum queues and streams. Classic queues live on one node; quorum queues are replicated; streams keep messages after they were read. The following chapters cover each type."] },
        ],
      },
      {
        id: "acks",
        title: "Acknowledgements",
        points: [
          "With manual ack, a message stays reserved until the consumer confirms it.",
          "`nack` or `reject` with requeue puts it back into the queue.",
          "Auto-ack removes the message the moment it is sent.",
        ],
        blocks: [
          { kind: "p", text: "A delivered message is **unacknowledged** until the consumer sends `basic.ack`. If the consumer crashes or its channel closes first, the broker puts the message back and delivers it again with the `redelivered` flag set. With `basic.nack` or `basic.reject` the consumer refuses a message explicitly: with requeue it goes back to the queue, without requeue it is dropped or dead-lettered." },
          { kind: "diagram", diagram: "ack", caption: "Deliver and acknowledge; switch on the layer for a refused message.", layers: { nack: "nack with requeue" }, text: "The queue tasks delivers a message to the consumer, which acknowledges it after processing; the message is then removed. With the layer switched on, the consumer answers with nack and requeue instead, and the message returns to the queue." },
          { kind: "box", box: "keep", title: "Keep in mind", body: ["Auto-ack is fast, but a consumer crash loses every message it had received and not yet processed. Use it only when losing messages is acceptable."] },
          { kind: "demo", demo: "auto-ack", text: "Compare auto-ack with manual acknowledgements." },
        ],
      },
      {
        id: "prefetch",
        title: "Prefetch: how much is in flight",
        points: [
          "Prefetch limits unacknowledged messages per consumer.",
          "Low prefetch spreads work fairly; high prefetch raises throughput.",
          "Without a limit, one consumer can hoard the whole queue.",
        ],
        blocks: [
          { kind: "p", text: "The **prefetch count** (`basic.qos`) caps how many unacknowledged messages a consumer may hold. When the limit is reached, the broker waits for an ack before it sends more. A slow consumer with prefetch 1 therefore never blocks messages that a faster consumer could already be working on." },
          { kind: "table", head: ["Prefetch", "Effect"], rows: [["1", "Fairest distribution, lowest throughput; good for long, uneven jobs."], ["10 to 300", "Common range for steady workloads; network round trips are hidden."], ["unlimited", "Risky: the first consumer may receive everything and run out of memory."]] },
          { kind: "demo", demo: "prefetch", text: "See a fast and a slow consumer with different prefetch values." },
        ],
      },
      {
        id: "consumers",
        title: "Choosing which consumer gets a message",
        points: [
          "Consumer priority prefers some consumers while they have capacity.",
          "Single active consumer lets only one consumer read at a time.",
          "Both keep the queue's order easier to reason about.",
        ],
        blocks: [
          { kind: "p", text: "Normally every consumer with free prefetch capacity gets messages in turn. With **consumer priority** (`x-priority`) the broker serves high-priority consumers first and only falls back to others when they are busy. With **single active consumer** on the queue, exactly one consumer receives messages; the others wait as hot standby and take over when it leaves, which keeps strict ordering." },
          { kind: "box", box: "differs", title: "Version difference", body: ["Single active consumer exists for classic and quorum queues from RabbitMQ 3.8. From 4.0, quorum queues choose the active consumer by consumer priority."], feature: "consumer.singleActive" },
          { kind: "demo", demo: "single-active-consumer", text: "Stop the active consumer and watch the standby take over." },
          { kind: "demo", demo: "consumer-priority", text: "Prefer one consumer over another." },
        ],
      },
      {
        id: "check",
        title: "Check yourself",
        points: ["What happens to unacknowledged messages when a consumer disappears?"],
        blocks: [
          { kind: "quiz", question: "A consumer with prefetch 10 holds 10 unacknowledged messages and its connection drops. What happens to them?", options: ["They are lost.", "They return to the queue and are delivered again, marked as redelivered.", "They stay reserved until the same consumer reconnects."], answer: 1, why: "Unacknowledged messages are only reserved. When the channel closes, the broker requeues them and the next delivery carries the redelivered flag, so consumers should be idempotent." },
        ],
      },
    ],
  },
  {
    id: "reliability",
    part: "queues",
    title: "Reliability",
    lead: "Messages can get lost at three points: on the way in, inside the broker and on the way out. Each point has its own safeguard.",
    minutes: 10,
    sections: [
      {
        id: "confirms",
        title: "Publisher confirms",
        points: [
          "In confirm mode the broker acknowledges every published message.",
          "An ack means the queues have taken responsibility for it.",
          "Unconfirmed messages are the producer's to resend.",
        ],
        blocks: [
          { kind: "p", text: "A producer cannot tell from `basic.publish` alone whether its message arrived. In **confirm mode** the broker answers each message with `basic.ack` once all target queues have accepted it (for durable queues: written it safely), or with `basic.nack` if it could not. The producer keeps unconfirmed messages and publishes them again after a timeout or reconnect." },
          { kind: "diagram", diagram: "confirms", caption: "Switch on the layer to see the confirm travel back.", layers: { confirm: "Confirm" }, text: "The producer publishes to the exchange orders, which routes the message to the quorum queue orders. With the layer switched on, the broker then sends basic.ack back to the producer." },
          { kind: "box", box: "keep", title: "Keep in mind", body: ["Confirms plus manual consumer acks give at-least-once delivery. Duplicates are possible after a resend, so consumers should handle the same message twice without harm."] },
        ],
      },
      {
        id: "ttl",
        title: "Expiry and length limits",
        points: [
          "`x-message-ttl` and the `expiration` property let messages expire.",
          "`x-max-length` and `x-max-length-bytes` bound a queue.",
          "`x-overflow` decides: drop the oldest or refuse new messages.",
        ],
        blocks: [
          { kind: "p", text: "A **time to live** removes messages that waited too long, either for the whole queue (`x-message-ttl`) or per message (`expiration`). A **length limit** caps a queue by count or bytes. When the limit is reached, `x-overflow` decides what happens: `drop-head` discards the oldest message, `reject-publish` refuses the new one (the producer gets a nack in confirm mode), and `reject-publish-dlx` additionally dead-letters the refused message." },
          { kind: "box", box: "differs", title: "Version difference", body: ["`reject-publish` exists from 3.7 and `reject-publish-dlx` from 3.8. Quorum queues support message TTL from 3.10."], feature: "queue.overflow.rejectPublishDlx" },
          { kind: "demo", demo: "ttl-expiry", text: "Let messages expire before a slow consumer reaches them." },
          { kind: "demo", demo: "overflow", text: "Fill a bounded queue and compare overflow modes." },
        ],
      },
      {
        id: "dead-letter",
        title: "Dead lettering",
        points: [
          "Rejected, expired or overflowing messages can be republished to a dead-letter exchange.",
          "The `x-death` header records why and how often.",
          "A TTL on the dead-letter queue turns this into a retry loop.",
        ],
        blocks: [
          { kind: "p", text: "A queue with `x-dead-letter-exchange` does not simply drop the messages it gives up on. It republishes them to that exchange, optionally with a new routing key (`x-dead-letter-routing-key`). The reasons are `rejected`, `expired`, `maxlen` and, for quorum queues, `delivery_limit`. Each time it happens, the `x-death` header gains or updates an entry with queue, reason and count." },
          { kind: "diagram", diagram: "dlx", caption: "A retry loop made of dead lettering and a TTL.", layers: { "dead-letter": "Dead letter", retry: "Retry after TTL" }, text: "Jobs are published to the exchange work and stored in the queue work, which delivers them to the worker. If the worker rejects a job without requeue, the queue dead-letters it to work.dlx, which stores it in work.retry. That queue has a TTL and dead-letters expired messages back to the exchange work, so the job is tried again later." },
          { kind: "box", box: "keep", title: "Keep in mind", body: ["Without a limit, a job that always fails loops forever. Check the count in `x-death` in the consumer, or use a quorum queue whose delivery limit ends the loop."] },
          { kind: "demo", demo: "retry-dlx", text: "Build a retry loop with dead lettering and a TTL." },
        ],
      },
      {
        id: "check",
        title: "Check yourself",
        points: ["Which safeguard covers which part of the journey?"],
        blocks: [
          { kind: "quiz", question: "Your producer must know that every order reached a durable queue. What do you need?", options: ["The `mandatory` flag.", "Publisher confirms.", "A dead-letter exchange."], answer: 1, why: "Only publisher confirms tell the producer that the broker accepted a message. `mandatory` only reports unroutable messages, and dead lettering acts after a message was already in a queue." },
        ],
      },
    ],
  },
  {
    id: "quorum",
    part: "queues",
    title: "Quorum queues",
    lead: "A quorum queue keeps a copy on several nodes and agrees on every change by majority. It is the default choice when data safety matters.",
    minutes: 9,
    sections: [
      {
        id: "raft",
        title: "Replication by majority",
        points: [
          "Each quorum queue has a leader and followers on different nodes.",
          "A change counts once a majority has written it.",
          "Three members tolerate one failure, five tolerate two.",
        ],
        blocks: [
          { kind: "p", text: "Quorum queues use the **Raft** consensus protocol. One member is the **leader**: it accepts publishes and deliveries and sends each change to the **followers**. A change is committed when a majority of members has written it, so a minority of failed nodes loses no data. If the leader fails, the remaining members elect a new one." },
          { kind: "diagram", diagram: "quorum", caption: "One leader, two followers on three nodes.", layers: { replication: "Replication" }, text: "Three nodes each hold a member of the quorum queue orders. The member on node 1 is the leader. With the layer switched on, it appends every change to the followers on node 2 and node 3; a change is committed once two of the three members have it." },
          { kind: "box", box: "differs", title: "Version difference", body: ["Quorum queues exist from RabbitMQ 3.8. Classic mirrored queues, the older replication approach, were removed in 4.0."], feature: "queue.quorum" },
        ],
      },
      {
        id: "poison",
        title: "Delivery limit and poison messages",
        points: [
          "Quorum queues count how often a message was returned.",
          "Past the delivery limit it is dead-lettered or dropped.",
          "From 4.0 the default limit is 20.",
        ],
        blocks: [
          { kind: "p", text: "A **poison message** crashes every consumer that touches it and comes back again and again. Quorum queues count failed deliveries and stop after `x-delivery-limit`: the message is dead-lettered with reason `delivery_limit` or, without a dead-letter exchange, dropped." },
          { kind: "box", box: "differs", title: "Version difference", body: ["From 4.0 every quorum queue has a delivery limit of 20 unless you set another one. From 4.3 only `basic.reject` and a lost channel or connection count towards the limit; `basic.nack` and consumer timeouts raise `x-acquired-count` instead."], feature: "qq.deliveryLimitDefault20" },
          { kind: "demo", demo: "quorum-poison", text: "Watch a poison message hit the delivery limit." },
        ],
      },
      {
        id: "features",
        title: "What quorum queues do differently",
        points: [
          "Requeued messages go to the back of the queue (from 3.10).",
          "Priorities: two levels from 4.0, 32 strict levels from 4.3.",
          "From 4.3, delayed retries wait before a returned message is delivered again.",
        ],
        blocks: [
          { kind: "table", head: ["Aspect", "Classic queue", "Quorum queue"], rows: [["Replication", "none (one node)", "Raft, majority of members"], ["Requeue position", "original position", "back of the queue (from 3.10)"], ["Poison messages", "no built-in limit", "delivery limit, default 20 from 4.0"], ["Priorities", "up to 255 levels via `x-max-priority`", "2 levels (4.0), 32 strict levels (4.3)"], ["Non-durable, exclusive", "possible", "not supported: always durable"]] },
          { kind: "box", box: "note", title: "When classic queues still fit", body: ["Temporary, exclusive or reply queues that may be lost on a restart are classic queues. Everything that must survive a node failure belongs in a quorum queue or a stream."] },
          { kind: "demo", demo: "classic-vs-quorum", text: "Run the same topology with a classic and a quorum queue side by side." },
          { kind: "demo", demo: "quorum-delayed-retry", text: "Try delayed retries on a quorum queue (4.3)." },
        ],
      },
      {
        id: "check",
        title: "Check yourself",
        points: ["How many failures can a quorum queue survive?"],
        blocks: [
          { kind: "quiz", question: "A quorum queue has five members. How many nodes can fail before it stops accepting messages?", options: ["One", "Two", "Four"], answer: 1, why: "A majority of five is three. With two members down, three remain and still form a majority; with three down, the queue becomes unavailable." },
        ],
      },
    ],
  },
  {
    id: "streams",
    part: "streams",
    title: "Streams",
    lead: "A stream is an append-only log. Reading does not remove anything, so many consumers can read the same messages, each at its own position.",
    minutes: 9,
    sections: [
      {
        id: "log",
        title: "A log instead of a queue",
        points: [
          "Messages are appended and get a growing offset.",
          "Consumers read without removing messages.",
          "Old data disappears only through retention.",
        ],
        blocks: [
          { kind: "p", text: "In a queue, a consumed message is gone. In a **stream** it stays: every message gets an **offset**, a number that only grows, and consumers move through the log like readers through a book. A new consumer can start at the beginning and replay history, while another follows only new messages." },
          { kind: "diagram", diagram: "stream", caption: "Two consumers, two positions in the same log.", text: "The producer clicks appends to the stream clickstream. One consumer starts at offset first and reads the history from offset 0; the other starts at next and receives only messages appended after it subscribed. Neither removes anything." },
          { kind: "box", box: "differs", title: "Version difference", body: ["Streams exist from RabbitMQ 3.9."], feature: "queue.stream" },
        ],
      },
      {
        id: "offsets",
        title: "Where a consumer starts",
        points: [
          "`first`, `last`, `next`, an absolute offset or a timestamp.",
          "The broker can store a consumer's position by name.",
          "From 4.4 a stream can define a default starting point.",
        ],
        blocks: [
          { kind: "p", text: "A consumer chooses its start with `x-stream-offset`: `first` (oldest retained message), `last` (the start of the last chunk), `next` (only new messages), a number, or a point in time. Consumers that pass a name can let the broker store their offset and resume there after a restart." },
          { kind: "list", items: ["`first`: replay everything still retained.", "`last`: start near the end, including the most recent chunk.", "`next`: ignore history, read only what arrives from now on.", "an offset: continue exactly where you left off.", "a timestamp: everything since a point in time, at chunk granularity."] },
          { kind: "box", box: "differs", title: "Version difference", body: ["From 4.4 the argument `x-stream-initial-offset` sets the start for consumers that do not choose one."], feature: "stream.initialOffset" },
          { kind: "demo", demo: "stream-replay", text: "Replay a stream from different offsets." },
        ],
      },
      {
        id: "retention",
        title: "Retention",
        points: [
          "Streams are stored in segment files.",
          "`x-max-age` and `x-max-length-bytes` limit what is kept.",
          "Retention removes whole segments, never single messages.",
        ],
        blocks: [
          { kind: "p", text: "A stream writes messages into **segments** of a fixed maximum size (`x-stream-max-segment-size-bytes`). **Retention** limits the total by age (`x-max-age`, for example `7D`) or size (`x-max-length-bytes`). It is applied segment by segment: the oldest segment is deleted only when it lies completely outside the limit, so a stream usually keeps a little more than configured." },
          { kind: "box", box: "keep", title: "Keep in mind", body: ["A stream without any retention limit grows until the disk is full. Always set at least one limit."] },
          { kind: "demo", demo: "stream-retention", text: "Watch segments roll over and old ones disappear." },
        ],
      },
      {
        id: "amqp",
        title: "Reading a stream over AMQP 0-9-1",
        points: [
          "Consumers must set a prefetch and use manual acks.",
          "Acks only return credit; nothing is removed.",
          "`basic.get` and purge are not available on streams.",
        ],
        blocks: [
          { kind: "p", text: "AMQP 0-9-1 clients can consume from a stream like from a queue, with a few rules: a prefetch must be set, acknowledgements must be manual, and the start is chosen with the consumer argument `x-stream-offset`. An ack only tells the broker that the consumer has capacity for more; the message stays in the log." },
          { kind: "box", box: "more", title: "Read more", body: ["The dedicated stream protocol is faster and offers features such as sub-entry batching. See the [streams documentation](https://www.rabbitmq.com/docs/streams)."] },
        ],
      },
      {
        id: "check",
        title: "Check yourself",
        points: ["Queue or stream?"],
        blocks: [
          { kind: "quiz", question: "Three services must each process every order event, and a new service must be able to read last week's events. What fits best?", options: ["One classic queue with three consumers.", "A stream with a retention of at least seven days.", "Three quorum queues behind a fanout exchange."], answer: 1, why: "A stream lets every service read all events independently and lets newcomers replay history. Three queues would also give each service a copy, but a new service could not see past events." },
        ],
      },
    ],
  },
  {
    id: "super-streams",
    part: "streams",
    title: "Super streams and filtering",
    lead: "When one stream is not enough, a super stream spreads the load over partitions. Filters let consumers skip data they do not need.",
    minutes: 8,
    sections: [
      {
        id: "partitions",
        title: "Partitions",
        points: [
          "A super stream is a set of ordinary streams behind one exchange.",
          "A hash of the routing key picks the partition.",
          "Order is kept per partition, not across all of them.",
        ],
        blocks: [
          { kind: "p", text: "A **super stream** is a logical stream made of several partition streams. RabbitMQ stores it as a direct exchange plus one stream per partition. The producer client hashes a routing key, usually a business key such as a customer id, to choose the partition, so all messages of one customer land in the same partition and keep their order." },
          { kind: "diagram", diagram: "superstream", caption: "Three partitions, two consumers of the same group.", text: "The producer hashes the customer id and publishes through the super stream invoices into one of three partitions, invoices-0 to invoices-2. Two consumers share the name billing: each partition has exactly one active consumer, so billing #1 reads partitions 0 and 2 and billing #2 reads partition 1." },
          { kind: "box", box: "differs", title: "Version difference", body: ["Super streams exist from RabbitMQ 3.11."], feature: "stream.superStream" },
        ],
      },
      {
        id: "sac",
        title: "Single active consumer per partition",
        points: [
          "Consumers with the same name form a group.",
          "Each partition is read by exactly one member of the group.",
          "If a member leaves, its partitions move to the others.",
        ],
        blocks: [
          { kind: "p", text: "To process a super stream in parallel without losing order, consumers use **single active consumer** with a shared name. The broker assigns each partition to one member; the others stay idle for that partition. Scaling out means adding members up to the number of partitions." },
          { kind: "demo", demo: "super-stream", text: "Route by key into partitions and stop a consumer to see the rebalance." },
        ],
      },
      {
        id: "filtering",
        title: "Filtering",
        points: [
          "Producers tag messages with a filter value.",
          "The broker skips chunks that contain no wanted value.",
          "The client still drops the non-matching rest of a chunk.",
        ],
        blocks: [
          { kind: "p", text: "Streams send data in **chunks**. With filtering, the producer attaches a filter value (`x-stream-filter-value`) such as a region, and each chunk records which values it contains. A consumer asking for `eu` only receives chunks that contain at least one `eu` message. Because a chunk is delivered whole, the client must drop the other messages itself." },
          { kind: "box", box: "keep", title: "Keep in mind", body: ["Filtering saves network traffic, not correctness: always check the value in the consumer as well. The simulator shows these client-side drops in the trace."] },
          { kind: "box", box: "differs", title: "Version difference", body: ["Chunk filtering exists from 3.13. AMQP 1.0 clients can filter on message properties from 4.1 and with SQL expressions from 4.2."], feature: "stream.filter.bloom" },
          { kind: "demo", demo: "stream-filter", text: "Filter a stream by region." },
        ],
      },
      {
        id: "check",
        title: "Check yourself",
        points: ["How many consumers can work on a super stream at once?"],
        blocks: [
          { kind: "quiz", question: "A super stream has three partitions and five consumers share one name with single active consumer. How many of them receive messages?", options: ["All five", "Three", "One"], answer: 1, why: "Each partition has exactly one active consumer, so at most three members work at the same time. The other two wait and take over if an active one leaves." },
        ],
      },
    ],
  },
  {
    id: "cluster",
    part: "cluster",
    title: "Clusters",
    lead: "A RabbitMQ cluster is a group of nodes that share users, exchanges and queue definitions. Which data survives a failure depends on the queue type.",
    minutes: 8,
    sections: [
      {
        id: "nodes",
        title: "Nodes and what they share",
        points: [
          "All nodes know all exchanges, bindings, users and policies.",
          "Queue contents live only where the queue's members live.",
          "Clients may connect to any node.",
        ],
        blocks: [
          { kind: "p", text: "In a cluster, **metadata** such as exchanges, bindings and queue definitions is replicated to every node. The **messages** of a queue are not: a classic queue lives on one node, a quorum queue and a stream on the nodes of their members. A client connected to any node can reach any queue; the cluster forwards internally." },
          { kind: "box", box: "differs", title: "Version difference", body: ["The metadata store changed from Mnesia to Khepri, a Raft-based store: experimental in 3.13, default for new clusters in 4.2 and the only store from 4.3. With Khepri the partition handling strategies of Mnesia no longer apply."], feature: "metadata.khepri" },
        ],
      },
      {
        id: "failure",
        title: "When a node fails",
        points: [
          "Followers notice missing heartbeats and elect a new leader.",
          "The new leader has every committed message.",
          "A classic queue on the failed node is unavailable until it returns.",
        ],
        blocks: [
          { kind: "p", text: "Members of a quorum queue exchange heartbeats. When the leader stops answering, a follower starts an election for a new **term**; the member that gets a majority of votes becomes leader and continues. Messages that a majority had written are not lost. Classic queues have no such mechanism: their data is unavailable while their node is down." },
          { kind: "diagram", diagram: "cluster", caption: "Switch on the layer to fail the leader's node.", layers: { failure: "Node 1 fails" }, text: "Normally the leader on node 1 sends heartbeats to the followers on node 2 and node 3. With the layer switched on, node 1 is down: the follower on node 3 votes for node 2, which becomes the new leader and continues to replicate to node 3." },
          { kind: "box", box: "note", title: "Coming to the simulator", body: ["The cluster simulation with stoppable nodes, network partitions and visible Raft terms is being built. The cluster demos unlock when it is ready."] },
          { kind: "demo", demo: "quorum-failover", text: "Stop the leader's node and watch the election." },
        ],
      },
      {
        id: "partitions",
        title: "Network partitions",
        points: [
          "A partition splits the cluster into groups that cannot see each other.",
          "Only the side with a majority keeps a quorum queue available.",
          "Odd cluster sizes avoid ties.",
        ],
        blocks: [
          { kind: "p", text: "In a **network partition** all nodes are running, but some cannot reach the others. For quorum queues and streams the rule is simple: the side holding a majority of a queue's members keeps working, the minority side stops serving that queue. This is why clusters usually have three or five nodes and spread them over availability zones." },
          { kind: "demo", demo: "network-partition", text: "Cut the network between nodes and see which side keeps working." },
        ],
      },
      {
        id: "check",
        title: "Check yourself",
        points: ["Which data survives a node failure?"],
        blocks: [
          { kind: "quiz", question: "A three-node cluster loses one node. Which queue is unavailable afterwards?", options: ["A quorum queue with members on all three nodes.", "A classic queue that lived on the failed node.", "A stream with replicas on all three nodes."], answer: 1, why: "Quorum queues and streams still have a majority of their members. The classic queue only existed on the failed node." },
        ],
      },
    ],
  },
  {
    id: "glossary",
    part: "appendix",
    title: "Glossary",
    lead: "Short definitions of the terms used in the simulator and in this learning path.",
    minutes: 4,
    sections: [
      {
        id: "terms",
        title: "Terms",
        points: ["The vocabulary of RabbitMQ in one place."],
        blocks: [
          {
            kind: "terms",
            terms: [
              ["Acknowledgement (ack)", "The consumer's confirmation that a message was handled; only then does the queue remove it."],
              ["Alternate exchange", "An exchange that receives the messages another exchange cannot route."],
              ["Binding", "A rule that connects an exchange to a queue or another exchange, with a binding key or header arguments."],
              ["Channel", "A lightweight session inside a connection; prefetch, confirms and consumers belong to it."],
              ["Chunk", "A batch of stream messages that is stored and delivered as one unit."],
              ["Consumer", "An application subscribed to a queue or stream."],
              ["Dead-letter exchange", "The exchange a queue republishes rejected, expired or overflowing messages to."],
              ["Delivery limit", "The number of failed deliveries after which a quorum queue gives up on a message."],
              ["Exchange", "Receives published messages and routes them to queues according to its type and bindings."],
              ["Offset", "The position of a message in a stream; it only grows."],
              ["Prefetch", "The maximum number of unacknowledged messages a consumer may hold."],
              ["Producer", "An application that publishes messages."],
              ["Publisher confirm", "The broker's acknowledgement to a producer that a message was accepted."],
              ["Queue", "An ordered buffer from which each message goes to one consumer."],
              ["Quorum queue", "A replicated queue that agrees on changes by majority (Raft)."],
              ["Retention", "The rule that decides how much data a stream keeps, by age or size."],
              ["Routing key", "A string the producer sets on a message; exchanges compare it with binding keys."],
              ["Single active consumer", "Only one consumer of a queue or partition receives messages; the others wait."],
              ["Stream", "An append-only log that consumers read without removing messages."],
              ["Super stream", "A partitioned stream: several streams behind one exchange."],
              ["TTL", "Time to live: how long a message may wait before it expires."],
            ],
          },
        ],
      },
    ],
  },
];
