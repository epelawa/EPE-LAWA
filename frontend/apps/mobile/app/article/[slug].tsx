import { ScrollView, Share, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Screen } from "../../src/components/ui/screen";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { Card } from "../../src/components/ui/card";
import { ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { colors, radius, spacing } from "../../src/theme";
import {
  articleShareUrl,
  fetchArticleBySlug,
  fetchPublishedArticleBody,
  fetchRelatedArticles,
} from "../../src/features/news/queries";
import { ArticleBody } from "../../src/features/news/body";
import { relativeTime } from "../../src/lib/dates";

export default function ArticleScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();

  const article = useQuery({
    queryKey: ["news", "article", slug],
    queryFn: () => fetchArticleBySlug(String(slug)),
    enabled: typeof slug === "string" && slug.length > 0,
  });

  const body = useQuery({
    queryKey: ["news", "article-body", article.data?.id],
    queryFn: () => fetchPublishedArticleBody(article.data!.id),
    enabled: !!article.data?.id,
    staleTime: 5 * 60_000,
  });

  const related = useQuery({
    queryKey: ["news", "related", slug],
    queryFn: () => fetchRelatedArticles(String(slug)),
    enabled: typeof slug === "string" && slug.length > 0,
    staleTime: 5 * 60_000,
  });

  if (article.isLoading) {
    return (
      <Screen>
        <SkeletonRow height={200} />
        <SkeletonRow height={32} />
        <SkeletonRow height={120} />
      </Screen>
    );
  }

  if (article.isError || !article.data) {
    return (
      <Screen>
        <ErrorState
          title="Story could not be loaded"
          note="It may have been unpublished, or the connection dropped."
          onRetry={() => void article.refetch()}
        />
        <Button label="Back to News" variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }

  const a = article.data;

  const share = () => {
    void Share.share({
      message: `${a.title}\n\n${articleShareUrl(a.slug)}`,
      url: articleShareUrl(a.slug),
    }).catch(() => {});
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.scroll}>
        {a.cover_url ? (
          <Image
            source={{ uri: a.cover_url }}
            style={styles.cover}
            contentFit="cover"
            accessibilityLabel={a.cover_alt ?? a.title}
          />
        ) : null}
        {(a.cover_caption || a.cover_credit) && (
          <AppText variant="caption" style={styles.credit}>
            {[a.cover_caption, a.cover_credit ? `Credit: ${a.cover_credit}` : null].filter(Boolean).join(" · ")}
          </AppText>
        )}
        {a.category_label ? <AppText variant="caption" style={styles.category}>{a.category_label}</AppText> : null}
        <AppText variant="display">{a.title}</AppText>
        <AppText variant="caption" style={styles.meta}>
          {[a.author_name, relativeTime(a.published_at)].filter(Boolean).join(" · ")}
        </AppText>
        {a.summary ? <AppText variant="body" style={styles.summary}>{a.summary}</AppText> : null}
        <View style={styles.bodyWrap}>
          {body.isLoading ? (
            <SkeletonRow height={160} />
          ) : body.isError ? (
            <ErrorState
              title="Story text could not be loaded"
              note="The rest of this story is unavailable right now."
              onRetry={() => void body.refetch()}
            />
          ) : (
            <ArticleBody body={body.data} />
          )}
        </View>
        <Button label="Share this story" onPress={share} />
        {related.data && related.data.length > 0 ? (
          <View style={styles.relatedWrap}>
            <AppText variant="headline">More from EPE LAWA</AppText>
            {related.data.map((item) => (
              <Card key={item.slug}>
                <View style={styles.relatedCard}>
                  {item.cover_url ? (
                    <Image
                      source={{ uri: item.cover_url }}
                      style={styles.relatedCover}
                      contentFit="cover"
                      recyclingKey={item.slug}
                      accessibilityLabel={item.cover_alt ?? item.title}
                    />
                  ) : null}
                  <View style={styles.relatedBody}>
                    <AppText variant="title" numberOfLines={2}>
                      {item.title}
                    </AppText>
                    <AppText variant="caption" style={styles.meta}>
                      {[item.category_label, relativeTime(item.published_at)].filter(Boolean).join(" · ")}
                    </AppText>
                  </View>
                </View>
              </Card>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { gap: spacing.md, paddingBottom: spacing.xl },
  cover: { width: "100%", aspectRatio: 16 / 9, borderRadius: radius.card, backgroundColor: colors.sand },
  credit: { color: colors.charcoalMuted },
  category: { color: colors.forest },
  meta: { color: colors.charcoalMuted },
  summary: { color: colors.charcoal },
  bodyWrap: { gap: spacing.md },
  relatedWrap: { gap: spacing.sm, marginTop: spacing.md },
  relatedCard: { flexDirection: "row", gap: spacing.md, padding: spacing.md },
  relatedCover: { width: 96, height: 72, borderRadius: radius.sm, backgroundColor: colors.sand },
  relatedBody: { flex: 1, gap: 2 },
});
