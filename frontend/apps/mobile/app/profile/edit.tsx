/**
 * Edit profile: photo (camera or gallery, square crop), name, handle and bio —
 * everything the website Dashboard offers, from the phone.
 */
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { ScrollView } from "../../src/components/ui/scroll";
import { router } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, shadow, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Button } from "../../src/components/ui/button";
import { TextField } from "../../src/components/ui/text-field";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState } from "../../src/components/ui/state-views";
import { Sheet } from "../../src/components/ui/sheet";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { memberAvatarUrl, memberName, useAuth } from "../../src/stores/auth";
import { removeAvatar, saveProfile, uploadAvatar, validateProfile } from "../../src/features/profile/api";
import { errorMessage } from "../../src/lib/errors";
import { haptic } from "../../src/lib/haptics";

export default function EditProfileScreen() {
  const insets = useSafeAreaInsets();
  const session = useAuth((s) => s.session);
  const profile = useAuth((s) => s.profile);
  const refreshProfile = useAuth((s) => s.refreshProfile);
  const [displayName, setDisplayName] = useState("");
  const [handle, setHandle] = useState("");
  const [bio, setBio] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.display_name ?? "");
    setHandle(profile.handle ?? "");
    setBio(profile.bio ?? "");
  }, [profile]);

  if (!session) {
    return (
      <View style={styles.screen}>
        <DetailHeader title="Edit profile" />
        <View style={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT }}>
          <EmptyState icon="person-circle-outline" title="Sign in to edit your profile" note="Your name, handle and photo show on your posts in the Village Square." actionLabel="Sign in" onAction={() => router.push("/auth/sign-in")} />
        </View>
      </View>
    );
  }

  const pick = async (source: "camera" | "library") => {
    setPickerOpen(false);
    const permission = source === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true }; // library = system photo picker, no permission needed
    if (!permission.granted) {
      showToast(source === "camera" ? "Camera access is off. Turn it on in Settings to take a photo." : "Photo access is off. Turn it on in Settings to choose a photo.", { icon: "lock-closed-outline" });
      return;
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.9 };
    const result = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return;
    setPreview(asset.uri);
    setUploading(true);
    try {
      await uploadAvatar(asset.uri, session.access_token);
      await refreshProfile();
      haptic.success();
      showToast("Profile photo updated", { icon: "checkmark-circle" });
    } catch (cause) {
      setPreview(null);
      showToast(errorMessage(cause), { icon: "alert-circle-outline" });
    } finally {
      setUploading(false);
    }
  };

  const remove = async () => {
    setPickerOpen(false);
    if (!(await confirmDialog({ title: "Remove your photo?", message: "Your initials will show instead.", confirmLabel: "Remove", destructive: true, icon: "trash-outline" }))) return;
    setUploading(true);
    try {
      await removeAvatar(session.access_token);
      setPreview(null);
      await refreshProfile();
      showToast("Photo removed");
    } catch (cause) {
      showToast(errorMessage(cause), { icon: "alert-circle-outline" });
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    const draft = { displayName, handle, bio };
    const problem = validateProfile(draft);
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      await saveProfile(session.user.id, draft);
      await refreshProfile();
      haptic.success();
      showToast("Your profile has been saved", { icon: "checkmark-circle" });
      router.back();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const avatar = preview ?? memberAvatarUrl(session, profile);

  return (
    <View style={styles.screen}>
      <DetailHeader title="Edit profile" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.lg, paddingBottom: insets.bottom + spacing.xxxl }]} keyboardShouldPersistTaps="handled">
          <View style={styles.photoBlock}>
            <Pressable onPress={() => setPickerOpen(true)} accessibilityRole="button" accessibilityLabel="Change profile photo" style={({ pressed }) => [pressed && styles.pressed]}>
              <Avatar name={memberName(session, profile)} uri={avatar} size={112} />
              <View style={styles.cameraBadge}>
                <Ionicons name={uploading ? "cloud-upload-outline" : "camera"} size={16} color={colors.white} />
              </View>
            </Pressable>
            <AppText variant="small" tone="accent" onPress={() => setPickerOpen(true)}>
              {uploading ? "Saving photo…" : "Change photo"}
            </AppText>
          </View>

          <View style={styles.card}>
            <TextField label="Name" value={displayName} onChangeText={setDisplayName} maxLength={60} autoComplete="name" textContentType="name" />
            <TextField label="Handle" hint="3–24 letters, numbers or underscores. Shown as @handle." value={handle} onChangeText={(v) => setHandle(v.toLowerCase().replace(/\s/g, ""))} autoCapitalize="none" autoCorrect={false} maxLength={24} />
            <TextField label="Bio" hint={`${bio.length}/280 · optional`} value={bio} onChangeText={setBio} maxLength={280} multiline />
            {error ? (
              <AppText variant="small" style={styles.error} accessibilityLiveRegion="polite">
                {error}
              </AppText>
            ) : null}
          </View>

          <Button label="Save changes" icon="checkmark" onPress={() => void save()} loading={saving} fullWidth />
        </ScrollView>
      </KeyboardAvoidingView>

      <Sheet visible={pickerOpen} onClose={() => setPickerOpen(false)} title="Profile photo">
        <View style={styles.sheetActions}>
          <Button label="Take a photo" icon="camera-outline" variant="secondary" onPress={() => void pick("camera")} fullWidth />
          <Button label="Choose from gallery" icon="images-outline" variant="secondary" onPress={() => void pick("library")} fullWidth />
          {profile?.avatar_key ? <Button label="Remove photo" icon="trash-outline" variant="ghost" onPress={() => void remove()} fullWidth /> : null}
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  photoBlock: { alignItems: "center", gap: spacing.sm },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  cameraBadge: { position: "absolute", right: 2, bottom: 2, width: 34, height: 34, borderRadius: 17, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center", borderWidth: 3, borderColor: colors.cloud, ...shadow.raised },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg, gap: spacing.md },
  error: { color: colors.danger },
  sheetActions: { gap: spacing.sm },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
