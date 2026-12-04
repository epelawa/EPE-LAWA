/**
 * Plain-text views of a story body (Tiptap/ProseMirror JSON or a legacy
 * string) for read-aloud and quote sharing. Pure: no React, no Expo.
 */

type Node = { type?: unknown; text?: unknown; content?: unknown };

export function nodeText(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const node = value as Node;
  if (typeof node.text === "string") return node.text;
  if (node.type === "hardBreak") return " ";
  return Array.isArray(node.content) ? node.content.map(nodeText).join("") : "";
}

/** Paragraph-level text of a body, in reading order (headings, list items and quotes included). */
export function bodyParagraphs(body: unknown): string[] {
  if (typeof body === "string") return body.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (!body || typeof body !== "object") return [];
  const doc = body as Node;
  if (doc.type !== "doc" || !Array.isArray(doc.content)) return [];
  const out: string[] = [];
  const walk = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    const node = value as Node;
    if (node.type === "paragraph" || node.type === "heading" || node.type === "listItem") {
      const text = nodeText(node).replace(/\s+/g, " ").trim();
      if (text) out.push(text);
      return;
    }
    if (node.type === "image" || node.type === "horizontalRule") return;
    if (Array.isArray(node.content)) node.content.forEach(walk);
  };
  doc.content.forEach(walk);
  return out;
}

/**
 * Splits text into utterances the Android TTS engine accepts (≈4000 chars max),
 * breaking at sentence ends so the voice never stops mid-sentence.
 */
export function speechChunks(parts: string[], max = 3500): string[] {
  const chunks: string[] = [];
  let current = "";
  const push = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };
  for (const part of parts) {
    const sentences = part.match(/[^.!?]+[.!?]+["”’)]?\s*|[^.!?]+$/g) ?? [part];
    for (const sentence of sentences) {
      if (sentence.length > max) {
        push();
        for (let i = 0; i < sentence.length; i += max) chunks.push(sentence.slice(i, i + max).trim());
        continue;
      }
      if (current.length + sentence.length + 1 > max) push();
      current += `${sentence.trim()} `;
    }
    current += "\n";
  }
  push();
  return chunks.filter(Boolean);
}

/** A share-ready quote: trimmed to a readable length with the story title and link. */
export function quoteText(quote: string, title: string, url: string, max = 280): string {
  const clean = quote.replace(/\s+/g, " ").trim();
  const cut = clean.length > max ? `${clean.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : clean;
  return `“${cut}”\n\n— ${title}\n${url}`;
}
