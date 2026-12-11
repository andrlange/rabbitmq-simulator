import { useEffect, useState } from "react";

export const ROUTES = ["topology", "streams", "cluster", "versions"] as const;
export type Route = (typeof ROUTES)[number];

function isRoute(v: string): v is Route {
  return (ROUTES as readonly string[]).includes(v);
}

function parse(hash: string): Route {
  const name = hash.replace(/^#\/?/, "");
  return isRoute(name) ? name : "topology";
}

/** Hash-based routing: works from file:// and on any static host. */
export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parse(location.hash));
  useEffect(() => {
    const onChange = (): void => setRoute(parse(location.hash));
    addEventListener("hashchange", onChange);
    return () => removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
