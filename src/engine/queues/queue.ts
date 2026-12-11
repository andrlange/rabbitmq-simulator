import type { Arguments, Message } from "../model";

export type OverflowMode = "drop-head" | "reject-publish" | "reject-publish-dlx";
export type MessageQueueType = "classic" | "quorum";
export type DeadLetterStrategy = "at-most-once" | "at-least-once";
export type DelayedRetryType = "all" | "failed" | "returned";

export interface QueueDef {
  name: string;
  durable: boolean;
  exclusive: boolean;
  autoDelete: boolean;
  arguments: Arguments;
}

export interface QueuedMessage {
  message: Message;
  enqueuedAt: number;
  /** Absolute expiry time (virtual ms) or null if the message never expires. */
  expiresAt: number | null;
  redelivered: boolean;
  /** Priority level inside the queue (not the raw AMQP priority). */
  priority: number;
  /** Quorum queues: failed delivery attempts (x-delivery-count). */
  deliveryCount: number;
  /** Quorum queues since 4.3: how often the message was handed out and came back (x-acquired-count). */
  acquiredCount: number;
  /** Not deliverable before this time (delayed messages, delayed retries), or null. */
  availableAt: number | null;
}

/**
 * How a queue orders messages by AMQP priority.
 * - strict: one FIFO per level, highest level first (classic x-max-priority; quorum 4.3+ with 32 levels)
 * - two-level: quorum queues 4.0–4.2: priority > 4 is "high", the rest "normal";
 *   when both have messages, two high ones are delivered per normal one.
 * https://www.rabbitmq.com/docs/quorum-queues#priorities
 */
export type PriorityModel =
  | { kind: "strict"; max: number; missing: number }
  | { kind: "two-level" };

/** Effective settings of a queue, resolved once at declare time. */
export interface QueueSettings {
  type: MessageQueueType;
  maxLength: number | null;
  maxLengthBytes: number | null;
  overflow: OverflowMode;
  messageTtl: number | null;
  deadLetterExchange: string | null;
  deadLetterRoutingKey: string | null;
  priority: PriorityModel;
  /** Where nack/reject with requeue puts the message back. */
  requeue: "front" | "back";
  /** Quorum queues: returns after which a message is dead-lettered (or dropped); null = unlimited. */
  deliveryLimit: number | null;
  deadLetterStrategy: DeadLetterStrategy;
  singleActiveConsumer: boolean;
  /** Quorum queues 4.3+: back-off for returned messages. */
  delayedRetry: { type: DelayedRetryType; min: number; max: number } | null;
  /** Consumer timeout in ms, or null when the queue does not evaluate one. */
  consumerTimeout: number | null;
  /** Quorum queues 4.4+: x-opt-delivery-time holds a message until that time. */
  delayedMessages: boolean;
}

export interface PendingDeadLetter {
  qm: QueuedMessage;
  reason: "rejected" | "expired" | "maxlen" | "delivery_limit";
}

/**
 * Messages of one classic or quorum queue that are not with a consumer: ready ones
 * (one FIFO per priority level), delayed ones (not yet deliverable) and, for
 * at-least-once dead lettering, dead letters waiting for their target.
 */
export class MessageQueue {
  private readonly levels: QueuedMessage[][];
  private readonly delayed: QueuedMessage[] = [];
  /** Deferred messages (quorum 4.4): token → message, and back. They wait in `delayed` until their deadline. */
  private readonly deferredByToken = new Map<string, QueuedMessage>();
  private readonly tokenOf = new Map<QueuedMessage, string>();
  /** Tokens whose deadline passed without a claim since the last call of takeExpiredDeferrals. */
  private expiredDeferrals: Array<{ token: string; qm: QueuedMessage }> = [];
  readonly pendingDeadLetters: PendingDeadLetter[] = [];
  private bytes = 0;
  private ready = 0;
  /** two-level model: high-priority messages delivered since the last normal one. */
  private highStreak = 0;

  constructor(
    readonly def: QueueDef,
    readonly settings: QueueSettings,
  ) {
    const p = settings.priority;
    this.levels = Array.from({ length: p.kind === "strict" ? p.max + 1 : 2 }, () => []);
  }

  get name(): string {
    return this.def.name;
  }

  get type(): MessageQueueType {
    return this.settings.type;
  }

  /** Messages a consumer could get right now. */
  get readyCount(): number {
    return this.ready;
  }

  get delayedCount(): number {
    return this.delayed.length;
  }

  /** Bytes of all messages held by the queue (ready, delayed, pending dead letters). */
  get readyBytes(): number {
    return this.bytes;
  }

  /** Everything that counts toward length limits. */
  get totalCount(): number {
    return this.ready + this.delayed.length + this.pendingDeadLetters.length;
  }

  /** Priority level for a message with the given AMQP priority property. */
  levelFor(priority: number | undefined): number {
    const p = this.settings.priority;
    if (p.kind === "two-level") return Math.trunc(priority ?? 4) > 4 ? 1 : 0;
    if (p.max === 0) return 0;
    return Math.min(Math.max(Math.trunc(priority ?? p.missing), 0), p.max);
  }

  push(qm: QueuedMessage): void {
    this.bytes += qm.message.bodySize;
    if (qm.availableAt !== null) {
      this.insertDelayed(qm);
      return;
    }
    this.levels[qm.priority]!.push(qm);
    this.ready++;
  }

  /** Puts a returned message back, at the head (classic) or the tail (quorum 3.10+) of its level. */
  requeue(qm: QueuedMessage): void {
    if (qm.availableAt !== null || this.settings.requeue === "back") {
      this.push(qm);
      return;
    }
    this.levels[qm.priority]!.unshift(qm);
    this.ready++;
    this.bytes += qm.message.bodySize;
  }

  /** Moves delayed messages whose time has come into the ready FIFOs. */
  promoteDue(now: number): void {
    while (this.delayed.length > 0 && (this.delayed[0]!.availableAt ?? 0) <= now) {
      const qm = this.delayed.shift()!;
      qm.availableAt = null;
      this.levels[qm.priority]!.push(qm);
      this.ready++;
      const token = this.tokenOf.get(qm);
      if (token !== undefined) {
        this.forget(qm, token);
        this.expiredDeferrals.push({ token, qm });
      }
    }
  }

  /**
   * Defers a message under a token until `until`: no consumer gets it unless it claims the
   * token; at the deadline it becomes available to all consumers again.
   * https://www.rabbitmq.com/docs/quorum-queues#deferred-messages
   */
  defer(qm: QueuedMessage, token: string, until: number): void {
    const old = this.deferredByToken.get(token);
    if (old !== undefined) this.tokenOf.delete(old);
    qm.availableAt = until;
    this.push(qm);
    this.deferredByToken.set(token, qm);
    this.tokenOf.set(qm, token);
  }

  /** Claims a deferred message: it goes ahead of the ready backlog. Null if the token is unknown. */
  claim(token: string): QueuedMessage | null {
    const qm = this.deferredByToken.get(token);
    if (qm === undefined) return null;
    this.forget(qm, token);
    const i = this.delayed.indexOf(qm);
    if (i < 0) return null;
    this.delayed.splice(i, 1);
    qm.availableAt = null;
    this.levels[qm.priority]!.unshift(qm);
    this.ready++;
    return qm;
  }

  get deferredCount(): number {
    return this.deferredByToken.size;
  }

  takeExpiredDeferrals(): Array<{ token: string; qm: QueuedMessage }> {
    return this.expiredDeferrals.splice(0);
  }

  private forget(qm: QueuedMessage, token: string): void {
    this.deferredByToken.delete(token);
    this.tokenOf.delete(qm);
  }

  /** Next moment a delayed message becomes deliverable. */
  nextAvailable(): number | null {
    return this.delayed[0]?.availableAt ?? null;
  }

  peek(): QueuedMessage | undefined {
    const level = this.pickLevel();
    return level === null ? undefined : this.levels[level]![0];
  }

  shift(): QueuedMessage | undefined {
    const level = this.pickLevel();
    if (level === null) return undefined;
    if (this.settings.priority.kind === "two-level") this.highStreak = level === 1 ? this.highStreak + 1 : 0;
    return this.take(this.levels[level]!);
  }

  private pickLevel(): number | null {
    if (this.settings.priority.kind === "two-level") {
      const high = this.levels[1]!.length > 0;
      const normal = this.levels[0]!.length > 0;
      if (high && (!normal || this.highStreak < 2)) return 1;
      if (normal) return 0;
      return null;
    }
    for (let i = this.levels.length - 1; i >= 0; i--) if (this.levels[i]!.length > 0) return i;
    return null;
  }

  /**
   * Removes expired messages that sit at the head of a level. Messages only expire
   * when they reach the head of their level, so an expired message behind a live
   * one stays until it gets there.
   */
  takeExpiredHeads(isExpired: (qm: QueuedMessage) => boolean): QueuedMessage[] {
    const out: QueuedMessage[] = [];
    for (const level of this.levels) {
      while (level.length > 0 && isExpired(level[0]!)) out.push(this.take(level));
    }
    return out;
  }

  /** Earliest expiry among level heads (the next moment something can expire). */
  nextExpiry(): number | null {
    let min: number | null = null;
    for (const level of this.levels) {
      const t = level[0]?.expiresAt ?? null;
      if (t !== null && (min === null || t < min)) min = t;
    }
    return min;
  }

  /** Ready messages in delivery order (strict models) or level order, then delayed ones; at most `limit`. */
  list(limit: number): QueuedMessage[] {
    const out: QueuedMessage[] = [];
    for (let i = this.levels.length - 1; i >= 0 && out.length < limit; i--) {
      for (const qm of this.levels[i]!) {
        if (out.length >= limit) break;
        out.push(qm);
      }
    }
    for (const qm of this.delayed) {
      if (out.length >= limit) break;
      out.push(qm);
    }
    return out;
  }

  /** Every message the queue holds: ready, delayed and pending dead letters. */
  all(): QueuedMessage[] {
    return [...this.list(Infinity), ...this.pendingDeadLetters.map((p) => p.qm)];
  }

  /** Removes every ready or delayed message that matches (node failure, lost mirror data). */
  removeWhere(match: (qm: QueuedMessage) => boolean): QueuedMessage[] {
    const out: QueuedMessage[] = [];
    for (const level of this.levels) {
      const keep = level.filter((qm) => !match(qm));
      for (const qm of level) if (match(qm)) out.push(qm);
      this.ready -= level.length - keep.length;
      level.splice(0, level.length, ...keep);
    }
    const delayedKeep = this.delayed.filter((qm) => !match(qm));
    for (const qm of this.delayed) if (match(qm)) out.push(qm);
    this.delayed.splice(0, this.delayed.length, ...delayedKeep);
    for (const qm of out) this.bytes -= qm.message.bodySize;
    return out;
  }

  purge(): QueuedMessage[] {
    const all = [...this.levels.flatMap((l) => l.splice(0)), ...this.delayed.splice(0)];
    this.ready = 0;
    this.bytes = this.pendingDeadLetters.reduce((sum, p) => sum + p.qm.message.bodySize, 0);
    return all;
  }

  addPendingDeadLetter(p: PendingDeadLetter): void {
    this.pendingDeadLetters.push(p);
    this.bytes += p.qm.message.bodySize;
  }

  takePendingDeadLetters(): PendingDeadLetter[] {
    const all = this.pendingDeadLetters.splice(0);
    for (const p of all) this.bytes -= p.qm.message.bodySize;
    return all;
  }

  isOverLimit(): boolean {
    const { maxLength, maxLengthBytes } = this.settings;
    return (maxLength !== null && this.totalCount > maxLength) || (maxLengthBytes !== null && this.bytes > maxLengthBytes);
  }

  wouldExceed(bodySize: number): boolean {
    const { maxLength, maxLengthBytes } = this.settings;
    return (
      (maxLength !== null && this.totalCount + 1 > maxLength) ||
      (maxLengthBytes !== null && this.bytes + bodySize > maxLengthBytes)
    );
  }

  private insertDelayed(qm: QueuedMessage): void {
    const at = qm.availableAt ?? 0;
    let i = this.delayed.length;
    while (i > 0 && (this.delayed[i - 1]!.availableAt ?? 0) > at) i--;
    this.delayed.splice(i, 0, qm);
  }

  private take(level: QueuedMessage[]): QueuedMessage {
    const qm = level.shift()!;
    this.ready--;
    this.bytes -= qm.message.bodySize;
    return qm;
  }
}
