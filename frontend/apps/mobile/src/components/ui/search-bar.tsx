import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadow, spacing } from "../../theme";
import { haptic } from "../../lib/haptics";

/**
 * Search pill (white, soft shadow, grey magnifier, "Search..." placeholder)
 * with an optional round filter button on its right — the owner's design,
 * shared with the website's search dialog.
 */
export function SearchBar({
  value,
  onChangeText,
  placeholder = "Search...",
  onSubmit,
  autoFocus,
  onFilterPress,
  filterActive,
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  onSubmit?: () => void;
  autoFocus?: boolean;
  onFilterPress?: () => void;
  filterActive?: boolean;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.bar}>
        <Ionicons name="search" size={20} color={colors.silver} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.silver}
          returnKeyType="search"
          onSubmitEditing={onSubmit}
          autoFocus={autoFocus}
          autoCorrect={false}
          style={styles.input}
          accessibilityLabel={placeholder}
        />
        {value ? (
          <Pressable onPress={() => onChangeText("")} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10}>
            <Ionicons name="close-circle" size={18} color={colors.silver} />
          </Pressable>
        ) : null}
      </View>
      {onFilterPress ? (
        <Pressable
          onPress={() => {
            haptic.select();
            onFilterPress();
          }}
          accessibilityRole="button"
          accessibilityLabel={filterActive ? "Filters (active)" : "Filters"}
          accessibilityState={{ selected: Boolean(filterActive) }}
          style={({ pressed }) => [styles.filter, filterActive && styles.filterOn, pressed && styles.pressed]}
        >
          <Ionicons name="options-outline" size={22} color={filterActive ? colors.white : colors.heading} style={styles.filterIcon} />
          {filterActive ? <View style={styles.dot} /> : null}
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  bar: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 52,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    ...shadow.card,
  },
  input: { flex: 1, color: colors.ink, fontSize: 16, paddingVertical: spacing.sm },
  filter: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface, ...shadow.card },
  filterOn: { backgroundColor: colors.navy },
  filterIcon: { transform: [{ rotate: "90deg" }] },
  pressed: { transform: [{ scale: 0.94 }], opacity: 0.9 },
  dot: { position: "absolute", top: 12, right: 12, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.badgeFill, borderWidth: 1.5, borderColor: colors.white },
});
