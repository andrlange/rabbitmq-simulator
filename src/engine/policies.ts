/**
 * Policies and operator policies: queue and exchange settings applied by name pattern.
 *
 * - The matching policy with the highest priority applies (one policy and one operator
 *   policy per object). https://www.rabbitmq.com/docs/policies#priorities
 * - Optional arguments of the declaration win over a policy, except for the numeric limits
 *   below where the lower value applies. https://www.rabbitmq.com/docs/ttl#message-ttl-using-policy,
 *   https://www.rabbitmq.com/docs/maxlength#definition-using-policy
 * - Operator policies (3.7+) can only set these limits; again the lower value wins.
 *   https://www.rabbitmq.com/docs/policies#operator-policies
 * - Keys a queue type does not support are ignored for that type.
 */
import { isAvailable } from "./features";
import type { Arguments, HeaderValue } from "./model";
import type { QueueType } from "./scenario";
import type { Version } from "./version";

export const POLICY_APPLY_TO = ["queues", "exchanges", "all", "classic_queues", "quorum_queues", "streams"] as const;
export type PolicyApplyTo = (typeof POLICY_APPLY_TO)[number];

export interface PolicySpec {
  id: string;
  name: string;
  /** Regular expression matched against the queue or exchange name. */
  pattern: string;
  applyTo: PolicyApplyTo;
  priority: number;
  definition: Arguments;
  /** Operator policy: limits that apply on top of user policies and arguments. */
  operator: boolean;
}

/** Policy key → queue argument, and the queue types that use it. */
const QUEUE_KEYS: Record<string, { arg: string; types: ReadonlyArray<"classic" | "quorum" | "stream"> }> = {
  "message-ttl": { arg: "x-message-ttl", types: ["classic", "quorum"] },
  expires: { arg: "x-expires", types: ["classic", "quorum"] },
  "max-length": { arg: "x-max-length", types: ["classic", "quorum"] },
  "max-length-bytes": { arg: "x-max-length-bytes", types: ["classic", "quorum", "stream"] },
  overflow: { arg: "x-overflow", types: ["classic", "quorum"] },
  "dead-letter-exchange": { arg: "x-dead-letter-exchange", types: ["classic", "quorum"] },
  "dead-letter-routing-key": { arg: "x-dead-letter-routing-key", types: ["classic", "quorum"] },
  "delivery-limit": { arg: "x-delivery-limit", types: ["quorum"] },
  "dead-letter-strategy": { arg: "x-dead-letter-strategy", types: ["quorum"] },
  "queue-mode": { arg: "x-queue-mode", types: ["classic"] },
  "consumer-timeout": { arg: "x-consumer-timeout", types: ["classic", "quorum"] },
  "max-age": { arg: "x-max-age", types: ["stream"] },
  "stream-max-segment-size-bytes": { arg: "x-stream-max-segment-size-bytes", types: ["stream"] },
  "queue-leader-locator": { arg: "x-queue-leader-locator", types: ["classic", "quorum", "stream"] },
};

/** Exchange keys (federation and ha-* policies are handled as links and mirroring). */
const EXCHANGE_KEYS: Record<string, string> = { "alternate-exchange": "alternate-exchange" };

/** Limits where the lower of argument, policy and operator policy applies. */
const LOWER_WINS = new Set(["message-ttl", "expires", "max-length", "max-length-bytes", "delivery-limit"]);
export const OPERATOR_KEYS: ReadonlySet<string> = LOWER_WINS;

/** Keys handled elsewhere (links, mirroring); not reported as unknown. */
const HANDLED_ELSEWHERE = new Set(["federation-upstream", "federation-upstream-set", "ha-mode", "ha-params", "ha-sync-mode", "ha-promote-on-failure", "ha-promote-on-shutdown"]);

export type PolicyTarget = { kind: "exchange" } | { kind: "queue"; type: QueueType };

function baseType(t: QueueType): "classic" | "quorum" | "stream" {
  return t === "super-stream" ? "stream" : t;
}

function applies(p: PolicySpec, target: PolicyTarget, version: Version): boolean {
  if (p.applyTo === "all") return true;
  if (target.kind === "exchange") return p.applyTo === "exchanges";
  if (p.applyTo === "queues") return true;
  if (p.applyTo === "exchanges") return false;
  // Queue-type specific targets exist from 3.12; before that they match nothing.
  if (!isAvailable("policy.applyToQueueType", version)) return false;
  const t = baseType(target.type);
  return (p.applyTo === "classic_queues" && t === "classic") || (p.applyTo === "quorum_queues" && t === "quorum") || (p.applyTo === "streams" && t === "stream");
}

/** Is the pattern a valid regular expression? */
export function validPattern(pattern: string): boolean {
  return compile(pattern) !== null;
}

function compile(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
}

/** The policy (or operator policy) that applies to an object, or null. */
export function matchingPolicy(policies: readonly PolicySpec[], name: string, target: PolicyTarget, version: Version, operator: boolean): PolicySpec | null {
  if (operator && !isAvailable("policy.operator", version)) return null;
  let best: PolicySpec | null = null;
  for (const p of policies) {
    if (p.operator !== operator || !applies(p, target, version)) continue;
    if (compile(p.pattern)?.test(name) !== true) continue;
    if (best === null || p.priority > best.priority) best = p;
  }
  return best;
}

export type ArgumentSource = { from: "argument" } | { from: "policy" | "operator-policy"; policy: string };

export interface EffectiveArguments {
  args: Arguments;
  sources: Record<string, ArgumentSource>;
  policy: string | null;
  operatorPolicy: string | null;
}

const lower = (a: HeaderValue, b: HeaderValue): boolean => typeof a === "number" && typeof b === "number" && b < a;

/** Declared arguments merged with the applicable policy and operator policy. */
export function effectiveArguments(
  policies: readonly PolicySpec[], name: string, target: PolicyTarget, declared: Arguments, version: Version,
): EffectiveArguments {
  const args: Arguments = { ...declared };
  const sources: Record<string, ArgumentSource> = {};
  for (const k of Object.keys(declared)) sources[k] = { from: "argument" };
  const policy = matchingPolicy(policies, name, target, version, false);
  const op = matchingPolicy(policies, name, target, version, true);
  for (const [p, from] of [[policy, "policy"], [op, "operator-policy"]] as const) {
    if (p === null) continue;
    for (const [key, value] of Object.entries(p.definition)) {
      if (from === "operator-policy" && !OPERATOR_KEYS.has(key)) continue;
      let arg: string | undefined;
      if (target.kind === "exchange") arg = EXCHANGE_KEYS[key];
      else {
        const spec = QUEUE_KEYS[key];
        if (spec && spec.types.includes(baseType(target.type))) arg = spec.arg;
      }
      if (arg === undefined) continue;
      const current = args[arg];
      if (current === undefined || (LOWER_WINS.has(key) && lower(current, value))) {
        args[arg] = value;
        sources[arg] = { from, policy: p.name };
      }
    }
  }
  return { args, sources, policy: policy?.name ?? null, operatorPolicy: op?.name ?? null };
}

/** Keys of a policy that the simulator does not use (shown as a hint). */
export function unknownPolicyKeys(p: PolicySpec): string[] {
  return Object.keys(p.definition).filter((k) => {
    if (HANDLED_ELSEWHERE.has(k)) return false;
    if (p.operator) return !OPERATOR_KEYS.has(k);
    return QUEUE_KEYS[k] === undefined && EXCHANGE_KEYS[k] === undefined;
  });
}
