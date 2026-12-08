import { memo, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { AppText } from "../../../components/ui/text";
import { colors, radius, spacing } from "../../../theme";
import { haptic } from "../../../lib/haptics";
import { EMOJI_GROUPS, type EmojiGroup } from "../emoji-data";
import { useRecentEmoji } from "../recent-emoji";

const CELL = 44;

/** Every emoji, one category at a time (a row of category icons on top). */
export const EmojiGrid = memo(function EmojiGrid({ onPick, height = 300, selected }: { onPick: (emoji: string) => void; height?: number; selected?: string | null }) {
  const latest = useRecentEmoji((s) => s.recent);
  const loaded = useRecentEmoji((s) => s.loaded);
  useEffect(() => { void useRecentEmoji.getState().load(); }, []);
  // Frozen while the panel is open, so the row doesn't reshuffle under your finger.
  const frozen = useRef<string[] | null>(null);
  if (loaded && frozen.current === null) frozen.current = latest;
  const recent = frozen.current ?? [];
  // "Recent" comes first once you've used a few (opens there too).
  const groups = useMemo<EmojiGroup[]>(() => (recent.length ? [{ key: "recent", label: "Recently used", icon: "🕘", emoji: recent }, ...EMOJI_GROUPS] : EMOJI_GROUPS), [recent]);
  const [group, setGroup] = useState<string | null>(null);
  const active = group ?? (loaded && recent.length ? "recent" : EMOJI_GROUPS[0]!.key);
  const { width } = useWindowDimensions();
  const columns = Math.max(6, Math.floor((Math.min(width, 640) - spacing.lg * 2) / CELL));
  const current = useMemo(() => groups.find((g) => g.key === active) ?? EMOJI_GROUPS[0]!, [groups, active]);
  const pick = (emoji: string) => { useRecentEmoji.getState().use(emoji); onPick(emoji); };
  return (
    <View style={{ height }}>
      <View style={styles.tabs} accessibilityRole="tablist">
        {groups.map((g) => (
          <Pressable
            key={g.key}
            onPress={() => { haptic.select(); setGroup(g.key); }}
            style={[styles.tab, g.key === active && styles.tabOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: g.key === active }}
            accessibilityLabel={g.label}
          >
            <AppText fixedSize style={styles.tabIcon}>{g.icon}</AppText>
          </Pressable>
        ))}
      </View>
      <FlatList
        key={`${active}-${columns}`}
        data={current.emoji}
        numColumns={columns}
        keyExtractor={(item, index) => `${item}-${index}`}
        initialNumToRender={60}
        contentContainerStyle={styles.grid}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <Pressable
            onPress={() => { haptic.tap(); pick(item); }}
            style={({ pressed }) => [styles.cell, item === selected && styles.cellOn, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={item}
          >
            <AppText fixedSize style={styles.emoji}>{item}</AppText>
          </Pressable>
        )}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  tabs: { flexDirection: "row", justifyContent: "space-between", paddingBottom: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  tab: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  tabOn: { backgroundColor: colors.mist },
  tabIcon: { fontSize: 18, lineHeight: 22 },
  grid: { paddingVertical: spacing.xs },
  cell: { width: CELL, height: CELL, alignItems: "center", justifyContent: "center", borderRadius: radius.sm },
  cellOn: { backgroundColor: colors.mist },
  pressed: { opacity: 0.6, transform: [{ scale: 0.92 }] },
  emoji: { fontSize: 28, lineHeight: 34 },
});
