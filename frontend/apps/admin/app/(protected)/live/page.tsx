import { EmptyPanel, Notice, PageFrame, PageIntro, Panel, SectionHeading, StatusBadge, SubmitButton } from "@epelawa/ui";
import { createStaffClient } from "../../../lib/supabase";
import { inputConnected, streamConfig } from "../../../lib/cloudflare-stream";
import ConfirmSubmit from "../../../components/confirm-submit";
import IngestReveal from "./ingest-reveal";
import { addTicker, clearTicker, createBroadcast, deleteBroadcast, endBroadcast, goLive, offerDownload, pauseBroadcast, refreshDownloadStatuses, switchOffIngest, withdrawDownload } from "./actions";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

type Broadcast = {
  id: string; title: string; summary: string | null; status: "ready" | "live" | "paused" | "ended";
  cf_input_uid: string | null; max_minutes: number; record: boolean; likes: number;
  started_at: string | null; paused_at: string | null; ended_at: string | null; created_at: string;
};
type Ticker = { id: string; text: string; url: string | null; tone: string; expires_at: string | null; created_at: string };

const STATUS: Record<string, { tone: "success" | "danger" | "warning"; text: string }> = {
  created: { tone: "success", text: "Broadcast prepared and ingest switched on. Start your encoder with the settings below, reload until it shows “Encoder connected”, then press Go live. Viewers see nothing until then." },
  live: { tone: "success", text: "You are live. Viewers on the website and the app see the player now." },
  resumed: { tone: "success", text: "Broadcast resumed." },
  paused: { tone: "warning", text: "Paused. Viewers see a “we'll be right back” card and their players stop downloading video." },
  ended: { tone: "success", text: "Broadcast ended. Ingest is switched off so no more minutes are used." },
  deleted: { tone: "success", text: "Broadcast removed." },
  "created-old-draft": { tone: "warning", text: "Broadcast prepared and ingest switched on, but an older unused draft could not be removed. It is cleaned up the next time you prepare a broadcast and never keeps ingest on." },
  "discard-ingest-on": { tone: "danger", text: "Cloudflare did not confirm ingest is off, so the draft was kept. Stop your encoder and press Discard again." },
  "ingest-on": { tone: "danger", text: "The broadcast ended for viewers, but Cloudflare did not confirm ingest is off. Stop your encoder and press “Switch off ingest” under Recent broadcasts." },
  "ingest-off": { tone: "success", text: "Ingest is switched off at Cloudflare." },
  "ticker-added": { tone: "success", text: "Ticker line published. It scrolls on the website and in the app right away." },
  "ticker-cleared": { tone: "success", text: "Ticker updated." },
  busy: { tone: "danger", text: "Another broadcast is already on air. End it first." },
  stale: { tone: "danger", text: "That broadcast changed while you were working. The page shows its current state." },
  invalid: { tone: "danger", text: "Some fields were missing or too long. Check the form and try again." },
  denied: { tone: "danger", text: "You need the article.publish capability to run Live News." },
  unconfigured: { tone: "danger", text: "Cloudflare Stream is not configured on the server yet. See the setup steps on this page." },
  cloudflare: { tone: "danger", text: "Cloudflare did not accept the request. Check the API token has Stream:Edit and try again." },
  failed: { tone: "danger", text: "The change could not be saved. Reload and try again." },
  "download-offered": { tone: "success", text: "Past show offered. Cloudflare is making the audio file; it appears in the app’s Past shows once ready (reload this page to check)." },
  "download-withdrawn": { tone: "success", text: "Past show withdrawn from the app. Phones that already downloaded it keep their copy." },
  "no-recording": { tone: "danger", text: "Cloudflare has no recording for this broadcast. Only broadcasts with “Keep recording” on, ended in the last 30 days, can be offered." },
};

function minutesSince(iso: string | null): number {
  return iso ? Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000)) : 0;
}

export default async function LivePage({ searchParams }: { searchParams: Promise<{ live?: string }> }) {
  const params = await searchParams;
  const db = await createStaffClient();
  const [cap, admin] = await Promise.all([
    db.rpc("has_capability", { p_capability: "article.publish" }),
    db.rpc("has_capability", { p_capability: "admin.access" }),
  ]);
  const intro = <PageIntro title="Live News" description="Go live on the website and the Android app with Cloudflare Stream, and run the breaking-news ticker." />;
  if (cap.error || cap.data !== true || admin.error || admin.data !== true) return <PageFrame className="ui-stack">{intro}<Notice tone="danger" role="alert">Live News is for administrators with the article.publish capability.</Notice></PageFrame>;

  const [{ data: rows }, { data: tickers }] = await Promise.all([
    db.from("live_broadcasts").select("id,title,summary,status,cf_input_uid,max_minutes,record,likes,started_at,paused_at,ended_at,created_at").order("created_at", { ascending: false }).limit(12),
    db.from("news_ticker").select("id,text,url,tone,expires_at,created_at").eq("active", true).order("created_at", { ascending: false }).limit(20),
  ]);
  const list = (rows ?? []) as Broadcast[];
  const { data: offeredRows } = await db.from("live_recordings").select("id,broadcast_id,video_uid,status,expires_at").in("broadcast_id", list.map((row) => row.id).length ? list.map((row) => row.id) : ["00000000-0000-0000-0000-000000000000"]);
  const offeredList = (offeredRows ?? []) as Array<{ id: string; broadcast_id: string; video_uid: string; status: string; expires_at: string }>;
  await refreshDownloadStatuses(offeredList);
  const offered = new Map(offeredList.map((row) => [row.broadcast_id, row]));
  const current = list.find((row) => row.status === "live" || row.status === "paused") ?? list.find((row) => row.status === "ready") ?? null;
  const past = list.filter((row) => row !== current && row.status === "ended");
  const activeTicker = ((tickers ?? []) as Ticker[]).filter((t) => !t.expires_at || Date.parse(t.expires_at) > Date.now());
  const configured = !("state" in streamConfig());
  const connected = current?.cf_input_uid ? await inputConnected(current.cf_input_uid) : null;
  const elapsed = current?.status === "live" || current?.status === "paused" ? minutesSince(current.started_at) : 0;
  const overdue = current && elapsed > current.max_minutes;
  const line = params.live ? STATUS[params.live] : undefined;

  return (
    <PageFrame className="ui-stack">
      {intro}
      {line ? <Notice tone={line.tone} role={line.tone === "danger" ? "alert" : "status"}>{line.text}</Notice> : null}
      {!configured ? (
        <Notice tone="warning">
          Cloudflare Stream is not connected. Add <code>CLOUDFLARE_STREAM_CUSTOMER_SUBDOMAIN</code> (for example customer-abc123.cloudflarestream.com) to the admin
          project on Vercel. It reuses <code>R2_ACCOUNT_ID</code> and <code>CLOUDFLARE_API_TOKEN</code>; the token needs the Stream:Edit permission. Full steps are in docs/LIVE_NEWS.md.
        </Notice>
      ) : null}

      <Panel>
        <SectionHeading title="On air" description="One broadcast at a time. Pause and End take effect for every viewer within a second." />
        {current ? (
          <div className="ui-stack">
            <div className="ui-actions">
              <StatusBadge tone={current.status === "live" ? "danger" : current.status === "paused" ? "warning" : "neutral"}>
                {current.status === "live" ? "● LIVE" : current.status === "paused" ? "Paused" : "Ready"}
              </StatusBadge>
              <strong>{current.title}</strong>
              {current.status !== "ready" ? <span className="ui-muted">{elapsed} of {current.max_minutes} min · {current.likes} like{current.likes === 1 ? "" : "s"}</span> : null}
              {connected === true ? <StatusBadge tone="success">Encoder connected</StatusBadge> : connected === false ? <StatusBadge tone="warning">No video arriving</StatusBadge> : null}
            </div>
            {current.summary ? <p className="ui-muted">{current.summary}</p> : null}
            {overdue ? <Notice tone="warning" role="alert">This broadcast has passed its {current.max_minutes}-minute limit. Viewers already see it as ended; press End to switch off ingest.</Notice> : null}
            <div className="ui-actions">
              {current.status === "ready" ? (
                <form action={goLive} className="ui-actions">
                  <input type="hidden" name="id" value={current.id} />
                  <label><input type="checkbox" name="alert" value="yes" /> Send a push alert “EPE LAWA is live”</label>
                  <SubmitButton pendingLabel="Going live…" className="btn-primary" useLegacyClasses>Go live</SubmitButton>
                </form>
              ) : null}
              {current.status === "paused" ? (
                <form action={goLive}><input type="hidden" name="id" value={current.id} /><SubmitButton pendingLabel="Resuming…" className="btn-primary" useLegacyClasses>Resume</SubmitButton></form>
              ) : null}
              {current.status === "live" ? (
                <form action={pauseBroadcast}><input type="hidden" name="id" value={current.id} /><SubmitButton pendingLabel="Pausing…" className="btn-secondary" useLegacyClasses>Pause</SubmitButton></form>
              ) : null}
              {current.status === "live" || current.status === "paused" ? (
                <form action={endBroadcast}><input type="hidden" name="id" value={current.id} /><ConfirmSubmit message={`End “${current.title}” for everyone? Ingest is switched off${current.record ? "" : " and the recording deleted"}.`} confirmLabel="End broadcast" className="btn-danger">End broadcast</ConfirmSubmit></form>
              ) : null}
              {current.status === "ready" ? (
                <form action={deleteBroadcast}><input type="hidden" name="id" value={current.id} /><SubmitButton pendingLabel="Removing…" className="btn-secondary" useLegacyClasses>Discard</SubmitButton></form>
              ) : null}
            </div>
            <IngestReveal id={current.id} />
          </div>
        ) : (
          <EmptyPanel title="Nothing on air" description="Prepare a broadcast below. Nothing is streamed or billed until your encoder connects and you press Go live." />
        )}
      </Panel>

      {!current || current.status === "ready" ? (
        <Panel>
          <SectionHeading title={current ? "Replace the prepared broadcast" : "Prepare a broadcast"} description="Uses the same Cloudflare live input every time, so your encoder settings never change." />
          <form action={createBroadcast} className="ui-stack">
            <label>Title<input name="title" required minLength={3} maxLength={140} placeholder="Live: Ojude Oba procession" /></label>
            <label>What viewers will see (optional)<textarea name="summary" maxLength={600} /></label>
            <label>Automatic cut-off (minutes)<input name="max_minutes" type="number" min={5} max={360} defaultValue={90} required /></label>
            <label><input type="checkbox" name="record" value="yes" /> Keep a recording after the broadcast (uses Stream storage minutes; off by default)</label>
            <SubmitButton pendingLabel="Preparing…" className="btn-primary" useLegacyClasses disabled={!configured}>Prepare broadcast</SubmitButton>
          </form>
        </Panel>
      ) : null}

      <Panel>
        <SectionHeading title="Breaking ticker" description="Short lines that scroll TV-style across the top of the website and the app's home screen." />
        <form action={addTicker} className="ui-stack">
          <label>Headline<input name="text" required minLength={3} maxLength={200} placeholder="BREAKING: Road closed at Ita Opo market" /></label>
          <label>Link (optional)<input name="url" maxLength={300} placeholder="/news/your-story" /></label>
          <div className="ui-actions">
            <label>Label<select name="tone" defaultValue="breaking"><option value="breaking">Breaking</option><option value="update">Update</option><option value="live">Live</option></select></label>
            <label>Show for<select name="hours" defaultValue="6"><option value="1">1 hour</option><option value="6">6 hours</option><option value="24">24 hours</option><option value="72">3 days</option><option value="0">Until removed</option></select></label>
          </div>
          <SubmitButton pendingLabel="Publishing…" className="btn-primary" useLegacyClasses>Publish to ticker</SubmitButton>
        </form>
        {activeTicker.length ? (
          <ul className="ui-stack-sm">
            {activeTicker.map((item) => (
              <li key={item.id} className="ui-actions">
                <StatusBadge tone={item.tone === "breaking" ? "danger" : item.tone === "live" ? "warning" : "neutral"}>{item.tone}</StatusBadge>
                <span>{item.text}</span>
                {item.expires_at ? <span className="ui-muted">until {new Date(item.expires_at).toLocaleString("en-GB", { timeZone: "Africa/Lagos", dateStyle: "short", timeStyle: "short" })}</span> : null}
                <form action={clearTicker}><input type="hidden" name="id" value={item.id} /><SubmitButton pendingLabel="Removing…" className="btn-secondary" useLegacyClasses>Remove</SubmitButton></form>
              </li>
            ))}
            <li><form action={clearTicker}><input type="hidden" name="all" value="yes" /><SubmitButton pendingLabel="Clearing…" className="btn-secondary" useLegacyClasses>Clear the ticker</SubmitButton></form></li>
          </ul>
        ) : <p className="ui-muted">The ticker is empty, so it is hidden on the website and in the app.</p>}
      </Panel>

      <Panel>
        <SectionHeading title="Recent broadcasts" />
        {past.length ? (
          <ul className="ui-stack-sm">
            {past.map((row) => (
              <li key={row.id} className="ui-actions">
                <strong>{row.title}</strong>
                <span className="ui-muted">{row.started_at && row.ended_at ? `${Math.round((Date.parse(row.ended_at) - Date.parse(row.started_at)) / 60_000)} min` : "never went live"} · {row.likes} likes</span>
                {row.cf_input_uid && row === past[0] ? <form action={switchOffIngest}><input type="hidden" name="id" value={row.id} /><SubmitButton pendingLabel="Switching off…" className="btn-secondary" useLegacyClasses>Switch off ingest</SubmitButton></form> : null}
                {offered.get(row.id) ? (
                  <>
                    <span className="ui-muted">Past show: {offered.get(row.id)?.status === "processing" ? "preparing audio…" : offered.get(row.id)?.status === "error" ? "Cloudflare could not make the audio" : "in the app"}</span>
                    <form action={withdrawDownload}><input type="hidden" name="id" value={row.id} /><SubmitButton pendingLabel="Withdrawing…" className="btn-secondary" useLegacyClasses>Withdraw download</SubmitButton></form>
                  </>
                ) : row.record && row.ended_at && Date.now() - Date.parse(row.ended_at) < 29 * 86_400_000 ? (
                  <form action={offerDownload}><input type="hidden" name="id" value={row.id} /><SubmitButton pendingLabel="Preparing…" className="btn-secondary" useLegacyClasses>Offer as download</SubmitButton></form>
                ) : null}
                <form action={deleteBroadcast}><input type="hidden" name="id" value={row.id} /><SubmitButton pendingLabel="Removing…" className="btn-secondary" useLegacyClasses>Remove</SubmitButton></form>
              </li>
            ))}
          </ul>
        ) : <p className="ui-muted">No broadcasts have ended yet. Finished ones are listed here with their length and likes.</p>}
      </Panel>
    </PageFrame>
  );
}
