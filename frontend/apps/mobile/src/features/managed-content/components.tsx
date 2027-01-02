import { useEffect, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { Ionicons } from "@expo/vector-icons";
import {
  managedContentVideoEmbedUrl,
  type ManagedContentRow,
  type ManagedContentState,
} from "@epelawa/managed-content";
import { useQuery } from "@tanstack/react-query";
import { colors, radius, spacing } from "../../theme";
import { publicMediaUrl } from "../../lib/media";
import { readJson, writeJson } from "../../lib/storage";
import { useAuth } from "../../stores/auth";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { getManagedContentState, markManagedContentState } from "./api";
import { useManagedContent } from "./hooks";

const GUEST_DISMISSAL = "managed-announcement-guest-v1";

function contentHref(row: ManagedContentRow): string {
  if (row.kind === "update") return `/whats-new?slug=${encodeURIComponent(row.slug)}`;
  if (row.kind === "tour") return `/tours?slug=${encodeURIComponent(row.slug)}`;
  return `/announcements?slug=${encodeURIComponent(row.slug)}`;
}

function kindLabel(row: ManagedContentRow): string {
  return row.kind === "update" ? "What’s New" : row.kind === "tour" ? "Tour" : "Announcement";
}

export function ManagedContentBlocks({ row }: { row: ManagedContentRow }) {
  const blocks = Array.isArray(row.body) ? row.body : [];
  return (
    <View style={styles.blocks}>
      {blocks.map((block, index) => block && typeof block.text === "string" ? (
        <AppText key={index} variant={block.type === "heading" ? "subtitle" : "body"}>{block.text}</AppText>
      ) : null)}
    </View>
  );
}

function UploadedVideo({ uri, title }: { uri: string; title: string }) {
  const player = useVideoPlayer(uri, (instance) => { instance.play(); });
  return <VideoView player={player} style={styles.video} nativeControls contentFit="contain" accessibilityLabel={title} />;
}

export function ManagedContentMedia({ row }: { row: ManagedContentRow }) {
  const [play, setPlay] = useState(false);
  const image = publicMediaUrl(row.media?.animation_key ?? row.media?.image_key);
  const uploadedVideo = publicMediaUrl(row.media?.video_key);
  const externalVideo = row.media?.video_url ? managedContentVideoEmbedUrl(row.media.video_url) : null;
  const title = row.media?.caption || row.media?.image_alt || row.title;
  if (!image && !uploadedVideo && !externalVideo) return null;
  return (
    <View style={styles.media}>
      {image ? <Image source={{ uri: image }} style={styles.image} contentFit="cover" accessibilityLabel={row.media?.image_alt || row.title} /> : null}
      {uploadedVideo && play ? <UploadedVideo uri={uploadedVideo} title={title} /> : null}
      {uploadedVideo && !play ? <Button label="Play video" icon="play" variant="secondary" onPress={() => setPlay(true)} /> : null}
      {!uploadedVideo && externalVideo ? <Button label="Open video" icon="open-outline" variant="secondary" onPress={() => { void Linking.openURL(externalVideo).catch(() => undefined); }} /> : null}
      {row.media?.caption ? <AppText variant="caption" tone="muted">{row.media.caption}</AppText> : null}
    </View>
  );
}

export function ManagedContentAction({ row }: { row: ManagedContentRow }) {
  const router = useRouter();
  const action = row.action && "label" in row.action && typeof row.action.label === "string" && typeof row.action.href === "string"
    ? row.action
    : { label: "Read more", href: contentHref(row) };
  const open = () => {
    if (action.href.startsWith("/") && !action.href.startsWith("//")) router.push(action.href as never);
    else if (/^https:\/\//i.test(action.href)) void Linking.openURL(action.href).catch(() => undefined);
  };
  return <Button label={action.label} variant="ghost" onPress={open} />;
}

export function ManagedContentCard({ row }: { row: ManagedContentRow }) {
  return (
    <View style={styles.card}>
      <AppText variant="label" tone="muted">{kindLabel(row)}</AppText>
      <AppText variant="title">{row.title}</AppText>
      {row.subtitle ? <AppText variant="body" tone="muted">{row.subtitle}</AppText> : null}
      <ManagedContentBlocks row={{ ...row, body: (Array.isArray(row.body) ? row.body : []).slice(0, 2) }} />
      <ManagedContentMedia row={row} />
      <ManagedContentAction row={row} />
    </View>
  );
}

export function ManagedContentDetail({ row }: { row: ManagedContentRow }) {
  return (
    <View style={styles.detail}>
      <AppText variant="label" tone="muted">{kindLabel(row)}</AppText>
      <AppText variant="title" accessibilityRole="header">{row.title}</AppText>
      {row.subtitle ? <AppText variant="body" tone="muted">{row.subtitle}</AppText> : null}
      <ManagedContentMedia row={row} />
      <ManagedContentBlocks row={row} />
      <ManagedContentAction row={row} />
    </View>
  );
}

async function guestDismissed(key: string): Promise<boolean> {
  const value = await readJson<Record<string, boolean>>(GUEST_DISMISSAL, {});
  return Boolean(value[key]);
}

async function setGuestDismissed(key: string, dismissed: boolean): Promise<void> {
  const value = await readJson<Record<string, boolean>>(GUEST_DISMISSAL, {});
  const next = { ...value, [key]: dismissed };
  if (!dismissed) delete next[key];
  await writeJson(GUEST_DISMISSAL, next);
}

export function ManagedAnnouncementBanner() {
  const router = useRouter();
  const session = useAuth((state) => state.session);
  const result = useManagedContent("announcement", { limit: 1 });
  const item = result.data?.items[0];
  const [visible, setVisible] = useState(true);
  const stateQuery = useQuery({
    queryKey: ["managed-content-state", item?.id, session?.user.id ?? "guest"],
    queryFn: () => getManagedContentState(item!.id),
    enabled: Boolean(item && session),
  });

  useEffect(() => {
    let active = true;
    setVisible(true);
    if (!item) return () => { active = false; };
    const key = `${item.id}:${item.revision}`;
    const load = async () => {
      try {
        const dismissed = session
          ? stateQuery.data?.state === "dismissed" && stateQuery.data.revision === item.revision
          : await guestDismissed(key);
        if (active) setVisible(!dismissed);
      } catch {
        if (active) setVisible(true);
      }
    };
    if (session && !stateQuery.isSuccess) return () => { active = false; };
    void load();
    return () => { active = false; };
  }, [item?.id, item?.revision, session?.user.id, stateQuery.data, stateQuery.isSuccess]);

  if (!item || !visible || result.isError) return null;
  const dismiss = async () => {
    setVisible(false);
    const key = `${item.id}:${item.revision}`;
    try {
      if (session) await markManagedContentState(item.id, "dismissed" satisfies ManagedContentState);
      else await setGuestDismissed(key, true);
    } catch {
      if (session) setVisible(true);
      else await setGuestDismissed(key, true);
    }
  };
  const firstText = Array.isArray(item.body) ? item.body.find((block) => block?.text)?.text : null;
  return (
    <View style={styles.announcement}>
      <View style={styles.announcementHeading}>
        <Ionicons name="megaphone-outline" size={20} color={colors.royalSteel} />
        <AppText variant="subtitle">Announcement</AppText>
      </View>
      <AppText variant="title">{item.title}</AppText>
      {item.subtitle ? <AppText variant="body" tone="muted">{item.subtitle}</AppText> : null}
      {firstText ? <AppText variant="body">{firstText}</AppText> : null}
      <View style={styles.actions}>
        <Button label="Dismiss" variant="ghost" onPress={() => { void dismiss(); }} />
        <Button label="Read more" variant="secondary" onPress={() => router.push(contentHref(item) as never)} />
      </View>
    </View>
  );
}

export function ManagedFeaturedContent() {
  const result = useManagedContent(undefined, { featured: true, limit: 3 });
  if (result.isError || !result.data?.items.length) return null;
  return (
    <View style={styles.featured}>
      {result.data.items.map((row) => <ManagedContentCard key={row.id} row={row} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  blocks: { gap: spacing.sm },
  media: { gap: spacing.sm },
  image: { width: "100%", height: 180, borderRadius: radius.lg, backgroundColor: colors.mist },
  video: { width: "100%", height: 220, borderRadius: radius.lg, backgroundColor: colors.navy },
  card: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  detail: { gap: spacing.md },
  announcement: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.mist },
  announcementHeading: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  featured: { gap: spacing.md },
});
