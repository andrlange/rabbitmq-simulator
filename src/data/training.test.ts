import { describe, expect, it } from "vitest";
import { nextId } from "../engine/builder";
import { DEFAULT_EXCHANGE_ID, type Scenario, defaultExchange, defaultQueue } from "../engine/scenario";
import { Simulation } from "../engine/simulation";
import { LANGUAGES } from "../i18n";
import { type GoalMemo, TRAINING, type TrainingTask, checkGoals } from "./training";

const byName = <T extends { name: string }>(list: T[], name: string): T => {
  const x = list.find((y) => y.name === name);
  if (!x) throw new Error(name);
  return x;
};

/** Adds a fanout exchange with a bound queue and returns the exchange id. */
function deadLetterTarget(s: Scenario): string {
  const x = nextId(s, "exchange");
  s.topology.exchanges.push({ ...defaultExchange(x, "dlx"), type: "fanout" });
  const q = nextId(s, "queue");
  s.topology.queues.push(defaultQueue(q, "parking-lot"));
  s.topology.bindings.push({ id: nextId(s, "binding"), source: x, destination: q, routingKey: "", arguments: {} });
  return x;
}

/** A learner's solution for each task. */
const SOLUTIONS: Record<string, (s: Scenario) => void> = {
  "first-delivery": (s) => {
    const q = byName(s.topology.queues, "orders");
    const p = byName(s.clients.producers, "orders-api");
    p.exchange = DEFAULT_EXCHANGE_ID;
    p.routingKeys = ["orders"];
    byName(s.clients.consumers, "billing").queue = q.id;
  },
  "topic-errors": (s) => {
    const x = byName(s.topology.exchanges, "logs");
    const q = byName(s.topology.queues, "errors");
    s.topology.bindings.push({ id: nextId(s, "binding"), source: x.id, destination: q.id, routingKey: "*.error", arguments: {} });
  },
  "dead-letters": (s) => { byName(s.topology.queues, "payments").deadLetterExchange = deadLetterTarget(s); },
  backlog: (s) => {
    const w = byName(s.clients.consumers, "worker");
    for (let i = 2; i <= 5; i++) s.clients.consumers.push({ ...w, id: nextId(s, "consumer"), name: `worker-${i}` });
  },
  overflow: (s) => {
    const q = byName(s.topology.queues, "inbox");
    q.maxLength = 100;
    q.overflow = "reject-publish";
  },
  poison: (s) => {
    const q = byName(s.topology.queues, "orders");
    q.deliveryLimit = 3;
    q.deadLetterExchange = deadLetterTarget(s);
  },
  replay: (s) => {
    const live = byName(s.clients.consumers, "live-dashboard");
    s.clients.consumers.push({ ...live, id: nextId(s, "consumer"), name: "analytics", offset: "first" });
  },
  failover: (s) => {
    byName(s.topology.queues, "orders").type = "quorum";
    s.cluster.events.push({ at: 5000, action: "stop", node: s.cluster.nodes[0]?.id ?? "" });
  },
};

/** Runs the scenario and checks the goals every 250 ms, as the UI does on snapshots. */
function play(t: TrainingTask, s: Scenario, ms: number): boolean[] {
  const sim = new Simulation(s);
  const memo: GoalMemo = {};
  let met = t.goals.map(() => false);
  for (let at = 250; at <= ms; at += 250) {
    sim.advanceTo(at);
    const now = checkGoals(t, s, sim.state(), memo);
    met = met.map((m, i) => m || (now[i] ?? false));
  }
  return met;
}

describe("training tasks", () => {
  it("has a solution for every task, and complete texts in English", () => {
    for (const t of TRAINING) {
      expect(SOLUTIONS[t.id], t.id).toBeDefined();
      expect(t.title.en.length).toBeGreaterThan(0);
      expect(t.goals.length).toBeGreaterThan(1);
    }
  });

  it("translates every task into all six languages", () => {
    for (const t of TRAINING) {
      for (const lang of LANGUAGES) {
        if (lang === "en") continue;
        for (const text of [t.title, t.brief, t.hint, ...t.goals.map((g) => g.text)]) expect(text[lang], `${t.id} ${lang}`).toBeTruthy();
      }
    }
  });

  for (const t of TRAINING) {
    it(`${t.id}: the start does not pass, the solution does`, () => {
      const start = t.build("4.2");
      expect(play(t, start, 40_000).every(Boolean)).toBe(false);
      const solved = t.build("4.2");
      SOLUTIONS[t.id]?.(solved);
      expect(play(t, solved, 40_000)).toEqual(t.goals.map(() => true));
    });
  }
});
