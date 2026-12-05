/**
 * Filter sheet opened by the round filter button next to the search pill.
 * Choices are held as a draft: nothing is queried while the reader taps
 * around — only "Show results" applies them (one request, not one per tap).
 */
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ScrollView } from "./scroll";
import { colors, spacing } from "../../theme";
import { Sheet } from "./sheet";
import { Chip } from "./chip";
import { Button } from "./button";
import { AppText } from "./text";

export type FilterOption = { value: string; label: string };
export type FilterGroup = { key: string; label: string; options: FilterOption[] };
export type FilterValues = Record<string, string>;

export function FilterSheet({
  visible,
  onClose,
  groups,
  values,
  defaults,
  onApply,
}: {
  visible: boolean;
  onClose: () => void;
  groups: FilterGroup[];
  values: FilterValues;
  defaults: FilterValues;
  onApply: (values: FilterValues) => void;
}) {
  const [draft, setDraft] = useState<FilterValues>(values);
  useEffect(() => {
    if (visible) setDraft(values);
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = groups.some((group) => (draft[group.key] ?? "") !== (defaults[group.key] ?? ""));

  return (
    <Sheet visible={visible} onClose={onClose} title="Filters" subtitle="Choose, then show results">
      <ScrollView style={styles.scroll} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {groups.map((group) => (
          <View key={group.key} style={styles.group}>
            <AppText variant="label" tone="muted">
              {group.label}
            </AppText>
            <View style={styles.chips}>
              {group.options.map((option) => (
                <Chip
                  key={option.value || "all"}
                  label={option.label}
                  selected={(draft[group.key] ?? "") === option.value}
                  onPress={() => setDraft((current) => ({ ...current, [group.key]: option.value }))}
                />
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
      <View style={styles.actions}>
        <Button label="Reset" variant="secondary" onPress={() => setDraft(defaults)} disabled={!changed} style={styles.flex} />
        <Button
          label="Show results"
          icon="checkmark"
          onPress={() => {
            onApply(draft);
            onClose();
          }}
          style={styles.flex}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  body: { gap: spacing.lg, paddingBottom: spacing.md },
  group: { gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  actions: { flexDirection: "row", gap: spacing.sm, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  flex: { flex: 1 },
});
