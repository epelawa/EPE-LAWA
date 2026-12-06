/** Story bodies are saved as a document (paragraphs, headings, marks); the app edits plain paragraphs. */

/** Plain text of a story body, and whether it has formatting plain text would lose. */
export function bodyToText(body: unknown): { text: string; rich: boolean } {
  if (typeof body === "string") return { text: body, rich: false };
  const doc = body as { content?: unknown[] } | null;
  if (!doc || !Array.isArray(doc.content)) return { text: "", rich: false };
  let rich = false;
  const paragraphs = doc.content.map((node) => {
    const block = node as { type?: string; content?: Array<{ type?: string; text?: string; marks?: unknown[] }> };
    if (block.type !== "paragraph") rich = true;
    // Lists, quotes and the like hold blocks, not text: keep every line of them.
    if ((block.content ?? []).some((inline) => inline.type !== "text" && inline.type !== "hardBreak")) return nestedText(block);
    return (block.content ?? []).map((inline) => {
      if (inline.type !== "text" || (inline.marks && inline.marks.length)) rich = true;
      return inline.text ?? (inline.type === "hardBreak" ? "\n" : "");
    }).join("");
  });
  return { text: paragraphs.filter(Boolean).join("\n\n"), rich };
}

/** Text inside nested blocks (list → item → paragraph → text), one line per block. */
function nestedText(node: unknown, depth = 0): string {
  if (!node || typeof node !== "object" || depth > 12) return "";
  const block = node as { type?: string; text?: unknown; content?: unknown[] };
  if (typeof block.text === "string") return block.text;
  if (!Array.isArray(block.content)) return block.type === "hardBreak" ? "\n" : "";
  const parts = block.content.map((child) => nestedText(child, depth + 1));
  const isBlockList = block.content.some((child) => {
    const type = (child as { type?: string } | null)?.type;
    return type !== undefined && type !== "text" && type !== "hardBreak";
  });
  return parts.filter((part) => part !== "").join(isBlockList ? "\n" : "");
}
