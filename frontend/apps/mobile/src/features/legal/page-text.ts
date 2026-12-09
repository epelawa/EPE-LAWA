/**
 * Legal pages as editable text. Staff edit the *whole* page in Admin (website or
 * app); the saved text replaces the written page everywhere, with the same
 * headings, lists and date, never as a separate note.
 *
 * Format (same as the website's editor): "## Heading", "### Sub-heading",
 * "- item" / "1. item" lists, **bold**, *italic*, [link](/privacy or https://…),
 * paragraphs separated by a blank line, and "**Last updated:** 10 December 2026".
 */
import type { LegalBlock, LegalInline } from "./html";

/** A saved edit counts as a full page only with real section headings (shorter text is ignored). */
export function isFullPageText(text: string | null | undefined): text is string {
  const body = (text ?? "").trim();
  return body.length >= 200 && /^##\s/m.test(body);
}

const INLINE = /\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\]\n]{1,300})\]\((https:\/\/[^)\s]{1,600}|\/(?!\/)[^)\s]{0,600}|mailto:[^)\s]{1,300})\)/g;

export function inlineParts(text: string): LegalInline[] {
  const parts: LegalInline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ text: text.slice(last, index) });
    if (match[1] !== undefined) parts.push({ text: match[1], strong: true });
    else if (match[2] !== undefined) parts.push({ text: match[2] });
    else parts.push({ text: match[3]!, href: match[4]! });
    last = index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts.filter((part) => part.text.length > 0);
}

/** Page text → app blocks, plus the "Last updated" date when the text has one. */
export function pageTextToBlocks(text: string): { updated: string | null; blocks: LegalBlock[] } {
  const blocks: LegalBlock[] = [];
  let updated: string | null = null;
  for (const raw of text.replace(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    const lines = raw.split("\n").map((line) => line.trim()).filter(Boolean);
    let paragraph: string[] = [];
    const flush = () => {
      if (!paragraph.length) return;
      const joined = paragraph.join(" ");
      const dated = /^\*\*Last updated:?\*\*\s*(.+)$/i.exec(joined);
      if (dated) updated = dated[1]!.trim();
      else blocks.push({ kind: "p", parts: inlineParts(joined) });
      paragraph = [];
    };
    for (const line of lines) {
      const heading = /^(#{2,3})\s+(.+)$/.exec(line);
      const item = /^(?:[-•*]|\d{1,2}[.)])\s+(.+)$/.exec(line);
      if (heading) {
        flush();
        blocks.push({ kind: heading[1]!.length === 2 ? "h2" : "h3", parts: [{ text: heading[2]!.replace(/\*\*/g, "").trim() }] });
      } else if (item) {
        flush();
        blocks.push({ kind: "li", parts: inlineParts(item[1]!) });
      } else {
        paragraph.push(line.replace(/^>\s?/, ""));
      }
    }
    flush();
  }
  return { updated, blocks: blocks.slice(0, 600) };
}

function partText(part: LegalInline): string {
  const text = part.text.replace(/\s+/g, " ");
  if (part.href) return `[${text.trim()}](${part.href})`;
  if (part.strong && text.trim()) {
    const lead = /^\s*/.exec(text)![0];
    const tail = /\s*$/.exec(text)![0];
    return `${lead}**${text.trim()}**${tail}`;
  }
  return text;
}

/** App blocks → page text, so the editors open with the full current page. */
export function blocksToPageText(blocks: LegalBlock[], updated?: string | null): string {
  const out: string[] = [];
  if (updated) out.push(`**Last updated:** ${updated}`);
  let list: string[] = [];
  const flushList = () => {
    if (list.length) out.push(list.join("\n"));
    list = [];
  };
  for (const block of blocks) {
    const text = block.parts.map(partText).join("").trim();
    if (!text) continue;
    if (block.kind === "li") {
      list.push(`- ${text}`);
      continue;
    }
    flushList();
    if (block.kind === "h2") out.push(`## ${block.parts.map((p) => p.text).join("").trim()}`);
    else if (block.kind === "h3") out.push(`### ${block.parts.map((p) => p.text).join("").trim()}`);
    else out.push(text);
  }
  flushList();
  return out.join("\n\n");
}
