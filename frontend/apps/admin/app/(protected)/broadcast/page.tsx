import { PageFrame, PageIntro, Panel, SubmitButton } from "@epelawa/ui";
import { createStaffClient } from "../../../lib/supabase";
import SubmissionImageInput from "../../../../main/components/submission-image-input";
import { broadcast } from "./actions";
export const dynamic = "force-dynamic";

type Search = { status?: string; reason?: string; members?: string; devices?: string; push?: string; image?: string };

function statusLine(query: Search): { tone: "ok" | "error"; text: string } | null {
  if (query.status === "error") {
    if (query.reason === "channel") return { tone: "error", text: "Choose at least one way to send: in-app notification or push alert." };
    if (query.reason === "forbidden") return { tone: "error", text: "Only the primary administrator can send broadcasts." };
    return { tone: "error", text: "The broadcast could not be sent." };
  }
  if (query.status !== "sent") return null;
  const parts: string[] = [];
  if (query.members) parts.push(`in-app notification delivered to ${query.members} member${query.members === "1" ? "" : "s"}`);
  if (query.devices) parts.push(`push alert sent to ${query.devices} device${query.devices === "1" ? "" : "s"}`);
  if (query.push === "failed") parts.push("push alerts could not be sent (check the push settings in System status)");
  if (query.image === "failed") parts.push("the picture could not be stored, so the alert went without it");
  return { tone: query.push === "failed" ? "error" : "ok", text: parts.length ? `Broadcast sent: ${parts.join("; ")}.` : "Broadcast sent." };
}

export default async function BroadcastPage({ searchParams }: { searchParams: Promise<Search> }) {
  const query = await searchParams;
  const db = await createStaffClient();
  const { data, error } = await db.rpc("staff_roles_authorized");
  if (error || data !== true) return <PageFrame><PageIntro title="Broadcast" description="Restricted to the primary administrator." /></PageFrame>;
  const line = statusLine(query);
  return (
    <PageFrame>
      <PageIntro title="Broadcast" description="Send an announcement as an in-app notification to verified members, a push alert to every phone and browser that allows news alerts (the EPE LAWA Android app included), or both. Add a picture and it shows as the alert's large image." />
      <Panel>
        {line ? <p role={line.tone === "error" ? "alert" : "status"}>{line.text}</p> : null}
        <form action={broadcast} className="ui-stack">
          <label>Title<input name="title" maxLength={140} required /></label>
          <label>Message<textarea name="body" maxLength={1000} required /></label>
          <label>Open when tapped (optional)<input name="url" maxLength={300} placeholder="/news/your-story or https://epelawa.com/…" /></label>
          <fieldset className="ui-stack-sm">
            <legend>Send as</legend>
            <label><input type="checkbox" name="send_inapp" value="yes" defaultChecked /> In-app notification (verified members)</label>
            <label><input type="checkbox" name="send_push" value="yes" defaultChecked /> Push alert (Android app and browsers with news alerts on)</label>
          </fieldset>
          <SubmissionImageInput label="Picture for the push alert (optional)" hint="JPEG, PNG or WebP. Resized in your browser; shown as the large image on Android and in browsers." altLabel="Describe the picture" />
          <label><input type="checkbox" name="confirm" value="yes" required /> I confirm this will notify everyone selected above.</label>
          <SubmitButton pendingLabel="Sending…" className="btn-primary" useLegacyClasses>Send broadcast</SubmitButton>
        </form>
      </Panel>
    </PageFrame>
  );
}
