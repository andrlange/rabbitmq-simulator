/**
 * Policy editor (scenario inspector) and the effective arguments of a queue or exchange.
 * https://www.rabbitmq.com/docs/policies
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { HeaderValue } from "../../engine/model";
import { POLICY_APPLY_TO, type PolicyApplyTo, type PolicySpec, unknownPolicyKeys, validPattern } from "../../engine/policies";
import { type ExchangeSpec, type QueueSpec, type Scenario, effectiveExchangeArguments, effectiveQueueArguments } from "../../engine/scenario";
import { InfoTip } from "../InfoTip";
import { update } from "./editor";
import { CheckField, KeyValueField, NumberField, type Option, SelectField, TextField } from "./fields";
import { gateReason } from "./gate";

function Sec({ title, info, children }: { title: string; info: string; children: React.ReactNode }) {
  return (
    <section className="insp-sec">
      <div className="label-row"><h3>{title}</h3><InfoTip topic={info} title={title} /></div>
      {children}
    </section>
  );
}

function setPolicy(id: string, fn: (p: PolicySpec) => void): void {
  update((d) => { const p = d.policies.find((x) => x.id === id); if (p) fn(p); });
}

function nextPolicyId(s: Scenario): string {
  for (let i = 1; ; i++) if (!s.policies.some((p) => p.id === `pol${i}`)) return `pol${i}`;
}

function addPolicy(operator: boolean): void {
  update((d) => {
    const id = nextPolicyId(d);
    d.policies.push({
      id, name: operator ? `operator-${id.slice(3)}` : `policy-${id.slice(3)}`, pattern: ".*", applyTo: "queues", priority: 0,
      definition: operator ? { "max-length": 100000 } : { "message-ttl": 60000 }, operator,
    });
  });
}

const fmt = (v: HeaderValue): string => (typeof v === "string" ? v : JSON.stringify(v));

export function PoliciesSection({ s }: { s: Scenario }) {
  const { t } = useTranslation();
  const v = s.rabbitmqVersion;
  const operatorGate = gateReason(t, "policy.operator", v);
  const typeGate = gateReason(t, "policy.applyToQueueType", v);
  const applyOptions: Array<Option<PolicyApplyTo>> = POLICY_APPLY_TO.map((a) => ({
    value: a, label: a, disabledReason: a === "classic_queues" || a === "quorum_queues" || a === "streams" ? typeGate : null,
  }));
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Sec title={t("policy.title")} info="policies">
      {s.policies.length === 0 && <p className="field-hint">{t("policy.none")}</p>}
      <ul className="pol-list">
        {s.policies.map((p) => {
          const unknown = unknownPolicyKeys(p);
          const expanded = open === p.id;
          return (
            <li key={p.id}>
              <button type="button" className="pol-head" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : p.id)}>
                <span className="mono">{p.name}</span>
                <span className="field-hint">{p.operator ? t("policy.operatorTag") : t("policy.policyTag")}, <span className="mono">{p.pattern}</span></span>
              </button>
              {expanded && (
                <div className="pol-body">
                  <TextField label={t("policy.name")} mono value={p.name} onCommit={(x) => setPolicy(p.id, (e) => { e.name = x.trim() === "" ? e.name : x.trim(); })} />
                  <TextField
                    label={t("policy.pattern")} mono value={p.pattern} hint={validPattern(p.pattern) ? t("policy.patternHint") : t("policy.badPattern")}
                    onCommit={(x) => setPolicy(p.id, (e) => { e.pattern = x; })}
                  />
                  <SelectField label={t("policy.applyTo")} value={p.applyTo} options={applyOptions} onChange={(x) => setPolicy(p.id, (e) => { e.applyTo = x; })} />
                  <NumberField label={t("policy.priority")} min={-1000} max={1000} value={p.priority} onCommit={(x) => setPolicy(p.id, (e) => { e.priority = x ?? 0; })} />
                  <KeyValueField
                    label={t("policy.definition")} info={p.operator ? "operatorPolicy" : "policyKeys"} value={p.definition}
                    hint={unknown.length > 0 ? t("policy.unknownKeys", { keys: unknown.join(", ") }) : t("policy.definitionHint")}
                    onCommit={(x) => setPolicy(p.id, (e) => { e.definition = x; })}
                  />
                  <CheckField
                    label={t("policy.operator")} checked={p.operator} disabled={operatorGate !== null && !p.operator} hint={operatorGate ?? undefined}
                    onChange={(x) => setPolicy(p.id, (e) => { e.operator = x; })}
                  />
                  <button type="button" className="ctl small danger" onClick={() => update((d) => { d.policies = d.policies.filter((x) => x.id !== p.id); })}>
                    {t("policy.remove", { name: p.name })}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="row-actions">
        <button type="button" className="ctl small" onClick={() => addPolicy(false)}>{t("policy.add")}</button>
        <button type="button" className="ctl small" disabled={operatorGate !== null} title={operatorGate ?? undefined} onClick={() => addPolicy(true)}>
          {t("policy.addOperator")}
        </button>
      </div>
    </Sec>
  );
}

/** Arguments the broker uses for this object, and where each comes from. Shown when a policy applies. */
export function EffectiveArgumentsSection({ s, target }: { s: Scenario; target: { queue: QueueSpec } | { exchange: ExchangeSpec } }) {
  const { t } = useTranslation();
  const e = "queue" in target ? effectiveQueueArguments(s, target.queue) : effectiveExchangeArguments(s, target.exchange);
  if (e.policy === null && e.operatorPolicy === null) return null;
  const entries = Object.entries(e.args);
  return (
    <Sec title={t("policy.effective")} info="effectiveArguments">
      <p className="field-hint">
        {[e.policy !== null ? t("policy.appliedPolicy", { name: e.policy }) : null, e.operatorPolicy !== null ? t("policy.appliedOperator", { name: e.operatorPolicy }) : null]
          .filter((x): x is string => x !== null).join(" ")}
      </p>
      {entries.length > 0 && (
        <table className="kv-table">
          <tbody>
            {entries.map(([k, v]) => {
              const src = e.sources[k];
              const from = src === undefined || src.from === "argument" ? t("policy.fromArgument") : src.from === "policy" ? t("policy.fromPolicy", { name: src.policy }) : t("policy.fromOperator", { name: src.policy });
              return (
                <tr key={k}>
                  <th scope="row" className="mono">{k}</th>
                  <td className="mono">{fmt(v)}</td>
                  <td>{from}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Sec>
  );
}
