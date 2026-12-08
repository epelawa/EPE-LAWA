import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Sharing from "expo-sharing";
import { Sheet } from "../../../components/ui/sheet";
import { AppText } from "../../../components/ui/text";
import { showDialog, showToast } from "../../../components/ui/dialog";
import { colors, radius, spacing } from "../../../theme";
import { haptic } from "../../../lib/haptics";
import { EmojiGrid } from "./emoji-grid";
import { StickerView } from "./sticker-view";
import {
  importStickers, MAX_VIDEO_SECONDS, StickerProblem, stickerFile, stickerFromPhoto, stickerFromVideo, useStickers, type Sticker,
} from "../stickers";

type Tab = "emoji" | "stickers";

/**
 * The composer's smiley button: every emoji, plus your own stickers (make,
 * import, send). Shown inline under the message box (like WhatsApp and
 * Telegram), in place of the keyboard, so the box stays visible above it and
 * keeps growing as you type. Sending a sticker closes it.
 */
export function ExpressionPanel({ height, onEmoji, onBackspace, onSticker }: {
  height: number; onEmoji: (emoji: string) => void; onBackspace?: () => void; onSticker: (sticker: Sticker) => void;
}) {
  const [tab, setTab] = useState<Tab>("emoji");
  return (
    <View style={[styles.panel, { height }]}>
      <View style={styles.switcher} accessibilityRole="tablist">
        {(["emoji", "stickers"] as const).map((key) => (
          <Pressable key={key} onPress={() => { haptic.select(); setTab(key); }} style={[styles.switch, tab === key && styles.switchOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === key }}>
            <Ionicons name={key === "emoji" ? "happy-outline" : "sparkles-outline"} size={16} color={tab === key ? colors.white : colors.royalSteel} />
            <AppText variant="small" style={[styles.bold, { color: tab === key ? colors.white : colors.heading }]}>{key === "emoji" ? "Emoji" : "Stickers"}</AppText>
          </Pressable>
        ))}
        <View style={styles.flex} />
        {tab === "emoji" && onBackspace ? (
          <Pressable onPress={() => { haptic.tap(); onBackspace(); }} onLongPress={onBackspace} style={styles.backspace} accessibilityRole="button" accessibilityLabel="Delete">
            <Ionicons name="backspace-outline" size={22} color={colors.inkMuted} />
          </Pressable>
        ) : null}
      </View>
      {tab === "emoji" ? <EmojiGrid onPick={onEmoji} height={height - 52} /> : <StickerTray onSend={onSticker} height={height - 52} />}
    </View>
  );
}

/** The same picker in a sheet (kept for places without an inline area). */
export function ExpressionSheet({ visible, onClose, onEmoji, onSticker }: {
  visible: boolean; onClose: () => void; onEmoji: (emoji: string) => void; onSticker: (sticker: Sticker) => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Emoji and stickers">
      <ExpressionPanel height={380} onEmoji={onEmoji} onSticker={(sticker) => { onClose(); onSticker(sticker); }} />
    </Sheet>
  );
}

function StickerTray({ onSend, height = 360 }: { onSend: (sticker: Sticker) => void; height?: number }) {
  const { stickers, loaded, load, remove } = useStickers();
  const [busy, setBusy] = useState(false);
  const { width } = useWindowDimensions();
  const columns = width >= 600 ? 6 : 4;
  const cell = Math.floor((Math.min(width, 720) - spacing.lg * 2 - spacing.sm * (columns - 1)) / columns);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    const choice = await showDialog({
      title: "New sticker",
      message: "Stickers stay on this phone until you send them.",
      icon: "sparkles-outline",
      actions: [
        { id: "photo", label: "From a photo" },
        { id: "video", label: `From a video (up to ${MAX_VIDEO_SECONDS} seconds)` },
        { id: "import", label: "Import WhatsApp stickers, GIFs or PNGs" },
        { id: "cancel", label: "Cancel", style: "cancel" },
      ],
    });
    if (!choice || choice === "cancel") return;
    setBusy(true);
    try {
      if (choice === "photo") { if (await stickerFromPhoto()) showToast("Sticker added"); }
      else if (choice === "video") { if (await stickerFromVideo()) showToast("Video sticker added"); }
      else {
        const result = await importStickers();
        if (result) showToast(result.added ? `${result.added} sticker${result.added === 1 ? "" : "s"} added${result.skipped ? ` (${result.skipped} skipped)` : ""}` : "Those files can't be used as stickers. Pick WebP, PNG or GIF files of 8 MB or less.");
      }
    } catch (error) {
      showToast(error instanceof StickerProblem ? error.message : "That sticker couldn't be made. Try another picture or clip.");
    } finally {
      setBusy(false);
    }
  };

  const options = async (sticker: Sticker) => {
    haptic.tap();
    const choice = await showDialog({
      title: "Sticker",
      actions: [
        { id: "send", label: "Send" },
        { id: "share", label: "Share to another app (WhatsApp…)" },
        { id: "delete", label: "Remove from my stickers", style: "destructive" },
        { id: "cancel", label: "Cancel", style: "cancel" },
      ],
    });
    if (choice === "send") onSend(sticker);
    else if (choice === "share") {
      if (!(await Sharing.isAvailableAsync())) { showToast("Sharing isn't available on this phone."); return; }
      await Sharing.shareAsync(stickerFile(sticker).uri, { mimeType: sticker.mime, dialogTitle: "Share sticker" }).catch(() => undefined);
    } else if (choice === "delete") remove(sticker.id);
  };

  const data: (Sticker | "create")[] = ["create", ...stickers];
  return (
    <View style={{ height }}>
      {loaded && !stickers.length ? (
        <AppText variant="small" tone="soft" style={styles.hint}>
          Make stickers from your photos and short videos, or import the WhatsApp stickers saved on your phone. Long-press a sticker for more.
        </AppText>
      ) : null}
      <FlatList
        data={data}
        key={columns}
        numColumns={columns}
        keyExtractor={(item) => (item === "create" ? "create" : item.id)}
        columnWrapperStyle={styles.row}
        contentContainerStyle={styles.grid}
        renderItem={({ item }) => item === "create" ? (
          <Pressable onPress={() => void create()} disabled={busy} style={({ pressed }) => [styles.createTile, { width: cell, height: cell }, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Make or import a sticker">
            <Ionicons name={busy ? "hourglass-outline" : "add"} size={30} color={colors.royalSteel} />
            <AppText variant="caption" tone="accent">{busy ? "Working…" : "New"}</AppText>
          </Pressable>
        ) : (
          <Pressable
            onPress={() => { haptic.tap(); onSend(item); }}
            onLongPress={() => void options(item)}
            delayLongPress={300}
            style={({ pressed }) => [styles.stickerTile, { width: cell, height: cell }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={item.video ? "Video sticker. Tap to send" : "Sticker. Tap to send"}
            accessibilityHint="Long-press for more"
          >
            <StickerView uri={stickerFile(item).uri} video={item.video} size={cell - 12} />
            {item.video ? <View style={styles.videoBadge}><Ionicons name="videocam" size={10} color={colors.white} /></View> : null}
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bold: { fontWeight: "700" },
  pressed: { opacity: 0.7, transform: [{ scale: 0.95 }] },
  switcher: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.sm },
  switch: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing.md, minHeight: 36, borderRadius: radius.pill, backgroundColor: colors.mist },
  switchOn: { backgroundColor: colors.accentFill },
  flex: { flex: 1 },
  panel: { paddingTop: spacing.sm },
  backspace: { width: 44, height: 36, alignItems: "center", justifyContent: "center" },
  hint: { marginBottom: spacing.sm },
  grid: { paddingBottom: spacing.lg, gap: spacing.sm },
  row: { gap: spacing.sm },
  createTile: { borderRadius: radius.lg, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.iceBlue, alignItems: "center", justifyContent: "center", gap: 2 },
  stickerTile: { borderRadius: radius.lg, backgroundColor: colors.cloud, alignItems: "center", justifyContent: "center" },
  videoBadge: { position: "absolute", right: 6, bottom: 6, width: 18, height: 18, borderRadius: 9, backgroundColor: "rgba(10,16,35,0.6)", alignItems: "center", justifyContent: "center" },
});
