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
    return (block.content ?? []).map((inline) => {
      if (inline.type !== "text" || (inline.marks && inline.marks.length)) rich = true;
      return inline.text ?? "";
    }).join("");
  });
  return { text: paragraphs.filter(Boolean).join("\n\n"), rich };
}
