/**
 * Add your business — the full website listing form in the app: logo from the
 * camera or gallery (square crop), name, category, description, area, address,
 * landmark, phone, WhatsApp, email, website and opening hours. Members are
 * linked automatically; guests leave a name and email for the desk. Listings
 * stay unpublished until staff review them (same rules as epelawa.com).
 * The draft is saved on the phone as you type, so a call or a closed app
 * never loses it.
 */
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Switch, TextInput, View } from "react-native";
import { ScrollView } from "../../src/components/ui/scroll";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { TextField } from "../../src/components/ui/text-field";
import { Chip } from "../../src/components/ui/chip";
import { Sheet } from "../../src/components/ui/sheet";
import { confirmDialog, showDialog, showToast } from "../../src/components/ui/dialog";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import * as Location from "expo-location";
import { emptyDraft, emptyPlan, fetchSubmitCategories, submitBusinessListing, validateDraft, WEEK, type BusinessDraft, type Day, type SubmitResult } from "../../src/features/discover/submit";
import { PhotoPicker } from "../../src/features/listings/photo-picker";
import { PlanPicker } from "../../src/features/listings/plan-picker";
import { IOS_PLAN_NOTE, useListingPrices } from "../../src/features/listings/store-policy";
import { OrderCard } from "../../src/features/listings/order-card";
import { fetchPlans } from "../../src/features/listings/api";
import { watInputToIso } from "../../src/features/listings/format";
import { useAuth } from "../../src/stores/auth";
import { errorMessage } from "../../src/lib/errors";
import { haptic } from "../../src/lib/haptics";
import { readJson, writeJson } from "../../src/lib/storage";

const DRAFT_FILE = "business-draft.v1";
const DAY_LABEL: Record<Day, string> = { monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun" };

export default function SubmitBusiness() {
  const insets = useSafeAreaInsets();
  const session = useAuth((s) => s.session);
  const guest = !session;
  const [draft, setDraft] = useState<BusinessDraft>(emptyDraft);
  const prices = useListingPrices();
  const [errors, setErrors] = useState<ReturnType<typeof validateDraft>>({});
  const [busy, setBusy] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [done, setDone] = useState<(SubmitResult & { draft: BusinessDraft }) | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const plans = useQuery({ queryKey: ["listings", "plans"], queryFn: fetchPlans, staleTime: 5 * 60_000 });
  const restored = useRef(false);
  const categories = useQuery({ queryKey: ["discover", "submit-categories"], queryFn: fetchSubmitCategories, staleTime: 60 * 60_000 });

  // Restore the saved draft once, then keep it saved (debounced).
  useEffect(() => {
    readJson<Partial<BusinessDraft> | null>(DRAFT_FILE, null)
      .then((saved) => {
        if (saved && typeof saved === "object") setDraft((current) => ({ ...current, ...saved, hours: { ...current.hours, ...(saved.hours ?? {}) }, photos: Array.isArray(saved.photos) ? saved.photos : [], plan: { ...emptyPlan(), ...(saved.plan ?? {}) } }));
      })
      .catch(() => undefined)
      .finally(() => {
        restored.current = true;
      });
  }, []);
  useEffect(() => {
    if (!restored.current || done) return;
    const timer = setTimeout(() => void writeJson(DRAFT_FILE, draft).catch(() => undefined), 600);
    return () => clearTimeout(timer);
  }, [draft, done]);

  const set = <K extends keyof BusinessDraft>(key: K, value: BusinessDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };
  const setDay = (day: Day, patch: Partial<BusinessDraft["hours"][Day]>) => {
    setDraft((d) => ({ ...d, hours: { ...d.hours, [day]: { ...d.hours[day], ...patch } } }));
    if (errors.hours) setErrors((e) => ({ ...e, hours: undefined }));
  };

  const pickLogo = async (source: "camera" | "library") => {
    setPhotoSheet(false);
    try {
      const permission = source === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true }; // library = system photo picker, no permission needed
      if (!permission.granted) {
        showToast(source === "camera" ? "Camera access is off for EPE LAWA." : "Photo access is off for EPE LAWA.", { icon: "lock-closed-outline" });
        return;
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.9 };
      const result = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      const uri = result.canceled ? null : result.assets?.[0]?.uri;
      if (uri) {
        haptic.select();
        set("logoUri", uri);
      }
    } catch {
      showToast("That image couldn’t be opened. Try another.", { icon: "alert-circle-outline" });
    }
  };

  const submit = async () => {
    if (busy) return;
    // iPhone with listing prices off (store policy): no plan or price is chosen here; the admin agrees it after review.
    const sent: BusinessDraft = prices ? draft : { ...draft, plan: { ...draft.plan, planId: null, addons: [], promo: "", negotiate: true, custom: draft.plan.custom.trim().length >= 5 ? draft.plan.custom : IOS_PLAN_NOTE } };
    const problems = validateDraft(sent, guest);
    setErrors(problems);
    if (Object.values(problems).some(Boolean)) {
      haptic.error();
      showToast("Check the highlighted fields", { icon: "alert-circle-outline" });
      return;
    }
    setBusy(true);
    setProgress("Sending your listing…");
    try {
      const result = await submitBusinessListing(sent, session?.access_token ?? null, (sent, total) => setProgress(`Uploading photos ${sent}/${total}…`));
      haptic.success();
      setDone({ ...result, draft: sent });
      if (result.photosFailed) showToast(`${result.photosFailed} photo(s) could not be uploaded. You can send them to the admin on WhatsApp.`, { icon: "alert-circle-outline", durationMs: 6000 });
      void writeJson(DRAFT_FILE, null).catch(() => undefined);
    } catch (cause) {
      haptic.error();
      void showDialog({ title: "Not sent yet", message: `${errorMessage(cause)} Your draft is saved on this phone.`, icon: "cloud-offline-outline", tone: "danger" });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const pinHere = async () => {
    if (locating) return;
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        showToast("Location is off for EPE LAWA. You can still type the address.", { icon: "lock-closed-outline" });
        return;
      }
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      set("point", { lat: fix.coords.latitude, lng: fix.coords.longitude });
      haptic.success();
      showToast("Map pin set to where you are now", { icon: "location" });
    } catch {
      showToast("Your location could not be found. Try again outside.", { icon: "alert-circle-outline" });
    } finally {
      setLocating(false);
    }
  };

  const leave = async () => {
    const dirty = draft.name || draft.description || draft.phone || draft.logoUri || draft.photos.length;
    if (!dirty || done) return router.back();
    const discard = await confirmDialog({ title: "Keep your draft?", message: "It stays saved on this phone so you can finish later.", confirmLabel: "Discard draft", cancelLabel: "Keep it", destructive: true });
    if (discard) {
      void writeJson(DRAFT_FILE, null).catch(() => undefined);
      setDraft(emptyDraft());
    }
    router.back();
  };

  if (done) {
    const plan = (plans.data ?? []).find((entry) => entry.id === done.draft.plan.planId) ?? null;
    return (
      <View style={styles.screen}>
        <DetailHeader title="Listing sent" />
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.md, paddingBottom: insets.bottom + spacing.xxl }]}>
          <View style={styles.doneWrap}>
            <View style={styles.doneIcon}>
              <Ionicons name="checkmark-done" size={40} color={colors.success} />
            </View>
            <AppText variant="headline" style={styles.center}>Listing sent for review</AppText>
            <AppText variant="body" tone="muted" style={styles.center}>{done.message}</AppText>
          </View>
          {done.order ? (
            <OrderCard
              status={done.order.status}
              order={{
                reference: done.order.reference,
                businessName: done.draft.name.trim(),
                planName: done.draft.plan.negotiate ? null : plan?.name ?? null,
                durationHours: plan?.duration_hours ?? null,
                totalKobo: done.order.total_kobo,
                startMode: done.draft.plan.startMode,
                startAt: done.draft.plan.startMode === "scheduled" ? watInputToIso(done.draft.plan.startDate, done.draft.plan.startTime) : null,
                custom: done.draft.plan.negotiate ? done.draft.plan.custom.trim() : null,
              }}
            />
          ) : (
            <AppText variant="small" tone="muted" style={styles.center}>The admin will contact you to agree the plan and price.</AppText>
          )}
          {session ? <Button label="Open My Listings" icon="storefront-outline" variant="secondary" onPress={() => router.replace("/my-businesses")} fullWidth /> : (
            <AppText variant="caption" tone="muted" style={styles.center}>Keep the reference above. Sign in with the same email to follow your listing in My Listings.</AppText>
          )}
          <Button label="Back to the directory" variant="ghost" onPress={() => router.back()} fullWidth />
          <Button
            label="Add another business"
            variant="ghost"
            onPress={() => {
              setDraft(emptyDraft());
              setDone(null);
            }}
            fullWidth
          />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <DetailHeader title="Add your business" right={<Button label="Clear" variant="ghost" size="sm" onPress={() => void leave()} />} />
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.md, paddingBottom: insets.bottom + spacing.xxl }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <AppText variant="small" tone="muted">
            Listings run for the time you choose. The desk checks each listing and agrees the price with you on WhatsApp before it goes live — nothing is published until then.
          </AppText>

          <Pressable onPress={() => setPhotoSheet(true)} accessibilityRole="button" accessibilityLabel={draft.logoUri ? "Change the logo" : "Add a logo or shop photo"} style={styles.logoRow}>
            <View style={styles.logo}>
              {draft.logoUri ? <Image source={{ uri: draft.logoUri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Ionicons name="image-outline" size={30} color={colors.royalSteel} />}
              <View style={styles.logoBadge}>
                <Ionicons name={draft.logoUri ? "create" : "add"} size={14} color={colors.white} />
              </View>
            </View>
            <View style={styles.flex}>
              <AppText variant="subtitle">{draft.logoUri ? "Logo added" : "Logo or shop photo"}</AppText>
              <AppText variant="caption" tone="muted">
                Optional · from your camera or gallery, cropped square
              </AppText>
              {draft.logoUri ? (
                <AppText variant="caption" tone="danger" onPress={() => set("logoUri", null)}>
                  Remove
                </AppText>
              ) : null}
            </View>
          </Pressable>

          <Section title="Photos *" note="1 to 10 photos of the shop, products or work. The first one (or the one you mark) is the cover." />
          <PhotoPicker photos={draft.photos} coverKey={draft.coverKey} error={errors.photos} onChange={(photos, coverKey) => { setDraft((d) => ({ ...d, photos, coverKey })); if (errors.photos) setErrors((e) => ({ ...e, photos: undefined })); }} />

          <Section title="The business" />
          <TextField label="Business name *" value={draft.name} onChangeText={(v) => set("name", v.slice(0, 160))} error={errors.name} placeholder="e.g. Mama Tunde Kitchen" />
          <AppText variant="caption" style={styles.label}>
            Category *
          </AppText>
          <View style={styles.chips}>
            {(categories.data ?? []).map((c) => (
              <Chip key={c.id} label={c.label} selected={draft.category_id === c.id} onPress={() => set("category_id", c.id)} />
            ))}
            {categories.isError ? (
              <AppText variant="caption" tone="danger" onPress={() => void categories.refetch()}>
                Categories didn’t load — tap to retry
              </AppText>
            ) : null}
          </View>
          {errors.category_id ? (
            <AppText variant="caption" tone="danger">
              {errors.category_id}
            </AppText>
          ) : null}
          <TextField label="What do you offer?" value={draft.description} onChangeText={(v) => set("description", v.slice(0, 4000))} multiline error={errors.description} hint={`${draft.description.length}/4000`} placeholder="Products, services, specialities…" />

          <Section title="Where to find you" />
          <TextField label="Area / town" value={draft.area} onChangeText={(v) => set("area", v.slice(0, 160))} error={errors.area} placeholder="e.g. Odo-Egiri, Epe" />
          <TextField label="Street address" value={draft.address} onChangeText={(v) => set("address", v.slice(0, 300))} error={errors.address} placeholder="e.g. 12 Lagos Road" />
          <TextField label="Landmark" value={draft.landmark} onChangeText={(v) => set("landmark", v.slice(0, 200))} error={errors.landmark} placeholder="e.g. Opposite Epe Grammar School" />

          <View style={styles.pinRow}>
            <Ionicons name={draft.point ? "location" : "location-outline"} size={20} color={draft.point ? colors.success : colors.royalSteel} />
            <View style={styles.flex}>
              <AppText variant="subtitle">{draft.point ? "Map pin set" : "Map pin (optional)"}</AppText>
              <AppText variant="caption" tone="muted">{draft.point ? `${draft.point.lat.toFixed(5)}, ${draft.point.lng.toFixed(5)} · customers can start a journey to you` : "Stand at the business and tap to pin it, so customers get directions"}</AppText>
            </View>
            {draft.point ? <Button label="Clear" size="sm" variant="ghost" onPress={() => set("point", null)} /> : null}
            <Button label={draft.point ? "Re-pin" : "Use my location"} size="sm" variant="secondary" icon="navigate-outline" loading={locating} onPress={() => void pinHere()} />
          </View>

          <Section title="How customers reach you" />
          <TextField label="Phone" value={draft.phone} onChangeText={(v) => set("phone", v.slice(0, 24))} keyboardType="phone-pad" error={errors.phone} placeholder="0803 123 4567" />
          <TextField label="WhatsApp" value={draft.whatsapp} onChangeText={(v) => set("whatsapp", v.slice(0, 24))} keyboardType="phone-pad" error={errors.whatsapp} placeholder="Same as phone, or another number" />
          <TextField label="Business email" value={draft.email} onChangeText={(v) => set("email", v.slice(0, 254))} keyboardType="email-address" autoCapitalize="none" error={errors.email} placeholder="shop@example.com" />
          <TextField label="Website" value={draft.website} onChangeText={(v) => set("website", v.slice(0, 2048))} keyboardType="url" autoCapitalize="none" error={errors.website} placeholder="https://" />

          <Section title="Opening hours" note="Switch off the days you’re closed. 24-hour times." />
          <View style={styles.card}>
            {WEEK.map((day) => {
              const h = draft.hours[day];
              return (
                <View key={day} style={styles.dayRow}>
                  <AppText variant="body" style={styles.dayName}>
                    {DAY_LABEL[day]}
                  </AppText>
                  <Switch value={h.open} onValueChange={(open) => setDay(day, { open })} trackColor={{ true: colors.royalSteel, false: colors.hairline }} accessibilityLabel={`Open on ${day}`} />
                  {h.open ? (
                    <View style={styles.times}>
                      <TimeInput value={h.from} onChange={(from) => setDay(day, { from })} label={`${day} opening time`} />
                      <AppText tone="muted">–</AppText>
                      <TimeInput value={h.to} onChange={(to) => setDay(day, { to })} label={`${day} closing time`} />
                    </View>
                  ) : (
                    <AppText variant="small" tone="muted" style={styles.flex}>
                      Closed
                    </AppText>
                  )}
                </View>
              );
            })}
            {errors.hours ? (
              <AppText variant="caption" tone="danger">
                {errors.hours}
              </AppText>
            ) : null}
          </View>

          {guest ? (
            <>
              <Section title="Your contact" note="For the desk only — never shown on the listing. Signing in links the listing to your account instead." />
              <TextField label="Your name *" value={draft.submitter_name} onChangeText={(v) => set("submitter_name", v.slice(0, 100))} error={errors.submitter_name} />
              <TextField label="Your email *" value={draft.submitter_email} onChangeText={(v) => set("submitter_email", v.slice(0, 254))} keyboardType="email-address" autoCapitalize="none" error={errors.submitter_email} />
              <Button label="Sign in instead" variant="ghost" size="sm" onPress={() => router.push("/auth/sign-in")} />
            </>
          ) : null}

          {prices ? (
            <>
              <Section title="Listing plan *" note="Choose how long your listing runs. You pay only after agreeing the price with the admin." />
              <PlanPicker value={draft.plan} error={errors.plan} onChange={(plan) => { setDraft((d) => ({ ...d, plan })); if (errors.plan) setErrors((e) => ({ ...e, plan: undefined })); }} />
            </>
          ) : (
            <>
              <Section title="How long it runs" note="After review, the admin contacts you to agree how long your listing runs." />
              <TextField label="Anything the admin should know? (optional)" value={draft.plan.custom} onChangeText={(custom) => setDraft((d) => ({ ...d, plan: { ...d.plan, custom: custom.slice(0, 1000) } }))} multiline placeholder="e.g. I'd like it to run during the Epe Fish Festival" />
            </>
          )}

          {progress ? <AppText variant="small" tone="accent" style={styles.center} accessibilityLiveRegion="polite">{progress}</AppText> : null}
          <Button label={busy ? "Sending…" : "Submit for review"} icon="send" onPress={() => void submit()} disabled={busy} fullWidth />
          <AppText variant="caption" tone="muted" style={styles.center}>
            By submitting you confirm the details are accurate and you may list this business.
          </AppText>
        </ScrollView>
      </KeyboardAvoidingView>

      <Sheet visible={photoSheet} onClose={() => setPhotoSheet(false)} title="Business logo" subtitle="A clear logo or shop-front photo helps customers find you.">
        <Button label="Take a photo" icon="camera-outline" variant="secondary" onPress={() => void pickLogo("camera")} fullWidth />
        <Button label="Choose from gallery" icon="images-outline" variant="secondary" onPress={() => void pickLogo("library")} fullWidth />
      </Sheet>
    </View>
  );
}

function Section({ title, note }: { title: string; note?: string }) {
  return (
    <View style={styles.section}>
      <AppText variant="label" tone="accent">
        {title}
      </AppText>
      {note ? (
        <AppText variant="caption" tone="muted">
          {note}
        </AppText>
      ) : null}
    </View>
  );
}

function TimeInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <TextInput
      value={value}
      onChangeText={(v) => {
        // Auto-insert the colon: "0830" → "08:30".
        const digits = v.replace(/[^0-9]/g, "").slice(0, 4);
        onChange(digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits);
      }}
      keyboardType="number-pad"
      maxLength={5}
      accessibilityLabel={label}
      style={styles.time}
      placeholder="08:00"
      placeholderTextColor={colors.silver}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  center: { textAlign: "center" },
  content: { paddingHorizontal: spacing.lg, gap: spacing.md },
  section: { marginTop: spacing.md, gap: 2 },
  label: { fontWeight: "700", color: colors.inkSoft },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  logoRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  logo: { width: 76, height: 76, borderRadius: 18, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  logoBadge: { position: "absolute", right: 4, bottom: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  dayRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 },
  dayName: { width: 40, fontWeight: "700" },
  times: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: spacing.xs },
  time: { width: 70, height: 38, borderRadius: radius.md, borderWidth: 1, borderColor: colors.hairline, textAlign: "center", color: colors.ink, fontSize: 15, backgroundColor: colors.cloud },
  doneWrap: { alignItems: "center", justifyContent: "center", gap: spacing.md, paddingHorizontal: spacing.md },
  pinRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  doneIcon: { width: 84, height: 84, borderRadius: 42, backgroundColor: colors.successSoft, alignItems: "center", justifyContent: "center" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
