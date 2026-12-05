"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { cameraWhip, cancelCameraUpload, endBroadcast, finishCameraUploadAction, goLive, pauseBroadcast, startCameraUpload } from "./actions";
import { useLiveNotice } from "./live-ui";
import {
  cameraError, clock, fileExtension, formatBytes, openMedia, QUALITY, sentBytes, startRecorder, tusUpload, whipPublish,
  type Facing, type Quality, type RecordingPart, type WhipSession,
} from "./studio-media";
import WhepPlayer from "../../../../main/components/whep-player";
import { whepUrlFromIframe } from "../../../../main/lib/whep";
import styles from "./studio.module.css";

export type StudioBroadcast = {
  id: string;
  title: string;
  status: "ready" | "live" | "paused";
  startedAt: string | null;
  maxMinutes: number;
  likes: number;
  record: boolean;
  iframe: string | null;
};

type Link = "idle" | "connecting" | "connected" | "reconnecting" | "failed";
type Recorder = ReturnType<typeof startRecorder>;
type Pending = { broadcastId: string; title: string; parts: RecordingPart[] };

const QUALITY_KEY = "epelawa-studio-quality";
const RECONNECT_DELAYS = [1_500, 3_000, 6_000, 10_000, 15_000];

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function MicMeter({ stream }: { stream: MediaStream | null }) {
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const track = stream?.getAudioTracks()[0];
    if (!stream || !track || typeof AudioContext === "undefined") return;
    const context = new AudioContext();
    void context.resume().catch(() => undefined);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(new MediaStream([track])).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    let frame = 0;
    const draw = () => {
      analyser.getByteTimeDomainData(samples);
      let peak = 0;
      for (const value of samples) peak = Math.max(peak, Math.abs(value - 128));
      if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, (peak / 128) * 1.6).toFixed(3)})`;
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => { cancelAnimationFrame(frame); void context.close(); };
  }, [stream]);
  return <span className={styles.meter} aria-hidden="true"><span ref={bar} className={styles.meterFill} /></span>;
}

/**
 * The Live studio: monitor, camera, Go live / Pause / End, and the camera recording.
 *
 * Broadcasts go straight from this page to Cloudflare over WebRTC (WHIP) — no app to
 * install. The back camera is used by default. Cloudflare does not record WebRTC, so when "Keep a recording" is on the
 * page records its own copy and, after the show, uploads it (resumable) to the library.
 *
 * This component must never remount during a broadcast: it sits at a fixed place on the
 * page without a key, and every action refreshes in place (no navigation).
 */
export default function Studio({ broadcast, configured, side }: {
  broadcast: StudioBroadcast | null;
  configured: boolean;
  side: ReactNode;
}) {
  const router = useRouter();
  const notify = useLiveNotice();
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [cameraId, setCameraId] = useState<string | null>(null);
  const [micId, setMicId] = useState<string | null>(null);
  // Back camera by default: the presenter films the scene, not themselves.
  const [facing, setFacing] = useState<Facing>("environment");
  const [quality, setQuality] = useState<Quality>("standard");
  const [camError, setCamError] = useState<{ message: string; reload: boolean } | null>(null);
  const [starting, setStarting] = useState(false);
  // One camera/microphone change at a time; the controls are off while it runs.
  const [switching, setSwitching] = useState(false);
  const switchingRef = useRef(false);
  // Bumped by Stop, Start and leaving the page; a device change from before is thrown away.
  const captureGen = useRef(0);
  // Latest pause/microphone state, read when a device change finishes.
  const liveFlags = useRef({ paused: false, micOn: true });
  const [micOn, setMicOn] = useState(true);

  const session = useRef<WhipSession | null>(null);
  const whip = useRef<{ id: string; url: string } | null>(null);
  const wanted = useRef(false);
  const attempts = useRef(0);
  const [link, setLink] = useState<Link>("idle");
  const [kbps, setKbps] = useState<number | null>(null);

  const recorder = useRef<Recorder | null>(null);
  const parts = useRef<RecordingPart[]>([]);
  const [recBytes, setRecBytes] = useState(0);
  const [pending, setPending] = useState<Pending | null>(null);
  const [upload, setUpload] = useState<{ part: number; of: number; fraction: number } | null>(null);
  const uploadAbort = useRef<AbortController | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [alert, setAlert] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [viewer, setViewer] = useState(false);
  // 0 until mounted, so the server and browser render the same timer (no hydration mismatch).
  const [now, setNow] = useState(0);
  const wakeLock = useRef<{ release: () => Promise<void> } | null>(null);
  const ending = useRef(false);

  const camera = Boolean(broadcast);
  const status = broadcast?.status ?? null;
  const elapsed = now && broadcast?.startedAt ? Math.max(0, (now - Date.parse(broadcast.startedAt)) / 1000) : 0;
  const limit = (broadcast?.maxMinutes ?? 90) * 60;
  const onAir = status === "live" || status === "paused";

  useEffect(() => {
    try {
      const saved = localStorage.getItem(QUALITY_KEY);
      if (saved === "saver" || saved === "standard" || saved === "high") setQuality(saved);
    } catch { /* private mode */ }
  }, []);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (video.current && video.current.srcObject !== stream) video.current.srcObject = stream;
  }, [stream]);

  // ---- devices ----
  const refreshDevices = useCallback(async () => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      setCameras(all.filter((d) => d.kind === "videoinput"));
      setMics(all.filter((d) => d.kind === "audioinput"));
    } catch { /* unsupported */ }
  }, []);

  const stopTracks = useCallback((target: MediaStream | null) => {
    target?.getTracks().forEach((track) => track.stop());
  }, []);

  type Choice = { cameraId?: string | null; micId?: string | null; facing?: Facing; quality?: Quality };

  const acquire = useCallback(async (kind: "both" | "video" | "audio", next: Choice = {}) => {
    const fresh = await openMedia(kind, next.quality ?? quality, next.cameraId === undefined ? cameraId : next.cameraId, next.facing ?? facing, next.micId === undefined ? micId : next.micId);
    fresh.getAudioTracks().forEach((track) => { track.enabled = micOn && status !== "paused"; });
    fresh.getVideoTracks().forEach((track) => { track.enabled = status !== "paused"; });
    return fresh;
  }, [cameraId, facing, micId, micOn, quality, status]);

  // ---- WHIP connection ----
  const closeSession = useCallback(async () => {
    const current = session.current;
    session.current = null;
    if (current) await current.close();
  }, []);

  const connect = useCallback(async (media: MediaStream, id: string) => {
    if (!whip.current || whip.current.id !== id) {
      const view = await cameraWhip(id);
      if (!view.ok) throw new Error(view.message);
      whip.current = { id, url: view.url };
    }
    const fresh = await whipPublish(whip.current.url, media, QUALITY[quality].sendBps);
    await closeSession();
    session.current = fresh;
    let dropTimer: ReturnType<typeof setTimeout> | null = null;
    fresh.pc.addEventListener("connectionstatechange", () => {
      if (session.current !== fresh) return;
      const state = fresh.pc.connectionState;
      if (state === "connected") {
        attempts.current = 0;
        if (dropTimer) clearTimeout(dropTimer);
        setLink("connected");
      } else if (state === "failed" || state === "disconnected") {
        if (dropTimer) clearTimeout(dropTimer);
        // "disconnected" often heals by itself within seconds; "failed" never does.
        dropTimer = setTimeout(() => { if (session.current === fresh && wanted.current) void reconnect(); }, state === "failed" ? 0 : 4_000);
      }
    });
    setLink(fresh.pc.connectionState === "connected" ? "connected" : "connecting");
  }, [closeSession, quality]);

  const reconnect = useCallback(async () => {
    const media = streamRef.current;
    const id = whip.current?.id;
    if (!media || !id || !wanted.current) return;
    const attempt = attempts.current;
    if (attempt >= RECONNECT_DELAYS.length) {
      setLink("failed");
      return;
    }
    attempts.current += 1;
    setLink("reconnecting");
    await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAYS[attempt]));
    if (!wanted.current) return;
    try {
      await connect(media, id);
    } catch {
      void reconnect();
    }
  }, [connect]);

  // ---- camera on/off ----
  async function startCamera() {
    if (!broadcast || !camera) return;
    setStarting(true);
    setCamError(null);
    captureGen.current += 1;
    try {
      // A camera left open by an earlier attempt would make the phone refuse a second one.
      stopTracks(streamRef.current);
      const media = await acquire("both");
      streamRef.current = media;
      setStream(media);
      void refreshDevices();
      wanted.current = true;
      attempts.current = 0;
      setLink("connecting");
      // Camera restarted mid-show (page reloaded, or the camera was lost): keep recording from here.
      if ((status === "live" || status === "paused") && broadcast.record && !recorder.current) {
        recorder.current = startRecorder(media, quality, (n) => setRecBytes((b) => b + n));
        if (status === "paused") recorder.current.pause();
      }
      await connect(media, broadcast.id);
    } catch (error) {
      if (error instanceof DOMException) setCamError(cameraError(error));
      else setCamError({ message: error instanceof Error ? error.message : "Could not connect to Cloudflare.", reload: false });
      setLink((current) => (current === "connecting" ? "failed" : current));
    } finally {
      setStarting(false);
    }
  }

  const stopAll = useCallback(async (keepRecording: boolean) => {
    wanted.current = false;
    captureGen.current += 1;
    const rec = recorder.current;
    recorder.current = null;
    if (rec) {
      const part = await rec.stop();
      if (part && keepRecording) parts.current.push(part);
    }
    await closeSession();
    stopTracks(streamRef.current);
    streamRef.current = null;
    setStream(null);
    setLink("idle");
    setKbps(null);
    void wakeLock.current?.release().catch(() => undefined);
    wakeLock.current = null;
  }, [closeSession, stopTracks]);

  /**
   * Camera or mic changed mid-show: swap only that track in place (viewers see no
   * reconnect); the recording starts a new part.
   *
   * Phones can open only one camera at a time, so the old camera is released BEFORE the
   * new one is requested — asking first made the phone answer "camera in use" and the
   * flip never happened. If the new camera fails, the previous one is reopened.
   */
  async function switchDevice(next: Choice) {
    // Not while going live / resuming, so the recording always follows the camera that is on air.
    if (switchingRef.current || busy !== null) return;
    switchingRef.current = true;
    setSwitching(true);
    try {
      await doSwitchDevice(next);
    } finally {
      switchingRef.current = false;
      setSwitching(false);
    }
  }

  async function doSwitchDevice(next: Choice) {
    const current = streamRef.current;
    if (!current) return;
    const gen = captureGen.current;
    const stale = () => gen !== captureGen.current || streamRef.current !== current;
    setCamError(null);
    const kind: "video" | "audio" = next.micId !== undefined && next.cameraId === undefined && next.facing === undefined && next.quality === undefined ? "audio" : "video";
    if (recorder.current) {
      const part = await recorder.current.stop();
      if (part) parts.current.push(part);
      recorder.current = null;
    }
    const keep = current.getTracks().filter((track) => track.kind !== kind);
    current.getTracks().filter((track) => track.kind === kind).forEach((track) => track.stop());
    let fresh: MediaStream;
    try {
      fresh = await acquire(kind, next);
    } catch (error) {
      setCamError(cameraError(error));
      // Put the previous camera / microphone back so the show carries on.
      try {
        fresh = await acquire(kind, kind === "video" ? { cameraId, facing, quality } : { micId });
        if (kind === "video") { setFacing(facing); setCameraId(cameraId); } else setMicId(micId);
      } catch {
        // Neither the new nor the old device opened. Stop cleanly so "Start camera"
        // shows again; recording parts made so far are kept.
        keep.forEach((track) => track.stop());
        wanted.current = false;
        await closeSession();
        streamRef.current = null;
        setStream(null);
        setLink("idle");
        setKbps(null);
        setCamError({ message: `${kind === "video" ? "The camera" : "The microphone"} stopped and could not be reopened. Press Start camera to try again.`, reload: false });
        return;
      }
    }
    if (stale()) {
      // Stopped or restarted while the device was opening: do not bring it back.
      fresh.getTracks().forEach((track) => track.stop());
      return;
    }
    const flags = liveFlags.current;
    fresh.getAudioTracks().forEach((track) => { track.enabled = flags.micOn && !flags.paused; });
    fresh.getVideoTracks().forEach((track) => { track.enabled = !flags.paused; });
    const media = new MediaStream([...keep, ...fresh.getTracks()]);
    streamRef.current = media;
    setStream(media);
    if (session.current) {
      let replaced = true;
      for (const track of fresh.getTracks()) {
        try {
          await session.current.replace(track);
        } catch {
          replaced = false;
        }
      }
      // Some changes cannot be swapped in place: connect again with the new picture/sound.
      if (!replaced && whip.current && wanted.current) {
        setLink("reconnecting");
        try {
          await connect(media, whip.current.id);
        } catch {
          void reconnect();
        }
      }
    }
    if ((status === "live" || status === "paused") && broadcast?.record) {
      recorder.current = startRecorder(media, quality, (n) => setRecBytes((b) => b + n));
      if (liveFlags.current.paused) recorder.current.pause();
    }
    void refreshDevices();
  }

  // ---- broadcast commands ----
  async function run(label: string, fn: () => Promise<{ status: string }>): Promise<string | null> {
    setBusy(label);
    try {
      const result = await fn();
      notify(result.status);
      router.refresh();
      return result.status;
    } catch {
      notify("failed");
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function doGoLive() {
    if (!broadcast || switchingRef.current) return;
    const resuming = status === "paused";
    const result = await run(resuming ? "resume" : "live", () => goLive(form({ id: broadcast.id, ...(alert && !resuming ? { alert: "yes" } : {}) })));
    if (result !== "live" && result !== "resumed") return;
    streamRef.current?.getVideoTracks().forEach((track) => { track.enabled = true; });
    streamRef.current?.getAudioTracks().forEach((track) => { track.enabled = micOn; });
    if (camera && streamRef.current) {
      if (resuming) recorder.current?.resume();
      else if (broadcast.record && !recorder.current) {
        parts.current = [];
        setRecBytes(0);
        recorder.current = startRecorder(streamRef.current, quality, (n) => setRecBytes((b) => b + n));
      }
      try {
        wakeLock.current ??= await (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen") ?? null;
      } catch { /* not supported */ }
    }
  }

  async function doPause() {
    if (!broadcast) return;
    const result = await run("pause", () => pauseBroadcast(form({ id: broadcast.id })));
    if (result !== "paused") return;
    // Black picture and silence while paused, so nothing private goes out; the connection stays up.
    streamRef.current?.getTracks().forEach((track) => { track.enabled = false; });
    recorder.current?.pause();
  }

  async function doEnd(auto = false) {
    if (!broadcast || ending.current) return;
    ending.current = true;
    setConfirmEnd(false);
    const id = broadcast.id;
    const title = broadcast.title;
    try {
      await stopAll(true);
      await run("end", () => endBroadcast(form({ id })));
      if (auto) notify("ended");
      if (parts.current.length) {
        setPending({ broadcastId: id, title, parts: parts.current });
        parts.current = [];
      }
    } finally {
      ending.current = false;
    }
  }

  // The broadcast ended or vanished elsewhere (another admin, Discard, cut-off): let go of the camera, keep the recording.
  const lastId = useRef<string | null>(broadcast?.id ?? null);
  const lastTitle = useRef<string>(broadcast?.title ?? "this broadcast");
  useEffect(() => {
    const id = broadcast?.id ?? null;
    if (lastId.current && lastId.current !== id && !ending.current && (streamRef.current || recorder.current)) {
      const title = lastTitle.current;
      const previous = lastId.current;
      void stopAll(true).then(() => {
        if (parts.current.length) {
          setPending({ broadcastId: previous, title, parts: parts.current });
          parts.current = [];
        }
      });
    }
    lastId.current = id;
    if (broadcast?.title) lastTitle.current = broadcast.title;
    if (!id) whip.current = null;
  }, [broadcast?.id, broadcast?.title, stopAll]);

  // Automatic cut-off: the camera stops sending at the limit, so minutes never run on.
  useEffect(() => {
    if (camera && status === "live" && broadcast?.startedAt && elapsed > limit && session.current && !ending.current) void doEnd(true);
  }, [camera, status, elapsed > limit]);

  // Outgoing bitrate for the monitor.
  useEffect(() => {
    if (link !== "connected") return;
    let last = 0;
    let lastAt = Date.now();
    const timer = window.setInterval(async () => {
      const pc = session.current?.pc;
      if (!pc) return;
      const bytes = await sentBytes(pc);
      const at = Date.now();
      if (last) setKbps(Math.round(((bytes - last) * 8) / (at - lastAt)));
      last = bytes;
      lastAt = at;
    }, 2_000);
    return () => window.clearInterval(timer);
  }, [link]);

  // Leaving the page mid-show or with an unsaved recording needs a second thought.
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (session.current || recorder.current || pending || upload) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [pending, upload]);

  useEffect(() => () => { wanted.current = false; captureGen.current += 1; void session.current?.close(); stopTracks(streamRef.current); }, [stopTracks]);
  useEffect(() => { liveFlags.current = { paused: status === "paused", micOn }; }, [status, micOn]);

  // ---- recording upload ----
  async function uploadRecording() {
    if (!pending || upload) return;
    const controller = new AbortController();
    uploadAbort.current = controller;
    const total = pending.parts.length;
    try {
      for (let index = 0; index < total; index += 1) {
        const part = pending.parts[index];
        setUpload({ part: index + 1, of: total, fraction: 0 });
        const start = await startCameraUpload(pending.broadcastId, part.blob.size, index + 1, total);
        if (!start.ok) throw new Error(start.message);
        try {
          await tusUpload(start.uploadUrl, part.blob, (fraction) => setUpload({ part: index + 1, of: total, fraction }), controller.signal);
        } catch (error) {
          await cancelCameraUpload(start.uid).catch(() => undefined);
          throw error;
        }
        const done = await finishCameraUploadAction(pending.broadcastId, start.uid);
        if (done.status !== "recording-uploaded") notify(done.status);
      }
      setPending(null);
      notify("recording-uploaded");
      router.refresh();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        notify(null);
        setCamError({ message: `Upload stopped: ${error instanceof Error ? error.message : "network problem"}. Your recording is still on this page — try again or save it to this device.`, reload: false });
      }
    } finally {
      setUpload(null);
      uploadAbort.current = null;
    }
  }

  function saveToDevice(part: RecordingPart, index: number) {
    const url = URL.createObjectURL(part.blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `epelawa-live-${new Date(part.startedAt).toISOString().slice(0, 16).replace(/[:T]/g, "-")}-part${index + 1}.${fileExtension(part.mime)}`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  // ---- view model ----
  const step = !broadcast ? (pending ? 4 : 1) : status === "ready" ? 2 : 3;
  const cameraLive = Boolean(stream);
  const whep = whepUrlFromIframe(broadcast?.iframe);
  const showViewer = viewer && Boolean(whep);
  const canGoLive = broadcast && status === "ready" && link === "connected";
  const nearLimit = onAir && limit - elapsed < 5 * 60;
  const linkLabel = useMemo(() => {
    if (!camera) return null;
    switch (link) {
      case "connecting": return "Connecting to Cloudflare…";
      case "connected": return `Sending to Cloudflare${kbps ? ` · ${kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbps` : `${kbps} kbps`}` : ""}`;
      case "reconnecting": return `Connection dropped · reconnecting (${attempts.current}/${RECONNECT_DELAYS.length})…`;
      case "failed": return "Not connected — press Reconnect";
      default: return null;
    }
  }, [camera, link, kbps]);
  const linkTone = link === "connected" ? "ok" : link === "idle" ? "" : "warn";

  return (
    <section className={styles.studio} aria-label="Live studio">
      <ol className={styles.steps}>
        {["Prepare", "Camera check", "On air", "After the show"].map((label, index) => (
          <li key={label} className={index + 1 === step ? styles.stepNow : index + 1 < step ? styles.stepDone : undefined} aria-current={index + 1 === step ? "step" : undefined}>
            <span className={styles.stepNo}>{index + 1 < step ? "✓" : index + 1}</span>{label}
          </li>
        ))}
      </ol>

      <div className={styles.grid}>
        <div className={styles.main}>
          <div className={`${styles.monitor} ${status === "live" ? styles.monitorLive : ""}`}>
            {showViewer && whep && broadcast ? (
              // WebRTC playback (WHEP), exactly what viewers get. The HLS Stream Player only ever
              // said "Stream has not started yet" for camera broadcasts.
              <WhepPlayer className={styles.frame} url={whep} title={`Viewer view: ${broadcast.title}`} />
            ) : null}
            <video
              ref={video}
              className={`${styles.preview} ${facing === "user" && !cameraId ? styles.mirror : ""}`}
              autoPlay
              muted
              playsInline
              hidden={!cameraLive || showViewer}
            />
            {!cameraLive && !showViewer ? (
              <div className={styles.placeholder}>
                {!broadcast ? (
                  <><strong>Studio is idle</strong><span>Prepare a broadcast on the right to begin.</span></>
                ) : (
                  <>
                    <strong>{onAir ? "Camera is off" : "Camera check"}</strong>
                    <span>{onAir ? "Viewers are told the broadcast will resume. Start the camera again to continue." : "Start the camera (the back camera opens first). Nothing reaches viewers until you press Go live."}</span>
                    <button type="button" className={styles.bigButton} onClick={() => void startCamera()} disabled={starting || !configured}>
                      {starting ? "Starting camera…" : "● Start camera"}
                    </button>
                  </>
                )}
              </div>
            ) : null}

            <div className={styles.overlayTop}>
              {status ? (
                <span className={`${styles.badge} ${status === "live" ? styles.badgeLive : status === "paused" ? styles.badgePaused : ""}`}>
                  {status === "live" ? "● LIVE" : status === "paused" ? "❚❚ PAUSED" : "READY · OFF AIR"}
                </span>
              ) : null}
              {recorder.current && onAir ? <span className={styles.rec}>● REC {formatBytes(recBytes)}</span> : null}
              {showViewer ? <span className={styles.tag}>Viewer view</span> : cameraLive ? <span className={styles.tag}>Your camera</span> : null}
            </div>
            <div className={styles.overlayBottom}>
              {onAir ? <span className={`${styles.timer} ${nearLimit ? styles.timerWarn : ""}`}>{clock(elapsed)} / {clock(limit)}</span> : null}
              {onAir ? <span className={styles.tag}>♥ {broadcast?.likes ?? 0}</span> : null}
              {cameraLive && !showViewer ? <MicMeter stream={stream} /> : null}
            </div>
          </div>

          {linkLabel || camError ? (
            <div className={styles.statusRow}>
              {linkLabel ? <span className={`${styles.link} ${linkTone === "ok" ? styles.linkOk : linkTone === "warn" ? styles.linkWarn : ""}`}>{linkLabel}</span> : null}
              {link === "failed" && camera && stream ? <button type="button" className="btn-secondary" onClick={() => { attempts.current = 0; wanted.current = true; void reconnect(); }}>Reconnect</button> : null}
              {camError ? (
                <span className={styles.error} role="alert">
                  {camError.message}{" "}
                  {camError.reload ? <button type="button" className="btn-secondary" onClick={() => window.location.reload()}>Reload page</button> : null}
                </span>
              ) : null}
            </div>
          ) : null}

          {broadcast ? (
            <div className={styles.controls}>
              {status === "ready" ? (
                <>
                  <button type="button" className={`${styles.goLive}`} disabled={!canGoLive || busy !== null || switching} onClick={() => void doGoLive()}>
                    {busy === "live" ? "Going live…" : "Go live"}
                  </button>
                  <label className={styles.check}><input type="checkbox" checked={alert} onChange={(e) => setAlert(e.target.checked)} /> Push alert “EPE LAWA is live”</label>
                  {!canGoLive ? <span className={styles.hint}>{cameraLive ? "Waiting for Cloudflare to receive your camera…" : "Start the camera first."}</span> : null}
                </>
              ) : null}
              {status === "live" ? <button type="button" className="btn-secondary" disabled={busy !== null} onClick={() => void doPause()}>{busy === "pause" ? "Pausing…" : "❚❚ Pause"}</button> : null}
              {status === "paused" ? (
                <button type="button" className={styles.goLive} disabled={busy !== null || link !== "connected" || switching} onClick={() => void doGoLive()}>
                  {busy === "resume" ? "Resuming…" : "▶ Resume"}
                </button>
              ) : null}
              {onAir ? (
                confirmEnd ? (
                  <span className={styles.confirm} role="group" aria-label="Confirm end">
                    <span>End for everyone{broadcast.record ? "" : " and delete the recording"}?</span>
                    <button type="button" className="btn-danger" disabled={busy !== null} onClick={() => void doEnd()}>{busy === "end" ? "Ending…" : "Yes, end broadcast"}</button>
                    <button type="button" className="btn-secondary" onClick={() => setConfirmEnd(false)}>Keep going</button>
                  </span>
                ) : (
                  <button type="button" className="btn-danger" disabled={busy !== null} onClick={() => setConfirmEnd(true)}>■ End broadcast</button>
                )
              ) : null}
              <span className={styles.spacer} />
              {whep ? (
                <button type="button" className="btn-secondary" aria-pressed={viewer} disabled={!viewer && link !== "connected"} onClick={() => setViewer((v) => !v)} title={link === "connected" ? "Watch what viewers see. Uses Cloudflare minutes while open." : "Start the camera first: there is nothing to watch until it is sending."}>
                  {viewer ? (cameraLive ? "Show my camera" : "Close viewer view") : "Viewer view"}
                </button>
              ) : null}
            </div>
          ) : null}

          {camera && broadcast ? (
            <div className={styles.devices}>
              <label>Camera
                <select value={cameraId ?? ""} onChange={(e) => { const id = e.target.value || null; setCameraId(id); void switchDevice({ cameraId: id }); }} disabled={!cameraLive || switching || busy !== null}>
                  <option value="">{facing === "user" ? "Front camera" : "Back camera"} (recommended)</option>
                  {cameras.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}
                </select>
              </label>
              <label>Microphone
                <select value={micId ?? ""} onChange={(e) => { const id = e.target.value || null; setMicId(id); void switchDevice({ micId: id }); }} disabled={!cameraLive || switching || busy !== null}>
                  <option value="">Default microphone</option>
                  {mics.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}
                </select>
              </label>
              <label>Quality
                <select
                  value={quality}
                  onChange={(e) => { const q = e.target.value as Quality; setQuality(q); try { localStorage.setItem(QUALITY_KEY, q); } catch { /* private */ } if (cameraLive) void switchDevice({ quality: q }); }}
                  disabled={(onAir && cameraLive) || switching || busy !== null}
                  title={onAir ? "Quality is fixed while on air." : undefined}
                >
                  {(Object.keys(QUALITY) as Quality[]).map((q) => <option key={q} value={q}>{QUALITY[q].label}</option>)}
                </select>
              </label>
              <div className={styles.deviceButtons}>
                <button type="button" className="btn-secondary" disabled={!cameraLive || switching || busy !== null} onClick={() => { const next: Facing = facing === "user" ? "environment" : "user"; setFacing(next); setCameraId(null); void switchDevice({ facing: next, cameraId: null }); }}>
                  {facing === "user" ? "Use back camera" : "Use front camera"}
                </button>
                <button type="button" className="btn-secondary" aria-pressed={!micOn} disabled={!cameraLive} onClick={() => { const next = !micOn; setMicOn(next); streamRef.current?.getAudioTracks().forEach((t) => { t.enabled = next && status !== "paused"; }); }}>
                  {micOn ? "Mute mic" : "Unmute mic"}
                </button>
                {cameraLive && !onAir ? <button type="button" className="btn-secondary" onClick={() => void stopAll(false)}>Stop camera</button> : null}
              </div>
              <p className={styles.tip}>
                Phone tips: keep this screen on and the page open (switching apps pauses the camera), hold the phone sideways, and use Wi-Fi when you can.
                {quality !== "saver" ? " On mobile data, Data saver uses about a third of the data." : ""}
              </p>
            </div>
          ) : null}

          {pending ? (
            <div className={styles.recording} role="region" aria-label="Camera recording">
              <div>
                <strong>Recording of “{pending.title}” ready · {pending.parts.length} part{pending.parts.length === 1 ? "" : "s"} · {formatBytes(pending.parts.reduce((n, p) => n + p.blob.size, 0))}</strong>
                <p>Upload it to the Cloudflare library to publish it as a replay or a past show. It stays only on this page until you upload or save it.</p>
              </div>
              {upload ? (
                <div className={styles.progress}>
                  <span>Uploading part {upload.part} of {upload.of} · {Math.round(upload.fraction * 100)}%</span>
                  <progress max={1} value={upload.fraction} />
                  <button type="button" className="btn-secondary" onClick={() => uploadAbort.current?.abort()}>Cancel upload</button>
                </div>
              ) : (
                <div className={styles.recordingActions}>
                  <button type="button" className="btn-primary" onClick={() => void uploadRecording()}>Upload to recordings</button>
                  {pending.parts.map((part, index) => (
                    <button key={part.startedAt} type="button" className="btn-secondary" onClick={() => saveToDevice(part, index)}>
                      Save {pending.parts.length > 1 ? `part ${index + 1}` : "to this device"} ({formatBytes(part.blob.size)})
                    </button>
                  ))}
                  <DiscardRecording onDiscard={() => setPending(null)} />
                </div>
              )}
            </div>
          ) : null}
        </div>

        <aside className={styles.side}>{side}</aside>
      </div>
    </section>
  );
}

function DiscardRecording({ onDiscard }: { onDiscard: () => void }) {
  const [sure, setSure] = useState(false);
  return sure ? (
    <span className={styles.confirm}>
      <span>Delete this recording for good?</span>
      <button type="button" className="btn-danger" onClick={onDiscard}>Yes, discard</button>
      <button type="button" className="btn-secondary" onClick={() => setSure(false)}>Keep it</button>
    </span>
  ) : (
    <button type="button" className="btn-secondary" onClick={() => setSure(true)}>Discard</button>
  );
}
