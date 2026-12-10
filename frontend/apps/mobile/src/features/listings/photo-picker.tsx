/**
 * Listing photos before submitting: 1–10 JPG, PNG or WebP photos (5 MB each at
 * most; they are compressed before upload). Tap a photo to make it the cover,
 * move it earlier or later, replace it or delete it.
 */
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useContentWidth } from "../../lib/content-frame";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { showToast } from "../../components/ui/dialog";
import { errorMessage } from "../../lib/errors";
import { haptic } from "../../lib/haptics";
import { MAX_PHOTO_BYTES, MAX_PHOTOS, pickListingPhotos, type DraftPhoto } from "./api";

/** Pure list helpers (tested): move one photo, keep the cover valid after a removal. */
export function movePhoto<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}

export function coverAfterRemoval(photos: Array<{ key: string }>, removedKey: string, coverKey: string | null): string | null {
  const left = photos.filter((photo) => photo.key !== removedKey);
  if (!left.length) return null;
  return coverKey && coverKey !== removedKey && left.some((photo) => photo.key === coverKey) ? coverKey : left[0]!.key;
}

export function PhotoPicker({ photos, coverKey, error, onChange }: {
  photos: DraftPhoto[];
  coverKey: string | null;
  error?: string;
  onChange: (photos: DraftPhoto[], coverKey: string | null) => void;
}) {
  const width = useContentWidth();
  const columns = width >= 900 ? 5 : width >= 600 ? 4 : 3;
  const size = Math.floor((Math.min(width, 1100) - spacing.lg * 2 - spacing.sm * (columns - 1)) / columns);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cover = coverKey && photos.some((photo) => photo.key === coverKey) ? coverKey : photos[0]?.key ?? null;

  const add = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { photos: picked, skipped } = await pickListingPhotos(MAX_PHOTOS - photos.length);
      if (skipped) showToast(skipped, { icon: "alert-circle-outline" });
      if (picked.length) {
        haptic.select();
        const next = [...photos, ...picked].slice(0, MAX_PHOTOS);
        onChange(next, cover ?? next[0]?.key ?? null);
      }
    } catch (cause) {
      showToast(errorMessage(cause), { icon: "lock-closed-outline" });
    } finally {
      setBusy(false);
    }
  };

  const replace = async (key: string) => {
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, allowsMultipleSelection: false });
      const asset = picked.canceled ? null : picked.assets?.[0];
      if (!asset) return;
      const mime = asset.mimeType?.toLowerCase() ?? null;
      if (mime && !["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(mime)) return showToast("Use a JPG, PNG or WebP photo.");
      if (typeof asset.fileSize === "number" && asset.fileSize > MAX_PHOTO_BYTES) return showToast("That photo is larger than 5 MB.");
      const fresh: DraftPhoto = { key: `${asset.assetId ?? asset.uri}-${Date.now()}`, uri: asset.uri, width: asset.width, height: asset.height, bytes: asset.fileSize ?? null, mime };
      onChange(photos.map((photo) => (photo.key === key ? fresh : photo)), cover === key ? fresh.key : cover);
      setSelected(fresh.key);
    } catch {
      showToast("That image couldn’t be opened. Try another.");
    }
  };

  const remove = (key: string) => {
    haptic.select();
    onChange(photos.filter((photo) => photo.key !== key), coverAfterRemoval(photos, key, cover));
    setSelected(null);
  };

  const move = (key: string, delta: number) => {
    const from = photos.findIndex((photo) => photo.key === key);
    const next = movePhoto(photos, from, from + delta);
    if (next !== photos) {
      haptic.select();
      onChange(next, cover);
    }
  };

  const active = photos.find((photo) => photo.key === selected) ?? null;
  const activeIndex = active ? photos.indexOf(active) : -1;

  return (
    <View style={styles.wrap}>
      <View style={styles.grid}>
        {photos.map((photo, index) => (
          <Pressable
            key={photo.key}
            onPress={() => setSelected(selected === photo.key ? null : photo.key)}
            onLongPress={() => { setSelected(photo.key); haptic.select(); }}
            accessibilityRole="button"
            accessibilityLabel={`Photo ${index + 1}${photo.key === cover ? ", cover" : ""}. Tap for options`}
            accessibilityState={{ selected: selected === photo.key }}
            style={[styles.tile, { width: size, height: size }, selected === photo.key && styles.tileSelected]}
          >
            <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
            <View style={styles.order}><AppText variant="caption" style={styles.orderText}>{index + 1}</AppText></View>
            {photo.key === cover ? (
              <View style={styles.coverBadge}>
                <Ionicons name="star" size={11} color={colors.heading} />
                <AppText variant="caption" style={styles.coverText}>Cover</AppText>
              </View>
            ) : null}
          </Pressable>
        ))}
        {photos.length < MAX_PHOTOS ? (
          <Pressable onPress={() => void add()} accessibilityRole="button" accessibilityLabel="Add photos" style={[styles.tile, styles.add, { width: size, height: size }]}>
            <Ionicons name={busy ? "hourglass-outline" : "add"} size={28} color={colors.royalSteel} />
            <AppText variant="caption" tone="accent">{photos.length ? "Add more" : "Add photos"}</AppText>
          </Pressable>
        ) : null}
      </View>

      {active ? (
        <View style={styles.tools}>
          <AppText variant="caption" tone="muted">{`Photo ${activeIndex + 1} of ${photos.length}`}</AppText>
          <View style={styles.toolRow}>
            <ToolButton icon="arrow-back" label="Move earlier" disabled={activeIndex <= 0} onPress={() => move(active.key, -1)} />
            <ToolButton icon="arrow-forward" label="Move later" disabled={activeIndex >= photos.length - 1} onPress={() => move(active.key, 1)} />
            <ToolButton icon={active.key === cover ? "star" : "star-outline"} label={active.key === cover ? "Cover photo" : "Make cover"} disabled={active.key === cover} onPress={() => { onChange(photos, active.key); haptic.select(); }} />
            <ToolButton icon="swap-horizontal" label="Replace" onPress={() => void replace(active.key)} />
            <ToolButton icon="trash-outline" label="Delete" danger onPress={() => remove(active.key)} />
          </View>
        </View>
      ) : null}

      <AppText variant="caption" tone={error ? "danger" : "muted"}>
        {error ?? `${photos.length}/${MAX_PHOTOS} · JPG, PNG or WebP, up to 5 MB each. Tap a photo to set the cover, reorder, replace or delete. Photos are compressed before upload.`}
      </AppText>
      {!photos.length ? <Button label="Choose photos" icon="images-outline" variant="secondary" onPress={() => void add()} loading={busy} /> : null}
    </View>
  );
}

function ToolButton({ icon, label, onPress, disabled, danger }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(disabled) }} style={[styles.tool, disabled && styles.toolDisabled]}>
      <Ionicons name={icon} size={18} color={danger ? colors.danger : colors.royalSteel} />
      <AppText variant="caption" numberOfLines={1} style={{ color: danger ? colors.danger : colors.inkSoft }}>{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  tile: { borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.mist, borderWidth: 2, borderColor: "transparent" },
  tileSelected: { borderColor: colors.royalSteel },
  add: { alignItems: "center", justifyContent: "center", gap: 2, borderStyle: "dashed", borderColor: colors.iceBlue },
  order: { position: "absolute", left: 4, top: 4, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: colors.scrim, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  orderText: { color: colors.white, fontWeight: "700" },
  coverBadge: { position: "absolute", left: 4, bottom: 4, flexDirection: "row", alignItems: "center", gap: 2, backgroundColor: colors.focus, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 },
  coverText: { color: colors.heading, fontWeight: "800" },
  tools: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.sm, gap: spacing.xs, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  toolRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  tool: { minHeight: 44, minWidth: 64, flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 2, borderRadius: radius.md, backgroundColor: colors.cloud, paddingHorizontal: spacing.xs },
  toolDisabled: { opacity: 0.4 },
});
