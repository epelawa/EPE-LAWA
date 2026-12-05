import { Notice, PageFrame, PageIntro, Panel, SectionHeading, StatusBadge, SubmitButton } from "@epelawa/ui";
import { createStaffClient } from "../../../lib/supabase";
import { inputConnected, listLibrary, streamConfig, videoPlayback, type LibraryVideo } from "../../../lib/cloudflare-stream";
import ConfirmSubmit from "../../../components/confirm-submit";
import IngestReveal from "./ingest-reveal";
import { addTicker, clearTicker, createBroadcast, deleteBroadcast, refreshDownloadStatuses, switchOffIngest } from "./actions";
import { LiveForm, LiveNoticeProvider } from "./live-ui";
import Studio, { type StudioBroadcast } from "./studio";
import Recordings, { type RecordingCard } from "./recordings";
import styles from "./studio.module.css";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

type Broadcast = {
  id: string; title: string; summary: string | null; status: "ready" | "live" | "paused" | "ended";
  source: "camera" | "encoder"; cf_input_uid: string | null; playback_iframe: string | null;
  max_minutes: number; record: boolean; likes: number;
  started_at: string | null; paused_at: string | null; ended_at: string | null; created_at: string;
};
type Ticker = { id: string; text: string; url: string | null; tone: string; expires_at: string | null; created_at: string };
type RecordingRow = { id: string; broadcast_id: string | null; video_uid: string; status: string; replay: boolean; expires_at: string };

const LAGOS: Intl.DateTimeFormatOptions = { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" };

function minutesBetween(from: string | null, to: string | null): number | null {
  return from && to ? Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60_000)) : null;
}

/** Which broadcast an encoder recording belongs to: same input, recorded while that broadcast was prepared or on air. */
function broadcastFor(video: LibraryVideo, list: Broadcast[]): Broadcast | null {
  if (video.broadcastId) return list.find((row) => row.id === video.broadcastId) ?? null;
  if (!video.liveInput) return null;
  const at = Date.parse(video.created);
  return list.find((row) => row.cf_input_uid === video.liveInput && Date.parse(row.created_at) - 60_000 <= at && at <= (row.ended_at ? Date.parse(row.ended_at) + 60_000 : Infinity)) ?? null;
}

export default async function LivePage() {
  const db = await createStaffClient();
  const [cap, admin] = await Promise.all([
    db.rpc("has_capability", { p_capability: "article.publish" }),
    db.rpc("has_capability", { p_capability: "admin.access" }),
  ]);
  const intro = (
    <PageIntro
      title="Live studio"
      description="Go live on the website and the Android app straight from this phone or laptop camera, watch what viewers see, publish replays and run the breaking-news ticker."
    />
  );
  if (cap.error || cap.data !== true || admin.error || admin.data !== true) {
    return <PageFrame className="ui-stack">{intro}<Notice tone="danger" role="alert">Live News is for administrators with the article.publish capability.</Notice></PageFrame>;
  }

  const [{ data: rows }, { data: tickers }, { data: recordingRows }] = await Promise.all([
    db.from("live_broadcasts").select("id,title,summary,status,source,cf_input_uid,playback_iframe,max_minutes,record,likes,started_at,paused_at,ended_at,created_at").order("created_at", { ascending: false }).limit(12),
    db.from("news_ticker").select("id,text,url,tone,expires_at,created_at").eq("active", true).order("created_at", { ascending: false }).limit(20),
    db.from("live_recordings").select("id,broadcast_id,video_uid,status,replay,expires_at").gt("expires_at", new Date().toISOString()).order("recorded_at", { ascending: false }).limit(100),
  ]);
  const list = (rows ?? []) as Broadcast[];
  const recordings = (recordingRows ?? []) as RecordingRow[];
  await refreshDownloadStatuses(recordings);
  const current = list.find((row) => row.status === "live" || row.status === "paused") ?? list.find((row) => row.status === "ready") ?? null;
  const past = list.filter((row) => row !== current && row.status === "ended");
  const activeTicker = ((tickers ?? []) as Ticker[]).filter((t) => !t.expires_at || Date.parse(t.expires_at) > Date.now());
  const configured = !("state" in streamConfig());
  const inputs = [...new Set(list.map((row) => row.cf_input_uid).filter((uid): uid is string => Boolean(uid)))];

  // One Cloudflare call each, only when useful: encoder status for an encoder broadcast, and the library list.
  const [encoderConnected, library] = await Promise.all([
    current?.source === "encoder" && current.cf_input_uid ? inputConnected(current.cf_input_uid) : Promise.resolve(null),
    configured ? listLibrary(inputs, recordings.map((row) => row.video_uid)) : Promise.resolve(null),
  ]);
  const byUid = new Map(recordings.map((row) => [row.video_uid, row]));
  const cards: RecordingCard[] = library?.state === "ready" ? library.videos.map((video) => {
    const row = byUid.get(video.uid);
    const owner = broadcastFor(video, list);
    const playback = videoPlayback(video.uid);
    const broadcastId = owner?.id ?? row?.broadcast_id ?? video.broadcastId ?? null;
    return {
      uid: video.uid,
      title: video.name ?? owner?.title ?? "Live recording",
      created: video.created,
      duration: video.duration,
      state: video.state,
      percent: video.percent,
      broadcastId,
      kind: video.liveInput ? "encoder" : "camera",
      replay: row?.replay === true,
      audio: row && ["processing", "ready", "error"].includes(row.status) ? (row.status as RecordingCard["audio"]) : "none",
      sizeBytes: video.sizeBytes,
      deletesAt: video.deletesAt,
      thumbnail: playback?.thumbnail ?? null,
      iframe: playback?.iframe ?? null,
    };
  }) : [];

  const studio: StudioBroadcast | null = current && current.status !== "ended" ? {
    id: current.id,
    title: current.title,
    status: current.status,
    source: current.source === "encoder" ? "encoder" : "camera",
    startedAt: current.started_at,
    maxMinutes: current.max_minutes,
    likes: current.likes,
    record: current.record,
    iframe: current.playback_iframe,
  } : null;
  const elapsed = current && (current.status === "live" || current.status === "paused") && current.started_at ? (Date.now() - Date.parse(current.started_at)) / 60_000 : 0;
  const overdue = current && elapsed > current.max_minutes;

  const side = (
    <>
      {current ? (
        <Panel className={styles.sideCard}>
          <SectionHeading title={current.status === "ready" ? "Prepared broadcast" : "On air"} />
          <p className={styles.sideTitle}><strong>{current.title}</strong></p>
          {current.summary ? <p className="ui-muted">{current.summary}</p> : null}
          <dl className={styles.facts}>
            <div><dt>Source</dt><dd>{current.source === "encoder" ? "Encoder app" : "This device's camera"}</dd></div>
            <div><dt>Cut-off</dt><dd>{current.max_minutes} min</dd></div>
            <div><dt>Recording</dt><dd>{current.record ? (current.source === "camera" ? "Kept on this device, uploaded after" : "Kept by Cloudflare 30 days") : "Off"}</dd></div>
          </dl>
          {current.status === "ready" ? (
            <LiveForm action={deleteBroadcast}>
              <input type="hidden" name="id" value={current.id} />
              <ConfirmSubmit message="Discard this prepared broadcast? Ingest is switched off; nothing has gone out to viewers." confirmLabel="Discard" className="btn-secondary">Discard</ConfirmSubmit>
            </LiveForm>
          ) : null}
          {current.source === "encoder" ? (
            <details className={styles.details}>
              <summary>Encoder settings (OBS, Larix…)</summary>
              <IngestReveal id={current.id} />
            </details>
          ) : null}
        </Panel>
      ) : null}

      {!current || current.status === "ready" ? (
        <Panel className={styles.sideCard}>
          <SectionHeading title={current ? "Start over" : "1 · Prepare a broadcast"} description={current ? "Replaces the prepared broadcast above." : "Nothing goes out or is billed until you press Go live."} />
          <LiveForm action={createBroadcast} className="ui-stack">
            <label>Title<input name="title" required minLength={3} maxLength={140} placeholder="Live: Ojude Oba procession" /></label>
            <label>What viewers will see (optional)<textarea name="summary" maxLength={600} rows={2} /></label>
            <fieldset className={styles.choice}>
              <legend>Broadcast from</legend>
              <label><input type="radio" name="source" value="camera" defaultChecked /> <span><strong>This phone or laptop camera</strong><small>No app needed. Live in under a second.</small></span></label>
              <label><input type="radio" name="source" value="encoder" /> <span><strong>Encoder app (advanced)</strong><small>OBS, Larix or a hardware encoder over RTMPS.</small></span></label>
            </fieldset>
            <label>Automatic cut-off (minutes)<input name="max_minutes" type="number" min={5} max={360} defaultValue={90} required inputMode="numeric" /></label>
            <label className={styles.check}><input type="checkbox" name="record" value="yes" defaultChecked /> Keep a recording for “Watch again” (kept 30 days)</label>
            <SubmitButton pendingLabel="Preparing…" className="btn-primary" useLegacyClasses disabled={!configured}>Prepare broadcast</SubmitButton>
          </LiveForm>
        </Panel>
      ) : null}

      <Panel className={styles.sideCard}>
        <SectionHeading title="Breaking ticker" description="Scrolls TV-style across the website and the app's home screen." />
        <LiveForm action={addTicker} className="ui-stack">
          <label>Headline<input name="text" required minLength={3} maxLength={200} placeholder="BREAKING: Road closed at Ita Opo market" /></label>
          <label>Link (optional)<input name="url" maxLength={300} placeholder="/news/your-story" /></label>
          <div className={styles.twoUp}>
            <label>Label
              <select name="tone" defaultValue="breaking" className={styles.select}>
                <option value="breaking">Breaking</option><option value="update">Update</option><option value="live">Live</option>
              </select>
            </label>
            <label>Show for
              <select name="hours" defaultValue="6" className={styles.select}>
                <option value="1">1 hour</option><option value="6">6 hours</option><option value="24">24 hours</option><option value="72">3 days</option><option value="0">Until removed</option>
              </select>
            </label>
          </div>
          <SubmitButton pendingLabel="Publishing…" className="btn-primary" useLegacyClasses>Publish to ticker</SubmitButton>
        </LiveForm>
        {activeTicker.length ? (
          <ul className={styles.tickerList}>
            {activeTicker.map((item) => (
              <li key={item.id}>
                <StatusBadge tone={item.tone === "breaking" ? "danger" : item.tone === "live" ? "warning" : "neutral"}>{item.tone}</StatusBadge>
                <span className={styles.tickerText}>{item.text}{item.expires_at ? <small className="ui-muted"> · until {new Date(item.expires_at).toLocaleString("en-GB", { timeZone: "Africa/Lagos", dateStyle: "short", timeStyle: "short" })}</small> : null}</span>
                <LiveForm action={clearTicker}><input type="hidden" name="id" value={item.id} /><SubmitButton pendingLabel="…" className="btn-secondary" useLegacyClasses aria-label={`Remove “${item.text}”`}>Remove</SubmitButton></LiveForm>
              </li>
            ))}
            <li><LiveForm action={clearTicker}><input type="hidden" name="all" value="yes" /><SubmitButton pendingLabel="Clearing…" className="btn-secondary" useLegacyClasses>Clear the ticker</SubmitButton></LiveForm></li>
          </ul>
        ) : <p className="ui-muted">The ticker is empty, so it is hidden on the website and in the app.</p>}
      </Panel>
    </>
  );

  return (
    <PageFrame className={`ui-stack ${styles.page}`}>
      {intro}
      <LiveNoticeProvider>
        {!configured ? (
          <Notice tone="warning">
            Cloudflare Stream is not connected. Add <code>CLOUDFLARE_STREAM_CUSTOMER_SUBDOMAIN</code> (for example customer-abc123.cloudflarestream.com) to the admin
            project on Vercel. It reuses <code>R2_ACCOUNT_ID</code> and <code>CLOUDFLARE_API_TOKEN</code>; the token needs the Stream:Edit permission. Full steps are in docs/LIVE_NEWS.md.
          </Notice>
        ) : null}
        {overdue ? <Notice tone="warning" role="alert">This broadcast has passed its {current.max_minutes}-minute limit. Viewers already see it as ended; press End broadcast to stop.</Notice> : null}

        <Studio broadcast={studio} configured={configured} encoderConnected={encoderConnected} side={side} />

        <Panel>
          <SectionHeading
            title="Recordings"
            description="Everything recorded in the last 30 days. Publish a replay for “Watch again” on the Live page, offer the audio as a past show in the app, or delete it to stop storage charges."
          />
          {!configured ? <p className="ui-muted">Connect Cloudflare Stream to see recordings.</p>
            : library?.state !== "ready" ? <p className="ui-muted" role="status">Cloudflare did not answer in time, so recordings are not shown. Reload the page in a moment.</p>
            : cards.length ? <Recordings cards={cards} />
            : <p className="ui-muted">No recordings yet. Camera broadcasts with “Keep a recording” on are uploaded from this page after the show.</p>}
        </Panel>

        <Panel>
          <SectionHeading title="Recent broadcasts" />
          {past.length ? (
            <ul className={styles.history}>
              {past.map((row) => {
                const length = minutesBetween(row.started_at, row.ended_at);
                return (
                  <li key={row.id}>
                    <div>
                      <strong>{row.title}</strong>
                      <span className="ui-muted">
                        {row.started_at ? new Date(row.started_at).toLocaleString("en-GB", LAGOS) : "Never went live"}
                        {length !== null ? ` · ${length} min` : ""} · {row.likes} like{row.likes === 1 ? "" : "s"} · {row.source === "encoder" ? "encoder" : "camera"}
                      </span>
                    </div>
                    <div className={styles.historyActions}>
                      {row.cf_input_uid && row === past[0] ? (
                        <LiveForm action={switchOffIngest}><input type="hidden" name="id" value={row.id} /><SubmitButton pendingLabel="Switching off…" className="btn-secondary" useLegacyClasses>Switch off ingest</SubmitButton></LiveForm>
                      ) : null}
                      <LiveForm action={deleteBroadcast}>
                        <input type="hidden" name="id" value={row.id} />
                        <ConfirmSubmit message={`Remove “${row.title}” from this list? Any replay or past show published from it is taken down. Its recordings stay under Recordings until you delete them.`} confirmLabel="Remove" className="btn-secondary">Remove</ConfirmSubmit>
                      </LiveForm>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : <p className="ui-muted">No broadcasts have ended yet. Finished ones are listed here with their length and likes.</p>}
        </Panel>
      </LiveNoticeProvider>
    </PageFrame>
  );
}
