/**
 * Broker-side filters for AMQP 1.0 stream consumers.
 *
 * - Property filter expressions (4.1): every entry must match. Keys that name a message property
 *   (subject, message-id, correlation-id, …) filter the properties section, all others the
 *   application properties. String values starting with "&p:" match a prefix, "&s:" a suffix.
 *   https://www.rabbitmq.com/blog/2024/12/13/amqp-filter-expressions
 * - SQL filter expressions (4.2): a subset of the SQL syntax with three-valued logic: comparisons,
 *   arithmetic, AND/OR/NOT, LIKE (% and _), IN, IS [NOT] NULL and UTC(). Reserved words are
 *   uppercase; identifiers with special characters go in brackets. An expression longer than 4096
 *   characters or with more than 200 tokens is not applied.
 *   https://www.rabbitmq.com/blog/2025/09/23/sql-filter-expressions,
 *   https://www.rabbitmq.com/docs/stream-filtering
 *
 * Model note: the simulator's messages have no AMQP 1.0 subject; the routing key stands in for it.
 */
import type { Headers, HeaderValue, Message } from "./model";

type Value = string | number | boolean | null;

const PROPERTY_FIELDS: Record<string, (m: Message) => Value> = {
  "message-id": (m) => m.properties.messageId ?? null,
  "correlation-id": (m) => m.properties.correlationId ?? null,
  "reply-to": (m) => m.properties.replyTo ?? null,
  "content-type": (m) => m.properties.contentType ?? null,
  subject: (m) => m.routingKey,
  "creation-time": (m) => m.properties.timestamp ?? null,
};

const HEADER_FIELDS: Record<string, (m: Message) => Value> = {
  priority: (m) => m.properties.priority ?? 4,
  durable: (m) => m.properties.deliveryMode === 2,
};

const norm = (name: string): string => name.toLowerCase().replaceAll("_", "-");

function plain(v: HeaderValue | undefined): Value {
  if (v === undefined || v === null) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  return null;
}

/** Is this key a message property (properties section) rather than an application property? */
export function isPropertyKey(key: string): boolean {
  return PROPERTY_FIELDS[norm(key)] !== undefined;
}

function matchesValue(actual: Value, expected: HeaderValue): boolean {
  if (actual === null) return false;
  if (typeof expected === "string" && typeof actual === "string") {
    if (expected.startsWith("&p:")) return actual.startsWith(expected.slice(3));
    if (expected.startsWith("&s:")) return actual.endsWith(expected.slice(3));
    return actual === expected;
  }
  return actual === expected;
}

/** Property filter expressions: all entries must match. */
export function propertyFilterMatches(filter: Headers, m: Message): boolean {
  for (const [key, expected] of Object.entries(filter)) {
    const prop = PROPERTY_FIELDS[norm(key)];
    const actual = prop ? prop(m) : plain(m.properties.headers?.[key]);
    if (!matchesValue(actual, expected)) return false;
  }
  return true;
}

// ------------------------------------------------------------------ SQL

export const SQL_MAX_LENGTH = 4096;
export const SQL_MAX_TOKENS = 200;

type Token =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "id"; v: string }
  | { t: "kw"; v: string }
  | { t: "op"; v: string };

const KEYWORDS = new Set(["AND", "OR", "NOT", "LIKE", "IN", "IS", "NULL", "TRUE", "FALSE", "ESCAPE", "UTC"]);

export class SqlError extends Error {}

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i] ?? "";
    if (/\s/.test(c)) { i++; continue; }
    if (c === "'") {
      let s = "";
      i++;
      for (;;) {
        if (i >= src.length) throw new SqlError("unterminated string");
        if (src[i] === "'" && src[i + 1] === "'") { s += "'"; i += 2; continue; }
        if (src[i] === "'") { i++; break; }
        s += src[i];
        i++;
      }
      out.push({ t: "str", v: s });
      continue;
    }
    if (c === "[") {
      const end = src.indexOf("]", i);
      if (end < 0) throw new SqlError("unterminated identifier");
      out.push({ t: "id", v: src.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    const num = /^\d+(\.\d+)?([eE][+-]?\d+)?/.exec(src.slice(i));
    if (num) {
      out.push({ t: "num", v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_.-]*/.exec(src.slice(i));
    if (word) {
      const w = word[0];
      out.push(KEYWORDS.has(w) ? { t: "kw", v: w } : { t: "id", v: w });
      i += w.length;
      continue;
    }
    const op = /^(<>|!=|<=|>=|[=<>+\-*/%(),])/.exec(src.slice(i));
    if (op) {
      out.push({ t: "op", v: op[0] === "!=" ? "<>" : op[0] });
      i += op[0].length;
      continue;
    }
    throw new SqlError(`unexpected character '${c}'`);
  }
  return out;
}

type Node =
  | { k: "lit"; v: Value }
  | { k: "field"; name: string }
  | { k: "utc" }
  | { k: "not"; e: Node }
  | { k: "neg"; e: Node }
  | { k: "bin"; op: string; a: Node; b: Node }
  | { k: "like"; e: Node; pattern: string; escape: string | null; not: boolean }
  | { k: "in"; e: Node; list: Value[]; not: boolean }
  | { k: "null"; e: Node; not: boolean };

class Parser {
  private i = 0;
  constructor(private readonly toks: Token[]) {}

  parse(): Node {
    const n = this.or();
    if (this.i < this.toks.length) throw new SqlError("unexpected input after expression");
    return n;
  }

  private peek(): Token | undefined {
    return this.toks[this.i];
  }

  private eat(t: Token["t"], v?: string): boolean {
    const x = this.toks[this.i];
    if (x && x.t === t && (v === undefined || x.v === v)) { this.i++; return true; }
    return false;
  }

  private expect(t: Token["t"], v: string): void {
    if (!this.eat(t, v)) throw new SqlError(`expected ${v}`);
  }

  private or(): Node {
    let a = this.and();
    while (this.eat("kw", "OR")) a = { k: "bin", op: "OR", a, b: this.and() };
    return a;
  }

  private and(): Node {
    let a = this.not();
    while (this.eat("kw", "AND")) a = { k: "bin", op: "AND", a, b: this.not() };
    return a;
  }

  private not(): Node {
    if (this.eat("kw", "NOT")) return { k: "not", e: this.not() };
    return this.predicate();
  }

  private predicate(): Node {
    const e = this.additive();
    if (this.eat("kw", "IS")) {
      const not = this.eat("kw", "NOT");
      this.expect("kw", "NULL");
      return { k: "null", e, not };
    }
    const not = this.eat("kw", "NOT");
    if (this.eat("kw", "LIKE")) {
      const p = this.peek();
      if (p?.t !== "str") throw new SqlError("LIKE needs a string pattern");
      this.i++;
      let escape: string | null = null;
      if (this.eat("kw", "ESCAPE")) {
        const x = this.peek();
        if (x?.t !== "str" || x.v.length !== 1) throw new SqlError("ESCAPE needs one character");
        this.i++;
        escape = x.v;
      }
      return { k: "like", e, pattern: p.v, escape, not };
    }
    if (this.eat("kw", "IN")) {
      this.expect("op", "(");
      const list: Value[] = [];
      do {
        const x = this.peek();
        if (x?.t !== "str" && x?.t !== "num") throw new SqlError("IN needs literals");
        this.i++;
        list.push(x.v);
      } while (this.eat("op", ","));
      this.expect("op", ")");
      return { k: "in", e, list, not };
    }
    if (not) throw new SqlError("NOT must be followed by LIKE or IN here");
    for (const op of ["=", "<>", "<=", ">=", "<", ">"]) {
      if (this.eat("op", op)) return { k: "bin", op, a: e, b: this.additive() };
    }
    return e;
  }

  private additive(): Node {
    let a = this.multiplicative();
    for (;;) {
      if (this.eat("op", "+")) a = { k: "bin", op: "+", a, b: this.multiplicative() };
      else if (this.eat("op", "-")) a = { k: "bin", op: "-", a, b: this.multiplicative() };
      else return a;
    }
  }

  private multiplicative(): Node {
    let a = this.unary();
    for (;;) {
      const op = ["*", "/", "%"].find((o) => this.eat("op", o));
      if (op === undefined) return a;
      a = { k: "bin", op, a, b: this.unary() };
    }
  }

  private unary(): Node {
    if (this.eat("op", "-")) return { k: "neg", e: this.unary() };
    if (this.eat("op", "+")) return this.unary();
    return this.primary();
  }

  private primary(): Node {
    const x = this.peek();
    if (!x) throw new SqlError("unexpected end of expression");
    this.i++;
    if (x.t === "num" || x.t === "str") return { k: "lit", v: x.v };
    if (x.t === "id") return { k: "field", name: x.v };
    if (x.t === "kw" && (x.v === "TRUE" || x.v === "FALSE")) return { k: "lit", v: x.v === "TRUE" };
    if (x.t === "kw" && x.v === "NULL") return { k: "lit", v: null };
    if (x.t === "kw" && x.v === "UTC") {
      this.expect("op", "(");
      this.expect("op", ")");
      return { k: "utc" };
    }
    if (x.t === "op" && x.v === "(") {
      const n = this.or();
      this.expect("op", ")");
      return n;
    }
    throw new SqlError(`unexpected '${x.v}'`);
  }
}

export interface SqlFilter {
  matches: (m: Message, now: number) => boolean;
}

/** Compiles an SQL filter expression; throws SqlError when it cannot be applied. */
export function compileSql(src: string): SqlFilter {
  if (src.length > SQL_MAX_LENGTH) throw new SqlError(`longer than ${SQL_MAX_LENGTH} characters`);
  const toks = tokenize(src);
  if (toks.length > SQL_MAX_TOKENS) throw new SqlError(`more than ${SQL_MAX_TOKENS} tokens`);
  const ast = new Parser(toks).parse();
  return { matches: (m, now) => evaluate(ast, m, now) === true };
}

function field(name: string, m: Message): Value {
  const dot = name.indexOf(".");
  if (dot > 0) {
    const section = name.slice(0, dot).toLowerCase();
    const key = norm(name.slice(dot + 1));
    if (section === "properties" || section === "p") return PROPERTY_FIELDS[key]?.(m) ?? null;
    if (section === "header" || section === "h") return HEADER_FIELDS[key]?.(m) ?? null;
    if (section === "application_properties" || section === "a") return plain(m.properties.headers?.[name.slice(dot + 1)]);
  }
  return plain(m.properties.headers?.[name]);
}

function likeRegExp(pattern: string, escape: string | null): RegExp {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i] ?? "";
    if (escape !== null && c === escape && i + 1 < pattern.length) {
      re += (pattern[++i] ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (c === "%") re += ".*";
    else if (c === "_") re += ".";
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "s");
}

/** Three-valued logic: null stands for unknown. */
function evaluate(n: Node, m: Message, now: number): Value {
  switch (n.k) {
    case "lit": return n.v;
    case "field": return field(n.name, m);
    case "utc": return now;
    case "neg": {
      const v = evaluate(n.e, m, now);
      return typeof v === "number" ? -v : null;
    }
    case "not": {
      const v = evaluate(n.e, m, now);
      return typeof v === "boolean" ? !v : null;
    }
    case "null": {
      const isNull = evaluate(n.e, m, now) === null;
      return n.not ? !isNull : isNull;
    }
    case "like": {
      const v = evaluate(n.e, m, now);
      if (typeof v !== "string") return null;
      const r = likeRegExp(n.pattern, n.escape).test(v);
      return n.not ? !r : r;
    }
    case "in": {
      const v = evaluate(n.e, m, now);
      if (v === null) return null;
      const r = n.list.includes(v);
      return n.not ? !r : r;
    }
    case "bin": return binary(n.op, n.a, n.b, m, now);
    default: return null;
  }
}

function binary(op: string, an: Node, bn: Node, m: Message, now: number): Value {
  if (op === "AND" || op === "OR") {
    const a = evaluate(an, m, now);
    const b = evaluate(bn, m, now);
    const ab = typeof a === "boolean" ? a : null;
    const bb = typeof b === "boolean" ? b : null;
    if (op === "AND") return ab === false || bb === false ? false : ab === true && bb === true ? true : null;
    return ab === true || bb === true ? true : ab === false && bb === false ? false : null;
  }
  const a = evaluate(an, m, now);
  const b = evaluate(bn, m, now);
  if (a === null || b === null) return null;
  if (["+", "-", "*", "/", "%"].includes(op)) {
    if (typeof a !== "number" || typeof b !== "number") return null;
    if ((op === "/" || op === "%") && b === 0) return null;
    return op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : op === "/" ? a / b : a % b;
  }
  if (typeof a !== typeof b) return null;
  switch (op) {
    case "=": return a === b;
    case "<>": return a !== b;
    case "<": return a < b;
    case "<=": return a <= b;
    case ">": return a > b;
    case ">=": return a >= b;
    default: return null;
  }
}
