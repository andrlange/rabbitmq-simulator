import type { Arguments, HeaderValue, Headers } from "../model";

export type XMatch = "all" | "any" | "all-with-x" | "any-with-x";

export const X_MATCH_VALUES: readonly XMatch[] = ["all", "any", "all-with-x", "any-with-x"];

function equal(a: HeaderValue, b: HeaderValue): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => {
      const w = b[i];
      return w !== undefined && equal(v, w);
    });
  }
  if (isRecord(a) && isRecord(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => {
      const x = a[k];
      const y = b[k];
      return x !== undefined && y !== undefined && equal(x, y);
    });
  }
  return false;
}

function isRecord(v: HeaderValue): v is { readonly [key: string]: HeaderValue } {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/**
 * Headers exchange matching. Binding arguments are compared with message headers.
 * - "all"/"any" ignore binding arguments starting with "x-".
 * - "all-with-x"/"any-with-x" (3.10+) include them.
 * - A binding argument with value null only requires the header to be present.
 * - With no arguments to compare, "all" matches and "any" does not.
 */
export function headersMatch(bindingArgs: Arguments, headers: Headers | undefined): boolean {
  const raw = bindingArgs["x-match"];
  const xMatch = typeof raw === "string" ? raw : "all";
  const withX = xMatch === "all-with-x" || xMatch === "any-with-x";
  const any = xMatch === "any" || xMatch === "any-with-x";
  const h = headers ?? {};

  const checks = Object.entries(bindingArgs).filter(([k]) => k !== "x-match" && (withX || !k.startsWith("x-")));
  if (checks.length === 0) return !any;

  const hit = ([k, v]: [string, HeaderValue]): boolean => {
    const hv = h[k];
    return hv !== undefined && (v === null || equal(v, hv));
  };
  return any ? checks.some(hit) : checks.every(hit);
}
