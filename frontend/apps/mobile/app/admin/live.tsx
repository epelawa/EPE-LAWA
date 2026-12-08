/**
 * Admin mode → Live studio. Go live from this phone's BACK camera (the front camera
 * is never used), straight to Cloudflare over WebRTC: prepare, check the picture,
 * Go live (optionally with a push alert), Pause, End, then upload the recording for
 * "Watch again". Also runs the breaking-news ticker.
 *
 * The camera and WebRTC run in a WebView page (features/admin/live/studio-page.ts);
 * this screen holds the session and calls the website's admin API for every step.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type Ref } from "react";
import { AppState, PermissionsAndroid, Platform, StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent, type WebViewProps } from "react-native-webview";
import { useNavigation, usePreventRemove } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { TextField } from "../../src/components/ui/text-field";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { adminAction, adminErrorText, type ActionResult } from "../../src/features/admin/api";
import { STUDIO_BASE_URL, commandScript, parseStudioEvent, studioHtml, type StudioCommand, type StudioEvent, type StudioQuality } from "../../src/features/admin/live/studio-page";
import { clock, formatBytes, linkText, nearCutOff } from "../../src/features/admin/live/studio-core";
import { Actions, AdminGate, AdminScreen, Banner, Card, Failed, Loading, Meta, Pill, Section, Segmented, ToggleRow, adminStyles, type Tone } from "../../src/features/admin/ui";

type Broadcast = { id: string; title: string; summary: string | null; status: "ready" | "live" | "paused"; iframe: string | null; maxMinutes: number; record: boolean; likes: number; startedAt: string | null };
type TickerLine = { id: string; text: string; url: string | null; tone: string; expiresAt: string | null };
type LiveState = ActionResult & { configured: boolean; broadcast: Broadcast | null; ticker: TickerLine[] };
type Link = Extract<StudioEvent, { type: "link" }>["state"];
type Pending = { broadcastId: string; title: string; parts: number[] };

const STATE_KEY = ["admin", "live-state"] as const;

/** The WebView forwards a ref with injectJavaScript at runtime; its 14.x types omit it. */
type WebHandle = { injectJavaScript: (script: string) => void };
const StudioWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebHandle> }>;

export default function AdminLive() {
  return (
    <AdminGate capability="admin.access">
      <Studio />
    </AdminGate>
  );
}

function Studio() {
  const navigation = useNavigation();
  const web = useRef<WebHandle | null>(null);
  const state = useQuery({ queryKey: STATE_KEY, queryFn: () => adminAction<LiveState>("live.state"), refetchInterval: 20_000, staleTime: 5_000 });
  const broadcast = state.data?.ok ? state.data.broadcast : null;
  const status = broadcast?.status ?? null;
  const onAir = status === "live" || status === "paused";

  const [pageReady, setPageReady] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [starting, setStarting] = useState(false);
  const [link, setLink] = useState<Link>("idle");
  const [kbps, setKbps] = useState<number | null>(null);
  const [recBytes, setRecBytes] = useState(0);
  const [micOn, setMicOn] = useState(true);
  const [quality, setQuality] = useState<StudioQuality>("standard");
  const [alert, setAlert] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [pending, setPending] = useState<Pending | null>(null);
  const [upload, setUpload] = useState<{ part: number; of: number; fraction: number } | null>(null);
  const uploadedParts = useRef(0);
  const waiters = useRef(new Map<number, { resolve: () => void; reject: (error: Error) => void }>());
  const recordedWaiter = useRef<((parts: number[]) => void) | null>(null);
  const autoEnding = useRef(false);
  // The show whose camera page is open. Kept after the show disappears (for example ended
  // on another device) until its recording has been taken off the page.
  const [holder, setHolder] = useState<{ id: string; title: string } | null>(null);
  const rescuing = useRef(false);

  const send = useCallback((command: StudioCommand) => {
    web.current?.injectJavaScript(commandScript(command));
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  // The screen stays on while the camera runs (a sleeping phone stops the broadcast).
  useEffect(() => {
    if (cameraOn) void activateKeepAwakeAsync("admin-live").catch(() => undefined);
    else void deactivateKeepAwake("admin-live").catch(() => undefined);
    return () => {
      void deactivateKeepAwake("admin-live").catch(() => undefined);
    };
  }, [cameraOn]);

  // Leaving the studio mid-show needs a second thought: the camera stops with the screen.
  usePreventRemove(cameraOn || pending !== null || upload !== null, ({ data }) => {
    void confirmDialog({
        title: onAir ? "Leave the studio?" : "Leave and stop the camera?",
        message: onAir ? "The camera stops and viewers see the broadcast freeze. Come back to continue, or press End first." : pending ? "The recording kept on this phone will be lost." : "The camera stops.",
        confirmLabel: "Leave",
        destructive: true,
        icon: "exit-outline",
      }).then((ok) => {
        if (ok) navigation.dispatch(data.action);
      });
  });

  // Android pauses the camera in the background: say so when the presenter comes back.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active" && cameraOn && onAir) setNotice({ tone: "warning", text: "Keep the app open while you are live: switching apps pauses the camera." });
    });
    return () => sub.remove();
  }, [cameraOn, onAir]);

  const refresh = useCallback(async () => {
    await state.refetch();
  }, [state]);

  async function act(label: string, action: string, body: Record<string, unknown>): Promise<ActionResult | null> {
    setBusy(label);
    setNotice(null);
    try {
      const result = await adminAction(action, body);
      setNotice({ tone: result.ok ? "success" : "danger", text: result.message ?? (result.ok ? "Done." : "That did not work.") });
      if (result.ok) haptic.success();
      else haptic.warning();
      await state.refetch();
      return result;
    } catch (error) {
      setNotice({ tone: "danger", text: adminErrorText(error) });
      haptic.warning();
      return null;
    } finally {
      setBusy(null);
    }
  }

  function onMessage(event: WebViewMessageEvent) {
    const message = parseStudioEvent(event.nativeEvent.data);
    if (!message) return;
    switch (message.type) {
      case "ready": setPageReady(true); break;
      case "camera":
        setCameraOn(message.on);
        setStarting(false);
        if (message.error) setNotice({ tone: "danger", text: message.error });
        if (message.on && broadcast) void connect(broadcast.id);
        // Camera restarted during a show: match its pause state, and carry on recording if it keeps one.
        if (message.on && status === "paused") send({ type: "pause" });
        if (message.on && broadcast?.record && (status === "live" || status === "paused")) send({ type: "record", on: true, fresh: false });
        if (message.on && broadcast) setHolder({ id: broadcast.id, title: broadcast.title });
        // Camera off with nothing recorded for this show: nothing left to protect.
        if (!message.on && !(broadcast?.record && onAir)) setHolder(null);
        break;
      case "link":
        setLink(message.state);
        if (typeof message.kbps === "number") setKbps(message.kbps);
        if (message.state !== "connected") setKbps(null);
        break;
      case "recording": setRecBytes(message.bytes); break;
      case "recorded": recordedWaiter.current?.(message.parts); recordedWaiter.current = null; break;
      case "upload-progress": setUpload((u) => (u ? { ...u, fraction: message.fraction } : u)); break;
      case "uploaded": waiters.current.get(message.index)?.resolve(); waiters.current.delete(message.index); break;
      case "upload-failed": waiters.current.get(message.index)?.reject(new Error(message.message)); waiters.current.delete(message.index); break;
    }
  }

  async function connect(id: string) {
    try {
      const whip = await adminAction<ActionResult & { url?: string }>("live.whip", { id });
      if (!whip.ok || typeof whip.url !== "string") {
        setNotice({ tone: "danger", text: whip.message ?? "Cloudflare did not give a camera address. Try again." });
        setLink("failed");
        return;
      }
      send({ type: "connect", url: whip.url });
    } catch (error) {
      setNotice({ tone: "danger", text: adminErrorText(error) });
      setLink("failed");
    }
  }

  async function startCamera() {
    if (!broadcast) return;
    setNotice(null);
    if (Platform.OS === "android") {
      const result = await PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.CAMERA, PermissionsAndroid.PERMISSIONS.RECORD_AUDIO]);
      const granted = result[PermissionsAndroid.PERMISSIONS.CAMERA] === PermissionsAndroid.RESULTS.GRANTED && result[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] === PermissionsAndroid.RESULTS.GRANTED;
      if (!granted) {
        setNotice({ tone: "danger", text: "EPE LAWA needs the camera and microphone to go live. Allow both in your phone's settings → Apps → EPE LAWA → Permissions." });
        return;
      }
    }
    setStarting(true);
    send({ type: "start", quality });
  }

  async function goLive() {
    if (!broadcast) return;
    const resuming = status === "paused";
    const result = await act(resuming ? "resume" : "live", "live.go", { id: broadcast.id, alert: alert && !resuming });
    if (!result?.ok) return;
    if (resuming) send({ type: "resume" });
    else if (broadcast.record) {
      setRecBytes(0);
      send({ type: "record", on: true, fresh: true });
    }
  }

  async function pause() {
    if (!broadcast) return;
    const result = await act("pause", "live.pause", { id: broadcast.id });
    // Black picture and silence while paused, so nothing private goes out.
    if (result?.ok) send({ type: "pause" });
  }

  const end = useCallback(async (auto = false) => {
    if (!broadcast) return;
    if (!auto) {
      const ok = await confirmDialog({ title: "End the broadcast?", message: broadcast.record ? "Viewers see that it has ended. The recording stays on this phone until you upload it." : "Viewers see that it has ended. No recording is kept.", confirmLabel: "End broadcast", destructive: true, icon: "stop-circle-outline" });
      if (!ok) return;
    }
    const recorded = new Promise<number[]>((resolve) => {
      recordedWaiter.current = resolve;
      setTimeout(() => resolve([]), 8_000);
    });
    send({ type: "stop" });
    send({ type: "finish-recording" });
    const id = broadcast.id;
    const title = broadcast.title;
    // Keep the recording (and the page holding it) before the broadcast disappears from the screen.
    const parts = (await recorded).filter((bytes) => bytes > 0);
    if (parts.length) setPending({ broadcastId: id, title, parts });
    setHolder(null);
    await act("end", "live.end", { id });
  }, [broadcast, send]);

  // The show was ended or replaced elsewhere while this phone had its camera open:
  // stop the camera and keep whatever was recorded, so nothing is lost silently.
  useEffect(() => {
    if (!holder || rescuing.current || !state.data?.ok) return;
    if (broadcast?.id === holder.id) return;
    rescuing.current = true;
    const gone = holder;
    void (async () => {
      const recorded = new Promise<number[]>((resolve) => {
        recordedWaiter.current = resolve;
        setTimeout(() => resolve([]), 8_000);
      });
      send({ type: "stop" });
      send({ type: "finish-recording" });
      const parts = (await recorded).filter((bytes) => bytes > 0);
      if (parts.length) setPending({ broadcastId: gone.id, title: gone.title, parts });
      setNotice({ tone: "warning", text: parts.length ? "This show was ended on another device. Its recording is kept on this phone below." : "This show was ended on another device, so the camera was turned off." });
      setHolder(null);
      rescuing.current = false;
    })();
  }, [broadcast?.id, holder, send, state.data?.ok]);

  // Automatic cut-off: the camera stops at the limit, so minutes never run on.
  const elapsed = broadcast?.startedAt && onAir ? Math.max(0, (now - Date.parse(broadcast.startedAt)) / 1000) : 0;
  const limit = (broadcast?.maxMinutes ?? 90) * 60;
  useEffect(() => {
    if (status === "live" && cameraOn && elapsed > limit && !autoEnding.current) {
      autoEnding.current = true;
      void end(true).finally(() => { autoEnding.current = false; });
    }
  }, [status, cameraOn, elapsed > limit, end]);

  async function uploadRecording() {
    if (!pending || upload) return;
    const total = pending.parts.length;
    try {
      // A retry carries on from the first part that is not uploaded yet.
      for (let index = uploadedParts.current; index < total; index += 1) {
        setUpload({ part: index + 1, of: total, fraction: 0 });
        const start = await adminAction<ActionResult & { uploadUrl?: string; uid?: string }>("live.upload-start", { id: pending.broadcastId, bytes: pending.parts[index], part: index + 1, parts: total }, 30_000);
        if (!start.ok || !start.uploadUrl || !start.uid) throw new Error(start.message ?? "Cloudflare refused the upload.");
        try {
          await new Promise<void>((resolve, reject) => {
            waiters.current.set(index, { resolve, reject });
            send({ type: "upload", index, url: start.uploadUrl as string });
          });
        } catch (error) {
          await adminAction("live.upload-cancel", { uid: start.uid }).catch(() => undefined);
          throw error;
        }
        const finished = await adminAction("live.upload-finish", { id: pending.broadcastId, uid: start.uid });
        if (!finished.ok) throw new Error(finished.message ?? "The recording could not be finished.");
        uploadedParts.current = index + 1;
      }
      send({ type: "discard" });
      setPending(null);
      uploadedParts.current = 0;
      setNotice({ tone: "success", text: "Recording uploaded. Publish it as a replay under Recordings when it says Ready." });
      haptic.success();
    } catch (error) {
      setNotice({ tone: "danger", text: `Upload stopped: ${error instanceof Error ? error.message : "network problem"}. The recording is still on this phone — try again.` });
    } finally {
      setUpload(null);
    }
  }

  async function discardRecording() {
    const ok = await confirmDialog({ title: "Delete the recording?", message: "It is only on this phone. This cannot be undone.", confirmLabel: "Delete", destructive: true, icon: "trash-outline" });
    if (!ok) return;
    send({ type: "discard" });
    setPending(null);
    uploadedParts.current = 0;
  }

  const canGoLive = status === "ready" && cameraOn && link === "connected";
  const html = useMemo(() => studioHtml(), []);
  const linkLabel = linkText(link, kbps);

  if (state.isLoading) return <AdminScreen title="Live studio"><Loading /></AdminScreen>;
  // Only when there is nothing to show: a failed background refresh must never remove
  // the camera page, which holds the only copy of the recording.
  if (!state.data) return <AdminScreen title="Live studio"><Failed error={state.error} onRetry={() => void state.refetch()} /></AdminScreen>;

  return (
    <AdminScreen title="Live studio" subtitle="Back camera · straight to the website and the app" onRefresh={refresh}>
      {notice ? <Banner tone={notice.tone} text={notice.text} onClose={() => setNotice(null)} /> : null}
      {state.error ? <Banner tone="warning" text="Could not refresh just now. Your camera and recording are fine; it tries again by itself." /> : null}
      {!state.data.configured ? <Banner tone="warning" text="The video service is not set up yet, so going live is not possible. The owner can finish the setup on the website." /> : null}

      <View style={[styles.monitor, status === "live" && styles.monitorLive]}>
        {broadcast || pending || holder ? (
          <StudioWebView
            ref={web}
            source={{ html, baseUrl: STUDIO_BASE_URL }}
            originWhitelist={["https://epelawa.com"]}
            onShouldStartLoadWithRequest={(request: { url: string }) => request.url === STUDIO_BASE_URL || request.url.startsWith("about:") || request.url.startsWith("data:")}
            onMessage={onMessage}
            javaScriptEnabled
            mediaCapturePermissionGrantType="grantIfSameHostElseDeny"
            mediaPlaybackRequiresUserAction={false}
            allowsInlineMediaPlayback
            setSupportMultipleWindows={false}
            javaScriptCanOpenWindowsAutomatically={false}
            allowFileAccess={false}
            geolocationEnabled={false}
            cacheEnabled={false}
            scrollEnabled={false}
            overScrollMode="never"
            androidLayerType="hardware"
            style={styles.web}
            containerStyle={styles.web}
            onRenderProcessGone={() => { setCameraOn(false); setLink("idle"); setNotice({ tone: "danger", text: "The camera stopped unexpectedly. Press Start camera again." }); }}
          />
        ) : (
          <View style={styles.idle}>
            <AppText variant="title" tone="inverse">Studio is idle</AppText>
            <AppText variant="small" tone="inverseMuted" style={styles.centerText}>Prepare a broadcast below. Nothing goes out until you press Go live.</AppText>
          </View>
        )}
        <View style={styles.overlay} pointerEvents="none">
          {status ? <Pill label={status === "live" ? "● LIVE" : status === "paused" ? "❚❚ PAUSED" : "READY · OFF AIR"} tone={status === "live" ? "live" : status === "paused" ? "warning" : "neutral"} /> : null}
          {recBytes > 0 && onAir ? <Pill label={`● REC ${formatBytes(recBytes)}`} tone="danger" /> : null}
        </View>
        {onAir ? (
          <View style={styles.overlayBottom} pointerEvents="none">
            <Pill label={`${clock(elapsed)} / ${clock(limit)}`} tone={nearCutOff(elapsed, limit) ? "warning" : "neutral"} />
            <Pill label={`♥ ${broadcast?.likes ?? 0}`} tone="neutral" />
          </View>
        ) : null}
      </View>

      {broadcast ? (
        <Card>
          <AppText variant="title" numberOfLines={2}>{broadcast.title}</AppText>
          {linkLabel ? <Pill label={linkLabel} tone={link === "connected" ? "success" : link === "idle" ? "neutral" : link === "failed" ? "danger" : "warning"} /> : null}
          {!cameraOn ? (
            <>
              {!onAir ? (
                <Segmented<StudioQuality>
                  value={quality}
                  onChange={setQuality}
                  options={[{ value: "standard", label: "Standard 720p" }, { value: "saver", label: "Data saver 360p" }]}
                />
              ) : null}
              <Button label={starting ? "Starting the back camera…" : onAir ? "Restart the camera" : "Start camera"} icon="videocam" loading={starting} disabled={!pageReady || !state.data.configured} onPress={() => void startCamera()} fullWidth />
              <Meta>{onAir ? "Viewers are waiting: start the camera to continue the broadcast." : "The back camera opens. Check the picture here, then press Go live."}</Meta>
            </>
          ) : null}

          {status === "ready" ? (
            <>
              <ToggleRow label="Push alert “EPE LAWA is live”" note="Sent to everyone with news alerts on" value={alert} onChange={setAlert} />
              <Button label={busy === "live" ? "Going live…" : "Go live"} icon="radio" loading={busy === "live"} disabled={!canGoLive || busy !== null} onPress={() => void goLive()} fullWidth />
              {!canGoLive && cameraOn ? <Meta>Connecting your camera…</Meta> : null}
            </>
          ) : null}

          {status === "live" ? (
            <Actions>
              <Button label={busy === "pause" ? "Pausing…" : "Pause"} icon="pause" variant="secondary" loading={busy === "pause"} disabled={busy !== null} onPress={() => void pause()} style={styles.flex} />
              <Button label="End" icon="stop" variant="danger" disabled={busy !== null} loading={busy === "end"} onPress={() => void end()} style={styles.flex} />
            </Actions>
          ) : null}
          {status === "paused" ? (
            <Actions>
              <Button label={busy === "resume" ? "Resuming…" : "Resume"} icon="play" loading={busy === "resume"} disabled={busy !== null || !cameraOn || link !== "connected"} onPress={() => void goLive()} style={styles.flex} />
              <Button label="End" icon="stop" variant="danger" disabled={busy !== null} loading={busy === "end"} onPress={() => void end()} style={styles.flex} />
            </Actions>
          ) : null}

          {cameraOn ? (
            <Actions>
              <Button label={micOn ? "Mute microphone" : "Unmute microphone"} icon={micOn ? "mic" : "mic-off"} size="sm" variant="secondary" onPress={() => { const next = !micOn; setMicOn(next); send({ type: "mic", on: next }); }} />
              {link === "failed" && broadcast ? <Button label="Reconnect" icon="refresh" size="sm" variant="secondary" onPress={() => void connect(broadcast.id)} /> : null}
              {!onAir ? <Button label="Stop camera" icon="close" size="sm" variant="ghost" onPress={() => send({ type: "stop" })} /> : null}
            </Actions>
          ) : null}

          {status === "ready" && !cameraOn ? (
            <Button
              label="Discard this broadcast"
              variant="ghost"
              size="sm"
              disabled={busy !== null}
              onPress={() => void confirmDialog({ title: "Discard the prepared broadcast?", message: "Nothing has gone out to viewers.", confirmLabel: "Discard", destructive: true, icon: "trash-outline" }).then((ok) => { if (ok) void act("discard", "live.discard", { id: broadcast.id }); })}
            />
          ) : null}
          <Meta>Tips: hold the phone sideways, keep the app open (switching apps pauses the camera) and use Wi-Fi when you can.</Meta>
        </Card>
      ) : null}

      {pending ? (
        <Section title="Recording on this phone" note={`“${pending.title}” · ${pending.parts.length} part${pending.parts.length === 1 ? "" : "s"} · ${formatBytes(pending.parts.reduce((n, b) => n + b, 0))}`}>
          <Card tone="warning">
            <AppText variant="small" tone="muted">Upload it so it can be published for “Watch again”. It stays only on this phone until then.</AppText>
            {upload ? (
              <View style={adminStyles.gap}>
                <AppText variant="small">Uploading part {upload.part} of {upload.of} · {Math.round(upload.fraction * 100)}%</AppText>
                <View style={styles.progress}><View style={[styles.progressFill, { width: `${Math.round(upload.fraction * 100)}%` }]} /></View>
              </View>
            ) : (
              <Actions>
                <Button label="Upload recording" icon="cloud-upload-outline" onPress={() => void uploadRecording()} />
                <Button label="Delete" variant="ghost" onPress={() => void discardRecording()} />
              </Actions>
            )}
          </Card>
        </Section>
      ) : null}

      {!broadcast && pending ? <Banner tone="info" text="Upload or delete the recording above before you prepare a new show." /> : null}
      {!broadcast && !pending ? <PrepareForm configured={state.data.configured} onCreate={(body) => act("create", "live.create", body)} busy={busy === "create"} /> : null}

      <TickerSection lines={state.data.ticker} act={act} busy={busy} />
    </AdminScreen>
  );
}

function PrepareForm({ configured, onCreate, busy }: { configured: boolean; onCreate: (body: Record<string, unknown>) => Promise<ActionResult | null>; busy: boolean }) {
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [minutes, setMinutes] = useState("90");
  const [record, setRecord] = useState(true);
  const minutesNumber = Number(minutes);
  const valid = title.trim().length >= 3 && Number.isInteger(minutesNumber) && minutesNumber >= 5 && minutesNumber <= 360;
  return (
    <Section title="Prepare a broadcast" note="Nothing goes out or is billed until you press Go live.">
      <Card>
        <TextField label="Title" value={title} onChangeText={setTitle} placeholder="Live: Ojude Oba procession" maxLength={140} />
        <TextField label="What viewers will see (optional)" value={summary} onChangeText={setSummary} multiline maxLength={600} />
        <TextField label="Automatic cut-off (minutes)" hint="Between 5 and 360. The broadcast ends by itself after this." value={minutes} onChangeText={(v) => setMinutes(v.replace(/[^0-9]/g, ""))} keyboardType="number-pad" maxLength={3} />
        <ToggleRow label="Keep a recording" note="For “Watch again”, kept 30 days" value={record} onChange={setRecord} />
        <Button label="Prepare broadcast" icon="checkmark-circle-outline" loading={busy} disabled={!valid || !configured} onPress={() => void onCreate({ title: title.trim(), summary: summary.trim(), maxMinutes: minutesNumber, record }).then((r) => { if (r?.ok) { setTitle(""); setSummary(""); } })} fullWidth />
      </Card>
    </Section>
  );
}

function TickerSection({ lines, act, busy }: { lines: TickerLine[]; act: (label: string, action: string, body: Record<string, unknown>) => Promise<ActionResult | null>; busy: string | null }) {
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [tone, setTone] = useState<"breaking" | "update" | "live">("breaking");
  const [hours, setHours] = useState<"1" | "6" | "24" | "0">("6");
  return (
    <Section title="Breaking ticker" note="Scrolls across the website and the app's home screen." count={lines.length}>
      <Card>
        <TextField label="Headline" value={text} onChangeText={setText} placeholder="BREAKING: Road closed at Ita Opo market" maxLength={200} />
        <TextField label="Link (optional)" value={url} onChangeText={setUrl} placeholder="/news/your-story" autoCapitalize="none" maxLength={300} />
        <Segmented value={tone} onChange={setTone} options={[{ value: "breaking", label: "Breaking" }, { value: "update", label: "Update" }, { value: "live", label: "Live" }]} />
        <Segmented value={hours} onChange={setHours} options={[{ value: "1", label: "1 h" }, { value: "6", label: "6 h" }, { value: "24", label: "24 h" }, { value: "0", label: "Until removed" }]} />
        <Button label="Publish to ticker" icon="flash-outline" loading={busy === "ticker"} disabled={text.trim().length < 3 || busy !== null} onPress={() => void act("ticker", "live.ticker-add", { text: text.trim(), url: url.trim(), tone, hours }).then((r) => { if (r?.ok) { setText(""); setUrl(""); } })} fullWidth />
      </Card>
      {lines.map((line) => (
        <Card key={line.id} tone={line.tone === "breaking" ? "danger" : line.tone === "live" ? "warning" : "info"}>
          <View style={adminStyles.row}>
            <Pill label={line.tone} tone={line.tone === "breaking" ? "danger" : line.tone === "live" ? "warning" : "info"} />
            {line.expiresAt ? <Meta>until {new Date(line.expiresAt).toLocaleString("en-GB", { timeZone: "Africa/Lagos", dateStyle: "short", timeStyle: "short" })}</Meta> : null}
          </View>
          <AppText variant="body">{line.text}</AppText>
          <Actions><Button label="Remove" size="sm" variant="secondary" disabled={busy !== null} onPress={() => void act("ticker", "live.ticker-clear", { id: line.id })} /></Actions>
        </Card>
      ))}
      {lines.length > 1 ? <Button label="Clear the whole ticker" variant="ghost" disabled={busy !== null} onPress={() => void act("ticker", "live.ticker-clear", { all: true }).then(() => showToast("Ticker cleared"))} /> : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  monitor: { aspectRatio: 16 / 9, borderRadius: radius.card, overflow: "hidden", backgroundColor: colors.midnight, borderWidth: 3, borderColor: colors.midnight },
  monitorLive: { borderColor: colors.live },
  web: { flex: 1, backgroundColor: colors.midnight },
  idle: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.sm, padding: spacing.lg },
  centerText: { textAlign: "center" },
  overlay: { position: "absolute", top: spacing.sm, left: spacing.sm, right: spacing.sm, flexDirection: "row", gap: spacing.sm },
  overlayBottom: { position: "absolute", bottom: spacing.sm, left: spacing.sm, right: spacing.sm, flexDirection: "row", gap: spacing.sm },
  progress: { height: 8, borderRadius: 4, backgroundColor: colors.mist, overflow: "hidden" },
  progressFill: { height: 8, backgroundColor: colors.badgeFill },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
