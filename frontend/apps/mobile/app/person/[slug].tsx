import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Screen } from "../../src/components/ui/screen";
import { AppText } from "../../src/components/ui/text";
import { Card } from "../../src/components/ui/card";
import { ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { colors, spacing } from "../../src/theme";
import { publicMediaUrl } from "../../src/lib/media";
import { fetchPersonBySlug } from "../../src/features/discover/queries";

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
}

function termText(office: { term_start: string | null; term_end: string | null; is_current: boolean | null }): string {
  const start = office.term_start ? office.term_start.slice(0, 4) : null;
  const end = office.is_current ? "present" : office.term_end ? office.term_end.slice(0, 4) : null;
  return [start, end].filter(Boolean).join("–");
}

export default function PersonDetailScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const query = useQuery({
    queryKey: ["discover", "person", slug],
    queryFn: () => fetchPersonBySlug(slug),
  });

  if (query.isPending) {
    return (
      <Screen>
        <View style={styles.pad}>
          <SkeletonRow height={120} />
          <SkeletonRow height={96} />
        </View>
      </Screen>
    );
  }

  if (query.isError) {
    return (
      <Screen>
        <View style={styles.pad}>
          <ErrorState title="This profile could not be loaded" onRetry={() => query.refetch()} />
        </View>
      </Screen>
    );
  }

  const person = query.data;
  if (!person) {
    return (
      <Screen>
        <View style={styles.pad}>
          <ErrorState
            title="Profile not found"
            note="This record may have been removed from the directory."
            onRetry={() => router.back()}
          />
        </View>
      </Screen>
    );
  }

  const portrait = publicMediaUrl(person.portrait_key);
  const name = person.preferred_name || person.full_name;
  const paragraphs = (person.biography ?? "")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.pad}>
        <Card>
          <View style={styles.headRow}>
            {portrait ? (
              <Image
                source={{ uri: portrait }}
                style={styles.portrait}
                contentFit="cover"
                accessibilityLabel={person.portrait_alt ?? name}
              />
            ) : (
              <View style={[styles.portrait, styles.portraitFallback]}>
                <AppText variant="headline" style={styles.fallbackInitials}>
                  {initials(person.full_name)}
                </AppText>
              </View>
            )}
            <View style={styles.headCopy}>
              <AppText variant="headline">{name}</AppText>
              {person.community ? (
                <AppText variant="caption" style={styles.meta}>
                  {person.community}
                  {person.is_verified ? "  ·  Verified" : ""}
                </AppText>
              ) : null}
            </View>
          </View>
          {person.community_note ? (
            <View style={styles.noteBox}>
              <AppText variant="caption" style={styles.noteText}>
                {person.community_note}
              </AppText>
            </View>
          ) : null}
        </Card>

        {paragraphs.length > 0 ? (
          <Card>
            <View style={styles.section}>
              <AppText variant="title" style={styles.sectionTitle}>
                Biography
              </AppText>
              {paragraphs.map((paragraph, index) => (
                <AppText key={index} variant="body" style={styles.paragraph}>
                  {paragraph}
                </AppText>
              ))}
            </View>
          </Card>
        ) : null}

        {person.offices.length > 0 ? (
          <Card>
            <View style={styles.section}>
              <AppText variant="title" style={styles.sectionTitle}>
                Public offices
              </AppText>
              {person.offices.map((office) => (
                <View key={office.id} style={styles.officeRow}>
                  <AppText variant="body" style={styles.officeTitle}>
                    {office.title}
                    {office.institution ? `, ${office.institution}` : ""}
                  </AppText>
                  <AppText variant="caption" style={styles.meta}>
                    {termText(office)}
                  </AppText>
                </View>
              ))}
            </View>
          </Card>
        ) : null}

        {person.sources.length > 0 ? (
          <Card>
            <View style={styles.section}>
              <AppText variant="title" style={styles.sectionTitle}>
                Sources
              </AppText>
              {person.sources.map((source) =>
                source.url ? (
                  <Pressable
                    key={source.id}
                    accessibilityRole="link"
                    onPress={() => {
                      const url = source.url;
                      if (url) void Linking.openURL(url);
                    }}
                  >
                    <AppText variant="caption" style={styles.sourceLink} numberOfLines={2}>
                      {source.citation}
                    </AppText>
                  </Pressable>
                ) : (
                  <AppText key={source.id} variant="caption" style={styles.meta}>
                    {source.citation}
                  </AppText>
                ),
              )}
            </View>
          </Card>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  pad: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  headRow: {
    flexDirection: "row",
    gap: spacing.lg,
    alignItems: "center",
    padding: spacing.lg,
  },
  portrait: {
    width: 84,
    height: 84,
    borderRadius: 999,
    backgroundColor: colors.sand,
  },
  portraitFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  fallbackInitials: {
    color: colors.forest,
  },
  headCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  meta: {
    color: colors.charcoalMuted,
  },
  noteBox: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.lg,
    backgroundColor: colors.sand,
    borderRadius: 10,
    padding: spacing.md,
  },
  noteText: {
    color: colors.charcoal,
  },
  section: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  sectionTitle: {
    color: colors.forest,
  },
  paragraph: {
    color: colors.charcoal,
  },
  officeRow: {
    gap: 2,
  },
  officeTitle: {
    color: colors.charcoal,
    fontWeight: "600",
  },
  sourceLink: {
    color: colors.forest,
    fontWeight: "600",
    textDecorationLine: "underline",
  },
});
