import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Screen } from "../src/components/ui/screen";
import { AppText } from "../src/components/ui/text";
import { Card } from "../src/components/ui/card";
import { ErrorState, SkeletonRow } from "../src/components/ui/state-views";
import { colors, radius, spacing } from "../src/theme";
import { useAuth } from "../src/stores/auth";
import { useAuthGate } from "../src/lib/auth-intent";
import { createThread, fetchSquareCategories } from "../src/features/community/queries";

export default function NewThreadScreen() {
  const router = useRouter();
  const gate = useAuthGate();
  const session = useAuth((state) => state.session);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  const categories = useQuery({
    queryKey: ["square", "categories"],
    queryFn: () => fetchSquareCategories(),
  });

  const submit = async () => {
    if (!session) {
      gate("/(tabs)/square");
      return;
    }
    if (!categoryId) {
      Alert.alert("Pick a category", "Choose where this conversation belongs.");
      return;
    }
    if (!title.trim() || !body.trim()) {
      Alert.alert("Almost there", "Add a title and a first post to start the conversation.");
      return;
    }
    setBusy(true);
    try {
      await createThread(categoryId, title, body);
      router.replace("/(tabs)/square");
    } catch {
      Alert.alert(
        "Could not post",
        "Your conversation could not be started just now. If it keeps happening, try again in a minute.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
        <Card>
          <View style={styles.section}>
            <AppText variant="headline">Start a conversation</AppText>
            <AppText variant="caption" style={styles.note}>
              Posted to the Village Square for everyone in Epe Division. Our moderators keep this space respectful.
            </AppText>
          </View>
        </Card>

        <Card>
          <View style={styles.section}>
            <AppText variant="caption" style={styles.label}>
              Category
            </AppText>
            {categories.isPending ? (
              <SkeletonRow height={48} />
            ) : categories.isError ? (
              <ErrorState title="Categories could not be loaded" onRetry={() => categories.refetch()} />
            ) : (
              <View style={styles.chips}>
                {(categories.data ?? []).map((category) => (
                  <Pressable
                    key={category.id}
                    onPress={() => setCategoryId(category.id)}
                    accessibilityRole="button"
                    style={[styles.chip, categoryId === category.id ? styles.chipActive : null]}
                  >
                    <AppText
                      variant="caption"
                      style={categoryId === category.id ? styles.chipTextActive : styles.chipText}
                    >
                      {category.name}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        </Card>

        <Card>
          <View style={styles.section}>
            <AppText variant="caption" style={styles.label}>
              Title
            </AppText>
            <TextInput
              style={styles.input}
              value={title}
              onChangeText={setTitle}
              placeholder="What is it about?"
              placeholderTextColor={colors.charcoalMuted}
              maxLength={140}
            />
            <AppText variant="caption" style={styles.label}>
              First post
            </AppText>
            <TextInput
              style={[styles.input, styles.bodyInput]}
              value={body}
              onChangeText={setBody}
              placeholder="Share the details…"
              placeholderTextColor={colors.charcoalMuted}
              multiline
              maxLength={8000}
            />
            <Pressable
              onPress={submit}
              disabled={busy}
              accessibilityRole="button"
              style={[styles.submit, busy ? styles.submitDisabled : null]}
            >
              <AppText variant="title" style={styles.submitText}>
                {busy ? "Posting…" : session ? "Post to the Square" : "Sign in to post"}
              </AppText>
            </Pressable>
          </View>
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  pad: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  section: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  note: {
    color: colors.charcoalMuted,
  },
  label: {
    color: colors.charcoalMuted,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  chip: {
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  chipActive: {
    backgroundColor: colors.forest,
    borderColor: colors.forest,
  },
  chipText: {
    color: colors.charcoalMuted,
  },
  chipTextActive: {
    color: colors.white,
    fontWeight: "700",
  },
  input: {
    backgroundColor: colors.ivory,
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    fontSize: 15,
    color: colors.charcoal,
  },
  bodyInput: {
    minHeight: 120,
    textAlignVertical: "top",
  },
  submit: {
    backgroundColor: colors.charcoal,
    borderRadius: radius.md,
    alignItems: "center",
    paddingVertical: spacing.md,
    marginTop: spacing.xs,
  },
  submitDisabled: {
    opacity: 0.6,
  },
  submitText: {
    color: colors.white,
  },
});
