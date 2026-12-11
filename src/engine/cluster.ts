/**
 * Cluster model: nodes that run, stop or pause, network partitions, queue placement and
 * leader election. Pure and deterministic; the simulation asks it which queues a client can
 * reach and applies its decisions to the broker.
 *
 * - Quorum queues and streams are Raft groups: a leader needs a majority of members in its
 *   partition; otherwise a new leader is elected on the majority side (new term), and without
 *   a majority the queue is unavailable. https://www.rabbitmq.com/docs/quorum-queues#availability
 * - Classic queues live on one node. https://www.rabbitmq.com/docs/clustering#replication
 * - Classic mirrored queues (≤3.13) promote the oldest mirror; an unsynchronised mirror loses
 *   the messages it never received. https://www.rabbitmq.com/docs/3.13/ha#unsynchronised-mirrors
 * - Partition handling (Mnesia): pause_minority pauses nodes that see half the cluster or less;
 *   autoheal restarts the losing side on heal. https://www.rabbitmq.com/docs/partitions
 */
import type { ClusterSpec, LeaderLocator, Mirroring, NodeSpec, PartitionHandling } from "./scenario";

export type ReplicaKind = "classic" | "mirrored" | "quorum" | "stream";
export type NodeState = "up" | "down" | "paused";
export type MemberRole = "leader" | "follower" | "unsynced" | "down" | "unreachable";

export interface PlacementRequest {
  queue: string;
  kind: ReplicaKind;
  /** Node the client declared it on (client-local), or null for the first node. */
  node: string | null;
  locator: LeaderLocator;
  replicas: number | null;
  azPlacement: boolean;
  mirroring: Mirroring | null;
}

export interface ReplicaSet {
  queue: string;
  kind: ReplicaKind;
  members: string[];
  leader: string | null;
  term: number;
  /** Time at which a pending election completes, or null. */
  electionAt: number | null;
  /** Mirrored queues: mirrors that missed messages, with the first message id they hold. */
  unsynced: Map<string, number>;
  mirroring: Mirroring | null;
}

export type ClusterChange =
  | { type: "node"; node: string; state: NodeState; cause: "operator" | "pause_minority" | "autoheal" }
  | { type: "partition"; groups: string[][] }
  | { type: "leader-lost"; queue: string; leader: string; term: number }
  | { type: "leader-elected"; queue: string; leader: string; term: number }
  | { type: "quorum-lost"; queue: string; available: number; needed: number }
  | { type: "mirror-promoted"; queue: string; leader: string; synced: boolean; lostBefore: number | null }
  | { type: "mirror-added"; queue: string; node: string; synced: boolean }
  | { type: "member-added"; queue: string; node: string }
  | { type: "member-removed"; queue: string; node: string }
  | { type: "restart"; node: string };

/** Election timeout of the model (Raft and stream coordinator), in ms. */
export const ELECTION_MS = 1500;

export class Cluster {
  readonly nodes: readonly NodeSpec[];
  private readonly running = new Map<string, boolean>();
  private readonly paused = new Set<string>();
  /** Partition group of each node; all 0 when the network is whole. */
  private readonly group = new Map<string, number>();
  private nextGroup = 1;
  private readonly sets = new Map<string, ReplicaSet>();
  /** Raft groups currently without a majority (reported once per outage). */
  private readonly quorumLost = new Set<string>();
  readonly handling: PartitionHandling | null;
  private changes: ClusterChange[] = [];

  constructor(spec: ClusterSpec, handling: PartitionHandling | null) {
    this.nodes = spec.nodes;
    this.handling = handling;
    for (const n of spec.nodes) {
      this.running.set(n.id, true);
      this.group.set(n.id, 0);
    }
  }

  get size(): number {
    return this.nodes.length;
  }

  /** Changes since the last call (for the trace). */
  drain(): ClusterChange[] {
    const c = this.changes;
    this.changes = [];
    return c;
  }

  state(node: string): NodeState {
    if (this.running.get(node) !== true) return "down";
    return this.paused.has(node) ? "paused" : "up";
  }

  isUp(node: string): boolean {
    return this.state(node) === "up";
  }

  connected(a: string, b: string): boolean {
    return this.isUp(a) && this.isUp(b) && this.group.get(a) === this.group.get(b);
  }

  /** Partition groups of the running nodes, largest first; one group when the network is whole. */
  groups(): string[][] {
    const by = new Map<number, string[]>();
    for (const n of this.nodes) {
      const g = this.group.get(n.id) ?? 0;
      by.set(g, [...(by.get(g) ?? []), n.id]);
    }
    return [...by.values()];
  }

  replicaSet(queue: string): ReplicaSet | undefined {
    return this.sets.get(queue);
  }

  replicaSets(): ReplicaSet[] {
    return [...this.sets.values()];
  }

  // ---------------------------------------------------------------- placement

  /**
   * Chooses members and the leader. client-local puts the leader on the declaring node,
   * balanced on the node with the fewest leaders. Members follow in node order, or spread
   * over availability zones first with AZ placement (4.4).
   * https://www.rabbitmq.com/docs/quorum-queues#leader-placement
   */
  place(r: PlacementRequest): ReplicaSet {
    const ids = this.nodes.map((n) => n.id);
    const leaders = new Map<string, number>(ids.map((id) => [id, 0]));
    for (const s of this.sets.values()) if (s.leader !== null) leaders.set(s.leader, (leaders.get(s.leader) ?? 0) + 1);
    const declared = r.node !== null && ids.includes(r.node) ? r.node : (ids[0] ?? "");
    const leader = r.locator === "balanced"
      ? ids.reduce((best, id) => ((leaders.get(id) ?? 0) < (leaders.get(best) ?? 0) ? id : best), declared)
      : declared;
    let count = 1;
    if (r.kind === "quorum") count = r.replicas ?? Math.min(3, ids.length);
    else if (r.kind === "stream") count = r.replicas ?? ids.length;
    else if (r.kind === "mirrored" && r.mirroring) count = r.mirroring.mode === "all" ? ids.length : r.mirroring.count;
    count = Math.max(1, Math.min(count, ids.length));
    const rest = this.ordered(ids.filter((id) => id !== leader), leader, r.azPlacement);
    const members = [leader, ...rest].slice(0, count);
    const set: ReplicaSet = {
      queue: r.queue, kind: r.kind, members, leader, term: 1, electionAt: null, unsynced: new Map(), mirroring: r.mirroring,
    };
    this.sets.set(r.queue, set);
    return set;
  }

  /** Remaining nodes after the leader: plain node order (rotated after the leader) or AZ-spread. */
  private ordered(others: string[], leader: string, az: boolean): string[] {
    const ids = this.nodes.map((n) => n.id);
    const start = ids.indexOf(leader);
    const rotated = [...others].toSorted((a, b) => ((ids.indexOf(a) - start + ids.length) % ids.length) - ((ids.indexOf(b) - start + ids.length) % ids.length));
    if (!az) return rotated;
    const azOf = (id: string): string => this.nodes.find((n) => n.id === id)?.az ?? id;
    const zones = new Map<string, string[]>();
    for (const id of rotated) zones.set(azOf(id), [...(zones.get(azOf(id)) ?? []), id]);
    // Zones other than the leader's come first; then take one node per zone in turn.
    const order = [...zones.keys()].toSorted((a, b) => Number(a === azOf(leader)) - Number(b === azOf(leader)));
    const out: string[] = [];
    while (out.length < rotated.length) {
      for (const z of order) {
        const id = zones.get(z)?.shift();
        if (id !== undefined) out.push(id);
      }
    }
    return out;
  }

  // ------------------------------------------------------------ availability

  private majority(set: ReplicaSet): number {
    return Math.floor(set.members.length / 2) + 1;
  }

  /** Members that are up and in the same partition as `node`. */
  private reachableMembers(set: ReplicaSet, node: string): string[] {
    return set.members.filter((m) => this.connected(node, m));
  }

  /** Can the queue accept messages at all (some client somewhere)? */
  writable(queue: string): boolean {
    const set = this.sets.get(queue);
    if (!set) return true;
    if (set.leader === null || !this.isUp(set.leader)) return false;
    if (set.kind === "quorum" || set.kind === "stream") return this.reachableMembers(set, set.leader).length >= this.majority(set);
    return true;
  }

  /** Can a client connected to `node` publish to the queue? */
  canWrite(queue: string, node: string): boolean {
    const set = this.sets.get(queue);
    if (!set) return this.isUp(node);
    return this.writable(queue) && set.leader !== null && this.connected(node, set.leader);
  }

  /**
   * Can a client connected to `node` consume? Queues deliver from the leader; stream readers
   * can read from any reachable replica.
   */
  canRead(queue: string, node: string): boolean {
    const set = this.sets.get(queue);
    if (!set) return this.isUp(node);
    if (set.kind === "stream") return set.members.some((m) => this.connected(node, m));
    return this.writable(queue) && set.leader !== null && this.connected(node, set.leader);
  }

  /** Does the queue deliver at all? */
  readable(queue: string): boolean {
    const set = this.sets.get(queue);
    if (!set) return true;
    if (set.kind === "stream") return set.members.some((m) => this.isUp(m));
    return this.writable(queue);
  }

  // ---------------------------------------------------------- node control

  stop(node: string): void {
    if (this.running.get(node) !== true) return;
    this.running.set(node, false);
    this.paused.delete(node);
    this.changes.push({ type: "node", node, state: "down", cause: "operator" });
  }

  start(node: string): void {
    if (this.running.get(node) !== false) return;
    this.running.set(node, true);
    this.changes.push({ type: "node", node, state: this.paused.has(node) ? "paused" : "up", cause: "operator" });
  }

  /** Cuts the node off from all others (it forms its own partition). */
  isolate(node: string): void {
    if (!this.group.has(node)) return;
    const alone = this.nodes.every((n) => n.id === node || this.group.get(n.id) !== this.group.get(node));
    if (alone) return;
    this.group.set(node, this.nextGroup++);
    this.changes.push({ type: "partition", groups: this.groups() });
  }

  /** Repairs the network. With autoheal the nodes outside the winning partition restart. */
  heal(clientsOn: (node: string) => number): void {
    const groups = this.groups();
    if (groups.length <= 1) return;
    if (this.handling === "autoheal") {
      // The partition with the most client connections wins (ties: the larger, then the first).
      const score = (g: string[]): number => g.reduce((n, id) => n + clientsOn(id), 0);
      const winner = groups.toSorted((a, b) => score(b) - score(a) || b.length - a.length)[0] ?? [];
      for (const g of groups) {
        if (g === winner) continue;
        for (const id of g) if (this.running.get(id) === true) this.changes.push({ type: "restart", node: id });
      }
    }
    for (const n of this.nodes) this.group.set(n.id, 0);
    this.changes.push({ type: "partition", groups: this.groups() });
  }

  /**
   * Re-evaluates paused nodes and leaders after a change. Elections that are due at `now`
   * complete; new ones are scheduled ELECTION_MS later. Returns the next election time.
   */
  settle(now: number): number | null {
    this.applyPauseMinority();
    let next: number | null = null;
    for (const set of this.sets.values()) {
      const t = set.kind === "classic" ? null : set.kind === "mirrored" ? this.settleMirrored(set) : this.settleRaft(set, now);
      if (t !== null && (next === null || t < next)) next = t;
    }
    return next;
  }

  private applyPauseMinority(): void {
    if (this.handling !== "pause_minority") {
      for (const id of this.paused) {
        if (this.running.get(id) === true) this.changes.push({ type: "node", node: id, state: "up", cause: "pause_minority" });
      }
      this.paused.clear();
      return;
    }
    const total = this.nodes.length;
    for (const n of this.nodes) {
      if (this.running.get(n.id) !== true) continue;
      const g = this.group.get(n.id);
      const visible = this.nodes.filter((m) => this.running.get(m.id) === true && this.group.get(m.id) === g).length;
      const minority = visible * 2 <= total;
      if (minority && !this.paused.has(n.id)) {
        this.paused.add(n.id);
        this.changes.push({ type: "node", node: n.id, state: "paused", cause: "pause_minority" });
      } else if (!minority && this.paused.has(n.id)) {
        this.paused.delete(n.id);
        this.changes.push({ type: "node", node: n.id, state: "up", cause: "pause_minority" });
      }
    }
  }

  private settleRaft(set: ReplicaSet, now: number): number | null {
    const need = this.majority(set);
    if (set.leader !== null) {
      const ok = this.isUp(set.leader) && this.reachableMembers(set, set.leader).length >= need;
      if (ok) {
        set.electionAt = null;
        return null;
      }
      this.changes.push({ type: "leader-lost", queue: set.queue, leader: set.leader, term: set.term });
      set.leader = null;
    }
    // A partition with a majority of the members can elect a leader.
    const candidates = set.members.filter((m) => this.isUp(m));
    const side = candidates.map((m) => this.reachableMembers(set, m)).find((r) => r.length >= need);
    if (!side) {
      if (!this.quorumLost.has(set.queue)) {
        this.changes.push({ type: "quorum-lost", queue: set.queue, available: Math.max(0, ...candidates.map((m) => this.reachableMembers(set, m).length)), needed: need });
        this.quorumLost.add(set.queue);
      }
      set.electionAt = null;
      return null;
    }
    this.quorumLost.delete(set.queue);
    if (set.electionAt === null) {
      set.electionAt = now + ELECTION_MS;
      return set.electionAt;
    }
    if (now < set.electionAt) return set.electionAt;
    // Deterministic winner: the first reachable member in member order.
    const leader = set.members.find((m) => side.includes(m)) ?? side[0] ?? null;
    if (leader === null) return null;
    set.leader = leader;
    set.term++;
    set.electionAt = null;
    this.changes.push({ type: "leader-elected", queue: set.queue, leader, term: set.term });
    return null;
  }

  /**
   * Mirrored queues: when the master's node is gone, the oldest running mirror is promoted
   * (ha-promote-on-failure "always"). A restarted node rejoins as a mirror; with ha-sync-mode
   * manual it is unsynchronised until the old messages are gone.
   */
  private settleMirrored(set: ReplicaSet): null {
    if (set.leader !== null && this.isUp(set.leader)) return null;
    // Members are ordered by age: the oldest running mirror wins.
    const next = set.members.find((m) => m !== set.leader && this.isUp(m));
    if (next === undefined) {
      if (set.leader !== null && !this.isUp(set.leader)) {
        this.changes.push({ type: "leader-lost", queue: set.queue, leader: set.leader, term: set.term });
        set.leader = null;
      }
      return null;
    }
    const lostBefore = set.unsynced.get(next) ?? null;
    set.leader = next;
    set.term++;
    set.unsynced.delete(next);
    this.changes.push({ type: "mirror-promoted", queue: set.queue, leader: next, synced: lostBefore === null, lostBefore });
    return null;
  }

  /** A mirror on a node that comes back starts empty; `firstId` is the next message id it will see. */
  mirrorRejoined(queue: string, node: string, firstId: number, hasMessages: boolean): void {
    const set = this.sets.get(queue);
    if (!set || set.kind !== "mirrored" || !set.members.includes(node) || node === set.leader) return;
    const synced = set.mirroring?.sync === "automatic" || !hasMessages;
    // It is now the youngest mirror: promotion picks the oldest first.
    set.members = [...set.members.filter((m) => m !== node), node];
    if (synced) set.unsynced.delete(node);
    else set.unsynced.set(node, firstId);
    this.changes.push({ type: "mirror-added", queue, node, synced });
  }

  /** The queue no longer holds messages older than `firstId`: unsynchronised mirrors catch up. */
  mirrorsCaughtUp(queue: string, oldestId: number | null): void {
    const set = this.sets.get(queue);
    if (!set) return;
    for (const [node, first] of set.unsynced) if (oldestId === null || oldestId >= first) set.unsynced.delete(node);
  }

  // ------------------------------------------------- membership operations

  /** rabbitmq-queues grow: add a member on `node` to every quorum queue and stream that lacks one. */
  grow(node: string): void {
    for (const set of this.sets.values()) {
      if ((set.kind !== "quorum" && set.kind !== "stream") || set.members.includes(node)) continue;
      set.members.push(node);
      this.changes.push({ type: "member-added", queue: set.queue, node });
    }
  }

  /** rabbitmq-queues shrink: remove the members on `node` (never the last one). */
  shrink(node: string): void {
    for (const set of this.sets.values()) {
      if ((set.kind !== "quorum" && set.kind !== "stream") || !set.members.includes(node) || set.members.length <= 1) continue;
      set.members = set.members.filter((m) => m !== node);
      if (set.leader === node) set.leader = null;
      this.changes.push({ type: "member-removed", queue: set.queue, node });
    }
  }

  /** rabbitmq-queues rebalance: move leaders so every running node leads about as many queues. */
  rebalance(): void {
    const count = new Map<string, number>(this.nodes.map((n) => [n.id, 0]));
    const sets = [...this.sets.values()].filter((s) => s.kind === "quorum" || s.kind === "stream");
    for (const s of sets) if (s.leader !== null) count.set(s.leader, (count.get(s.leader) ?? 0) + 1);
    for (const s of sets) {
      if (s.leader === null) continue;
      const target = s.members
        .filter((m) => this.connected(m, s.leader ?? m))
        .reduce((best, m) => ((count.get(m) ?? 0) < (count.get(best) ?? 0) ? m : best), s.leader);
      if ((count.get(target) ?? 0) + 1 < (count.get(s.leader) ?? 0)) {
        count.set(s.leader, (count.get(s.leader) ?? 0) - 1);
        count.set(target, (count.get(target) ?? 0) + 1);
        s.leader = target;
        s.term++;
        this.changes.push({ type: "leader-elected", queue: s.queue, leader: target, term: s.term });
      }
    }
  }

  /** Role of each member, for views. */
  roles(set: ReplicaSet): Array<{ node: string; role: MemberRole }> {
    return set.members.map((node) => {
      let role: MemberRole;
      if (this.state(node) !== "up") role = "down";
      else if (node === set.leader) role = "leader";
      else if (set.leader !== null && !this.connected(node, set.leader)) role = "unreachable";
      else if (set.unsynced.has(node)) role = "unsynced";
      else role = "follower";
      return { node, role };
    });
  }
}
