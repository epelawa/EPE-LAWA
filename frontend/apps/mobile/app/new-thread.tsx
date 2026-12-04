import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Button } from "../src/components/ui/button";
import { Chip } from "../src/components/ui/chip";
import { TextField } from "../src/components/ui/text-field";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../src/components/ui/state-views";
import { BODY_MAX, TITLE_MAX, TITLE_MIN, createThread, fetchSquareCategories } from "../src/features/community/queries";
import { errorMessage } from "../src/lib/errors";
import { useAuth } from "../src/stores/auth";
import { useAuthGate } from "../src/lib/auth-intent";

/** Compose a new Village Square discussion through the website's forum_create_thread RPC. */
export default function NewThreadScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const session = useAuth((s) => s.session);
  const gate = useAuthGate();
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  const categories = useQuery({ queryKey: ["square", "categories"], queryFn: fetchSquareCategories, staleTime: 30 * 60 * 1000 });
  useEffect(() => {
    if (!categoryId && categories.data?.length) setCategoryId(categories.data[0]!.id);
  }, [categories.data, categoryId]);

  const create = useMutation({
    mutationFn: () => createThread(categoryId!, title, body),
    onSuccess: (slug) => {
      void client.invalidateQueries({ queryKey: ["square"] });
      void client.invalidateQueries({ queryKey: ["home", "square"] });
      if (slug) router.replace({ pathname: "/thread/[slug]", params: { slug } });
      else router.back();
    },
  });

  const titleLength = title.trim().length;
  const valid = Boolean(categoryId) && titleLength >= TITLE_MIN && titleLength <= TITLE_MAX && body.trim().length > 0;

  if (!session) {
    return (
      <View style={[styles.screen, styles.center, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
        <DetailHeader title="New discussion" />
        <EmptyState icon="lock-closed-outline" title="Sign in to post" note="Members can start discussions in the Village Square. Reading is open to everyone." actionLabel="Sign in" onAction={() => gate("/new-thread")} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <DetailHeader title="New discussion" />
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.md, paddingBottom: insets.bottom + spacing.xxl }]} keyboardShouldPersistTaps="handled">
        <AppText variant="headline">Start a discussion</AppText>
        <AppText variant="small" tone="muted">
          Be clear and kind. Posts follow the Village Square community rules.
        </AppText>

        <AppText variant="overline" tone="accent" style={styles.label}>
          Topic
        </AppText>
        {categories.isPending ? (
          <SkeletonRow height={48} />
        ) : categories.isError ? (
          <ErrorState error={categories.error} onRetry={() => void categories.refetch()} />
        ) : (
          <View style={styles.chips}>
            {(categories.data ?? []).map((category) => (
              <Chip key={category.id} label={category.name} selected={category.id === categoryId} onPress={() => setCategoryId(category.id)} />
            ))}
          </View>
        )}

        <TextField label="Title" value={title} onChangeText={setTitle} maxLength={TITLE_MAX} placeholder="What do you want to talk about?" hint={`${titleLength}/${TITLE_MAX}`} />
        <TextField label="Your post" value={body} onChangeText={setBody} maxLength={BODY_MAX} multiline placeholder="Share the details…" style={styles.body} />

        {create.isError ? (
          <View style={styles.error}>
            <AppText variant="small" tone="danger">
              {errorMessage(create.error)}
            </AppText>
          </View>
        ) : null}

        <Button label="Post to the Square" icon="send-outline" onPress={() => create.mutate()} disabled={!valid} loading={create.isPending} fullWidth />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  center: { justifyContent: "center" },
  content: { paddingHorizontal: spacing.lg, gap: spacing.md },
  label: { marginTop: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  body: { minHeight: 160, textAlignVertical: "top" },
  error: { backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
