/**
 * Connection to the simulation host. Uses an inlined Web Worker (works in the
 * single-file build); falls back to running the host on the main thread if the
 * browser refuses the worker (e.g. some file:// setups).
 */
import { SimHost } from "./host";
import type { SimCommand, SimMessage } from "./protocol";
// Vite turns this into a Worker constructor with the bundled worker inlined.
import SimWorker from "./worker?worker&inline"; // oxlint-disable-line import/default

export interface SimConnection {
  send: (cmd: SimCommand) => void;
  readonly mode: "worker" | "main-thread";
}

function mainThreadHost(onMessage: (m: SimMessage) => void): SimHost {
  return new SimHost({
    now: () => performance.now(),
    setTimer: (fn, ms) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
    post: (m) => queueMicrotask(() => onMessage(m)),
  });
}

export function connectSimulation(onMessage: (m: SimMessage) => void, onModeChange: (mode: SimConnection["mode"]) => void): SimConnection {
  // Commands sent so far, replayed if the worker fails before it answered.
  const history: SimCommand[] = [];
  let answered = false;
  let fallback: SimHost | null = null;
  let worker: Worker | null = null;

  const switchToFallback = (): void => {
    if (fallback) return;
    worker?.terminate();
    worker = null;
    fallback = mainThreadHost(onMessage);
    for (const cmd of history) fallback.handle(cmd);
    history.length = 0;
    conn.mode = "main-thread";
    onModeChange("main-thread");
  };

  const conn: { send: (cmd: SimCommand) => void; mode: SimConnection["mode"] } = {
    mode: "worker",
    send: (cmd) => {
      if (fallback) {
        fallback.handle(cmd);
        return;
      }
      if (!answered) history.push(cmd);
      worker?.postMessage(cmd, []);
    },
  };

  try {
    worker = new SimWorker();
    worker.addEventListener("message", (e: MessageEvent<SimMessage>) => {
      answered = true;
      history.length = 0;
      onMessage(e.data);
    });
    worker.addEventListener("error", () => {
      if (!answered) switchToFallback();
    });
  } catch {
    switchToFallback();
  }
  return conn;
}
