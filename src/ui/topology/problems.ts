/** Build issues from the simulation plus static lint hints, per node and as a list. */
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { type LintHint, lint } from "../../engine/lint";
import type { Scenario } from "../../engine/scenario";
import { useSim } from "../simStore";
import { useEditor } from "./editor";
import { issueText, lintText } from "./format";

export type ProblemLevel = "error" | "warning" | "hint";

export interface Problem {
  target: string;
  level: ProblemLevel;
  text: string;
}

const lintCache = new WeakMap<Scenario, LintHint[]>();

export function lintOf(s: Scenario): LintHint[] {
  let hints = lintCache.get(s);
  if (!hints) lintCache.set(s, (hints = lint(s)));
  return hints;
}

export function useProblems(): Problem[] {
  const { t } = useTranslation();
  const scenario = useEditor((s) => s.scenario);
  const issues = useSim((s) => s.issues);
  return useMemo(() => {
    const list: Problem[] = issues.map((i) => ({ target: i.target, level: i.severity, text: issueText(t, i, scenario.rabbitmqVersion) }));
    for (const h of lintOf(scenario)) list.push({ target: h.target, level: "hint", text: lintText(t, h) });
    return list;
  }, [t, scenario, issues]);
}

export function useNodeProblems(id: string): { errors: number; warnings: number; hints: number } {
  const errors = useSim((s) => s.issues.filter((i) => i.target === id && i.severity === "error").length);
  const warnings = useSim((s) => s.issues.filter((i) => i.target === id && i.severity === "warning").length);
  const hints = useEditor((s) => lintOf(s.scenario).filter((h) => h.target === id).length);
  return { errors, warnings, hints };
}
