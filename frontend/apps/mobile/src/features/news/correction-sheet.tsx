/**
 * "Suggest a correction" under a story, like the website's form. Members send
 * it through /api/mobile/comments (the website's member_file_correction path
 * and rate limit); signed-out readers are asked to sign in first.
 */
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { TextField } from "../../components/ui/text-field";
import { Sheet } from "../../components/ui/sheet";
import { showToast } from "../../components/ui/dialog";
import { useAuthGate } from "../../lib/auth-intent";
import { useAuth } from "../../stores/auth";
import { commentAction } from "./comments";

export function CorrectionPrompt({ articleId, slug }: { articleId: string; slug: string }) {
  const token = useAuth((state) => state.session?.access_token ?? null);
  const gate = useAuthGate();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const trimmed = reason.trim();

  const send = async () => {
    if (!token) return;
    setBusy(true);
    try {
      const result = await commentAction(token, "correction", { articleId, slug, reason: trimmed });
      showToast(result.message ?? "Sent to the newsroom.", { icon: "checkmark-circle" });
      setSent(true);
      setOpen(false);
      setReason("");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "That did not go through.", { icon: "alert-circle" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Pressable
        onPress={() => { if (gate(`/article/${slug}`)) setOpen(true); }}
        disabled={sent}
        accessibilityRole="button"
        accessibilityLabel={sent ? "Correction sent" : "Suggest a correction"}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <Ionicons name={sent ? "checkmark-circle" : "create-outline"} size={16} color={sent ? colors.success : colors.royalSteel} />
        <AppText variant="small" tone={sent ? "success" : "muted"} style={styles.flex}>
          {sent ? "Thanks — your correction reached the newsroom desk." : "Spotted an error in this story? Suggest a correction"}
        </AppText>
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title="Suggest a correction" subtitle="Tell us what is wrong and, if you can, where the correct account can be checked." scroll footer={<Button label="Send correction report" icon="send" loading={busy} disabled={busy || trimmed.length < 10} onPress={() => void send()} />}>
        <View style={styles.sheet}>
          <TextField
            label="What needs correcting?"
            value={reason}
            onChangeText={setReason}
            multiline
            autoFocus
            maxLength={2000}
            hint={trimmed.length < 10 ? "At least 10 characters." : `${trimmed.length} / 2,000`}
          />
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
  sheet: { gap: spacing.md, paddingBottom: spacing.lg },
});
