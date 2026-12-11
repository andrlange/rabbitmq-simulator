/**
 * Drives a Simulation in (scaled) real time. Runs inside the Web Worker, or on
 * the main thread when workers are unavailable. Wall-clock access is injected.
 */
import { Simulation } from "../engine/simulation";
import type { Scenario } from "../engine/scenario";
import type { HostSnapshot, SimCommand, SimMessage } from "./protocol";

export interface HostEnv {
  now: () => number;
  /** Schedules fn and returns a cancel function. */
  setTimer: (fn: () => void, ms: number) => () => void;
  post: (m: SimMessage) => void;
}

const TICK_MS = 33;
const MAX_EVENTS_PER_TICK = 20000;
const MAX_EVENTS_PER_SNAPSHOT = 300;
/** Longest wall-clock gap applied at once (tab in background, debugger). */
const MAX_REAL_STEP_MS = 250;

export class SimHost {
  private sim: Simulation | null = null;
  private scenario: Scenario | null = null;
  private running = false;
  private speed = 1;
  private lastReal = 0;
  private cancelTimer: (() => void) | null = null;
  private lastSeq = 0;
  private generation = 0;
  private overloaded = false;
  /** User actions with their virtual time, replayed on seek (same seed ⇒ same run). */
  private journal: Array<{ at: number; cmd: SimCommand }> = [];
  /** Next journal entry to apply while time moves forward. */
  private cursor = 0;
  private horizon = 0;

  constructor(private readonly env: HostEnv) {}

  handle(cmd: SimCommand): void {
    try {
      switch (cmd.type) {
        case "load":
          this.scenario = cmd.scenario;
          this.forget();
          this.rebuild();
          break;
        case "reset":
          this.forget();
          this.rebuild();
          break;
        case "seek":
          this.seek(cmd.time);
          break;
        case "play":
          if (!this.running) {
            this.running = true;
            this.lastReal = this.env.now();
            this.schedule();
          }
          break;
        case "pause":
          this.stop();
          break;
        case "step":
          this.stop();
          this.stepOnce();
          break;
        case "speed":
          this.speed = Math.min(50, Math.max(0.25, cmd.speed));
          break;
        case "publish":
        case "consumer":
        case "purge":
        case "cluster":
          this.record(cmd);
          break;
        default:
          break;
      }
    } catch (e) {
      this.env.post({ type: "error", message: e instanceof Error ? e.message : String(e) });
    }
    this.publish();
  }

  /** Applies a user action now and journals it; a new action after a seek drops the old future. */
  private record(cmd: SimCommand): void {
    const sim = this.sim;
    if (!sim) return;
    this.journal = this.journal.slice(0, this.cursor);
    this.journal.push({ at: sim.now, cmd });
    this.cursor = this.journal.length;
    this.horizon = Math.max(this.horizon, sim.now);
    this.apply(cmd);
  }

  private apply(cmd: SimCommand): void {
    const sim = this.sim;
    if (!sim) return;
    if (cmd.type === "publish") sim.publishOnce(cmd.producerId);
    else if (cmd.type === "consumer") sim.setConsumerActive(cmd.consumerId, cmd.active);
    else if (cmd.type === "purge") sim.purge(cmd.queueId);
    else if (cmd.type === "cluster") sim.clusterAction(cmd.action, cmd.node, cmd.site ?? null);
  }

  /** Moves the clock to `time`, applying journaled actions at their times. */
  private advance(time: number, maxEvents = Infinity): boolean {
    const sim = this.sim;
    if (!sim) return true;
    // The event budget applies per stretch between two journaled actions (an approximation).
    for (let next = this.journal[this.cursor]; next !== undefined && next.at <= time; next = this.journal[this.cursor]) {
      if (!sim.advanceTo(next.at, maxEvents)) return false;
      this.apply(next.cmd);
      this.cursor++;
    }
    const ok = sim.advanceTo(time, maxEvents);
    this.horizon = Math.max(this.horizon, sim.now);
    return ok;
  }

  private stepOnce(): void {
    const sim = this.sim;
    if (!sim) return;
    const next = sim.nextEventTime();
    const action = this.journal[this.cursor];
    if (action !== undefined && (next === null || action.at <= next)) {
      this.advance(action.at);
      return;
    }
    sim.step();
    this.horizon = Math.max(this.horizon, sim.now);
  }

  private seek(time: number): void {
    const target = Math.max(0, Math.min(time, Math.max(this.horizon, this.sim?.now ?? 0)));
    const horizon = Math.max(this.horizon, this.sim?.now ?? 0);
    this.stop();
    this.rebuild();
    this.horizon = horizon;
    this.advance(target);
  }

  private forget(): void {
    this.journal = [];
    this.cursor = 0;
    this.horizon = 0;
  }

  private rebuild(): void {
    this.sim = this.scenario ? new Simulation(this.scenario) : null;
    this.cursor = 0;
    this.lastSeq = 0;
    this.generation++;
    this.overloaded = false;
    this.lastReal = this.env.now();
  }

  private stop(): void {
    this.running = false;
    this.cancelTimer?.();
    this.cancelTimer = null;
  }

  private schedule(): void {
    this.cancelTimer = this.env.setTimer(() => this.tick(), TICK_MS);
  }

  private tick(): void {
    if (!this.running) return;
    const now = this.env.now();
    const dt = Math.min(now - this.lastReal, MAX_REAL_STEP_MS);
    this.lastReal = now;
    if (this.sim) this.overloaded = !this.advance(this.sim.now + dt * this.speed, MAX_EVENTS_PER_TICK);
    this.publish();
    this.schedule();
  }

  private publish(): void {
    const sim = this.sim;
    if (!sim) return;
    const { events, pulses } = sim.drain(this.lastSeq);
    const last = events.at(-1);
    if (last) this.lastSeq = last.seq;
    const snapshot: HostSnapshot = {
      ...sim.state(),
      running: this.running,
      speed: this.speed,
      overloaded: this.overloaded,
      generation: this.generation,
      horizon: Math.max(this.horizon, sim.now),
      events: events.slice(-MAX_EVENTS_PER_SNAPSHOT),
      pulses,
    };
    this.env.post({ type: "snapshot", snapshot });
  }
}
