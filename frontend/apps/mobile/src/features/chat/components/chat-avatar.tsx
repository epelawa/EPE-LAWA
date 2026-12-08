import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { Avatar } from "../../../components/ui/avatar";
import { publicMediaUrl } from "../../../lib/media";
import { colors } from "../../../theme";
import type { ChatKind } from "../api";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const LOGO = require("../../../../assets/icon.png");

/** Chat picture: the Epe Lawa logo for the General Group, a bookmark for Saved Messages, otherwise the photo or initials. */
export function ChatAvatar({ kind, title, photoKey, size = 48, online = false }: { kind: ChatKind; title: string; photoKey: string | null; size?: number; online?: boolean }) {
  if (kind === "general") {
    return <Image source={LOGO} style={{ width: size, height: size, borderRadius: size / 2 }} accessibilityIgnoresInvertColors />;
  }
  if (kind === "saved") {
    return (
      <View style={[styles.icon, { width: size, height: size, borderRadius: size / 2 }]}>
        <Ionicons name="bookmark" size={size * 0.45} color={colors.white} />
      </View>
    );
  }
  return (
    <View>
      <Avatar name={title} uri={publicMediaUrl(photoKey)} size={size} />
      {kind === "channel" ? (
        <View style={styles.channel}><Ionicons name="megaphone" size={10} color={colors.white} /></View>
      ) : null}
      {online ? <View style={[styles.online, { right: size * 0.02, bottom: size * 0.02 }]} accessibilityLabel="Online" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  channel: { position: "absolute", right: -2, bottom: -2, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.badgeFill, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.white },
  online: { position: "absolute", width: 12, height: 12, borderRadius: 6, backgroundColor: colors.success, borderWidth: 2, borderColor: colors.white },
});
