/**
 * Stream: an append-only log. Messages are never removed by consumers; each
 * consumer reads from its own offset. The log is split into chunks (batches
 * written together; the unit of filtering and of "last") and segments (files;
 * the unit of retention).
 * https://www.rabbitmq.com/docs/streams
 */
import type { Message } from "../model";
import type { QueueDef } from "./queue";

/** Default x-stream-max-segment-size-bytes (500 MB). */
export const DEFAULT_SEGMENT_SIZE = 500_000_000;
/** Model value: messages written within this window share a chunk. */
export const CHUNK_WINDOW_MS = 100;
/** Model value: a chunk holds at most this many messages. */
export const CHUNK_MAX_MESSAGES = 64;

export interface StreamEntry {
  offset: number;
  message: Message;
  /** Virtual time the entry was written (also its timestamp for offset lookups). */
  timestamp: number;
  chunk: number;
  /** x-stream-filter-value of the message, or null. */
  filterValue: string | null;
}

interface Chunk {
  id: number;
  firstOffset: number;
  count: number;
  firstTimestamp: number;
  /** Filter values present in the chunk (the Bloom filter, modelled exactly). */
  filterValues: Set<string>;
  hasUnfiltered: boolean;
}

interface Segment {
  firstOffset: number;
  bytes: number;
  /** Newest timestamp written into this segment. */
  lastTimestamp: number;
}

export interface StreamSettings {
  maxLengthBytes: number | null;
  /** x-max-age in ms, or null. */
  maxAgeMs: number | null;
  maxSegmentSizeBytes: number;
  /** Super stream partition: position in the super stream (for single active consumer). */
  partitionIndex: number | null;
  /** x-stream-initial-offset (4.4): where consumers without x-stream-offset start. */
  initialOffset: "first" | "last" | "next" | null;
}

/** Where a consumer starts reading (x-stream-offset). */
export type OffsetSpec =
  | { kind: "first" }
  | { kind: "last" }
  | { kind: "next" }
  | { kind: "offset"; value: number }
  /** Absolute virtual time in ms. */
  | { kind: "timestamp"; value: number };

export class StreamQueue {
  readonly type = "stream";
  private entries: StreamEntry[] = [];
  private chunks: Chunk[] = [];
  private segments: Segment[] = [];
  private next = 0;
  private bytes = 0;
  private nextChunkId = 0;
  /** Offsets stored by consumers (server-side offset tracking), by consumer name. */
  readonly storedOffsets = new Map<string, number>();

  constructor(
    readonly def: QueueDef,
    readonly settings: StreamSettings,
  ) {}

  get name(): string {
    return this.def.name;
  }

  /** Offset of the oldest retained message (equals nextOffset when empty). */
  get firstOffset(): number {
    return this.entries[0]?.offset ?? this.next;
  }

  /** Offset the next message will get. */
  get nextOffset(): number {
    return this.next;
  }

  get messageCount(): number {
    return this.entries.length;
  }

  get byteCount(): number {
    return this.bytes;
  }

  get segmentCount(): number {
    return this.segments.length;
  }

  get chunkCount(): number {
    return this.chunks.length;
  }

  append(message: Message, now: number, filterValue: string | null): StreamEntry {
    let chunk = this.chunks.at(-1);
    if (!chunk || now - chunk.firstTimestamp >= CHUNK_WINDOW_MS || chunk.count >= CHUNK_MAX_MESSAGES) {
      chunk = { id: this.nextChunkId++, firstOffset: this.next, count: 0, firstTimestamp: now, filterValues: new Set(), hasUnfiltered: false };
      this.chunks.push(chunk);
      this.rollSegmentIfFull(now);
    }
    chunk.count++;
    if (filterValue === null) chunk.hasUnfiltered = true;
    else chunk.filterValues.add(filterValue);
    const entry: StreamEntry = { offset: this.next++, message, timestamp: now, chunk: chunk.id, filterValue };
    this.entries.push(entry);
    this.bytes += message.bodySize;
    const seg = this.segments.at(-1)!;
    seg.bytes += message.bodySize;
    seg.lastTimestamp = now;
    return entry;
  }

  /**
   * A new segment starts when the current one is full; that is also when retention
   * is evaluated. Whole segments are removed, never the one being written.
   * https://www.rabbitmq.com/docs/streams#retention
   */
  private rollSegmentIfFull(now: number): void {
    const current = this.segments.at(-1);
    if (current && current.bytes < this.settings.maxSegmentSizeBytes) return;
    this.segments.push({ firstOffset: this.next, bytes: 0, lastTimestamp: now });
    this.applyRetention(now);
  }

  /** Removes old segments by size and age. Returns the number of removed messages. */
  applyRetention(now: number): number {
    const { maxLengthBytes, maxAgeMs } = this.settings;
    let removed = 0;
    while (this.segments.length > 1) {
      const oldest = this.segments[0]!;
      const tooBig = maxLengthBytes !== null && this.bytes > maxLengthBytes;
      const tooOld = maxAgeMs !== null && now - oldest.lastTimestamp > maxAgeMs;
      if (!tooBig && !tooOld) break;
      const end = this.segments[1]!.firstOffset;
      const drop = this.entries.findIndex((e) => e.offset >= end);
      const gone = this.entries.splice(0, drop < 0 ? this.entries.length : drop);
      for (const e of gone) this.bytes -= e.message.bodySize;
      removed += gone.length;
      this.segments.shift();
      while (this.chunks.length > 0 && this.chunks[0]!.firstOffset < end) this.chunks.shift();
    }
    return removed;
  }

  /** Start offset for a new consumer. */
  resolveOffset(spec: OffsetSpec): number {
    switch (spec.kind) {
      case "first":
        return this.firstOffset;
      case "next":
        return this.next;
      case "last":
        // The first message of the last chunk.
        return this.chunks.at(-1)?.firstOffset ?? this.next;
      case "offset":
        return Math.min(Math.max(spec.value, this.firstOffset), this.next);
      case "timestamp": {
        // Chunk granularity: the first chunk written at or after the timestamp.
        const c = this.chunks.find((x) => x.firstTimestamp >= spec.value);
        return c?.firstOffset ?? this.next;
      }
      default:
        return this.next;
    }
  }

  /** The entry at an offset; offsets below the retention boundary jump to the first retained one. */
  entryFrom(offset: number): StreamEntry | undefined {
    const first = this.firstOffset;
    const i = Math.max(offset, first) - first;
    return this.entries[i];
  }

  /**
   * Chunk-level filtering: a chunk is read if it contains a wanted filter value, or
   * unfiltered messages when match-unfiltered is set. The client filters the rest.
   * https://www.rabbitmq.com/docs/stream-filtering
   */
  chunkMatches(chunkId: number, filters: readonly string[], matchUnfiltered: boolean): boolean {
    const c = this.chunks.find((x) => x.id === chunkId);
    if (!c) return true;
    if (matchUnfiltered && c.hasUnfiltered) return true;
    return filters.some((f) => c.filterValues.has(f));
  }

  /** Offset after the last entry of a chunk. */
  chunkEnd(chunkId: number): number {
    const c = this.chunks.find((x) => x.id === chunkId);
    return c ? c.firstOffset + c.count : this.next;
  }

  /** Newest entries, newest last, at most `limit`. */
  tail(limit: number): StreamEntry[] {
    return this.entries.slice(-limit);
  }

  /** Segment boundaries (first offsets) for the log band. */
  segmentStarts(): number[] {
    return this.segments.map((s) => s.firstOffset);
  }
}

const AGE_UNITS: Record<string, number> = {
  Y: 365 * 86_400_000, M: 30 * 86_400_000, D: 86_400_000, h: 3_600_000, m: 60_000, s: 1000,
};

/** Parses x-max-age ("7D", "12h", "30m", "10s", "1Y", "1M"). Returns null if invalid. */
export function parseMaxAge(v: string): number | null {
  const m = /^(\d+)(Y|M|D|h|m|s)$/.exec(v);
  if (!m) return null;
  return Number(m[1]) * (AGE_UNITS[m[2]!] ?? 0);
}
