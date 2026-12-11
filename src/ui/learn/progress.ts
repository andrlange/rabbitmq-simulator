import { create } from "zustand";
import { persist } from "zustand/middleware";

interface LearnProgress {
  /** Chapters the learner marked as done. */
  done: string[];
  /** Quiz results by `<chapter>/<section>`: true once answered correctly. */
  quiz: Record<string, boolean>;
  toggleDone: (chapter: string) => void;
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
}

export function progressExport(done: string[], quiz: Record<string, boolean>): ProgressExport {
  return { format: PROGRESS_FORMAT, version: 1, done, quiz };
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
      toggleDone: (chapter) => set((s) => ({ done: s.done.includes(chapter) ? s.done.filter((c) => c !== chapter) : [...s.done, chapter] })),
      setQuiz: (key, correct) => set((s) => ({ quiz: { ...s.quiz, [key]: correct || s.quiz[key] === true } })),
      reset: () => set({ done: [], quiz: {} }),
      load: (data) => {
        if (typeof data !== "object" || data === null || !("format" in data) || data.format !== PROGRESS_FORMAT) return false;
        const done = "done" in data ? data.done : undefined;
        const quiz = "quiz" in data ? data.quiz : undefined;
        if (!isStringArray(done) || !isBoolRecord(quiz)) return false;
        set({ done, quiz });
        return true;
      },
    }),
    {
      name: "rmqsim.learn",
      version: 1,
      partialize: (s) => ({ done: s.done, quiz: s.quiz }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Record<"done" | "quiz", unknown>>;
        return { ...current, ...(isStringArray(p.done) ? { done: p.done } : {}), ...(isBoolRecord(p.quiz) ? { quiz: p.quiz } : {}) };
      },
    },
  ),
);
