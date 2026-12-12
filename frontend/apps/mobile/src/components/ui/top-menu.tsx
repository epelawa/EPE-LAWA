import { useEffect, useRef } from "react";
import { Animated, Easing, Modal, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, shadow, spacing } from "../../theme";
import { haptic } from "../../lib/haptics";
import { useReduceMotion } from "../../lib/motion";
import { AppText } from "./text";
import { HEADER_NUDGE } from "./detail-header";

export type TopMenuItem = { id: string; label: string; icon: keyof typeof Ionicons.glyphMap; destructive?: boolean };

/**
 * Telegram-style overflow menu: a compact card that drops from the top-right
 * corner (just under the bar that opened it) with an icon and a label per row.
 * Tapping outside closes it; nothing dims the screen. Used by the Square's ⋮
 * buttons and the chat selection bar instead of a centred dialog.
 */
export function TopMenu({ visible, items, onSelect, onClose, offset = HEADER_NUDGE + spacing.sm }: {
  visible: boolean;
  items: TopMenuItem[];
  onSelect: (id: string) => void;
  onClose: () => void;
  /** Extra space below the status bar (the menu sits over the bar's right end). */
  offset?: number;
}) {
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const shown = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) { shown.setValue(0); return; }
    if (reduce) { shown.setValue(1); return; }
    Animated.timing(shown, { toValue: 1, duration: 170, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [visible, reduce, shown]);

  if (!visible) return null;
  // Grows from the top-right corner, like Telegram's popup.
  const scale = shown.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] });
  const translate = shown.interpolate({ inputRange: [0, 1], outputRange: [-14, 0] });
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close menu" />
      <Animated.View
        accessibilityRole="menu"
        style={[styles.card, { top: insets.top + offset, opacity: shown, transform: [{ translateY: translate }, { translateX: translate.interpolate({ inputRange: [-14, 0], outputRange: [14, 0] }) }, { scale }] }]}
      >
        {items.map((item, index) => (
          <Pressable
            key={item.id}
            onPress={() => { haptic.select(); onClose(); onSelect(item.id); }}
            accessibilityRole="menuitem"
            accessibilityLabel={item.label}
            style={({ pressed }) => [styles.item, index === 0 && styles.first, index === items.length - 1 && styles.last, pressed && styles.pressed]}
          >
            <Ionicons name={item.icon} size={22} color={item.destructive ? colors.danger : colors.inkSoft} />
            <AppText variant="body" style={[styles.label, item.destructive && styles.destructive]} numberOfLines={1}>{item.label}</AppText>
          </Pressable>
        ))}
        <View pointerEvents="none" style={styles.edge} />
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: { position: "absolute", right: spacing.sm, minWidth: 232, maxWidth: 300, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.surface, ...shadow.raised },
  item: { flexDirection: "row", alignItems: "center", gap: spacing.lg, minHeight: 48, paddingHorizontal: spacing.lg },
  first: { borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  last: { borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  pressed: { backgroundColor: colors.mist },
  label: { flexShrink: 1 },
  destructive: { color: colors.danger },
  edge: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
});
