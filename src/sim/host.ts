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

  constructor(private readonly env: HostEnv) {}

  handle(cmd: SimCommand): void {
    try {
      switch (cmd.type) {
        case "load":
          this.scenario = cmd.scenario;
          this.rebuild();
          break;
        case "reset":
          this.rebuild();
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
          this.sim?.step();
          break;
        case "speed":
          this.speed = Math.min(50, Math.max(0.25, cmd.speed));
          break;
        case "publish":
          this.sim?.publishOnce(cmd.producerId);
          break;
        case "consumer":
          this.sim?.setConsumerActive(cmd.consumerId, cmd.active);
          break;
        case "purge":
          this.sim?.purge(cmd.queueId);
          break;
        case "cluster":
          this.sim?.clusterAction(cmd.action, cmd.node, cmd.site ?? null);
          break;
        default:
          break;
      }
    } catch (e) {
      this.env.post({ type: "error", message: e instanceof Error ? e.message : String(e) });
    }
    this.publish();
  }

  private rebuild(): void {
    this.sim = this.scenario ? new Simulation(this.scenario) : null;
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
    if (this.sim) this.overloaded = !this.sim.advanceTo(this.sim.now + dt * this.speed, MAX_EVENTS_PER_TICK);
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
      events: events.slice(-MAX_EVENTS_PER_SNAPSHOT),
      pulses,
    };
    this.env.post({ type: "snapshot", snapshot });
  }
}
