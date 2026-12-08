import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "../../../components/ui/text";
import { GlassFill } from "../../../components/ui/glass";
import { colors, radius, shadow, spacing } from "../../../theme";
import { haptic } from "../../../lib/haptics";
import { useReduceMotion } from "../../../lib/motion";
import { QUICK_REACTIONS } from "../emoji-data";
import { EmojiGrid } from "./emoji-grid";

export type MenuAction = { id: string; label: string; icon: keyof typeof Ionicons.glyphMap; destructive?: boolean };
export type MenuTarget = { frame: { x: number; y: number; width: number; height: number }; own: boolean; mine: string | null; canReact: boolean };

const PILL_HEIGHT = 52;
const GAP = 8;
const ITEM_HEIGHT = 46;

/**
 * Long-press on a message (Telegram style): the screen dims, the message stays
 * where it was, a floating pill of quick reactions sits just above it (👍 ❤️ 😂
 * 😮 😢 🙏 and "+" for every emoji) and the actions open just below it.
 */
export function MessageMenu({ target, actions, preview, onReact, onAction, onClose }: {
  target: MenuTarget | null;
  actions: MenuAction[];
  /** The message itself, drawn again above the dimmed screen. */
  preview: ReactNode;
  onReact: (emoji: string) => void;
  onAction: (id: string) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const { width, height } = useWindowDimensions();
  const [all, setAll] = useState(false);
  const shown = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!target) return;
    setAll(false);
    shown.setValue(0);
    Animated.timing(shown, { toValue: 1, duration: reduce ? 0 : 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [target, reduce, shown]);

  if (!target) return <Modal visible={false} transparent />;

  const top = insets.top + spacing.sm;
  const bottom = height - insets.bottom - spacing.sm;
  const menuHeight = Math.min(actions.length * ITEM_HEIGHT + spacing.sm, height * 0.45);
  const pillSpace = target.canReact ? PILL_HEIGHT + GAP : 0;
  // The message stays in place when everything fits; otherwise it slides just enough.
  const previewHeight = Math.min(target.frame.height, Math.max(80, bottom - top - pillSpace - menuHeight - GAP));
  let previewTop = target.frame.y;
  previewTop = Math.min(previewTop, bottom - menuHeight - GAP - previewHeight);
  previewTop = Math.max(previewTop, top + pillSpace);
  const pillTop = previewTop - pillSpace;
  const menuTop = previewTop + previewHeight + GAP;
  const side = target.own ? { right: spacing.md } : { left: spacing.md };
  const pillWidth = Math.min(width - spacing.md * 2, 7 * 44 + spacing.sm * 2);

  const pop = (from: number) => ({
    opacity: shown,
    transform: [{ scale: shown.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 1 : 0.85, 1] }) }, { translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 0 : from, 0] }) }],
  });

  const react = (emoji: string) => { haptic.tap(); onReact(emoji); };

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={all ? () => setAll(false) : onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: shown }]}>
        <GlassFill tint="dark" intensity={30} />
        <Pressable style={[StyleSheet.absoluteFill, styles.dim]} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close menu" />
      </Animated.View>

      <View pointerEvents="box-none" style={[styles.preview, { top: previewTop, height: previewHeight }]}>
        {preview}
      </View>

      {target.canReact ? (
        <Animated.View style={[styles.pill, side, { top: pillTop, maxWidth: pillWidth }, pop(10)]} accessibilityRole="menu" accessibilityLabel="Reactions">
          {QUICK_REACTIONS.map((emoji) => (
            <Pressable key={emoji} onPress={() => react(emoji)} style={({ pressed }) => [styles.reaction, target.mine === emoji && styles.reactionOn, pressed && styles.reactionPressed]} accessibilityRole="button" accessibilityLabel={target.mine === emoji ? `Remove ${emoji}` : `React ${emoji}`}>
              <AppText fixedSize style={styles.reactionEmoji}>{emoji}</AppText>
            </Pressable>
          ))}
          <Pressable onPress={() => { haptic.select(); setAll(true); }} style={({ pressed }) => [styles.more, pressed && styles.reactionPressed]} accessibilityRole="button" accessibilityLabel="More reactions">
            <Ionicons name="add" size={22} color={colors.inkSoft} />
          </Pressable>
        </Animated.View>
      ) : null}

      <Animated.View style={[styles.menu, side, { top: menuTop, maxHeight: menuHeight }, pop(-8)]} accessibilityRole="menu">
        <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
          {actions.map((action, index) => (
            <Pressable
              key={action.id}
              onPress={() => { haptic.select(); onAction(action.id); }}
              style={({ pressed }) => [styles.item, index > 0 && styles.itemLine, pressed && styles.itemPressed]}
              accessibilityRole="menuitem"
            >
              <AppText variant="body" style={[styles.itemLabel, action.destructive && styles.danger]}>{action.label}</AppText>
              <Ionicons name={action.icon} size={20} color={action.destructive ? colors.danger : colors.inkSoft} />
            </Pressable>
          ))}
        </ScrollView>
      </Animated.View>

      {all ? (
        <View style={styles.allWrap} pointerEvents="box-none">
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setAll(false)} accessibilityRole="button" accessibilityLabel="Back to the menu" />
          <View style={[styles.all, { paddingBottom: insets.bottom + spacing.md }]}>
            <View style={styles.handle} />
            <AppText variant="subtitle" style={styles.allTitle}>Choose a reaction</AppText>
            <EmojiGrid onPick={react} selected={target.mine} height={Math.min(380, height * 0.5)} />
          </View>
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: "rgba(6, 10, 22, 0.35)" },
  preview: { position: "absolute", left: 0, right: 0, paddingHorizontal: spacing.md, overflow: "hidden", justifyContent: "flex-start" },
  pill: {
    position: "absolute", height: PILL_HEIGHT, flexDirection: "row", alignItems: "center", gap: 2, paddingHorizontal: spacing.xs,
    borderRadius: radius.pill, backgroundColor: colors.surface, ...shadow.raised,
  },
  reaction: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  reactionOn: { backgroundColor: colors.mist },
  reactionPressed: { transform: [{ scale: 1.25 }] },
  reactionEmoji: { fontSize: 28, lineHeight: 34 },
  more: { width: 36, height: 36, borderRadius: 18, marginLeft: 2, alignItems: "center", justifyContent: "center", backgroundColor: colors.mist },
  menu: { position: "absolute", width: 240, borderRadius: radius.lg, backgroundColor: colors.surface, overflow: "hidden", ...shadow.raised },
  item: { minHeight: ITEM_HEIGHT, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md, paddingHorizontal: spacing.lg },
  itemLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  itemPressed: { backgroundColor: colors.mist },
  itemLabel: { flex: 1 },
  danger: { color: colors.danger },
  allWrap: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, justifyContent: "flex-end" },
  all: { backgroundColor: colors.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, ...shadow.raised },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.hairline, marginBottom: spacing.sm },
  allTitle: { marginBottom: spacing.sm },
});
