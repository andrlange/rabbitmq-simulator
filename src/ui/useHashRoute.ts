import { useEffect, useState } from "react";

export const ROUTES = ["topology", "streams", "cluster", "throughput", "learn", "versions"] as const;
export type Route = (typeof ROUTES)[number];

function isRoute(v: string): v is Route {
  return (ROUTES as readonly string[]).includes(v);
}

/** Splits `#/learn/streams/offsets` into ["learn", "streams", "offsets"]. */
export function hashSegments(hash: string): string[] {
  return hash.replace(/^#\/?/, "").split("/").filter((s) => s !== "").map((s) => decodeURIComponent(s));
}

function parse(hash: string): Route {
  const first = hashSegments(hash)[0] ?? "";
  return isRoute(first) ? first : "topology";
}

function useHash(): string {
  const [hash, setHash] = useState<string>(() => location.hash);
  useEffect(() => {
    const onChange = (): void => setHash(location.hash);
    addEventListener("hashchange", onChange);
    return () => removeEventListener("hashchange", onChange);
  }, []);
  return hash;
}

/** Hash-based routing: works from file:// and on any static host. */
export function useHashRoute(): Route {
  return parse(useHash());
}

/** The route's sub-path, e.g. ["streams", "offsets"] for `#/learn/streams/offsets`. */
export function useHashPath(): string[] {
  return hashSegments(useHash()).slice(1);
}

/** Changes the hash without adding a history entry (slide changes, section highlights). */
export function replaceHash(hash: string): void {
  history.replaceState(null, "", hash);
  dispatchEvent(new HashChangeEvent("hashchange"));
}
