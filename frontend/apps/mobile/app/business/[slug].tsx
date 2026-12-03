import { Linking, ScrollView, StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, gradients, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Badge } from "../../src/components/ui/badge";
import { Button } from "../../src/components/ui/button";
import { DETAIL_BAR_HEIGHT, DetailHeader, goBack } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { directionsHref, fetchBusinessBySlug, safeWebsite, telHref, whatsappHref } from "../../src/features/discover/queries";
import { publicMediaUrl } from "../../src/lib/media";

function InfoRow({ icon, label, value }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string }) {
  return (
    <View style={styles.info}>
      <View style={styles.infoIcon}>
        <Ionicons name={icon} size={16} color={colors.royalSteel} />
      </View>
      <View style={styles.flex}>
        <AppText variant="caption">{label}</AppText>
        <AppText variant="body" selectable>
          {value}
        </AppText>
      </View>
    </View>
  );
}

export default function BusinessScreen() {
  const { slug: rawSlug } = useLocalSearchParams<{ slug: string }>();
  const slug = typeof rawSlug === "string" ? rawSlug : "";
  const insets = useSafeAreaInsets();
  const business = useQuery({ queryKey: ["business", slug], queryFn: () => fetchBusinessBySlug(slug), enabled: Boolean(slug) });
  const topPad = insets.top + DETAIL_BAR_HEIGHT;

  if (business.data === null) {
    return (
      <View style={[styles.screen, { paddingTop: topPad }]}>
        <DetailHeader title="Business" />
        <EmptyState icon="storefront-outline" title="Business not found" note="This listing may have been removed or renamed." actionLabel="Go back" onAction={goBack} />
      </View>
    );
  }
  if (!business.data) {
    return (
      <View style={[styles.screen, styles.pad, { paddingTop: topPad }]}>
        <DetailHeader title="Business" />
        {business.isError ? <ErrorState error={business.error} onRetry={() => void business.refetch()} /> : [0, 1, 2].map((i) => <SkeletonRow key={i} />)}
      </View>
    );
  }

  const b = business.data;
  const call = telHref(b.phone);
  const whatsapp = whatsappHref(b.whatsapp);
  const website = safeWebsite(b.website);
  const directions = directionsHref(b.address, b.area);
  const open = (url: string | null) => url && void Linking.openURL(url).catch(() => undefined);

  return (
    <View style={styles.screen}>
      <DetailHeader title={b.name} />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxl }}>
        <LinearGradient colors={[...gradients.heroSoft]} style={[styles.hero, { paddingTop: topPad + spacing.lg }]}>
          <Avatar name={b.name} uri={publicMediaUrl(b.logo_key)} size={84} square />
          <AppText variant="headline" tone="inverse" style={styles.centerText} accessibilityRole="header">
            {b.name}
          </AppText>
          <View style={styles.badges}>
            <Badge label={b.category_label} tone="inverse" />
            {b.is_verified ? <Badge label="Verified" tone="success" icon="checkmark-circle" /> : null}
          </View>
        </LinearGradient>

        <View style={styles.body}>
          <View style={styles.actions}>
            {call ? <Button label="Call" icon="call" onPress={() => open(call)} style={styles.flex} /> : null}
            {whatsapp ? <Button label="WhatsApp" icon="logo-whatsapp" variant="secondary" onPress={() => open(whatsapp)} style={styles.flex} /> : null}
          </View>

          {b.description ? (
            <View style={styles.card}>
              <AppText variant="overline" tone="accent">
                About
              </AppText>
              <AppText variant="body" tone="soft">
                {b.description}
              </AppText>
            </View>
          ) : null}

          <View style={styles.card}>
            <AppText variant="overline" tone="accent">
              Details
            </AppText>
            {b.address ? <InfoRow icon="location-outline" label="Address" value={b.address} /> : null}
            {b.area ? <InfoRow icon="map-outline" label="Area" value={b.area} /> : null}
            {b.landmark ? <InfoRow icon="flag-outline" label="Landmark" value={b.landmark} /> : null}
            {b.phone ? <InfoRow icon="call-outline" label="Phone" value={b.phone} /> : null}
            {b.email ? <InfoRow icon="mail-outline" label="Email" value={b.email} /> : null}
            {!b.address && !b.area && !b.landmark && !b.phone && !b.email ? (
              <AppText variant="small" tone="muted">
                No contact details have been published for this business yet.
              </AppText>
            ) : null}
          </View>

          <View style={styles.links}>
            {directions ? <Button label="Get directions" icon="navigate-outline" variant="secondary" onPress={() => open(directions)} fullWidth /> : null}
            {website ? <Button label="Visit website" icon="globe-outline" variant="secondary" onPress={() => open(website)} fullWidth /> : null}
            {b.email ? <Button label="Send an email" icon="mail-outline" variant="ghost" onPress={() => open(`mailto:${b.email}`)} fullWidth /> : null}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { paddingHorizontal: spacing.lg },
  flex: { flex: 1 },
  centerText: { textAlign: "center" },
  hero: { alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl },
  badges: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap", justifyContent: "center" },
  body: { padding: spacing.lg, gap: spacing.md, marginTop: -spacing.xl },
  actions: { flexDirection: "row", gap: spacing.sm },
  card: { backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  info: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  infoIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  links: { gap: spacing.sm },
});
