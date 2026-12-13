import { useEffect, useMemo, useState } from "react";
import { FlatList, Linking, Platform, Pressable, Share, StyleSheet, Switch, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Avatar } from "../src/components/ui/avatar";
import { Button } from "../src/components/ui/button";
import { SearchBar } from "../src/components/ui/search-bar";
import { TextField } from "../src/components/ui/text-field";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { EmptyState, SkeletonRow } from "../src/components/ui/state-views";
import { confirmDialog, showDialog, showToast } from "../src/components/ui/dialog";
import { useAuth } from "../src/stores/auth";
import { publicMediaUrl } from "../src/lib/media";
import { errorMessage } from "../src/lib/errors";
import { resolveDeepLink } from "../src/lib/deep-links";
import { siteRequest } from "../src/lib/http";
import { compressPhoto } from "../src/features/listings/api";
import { createGroup, openDm, savedId, searchPeople, type PersonHit } from "../src/features/chat/api";
import { CONTACTS_DISCLOSURE, contactsPermissionGranted, inviteText, matchContacts, type ContactInvite, type ContactMatch } from "../src/features/chat/contacts";
import { Sheet } from "../src/components/ui/sheet";
import { siteLink } from "../src/lib/config";
import { QrScanner } from "../src/features/chat/components/qr-scanner";

/** New chat (search, contacts, QR) and new group (pick members → details). */
export default function NewChatScreen() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const session = useAuth((s) => s.session);
  const [group, setGroup] = useState(params.mode === "group");
  const [step, setStep] = useState<"pick" | "details">("pick");
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [picked, setPicked] = useState<Map<string, PersonHit>>(new Map());
  const [contacts, setContacts] = useState<ContactMatch[] | null>(null);
  const [invites, setInvites] = useState<ContactInvite[]>([]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [finding, setFinding] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const people = useQuery({ queryKey: ["chat", "people", term], queryFn: () => searchPeople(term), enabled: term.replace(/^@/, "").length >= 2, staleTime: 60_000 });

  const results = useMemo(() => {
    const list: (PersonHit & { contactName?: string })[] = [...(term.length >= 2 ? people.data ?? [] : [])];
    for (const c of contacts ?? []) if (!list.some((p) => p.user_id === c.user_id)) list.push(c);
    return list;
  }, [people.data, contacts, term]);

  const choose = async (person: PersonHit) => {
    if (group) {
      const next = new Map(picked);
      if (next.has(person.user_id)) next.delete(person.user_id); else next.set(person.user_id, person);
      setPicked(next);
      return;
    }
    setBusy(true);
    try {
      const id = await openDm(person.user_id);
      router.replace(`/chats/${id}` as Href);
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const findContacts = async () => {
    if (finding) return;
    setFinding(true);
    try {
      // Google Play prominent disclosure: shown, and accepted, before the system contacts request.
      if (!(await contactsPermissionGranted())) {
        const ok = await confirmDialog({ title: "Find people from your contacts?", message: CONTACTS_DISCLOSURE, confirmLabel: "Continue", cancelLabel: "Not now", icon: "people-outline" });
        if (!ok) return;
      }
      const result = await matchContacts();
      if (!result.granted) {
        const pick = await showDialog({ title: "Allow contacts", message: "EPE LAWA needs contacts access to find people you know. Numbers are checked as scrambled codes and never uploaded.", actions: [{ id: "settings", label: "Open Settings" }, { id: "cancel", label: "Not now", style: "cancel" }] });
        if (pick === "settings") void Linking.openSettings();
        return;
      }
      setContacts(result.matches);
      setInvites(result.invites);
      if (!result.matches.length) showToast(result.invites.length ? "None of your contacts can be found yet. Invite them below." : "None of your contacts can be found yet.");
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setFinding(false);
    }
  };

  const appLink = siteLink("/get-the-app");
  const inviteOne = async (contact: ContactInvite) => {
    const body = inviteText(appLink);
    const sms = `sms:${contact.number.replace(/[^\d+]/g, "")}${Platform.OS === "ios" ? "&" : "?"}body=${encodeURIComponent(body)}`;
    try { await Linking.openURL(sms); } catch { void Share.share({ message: body }); }
  };

  const openSaved = async () => {
    try { router.replace(`/chats/${await savedId()}` as Href); } catch (error) { showToast(errorMessage(error)); }
  };

  if (group && step === "details") {
    return <GroupDetails members={[...picked.values()]} accessToken={session?.access_token ?? null} onBack={() => setStep("pick")} onCreated={(id) => router.replace(`/chats/${id}` as Href)} />;
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
      <DetailHeader title={group ? "New group" : "New chat"} />
      <View style={styles.top}>
        <SearchBar value={query} onChangeText={setQuery} placeholder="Name or @username" autoFocus />
        {group && picked.size ? (
          <View style={styles.chips}>
            {[...picked.values()].map((p) => (
              <Pressable key={p.user_id} onPress={() => void choose(p)} style={styles.chip} accessibilityRole="button" accessibilityLabel={`Remove ${p.display_name}`}>
                <AppText variant="caption" numberOfLines={1}>{p.display_name}</AppText>
                <Ionicons name="close" size={14} color={colors.inkMuted} />
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
      <FlatList
        data={results}
        keyExtractor={(p) => p.user_id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            {!group ? (
              <>
                <Action icon="people" label="New group" onPress={() => setGroup(true)} />
                <Action icon="bookmark" label="Saved Messages" onPress={() => void openSaved()} />
              </>
            ) : null}
            <Action icon="call" label={finding ? "Checking your contacts…" : contacts ? `Contacts on Epe Lawa (${contacts.length})` : "Find people from my contacts"} onPress={() => void findContacts()} />
            {invites.length ? <Action icon="paper-plane" label={`Invite contacts (${invites.length})`} onPress={() => setInviteOpen(true)} /> : null}
            {!group ? <Action icon="share-social" label="Invite friends to EPE LAWA" onPress={() => void Share.share({ message: inviteText(appLink) })} /> : null}
            <Action icon="qr-code" label="Scan a QR code" onPress={() => setScanning(true)} />
            <Action icon="person-add" label="My QR code and friends" onPress={() => router.push("/my-qr" as Href)} />
            {term.length >= 2 ? <AppText variant="label" style={styles.section}>People</AppText> : null}
          </View>
        }
        renderItem={({ item }) => {
          const selected = picked.has(item.user_id);
          return (
            <Pressable disabled={busy} onPress={() => void choose(item)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole={group ? "checkbox" : "button"} accessibilityState={group ? { checked: selected } : undefined} accessibilityLabel={item.display_name}>
              <Avatar name={item.display_name} uri={publicMediaUrl(item.avatar_key)} size={44} />
              <View style={styles.flex}>
                <AppText variant="subtitle" numberOfLines={1}>{item.contactName ?? item.display_name}{item.verified ? " ✓" : ""}</AppText>
                <AppText variant="caption">{item.handle ? `@${item.handle}` : ""}{item.follows_you ? " · follows you" : ""}</AppText>
              </View>
              {group ? <Ionicons name={selected ? "checkmark-circle" : "ellipse-outline"} size={24} color={selected ? colors.cobalt : colors.silver} /> : null}
            </Pressable>
          );
        }}
        ListEmptyComponent={
          people.isFetching ? <View style={styles.pad}><SkeletonRow height={56} /></View>
            : term.length >= 2 ? <EmptyState icon="search-outline" title={`No one found for “${term}”`} note="Check the spelling or try their @username." />
            : undefined
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}
      />
      {group ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
          <Button label={picked.size ? `Next (${picked.size})` : "Next"} disabled={!picked.size} onPress={() => setStep("details")} fullWidth />
        </View>
      ) : null}
      <Sheet visible={inviteOpen} onClose={() => setInviteOpen(false)} title="Invite contacts">
        <FlatList
          data={invites}
          keyExtractor={(c) => `${c.name}:${c.number}`}
          style={styles.inviteList}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <Avatar name={item.name} uri={null} size={40} />
              <View style={styles.flex}>
                <AppText variant="subtitle" numberOfLines={1}>{item.name}</AppText>
                <AppText variant="caption">{item.number}</AppText>
              </View>
              <Button label="Invite" size="sm" variant="secondary" onPress={() => void inviteOne(item)} accessibilityLabel={`Invite ${item.name}`} />
            </View>
          )}
        />
      </Sheet>
      <QrScanner visible={scanning} onClose={() => setScanning(false)} onCode={(code) => {
        setScanning(false);
        const route = resolveDeepLink(code);
        if (route) router.push(route as Href);
        else showToast("That QR code isn't an Epe Lawa profile or group link.");
      }} />
    </View>
  );
}

function Action({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label}>
      <View style={styles.actionIcon}><Ionicons name={icon} size={20} color={colors.white} /></View>
      <AppText variant="subtitle">{label}</AppText>
    </Pressable>
  );
}

function GroupDetails({ members, accessToken, onBack, onCreated }: { members: PersonHit[]; accessToken: string | null; onBack: () => void; onCreated: (id: string) => void }) {
  const insets = useSafeAreaInsets();
  const [title, setTitle] = useState("");
  const [about, setAbout] = useState("");
  const [photo, setPhoto] = useState<{ uri: string; key: string | null } | null>(null);
  const [isPublic, setPublic] = useState(false);
  const [approval, setApproval] = useState(true);
  const [busy, setBusy] = useState(false);

  const pickPhoto = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, allowsEditing: true, aspect: [1, 1] });
    const asset = picked.canceled ? null : picked.assets[0];
    if (!asset) return;
    setPhoto({ uri: asset.uri, key: null });
    try {
      const data = await compressPhoto(asset, 800, 0.8);
      const result = await siteRequest<{ ok?: boolean; key?: string; error?: string }>("/api/mobile/chat/photo", { method: "POST", accessToken, body: { data }, timeoutMs: 45_000, retries: 1, source: "chat_photo" });
      if (!result.ok || !result.data?.key) throw new Error(result.data?.error ?? "The photo didn't upload. Try again.");
      setPhoto({ uri: asset.uri, key: result.data.key });
    } catch (error) {
      setPhoto(null);
      showToast(errorMessage(error));
    }
  };

  const create = async () => {
    setBusy(true);
    try {
      const result = await createGroup(title.trim(), about.trim(), photo?.key ?? null, isPublic ? "public" : "private", approval, members.map((m) => m.user_id));
      if (result.skipped.length) {
        const names = result.skipped.map((s) => members.find((m) => m.user_id === s.user_id)?.display_name ?? "Someone").join(", ");
        await showDialog({ title: "Group created", message: `${names} couldn't be added because of their privacy settings. You can send them the invite link from the group info.` });
      }
      onCreated(result.id);
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
      <DetailHeader title="Group details" />
      <View style={styles.details}>
        <Pressable onPress={() => void pickPhoto()} style={styles.photo} accessibilityRole="button" accessibilityLabel="Group photo">
          {photo ? <Avatar name={title || "Group"} uri={photo.uri} size={88} /> : <Ionicons name="camera" size={32} color={colors.royalSteel} />}
        </Pressable>
        <TextField label="Group name" value={title} onChangeText={setTitle} maxLength={80} />
        <TextField label="Description (optional)" value={about} onChangeText={setAbout} maxLength={500} multiline />
        <View style={styles.switchRow}>
          <View style={styles.flex}>
            <AppText variant="subtitle">Public group</AppText>
            <AppText variant="caption">Anyone can find it in Square → Groups.</AppText>
          </View>
          <Switch value={isPublic} onValueChange={setPublic} accessibilityLabel="Public group" />
        </View>
        <View style={styles.switchRow}>
          <View style={styles.flex}>
            <AppText variant="subtitle">Approve new members</AppText>
            <AppText variant="caption">Admins approve people who join with a link or from Discover.</AppText>
          </View>
          <Switch value={approval} onValueChange={setApproval} accessibilityLabel="Approve new members" />
        </View>
        <AppText variant="caption">{members.length} {members.length === 1 ? "member" : "members"} plus you. Messages in this group are encrypted, and Epe Lawa holds the group's history key.</AppText>
        <Button label="Create group" loading={busy} disabled={!title.trim() || busy || (photo !== null && !photo.key)} onPress={() => void create()} fullWidth />
        <Button label="Back" variant="ghost" onPress={onBack} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  inviteList: { maxHeight: 460 },
  pressed: { backgroundColor: colors.mist },
  pad: { padding: spacing.lg, gap: spacing.md },
  top: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: spacing.sm, minHeight: 32, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline, maxWidth: 160 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, minHeight: 60 },
  actionIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  section: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, color: colors.inkMuted },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, padding: spacing.lg, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.hairline },
  details: { padding: spacing.lg, gap: spacing.md },
  photo: { alignSelf: "center", width: 96, height: 96, borderRadius: 48, backgroundColor: colors.iceBlue, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  switchRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 56 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
