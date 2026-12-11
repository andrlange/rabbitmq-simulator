/** Messages between the UI thread and the simulation host (Web Worker or in-thread fallback). */
import type { Scenario } from "../engine/scenario";
import type { Pulse, SimState, TraceEvent } from "../engine/simulation";

export const SPEEDS = [0.25, 0.5, 1, 2, 5, 10, 25, 50] as const;

export type SimCommand =
  | { type: "load"; scenario: Scenario }
  | { type: "play" }
  | { type: "pause" }
  | { type: "step" }
  | { type: "reset" }
  | { type: "speed"; speed: number }
  | { type: "publish"; producerId: string }
  | { type: "consumer"; consumerId: string; active: boolean }
  | { type: "purge"; queueId: string }
  | { type: "cluster"; action: ClusterCommand; node: string | null; site?: string | null }
  /** Time travel: rebuild with the same seed and replay to `time` (virtual ms). */
  | { type: "seek"; time: number };

export type ClusterCommand = "stop" | "start" | "isolate" | "heal" | "grow" | "shrink" | "rebalance" | "wan-cut" | "wan-restore";

export interface HostSnapshot extends SimState {
  running: boolean;
  speed: number;
  /** The host could not process all events in real time. */
  overloaded: boolean;
  /** Increases on every load, reset or seek: the UI clears its trace. */
  generation: number;
  /** Latest virtual time reached since the last load or reset (the end of the seek range). */
  horizon: number;
  events: TraceEvent[];
  pulses: Pulse[];
}

export type SimMessage = { type: "snapshot"; snapshot: HostSnapshot } | { type: "error"; message: string };

const COMMANDS = new Set<string>([
  "load", "play", "pause", "step", "reset", "speed", "publish", "consumer", "purge", "cluster", "seek",
] satisfies Array<SimCommand["type"]>);

export function isSimCommand(v: unknown): v is SimCommand {
  return typeof v === "object" && v !== null && "type" in v && typeof v.type === "string" && COMMANDS.has(v.type);
}
