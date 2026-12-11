/**
 * Discrete-event scheduler with a virtual clock (milliseconds).
 * Events at the same time run in insertion order, which keeps runs deterministic.
 */
export interface ScheduledEvent {
  readonly time: number;
  readonly seq: number;
  readonly run: () => void;
  cancelled: boolean;
}

export class Scheduler {
  private heap: ScheduledEvent[] = [];
  private seq = 0;
  private current = 0;

  get now(): number {
    return this.current;
  }

  get pending(): number {
    return this.heap.filter((e) => !e.cancelled).length;
  }

  at(time: number, run: () => void): ScheduledEvent {
    if (time < this.current) throw new Error(`Cannot schedule in the past (${time} < ${this.current})`);
    const ev: ScheduledEvent = { time, seq: this.seq++, run, cancelled: false };
    this.push(ev);
    return ev;
  }

  after(delay: number, run: () => void): ScheduledEvent {
    return this.at(this.current + Math.max(0, delay), run);
  }

  cancel(ev: ScheduledEvent): void {
    ev.cancelled = true;
  }

  /** Time of the next pending event, or null if nothing is scheduled. */
  nextTime(): number | null {
    return this.peek()?.time ?? null;
  }

  /** Runs the next event. Returns false if nothing is scheduled. */
  step(): boolean {
    for (;;) {
      const ev = this.pop();
      if (!ev) return false;
      if (ev.cancelled) continue;
      this.current = ev.time;
      ev.run();
      return true;
    }
  }

  /** Runs all events up to and including `time`, then sets the clock to `time`. */
  runUntil(time: number): void {
    for (;;) {
      const top = this.peek();
      if (!top || top.time > time) break;
      this.step();
    }
    if (time > this.current) this.current = time;
  }

  private peek(): ScheduledEvent | undefined {
    while (this.heap.length > 0 && this.heap[0]!.cancelled) this.pop();
    return this.heap[0];
  }

  private less(x: ScheduledEvent, y: ScheduledEvent): boolean {
    return x.time < y.time || (x.time === y.time && x.seq < y.seq);
  }

  private push(ev: ScheduledEvent): void {
    const h = this.heap;
    h.push(ev);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(h[i]!, h[p]!)) break;
      [h[i], h[p]] = [h[p]!, h[i]!];
      i = p;
    }
  }

  private pop(): ScheduledEvent | undefined {
    const h = this.heap;
    if (h.length === 0) return undefined;
    const top = h[0]!;
    const last = h.pop()!;
    if (h.length > 0) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < h.length && this.less(h[l]!, h[m]!)) m = l;
        if (r < h.length && this.less(h[r]!, h[m]!)) m = r;
        if (m === i) break;
        [h[i], h[m]] = [h[m]!, h[i]!];
        i = m;
      }
    }
    return top;
  }
}
