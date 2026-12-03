import { useRef } from "react";
import { Animated, Share, StyleSheet, View, useWindowDimensions } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, gradients, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Badge } from "../../src/components/ui/badge";
import { CoverImage } from "../../src/components/ui/cover-image";
import { DetailHeader, goBack } from "../../src/components/ui/detail-header";
import { IconButton } from "../../src/components/ui/icon-button";
import { EmptyState, ErrorState, Skeleton } from "../../src/components/ui/state-views";
import { Screen } from "../../src/components/ui/screen";
import { StoryRow } from "../../src/components/content/story-cards";
import { ArticleBody } from "../../src/features/news/body";
import { articleShareUrl, fetchArticleBySlug, fetchArticleEngagement, fetchPublishedArticleBody, fetchRelatedArticles } from "../../src/features/news/queries";
import { formatDateTime } from "../../src/lib/dates";

export default function ArticleScreen() {
  const { slug: rawSlug } = useLocalSearchParams<{ slug: string }>();
  const slug = typeof rawSlug === "string" ? rawSlug : "";
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const heroHeight = Math.round(width * 0.78);
  const scrollY = useRef(new Animated.Value(0)).current;

  const article = useQuery({ queryKey: ["article", slug], queryFn: () => fetchArticleBySlug(slug), enabled: Boolean(slug) });
  const id = article.data?.id;
  const body = useQuery({ queryKey: ["article", slug, "body", id], queryFn: () => fetchPublishedArticleBody(id!), enabled: Boolean(id) });
  const engagement = useQuery({ queryKey: ["article", slug, "engagement", id], queryFn: () => fetchArticleEngagement(id!), enabled: Boolean(id) });
  const related = useQuery({
    queryKey: ["article", slug, "related", article.data?.category_slug ?? null],
    queryFn: () => fetchRelatedArticles(slug, article.data?.category_slug ?? null),
    enabled: Boolean(id),
  });

  const share = () => {
    if (!article.data) return;
    const url = articleShareUrl(article.data.slug);
    void Share.share({ title: article.data.title, message: `${article.data.title}\n\n${url}`, url }).catch(() => undefined);
  };

  if (article.data === null || (!slug && !article.isPending)) {
    return (
      <Screen topInset style={styles.center}>
        <DetailHeader />
        <EmptyState icon="newspaper-outline" title="Story not found" note="This story may have been moved or unpublished." actionLabel="Go back" onAction={goBack} />
      </Screen>
    );
  }
  if (!article.data) {
    return (
      <Screen topInset style={styles.center}>
        <DetailHeader />
        {article.isError ? (
          <ErrorState error={article.error} onRetry={() => void article.refetch()} />
        ) : (
          <View style={styles.loading}>
            <Skeleton height={heroHeight * 0.7} round={radius.xl} />
            <Skeleton height={28} width="90%" />
            <Skeleton height={28} width="70%" />
            <Skeleton height={14} width="40%" />
          </View>
        )}
      </Screen>
    );
  }

  const story = article.data;
  const views = engagement.data?.views ?? 0;
  const minutes = engagement.data?.readMinutes;
  const heroTranslate = scrollY.interpolate({ inputRange: [-heroHeight, 0, heroHeight], outputRange: [-heroHeight / 2, 0, heroHeight * 0.4], extrapolate: "clamp" });
  const heroScale = scrollY.interpolate({ inputRange: [-heroHeight, 0], outputRange: [2, 1], extrapolateRight: "clamp" });

  return (
    <View style={styles.screen}>
      <DetailHeader title={story.title} scrollY={scrollY} fadeAt={heroHeight - 40} right={<IconButton icon="share-social-outline" label="Share story" tone="scrim" onPress={share} />} />
      <Animated.ScrollView
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxxl }}
      >
        <Animated.View style={[styles.hero, { height: heroHeight, transform: [{ translateY: heroTranslate }, { scale: heroScale }] }]}>
          <CoverImage uri={story.cover_url} alt={story.cover_alt} style={StyleSheet.absoluteFill} />
          <LinearGradient colors={["rgba(10,16,35,0.45)", "rgba(10,16,35,0)", "rgba(10,16,35,0)"]} locations={[0, 0.35, 1]} style={StyleSheet.absoluteFill} />
        </Animated.View>

        <View style={styles.sheet}>
          <View style={styles.badges}>
            {story.is_breaking ? <Badge label="Breaking" tone="live" icon="flash" /> : null}
            {story.category_label ? <Badge label={story.category_label} tone="info" /> : null}
          </View>
          <AppText variant="display" accessibilityRole="header">
            {story.title}
          </AppText>
          {story.summary ? (
            <AppText variant="body" tone="soft" style={styles.summary}>
              {story.summary}
            </AppText>
          ) : null}

          <View style={styles.byline}>
            <View style={styles.authorDot}>
              <Ionicons name="person" size={14} color={colors.royalSteel} />
            </View>
            <View style={styles.flex}>
              <AppText variant="small" style={styles.bold}>
                {story.author_name || "EPE LAWA Newsroom"}
              </AppText>
              <AppText variant="caption">
                {[formatDateTime(story.published_at), minutes ? `${minutes} min read` : null, views ? `${views.toLocaleString()} views` : null].filter(Boolean).join("  ·  ")}
              </AppText>
            </View>
          </View>

          {story.cover_caption || story.cover_credit ? (
            <AppText variant="caption" style={styles.caption}>
              {[story.cover_caption, story.cover_credit ? `Photo: ${story.cover_credit}` : null].filter(Boolean).join(" — ")}
            </AppText>
          ) : null}

          <View style={styles.body}>
            {body.isPending && body.fetchStatus !== "idle" ? (
              <View style={styles.loading}>
                {[100, 96, 98, 80, 94, 60].map((w, i) => (
                  <Skeleton key={i} height={14} width={`${w}%`} />
                ))}
              </View>
            ) : body.isError ? (
              <ErrorState error={body.error} title="The story text didn’t load" onRetry={() => void body.refetch()} />
            ) : body.data ? (
              <ArticleBody body={body.data} />
            ) : (
              <AppText variant="body" tone="muted">
                The full text of this story is available on epelawa.com.
              </AppText>
            )}
          </View>

          {story.tags && story.tags.length > 0 ? (
            <View style={styles.tags}>
              {story.tags.slice(0, 8).map((tag) => (
                <Badge key={tag} label={`#${tag}`} />
              ))}
            </View>
          ) : null}

          <View style={styles.shareCard}>
            <View style={styles.flex}>
              <AppText variant="subtitle">Found this useful?</AppText>
              <AppText variant="caption">Share it with family and friends in Epe.</AppText>
            </View>
            <IconButton icon="share-social" label="Share story" tone="dark" onPress={share} />
          </View>

          {related.data && related.data.length > 0 ? (
            <View style={styles.related}>
              <AppText variant="overline" tone="accent">
                Keep reading
              </AppText>
              {related.data.map((item) => (
                <StoryRow key={item.id} story={item} />
              ))}
            </View>
          ) : null}
        </View>
      </Animated.ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.white },
  center: { flex: 1, justifyContent: "center" },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  loading: { gap: spacing.md, paddingTop: spacing.lg },
  hero: { backgroundColor: colors.navy, overflow: "hidden" },
  sheet: {
    marginTop: -radius.xl,
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    gap: spacing.md,
  },
  badges: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  summary: { fontSize: 17, lineHeight: 26 },
  byline: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  authorDot: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  caption: { fontStyle: "italic" },
  body: { paddingTop: spacing.sm },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  shareCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.cloud, borderRadius: radius.lg, padding: spacing.lg, marginTop: spacing.md },
  related: { marginTop: spacing.lg, gap: spacing.xs },
});
