/**
 * Branded share sheet: WhatsApp, Facebook, X, Telegram, "Photo + caption"
 * (the cover picture is downloaded once to the cache and shared with the
 * caption, so WhatsApp/Instagram/Facebook show the actual photo), Copy link,
 * and "More apps" (the system share sheet, via React Native's Share.share).
 *
 *   openShare({ title, url, text?, imageUrl? })
 *
 * <ShareSheetHost /> is mounted once in the root layout. Link-preview apps
 * (WhatsApp, Facebook, X, Telegram) also show the story's cover photo from
 * the website's og:image when given the link.
 */
import { useEffect, useState } from "react";
import { Linking, Pressable, Share, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Sharing from "expo-sharing";
import { Directory, File, Paths } from "expo-file-system";
import { colors, radius, spacing } from "../../theme";
import { haptic } from "../../lib/haptics";
import { Sheet } from "./sheet";
import { AppText } from "./text";
import { showToast } from "./dialog";

export type ShareRequest = { title: string; url: string; text?: string; imageUrl?: string | null };

type Listener = (request: ShareRequest | null) => void;
let listener: Listener | null = null;
let pending: ShareRequest | null = null;

export function openShare(request: ShareRequest): void {
  haptic.tap();
  if (listener) listener(request);
  else pending = request;
}

function caption(request: ShareRequest): string {
  return [request.title, request.text, request.url].filter(Boolean).join("\n\n");
}

/** The real picture type, so WhatsApp/Instagram accept the file (covers are often WebP). */
export function imageType(url: string): { ext: string; mime: string } {
  const path = url.split(/[?#]/)[0].toLowerCase();
  if (path.endsWith(".webp")) return { ext: "webp", mime: "image/webp" };
  if (path.endsWith(".png")) return { ext: "png", mime: "image/png" };
  return { ext: "jpg", mime: "image/jpeg" };
}

/** Downloads the cover once into the cache (reused on later shares). */
async function cachedImage(imageUrl: string): Promise<string | null> {
  try {
    const dir = new Directory(Paths.cache, "share");
    dir.create({ intermediates: true, idempotent: true });
    const name = `${imageUrl.replace(/[^a-z0-9]+/gi, "-").slice(-80)}.${imageType(imageUrl).ext}`;
    const target = new File(dir, name);
    if (target.exists) return target.uri;
    const file = await File.downloadFileAsync(imageUrl, target);
    return file.uri;
  } catch {
    return null;
  }
}

type Target = { id: string; label: string; icon: keyof typeof Ionicons.glyphMap; color: string; run: (request: ShareRequest) => Promise<void> };

const enc = encodeURIComponent;

async function openOr(appUrl: string, webUrl: string): Promise<void> {
  try {
    await Linking.openURL(appUrl);
  } catch {
    await Linking.openURL(webUrl).catch(() => showToast("That app isn’t available", { icon: "alert-circle" }));
  }
}

const TARGETS: Target[] = [
  {
    id: "whatsapp",
    label: "WhatsApp",
    icon: "logo-whatsapp",
    color: "#1FA855",
    // wa.me opens the WhatsApp app straight into the chat picker (the link preview
    // shows the story's cover). The custom scheme is tried only as a fallback:
    // modern WhatsApp builds ignore whatsapp://send, which is why sharing looked broken.
    run: (r) => openOr(`https://wa.me/?text=${enc(caption(r))}`, `whatsapp://send?text=${enc(caption(r))}`),
  },
  {
    id: "facebook",
    label: "Facebook",
    icon: "logo-facebook",
    color: "#1877F2",
    run: (r) => Linking.openURL(`https://www.facebook.com/sharer/sharer.php?u=${enc(r.url)}`).then(() => undefined),
  },
  {
    id: "x",
    label: "X",
    icon: "logo-twitter",
    color: colors.midnight,
    run: (r) => Linking.openURL(`https://twitter.com/intent/tweet?text=${enc(r.title)}&url=${enc(r.url)}`).then(() => undefined),
  },
  {
    id: "telegram",
    label: "Telegram",
    icon: "paper-plane",
    color: "#229ED9",
    run: (r) => openOr(`tg://msg_url?url=${enc(r.url)}&text=${enc(r.title)}`, `https://t.me/share/url?url=${enc(r.url)}&text=${enc(r.title)}`),
  },
  {
    id: "photo",
    label: "Photo + caption",
    icon: "image",
    color: colors.royalSteel,
    run: async (r) => {
      const local = r.imageUrl ? await cachedImage(r.imageUrl) : null;
      if (local && (await Sharing.isAvailableAsync())) {
        await Clipboard.setStringAsync(caption(r)).catch(() => undefined);
        showToast("Caption copied — paste it with the photo", { icon: "clipboard" });
        await Sharing.shareAsync(local, { mimeType: imageType(r.imageUrl!).mime, dialogTitle: r.title });
        return;
      }
      await Share.share({ title: r.title, message: caption(r), url: r.url });
    },
  },
  {
    id: "copy",
    label: "Copy link",
    icon: "link",
    color: colors.heading,
    run: async (r) => {
      await Clipboard.setStringAsync(r.url);
      haptic.success();
      showToast("Link copied", { icon: "checkmark-circle" });
    },
  },
  {
    id: "more",
    label: "More apps",
    icon: "ellipsis-horizontal",
    color: colors.inkMuted,
    run: (r) => Share.share({ title: r.title, message: caption(r), url: r.url }).then(() => undefined),
  },
];

export function ShareSheetHost() {
  const [request, setRequest] = useState<ShareRequest | null>(null);
  useEffect(() => {
    listener = setRequest;
    if (pending) {
      setRequest(pending);
      pending = null;
    }
    return () => {
      listener = null;
    };
  }, []);

  // Warm the cover download as soon as the sheet opens, so "Photo + caption" is instant.
  useEffect(() => {
    if (request?.imageUrl) void cachedImage(request.imageUrl);
  }, [request]);

  const close = () => setRequest(null);
  const visibleTargets = TARGETS.filter((target) => target.id !== "photo" || Boolean(request?.imageUrl));

  return (
    <Sheet visible={Boolean(request)} onClose={close} title="Share" subtitle={request?.title}>
      <View style={styles.grid}>
        {visibleTargets.map((target) => (
          <Pressable
            key={target.id}
            accessibilityRole="button"
            accessibilityLabel={`Share via ${target.label}`}
            onPress={() => {
              const current = request;
              close();
              if (current) void target.run(current).catch(() => showToast("Couldn’t share right now", { icon: "alert-circle" }));
            }}
            style={({ pressed }) => [styles.target, pressed && styles.pressed]}
          >
            <View style={[styles.icon, { backgroundColor: target.color }]}>
              <Ionicons name={target.icon} size={24} color={colors.white} />
            </View>
            <AppText variant="caption" numberOfLines={2} style={styles.label}>
              {target.label}
            </AppText>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing.lg, paddingBottom: spacing.md },
  target: { width: "25%", alignItems: "center", gap: spacing.xs },
  pressed: { opacity: 0.75, transform: [{ scale: 0.95 }] },
  icon: { width: 56, height: 56, borderRadius: radius.lg, alignItems: "center", justifyContent: "center" },
  label: { textAlign: "center", color: colors.inkSoft },
});
