/**
 * "Export chat": the chat as a plain text file (WhatsApp-style lines), made on
 * the phone and handed to the share sheet. Encrypted chats are opened on the
 * phone, so their text never passes through the server in readable form.
 * Up to the newest 1,000 messages; photos and files are listed by name.
 */
import * as Sharing from "expo-sharing";
import { File, Paths } from "expo-file-system";
import { fetchPage, PAGE, previewOf, type ChatInfo } from "./api";
import { cachedDeviceId } from "./crypto/e2ee";
import { resolveMessages, type UiMessage } from "./engine";

export const EXPORT_MAX = 1000;

const stamp = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });

/** One line per message, oldest first. */
export function exportLines(messages: UiMessage[], myId: string | null): string[] {
  return [...messages]
    .filter((m) => !m.deleted)
    .sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
    .map((m) => {
      const who = m.kind === "system" ? "" : `${m.sender_id === myId ? "You" : m.as_org ? "Epe Lawa" : m.sender?.display_name ?? "Member"}: `;
      const text = m.kind === "system" ? (m.content?.body ?? m.body ?? "") : m.state === "locked" ? "(message not available on this phone)" : previewOf(m.content);
      return `[${stamp.format(new Date(m.created_at))}] ${who}${text}${m.edited_at ? " (edited)" : ""}`.replace(/\r?\n/g, "\n    ");
    });
}

export async function exportChat(userId: string, info: ChatInfo, title: string): Promise<number> {
  const device = info.e2ee ? await cachedDeviceId() : null;
  const all: UiMessage[] = [];
  let before: string | undefined;
  for (let page = 0; page < 20 && all.length < EXPORT_MAX; page += 1) {
    const rows = await fetchPage(info.id, device, before);
    if (!rows.length) break;
    all.push(...(await resolveMessages(userId, info, rows)));
    before = rows[rows.length - 1]!.created_at;
    if (rows.length < PAGE) break;
  }
  const lines = exportLines(all.slice(0, EXPORT_MAX), userId);
  const header = `${title} — exported from EPE LAWA on ${stamp.format(new Date())}\n${info.e2ee ? "Encrypted chat: messages in this chat are encrypted, and EPE LAWA holds this chat's history key so it can restore them on a new phone. This export file is not encrypted: share it with care.\n" : ""}\n`;
  const file = new File(Paths.cache, `EPE-LAWA-chat-${title.replace(/[^a-z0-9]+/gi, "-").slice(0, 40) || "export"}.txt`);
  if (file.exists) file.delete();
  file.create();
  file.write(header + lines.join("\n") + "\n");
  await Sharing.shareAsync(file.uri, { mimeType: "text/plain", dialogTitle: `Export ${title}`, UTI: "public.plain-text" });
  return lines.length;
}
