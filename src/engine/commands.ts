/**
 * The scenario as shell commands for a real broker: `rabbitmqadmin` (v1, the Python tool of the
 * management plugin) declares exchanges, queues and bindings; `rabbitmqctl` sets policies,
 * operator policies and the shovel/federation parameters. Everything is derived from the
 * definitions.json export, so both exports always agree.
 * https://www.rabbitmq.com/docs/management-cli
 * https://www.rabbitmq.com/docs/parameters
 */
import { toDefinitions } from "./definitions";
import type { Scenario } from "./scenario";

/** POSIX single-quote quoting: safe for any value. */
export function shellQuote(v: string): string {
  return /^[A-Za-z0-9_.,:/@%+=-]+$/.test(v) ? v : `'${v.replaceAll("'", `'\\''`)}'`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function records(v: unknown): Array<Record<string, unknown>> {
  return Array.isArray(v) ? v.filter(isRecord) : [];
}

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "");
const json = (v: unknown): string => JSON.stringify(v ?? {});

function hasKeys(v: unknown): boolean {
  return isRecord(v) && Object.keys(v).length > 0;
}

function policyLine(cmd: string, p: Record<string, unknown>): string {
  return [
    "rabbitmqctl", cmd, "-p", shellQuote(str(p["vhost"])), "--priority", str(p["priority"] ?? 0),
    "--apply-to", shellQuote(str(p["apply-to"] ?? "all")), shellQuote(str(p["name"])), shellQuote(str(p["pattern"])), shellQuote(json(p["definition"])),
  ].join(" ");
}

/** A bash script that recreates the scenario's topology (one cluster) on a broker. */
export function toCommands(full: Scenario, site: string | null = null): string {
  const d = toDefinitions(full, site);
  const out: string[] = [
    "#!/bin/sh",
    `# RabbitMQ Simulator: topology for RabbitMQ ${full.rabbitmqVersion}`,
    "# Declarations use rabbitmqadmin v1 (shipped with the management plugin). rabbitmqadmin v2",
    "# uses a different syntax; the definitions.json export imports on every version.",
    "# Add connection options (--host, --port, --username ...) to each rabbitmqadmin call as needed.",
    "set -e",
  ];
  const exchanges = records(d["exchanges"]);
  if (exchanges.length > 0) out.push("", "# Exchanges");
  for (const x of exchanges) {
    const args = [
      "rabbitmqadmin", `--vhost=${shellQuote(str(x["vhost"]))}`, "declare", "exchange", shellQuote(`name=${str(x["name"])}`), shellQuote(`type=${str(x["type"])}`),
      `durable=${str(x["durable"])}`, `auto_delete=${str(x["auto_delete"])}`, `internal=${str(x["internal"])}`,
    ];
    if (hasKeys(x["arguments"])) args.push(shellQuote(`arguments=${json(x["arguments"])}`));
    out.push(args.join(" "));
  }
  const queues = records(d["queues"]);
  if (queues.length > 0) out.push("", "# Queues and streams");
  for (const q of queues) {
    const args = [
      "rabbitmqadmin", `--vhost=${shellQuote(str(q["vhost"]))}`, "declare", "queue", shellQuote(`name=${str(q["name"])}`),
      `durable=${str(q["durable"])}`, `auto_delete=${str(q["auto_delete"])}`,
    ];
    if (hasKeys(q["arguments"])) args.push(shellQuote(`arguments=${json(q["arguments"])}`));
    out.push(args.join(" "));
  }
  const bindings = records(d["bindings"]);
  if (bindings.length > 0) out.push("", "# Bindings");
  for (const b of bindings) {
    const args = [
      "rabbitmqadmin", `--vhost=${shellQuote(str(b["vhost"]))}`, "declare", "binding", shellQuote(`source=${str(b["source"])}`),
      shellQuote(`destination=${str(b["destination"])}`), `destination_type=${str(b["destination_type"])}`, shellQuote(`routing_key=${str(b["routing_key"])}`),
    ];
    if (hasKeys(b["arguments"])) args.push(shellQuote(`arguments=${json(b["arguments"])}`));
    out.push(args.join(" "));
  }
  const parameters = records(d["parameters"]);
  if (parameters.length > 0) out.push("", "# Shovels and federation upstreams");
  for (const p of parameters) {
    out.push(["rabbitmqctl", "set_parameter", "-p", shellQuote(str(p["vhost"])), shellQuote(str(p["component"])), shellQuote(str(p["name"])), shellQuote(json(p["value"]))].join(" "));
  }
  const policies = records(d["policies"]);
  if (policies.length > 0) out.push("", "# Policies");
  for (const p of policies) out.push(policyLine("set_policy", p));
  const operator = records(d["operator_policies"]);
  if (operator.length > 0) out.push("", "# Operator policies");
  for (const p of operator) out.push(policyLine("set_operator_policy", p));
  return `${out.join("\n")}\n`;
}

/** Policies and operator policies as JSON, in the definitions.json shape. */
export function toPolicyJson(full: Scenario, site: string | null = null): string {
  const d = toDefinitions(full, site);
  return `${JSON.stringify({ policies: d["policies"] ?? [], operator_policies: d["operator_policies"] ?? [] }, null, 2)}\n`;
}
