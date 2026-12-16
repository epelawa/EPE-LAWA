import { useEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { useContentWidth } from "../../src/lib/content-frame";
import { ScrollView } from "../../src/components/ui/scroll";
import { SCROLL_FEEL } from "../../src/lib/scroll-feel";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, gradients, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Badge } from "../../src/components/ui/badge";
import { CoverImage, safeImageUrl } from "../../src/components/ui/cover-image";
import { openShare } from "../../src/components/ui/share-sheet";
import { tagLabels } from "../../src/features/news/types";
import { DETAIL_BAR_HEIGHT, DetailHeader, goBack } from "../../src/components/ui/detail-header";
import { IconButton } from "../../src/components/ui/icon-button";
import { EmptyState, ErrorState, Skeleton } from "../../src/components/ui/state-views";
import { Screen } from "../../src/components/ui/screen";
import { StoryRow } from "../../src/components/content/story-cards";
import { ArticleBody } from "../../src/features/news/body";
import { articleShareUrl, fetchArticleBySlug, fetchArticleEngagement, fetchPublishedArticleBody, fetchRelatedArticles } from "../../src/features/news/queries";
import { formatDateTime } from "../../src/lib/dates";
import { textScaleLabel, useLibrary } from "../../src/features/library/store";
import { openInApp } from "../../src/lib/browser";
import { haptic } from "../../src/lib/haptics";
import { useReadAloud } from "../../src/features/news/read-aloud";
import { bodyParagraphs, quoteText } from "../../src/features/news/plain-text";
import { loadPositions, recordReadingDay, savePosition } from "../../src/features/library/habits";
import { CommentSection } from "../../src/features/news/comment-section";
import { CorrectionPrompt } from "../../src/features/news/correction-sheet";
import { recordView } from "../../src/features/news/comments";
import { MediaViewer } from "../../src/features/chat/components/message-parts";
import { savedImageUrl } from "../../src/features/data/images";

/** Cover height ÷ width: 16:9 at the widest, 4:5 at the tallest, 3:2 until the photo loads. */
const COVER_RATIO_MIN = 9 / 16;
const COVER_RATIO_MAX = 5 / 4;
const COVER_RATIO_DEFAULT = 2 / 3;

export default function ArticleScreen() {
  const { slug: rawSlug } = useLocalSearchParams<{ slug: string }>();
  const slug = typeof rawSlug === "string" ? rawSlug : "";
  const insets = useSafeAreaInsets();
  const width = useContentWidth();
  // The cover box takes the photo's own shape, so it shows whole instead of being cropped
  // or stretched. Very tall or very wide photos are capped and shown uncropped ("contain").
  const [coverRatio, setCoverRatio] = useState<number | null>(null);
  /** Tapping the cover: the whole photo, full screen, not the cropped hero. */
  const [coverViewer, setCoverViewer] = useState(false);
  const coverFits = coverRatio === null || (coverRatio >= COVER_RATIO_MIN && coverRatio <= COVER_RATIO_MAX);
  const heroHeight = Math.round(width * Math.min(COVER_RATIO_MAX, Math.max(COVER_RATIO_MIN, coverRatio ?? COVER_RATIO_DEFAULT)));
  const scrollY = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<ScrollView>(null);
  const [toast, setToast] = useState<string | null>(null);
  const library = useLibrary();
  const reader = useReadAloud();
  const [resumeY, setResumeY] = useState<number | null>(null);
  const lastY = useRef(0);

  const article = useQuery({ queryKey: ["article", slug], queryFn: () => fetchArticleBySlug(slug), enabled: Boolean(slug) });
  const id = article.data?.id;
  const body = useQuery({ queryKey: ["article", slug, "body", id], queryFn: () => fetchPublishedArticleBody(id!), enabled: Boolean(id) });
  const engagement = useQuery({ queryKey: ["article", slug, "engagement", id], queryFn: () => fetchArticleEngagement(id!), enabled: Boolean(id) });
  const related = useQuery({
    queryKey: ["article", slug, "related", article.data?.category_slug ?? null],
    queryFn: () => fetchRelatedArticles(slug, article.data?.category_slug ?? null),
    enabled: Boolean(id),
  });

  useEffect(() => {
    void library.load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resume where you left off: offer to jump back to the saved position (kept on this phone).
  useEffect(() => {
    if (!slug) return;
    let alive = true;
    void loadPositions().then((positions) => {
      const saved = positions[slug];
      if (alive && saved && saved.y > 300) setResumeY(saved.y);
    });
    return () => {
      alive = false;
      if (lastY.current > 0) void savePosition(slug, lastY.current);
    };
  }, [slug]);

  // Reading history: remember the story once it has loaded.
  const loaded = article.data;
  useEffect(() => {
    if (!loaded) return;
    void recordReadingDay();
    useLibrary.getState().markRead(loaded);
    // Counts toward the story's views (once per reader per day, like the website), sent in batches.
    recordView(loaded.id);
  }, [loaded]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 1800);
    return () => clearTimeout(timer);
  }, [toast]);

  const share = () => {
    if (!article.data) return;
    const story = article.data;
    // Branded share sheet: WhatsApp, Facebook, X, Telegram, photo + caption (the cover), copy link, more apps.
    openShare({
      title: story.title,
      url: articleShareUrl(story.slug),
      text: story.summary ?? undefined,
      imageUrl: safeImageUrl(story.cover_url),
    });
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
  const saved = library.saved.some((s) => s.slug === story.slug);
  const toggleSave = () => {
    const now = useLibrary.getState().toggleSaved(story);
    if (now) haptic.success();
    else haptic.select();
    setToast(now ? "Saved to your library" : "Removed from saved");
  };
  const cycleText = () => {
    haptic.select();
    setToast(`Text size: ${textScaleLabel(useLibrary.getState().cycleTextScale())}`);
  };
  const openOnWebsite = () => void openInApp(articleShareUrl(story.slug));
  const paragraphs = body.data ? [story.title, ...bodyParagraphs(body.data)] : story.summary ? [story.title, story.summary] : [story.title];
  const toggleListen = () => {
    haptic.select();
    if (reader.state === "speaking") {
      reader.stop();
      return;
    }
    if (reader.start(paragraphs)) setToast("Reading aloud — tap the speaker again to stop");
  };
  const shareQuote = (quote: string) => {
    haptic.tap();
    openShare({ title: story.title, url: articleShareUrl(story.slug), text: quoteText(quote, story.title, articleShareUrl(story.slug)) });
  };
  const trackScroll = (y: number) => {
    lastY.current = y;
    if (resumeY !== null && y > 200) setResumeY(null);
  };
  const topButton = scrollY.interpolate({ inputRange: [heroHeight * 1.5, heroHeight * 2], outputRange: [0, 1], extrapolate: "clamp" });
  const views = engagement.data?.views ?? 0;
  const minutes = engagement.data?.readMinutes;
  const heroTranslate = scrollY.interpolate({ inputRange: [-heroHeight, 0, heroHeight], outputRange: [-heroHeight / 2, 0, heroHeight * 0.4], extrapolate: "clamp" });
  const heroScale = scrollY.interpolate({ inputRange: [-heroHeight, 0], outputRange: [2, 1], extrapolate: "clamp" });

  return (
    <View style={styles.screen}>
      <DetailHeader
        title={story.title}
        scrollY={scrollY}
        fadeAt={heroHeight - 40}
        right={
          <>
            <IconButton icon={reader.state === "speaking" ? "stop-circle-outline" : "volume-high-outline"} label={reader.state === "speaking" ? "Stop reading aloud" : "Listen to this story"} tone="scrim" size={20} onPress={toggleListen} />
            <IconButton icon="text-outline" label={`Text size: ${textScaleLabel(library.textScale)}. Tap to change`} tone="scrim" size={20} onPress={cycleText} />
            <IconButton icon={saved ? "bookmark" : "bookmark-outline"} label={saved ? "Remove from saved" : "Save story"} tone="scrim" size={20} onPress={toggleSave} />
            <IconButton icon="share-social-outline" label="Share story" tone="scrim" size={20} onPress={share} />
          </>
        }
      />
      <Animated.ScrollView
        {...SCROLL_FEEL}
        ref={scrollRef}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
        onScrollEndDrag={(event) => trackScroll(event.nativeEvent.contentOffset.y)}
        onMomentumScrollEnd={(event) => trackScroll(event.nativeEvent.contentOffset.y)}
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxxl }}
      >
        <Pressable onPress={() => { haptic.tap(); setCoverViewer(true); }} accessibilityRole="imagebutton" accessibilityLabel="View the cover photo full size">
          <Animated.View style={[styles.hero, { height: heroHeight, transform: [{ translateY: heroTranslate }, { scale: heroScale }] }]}>
            <CoverImage uri={story.cover_url} alt={story.cover_alt} style={StyleSheet.absoluteFill} thumb={720} fit={coverFits ? "cover" : "contain"} onSize={(w, h) => setCoverRatio(h / w)} />
            <LinearGradient colors={["rgba(10,16,35,0.45)", "rgba(10,16,35,0)", "rgba(10,16,35,0)"]} locations={[0, 0.35, 1]} style={StyleSheet.absoluteFill} />
            <View style={styles.heroZoom} pointerEvents="none">
              <Ionicons name="expand-outline" size={13} color={colors.white} />
              <AppText variant="caption" style={styles.heroZoomText}>View photo</AppText>
            </View>
          </Animated.View>
        </Pressable>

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
              <>
                <ArticleBody body={body.data} scale={library.textScale} onQuote={shareQuote} />
                <AppText variant="caption" tone="muted" style={styles.quoteHint}>Tip: press and hold any paragraph to share it as a quote.</AppText>
              </>
            ) : (
              <Pressable onPress={openOnWebsite} accessibilityRole="link" style={styles.webLink}>
                <AppText variant="body" tone="muted" style={styles.flex}>
                  The full text of this story is available on epelawa.com.
                </AppText>
                <Ionicons name="open-outline" size={18} color={colors.royalSteel} />
              </Pressable>
            )}
          </View>

          {tagLabels(story.tags).length > 0 ? (
            <View style={styles.tags}>
              {tagLabels(story.tags).slice(0, 8).map((tag) => (
                <Badge key={tag} label={`#${tag}`} />
              ))}
            </View>
          ) : null}

          <View style={styles.shareCard}>
            <View style={styles.flex}>
              <AppText variant="subtitle">Found this useful?</AppText>
              <AppText variant="caption">Share it with family and friends in Epe, or save it for later.</AppText>
            </View>
            <IconButton icon={saved ? "bookmark" : "bookmark-outline"} label={saved ? "Remove from saved" : "Save story"} tone="light" onPress={toggleSave} />
            <IconButton icon="share-social" label="Share story" tone="dark" onPress={share} />
          </View>
          {story.source_url ? (
            <Pressable
              onPress={() => { haptic.tap(); void openInApp(story.source_url as string).catch(() => undefined); }}
              accessibilityRole="link"
              style={styles.sourceRow}
            >
              <Ionicons name="newspaper-outline" size={16} color={colors.royalSteel} />
              <View style={styles.flex}>
                <AppText variant="small" tone="accent" style={styles.bold}>Read the original story</AppText>
                <AppText variant="caption">This report is based on a story by another newsroom.</AppText>
              </View>
              <Ionicons name="open-outline" size={16} color={colors.royalSteel} />
            </Pressable>
          ) : null}
          <Pressable onPress={openOnWebsite} accessibilityRole="link" style={styles.webRow}>
            <Ionicons name="globe-outline" size={16} color={colors.royalSteel} />
            <AppText variant="small" tone="accent" style={styles.bold}>
              Open on epelawa.com
            </AppText>
          </Pressable>

          <CorrectionPrompt articleId={story.id} slug={story.slug} />
          <CommentSection articleId={story.id} slug={story.slug} />

          {related.data && related.data.length > 0 ? (
            <View style={styles.related}>
              <AppText variant="label" tone="accent">
                Keep reading
              </AppText>
              {related.data.map((item) => (
                <StoryRow key={item.id} story={item} />
              ))}
            </View>
          ) : null}
        </View>
      </Animated.ScrollView>

      {/* The cover photo, whole and full screen (tap the hero). */}
      <MediaViewer item={coverViewer && story.cover_url ? { uri: safeImageUrl(savedImageUrl(story.cover_url, 720, false)) ?? story.cover_url, video: false } : null} onClose={() => setCoverViewer(false)} />

      {resumeY !== null ? (
        <View pointerEvents="box-none" style={[styles.resumeWrap, { bottom: insets.bottom + spacing.lg }]}>
          <Pressable
            onPress={() => {
              haptic.select();
              scrollRef.current?.scrollTo({ y: resumeY, animated: true });
              setResumeY(null);
            }}
            accessibilityRole="button"
            accessibilityLabel="Continue where you left off"
            style={({ pressed }) => [styles.resume, pressed && { opacity: 0.85 }]}
          >
            <Ionicons name="bookmark" size={16} color={colors.white} />
            <AppText variant="small" tone="inverse" style={styles.bold}>Continue where you left off</AppText>
            <Pressable onPress={() => setResumeY(null)} accessibilityRole="button" accessibilityLabel="Dismiss" hitSlop={12}>
              <Ionicons name="close" size={16} color={colors.iceBlue} />
            </Pressable>
          </Pressable>
        </View>
      ) : null}

      <Animated.View pointerEvents="box-none" style={[styles.topButton, { bottom: insets.bottom + spacing.lg, opacity: topButton }]}>
        <IconButton
          icon="arrow-up"
          label="Back to top"
          tone="dark"
          onPress={() => {
            haptic.select();
            scrollRef.current?.scrollTo({ y: 0, animated: true });
          }}
        />
      </Animated.View>

      {toast ? (
        <View pointerEvents="none" style={[styles.toast, { bottom: insets.bottom + spacing.xxxl + spacing.xl }]} accessibilityLiveRegion="polite">
          <AppText variant="small" tone="inverse" style={styles.bold}>
            {toast}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  center: { flex: 1, justifyContent: "center" },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  loading: { gap: spacing.md, paddingTop: spacing.lg },
  hero: { backgroundColor: colors.navy, overflow: "hidden" },
  heroZoom: { position: "absolute", right: spacing.md, bottom: spacing.md, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing.sm, minHeight: 30, borderRadius: radius.pill, backgroundColor: "rgba(10,16,35,0.55)" },
  heroZoomText: { color: colors.white },
  sheet: {
    marginTop: -radius.xl,
    backgroundColor: colors.surface,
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
  quoteHint: { marginTop: spacing.md },
  resumeWrap: { position: "absolute", left: 0, right: 0, alignItems: "center", zIndex: 30 },
  resume: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.midnight, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.pill, minHeight: 44 },
  webLink: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.cloud, borderRadius: radius.md, padding: spacing.md },
  sourceRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.cloud, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.sm },
  webRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs, minHeight: 44 },
  topButton: { position: "absolute", right: spacing.lg, zIndex: 22 },
  toast: { position: "absolute", alignSelf: "center", backgroundColor: colors.navy, borderRadius: 999, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, zIndex: 23 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
