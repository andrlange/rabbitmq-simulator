import { useEffect, useState } from "react";

/** Phone layout, same breakpoint as the stylesheets. */
export const PHONE = "(max-width: 720px)";

/** True while the media query matches. */
export function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const on = (): void => setMatch(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return match;
}
