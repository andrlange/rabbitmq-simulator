/** Inline markup used by the learning content: `code`, **bold** and [label](target). */
const TOKEN = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)\s]+\))/g;

export type Inline =
  | { kind: "text" | "code" | "bold"; text: string }
  | { kind: "link"; text: string; target: string };

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const [whole, code, bold] = m;
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    if (code !== undefined) out.push({ kind: "code", text: code.slice(1, -1) });
    else if (bold !== undefined) out.push({ kind: "bold", text: bold.slice(2, -2) });
    else {
      const split = whole.indexOf("](");
      out.push({ kind: "link", text: whole.slice(1, split), target: whole.slice(split + 2, -1) });
    }
    last = m.index + whole.length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

/** Plain text without markup, for aria labels, descriptions and live-region announcements. */
export function plain(text: string): string {
  return parseInline(text).map((i) => i.text).join("");
}
