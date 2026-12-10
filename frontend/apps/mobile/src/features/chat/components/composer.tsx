import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { BackHandler, Keyboard, Pressable, StyleSheet, Switch, Text, TextInput, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import * as Location from "expo-location";
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "../../../components/ui/text";
import { Sheet } from "../../../components/ui/sheet";
import { Avatar } from "../../../components/ui/avatar";
import { TextField } from "../../../components/ui/text-field";
import { Button } from "../../../components/ui/button";
import { showToast } from "../../../components/ui/dialog";
import { colors, radius, spacing } from "../../../theme";
import { haptic } from "../../../lib/haptics";
import { publicMediaUrl } from "../../../lib/media";
import { MESSAGE_MAX, type ChatContent, type Member } from "../api";
import { fileCheck, preparePhoto, type UploadInput } from "../media";
import { firstUrl, mentionsEveryone } from "../format";
import { stickerFile, type Sticker } from "../stickers";
import { ExpressionPanel } from "./expression-sheet";
import { emojiShortcuts } from "../emoji-data";
import { useRecentEmoji } from "../recent-emoji";
import { fetchLinkPreview } from "../link-preview";
import { formatDuration } from "./message-parts";
import { readDraft, saveDraft } from "../drafts";

export type Outgoing = { content: ChatContent; upload?: UploadInput; mentions: string[] };

type Props = {
  disabledReason: string | null;
  replyLabel: string | null;
  editing: boolean;
  initialText?: string;
  members: Member[];
  myId: string;
  /** "@all" / "@everyone" may be used here. */
  allowEveryone?: boolean;
  /** Encrypted chats: the phone lists every member as mentioned (the server can't read "@all"). */
  expandEveryone?: boolean;
  allowPolls: boolean;
  onCancelContext: () => void;
  onSend: (outgoing: Outgoing) => void;
  onTyping: () => void;
  /** Keeps unsent text per chat (restored when you come back). */
  draftKey?: string;
  /** The keyboard is up: the bar sits right on top of it (no room left for the system bar). */
  keyboardOpen?: boolean;
};

/** A picked photo or video, shown before it goes: caption, original quality, Send or Cancel. */
type Staged = { uri: string; video: boolean; width: number; height: number; mime?: string | null; name?: string | null; size?: number | null; duration?: number | null };

/** Text, emoji (keyboard), attachments, voice notes, polls, mentions and link previews. */
export function Composer({ disabledReason, replyLabel, editing, initialText, members, myId, allowEveryone = false, expandEveryone = false, allowPolls, onCancelContext, onSend, onTyping, draftKey, keyboardOpen = false }: Props) {
  const insets = useSafeAreaInsets();
  const [text, setText] = useState(initialText ?? "");
  const [attachOpen, setAttachOpen] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [expressionsOpen, setExpressionsOpen] = useState(false);
  const [mentioned, setMentioned] = useState<Map<string, string>>(new Map());
  const [preview, setPreview] = useState<ChatContent["link"] | null>(null);
  const [previewOff, setPreviewOff] = useState<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const lastTyping = useRef(0);
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const recState = useAudioRecorderState(recorder, 120);
  const levels = useRef<number[]>([]);
  const [recording, setRecording] = useState(false);
  const [staged, setStaged] = useState<Staged | null>(null);
  const [original, setOriginal] = useState(false);
  const draftLoaded = useRef(false);
  const { height: windowHeight } = useWindowDimensions();
  const panelHeight = Math.round(Math.max(240, Math.min(340, windowHeight * 0.38)));

  // The emoji panel takes the keyboard's place: the keyboard coming up closes it,
  // and Android's back button closes it before leaving the chat.
  useEffect(() => {
    if (keyboardOpen) setExpressionsOpen(false);
  }, [keyboardOpen]);
  useEffect(() => {
    if (!expressionsOpen) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { setExpressionsOpen(false); return true; });
    return () => sub.remove();
  }, [expressionsOpen]);
  const toggleExpressions = () => {
    haptic.select();
    if (expressionsOpen) {
      setExpressionsOpen(false);
      input.current?.focus();
    } else {
      Keyboard.dismiss();
      setExpressionsOpen(true);
    }
  };
  const backspace = () => setText((current) => {
    if (!current) return current;
    const Segmenter = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
    const parts = Segmenter ? [...new Segmenter(undefined, { granularity: "grapheme" }).segment(current)].map((p) => p.segment) : Array.from(current);
    return parts.slice(0, -1).join("");
  });

  // The unsent text of this chat comes back when you return to it.
  useEffect(() => {
    draftLoaded.current = false;
    if (!draftKey) return;
    let live = true;
    void readDraft(draftKey).then((draft) => {
      if (!live) return;
      draftLoaded.current = true;
      if (draft) setText((current) => (current ? current : draft));
    }, () => { draftLoaded.current = true; });
    return () => { live = false; };
  }, [draftKey]);
  useEffect(() => {
    if (!draftKey || editing || !draftLoaded.current) return;
    saveDraft(draftKey, text);
  }, [text, draftKey, editing]);

  useEffect(() => { setText(initialText ?? ""); if (initialText !== undefined) input.current?.focus(); }, [initialText]);
  useEffect(() => {
    if (recording && typeof recState.metering === "number") levels.current.push(Math.max(0, Math.min(1, (recState.metering + 60) / 60)));
  }, [recState.durationMillis]); // eslint-disable-line react-hooks/exhaustive-deps

  // Link preview for the first link, fetched on this phone after a pause.
  const url = firstUrl(text);
  useEffect(() => {
    if (!url || url === previewOff || editing) { setPreview(null); return; }
    const timer = setTimeout(() => { void fetchLinkPreview(url).then((p) => setPreview(p)); }, 700);
    return () => clearTimeout(timer);
  }, [url, previewOff, editing]);

  const mentionQuery = /(?:^|\s)@([a-z0-9_]{0,24})$/i.exec(text)?.[1]?.toLowerCase() ?? null;
  const suggestions = useMemo(() => {
    if (mentionQuery === null) return [];
    return members.filter((m) => m.user_id !== myId && m.handle && (m.handle.startsWith(mentionQuery) || m.display_name.toLowerCase().includes(mentionQuery))).slice(0, 5);
  }, [mentionQuery, members, myId]);
  // ":word" offers matching emoji (":fire" → 🔥); picking one replaces the word.
  const emojiQuery = /(?:^|\s):([a-z0-9]{2,16})$/i.exec(text)?.[1] ?? null;
  const emojiMatches = useMemo(() => (emojiQuery ? emojiShortcuts(emojiQuery) : []), [emojiQuery]);
  // "@all" is offered first while typing "@", "@a", "@al"… (or "@ev…" for @everyone).
  const offerEveryone = allowEveryone && mentionQuery !== null && ("all".startsWith(mentionQuery) || "everyone".startsWith(mentionQuery));

  if (disabledReason) {
    return (
      <View style={[styles.blocked, { paddingBottom: insets.bottom + spacing.md }]}>
        <Ionicons name="lock-closed-outline" size={18} color={colors.inkMuted} />
        <AppText variant="small" tone="muted" style={styles.flex}>{disabledReason}</AppText>
      </View>
    );
  }

  const change = (next: string) => {
    setText(next);
    if (Date.now() - lastTyping.current > 3000 && next.trim()) { lastTyping.current = Date.now(); onTyping(); }
  };

  const sendText = () => {
    const body = text.trim();
    if (!body) return;
    const picked = [...mentioned.entries()].filter(([, handle]) => body.includes(`@${handle}`)).map(([id]) => id);
    // @all mentions the whole chat: everyone is notified, even with the chat muted.
    const everyone = allowEveryone && expandEveryone && mentionsEveryone(body) ? members.filter((m) => m.user_id !== myId).map((m) => m.user_id) : [];
    const ids = [...new Set([...picked, ...everyone])];
    onSend({ content: { t: "text", body, ...(preview && !editing ? { link: preview } : {}) }, mentions: ids });
    setText("");
    setMentioned(new Map());
    setPreview(null);
    setPreviewOff(null);
  };

  const pickMedia = async (camera: boolean) => {
    setAttachOpen(false);
    const permission = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) { showToast(camera ? "Allow camera access in Settings to take photos." : "Allow photo access in Settings to send photos."); return; }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images", "videos"], quality: 1, videoMaxDuration: 180, allowsMultipleSelection: false };
    const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return;
    if (asset.type === "video") {
      const problem = fileCheck(asset.fileName ?? undefined, asset.fileSize);
      if (problem) { showToast(problem); return; }
    }
    // Shown first: nothing is sent until you tap Send.
    setOriginal(false);
    setStaged({ uri: asset.uri, video: asset.type === "video", width: asset.width, height: asset.height, mime: asset.mimeType, name: asset.fileName, size: asset.fileSize, duration: asset.duration });
  };

  const sendStaged = async () => {
    const item = staged;
    if (!item) return;
    setStaged(null);
    const caption = text.trim() || undefined;
    if (item.video) {
      onSend({ content: { t: "video", body: caption }, upload: { uri: item.uri, mime: item.mime ?? "video/mp4", width: item.width, height: item.height, duration: item.duration ? item.duration / 1000 : undefined }, mentions: [] });
    } else if (original) {
      // Original quality: the photo as taken (bigger, slower to send). Still checked against the size limit.
      const problem = fileCheck(item.name ?? undefined, item.size);
      if (problem) { showToast(problem); return; }
      onSend({ content: { t: "image", body: caption }, upload: { uri: item.uri, mime: item.mime ?? "image/jpeg", width: item.width, height: item.height, name: item.name ?? undefined }, mentions: [] });
    } else {
      const photo = await preparePhoto(item.uri, item.width, item.height);
      onSend({ content: { t: "image", body: caption }, upload: { uri: photo.uri, mime: "image/jpeg", width: photo.width, height: photo.height }, mentions: [] });
    }
    setText("");
  };

  const sendSticker = (sticker: Sticker) => {
    setExpressionsOpen(false);
    onSend({
      content: { t: "sticker", sticker: { video: sticker.video, animated: sticker.animated } },
      upload: { uri: stickerFile(sticker).uri, mime: sticker.mime, name: sticker.file, width: sticker.w, height: sticker.h },
      mentions: [],
    });
  };

  const pickDocument = async () => {
    setAttachOpen(false);
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return;
    const problem = fileCheck(asset.name, asset.size ?? null);
    if (problem) { showToast(problem); return; }
    onSend({ content: { t: "document" }, upload: { uri: asset.uri, mime: asset.mimeType ?? "application/octet-stream", name: asset.name.slice(0, 120) }, mentions: [] });
  };

  const shareLocation = async () => {
    setAttachOpen(false);
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) { showToast("Allow location access to share where you are."); return; }
    try {
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const places = await Location.reverseGeocodeAsync(position.coords).catch(() => []);
      const place = places[0];
      const label = place ? [place.name, place.street, place.city ?? place.subregion].filter(Boolean).join(", ") : undefined;
      onSend({ content: { t: "location", location: { lat: position.coords.latitude, lng: position.coords.longitude, label } }, mentions: [] });
    } catch {
      showToast("Your location isn't available right now. Try again outside or with GPS on.");
    }
  };

  const startRecording = async () => {
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) { showToast("Allow microphone access in Settings to record voice messages."); return; }
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      levels.current = [];
      setRecording(true);
      haptic.tap();
    } catch {
      showToast("Recording couldn't start. Close other apps using the microphone and try again.");
    }
  };

  const stopRecording = async (send: boolean) => {
    if (!recording) return;
    setRecording(false);
    const duration = (recState.durationMillis ?? 0) / 1000;
    try { await recorder.stop(); } catch { /* already stopped */ }
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    if (!send || !recorder.uri || duration < 0.8) { if (send) showToast("Hold a little longer to record."); return; }
    const raw = levels.current;
    const waveform = Array.from({ length: 32 }, (_, i) => Number((raw[Math.floor((i / 32) * raw.length)] ?? 0.3).toFixed(2)));
    onSend({ content: { t: "voice" }, upload: { uri: recorder.uri, mime: "audio/mp4", duration, waveform, name: "voice.m4a" }, mentions: [] });
  };

  return (
    <View style={[styles.wrap, { paddingBottom: (keyboardOpen ? 0 : insets.bottom) + spacing.sm }]}>
      {emojiMatches.length ? (
        <View style={styles.emojiRow} accessibilityRole="list" accessibilityLabel="Emoji suggestions">
          {emojiMatches.map((e) => (
            <Pressable
              key={e}
              onPress={() => {
                setText(text.replace(/:([a-z0-9]{2,16})$/i, `${e} `));
                useRecentEmoji.getState().use(e);
              }}
              style={({ pressed }) => [styles.emojiPick, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Insert ${e}`}
            >
              <Text style={styles.emojiPickText}>{e}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {suggestions.length || offerEveryone ? (
        <View style={styles.suggestions} accessibilityRole="list">
          {offerEveryone ? (
            <Pressable
              onPress={() => setText(text.replace(/@([a-z0-9_]{0,24})$/i, "@all "))}
              style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Mention everyone in this chat"
            >
              <View style={styles.everyoneIcon}><Ionicons name="people" size={16} color={colors.white} /></View>
              <AppText variant="small" style={styles.flex} numberOfLines={1}>Everyone in this chat</AppText>
              <AppText variant="caption">@all</AppText>
            </Pressable>
          ) : null}
          {suggestions.map((m) => (
            <Pressable
              key={m.user_id}
              onPress={() => {
                setText(text.replace(/@([a-z0-9_]{0,24})$/i, `@${m.handle} `));
                setMentioned(new Map(mentioned).set(m.user_id, m.handle!));
              }}
              style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Mention ${m.display_name}`}
            >
              <Avatar name={m.display_name} uri={publicMediaUrl(m.avatar_key)} size={28} />
              <AppText variant="small" style={styles.flex} numberOfLines={1}>{m.display_name}</AppText>
              <AppText variant="caption">@{m.handle}</AppText>
            </Pressable>
          ))}
        </View>
      ) : null}
      {replyLabel || editing ? (
        <View style={styles.context}>
          <Ionicons name={editing ? "create-outline" : "arrow-undo-outline"} size={16} color={colors.royalSteel} />
          <AppText variant="caption" numberOfLines={1} style={styles.flex}>{editing ? "Editing your message" : replyLabel}</AppText>
          <Pressable onPress={() => { onCancelContext(); if (editing) setText(""); }} hitSlop={10} accessibilityRole="button" accessibilityLabel="Cancel"><Ionicons name="close" size={18} color={colors.inkMuted} /></Pressable>
        </View>
      ) : null}
      {preview ? (
        <View style={styles.context}>
          <Ionicons name="link-outline" size={16} color={colors.royalSteel} />
          <AppText variant="caption" numberOfLines={1} style={styles.flex}>{preview.title}</AppText>
          <Pressable onPress={() => setPreviewOff(url)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Remove link preview"><Ionicons name="close" size={18} color={colors.inkMuted} /></Pressable>
        </View>
      ) : null}
      {recording ? (
        <View style={styles.row}>
          <Pressable onPress={() => void stopRecording(false)} style={styles.round} accessibilityRole="button" accessibilityLabel="Cancel recording"><Ionicons name="trash-outline" size={22} color={colors.danger} /></Pressable>
          <View style={[styles.input, styles.recordingBox]}>
            <View style={styles.recDot} />
            <AppText variant="small" style={styles.flex}>Recording {formatDuration((recState.durationMillis ?? 0) / 1000)}</AppText>
          </View>
          <Pressable onPress={() => void stopRecording(true)} style={styles.send} accessibilityRole="button" accessibilityLabel="Send voice message"><Ionicons name="send" size={20} color={colors.white} /></Pressable>
        </View>
      ) : (
        <View style={styles.row}>
          {!editing ? (
            <Pressable onPress={() => setAttachOpen(true)} style={styles.round} accessibilityRole="button" accessibilityLabel="Attach"><Ionicons name="add" size={26} color={colors.royalSteel} /></Pressable>
          ) : null}
          <View style={styles.inputWrap}>
          <TextInput
            ref={input}
            value={text}
            onChangeText={change}
            placeholder="Message"
            placeholderTextColor={colors.inkMuted}
            multiline
            maxLength={MESSAGE_MAX}
            style={[styles.input, styles.inputInWrap, !editing && styles.inputWithButton]}
            onFocus={() => setExpressionsOpen(false)}
            accessibilityLabel="Message"
          />
          {!editing ? (
            <Pressable onPress={toggleExpressions} hitSlop={6} style={styles.smiley} accessibilityRole="button" accessibilityLabel={expressionsOpen ? "Show keyboard" : "Emoji and stickers"}>
              <Ionicons name={expressionsOpen ? "keypad-outline" : "happy-outline"} size={24} color={expressionsOpen ? colors.royalSteel : colors.inkMuted} />
            </Pressable>
          ) : null}
          </View>
          {text.trim() || editing ? (
            <Pressable onPress={sendText} disabled={!text.trim()} style={[styles.send, !text.trim() && styles.off]} accessibilityRole="button" accessibilityLabel={editing ? "Save edit" : "Send"}>
              <Ionicons name={editing ? "checkmark" : "send"} size={20} color={colors.white} />
            </Pressable>
          ) : (
            <Pressable onPress={() => void startRecording()} style={styles.send} accessibilityRole="button" accessibilityLabel="Record a voice message" accessibilityHint="Tap to start, then tap send">
              <Ionicons name="mic" size={22} color={colors.white} />
            </Pressable>
          )}
        </View>
      )}
      {/* Close to the limit: how many characters are left. */}
      {!recording && MESSAGE_MAX - text.length <= 300 ? (
        <AppText variant="caption" tone={MESSAGE_MAX - text.length <= 50 ? "danger" : "muted"} style={styles.counter} accessibilityLiveRegion="polite">
          {MESSAGE_MAX - text.length} characters left
        </AppText>
      ) : null}
      {expressionsOpen && !recording && !editing ? (
        <ExpressionPanel
          height={panelHeight}
          onEmoji={(emoji) => setText((current) => (current + emoji).slice(0, MESSAGE_MAX))}
          onBackspace={backspace}
          onSticker={sendSticker}
        />
      ) : null}

      <Sheet visible={attachOpen} onClose={() => setAttachOpen(false)} title="Send">
        <View style={styles.grid}>
          <AttachTile icon="images" label="Photo or video" onPress={() => void pickMedia(false)} />
          <AttachTile icon="camera" label="Camera" onPress={() => void pickMedia(true)} />
          <AttachTile icon="document-text" label="Document" onPress={() => void pickDocument()} />
          <AttachTile icon="location" label="Location" onPress={() => void shareLocation()} />
          {allowPolls ? <AttachTile icon="stats-chart" label="Poll" onPress={() => { setAttachOpen(false); setPollOpen(true); }} /> : null}
        </View>
      </Sheet>
      <Sheet
        visible={Boolean(staged)}
        onClose={() => setStaged(null)}
        title={staged?.video ? "Send video" : "Send photo"}
        scroll
        footer={staged ? (
          <View style={styles.stageButtons}>
            <Button label="Cancel" variant="secondary" onPress={() => setStaged(null)} style={styles.flex} />
            <Button label="Send" icon="send" onPress={() => void sendStaged()} style={styles.flex} />
          </View>
        ) : null}
      >
        {staged ? (
          <View style={styles.stage}>
            <Image source={{ uri: staged.uri }} style={[styles.stageImage, { aspectRatio: staged.width && staged.height ? Math.max(0.6, Math.min(1.8, staged.width / staged.height)) : 1 }]} contentFit="contain" accessibilityLabel={staged.video ? "Video to send" : "Photo to send"} />
            {staged.video && staged.duration ? <AppText variant="caption" style={styles.center}>Video · {formatDuration(staged.duration / 1000)}</AppText> : null}
            <TextField label="Caption (optional)" value={text} onChangeText={change} maxLength={MESSAGE_MAX} />
            {!staged.video ? (
              <View style={styles.toggle}>
                <View style={styles.flex}>
                  <AppText variant="body">Original quality</AppText>
                  <AppText variant="caption">{original ? "Sent as taken — bigger and slower on mobile data" : "Made smaller to send faster and save data"}</AppText>
                </View>
                <Switch value={original} onValueChange={(v) => { haptic.select(); setOriginal(v); }} accessibilityLabel="Original quality" trackColor={{ true: colors.cobalt, false: colors.hairline }} thumbColor={colors.white} />
              </View>
            ) : null}
          </View>
        ) : null}
      </Sheet>
      <PollSheet visible={pollOpen} onClose={() => setPollOpen(false)} onCreate={(poll) => { setPollOpen(false); onSend({ content: { t: "poll", poll }, mentions: [] }); }} />
    </View>
  );
}

function AttachTile({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.tile, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label}>
      <View style={styles.tileIcon}><Ionicons name={icon} size={26} color={colors.white} /></View>
      <AppText variant="caption" style={styles.center}>{label}</AppText>
    </Pressable>
  );
}

function PollSheet({ visible, onClose, onCreate }: { visible: boolean; onClose: () => void; onCreate: (poll: NonNullable<ChatContent["poll"]>) => void }) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [multi, setMulti] = useState(false);
  useEffect(() => { if (visible) { setQuestion(""); setOptions(["", ""]); setMulti(false); } }, [visible]);
  const clean = options.map((o) => o.trim()).filter(Boolean);
  const valid = question.trim().length > 0 && clean.length >= 2;
  return (
    <Sheet visible={visible} onClose={onClose} title="New poll" scroll footer={<Button label="Send poll" disabled={!valid} onPress={() => onCreate({ question: question.trim(), options: clean, multi })} fullWidth />}>
      <View style={styles.pollForm}>
        <TextField label="Question" value={question} onChangeText={setQuestion} maxLength={300} />
        {options.map((option, index) => (
          <TextField key={index} label={`Option ${index + 1}`} value={option} maxLength={100} onChangeText={(value) => setOptions(options.map((o, i) => (i === index ? value : o)))} />
        ))}
        {options.length < 12 ? <Button variant="ghost" icon="add" label="Add option" onPress={() => setOptions([...options, ""])} /> : null}
        <Pressable onPress={() => setMulti(!multi)} style={styles.toggle} accessibilityRole="switch" accessibilityState={{ checked: multi }}>
          <Ionicons name={multi ? "checkbox" : "square-outline"} size={22} color={colors.royalSteel} />
          <AppText variant="body">Allow more than one answer</AppText>
        </Pressable>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stage: { gap: spacing.md, paddingBottom: spacing.md },
  stageImage: { width: "100%", maxHeight: 360, borderRadius: radius.md, backgroundColor: colors.cloud },
  stageButtons: { flexDirection: "row", gap: spacing.sm },
  center: { textAlign: "center" },
  pressed: { opacity: 0.75 },
  wrap: { backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.hairline, paddingHorizontal: spacing.sm, paddingTop: spacing.sm, gap: spacing.xs },
  row: { flexDirection: "row", alignItems: "flex-end", gap: spacing.xs },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  inputWrap: { flex: 1, justifyContent: "flex-end" },
  counter: { textAlign: "right", paddingHorizontal: spacing.md },
  emojiRow: { flexDirection: "row", flexWrap: "wrap", backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.hairline, paddingHorizontal: spacing.xs },
  emojiPick: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.sm },
  emojiPickText: { fontSize: 26 },
  inputInWrap: { flex: 0, flexGrow: 0, alignSelf: "stretch" },
  inputWithButton: { paddingRight: 44 },
  smiley: { position: "absolute", right: 6, bottom: 4, width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  everyoneIcon: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  input: { flex: 1, minHeight: 44, maxHeight: 140, borderRadius: 22, backgroundColor: colors.cloud, paddingHorizontal: spacing.md, paddingTop: 11, paddingBottom: 11, fontSize: 16, color: colors.ink },
  recordingBox: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.dangerFill },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  off: { opacity: 0.45 },
  context: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: 6, backgroundColor: colors.cloud, borderRadius: radius.sm },
  blocked: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.hairline },
  suggestions: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.hairline },
  suggestion: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, minHeight: 44 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md, paddingVertical: spacing.md },
  tile: { width: 84, alignItems: "center", gap: 6, paddingVertical: spacing.xs },
  tileIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  pollForm: { gap: spacing.sm, paddingBottom: spacing.md },
  toggle: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 },
});
