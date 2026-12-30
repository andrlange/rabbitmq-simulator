import { create } from "zustand";
import { persist } from "zustand/middleware";
import { safeStorage } from "../storage";

interface LearnProgress {
  /** Chapters the learner marked as done. */
  done: string[];
  /** Quiz results by `<chapter>/<section>`: true once answered correctly. */
  quiz: Record<string, boolean>;
  /** Training tasks completed. */
  tasks: string[];
  toggleDone: (chapter: string) => void;
  completeTask: (task: string) => void;
  setQuiz: (key: string, correct: boolean) => void;
  reset: () => void;
  /** Replaces the progress with an exported file's content. Returns false if the data is not a progress export. */
  load: (data: unknown) => boolean;
}

/** File format of an exported learning progress. */
export const PROGRESS_FORMAT = "rmqsim-learn-progress";

export interface ProgressExport {
  format: typeof PROGRESS_FORMAT;
  version: 1;
  done: string[];
  quiz: Record<string, boolean>;
  /** Completed training tasks (absent in older exports). */
  tasks?: string[];
}

export function progressExport(done: string[], quiz: Record<string, boolean>, tasks: string[] = []): ProgressExport {
  return { format: PROGRESS_FORMAT, version: 1, done, quiz, tasks };
}

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const isBoolRecord = (v: unknown): v is Record<string, boolean> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "boolean");

/**
 * Learning progress, kept in localStorage next to the prefs (works under file:// as well).
 * Where storage is blocked (sandboxed portals), learners keep it by exporting it to a file.
 */
export const useLearnProgress = create<LearnProgress>()(
  persist(
    (set) => ({
      done: [],
      quiz: {},
      tasks: [],
      completeTask: (task) => set((s) => (s.tasks.includes(task) ? s : { tasks: [...s.tasks, task] })),
      toggleDone: (chapter) => set((s) => ({ done: s.done.includes(chapter) ? s.done.filter((c) => c !== chapter) : [...s.done, chapter] })),
      setQuiz: (key, correct) => set((s) => ({ quiz: { ...s.quiz, [key]: correct || s.quiz[key] === true } })),
      reset: () => set({ done: [], quiz: {}, tasks: [] }),
      load: (data) => {
        if (typeof data !== "object" || data === null || !("format" in data) || data.format !== PROGRESS_FORMAT) return false;
        const done = "done" in data ? data.done : undefined;
        const quiz = "quiz" in data ? data.quiz : undefined;
        const tasks = "tasks" in data ? data.tasks : [];
        if (!isStringArray(done) || !isBoolRecord(quiz) || !isStringArray(tasks)) return false;
        set({ done, quiz, tasks });
        return true;
      },
    }),
    {
      name: "rmqsim.learn",
      storage: safeStorage,
      version: 1,
      partialize: (s) => ({ done: s.done, quiz: s.quiz, tasks: s.tasks }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Record<"done" | "quiz" | "tasks", unknown>>;
        return {
          ...current,
          ...(isStringArray(p.done) ? { done: p.done } : {}),
          ...(isBoolRecord(p.quiz) ? { quiz: p.quiz } : {}),
          ...(isStringArray(p.tasks) ? { tasks: p.tasks } : {}),
        };
      },
    },
  ),
);
