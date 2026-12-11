import type { Arguments, Message } from "../model";

export type OverflowMode = "drop-head" | "reject-publish" | "reject-publish-dlx";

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
  priority: number;
}

/** Effective settings of a classic queue, resolved once at declare time. */
export interface ClassicQueueSettings {
  maxLength: number | null;
  maxLengthBytes: number | null;
  overflow: OverflowMode;
  messageTtl: number | null;
  maxPriority: number;
  deadLetterExchange: string | null;
  deadLetterRoutingKey: string | null;
}

/**
 * Ready messages of a classic queue (unacknowledged deliveries live with the
 * consumer). Priority queues keep one FIFO per priority level; the head is the
 * oldest message of the highest non-empty level.
 */
export class ClassicQueue {
  private readonly levels: QueuedMessage[][];
  private bytes = 0;
  private count = 0;

  constructor(
    readonly def: QueueDef,
    readonly settings: ClassicQueueSettings,
  ) {
    this.levels = Array.from({ length: settings.maxPriority + 1 }, () => []);
  }

  get name(): string {
    return this.def.name;
  }

  get readyCount(): number {
    return this.count;
  }

  get readyBytes(): number {
    return this.bytes;
  }

  /** Priority level used for a message with the given AMQP priority property. */
  levelFor(priority: number | undefined): number {
    if (this.settings.maxPriority === 0) return 0;
    const p = Math.trunc(priority ?? 0);
    return Math.min(Math.max(p, 0), this.settings.maxPriority);
  }

  push(qm: QueuedMessage): void {
    this.levels[qm.priority]!.push(qm);
    this.count++;
    this.bytes += qm.message.bodySize;
  }

  /** Requeue: classic queues put the message back at the head of its level. */
  pushFront(qm: QueuedMessage): void {
    this.levels[qm.priority]!.unshift(qm);
    this.count++;
    this.bytes += qm.message.bodySize;
  }

  peek(): QueuedMessage | undefined {
    for (let i = this.levels.length - 1; i >= 0; i--) {
      const head = this.levels[i]![0];
      if (head) return head;
    }
    return undefined;
  }

  shift(): QueuedMessage | undefined {
    for (let i = this.levels.length - 1; i >= 0; i--) {
      const level = this.levels[i]!;
      if (level.length > 0) return this.take(level);
    }
    return undefined;
  }

  /**
   * Removes expired messages that sit at the head of a level. Classic queues only
   * expire messages when they reach the head, so an expired message behind a
   * live one stays until it gets there.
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

  /** Ready messages in delivery order (highest priority level first), at most `limit`. */
  list(limit: number): QueuedMessage[] {
    const out: QueuedMessage[] = [];
    for (let i = this.levels.length - 1; i >= 0 && out.length < limit; i--) {
      for (const qm of this.levels[i]!) {
        if (out.length >= limit) break;
        out.push(qm);
      }
    }
    return out;
  }

  purge(): QueuedMessage[] {
    const all = this.levels.flatMap((l) => l.splice(0));
    this.count = 0;
    this.bytes = 0;
    return all;
  }

  isOverLimit(): boolean {
    const { maxLength, maxLengthBytes } = this.settings;
    return (maxLength !== null && this.count > maxLength) || (maxLengthBytes !== null && this.bytes > maxLengthBytes);
  }

  wouldExceed(bodySize: number): boolean {
    const { maxLength, maxLengthBytes } = this.settings;
    return (
      (maxLength !== null && this.count + 1 > maxLength) ||
      (maxLengthBytes !== null && this.bytes + bodySize > maxLengthBytes)
    );
  }

  private take(level: QueuedMessage[]): QueuedMessage {
    const qm = level.shift()!;
    this.count--;
    this.bytes -= qm.message.bodySize;
    return qm;
  }
}
