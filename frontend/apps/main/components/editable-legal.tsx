import type { ReactNode } from "react";
import { publicDb } from "../lib/supabase-public";
import { renderInlineText } from "../lib/structured-text";

/**
 * The text of a legal page. The written page (children) is the default. When staff
 * edit the page in Admin → Legal pages (or the app's Site & legal pages screen), the
 * saved text *is* the page: it replaces the default and is rendered with exactly the
 * same headings, lists, summary box and date styling, never as a separate note.
 * Clearing the text in Admin brings the written page back.
 */
export type EditablePageKey = "terms" | "privacy" | "guidelines";

async function savedText(page: EditablePageKey): Promise<string | null> {
  try {
    const { data, error } = await publicDb().from("site_pages").select("body").eq("page", page).maybeSingle();
    if (error || !data) return null;
    const body = ((data as { body?: string | null }).body ?? "").trim();
    // A page edit always contains section headings; anything shorter is not a full page.
    return body.length >= 200 && /^##\s/m.test(body) ? body : null;
  } catch {
    return null;
  }
}

const GLANCE = /^(at a glance|key points|the short version|in short|summary)$/i;

type Block =
  | { kind: "h2" | "h3"; text: string }
  | { kind: "p"; text: string }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "quote"; lines: string[] };

/** Markdown-style page text → blocks: ## / ### headings, - and 1. lists, > quotes, paragraphs. */
export function parsePageText(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    const lines = raw.split("\n").map((line) => line.trim()).filter(Boolean);
    let i = 0;
    while (i < lines.length) {
      const line = lines[i]!;
      const heading = /^(#{2,3})\s+(.+)$/.exec(line);
      if (heading) {
        blocks.push({ kind: heading[1]!.length === 2 ? "h2" : "h3", text: heading[2]!.trim() });
        i += 1;
        continue;
      }
      if (/^[-•*]\s+/.test(line) || /^\d{1,2}[.)]\s+/.test(line)) {
        const ordered = /^\d/.test(line);
        const items: string[] = [];
        while (i < lines.length && (ordered ? /^\d{1,2}[.)]\s+/ : /^[-•*]\s+/).test(lines[i]!)) {
          items.push(lines[i]!.replace(ordered ? /^\d{1,2}[.)]\s+/ : /^[-•*]\s+/, ""));
          i += 1;
        }
        blocks.push({ kind: ordered ? "ol" : "ul", items });
        continue;
      }
      if (line.startsWith(">")) {
        const quoted: string[] = [];
        while (i < lines.length && lines[i]!.startsWith(">")) quoted.push(lines[i++]!.replace(/^>\s?/, ""));
        blocks.push({ kind: "quote", lines: quoted });
        continue;
      }
      const para: string[] = [];
      while (i < lines.length && !/^(#{2,3}\s|[-•*]\s|\d{1,2}[.)]\s|>)/.test(lines[i]!)) para.push(lines[i++]!);
      blocks.push({ kind: "p", text: para.join(" ") });
    }
  }
  return blocks.slice(0, 600);
}

function Rendered({ text }: { text: string }) {
  const blocks = parsePageText(text);
  const out: ReactNode[] = [];
  for (let b = 0; b < blocks.length; b += 1) {
    const block = blocks[b]!;
    const key = `b${b}`;
    if (block.kind === "h2") {
      const next = blocks[b + 1];
      if (GLANCE.test(block.text) && next && (next.kind === "ul" || next.kind === "ol")) {
        out.push(
          <aside className="legal-glance" key={key}>
            <h2>{block.text}</h2>
            <ul>{next.items.map((item, i) => <li key={i}>{renderInlineText(item, `${key}-${i}`)}</li>)}</ul>
          </aside>,
        );
        b += 1;
        continue;
      }
      out.push(<h2 key={key}>{renderInlineText(block.text, key)}</h2>);
    } else if (block.kind === "h3") {
      out.push(<h3 key={key}>{renderInlineText(block.text, key)}</h3>);
    } else if (block.kind === "ul" || block.kind === "ol") {
      const List = block.kind;
      out.push(<List key={key}>{block.items.map((item, i) => <li key={i}>{renderInlineText(item, `${key}-${i}`)}</li>)}</List>);
    } else if (block.kind === "quote") {
      out.push(<blockquote key={key}>{block.lines.map((line, i) => <p key={i}>{renderInlineText(line, `${key}-${i}`)}</p>)}</blockquote>);
    } else if (block.kind === "p") {
      const dated = /^\*\*Last updated:?\*\*\s*/i.exec(block.text);
      out.push(
        dated ? (
          <p className="legal-date" key={key}><strong>Last updated:</strong> {block.text.slice(dated[0].length)}</p>
        ) : (
          <p key={key}>{renderInlineText(block.text, key)}</p>
        ),
      );
    }
  }
  return <>{out}</>;
}

export default async function EditableLegal({ page, children }: { page: EditablePageKey; children: ReactNode }) {
  const text = await savedText(page);
  return text ? <Rendered text={text} /> : <>{children}</>;
}
