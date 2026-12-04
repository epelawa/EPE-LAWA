/**
 * Turns the website's legal page HTML into plain, typed blocks the app renders
 * natively. Only the page's main article is read; scripts, styles, images and
 * attributes are discarded, so nothing executable or remote ever reaches the
 * screen. Links keep their text and their href (site-relative, https or mailto).
 */

export type LegalInline = { text: string; href?: string; strong?: boolean };
export type LegalBlock = { kind: "h2" | "h3" | "p" | "li"; parts: LegalInline[] };

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "\u2019",
  lsquo: "\u2018",
  rdquo: "\u201D",
  ldquo: "\u201C",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  middot: "\u00B7",
  copy: "\u00A9",
};

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1]?.toLowerCase() === "x" ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/**
 * The main legal article: `<article class="info-content">…</article>` on the
 * website's information pages. Pages without that layout (About) fall back to
 * the page's `<main id="main">`, which never includes the header or footer.
 */
export function extractArticle(html: string): string | null {
  const start = html.search(/<article[^>]*class="[^"]*info-content[^"]*"[^>]*>/i);
  if (start >= 0) {
    const end = html.indexOf("</article>", start);
    return end < 0 ? null : html.slice(start, end);
  }
  const main = html.search(/<main[^>]*id="main"[^>]*>/i);
  if (main < 0) return null;
  const close = html.indexOf("</main>", main);
  return close < 0 ? null : html.slice(main, close);
}

function safeHref(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const href = decodeEntities(raw.trim());
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  if (/^https:\/\//i.test(href)) return href;
  if (/^mailto:/i.test(href)) return href;
  return undefined;
}

const BLOCK_TAGS = new Set(["h2", "h3", "p", "li"]);

export function parseLegalHtml(html: string): LegalBlock[] {
  const article = extractArticle(html);
  if (!article) return [];
  const cleaned = article
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|svg|template|nav|aside)[\s\S]*?<\/\1>/gi, "");
  const blocks: LegalBlock[] = [];
  let current: LegalBlock | null = null;
  let href: string | undefined;
  let strong = 0;

  const flush = () => {
    if (!current) return;
    const parts = current.parts.filter((part) => part.text.trim());
    if (parts.length) {
      parts[0] = { ...parts[0]!, text: parts[0]!.text.replace(/^\s+/, "") };
      const last = parts.length - 1;
      parts[last] = { ...parts[last]!, text: parts[last]!.text.replace(/\s+$/, "") };
      blocks.push({ kind: current.kind, parts });
    }
    current = null;
  };

  for (const token of cleaned.split(/(<[^>]+>)/g)) {
    if (!token) continue;
    if (token.startsWith("<")) {
      const match = /^<\s*(\/)?\s*([a-z0-9]+)([^>]*)>/i.exec(token);
      if (!match) continue;
      const closing = Boolean(match[1]);
      const tag = match[2]!.toLowerCase();
      if (BLOCK_TAGS.has(tag)) {
        if (closing) {
          if (current?.kind === tag) flush();
        } else {
          // A new block closes an unterminated one (e.g. <p> inside <li>).
          if (current && current.kind !== "li") flush();
          if (!current) current = { kind: tag as LegalBlock["kind"], parts: [] };
        }
      } else if (tag === "a") {
        href = closing ? undefined : safeHref(/href\s*=\s*"([^"]*)"/i.exec(match[3] ?? "")?.[1]);
      } else if (tag === "strong" || tag === "b") {
        strong = Math.max(0, strong + (closing ? -1 : 1));
      } else if (tag === "br" && current) {
        current.parts.push({ text: "\n" });
      }
      continue;
    }
    if (!current) continue;
    const text = decodeEntities(token.replace(/\s+/g, " "));
    if (!text) continue;
    current.parts.push({ text, ...(href ? { href } : {}), ...(strong > 0 ? { strong: true } : {}) });
  }
  flush();
  return blocks;
}
