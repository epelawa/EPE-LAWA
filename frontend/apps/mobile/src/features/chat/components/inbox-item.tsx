import { Pressable, StyleSheet, View } from "react-native";
// Touch-down starts reading the chat's saved copy, so it is in memory by the time the screen opens.
import { readSnapshot } from "../snapshot";
import { Ionicons } from "@expo/vector-icons";
import { colors, spacing } from "../../../theme";
import { AppText } from "../../../components/ui/text";
import type { InboxRow } from "../api";
import { badgeText, inboxTime } from "../format";
import { matchRange, previewIcon } from "../inbox-tools";
import { ChatAvatar } from "./chat-avatar";

/**
 * One chat in a list: Square → Chats and the Home preview.
 * Square extras: `myId` ("You:" before your own last message), `draft` (an
 * unsent message wins over the preview), `online` (a dot on the avatar, only
 * when the person's privacy allows it) and `highlight` (search words in bold).
 * `selected` (Telegram-style selection mode): a tinted row and a check on the picture.
 */
export function InboxItem({ row, onPress, onLongPress, background = colors.cloud, myId, draft, online = false, highlight, selected }: {
  row: InboxRow; onPress: () => void; onLongPress?: () => void; background?: string; myId?: string | null; draft?: string; online?: boolean; highlight?: string;
  /** Undefined outside selection mode; true/false while chats are being selected. */
  selected?: boolean;
}) {
  const last = row.last;
  const mine = Boolean(myId && last && last.sender_id === myId && last.kind !== "system" && row.kind !== "saved");
  const body = last && !last.deleted ? last.body ?? (row.e2ee ? "Encrypted message" : "Message") : null;
  const icon = last && !last.deleted && last.kind !== "system" ? previewIcon(last.kind, body) : null;
  // A message deleted for everyone leaves no trace here (the server skips it too).
  const preview = !last || last.deleted ? (row.kind === "general" ? "Everyone in Epe Lawa is here. Say hello!" : row.kind === "saved" ? "Notes, links and files for yourself" : "No messages yet")
    : `${mine ? "You: " : row.kind !== "dm" && last.sender_name && last.kind !== "system" ? `${last.sender_name}: ` : ""}${body}`;
  const draftText = draft?.replace(/\s+/g, " ").trim();
  const label = `${selected ? "Selected. " : ""}${row.title}${online ? ", online" : ""}${row.unread ? `, ${row.unread} unread` : ""}${row.mentioned ? ", mentioned you" : ""}${row.muted ? ", muted" : ""}. ${draftText ? `Draft: ${draftText}` : preview}`;
  const hit = highlight ? matchRange(row.title, highlight) : null;
  return (
    <Pressable onPressIn={() => { void readSnapshot(row.id).catch(() => null); }} onPress={onPress} onLongPress={onLongPress} delayLongPress={350} style={({ pressed }) => [styles.row, { backgroundColor: background }, selected && styles.selected, pressed && styles.pressed]} accessibilityRole={selected === undefined ? "button" : "checkbox"} accessibilityState={selected === undefined ? undefined : { checked: selected }} accessibilityLabel={label} accessibilityHint={selected !== undefined ? "Tap to select or unselect" : onLongPress ? "Long-press to select" : undefined}>
      <View>
        <ChatAvatar kind={row.kind} title={row.title} photoKey={row.photo_key} online={online} />
        {selected ? <View style={styles.check}><Ionicons name="checkmark" size={13} color={colors.white} /></View> : null}
      </View>
      <View style={styles.flex}>
        <View style={styles.rowTop}>
          <AppText variant="subtitle" numberOfLines={1} style={styles.flex}>
            {hit ? <>{row.title.slice(0, hit[0])}<AppText variant="subtitle" style={styles.hit}>{row.title.slice(hit[0], hit[1])}</AppText>{row.title.slice(hit[1])}</> : row.title}
          </AppText>
          {row.peer?.verified ? <Ionicons name="checkmark-circle" size={14} color={colors.cobalt} /> : null}
          <AppText variant="caption" tone={row.unread && !row.muted ? "accent" : "muted"}>{last ? inboxTime(last.created_at) : ""}</AppText>
        </View>
        <View style={styles.rowTop}>
          {row.e2ee && row.kind !== "saved" && !last ? <Ionicons name="lock-closed" size={12} color={colors.inkMuted} /> : null}
          {draftText ? (
            <AppText variant="small" numberOfLines={1} style={styles.flex}><AppText variant="small" style={styles.draft}>Draft: </AppText>{draftText}</AppText>
          ) : (
            <>
              {icon ? <Ionicons name={icon} size={14} color={colors.inkMuted} /> : null}
              <AppText variant="small" tone="muted" numberOfLines={1} style={styles.flex}>{preview}</AppText>
            </>
          )}
          {row.muted ? <Ionicons name="notifications-off" size={14} color={colors.silver} /> : null}
          {row.pinned_at || row.kind === "general" ? <Ionicons name="pin" size={14} color={colors.silver} /> : null}
          {row.mentioned ? <View style={styles.mention}><AppText variant="caption" tone="inverse" style={styles.bold}>@</AppText></View> : null}
          {row.unread ? (
            <View style={[styles.unread, row.muted && styles.unreadMuted]}><AppText variant="caption" tone="inverse" style={styles.bold}>{badgeText(row.unread)}</AppText></View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  hit: { fontWeight: "800", color: colors.royalSteel },
  draft: { color: colors.danger, fontWeight: "600" },
  pressed: { backgroundColor: colors.mist },
  selected: { backgroundColor: colors.mist },
  check: { position: "absolute", right: -3, bottom: -3, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.success, borderWidth: 2, borderColor: colors.cloud, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2, minHeight: 68 },
  rowTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  unread: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.badgeFill, alignItems: "center", justifyContent: "center" },
  unreadMuted: { backgroundColor: colors.silver },
  mention: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.badgeFill, alignItems: "center", justifyContent: "center" },
});
