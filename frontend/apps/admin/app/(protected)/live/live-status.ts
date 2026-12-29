/**
 * Live studio result messages. Actions return a status key (no redirects, so a
 * camera broadcast is never interrupted by a navigation); the page shows the line.
 */
export type LiveTone = "success" | "danger" | "warning";
export type LiveResult = { status: string };

export const LIVE_STATUS: Record<string, { tone: LiveTone; text: string }> = {
  created: { tone: "success", text: "Broadcast prepared. Start the camera, check the monitor, then press Go live. Viewers see nothing until then." },
  live: { tone: "success", text: "You are live. Viewers on the website and the app see the broadcast now." },
  resumed: { tone: "success", text: "Broadcast resumed." },
  paused: { tone: "warning", text: "Paused. Viewers see a “we'll be right back” card and their players stop downloading video." },
  ended: { tone: "success", text: "Broadcast ended. Ingest is switched off so no more minutes are used." },
  deleted: { tone: "success", text: "Broadcast removed." },
  "created-old-draft": { tone: "warning", text: "Broadcast prepared, but an older unused draft could not be removed. It is cleaned up the next time you prepare a broadcast and never keeps ingest on." },
  "discard-ingest-on": { tone: "danger", text: "Cloudflare did not confirm ingest is off, so the draft was kept. Stop the camera and press Discard again." },
  "ingest-on": { tone: "danger", text: "The broadcast ended for viewers, but Cloudflare did not confirm ingest is off. Stop the camera and press “Switch off ingest” under Recent broadcasts." },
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
  "replay-published": { tone: "success", text: "Replay published. It shows under “Watch again” on the Live page." },
  "replay-removed": { tone: "success", text: "Replay taken off the Live page. The recording stays in the library until it expires." },
  "replay-not-ready": { tone: "warning", text: "Cloudflare is still preparing this video. Try again when the card says Ready." },
  "audio-offered": { tone: "success", text: "Past show offered. Cloudflare is making the audio file; it appears in the app’s Past shows once ready." },
  "audio-withdrawn": { tone: "success", text: "Past show withdrawn from the app. Phones that already downloaded it keep their copy." },
  "recordings-disabled": { tone: "warning", text: "Live recordings have been removed. Only live broadcasts are available." },
  "recording-deleted": { tone: "success", text: "Recording deleted at Cloudflare. It no longer uses storage." },
  "recording-uploaded": { tone: "success", text: "Recording uploaded. Cloudflare is preparing it; publish it as a replay when the card says Ready." },
  "no-match": { tone: "danger", text: "This recording is not linked to a broadcast, so it cannot be published. Delete it or keep it in the library." },
};

export function statusLine(status: string | undefined | null) {
  return status ? LIVE_STATUS[status] ?? null : null;
}
