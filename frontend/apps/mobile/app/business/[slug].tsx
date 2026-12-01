import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Screen } from "../../src/components/ui/screen";
import { AppText } from "../../src/components/ui/text";
import { Card } from "../../src/components/ui/card";
import { ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { colors, radius, spacing } from "../../src/theme";
import { publicMediaUrl } from "../../src/lib/media";
import {
  directionsHref,
  fetchBusinessBySlug,
  safeWebsite,
  telHref,
  whatsappHref,
} from "../../src/features/discover/queries";

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
}

function ActionButton({ label, onPress, primary }: { label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.action, primary ? styles.actionPrimary : null]}
    >
      <AppText variant="caption" style={primary ? styles.actionTextPrimary : styles.actionText}>
        {label}
      </AppText>
    </Pressable>
  );
}

export default function BusinessDetailScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const query = useQuery({
    queryKey: ["discover", "business", slug],
    queryFn: () => fetchBusinessBySlug(slug),
  });

  if (query.isPending) {
    return (
      <Screen>
        <View style={styles.pad}>
          <SkeletonRow height={140} />
          <SkeletonRow height={96} />
        </View>
      </Screen>
    );
  }

  if (query.isError) {
    return (
      <Screen>
        <View style={styles.pad}>
          <ErrorState title="This business could not be loaded" onRetry={() => query.refetch()} />
        </View>
      </Screen>
    );
  }

  const business = query.data;
  if (!business) {
    return (
      <Screen>
        <View style={styles.pad}>
          <ErrorState
            title="Business not found"
            note="It may have been removed from the directory."
            onRetry={() => router.back()}
          />
        </View>
      </Screen>
    );
  }

  const logo = publicMediaUrl(business.logo_key);
  const tel = telHref(business.phone);
  const wa = whatsappHref(business.whatsapp);
  const website = safeWebsite(business.website);
  const directions = directionsHref(business.address, business.area);

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.pad}>
        <Card>
          {logo ? (
            <Image source={{ uri: logo }} style={styles.hero} contentFit="cover" accessibilityLabel={business.name} />
          ) : (
            <View style={[styles.hero, styles.heroFallback]}>
              <AppText variant="display" style={styles.fallbackInitials}>
                {initials(business.name)}
              </AppText>
            </View>
          )}
          <View style={styles.body}>
            {business.category_label ? (
              <AppText variant="caption" style={styles.category}>
                {business.category_label}
                {business.is_verified ? "  ·  Verified" : ""}
              </AppText>
            ) : null}
            <AppText variant="headline">{business.name}</AppText>
            {business.description ? (
              <AppText variant="body" style={styles.description}>
                {business.description}
              </AppText>
            ) : null}
            {business.address || business.area || business.landmark ? (
              <View style={styles.block}>
                <AppText variant="caption" style={styles.label}>
                  Where
                </AppText>
                <AppText variant="body">
                  {[business.address, business.landmark, business.area].filter(Boolean).join(", ")}
                </AppText>
              </View>
            ) : null}
            {tel || wa || website || directions ? (
              <View style={styles.actions}>
                {tel ? <ActionButton label="Call" primary onPress={() => void Linking.openURL(tel)} /> : null}
                {wa ? <ActionButton label="WhatsApp" onPress={() => void Linking.openURL(wa)} /> : null}
                {directions ? <ActionButton label="Directions" onPress={() => void Linking.openURL(directions)} /> : null}
                {website ? <ActionButton label="Website" onPress={() => void Linking.openURL(website)} /> : null}
              </View>
            ) : null}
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
    gap: spacing.lg,
  },
  hero: {
    width: "100%",
    aspectRatio: 2 / 1,
    backgroundColor: colors.sand,
  },
  heroFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  fallbackInitials: {
    color: colors.forest,
  },
  body: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  category: {
    color: colors.forest,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  description: {
    color: colors.charcoal,
  },
  block: {
    gap: spacing.xs,
  },
  label: {
    color: colors.charcoalMuted,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  action: {
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.forest,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  actionPrimary: {
    backgroundColor: colors.forest,
  },
  actionText: {
    color: colors.forest,
    fontWeight: "700",
  },
  actionTextPrimary: {
    color: colors.white,
    fontWeight: "700",
  },
});
