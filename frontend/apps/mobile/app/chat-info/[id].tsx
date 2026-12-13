import { useEffect, useState } from "react";
import { Pressable, RefreshControl, Share, StyleSheet, Switch, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScrollView } from "../../src/components/ui/scroll";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Button } from "../../src/components/ui/button";
import { Sheet } from "../../src/components/ui/sheet";
import { TextField } from "../../src/components/ui/text-field";
import { QrCode } from "../../src/components/ui/qr-code";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { confirmDialog, showDialog, showToast } from "../../src/components/ui/dialog";
import { useAuth } from "../../src/stores/auth";
import { publicMediaUrl } from "../../src/lib/media";
import { errorMessage } from "../../src/lib/errors";
import { siteUrl } from "../../src/lib/config";
import { siteRequest } from "../../src/lib/http";
import { compressPhoto } from "../../src/features/listings/api";
import { blockMember, unblockMember } from "../../src/features/community/blocks";
import {
  addMembers, decideJoin, openDm, DISAPPEARING_OPTIONS, fetchInfo, INBOX_KEY, inviteLink, joinRequests, leave, MUTE_OPTIONS, removeMember, report, REPORT_REASONS,
  membersList, searchPeople, setMine, setRole, TONES, unban, updateGroup, type ChatInfo, type MemberRow,
} from "../../src/features/chat/api";
import { ChatAvatar } from "../../src/features/chat/components/chat-avatar";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLOW = [0, 10, 30, 60, 300, 900];

export default function ChatInfoScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = typeof raw === "string" && UUID.test(raw) ? raw.toLowerCase() : "";
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const session = useAuth((s) => s.session);
  const userId = session?.user.id ?? null;
  const info = useQuery({ queryKey: ["chat", "info", id], queryFn: () => fetchInfo(id), enabled: Boolean(id && userId) });
  const [editOpen, setEditOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [invite, setInvite] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const chat = info.data;

  const refresh = () => { void info.refetch(); void client.invalidateQueries({ queryKey: INBOX_KEY }); };
  const run = async (job: () => Promise<unknown>, done?: string) => {
    try { await job(); if (done) showToast(done); refresh(); } catch (error) { showToast(errorMessage(error)); }
  };

  if (!id || chat === null) return <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}><DetailHeader title="Chat info" /><EmptyState icon="information-circle-outline" title="Not available" /></View>;
  if (info.isError && !chat) return <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}><DetailHeader title="Chat info" /><ErrorState error={info.error} onRetry={() => void info.refetch()} /></View>;
  if (!chat) return <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}><DetailHeader title="Chat info" /><View style={styles.pad}><SkeletonRow /><SkeletonRow /></View></View>;

  const me = chat.me;
  const admin = Boolean(me?.admin || (chat.kind === "general" && me?.staff));
  const isGroup = chat.kind === "group" || chat.kind === "general" || chat.kind === "channel";
  const exportNow = async () => {
    if (!userId) return;
    if (chat.e2ee) {
      const ok = await confirmDialog({ title: "Export this chat?", message: "The file is made on this phone and is not encrypted. Anyone you share it with can read it.", confirmLabel: "Export" });
      if (!ok) return;
    }
    setExporting(true);
    try {
      const { exportChat } = await import("../../src/features/chat/export");
      await exportChat(userId, chat, title);
    } catch {
      showToast("Couldn't export the chat. Check your connection and try again.");
    } finally {
      setExporting(false);
    }
  };
  const title = chat.kind === "dm" ? chat.peer?.display_name ?? "Chat" : chat.kind === "saved" ? "Saved Messages" : chat.title ?? "Group";
  const photo = chat.kind === "dm" ? chat.peer?.avatar_key ?? null : chat.photo_key;
  const muted = Boolean(me?.muted_until && new Date(me.muted_until).getTime() > Date.now());

  const muteMenu = async () => {
    if (muted) return run(() => setMine(id, { muted_until: null }), "Unmuted");
    const pick = await showDialog({ title: "Mute notifications for", actions: [...MUTE_OPTIONS.map((o) => ({ id: o.label, label: o.label })), { id: "cancel", label: "Cancel", style: "cancel" }] });
    const option = MUTE_OPTIONS.find((o) => o.label === pick);
    if (option) await run(() => setMine(id, { muted_until: option.ms === null ? "infinity" : new Date(Date.now() + option.ms).toISOString() }), "Muted");
  };
  const toneMenu = async () => {
    const pick = await showDialog({ title: "Notification tone", actions: [...TONES.map((t) => ({ id: t.value, label: t.label })), { id: "cancel", label: "Cancel", style: "cancel" }] });
    if (pick && pick !== "cancel") await run(() => setMine(id, { tone: pick }), "Tone updated");
  };
  const disappearingMenu = async () => {
    const pick = await showDialog({ title: "Disappearing messages", message: "New messages disappear for everyone after this time.", actions: [...DISAPPEARING_OPTIONS.map((o) => ({ id: String(o.seconds), label: o.label })), { id: "cancel", label: "Cancel", style: "cancel" }] });
    if (pick && pick !== "cancel") await run(() => updateGroup(id, { disappearing_seconds: Number(pick) }));
  };
  const showInvite = async (reset = false) => {
    try { setInvite(`${siteUrl()}/join/${await inviteLink(id, reset)}`); } catch (error) { showToast(errorMessage(error)); }
  };
  const memberMenu = async (m: MemberRow) => {
    if (m.user_id === userId) return;
    const canManage = admin && m.role !== "owner" && (me?.role === "owner" || m.role === "member");
    const pick = await showDialog({
      title: m.display_name,
      actions: [
        ...(m.handle ? [{ id: "profile", label: "View profile" }] : []),
        { id: "message", label: "Message" },
        ...(canManage && m.role === "member" ? [{ id: "promote", label: "Make admin" }] : []),
        ...(canManage && m.role === "admin" ? [{ id: "demote", label: "Remove as admin" }] : []),
        ...(canManage ? [{ id: "remove", label: "Remove from group", style: "destructive" as const }, { id: "ban", label: "Remove and ban", style: "destructive" as const }] : []),
        { id: "cancel", label: "Cancel", style: "cancel" as const },
      ],
    });
    if (pick === "profile") router.push(`/member/${m.handle}` as Href);
    if (pick === "message") {
      try { router.push(`/chats/${await openDm(m.user_id)}` as Href); } catch (error) { showToast(errorMessage(error)); }
    }
    if (pick === "promote") await run(() => setRole(id, m.user_id, "admin"), `${m.display_name} is now an admin`);
    if (pick === "demote") await run(() => setRole(id, m.user_id, "member"));
    if (pick === "remove" || pick === "ban") {
      if (await confirmDialog({ title: pick === "ban" ? `Remove and ban ${m.display_name}?` : `Remove ${m.display_name}?`, message: pick === "ban" ? "They can't rejoin with a link until unbanned." : undefined, confirmLabel: "Remove", destructive: true })) {
        await run(() => removeMember(id, m.user_id, pick === "ban"), "Removed");
      }
    }
  };
  const reportMenu = async () => {
    const reason = await showDialog({ title: chat.kind === "dm" ? `Report ${title}` : "Report group", actions: [...REPORT_REASONS.map((r) => ({ id: r.value, label: r.label })), { id: "cancel", label: "Cancel", style: "cancel" }] });
    if (!reason || reason === "cancel") return;
    await run(() => report(chat.kind === "dm" ? "user" : "group", { conversation: id, user: chat.peer?.user_id ?? null, reason }), "Thanks. The report was sent.");
  };

  return (
    <View style={styles.screen}>
      <DetailHeader title="" />
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + DETAIL_BAR_HEIGHT, paddingBottom: insets.bottom + spacing.xxl }]} refreshControl={<RefreshControl refreshing={info.isRefetching} onRefresh={refresh} />}>
        <View style={styles.hero}>
          <ChatAvatar kind={chat.kind} title={title} photoKey={photo} size={96} />
          <AppText variant="headline" style={styles.center}>{title}</AppText>
          {chat.kind === "dm" && chat.peer?.handle ? <AppText variant="small" tone="muted">@{chat.peer.handle}</AppText> : null}
          {isGroup ? <AppText variant="small" tone="muted">{chat.kind === "channel" ? "Channel" : "Group"} · {chat.members_count} members</AppText> : null}
          {(chat.kind === "dm" ? chat.peer?.about : chat.about) ? <AppText variant="body" tone="soft" style={styles.center}>{chat.kind === "dm" ? chat.peer?.about : chat.about}</AppText> : null}
          {chat.kind === "group" && (admin || chat.visibility === "public") ? (
            <View style={styles.heroActions}>
              {/* The group QR code: front and centre, so people can scan to join in person. */}
              <Button size="sm" icon="qr-code-outline" label="Group QR code" onPress={() => void showInvite()} />
              {admin ? <Button size="sm" variant="secondary" icon="create-outline" label="Edit group" onPress={() => setEditOpen(true)} /> : null}
            </View>
          ) : null}
        </View>

        <Card>
          <Row icon={chat.e2ee ? "lock-closed" : "shield-checkmark-outline"} label="Encryption" value={chat.e2ee ? "Encrypted. Epe Lawa holds this chat's history key." : "Encrypted in transit and at rest"}
            onPress={chat.kind === "dm" && chat.peer ? () => router.push({ pathname: "/chat-safety/[user]", params: { user: chat.peer!.user_id, conversation: id } } as unknown as Href) : undefined} />
          {chat.kind !== "general" && chat.kind !== "channel" && (chat.kind !== "group" || admin) ? (
            <Row icon="timer-outline" label="Disappearing messages" value={DISAPPEARING_OPTIONS.find((o) => o.seconds === (chat.disappearing_seconds ?? 0))?.label ?? "Off"} onPress={() => void disappearingMenu()} />
          ) : null}
          <Row icon="star-outline" label="Starred messages" onPress={() => router.push({ pathname: "/chat-search", params: { starred: "1" } } as unknown as Href)} />
          <Row icon="download-outline" label={exporting ? "Exporting…" : "Export chat"} value="Text file, newest 1,000 messages" onPress={exporting ? undefined : () => void exportNow()} />
        </Card>

        {chat.kind !== "saved" ? (
          <Card>
            <Row icon={muted ? "notifications-off-outline" : "notifications-outline"} label={muted ? "Unmute" : "Mute notifications"} onPress={() => void muteMenu()} />
            <Row icon="musical-notes-outline" label="Notification tone" value={TONES.find((t) => t.value === me?.tone)?.label ?? "Default"} onPress={() => void toneMenu()} />
            <ToggleRow icon="eye-outline" label="Show message preview" value={me?.notify_preview ?? true} onChange={(v) => void run(() => setMine(id, { notify_preview: v }))} />
            {chat.kind !== "general" ? <ToggleRow icon="lock-closed-outline" label="Lock this chat" hint="Hidden in Locked chats; opens with your fingerprint or face" value={Boolean(me?.locked)} onChange={(v) => void run(() => setMine(id, { locked: v }))} /> : null}
          </Card>
        ) : null}

        {chat.kind === "group" && admin ? (
          <Card title="Group settings">
            <ToggleRow icon="globe-outline" label="Public group" hint="Shown in Square → Groups" value={chat.visibility === "public"} onChange={(v) => void run(() => updateGroup(id, { visibility: v ? "public" : "private" }))} />
            <ToggleRow icon="person-add-outline" label="Approve new members" value={chat.join_approval} onChange={(v) => void run(() => updateGroup(id, { join_approval: v }))} />
            <ToggleRow icon="megaphone-outline" label="Only admins can send" value={chat.post_policy === "admins"} onChange={(v) => void run(() => updateGroup(id, { post_policy: v ? "admins" : "all" }))} />
            <Row icon="hourglass-outline" label="Slow mode" value={chat.slow_mode_seconds ? `${chat.slow_mode_seconds}s` : "Off"} onPress={async () => {
              const pick = await showDialog({ title: "Slow mode", message: "Members wait this long between messages.", actions: [...SLOW.map((s) => ({ id: String(s), label: s ? (s >= 60 ? `${s / 60} min` : `${s} s`) : "Off" })), { id: "cancel", label: "Cancel", style: "cancel" }] });
              if (pick && pick !== "cancel") await run(() => updateGroup(id, { slow_mode_seconds: Number(pick) }));
            }} />
            {chat.requests ? <Row icon="mail-unread-outline" label="Join requests" value={String(chat.requests)} onPress={() => setInvite("requests")} /> : null}
          </Card>
        ) : null}

        {isGroup ? (
          <Card title={`${chat.members_count} ${chat.members_count === 1 ? "member" : "members"}`}>
            {admin && chat.kind === "group" ? <Row icon="person-add" label="Add members" onPress={() => setAddOpen(true)} /> : null}
            {chat.kind === "group" && (admin || chat.visibility === "public") ? <Row icon="qr-code-outline" label="Invite with QR code or link" onPress={() => void showInvite()} /> : null}
            {/* Every member sees who is here (General included), owners and admins first. */}
            <MembersList id={id} count={chat.members_count} userId={userId} version={info.dataUpdatedAt} onPick={(m) => void memberMenu(m)} />
            {admin && (chat.bans ?? []).length ? <AppText variant="label" style={styles.subhead}>Banned</AppText> : null}
            {admin ? (chat.bans ?? []).map((b) => (
              <Row key={b.user_id} icon="ban-outline" label={b.display_name} value="Unban" onPress={() => void run(() => unban(id, b.user_id), "Unbanned")} />
            )) : null}
          </Card>
        ) : null}

        <Card>
          {chat.kind === "dm" && chat.peer ? (
            <Row icon="ban-outline" danger label={chat.peer.blocked_by_me ? `Unblock ${title}` : `Block ${title}`} onPress={async () => {
              if (chat.peer!.blocked_by_me) return run(() => unblockMember(chat.peer!.user_id), "Unblocked");
              if (await confirmDialog({ title: `Block ${title}?`, message: "They won't be able to message you or add you to groups.", confirmLabel: "Block", destructive: true })) await run(() => blockMember(userId!, chat.peer!.user_id), "Blocked");
            }} />
          ) : null}
          {chat.kind !== "saved" && chat.kind !== "general" ? <Row icon="flag-outline" danger label={chat.kind === "dm" ? `Report ${title}` : "Report"} onPress={() => void reportMenu()} /> : null}
          {chat.kind === "group" || chat.kind === "channel" ? (
            <Row icon="exit-outline" danger label="Leave group" onPress={async () => {
              if (await confirmDialog({ title: `Leave ${title}?`, confirmLabel: "Leave", destructive: true })) {
                try { await leave(id); refresh(); router.replace("/(tabs)/square" as Href); } catch (error) { showToast(errorMessage(error)); }
              }
            }} />
          ) : null}
          {chat.kind === "general" ? <AppText variant="caption" style={styles.note}>Everyone is in the General Group. You can mute it, but not leave.</AppText> : null}
        </Card>
      </ScrollView>

      {chat.kind === "group" ? <EditGroup chat={chat} visible={editOpen} onClose={() => setEditOpen(false)} accessToken={session?.access_token ?? null} onSaved={refresh} /> : null}
      <AddMembers visible={addOpen} onClose={() => setAddOpen(false)} existing={new Set((chat.members ?? []).map((m) => m.user_id))} onAdd={async (ids) => {
        try {
          const result = await addMembers(id, ids);
          showToast(result.skipped.length ? `Added ${result.added.length}. ${result.skipped.length} couldn't be added because of their privacy settings.` : `Added ${result.added.length}`);
          setAddOpen(false);
          refresh();
        } catch (error) { showToast(errorMessage(error)); }
      }} />
      <Sheet visible={Boolean(invite && invite !== "requests")} onClose={() => setInvite(null)} title="Group QR code" subtitle="Scan with any phone camera to join (with approval if it's on).">
        {invite && invite !== "requests" ? (
          <View style={styles.inviteBox}>
            <View style={styles.qrCard}>
              <ChatAvatar kind={chat.kind} title={title} photoKey={photo} size={56} />
              <AppText variant="subtitle" style={[styles.center, styles.onWhite]} numberOfLines={2}>{title}</AppText>
              <QrCode value={invite} size={232} label={`QR code to join ${title}`} />
              <AppText variant="caption" style={[styles.center, styles.onWhiteSoft]}>EPE LAWA group · {chat.members_count} members</AppText>
            </View>
            <AppText variant="small" selectable style={styles.center}>{invite}</AppText>
            <Button label="Share link" icon="share-outline" onPress={() => void Share.share({ message: `Join ${title} on Epe Lawa: ${invite}` })} fullWidth />
            {admin ? <Button label="Reset link" variant="ghost" onPress={async () => { if (await confirmDialog({ title: "Reset the link?", message: "The old link stops working.", confirmLabel: "Reset" })) await showInvite(true); }} /> : null}
          </View>
        ) : null}
      </Sheet>
      <JoinRequests id={id} visible={invite === "requests"} onClose={() => { setInvite(null); refresh(); }} />
    </View>
  );
}

/** Members, 50 at a time, with search (any member can see the list). */
function MembersList({ id, count, userId, version, onPick }: { id: string; count: number; userId: string | null; version: number; onPick: (m: MemberRow) => void }) {
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");
  const [extra, setExtra] = useState<MemberRow[]>([]);
  const [more, setMore] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(term.trim()), 300);
    return () => clearTimeout(timer);
  }, [term]);
  const list = useQuery({
    queryKey: ["chat", "members", id, query, version],
    queryFn: () => membersList(id, query, 0),
    enabled: Boolean(id && userId),
    staleTime: 60_000,
  });
  useEffect(() => { setExtra([]); setMore(false); }, [query, version]);
  const rows = [...(list.data ?? []), ...extra];
  const canMore = (list.data?.length ?? 0) === 50 && (extra.length === 0 ? true : more);
  const loadMore = async () => {
    setMoreBusy(true);
    try {
      const next = await membersList(id, query, rows.length);
      setExtra((current) => [...current, ...next]);
      setMore(next.length === 50);
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setMoreBusy(false);
    }
  };
  return (
    <View>
      {count > 8 ? (
        <View style={styles.memberSearch}>
          <TextField label="Search members" value={term} onChangeText={setTerm} autoCapitalize="none" autoCorrect={false} />
        </View>
      ) : null}
      {list.isLoading ? <SkeletonRow /> : null}
      {list.isError ? <Row icon="refresh" label="Couldn't load members" value="Tap to try again" onPress={() => void list.refetch()} /> : null}
      {!list.isLoading && !list.isError && !rows.length ? <AppText variant="caption" style={styles.note}>{query ? "No members match that." : "No members to show."}</AppText> : null}
      {rows.map((m) => (
        <Pressable key={m.user_id} onPress={() => onPick(m)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${m.display_name}${m.role !== "member" ? `, ${m.role}` : ""}`}>
          <Avatar name={m.display_name} uri={publicMediaUrl(m.avatar_key)} size={40} />
          <View style={styles.flex}>
            <AppText variant="subtitle" numberOfLines={1}>{m.user_id === userId ? "You" : m.display_name}</AppText>
            {m.handle ? <AppText variant="caption">@{m.handle}</AppText> : null}
          </View>
          {m.role !== "member" ? <AppText variant="caption" tone="accent">{m.role === "owner" ? "Owner" : "Admin"}</AppText> : null}
        </Pressable>
      ))}
      {canMore && rows.length ? <Button label={moreBusy ? "Loading…" : "Show more members"} variant="ghost" onPress={() => void loadMore()} disabled={moreBusy} /> : null}
    </View>
  );
}

function Card({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <View style={styles.card}>
      {title ? <AppText variant="label" style={styles.subhead}>{title}</AppText> : null}
      {children}
    </View>
  );
}

function Row({ icon, label, value, onPress, danger }: { icon: keyof typeof Ionicons.glyphMap; label: string; value?: string; onPress?: () => void; danger?: boolean }) {
  return (
    <Pressable disabled={!onPress} onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole={onPress ? "button" : "text"} accessibilityLabel={value ? `${label}, ${value}` : label}>
      <Ionicons name={icon} size={20} color={danger ? colors.danger : colors.royalSteel} />
      <View style={styles.flex}>
        <AppText variant="body" tone={danger ? "danger" : "default"}>{label}</AppText>
        {value ? <AppText variant="caption">{value}</AppText> : null}
      </View>
      {onPress && !danger ? <Ionicons name="chevron-forward" size={18} color={colors.silver} /> : null}
    </Pressable>
  );
}

function ToggleRow({ icon, label, hint, value, onChange }: { icon: keyof typeof Ionicons.glyphMap; label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.row}>
      <Ionicons name={icon} size={20} color={colors.royalSteel} />
      <View style={styles.flex}>
        <AppText variant="body">{label}</AppText>
        {hint ? <AppText variant="caption">{hint}</AppText> : null}
      </View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  );
}

function EditGroup({ chat, visible, onClose, accessToken, onSaved }: { chat: ChatInfo; visible: boolean; onClose: () => void; accessToken: string | null; onSaved: () => void }) {
  const [title, setTitle] = useState(chat.title ?? "");
  const [about, setAbout] = useState(chat.about ?? "");
  const [rules, setRules] = useState(chat.rules ?? "");
  const [photoKey, setPhotoKey] = useState<string | null>(chat.photo_key);
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 1 });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return;
    setBusy(true);
    try {
      const data = await compressPhoto(asset, 800, 0.8);
      const res = await siteRequest<{ key?: string; error?: string }>("/api/mobile/chat/photo", { method: "POST", accessToken, body: { data }, timeoutMs: 45_000, retries: 1, source: "chat_photo" });
      if (!res.ok || !res.data?.key) throw new Error(res.data?.error ?? "The photo didn't upload. Try again.");
      setPhotoKey(res.data.key);
    } catch (error) { showToast(errorMessage(error)); } finally { setBusy(false); }
  };
  const save = async () => {
    setBusy(true);
    try {
      await updateGroup(chat.id, { title: title.trim(), about: about.trim(), photo_key: photoKey ?? "", rules: rules.trim() });
      onSaved();
      onClose();
    } catch (error) { showToast(errorMessage(error)); } finally { setBusy(false); }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Edit group" scroll footer={<Button label="Save" loading={busy} disabled={!title.trim() || busy} onPress={() => void save()} fullWidth />}>
      <View style={styles.form}>
        <Pressable onPress={() => void pick()} style={styles.photo} accessibilityRole="button" accessibilityLabel="Change group photo">
          <Avatar name={title || "Group"} uri={publicMediaUrl(photoKey)} size={80} />
        </Pressable>
        <TextField label="Name" value={title} onChangeText={setTitle} maxLength={80} />
        <TextField label="Description" value={about} onChangeText={setAbout} maxLength={500} multiline />
        <TextField label="Rules (optional)" value={rules} onChangeText={setRules} maxLength={2000} multiline />
      </View>
    </Sheet>
  );
}

function AddMembers({ visible, onClose, existing, onAdd }: { visible: boolean; onClose: () => void; existing: Set<string>; onAdd: (ids: string[]) => void }) {
  const [term, setTerm] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const people = useQuery({ queryKey: ["chat", "people", term], queryFn: () => searchPeople(term), enabled: visible && term.length >= 2 });
  return (
    <Sheet visible={visible} onClose={onClose} title="Add members" scroll footer={<Button label={picked.size ? `Add ${picked.size}` : "Add"} disabled={!picked.size} onPress={() => onAdd([...picked])} fullWidth />}>
      <View style={styles.form}>
        <TextField label="Search by name or @username" value={term} onChangeText={setTerm} autoFocus />
        {(people.data ?? []).filter((p) => !existing.has(p.user_id)).map((p) => {
          const on = picked.has(p.user_id);
          return (
            <Pressable key={p.user_id} onPress={() => { const next = new Set(picked); if (on) next.delete(p.user_id); else next.add(p.user_id); setPicked(next); }} style={styles.row} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
              <Avatar name={p.display_name} uri={publicMediaUrl(p.avatar_key)} size={36} />
              <AppText variant="body" style={styles.flex}>{p.display_name}</AppText>
              <Ionicons name={on ? "checkmark-circle" : "ellipse-outline"} size={22} color={on ? colors.cobalt : colors.silver} />
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

function JoinRequests({ id, visible, onClose }: { id: string; visible: boolean; onClose: () => void }) {
  const list = useQuery({ queryKey: ["chat", "requests", id], queryFn: () => joinRequests(id), enabled: visible });
  const decide = async (user: string, approve: boolean) => {
    try { await decideJoin(id, user, approve); void list.refetch(); } catch (error) { showToast(errorMessage(error)); }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Join requests" scroll>
      <View style={styles.form}>
        {(list.data ?? []).map((r) => (
          <View key={r.user_id} style={styles.row}>
            <Avatar name={r.display_name} uri={publicMediaUrl(r.avatar_key)} size={36} />
            <View style={styles.flex}>
              <AppText variant="body">{r.display_name}</AppText>
              {r.note ? <AppText variant="caption">{r.note}</AppText> : null}
            </View>
            <Button size="sm" variant="secondary" label="Decline" onPress={() => void decide(r.user_id, false)} />
            <Button size="sm" label="Approve" onPress={() => void decide(r.user_id, true)} />
          </View>
        ))}
        {list.data && !list.data.length ? <AppText variant="small" tone="muted">No requests waiting.</AppText> : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  center: { textAlign: "center" },
  pad: { padding: spacing.lg, gap: spacing.md },
  pressed: { backgroundColor: colors.mist },
  content: { paddingHorizontal: spacing.lg, gap: spacing.md },
  hero: { alignItems: "center", gap: spacing.xs, paddingVertical: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: spacing.xs, overflow: "hidden" },
  subhead: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, color: colors.inkMuted },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.md, minHeight: 52 },
  note: { padding: spacing.md },
  memberSearch: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  inviteBox: { alignItems: "center", gap: spacing.md, paddingBottom: spacing.md },
  // The QR card stays white in dark mode too (scanners need the contrast).
  onWhite: { color: colors.midnight },
  onWhiteSoft: { color: "#5A6478" },
  heroActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: spacing.sm, marginTop: spacing.sm },
  qrCard: { alignItems: "center", gap: spacing.sm, padding: spacing.lg, borderRadius: radius.xl, backgroundColor: colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  form: { gap: spacing.sm, paddingBottom: spacing.md },
  photo: { alignSelf: "center" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
