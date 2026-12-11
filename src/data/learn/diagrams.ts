/**
 * Diagrams for the learning path ("Leitbilder"). Geometry and labels are language neutral:
 * labels are component kinds and real values (names, routing keys), which stay English.
 * Captions, text versions and layer names come from the localized chapter content.
 */

export type DiagramNodeKind = "producer" | "consumer" | "exchange" | "queue" | "quorum" | "stream" | "broker";

export interface DiagramNode {
  id: string;
  kind: DiagramNodeKind;
  /** Centre of the shape (broker boxes: top-left corner). */
  x: number;
  y: number;
  label: string;
  /** Second line in monospace: a real value such as a queue name or an offset. */
  sub?: string;
  /** Broker boxes only. */
  w?: number;
  h?: number;
  /** Shown only while this layer is switched on. */
  layer?: string;
  /** Shown only while this layer is switched off (the layer replaces it). */
  unless?: string;
  /** "leader" draws a filled marker, "down" greys the node out. */
  mark?: "leader" | "down";
}

export interface DiagramEdge {
  from: string;
  to: string;
  /** A real value (routing key, method name); rendered in monospace. */
  label?: string;
  dashed?: boolean;
  /** Capsule animation: hops with the same number move together, in ascending order. */
  flow?: number;
  /** Bends the line sideways (px) so return paths do not overlap the forward path. */
  bend?: number;
  layer?: string;
  unless?: string;
}

export interface Diagram {
  w: number;
  h: number;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  /** Layer ids in display order; the names come from the content block. */
  layers?: string[];
}

export const DIAGRAMS: Record<string, Diagram> = {
  path: {
    w: 760, h: 150,
    nodes: [
      { id: "p", kind: "producer", x: 80, y: 75, label: "Producer", sub: "checkout" },
      { id: "x", kind: "exchange", x: 280, y: 75, label: "Exchange", sub: "orders" },
      { id: "q", kind: "queue", x: 480, y: 75, label: "Queue", sub: "billing" },
      { id: "c", kind: "consumer", x: 680, y: 75, label: "Consumer", sub: "invoice-worker" },
    ],
    edges: [
      { from: "p", to: "x", label: "publish", flow: 1 },
      { from: "x", to: "q", label: "order.created", flow: 2 },
      { from: "q", to: "c", label: "deliver", flow: 3 },
    ],
  },
  direct: {
    w: 760, h: 230,
    nodes: [
      { id: "p", kind: "producer", x: 80, y: 115, label: "Producer", sub: "logger" },
      { id: "x", kind: "exchange", x: 300, y: 115, label: "direct", sub: "logs" },
      { id: "q1", kind: "queue", x: 540, y: 50, label: "Queue", sub: "errors" },
      { id: "q2", kind: "queue", x: 540, y: 180, label: "Queue", sub: "all-logs" },
    ],
    edges: [
      { from: "p", to: "x", label: "error", flow: 1 },
      { from: "x", to: "q1", label: "error", flow: 2 },
      { from: "x", to: "q2", label: "error | info", flow: 2 },
    ],
  },
  fanout: {
    w: 760, h: 260,
    nodes: [
      { id: "p", kind: "producer", x: 80, y: 130, label: "Producer", sub: "prices" },
      { id: "x", kind: "exchange", x: 300, y: 130, label: "fanout", sub: "ticks" },
      { id: "q1", kind: "queue", x: 540, y: 45, label: "Queue", sub: "dashboard" },
      { id: "q2", kind: "queue", x: 540, y: 130, label: "Queue", sub: "archive" },
      { id: "q3", kind: "queue", x: 540, y: 215, label: "Queue", sub: "alerts" },
    ],
    edges: [
      { from: "p", to: "x", flow: 1 },
      { from: "x", to: "q1", flow: 2 },
      { from: "x", to: "q2", flow: 2 },
      { from: "x", to: "q3", flow: 2 },
    ],
  },
  topic: {
    w: 760, h: 260,
    nodes: [
      { id: "p", kind: "producer", x: 80, y: 130, label: "Producer", sub: "shop" },
      { id: "x", kind: "exchange", x: 300, y: 130, label: "topic", sub: "events" },
      { id: "q1", kind: "queue", x: 560, y: 45, label: "Queue", sub: "eu-orders" },
      { id: "q2", kind: "queue", x: 560, y: 130, label: "Queue", sub: "all-orders" },
      { id: "q3", kind: "queue", x: 560, y: 215, label: "Queue", sub: "audit" },
    ],
    edges: [
      { from: "p", to: "x", label: "eu.order.created", flow: 1 },
      { from: "x", to: "q1", label: "eu.order.*", flow: 2 },
      { from: "x", to: "q2", label: "*.order.*", flow: 2 },
      { from: "x", to: "q3", label: "#", flow: 2 },
    ],
  },
  alternate: {
    w: 760, h: 240,
    layers: ["ae"],
    nodes: [
      { id: "p", kind: "producer", x: 80, y: 70, label: "Producer", sub: "payments" },
      { id: "x", kind: "exchange", x: 300, y: 70, label: "direct", sub: "payments" },
      { id: "q", kind: "queue", x: 560, y: 70, label: "Queue", sub: "card" },
      { id: "ae", kind: "exchange", x: 300, y: 185, label: "fanout", sub: "unrouted", layer: "ae" },
      { id: "qu", kind: "queue", x: 560, y: 185, label: "Queue", sub: "unrouted", layer: "ae" },
    ],
    edges: [
      { from: "p", to: "x", label: "refund", flow: 1 },
      { from: "x", to: "q", label: "card" },
      { from: "x", to: "ae", label: "alternate-exchange", dashed: true, flow: 2, layer: "ae" },
      { from: "ae", to: "qu", flow: 3, layer: "ae" },
    ],
  },
  ack: {
    w: 760, h: 210,
    layers: ["nack"],
    nodes: [
      { id: "q", kind: "queue", x: 200, y: 105, label: "Queue", sub: "tasks" },
      { id: "c", kind: "consumer", x: 560, y: 105, label: "Consumer", sub: "prefetch 2" },
    ],
    edges: [
      { from: "q", to: "c", label: "deliver", flow: 1, bend: -40 },
      { from: "c", to: "q", label: "ack", dashed: true, flow: 2, bend: -40 },
      { from: "c", to: "q", label: "nack requeue", dashed: true, bend: 0, layer: "nack" },
    ],
  },
  confirms: {
    w: 760, h: 200,
    layers: ["confirm"],
    nodes: [
      { id: "p", kind: "producer", x: 90, y: 100, label: "Producer", sub: "confirm mode" },
      { id: "x", kind: "exchange", x: 330, y: 100, label: "Exchange", sub: "orders" },
      { id: "q", kind: "quorum", x: 580, y: 100, label: "Quorum queue", sub: "orders" },
    ],
    edges: [
      { from: "p", to: "x", label: "publish", flow: 1, bend: -30 },
      { from: "x", to: "q", flow: 2 },
      { from: "x", to: "p", label: "basic.ack", dashed: true, flow: 3, bend: -30, layer: "confirm" },
    ],
  },
  dlx: {
    w: 760, h: 320,
    layers: ["dead-letter", "retry"],
    nodes: [
      { id: "x", kind: "exchange", x: 90, y: 150, label: "direct", sub: "work" },
      { id: "q", kind: "queue", x: 320, y: 70, label: "Queue", sub: "work" },
      { id: "c", kind: "consumer", x: 600, y: 70, label: "Consumer", sub: "worker" },
      { id: "dx", kind: "exchange", x: 320, y: 200, label: "fanout", sub: "work.dlx", layer: "dead-letter" },
      { id: "rq", kind: "queue", x: 600, y: 200, label: "Queue", sub: "work.retry", layer: "dead-letter" },
    ],
    edges: [
      { from: "x", to: "q", label: "job", flow: 1 },
      { from: "q", to: "c", label: "deliver", flow: 2 },
      { from: "q", to: "dx", label: "rejected", dashed: true, flow: 3, layer: "dead-letter" },
      { from: "dx", to: "rq", flow: 4, layer: "dead-letter" },
      { from: "rq", to: "x", label: "expired after TTL", dashed: true, flow: 5, bend: -100, layer: "retry" },
    ],
  },
  quorum: {
    w: 760, h: 300,
    layers: ["replication"],
    nodes: [
      { id: "b1", kind: "broker", x: 20, y: 20, w: 230, h: 120, label: "rabbit@node-1" },
      { id: "b2", kind: "broker", x: 510, y: 20, w: 230, h: 120, label: "rabbit@node-2" },
      { id: "b3", kind: "broker", x: 265, y: 165, w: 230, h: 120, label: "rabbit@node-3" },
      { id: "l", kind: "quorum", x: 135, y: 90, label: "Leader", sub: "orders", mark: "leader" },
      { id: "f1", kind: "quorum", x: 625, y: 90, label: "Follower", sub: "orders" },
      { id: "f2", kind: "quorum", x: 380, y: 235, label: "Follower", sub: "orders" },
    ],
    edges: [
      { from: "l", to: "f1", label: "append", flow: 1, layer: "replication" },
      { from: "l", to: "f2", label: "append", flow: 1, layer: "replication" },
    ],
  },
  stream: {
    w: 760, h: 240,
    nodes: [
      { id: "p", kind: "producer", x: 80, y: 120, label: "Producer", sub: "clicks" },
      { id: "s", kind: "stream", x: 350, y: 120, label: "Stream", sub: "clickstream" },
      { id: "c1", kind: "consumer", x: 640, y: 50, label: "Consumer", sub: "offset first" },
      { id: "c2", kind: "consumer", x: 640, y: 190, label: "Consumer", sub: "offset next" },
    ],
    edges: [
      { from: "p", to: "s", label: "append", flow: 1 },
      { from: "s", to: "c1", label: "read 0…", flow: 2 },
      { from: "s", to: "c2", label: "read new", flow: 2 },
    ],
  },
  superstream: {
    w: 760, h: 300,
    nodes: [
      { id: "p", kind: "producer", x: 70, y: 150, label: "Producer", sub: "hash(customer)" },
      { id: "x", kind: "exchange", x: 230, y: 150, label: "Super stream", sub: "invoices" },
      { id: "s0", kind: "stream", x: 450, y: 55, label: "Partition", sub: "invoices-0" },
      { id: "s1", kind: "stream", x: 450, y: 150, label: "Partition", sub: "invoices-1" },
      { id: "s2", kind: "stream", x: 450, y: 245, label: "Partition", sub: "invoices-2" },
      { id: "c1", kind: "consumer", x: 680, y: 100, label: "Consumer", sub: "billing #1" },
      { id: "c2", kind: "consumer", x: 680, y: 210, label: "Consumer", sub: "billing #2" },
    ],
    edges: [
      { from: "p", to: "x", flow: 1 },
      { from: "x", to: "s0", label: "0", flow: 2 },
      { from: "x", to: "s1", label: "1" },
      { from: "x", to: "s2", label: "2" },
      { from: "s0", to: "c1", flow: 3 },
      { from: "s1", to: "c2" },
      { from: "s2", to: "c1" },
    ],
  },
  cluster: {
    w: 760, h: 300,
    layers: ["failure"],
    nodes: [
      { id: "b1", kind: "broker", x: 20, y: 20, w: 230, h: 120, label: "rabbit@node-1" },
      { id: "b2", kind: "broker", x: 510, y: 20, w: 230, h: 120, label: "rabbit@node-2" },
      { id: "b3", kind: "broker", x: 265, y: 165, w: 230, h: 120, label: "rabbit@node-3" },
      { id: "l", kind: "quorum", x: 135, y: 90, label: "Leader", sub: "orders", mark: "leader", unless: "failure" },
      { id: "f1", kind: "quorum", x: 625, y: 90, label: "Follower", sub: "orders", unless: "failure" },
      { id: "f2", kind: "quorum", x: 380, y: 235, label: "Follower", sub: "orders" },
      { id: "l2", kind: "quorum", x: 625, y: 90, label: "Leader", sub: "orders", mark: "leader", layer: "failure" },
      { id: "d", kind: "quorum", x: 135, y: 90, label: "Down", sub: "orders", mark: "down", layer: "failure" },
    ],
    edges: [
      { from: "l", to: "f1", label: "heartbeat", dashed: true, unless: "failure" },
      { from: "l", to: "f2", label: "heartbeat", dashed: true, unless: "failure" },
      { from: "f2", to: "l2", label: "vote", dashed: true, layer: "failure", flow: 1 },
      { from: "l2", to: "f2", label: "append", layer: "failure", flow: 2, bend: 30 },
    ],
  },
};
