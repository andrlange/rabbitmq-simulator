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
}

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const isBoolRecord = (v: unknown): v is Record<string, boolean> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "boolean");

/** Learning progress, kept in localStorage next to the prefs (works under file:// as well). */
export const useLearnProgress = create<LearnProgress>()(
  persist(
    (set) => ({
      done: [],
      quiz: {},
      toggleDone: (chapter) => set((s) => ({ done: s.done.includes(chapter) ? s.done.filter((c) => c !== chapter) : [...s.done, chapter] })),
      setQuiz: (key, correct) => set((s) => ({ quiz: { ...s.quiz, [key]: correct || s.quiz[key] === true } })),
      reset: () => set({ done: [], quiz: {} }),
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
