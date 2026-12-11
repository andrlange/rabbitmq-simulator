/** Form controls for the inspector. Text and numbers commit on blur or Enter. */
import { type ReactNode, useId, useState } from "react";
import type { HeaderValue, Headers } from "../../engine/model";
import { InfoTip } from "../InfoTip";

/** Info topic of a field: the (i) button explains the option. */
type InfoProp = { info?: string };

function LabelRow({ label, htmlFor, info }: { label: string; htmlFor: string; info?: string }) {
  if (info === undefined) return <label htmlFor={htmlFor}>{label}</label>;
  return (
    <span className="label-row">
      <label htmlFor={htmlFor}>{label}</label>
      <InfoTip topic={info} title={label} />
    </span>
  );
}

export function Field({ label, hint, children, htmlFor, info }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor: string } & InfoProp) {
  return (
    <div className="field">
      <LabelRow label={label} htmlFor={htmlFor} info={info} />
      {children}
      {hint !== undefined && hint !== null && <p className="field-hint">{hint}</p>}
    </div>
  );
}

/** Local edit state that resets when the committed value changes from outside. */
function useDraft<T>(value: T): [T, (v: T) => void] {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  return [draft, setDraft];
}

export function TextField({ label, value, onCommit, mono, hint, disabled, placeholder, info }: {
  label: string; value: string; onCommit: (v: string) => void; mono?: boolean; hint?: ReactNode; disabled?: boolean; placeholder?: string;
} & InfoProp) {
  const id = useId();
  const [draft, setDraft] = useDraft(value);
  const commit = (): void => { if (draft !== value) onCommit(draft); };
  return (
    <Field label={label} hint={hint} htmlFor={id} info={info}>
      <input
        id={id} className={mono ? "inp mono" : "inp"} value={draft} disabled={disabled} placeholder={placeholder} spellCheck={false}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") commit(); else if (e.key === "Escape") setDraft(value); }}
      />
    </Field>
  );
}

export function NumberField({ label, value, onCommit, min = 0, max, step = 1, nullable, unit, hint, disabled, placeholder, info }: {
  label: string; value: number | null; onCommit: (v: number | null) => void; min?: number; max?: number; step?: number;
  nullable?: boolean; unit?: string; hint?: ReactNode; disabled?: boolean; placeholder?: string;
} & InfoProp) {
  const id = useId();
  const [draft, setDraft] = useDraft(value === null ? "" : String(value));
  const commit = (): void => {
    const trimmed = draft.trim();
    if (trimmed === "") {
      if (nullable) { if (value !== null) onCommit(null); } else setDraft(value === null ? "" : String(value));
      return;
    }
    const n = Number(trimmed.replace(",", "."));
    if (!Number.isFinite(n)) { setDraft(value === null ? "" : String(value)); return; }
    const clamped = Math.min(max ?? Infinity, Math.max(min, n));
    const rounded = step >= 1 ? Math.round(clamped) : clamped;
    setDraft(String(rounded));
    if (rounded !== value) onCommit(rounded);
  };
  return (
    <Field label={label} hint={hint} htmlFor={id} info={info}>
      <span className="inp-unit">
        <input
          id={id} className="inp mono" inputMode="decimal" value={draft} disabled={disabled} placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter") commit(); else if (e.key === "Escape") setDraft(value === null ? "" : String(value)); }}
        />
        {unit !== undefined && <span aria-hidden="true">{unit}</span>}
      </span>
    </Field>
  );
}

export interface Option<T extends string> {
  value: T;
  label: string;
  /** Reason shown when the option is not available in this version. */
  disabledReason?: string | null;
}

export function SelectField<T extends string>({ label, value, options, onChange, hint, disabled, info }: {
  label: string; value: T; options: Array<Option<T>>; onChange: (v: T) => void; hint?: ReactNode; disabled?: boolean;
} & InfoProp) {
  const id = useId();
  return (
    <Field label={label} hint={hint} htmlFor={id} info={info}>
      <select
        id={id} className="ctl" value={value} disabled={disabled}
        onChange={(e) => { const o = options.find((x) => x.value === e.target.value); if (o) onChange(o.value); }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={Boolean(o.disabledReason)}>
            {o.disabledReason ? `${o.label} (${o.disabledReason})` : o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function CheckField({ label, checked, onChange, hint, disabled, info }: {
  label: string; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode; disabled?: boolean;
} & InfoProp) {
  const id = useId();
  return (
    <div className="field check">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>{label}</label>
      {info !== undefined && <InfoTip topic={info} title={label} />}
      {hint !== undefined && hint !== null && <p className="field-hint">{hint}</p>}
    </div>
  );
}

function parseValue(raw: string): HeaderValue {
  const v = raw.trim();
  if (v === "true") return true;
  if (v === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

export function formatValue(v: HeaderValue): string {
  return typeof v === "string" ? v : JSON.stringify(v);
}

/** key=value per line. Numbers and true/false become typed values. */
export function KeyValueField({ label, value, onCommit, hint, omit = [], info }: {
  label: string; value: Headers; onCommit: (v: Headers) => void; hint?: ReactNode; omit?: string[];
} & InfoProp) {
  const id = useId();
  const text = Object.entries(value).filter(([k]) => !omit.includes(k)).map(([k, v]) => `${k}=${formatValue(v)}`).join("\n");
  const [draft, setDraft] = useDraft(text);
  const commit = (): void => {
    if (draft === text) return;
    const out: Headers = {};
    for (const [k, v] of Object.entries(value)) if (omit.includes(k)) out[k] = v;
    for (const line of draft.split("\n")) {
      const i = line.indexOf("=");
      if (i <= 0) continue;
      out[line.slice(0, i).trim()] = parseValue(line.slice(i + 1));
    }
    onCommit(out);
  };
  return (
    <Field label={label} hint={hint} htmlFor={id} info={info}>
      <textarea id={id} className="inp mono" rows={Math.max(2, draft.split("\n").length)} value={draft} spellCheck={false}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit} />
    </Field>
  );
}

/** One value per line. */
export function LinesField({ label, value, onCommit, hint, info, disabled }: {
  label: string; value: string[]; onCommit: (v: string[]) => void; hint?: ReactNode; disabled?: boolean;
} & InfoProp) {
  const id = useId();
  const text = value.join("\n");
  const [draft, setDraft] = useDraft(text);
  return (
    <Field label={label} hint={hint} htmlFor={id} info={info}>
      <textarea id={id} className="inp mono" rows={Math.max(2, value.length)} value={draft} spellCheck={false} disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== text) onCommit(draft.split("\n").map((l) => l.trim())); }} />
    </Field>
  );
}
