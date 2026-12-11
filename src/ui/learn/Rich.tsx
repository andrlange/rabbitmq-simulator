import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

const TOKEN = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)\s]+\))/g;

/** Turns a link target from the content into an href: "learn:streams/offsets" → "#/learn/streams/offsets". */
export function learnHref(target: string): string | null {
  if (target.startsWith("learn:")) return `#/learn/${target.slice("learn:".length)}`;
  if (target.startsWith("https://")) return target;
  return null;
}

/** Inline markup used by the learning content: `code`, **bold** and [label](target). */
export function Rich({ text }: { text: string }) {
  const { t } = useTranslation();
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index;
    if (at > last) out.push(text.slice(last, at));
    const [whole, code, bold, link] = m;
    if (code !== undefined) out.push(<code key={at}>{code.slice(1, -1)}</code>);
    else if (bold !== undefined) out.push(<strong key={at}>{bold.slice(2, -2)}</strong>);
    else if (link !== undefined) {
      const split = link.indexOf("](");
      const label = link.slice(1, split);
      const href = learnHref(link.slice(split + 2, -1));
      if (href === null) out.push(label);
      else if (href.startsWith("#")) out.push(<a key={at} href={href}>{label}</a>);
      else {
        out.push(
          <a key={at} href={href} target="_blank" rel="noopener noreferrer">
            {label}<span className="sr-only"> ({t("learn.newTab")})</span>
          </a>,
        );
      }
    }
    last = at + whole.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

/** Plain text without markup, for aria labels and live-region announcements. */
export function plain(text: string): string {
  return text.replace(TOKEN, (whole, code: string | undefined, bold: string | undefined) => {
    if (code !== undefined) return code.slice(1, -1);
    if (bold !== undefined) return bold.slice(2, -2);
    return whole.slice(1, whole.indexOf("]("));
  });
}
