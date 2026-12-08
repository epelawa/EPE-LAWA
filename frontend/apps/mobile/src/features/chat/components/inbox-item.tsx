import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, spacing } from "../../../theme";
import { AppText } from "../../../components/ui/text";
import type { InboxRow } from "../api";
import { badgeText, inboxTime } from "../format";
import { ChatAvatar } from "./chat-avatar";

/** One chat in a list: Square → Chats and the Home preview. */
export function InboxItem({ row, onPress, onLongPress, background = colors.cloud }: { row: InboxRow; onPress: () => void; onLongPress?: () => void; background?: string }) {
  const last = row.last;
  // A message deleted for everyone leaves no trace here (the server skips it too).
  const preview = !last || last.deleted ? (row.kind === "general" ? "Everyone in Epe Lawa is here. Say hello!" : row.kind === "saved" ? "Notes, links and files for yourself" : "No messages yet")
    : `${row.kind !== "dm" && last.sender_name && last.kind !== "system" ? `${last.sender_name}: ` : ""}${last.body ?? (row.e2ee ? "Encrypted message" : "Message")}`;
  const label = `${row.title}${row.unread ? `, ${row.unread} unread` : ""}${row.mentioned ? ", mentioned you" : ""}${row.muted ? ", muted" : ""}. ${preview}`;
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={350} style={({ pressed }) => [styles.row, { backgroundColor: background }, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={onLongPress ? "Long-press for options" : undefined}>
      <ChatAvatar kind={row.kind} title={row.title} photoKey={row.photo_key} />
      <View style={styles.flex}>
        <View style={styles.rowTop}>
          <AppText variant="subtitle" numberOfLines={1} style={styles.flex}>{row.title}</AppText>
          {row.peer?.verified ? <Ionicons name="checkmark-circle" size={14} color={colors.cobalt} /> : null}
          <AppText variant="caption" tone={row.unread && !row.muted ? "accent" : "muted"}>{last ? inboxTime(last.created_at) : ""}</AppText>
        </View>
        <View style={styles.rowTop}>
          {row.e2ee && row.kind !== "saved" && !last ? <Ionicons name="lock-closed" size={12} color={colors.inkMuted} /> : null}
          <AppText variant="small" tone="muted" numberOfLines={1} style={styles.flex}>{preview}</AppText>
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
  pressed: { backgroundColor: colors.mist },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2, minHeight: 68 },
  rowTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  unread: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.cobalt, alignItems: "center", justifyContent: "center" },
  unreadMuted: { backgroundColor: colors.silver },
  mention: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.cobalt, alignItems: "center", justifyContent: "center" },
});
