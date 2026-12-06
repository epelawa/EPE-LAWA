/**
 * Form pieces for admin screens that edit content: a choice row, a photo field,
 * a yes/no row and `useWebAction`, which runs a website admin action with a busy
 * state, a toast and a haptic, and refreshes the lists that changed.
 */
import { useCallback, useState } from "react";
import { Image, Pressable, StyleSheet, Switch, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { Chip } from "../../components/ui/chip";
import { showToast } from "../../components/ui/dialog";
import { haptic } from "../../lib/haptics";
import { adminErrorText } from "./api";
import { pickPhoto, uploadPhoto, webRun, type PickedPhoto, type WebFields, type WebResult } from "./web";

export { TextField as Field } from "../../components/ui/text-field";

/** One choice out of a few, shown as chips. */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (value: T) => void }) {
  return (
    <View style={styles.block}>
      <AppText variant="small" style={styles.label}>{label}</AppText>
      <View style={styles.chips}>
        {options.map((option) => (
          <Chip key={option.value} label={option.label} selected={option.value === value} onPress={() => { haptic.select(); onChange(option.value); }} />
        ))}
      </View>
    </View>
  );
}

/** A labelled on/off switch. */
export function YesNo({ label, note, value, onChange }: { label: string; note?: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={styles.switchRow}>
      <View style={styles.flex}>
        <AppText variant="body" style={styles.bold}>{label}</AppText>
        {note ? <AppText variant="caption">{note}</AppText> : null}
      </View>
      <Switch value={value} onValueChange={(next) => { haptic.select(); onChange(next); }} accessibilityLabel={label} trackColor={{ true: colors.royalSteel, false: colors.mist }} />
    </View>
  );
}

/** Choose a photo from the phone; shows a preview and a Remove button. */
export function PhotoField({ label, note, photo, currentUrl, onChange }: { label: string; note?: string; photo: PickedPhoto | null; currentUrl?: string | null; onChange: (photo: PickedPhoto | null) => void }) {
  const preview = photo?.uri ?? currentUrl ?? null;
  return (
    <View style={styles.block}>
      <AppText variant="small" style={styles.label}>{label}</AppText>
      {preview ? <Image source={{ uri: preview }} style={styles.preview} accessibilityIgnoresInvertColors accessibilityLabel={`${label} preview`} /> : null}
      <View style={styles.chips}>
        <Button label={preview ? "Choose another photo" : "Choose a photo"} size="sm" variant="secondary" icon="image-outline" onPress={() => void pickPhoto().then((picked) => { if (picked) onChange(picked); }).catch((error) => showToast(adminErrorText(error), { icon: "alert-circle-outline" }))} />
        {photo ? <Button label="Remove" size="sm" variant="ghost" onPress={() => onChange(null)} /> : null}
      </View>
      {note ? <AppText variant="caption">{note}</AppText> : null}
    </View>
  );
}

/** Uploads the photo (when one was chosen) and returns the fields to send with it. */
export async function photoFields(field: string, photo: PickedPhoto | null): Promise<WebFields> {
  if (!photo) return {};
  return { [`${field}__staged`]: await uploadPhoto(photo) };
}

/**
 * Runs website admin actions with one busy flag. `rethrow` hands the failure
 * back to the caller (ReasonAction shows it under the field). `refresh` lists the query keys
 * to refetch after success. Returns the result, or null when it failed (the
 * reason is shown as a toast).
 */
export function useWebAction(refresh: ReadonlyArray<readonly unknown[]> = []) {
  const client = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(async (name: string, fields: WebFields | (() => Promise<WebFields>), options: { success?: string; tag?: string; rethrow?: boolean } = {}): Promise<WebResult | null> => {
    setBusy(options.tag ?? name);
    try {
      const resolved = typeof fields === "function" ? await fields() : fields;
      const result = await webRun(name, resolved);
      haptic.success();
      showToast(options.success ?? result.message, { icon: "checkmark-circle-outline" });
      await Promise.all([...refresh, ["admin"]].map((key) => client.invalidateQueries({ queryKey: key as unknown[] })));
      return result;
    } catch (error) {
      haptic.error();
      // Inside a ReasonAction the reason is shown under the field instead.
      if (options.rethrow) throw error;
      showToast(adminErrorText(error), { icon: "alert-circle-outline", durationMs: 6000 });
      return null;
    } finally {
      setBusy(null);
    }
  }, [client, refresh]);
  return { run, busy };
}

/** A tappable row that opens something (an item in a list). */
export function RowLink({ title, note, right, onPress }: { title: string; note?: string; right?: React.ReactNode; onPress: () => void }) {
  return (
    <Pressable onPress={() => { haptic.select(); onPress(); }} accessibilityRole="button" accessibilityLabel={title} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.flex}>
        <AppText variant="subtitle" numberOfLines={2}>{title}</AppText>
        {note ? <AppText variant="caption" numberOfLines={2}>{note}</AppText> : null}
      </View>
      {right}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.xs },
  label: { color: colors.inkSoft, fontWeight: "700" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  switchRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xs },
  flex: { flex: 1, gap: 2 },
  bold: { fontWeight: "700" },
  preview: { width: "100%", aspectRatio: 16 / 9, borderRadius: radius.md, backgroundColor: colors.mist },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.mist },
  pressed: { opacity: 0.7 },
});
