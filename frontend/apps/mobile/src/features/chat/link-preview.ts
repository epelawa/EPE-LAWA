/**
 * Sender-side link previews (like Signal / WhatsApp): the sending phone reads
 * the page's Open Graph tags; in encrypted chats the preview travels inside the
 * envelope, so the server never learns which link was shared.
 */
import type { ChatContent } from "./api";

const cache = new Map<string, ChatContent["link"] | null>();

function meta(html: string, key: string): string | undefined {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']{1,500})["']|<meta[^>]+content=["']([^"']{1,500})["'][^>]*(?:property|name)=["']${key}["']`, "i");
  const match = re.exec(html);
  return decode(match?.[1] ?? match?.[2]);
}

const ENTITIES: Record<string, string> = { amp: "&", quot: '"', "#39": "'", lt: "<", gt: ">" };

function decode(value: string | undefined): string | undefined {
  if (!value) return undefined;
  // One pass, so "&amp;lt;" becomes "&lt;" (not "<"): no double unescaping.
  return value.replace(/&(amp|quot|#39|lt|gt);/g, (_, name: string) => ENTITIES[name] ?? _).trim().slice(0, 300) || undefined;
}

export async function fetchLinkPreview(url: string): Promise<ChatContent["link"] | null> {
  if (cache.has(url)) return cache.get(url) ?? null;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.protocol !== "https:") return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(parsed.href, { signal: controller.signal, headers: { accept: "text/html" } });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.includes("text/html")) { cache.set(url, null); return null; }
    const html = (await response.text()).slice(0, 200_000);
    const title = meta(html, "og:title") ?? decode(/<title[^>]*>([^<]{1,300})<\/title>/i.exec(html)?.[1]);
    const description = meta(html, "og:description") ?? meta(html, "description");
    let image = meta(html, "og:image");
    if (image) {
      try { image = new URL(image, parsed.href).href; } catch { image = undefined; }
      if (image && !image.startsWith("https://")) image = undefined;
    }
    const preview = title ? { url: parsed.href, title, description, image } : null;
    cache.set(url, preview);
    return preview;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
