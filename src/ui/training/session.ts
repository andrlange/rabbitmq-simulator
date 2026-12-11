/**
 * The running training task: starts it from its scenario, checks its goals on every snapshot and
 * scenario change, and records completion in the learning progress. Loading another scenario ends it.
 */
import { create } from "zustand";
import { type GoalMemo, TRAINING, type TrainingTask, checkGoals } from "../../data/training";
import { usePrefs } from "../prefs";
import { useLearnProgress } from "../learn/progress";
import { useSim } from "../simStore";
import { useEditor } from "../topology/editor";
import { openScenario } from "../topology/session";

interface TrainingState {
  task: string | null;
  /** Goals reached so far (they stay reached). */
  met: boolean[];
  hint: boolean;
  /** Editor load counter when the task started. */
  loads: number;
}

export const useTraining = create<TrainingState>(() => ({ task: null, met: [], hint: false, loads: 0 }));

let memo: GoalMemo = {};
/** Generation of the snapshot shown when the task started: it belongs to the previous scenario. */
let stale: number | null = null;

export function trainingTask(id: string | null): TrainingTask | undefined {
  return TRAINING.find((t) => t.id === id);
}

export function startTask(id: string): void {
  const t = trainingTask(id);
  if (!t) return;
  memo = {};
  stale = useSim.getState().snap?.generation ?? null;
  openScenario(t.build(usePrefs.getState().version));
  useTraining.setState({ task: id, met: t.goals.map(() => false), hint: false, loads: useEditor.getState().loads });
  location.hash = "#/topology";
}

export function endTask(): void {
  memo = {};
  useTraining.setState({ task: null, met: [], hint: false });
}

export function toggleHint(): void {
  useTraining.setState((s) => ({ hint: !s.hint }));
}

function evaluate(): void {
  const { task, met, loads } = useTraining.getState();
  const t = trainingTask(task);
  if (!t) return;
  const editor = useEditor.getState();
  if (editor.loads !== loads) { endTask(); return; }
  const snap = useSim.getState().snap;
  if (snap !== null && snap.generation !== stale) stale = null;
  const now = checkGoals(t, editor.scenario, stale === null ? snap : null, memo);
  const next = met.map((m, i) => m || (now[i] ?? false));
  if (next.some((m, i) => m !== met[i])) {
    useTraining.setState({ met: next });
    if (next.every(Boolean)) useLearnProgress.getState().completeTask(t.id);
  }
}

let started = false;

/** Checks the goals whenever the simulation or the scenario changes. */
export function startTrainingWatch(): void {
  if (started) return;
  started = true;
  useSim.subscribe((s, prev) => { if (s.snap !== prev.snap) evaluate(); });
  useEditor.subscribe((s, prev) => { if (s.scenario !== prev.scenario || s.loads !== prev.loads) evaluate(); });
}
