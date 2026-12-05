import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { ScrollView } from "../src/components/ui/scroll";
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
import { BODY_MAX, TITLE_MAX, TITLE_MIN, createThread, fetchSquareCategories, validatePoll } from "../src/features/community/queries";
import { readJson, writeJson } from "../src/lib/storage";
import { Ionicons } from "@expo/vector-icons";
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
  const [pollOn, setPollOn] = useState(false);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<string[]>(["", ""]);
  const [restored, setRestored] = useState(false);

  // The draft (title, text, poll) survives leaving the screen or the app closing.
  useEffect(() => {
    void readJson<{ categoryId?: string; title?: string; body?: string; question?: string; options?: string[] } | null>(DRAFT, null).then((d) => {
      if (d) {
        if (typeof d.categoryId === "string") setCategoryId(d.categoryId);
        if (typeof d.title === "string") setTitle(d.title);
        if (typeof d.body === "string") setBody(d.body);
        if (typeof d.question === "string" && d.question) {
          setQuestion(d.question);
          setPollOn(true);
        }
        if (Array.isArray(d.options) && d.options.length >= 2) setOptions(d.options.filter((o) => typeof o === "string").slice(0, 10));
      }
      setRestored(true);
    });
  }, []);
  useEffect(() => {
    if (!restored) return;
    const timer = setTimeout(() => void writeJson(DRAFT, title || body || question ? { categoryId, title, body, question: pollOn ? question : "", options } : null), 500);
    return () => clearTimeout(timer);
  }, [body, categoryId, options, pollOn, question, restored, title]);

  const categories = useQuery({ queryKey: ["square", "categories"], queryFn: fetchSquareCategories, staleTime: 30 * 60 * 1000 });
  useEffect(() => {
    if (restored && !categoryId && categories.data?.length) setCategoryId(categories.data[0]!.id);
  }, [categories.data, categoryId, restored]);

  const create = useMutation({
    mutationFn: () => createThread(categoryId!, title, body, pollOn && question.trim() ? { question, options } : null),
    onSuccess: (slug) => {
      void writeJson(DRAFT, null);
      void client.invalidateQueries({ queryKey: ["square"] });
      void client.invalidateQueries({ queryKey: ["home", "square"] });
      if (slug) router.replace({ pathname: "/thread/[slug]", params: { slug } });
      else router.back();
    },
  });

  const titleLength = title.trim().length;
  const pollProblem = pollOn ? validatePoll({ question, options }) : null;
  const valid = Boolean(categoryId) && titleLength >= TITLE_MIN && titleLength <= TITLE_MAX && body.trim().length > 0 && !pollProblem;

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

        <AppText variant="label" tone="accent" style={styles.label}>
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

        {pollOn ? (
          <View style={styles.poll}>
            <View style={styles.pollHead}>
              <Ionicons name="stats-chart" size={16} color={colors.royalSteel} />
              <AppText variant="subtitle" style={styles.flex}>
                Poll
              </AppText>
              <Pressable onPress={() => setPollOn(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Remove poll">
                <Ionicons name="close" size={18} color={colors.inkMuted} />
              </Pressable>
            </View>
            <TextField label="Question" value={question} onChangeText={setQuestion} maxLength={300} placeholder="e.g. Which market day works best?" />
            {options.map((option, i) => (
              <View key={i} style={styles.optionRow}>
                <TextInput
                  value={option}
                  onChangeText={(v) => setOptions((list) => list.map((o, j) => (j === i ? v : o)))}
                  placeholder={`Option ${i + 1}`}
                  placeholderTextColor={colors.silver}
                  maxLength={120}
                  style={styles.optionInput}
                  accessibilityLabel={`Poll option ${i + 1}`}
                />
                {options.length > 2 ? (
                  <Pressable onPress={() => setOptions((list) => list.filter((_, j) => j !== i))} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove option ${i + 1}`}>
                    <Ionicons name="remove-circle-outline" size={20} color={colors.inkMuted} />
                  </Pressable>
                ) : null}
              </View>
            ))}
            {options.length < 10 ? <Button label="Add option" icon="add" variant="ghost" size="sm" onPress={() => setOptions((list) => [...list, ""])} /> : null}
            {pollProblem && (question.trim() || options.some((o) => o.trim())) ? (
              <AppText variant="caption" tone="danger">
                {pollProblem}
              </AppText>
            ) : (
              <AppText variant="caption" tone="muted">
                Members vote once; only totals are shown.
              </AppText>
            )}
          </View>
        ) : (
          <Button label="Add a poll" icon="stats-chart-outline" variant="secondary" onPress={() => setPollOn(true)} />
        )}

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

const DRAFT = "new-thread-draft.v1";

const styles = StyleSheet.create({
  flex: { flex: 1 },
  poll: { backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  pollHead: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  optionRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  optionInput: { flex: 1, height: 44, borderRadius: radius.md, backgroundColor: colors.cloud, paddingHorizontal: spacing.md, fontSize: 15, color: colors.ink },
  screen: { flex: 1, backgroundColor: colors.cloud },
  center: { justifyContent: "center" },
  content: { paddingHorizontal: spacing.lg, gap: spacing.md },
  label: { marginTop: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  body: { minHeight: 160, textAlignVertical: "top" },
  error: { backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
