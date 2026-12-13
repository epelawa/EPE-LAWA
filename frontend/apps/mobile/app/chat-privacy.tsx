/**
 * Me → Privacy → Chat privacy: who can see your last seen, "online", profile
 * photo and about; read receipts ("seen" ticks) and typing; who can add you to
 * groups and message you; the default disappearing timer for new chats; and
 * being found by phone number.
 *
 * Everything is enforced on the server (member_privacy + chat_privacy_allows,
 * migrations 20270115091000 and 20270127090000), never only in this screen.
 * Last seen, online and read receipts work both ways, like WhatsApp: hide yours
 * and you can't see other people's either.
 */
import { useState } from "react";
import { ScrollView, StyleSheet, Switch, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Button } from "../src/components/ui/button";
import { TextField } from "../src/components/ui/text-field";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../src/components/ui/state-views";
import { Group, Row, toggleColors, type IconName } from "../src/components/ui/settings-rows";
import { showDialog, showToast } from "../src/components/ui/dialog";
import { errorMessage } from "../src/lib/errors";
import { haptic } from "../src/lib/haptics";
import { useAuth } from "../src/stores/auth";
import { DISAPPEARING_OPTIONS, phoneSet, privacyGet, privacySet, type Privacy, type Visibility } from "../src/features/chat/api";
import { normalisePhone, phoneHash } from "../src/features/chat/contacts";

const PRIVACY_KEY = ["chat", "privacy"] as const;

const VISIBILITY: ReadonlyArray<{ id: Visibility; label: string }> = [
  { id: "everyone", label: "Everyone" },
  { id: "contacts", label: "People I follow" },
  { id: "nobody", label: "Nobody" },
];
const MESSAGES: ReadonlyArray<{ id: Privacy["message_policy"]; label: string }> = [
  { id: "everyone", label: "Everyone" },
  { id: "following", label: "People I follow" },
  { id: "nobody", label: "Nobody (only chats already started)" },
];

const visibilityLabel = (v: Visibility | undefined) => VISIBILITY.find((o) => o.id === v)?.label ?? "Everyone";
const timerLabel = (seconds: number | null | undefined) => DISAPPEARING_OPTIONS.find((o) => o.seconds === (seconds ?? 0))?.label ?? "Off";

export default function ChatPrivacyScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const client = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const privacy = useQuery({ queryKey: [...PRIVACY_KEY, userId], queryFn: privacyGet, enabled: Boolean(userId), staleTime: 60_000 });
  // "Add your phone number" (sign-up prompt) opens straight at the number field.
  const params = useLocalSearchParams<{ phone?: string }>();
  const [phoneOpen, setPhoneOpen] = useState(params.phone === "1");
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState("");

  // Saved at once and shown at once; if the server refuses, the old value comes back.
  const save = useMutation({
    mutationFn: (patch: Partial<Privacy>) => privacySet(patch),
    onMutate: async (patch) => {
      const key = [...PRIVACY_KEY, userId];
      await client.cancelQueries({ queryKey: key });
      const before = client.getQueryData<Privacy>(key);
      if (before) client.setQueryData<Privacy>(key, { ...before, ...patch });
      return { before };
    },
    onError: (error, _patch, context) => {
      if (context?.before) client.setQueryData([...PRIVACY_KEY, userId], context.before);
      showToast(errorMessage(error), { icon: "alert-circle-outline" });
    },
    onSuccess: () => {
      haptic.select();
      showToast("Privacy updated", { icon: "shield-checkmark-outline" });
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: PRIVACY_KEY });
      // Chat headers and ticks re-read with the new rules.
      void client.invalidateQueries({ queryKey: ["chat", "info"] });
    },
  });

  const pickVisibility = async (field: "last_seen" | "online" | "photo" | "about" | "who_can_add", title: string, message: string) => {
    const current = privacy.data?.[field];
    const choice = await showDialog({
      title,
      message,
      icon: "eye-outline",
      actions: [...VISIBILITY.map((o) => ({ id: o.id, label: o.id === current ? `${o.label} ✓` : o.label })), { id: "cancel", label: "Cancel", style: "cancel" as const }],
    });
    const picked = VISIBILITY.find((o) => o.id === choice);
    if (picked && picked.id !== current) save.mutate({ [field]: picked.id } as Partial<Privacy>);
  };

  const pickMessages = async () => {
    const current = privacy.data?.message_policy;
    const choice = await showDialog({
      title: "Who can message me",
      message: "Applies to new private chats. People you already chat with can still reply.",
      icon: "chatbubble-ellipses-outline",
      actions: [...MESSAGES.map((o) => ({ id: o.id, label: o.id === current ? `${o.label} ✓` : o.label })), { id: "cancel", label: "Cancel", style: "cancel" as const }],
    });
    const picked = MESSAGES.find((o) => o.id === choice);
    if (picked && picked.id !== current) save.mutate({ message_policy: picked.id });
  };

  const pickTimer = async () => {
    const current = privacy.data?.disappearing_default ?? 0;
    const choice = await showDialog({
      title: "Default message timer",
      message: "New private chats and groups you start will have disappearing messages with this timer. Chats you already have don't change.",
      icon: "timer-outline",
      actions: [...DISAPPEARING_OPTIONS.map((o) => ({ id: String(o.seconds), label: o.seconds === current ? `${o.label} ✓` : o.label })), { id: "cancel", label: "Cancel", style: "cancel" as const }],
    });
    if (choice === null || choice === "cancel") return;
    const seconds = Number(choice);
    if (Number.isFinite(seconds) && seconds !== current) save.mutate({ disappearing_default: seconds });
  };

  const phoneMutation = useMutation({
    mutationFn: async (raw: string | null) => {
      if (raw === null) return phoneSet(null);
      const normal = normalisePhone(raw);
      if (!normal) throw new Error("bad_phone");
      return phoneSet(await phoneHash(normal));
    },
    onSuccess: (_d, raw) => {
      haptic.success();
      setPhoneOpen(false);
      setPhone("");
      showToast(raw === null ? "People can no longer find you by phone number" : "People with your number can now find you", { icon: "call-outline" });
      void client.invalidateQueries({ queryKey: PRIVACY_KEY });
    },
    onError: (error) => {
      if (error instanceof Error && error.message === "bad_phone") setPhoneError("Enter a phone number like 0803 123 4567 or +234 803 123 4567.");
      else showToast(errorMessage(error), { icon: "alert-circle-outline" });
    },
  });

  const p = privacy.data;
  const switchRow = (icon: IconName, label: string, note: string, value: boolean, onChange: (v: boolean) => void) => (
    <Row icon={icon} label={label} note={note} right={<Switch value={value} onValueChange={onChange} disabled={save.isPending} {...toggleColors} accessibilityLabel={label} />} />
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
      <DetailHeader title="Chat privacy" />
      {!userId ? (
        <EmptyState icon="shield-checkmark-outline" title="Sign in to set your privacy" note="Your privacy settings belong to your account and follow you to every phone." />
      ) : privacy.isError ? (
        <View style={styles.pad}><ErrorState error={privacy.error} onRetry={() => void privacy.refetch()} /></View>
      ) : !p ? (
        <View style={styles.pad}>{[0, 1, 2, 3, 4].map((i) => <SkeletonRow key={i} height={56} />)}</View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxl }} keyboardShouldPersistTaps="handled">
          <AppText variant="small" tone="muted" style={styles.intro}>
            Choose who sees what. “People I follow” means members you follow in EPE LAWA. Your private chats stay encrypted whatever you choose here, and Epe Lawa holds their history key.
          </AppText>

          <Group label="Who can see my personal info">
            <Row icon="time-outline" label="Last seen" note={visibilityLabel(p.last_seen)} onPress={() => void pickVisibility("last_seen", "Who can see my last seen", "If you don't share your last seen, you won't see other people's either.")} />
            <Row icon="radio-button-on-outline" label="Online" note={visibilityLabel(p.online)} onPress={() => void pickVisibility("online", "Who can see when I'm online", "If you hide when you're online, you won't see when others are online either.")} />
            <Row icon="person-circle-outline" label="Profile photo" note={visibilityLabel(p.photo)} onPress={() => void pickVisibility("photo", "Who can see my profile photo", "Others see your initials instead.")} />
            <Row icon="information-circle-outline" label="About" note={visibilityLabel(p.about)} onPress={() => void pickVisibility("about", "Who can see my about", "The short line about you on your chat profile.")} />
          </Group>

          <Group label="Messages">
            {switchRow("checkmark-done-outline", "Read receipts", p.read_receipts ? "People see when you've read their messages (blue ticks and “Seen”)" : "Off: you also won't see when others read yours", p.read_receipts, (v) => save.mutate({ read_receipts: v }))}
            {switchRow("ellipsis-horizontal-circle-outline", "Show when I'm typing", "“typing…” under your name while you write", p.typing, (v) => save.mutate({ typing: v }))}
            <Row icon="chatbubble-ellipses-outline" label="Who can message me" note={MESSAGES.find((o) => o.id === p.message_policy)?.label ?? "Everyone"} onPress={() => void pickMessages()} />
            <Row icon="timer-outline" label="Default message timer" note={p.disappearing_default ? `${timerLabel(p.disappearing_default)} for new chats` : "Off"} onPress={() => void pickTimer()} />
          </Group>

          <Group label="Groups and finding me">
            <Row icon="people-outline" label="Who can add me to groups" note={visibilityLabel(p.who_can_add)} onPress={() => void pickVisibility("who_can_add", "Who can add me to groups", "Anyone else has to send you an invite link instead.")} />
            {switchRow("call-outline", "Find me by phone number", p.phone_discoverable ? "People who have your number in their contacts can find you" : "Off: nobody can find you by your number", p.phone_discoverable, (v) => {
              setPhoneError("");
              if (v) setPhoneOpen(true);
              else phoneMutation.mutate(null);
            })}
            {phoneOpen && !p.phone_discoverable ? (
              <View style={styles.phoneBox}>
                <TextField label="Your phone number" value={phone} onChangeText={(t) => { setPhone(t); setPhoneError(""); }} keyboardType="phone-pad" autoComplete="tel" placeholder="0803 123 4567" error={phoneError || undefined} />
                <AppText variant="caption">Only a scrambled code of your number is stored, never the number itself.</AppText>
                <View style={styles.phoneActions}>
                  <Button label="Cancel" variant="secondary" size="sm" onPress={() => { setPhoneOpen(false); setPhone(""); setPhoneError(""); }} />
                  <Button label="Turn on" size="sm" loading={phoneMutation.isPending} disabled={!phone.trim()} onPress={() => phoneMutation.mutate(phone)} />
                </View>
              </View>
            ) : null}
          </Group>

          <Group label="More privacy">
            <Row icon="ban-outline" label="Blocked members" note="Blocked people can't message you or see your last seen, online or photo" onPress={() => router.push("/security/blocked-members" as Href)} />
            <Row icon="key-outline" label="Chat devices" note="Phones that can read your encrypted chats" onPress={() => router.push("/chat-devices" as Href)} />
          </Group>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { padding: spacing.lg, gap: spacing.sm },
  intro: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  phoneBox: { padding: spacing.lg, gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  phoneActions: { flexDirection: "row", justifyContent: "flex-end", gap: spacing.sm },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
