/**
 * Business profile — parity with epelawa.com/business-directory/<slug>:
 * logo, verified + featured badges, call / WhatsApp / Message (Square chat
 * with the owner) / Directions (Map AI) / Google Maps / website,
 * opening hours with "Open now", photo gallery, "More in <category>" and the
 * owner claim. Shows the list row instantly (from the Discover/Home cache)
 * while the full profile loads; the gallery/featured/claimed details come
 * from one public RPC so a profile costs at most three small requests.
 * A route-level ErrorBoundary means a bad record can never blank the screen.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Linking, Pressable, StyleSheet, View } from "react-native";
import { ScrollView } from "../../src/components/ui/scroll";
import { SCROLL_FEEL } from "../../src/lib/scroll-feel";
import { useQuery, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";
import { savedImageUrl } from "../../src/features/data/images";
import { PhotoCarousel, type GalleryPhoto } from "../../src/features/listings/gallery";
import { dataSaverOn } from "../../src/features/data/saver";
import { router, useLocalSearchParams, type ErrorBoundaryProps } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, gradients, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Badge } from "../../src/components/ui/badge";
import { Button } from "../../src/components/ui/button";
import { IconButton } from "../../src/components/ui/icon-button";
import { useFavourites, useIsFavourite } from "../../src/features/library/favourites";
import { Fab } from "../../src/components/ui/fab";
import { Sheet } from "../../src/components/ui/sheet";
import { TextField } from "../../src/components/ui/text-field";
import { showToast } from "../../src/components/ui/dialog";
import { openShare } from "../../src/components/ui/share-sheet";
import { BusinessRow } from "../../src/components/content/directory-cards";
import { SponsoredCarousel } from "../../src/components/content/sponsored-carousel";
import { DETAIL_BAR_HEIGHT, DetailHeader, goBack } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, Skeleton } from "../../src/components/ui/state-views";
import {
  claimBusiness,
  directionsHref,
  fetchBusinessBySlug,
  fetchBusinessExtras,
  fetchRelatedBusinesses,
  safeWebsite,
  telHref,
  whatsappHref,
} from "../../src/features/discover/queries";
import type { BusinessDetail, BusinessListItem } from "../../src/features/discover/types";
import { businessOpenNow, hourRows, parseBusinessHours } from "../../src/features/discover/hours";
import { publicMediaUrl } from "../../src/lib/media";
import { siteLink } from "../../src/lib/config";
import { haptic } from "../../src/lib/haptics";
import { useAuth } from "../../src/stores/auth";
import { useAuthGate } from "../../src/lib/auth-intent";
import { openBusinessChat } from "../../src/features/chat/api";
import { errorMessage } from "../../src/lib/errors";
import type { Href } from "expo-router";

/** Any render error on this screen lands here instead of a blank page. */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
      <DetailHeader title="Business" />
      <EmptyState icon="storefront-outline" title="This profile didn’t open" note="Something in this listing couldn’t be shown. Try again, or go back to the directory." actionLabel="Try again" onAction={() => void retry()} />
    </View>
  );
}

/** The row the member just tapped (Discover list or Home chips), to paint instantly. */
function cachedRow(client: QueryClient, slug: string): BusinessListItem | undefined {
  for (const [, data] of client.getQueriesData<InfiniteData<BusinessListItem[]> | BusinessListItem[]>({ queryKey: ["discover", "businesses"] })) {
    const pages = data && !Array.isArray(data) ? data.pages : [];
    for (const page of pages) {
      const hit = Array.isArray(page) ? page.find((b) => b?.slug === slug) : undefined;
      if (hit) return hit;
    }
  }
  const home = client.getQueryData<BusinessListItem[]>(["home", "businesses"]);
  return Array.isArray(home) ? home.find((b) => b?.slug === slug) : undefined;
}

function InfoRow({ icon, label, value, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "link" : undefined} style={({ pressed }) => [styles.info, pressed && styles.pressed]}>
      <View style={styles.infoIcon}>
        <Ionicons name={icon} size={16} color={colors.royalSteel} />
      </View>
      <View style={styles.flex}>
        <AppText variant="caption">{label}</AppText>
        <AppText variant="body" selectable tone={onPress ? "accent" : undefined}>
          {value}
        </AppText>
      </View>
    </Pressable>
  );
}

export default function BusinessScreen() {
  const { slug: rawSlug } = useLocalSearchParams<{ slug: string }>();
  const slug = typeof rawSlug === "string" ? rawSlug : "";
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const gate = useAuthGate();
  const [messaging, setMessaging] = useState(false);
  const scrollY = useRef(new Animated.Value(0)).current;
  const preview = useMemo(() => cachedRow(client, slug), [client, slug]);

  const business = useQuery({
    queryKey: ["business", slug],
    queryFn: () => fetchBusinessBySlug(slug),
    enabled: Boolean(slug),
    staleTime: 10 * 60_000,
    // Paint the tapped row at once; the full profile replaces it in a moment.
    placeholderData: preview ? ({ landmark: null, phone: null, whatsapp: null, email: null, website: null, ...preview } as BusinessDetail) : undefined,
  });
  const loaded = business.data && !business.isPlaceholderData ? business.data : null;
  const extras = useQuery({ queryKey: ["business", slug, "extras"], queryFn: () => fetchBusinessExtras(slug), enabled: Boolean(loaded), staleTime: 30 * 60_000 });
  const related = useQuery({
    queryKey: ["business", slug, "related", loaded?.category_slug],
    queryFn: () => fetchRelatedBusinesses(loaded!.category_slug, loaded!.id),
    enabled: Boolean(loaded?.category_slug),
    staleTime: 30 * 60_000,
  });
  const topPad = insets.top + DETAIL_BAR_HEIGHT;
  const favourite = useIsFavourite(slug);
  useEffect(() => { void useFavourites.getState().load(); }, []);

  if (business.data === null) {
    return (
      <View style={[styles.screen, { paddingTop: topPad }]}>
        <DetailHeader title="Business" />
        <EmptyState icon="storefront-outline" title="Business not found" note="This listing may have been removed or renamed. Browse the directory for others nearby." actionLabel="Open the directory" onAction={() => router.replace("/(tabs)/discover")} />
      </View>
    );
  }
  if (!business.data) {
    return (
      <View style={[styles.screen, { paddingTop: topPad }]}>
        <DetailHeader title="Business" />
        {business.isError ? (
          <ErrorState error={business.error} onRetry={() => void business.refetch()} />
        ) : (
          <View style={styles.loading}>
            <Skeleton height={84} width={84} round={20} />
            <Skeleton height={24} width="60%" />
            <Skeleton height={120} round={radius.lg} />
            <Skeleton height={160} round={radius.lg} />
          </View>
        )}
      </View>
    );
  }

  const b = business.data;
  const call = telHref(b.phone);
  const whatsapp = whatsappHref(b.whatsapp);
  const website = safeWebsite(b.website);
  const directions = directionsHref(b.address, b.area);
  const open = (url: string | null) => url && void Linking.openURL(url).catch(() => showToast("No app on this phone can open that link."));
  const hours = parseBusinessHours(b.hours);
  const openNow = businessOpenNow(hours);
  const gallery: GalleryPhoto[] = (extras.data?.photos ?? []).flatMap((photo) => {
    const url = publicMediaUrl(photo.key);
    return url ? [{ id: photo.id, url, thumb: savedImageUrl(url, 480, dataSaverOn()) ?? url, alt: photo.alt ?? b.name }] : [];
  });
  // Message: the Square chat with the owner (only listings with an owner).
  const canMessage = extras.data?.claimed === true;
  const message = async () => {
    if (!gate(`/business/${b.slug}`) || messaging) return;
    haptic.select();
    setMessaging(true);
    try {
      const id = await openBusinessChat(b.slug);
      router.push(`/chats/${id}` as Href);
    } catch (error) {
      const text = String((error as { message?: unknown })?.message ?? "");
      showToast(/business_own_listing/.test(text) ? "This is your own listing." : /business_owner_unavailable/.test(text) ? "This business can’t receive messages in EPE LAWA yet." : errorMessage(error), { icon: "chatbubble-ellipses-outline" });
    } finally {
      setMessaging(false);
    }
  };
  // Directions: Map AI with this business as the destination; it asks the way at once.
  const goThere = () => {
    haptic.select();
    const point = extras.data?.point;
    router.push({ pathname: "/map-ai", params: { to: [b.name, b.area].filter(Boolean).join(", ").slice(0, 80), ...(point ? { lat: String(point.lat), lng: String(point.lng) } : {}) } } as unknown as Href);
  };
  // Favourites stay on this phone (Settings → Account → Favourite businesses).
  const toggleFavourite = () => {
    const added = useFavourites.getState().toggle({ slug: b.slug, name: b.name, category: b.category_label ?? null, area: b.area ?? null, logoKey: b.logo_key ?? null });
    haptic.select();
    showToast(added ? "Added to your favourites" : "Removed from your favourites", { icon: added ? "heart" : "heart-outline" });
  };
  const shareUrl = siteLink(`/business-directory/${encodeURIComponent(b.slug)}`);
  const share = () => openShare({ title: b.name, url: shareUrl, text: [b.category_label, b.area].filter(Boolean).join(" · "), imageUrl: publicMediaUrl(b.logo_key) });

  return (
    <View style={styles.screen}>
      <DetailHeader
        title={b.name}
        scrollY={scrollY}
        fadeAt={200}
        right={
          <View style={styles.headerActions}>
            <IconButton icon={favourite ? "heart" : "heart-outline"} label={favourite ? "Remove from favourites" : "Add to favourites"} tone="scrim" onPress={toggleFavourite} />
            <IconButton icon="share-social-outline" label="Share this business" tone="scrim" onPress={share} />
          </View>
        }
      />
      <Animated.ScrollView
        {...SCROLL_FEEL}
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxl }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
      >
        <LinearGradient colors={[...gradients.heroSoft]} style={[styles.hero, { paddingTop: topPad + spacing.lg }]}>
          <Avatar name={b.name} uri={publicMediaUrl(b.logo_key)} size={84} square />
          <AppText variant="headline" tone="inverse" style={styles.centerText} accessibilityRole="header">
            {b.name}
          </AppText>
          <View style={styles.badges}>
            {b.category_label ? <Badge label={b.category_label} tone="inverse" /> : null}
            {b.is_verified ? <Badge label="Verified" tone="success" icon="checkmark-circle" /> : null}
            {extras.data?.featured ? <Badge label="Featured" tone="warning" icon="star" /> : null}
            {openNow !== null ? <Badge label={openNow ? "Open now" : "Closed now"} tone={openNow ? "success" : "neutral"} icon="time-outline" /> : null}
          </View>
          {b.area ? (
            <AppText variant="small" tone="inverseMuted">
              {b.area}
            </AppText>
          ) : null}
        </LinearGradient>

        <View style={styles.body}>
          {call || whatsapp ? (
            <View style={styles.actions}>
              {call ? <Button label="Call" icon="call" onPress={() => {
                    haptic.select();
                    open(call);
                  }} style={styles.flex} /> : null}
              {whatsapp ? <Button label="WhatsApp" icon="logo-whatsapp" variant="secondary" onPress={() => open(whatsapp)} style={styles.flex} /> : null}
            </View>
          ) : null}
          <View style={styles.actions}>
            {canMessage ? <Button label="Message" icon="chatbubble-ellipses-outline" variant="secondary" loading={messaging} onPress={() => void message()} style={styles.flex} /> : null}
            <Button label="Directions" icon="navigate" variant={canMessage ? "primary" : "secondary"} onPress={goThere} style={styles.flex} />
          </View>

          {b.description ? (
            <View style={styles.card}>
              <AppText variant="label" tone="accent">
                About
              </AppText>
              <AppText variant="body" tone="soft" selectable>
                {b.description}
              </AppText>
            </View>
          ) : null}

          {Object.keys(hours).length ? (
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <AppText variant="label" tone="accent">
                  Opening hours
                </AppText>
                {openNow !== null ? (
                  <AppText variant="caption" style={{ color: openNow ? colors.success : colors.inkMuted, fontWeight: "700" }}>
                    {openNow ? "Open now" : "Closed now"}
                  </AppText>
                ) : null}
              </View>
              {hourRows(hours).map((row) => (
                <View key={row.day} style={styles.hourRow}>
                  <AppText variant="body">{row.label}</AppText>
                  <AppText variant="body" tone={row.range ? undefined : "muted"}>
                    {row.range ?? "Closed"}
                  </AppText>
                </View>
              ))}
              <AppText variant="caption" tone="muted">
                Times are Lagos time. Call ahead on public holidays.
              </AppText>
            </View>
          ) : null}

          {gallery.length ? (
            <View style={styles.card}>
              <AppText variant="label" tone="accent">
                Photos
              </AppText>
              <PhotoCarousel photos={gallery} />
            </View>
          ) : null}

          <View style={styles.card}>
            <AppText variant="label" tone="accent">
              Details
            </AppText>
            {b.address ? <InfoRow icon="location-outline" label="Address" value={b.address} onPress={directions ? () => open(directions) : undefined} /> : null}
            {b.landmark ? <InfoRow icon="flag-outline" label="Landmark" value={b.landmark} /> : null}
            {b.phone ? <InfoRow icon="call-outline" label="Phone" value={b.phone} onPress={call ? () => open(call) : undefined} /> : null}
            {b.email ? <InfoRow icon="mail-outline" label="Email" value={b.email} onPress={() => open(`mailto:${b.email}`)} /> : null}
            {website ? <InfoRow icon="globe-outline" label="Website" value={website.replace(/^https:\/\//, "").replace(/\/$/, "")} onPress={() => open(website)} /> : null}
            {!b.address && !b.landmark && !b.phone && !b.email && !website ? (
              <AppText variant="small" tone="muted">
                No contact details have been published for this business yet.
              </AppText>
            ) : null}
          </View>

          <View style={styles.links}>
            {directions ? <Button label="Open in Google Maps" icon="map-outline" variant="secondary" onPress={() => open(directions)} fullWidth /> : null}
            <Button label="Share this business" icon="share-social-outline" variant="ghost" onPress={share} fullWidth />
          </View>

          {loaded ? <ClaimCard businessId={b.id} slug={b.slug} claimed={extras.data?.claimed === true} verified={b.is_verified} /> : null}

          <View style={styles.sponsored}>
            <SponsoredCarousel excludeId={b.id} inset={spacing.lg} />
          </View>

          {related.data?.length ? (
            <View style={styles.related}>
              <AppText variant="label" tone="accent">
                More in {b.category_label}
              </AppText>
              {related.data.map((r) => (
                <BusinessRow key={r.id} business={r} />
              ))}
            </View>
          ) : null}
        </View>
      </Animated.ScrollView>
      <Fab icon="add" accessibilityLabel="Add your own business" onPress={() => router.push("/business/submit")} bottom={insets.bottom + spacing.lg} />
    </View>
  );
}

/** "Own this business? Claim it" — member RPC, verified by the desk before anything changes. */
function ClaimCard({ businessId, slug, claimed, verified }: { businessId: string; slug: string; claimed: boolean; verified: boolean }) {
  const session = useAuth((s) => s.session);
  const setPendingIntent = useAuth((s) => s.setPendingIntent);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  if (claimed && verified) {
    return (
      <View style={styles.claim}>
        <Ionicons name="shield-checkmark" size={18} color={colors.success} />
        <AppText variant="small" tone="muted" style={styles.flex}>
          This listing is managed by its owner and verified by the EPE LAWA desk.
        </AppText>
      </View>
    );
  }

  const start = () => {
    if (!session) {
      setPendingIntent(`/business/${slug}`);
      router.push("/auth/sign-in");
      return;
    }
    setOpen(true);
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await claimBusiness(businessId, message);
    setBusy(false);
    if (!result.ok) {
      haptic.error();
      setError(result.message);
      return;
    }
    haptic.success();
    setSent(true);
    setOpen(false);
    showToast("Claim sent — the desk will confirm by email", { icon: "checkmark-circle" });
  };

  return (
    <View style={styles.claimCard}>
      <AppText variant="subtitle">{sent ? "Claim sent" : "Own this business?"}</AppText>
      <AppText variant="small" tone="muted">
        {sent
          ? "The team will verify your connection and confirm by email. Nothing changes on the listing until then."
          : "Owners can claim a listing to keep it accurate. The desk verifies every claim before linking an account; nothing changes until then."}
      </AppText>
      {!sent ? <Button label={session ? "Claim this listing" : "Sign in to claim it"} icon="key-outline" variant="secondary" onPress={start} /> : null}
      <Sheet visible={open} onClose={() => setOpen(false)} title="Claim this business" subtitle="Tell the desk how you’re connected. They’ll check before linking it to your account." scroll footer={<Button label={busy ? "Sending…" : "Send claim"} onPress={() => void submit()} disabled={busy || message.trim().length < 10} fullWidth />}>
        <TextField
          label="Your connection"
          value={message}
          onChangeText={(v) => {
            setMessage(v.slice(0, 1000));
            if (error) setError(null);
          }}
          multiline
          error={error ?? undefined}
          hint={`${message.trim().length}/1000 · at least 10 characters`}
          placeholder="e.g. I manage this shop and can confirm the listed phone number…"
        />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  headerActions: { flexDirection: "row", gap: spacing.xs },
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  loading: { padding: spacing.lg, gap: spacing.md, alignItems: "center" },
  centerText: { textAlign: "center" },
  hero: { alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl },
  badges: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap", justifyContent: "center" },
  body: { padding: spacing.lg, gap: spacing.md, marginTop: -spacing.xl },
  actions: { flexDirection: "row", gap: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  cardHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  hourRow: { flexDirection: "row", justifyContent: "space-between" },
  gallery: { gap: spacing.sm },
  photo: { width: 220, height: 160, borderRadius: radius.md, backgroundColor: colors.mist },
  info: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  infoIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  links: { gap: spacing.sm },
  claim: { flexDirection: "row", gap: spacing.sm, alignItems: "center", padding: spacing.md },
  claimCard: { backgroundColor: colors.mist, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  related: { gap: spacing.sm, marginTop: spacing.sm },
  sponsored: { marginTop: spacing.sm, marginHorizontal: -spacing.lg },
  pressed: { opacity: 0.6 },
});
