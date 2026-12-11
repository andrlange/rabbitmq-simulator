/// <reference lib="webworker" />
import { SimHost } from "./host";
import { isSimCommand } from "./protocol";

const host = new SimHost({
  now: () => performance.now(),
  setTimer: (fn, ms) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
  post: (m) => postMessage(m),
});

addEventListener("message", (e: MessageEvent<unknown>) => {
  if (isSimCommand(e.data)) host.handle(e.data);
});
