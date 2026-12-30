import { useTranslation } from "react-i18next";
import { parseInline } from "./markup";

export { plain } from "./markup";

/** Turns a link target from the content into an href: "learn:streams/offsets" → "#/learn/streams/offsets". */
export function learnHref(target: string): string | null {
  if (target.startsWith("learn:")) return `#/learn/${target.slice("learn:".length)}`;
  if (target.startsWith("https://")) return target;
  return null;
}

/** Renders the inline markup of the learning content. */
export function Rich({ text }: { text: string }) {
  const { t } = useTranslation();
  return (
    <>
      {parseInline(text).map((part, i) => {
        if (part.kind !== "link") {
          if (part.kind === "code") return <code key={i}>{part.text}</code>;
          return part.kind === "bold" ? <strong key={i}>{part.text}</strong> : part.text;
        }
        const href = learnHref(part.target);
        if (href === null) return part.text;
        if (href.startsWith("#")) return <a key={i} href={href}>{part.text}</a>;
        return (
          <a key={i} href={href} target="_blank" rel="noopener noreferrer">
            {part.text}<span className="sr-only"> ({t("learn.newTab")})</span>
          </a>
        );
      })}
    </>
  );
}
