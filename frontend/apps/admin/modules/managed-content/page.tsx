import { EmptyPanel, Notice, PageFrame, PageIntro, Panel, StatusBadge, SubmitButton } from "@epelawa/ui";
import { managedContentPayloadFromRow, type ManagedContentPayload, type ManagedContentRow } from "@epelawa/managed-content";
import { createStaffClient } from "../../lib/supabase";
import { saveManagedContent } from "./actions";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const COLUMNS = "id,kind,slug,title,subtitle,body,media,action,status,visibility,publish_at,expires_at,platform,audience,version,min_version,featured,revision,created_at,updated_at";

const EMPTY: ManagedContentPayload = {
  kind: "announcement",
  slug: "",
  title: "",
  subtitle: "",
  body: [],
  media: {},
  action: undefined,
  status: "draft",
  visibility: "public",
  publish_at: null,
  expires_at: null,
  platform: [],
  audience: ["everyone"],
  version: null,
  min_version: null,
  featured: false,
};

function ContentForm({ row }: { row?: ManagedContentRow }) {
  const payload = row ? managedContentPayloadFromRow(row) : EMPTY;
  return (
    <form action={saveManagedContent} className="ui-stack">
      <input type="hidden" name="id" value={row?.id ?? ""} />
      <input type="hidden" name="revision" value={row?.revision ?? ""} />
      <div className="ui-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        <label className="ui-field">Kind
          <select className="input" name="kind" defaultValue={payload.kind}>
            <option value="announcement">Announcement</option>
            <option value="update">What’s New update</option>
            <option value="tour">Tour</option>
          </select>
        </label>
        <label className="ui-field">Slug
          <input className="input" name="slug" defaultValue={payload.slug} placeholder="spring-community-day" maxLength={120} required />
        </label>
        <label className="ui-field">Status
          <select className="input" name="status" defaultValue={payload.status ?? "draft"}>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="paused">Paused</option>
            <option value="archived">Archived</option>
          </select>
        </label>
        <label className="ui-field">Visibility
          <select className="input" name="visibility" defaultValue={payload.visibility ?? "public"}>
            <option value="public">Public</option>
            <option value="members">Members</option>
            <option value="staff">Staff only</option>
          </select>
        </label>
      </div>
      <label className="ui-field">Title
        <input className="input" name="title" defaultValue={payload.title} maxLength={200} required />
      </label>
      <label className="ui-field">Subtitle
        <input className="input" name="subtitle" defaultValue={payload.subtitle ?? ""} maxLength={300} />
      </label>
      <div className="ui-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        <label className="ui-field">Publish at (ISO UTC)
          <input className="input" name="publish_at" defaultValue={payload.publish_at ?? ""} placeholder="2027-01-10T09:00:00Z" />
        </label>
        <label className="ui-field">Expires at (ISO UTC, optional)
          <input className="input" name="expires_at" defaultValue={payload.expires_at ?? ""} placeholder="2027-02-10T09:00:00Z" />
        </label>
        <label className="ui-field">Platforms (comma separated)
          <input className="input" name="platform" defaultValue={(payload.platform ?? []).join(",")} placeholder="web,android,ios" />
        </label>
        <label className="ui-field">Audience (comma separated)
          <input className="input" name="audience" defaultValue={(payload.audience ?? ["everyone"]).join(",")} placeholder="everyone" />
        </label>
        <label className="ui-field">Version
          <input className="input" name="version" defaultValue={payload.version ?? ""} placeholder="1.1.0" />
        </label>
        <label className="ui-field">Minimum version
          <input className="input" name="min_version" defaultValue={payload.min_version ?? ""} placeholder="1.0.5" />
        </label>
      </div>
      <label className="ui-field">Structured body (JSON array of heading/paragraph blocks)
        <textarea className="input" name="body" rows={5} defaultValue={JSON.stringify(payload.body ?? [], null, 2)} />
      </label>
      <label className="ui-field">Media (JSON: image_key, image_alt, video_url, video_key, animation_key, caption)
        <textarea className="input" name="media" rows={4} defaultValue={JSON.stringify(payload.media ?? {}, null, 2)} />
      </label>
      <fieldset className="ui-panel">
        <legend>Device uploads</legend>
        <p className="ui-meta">Optional. MP4/WebM video up to 20 MB; GIF, animated WebP, or APNG animation up to 5 MB.</p>
        <label className="ui-field">Upload video
          <input className="input" type="file" name="video_file" accept="video/mp4,video/webm,.mp4,.webm" />
        </label>
        <label className="ui-field">Upload animation
          <input className="input" type="file" name="animation_file" accept="image/gif,image/webp,image/apng,.gif,.webp,.apng" />
        </label>
      </fieldset>
      <label className="ui-field">Action (JSON: label and safe href)
        <textarea className="input" name="action" rows={3} defaultValue={JSON.stringify(payload.action ?? {}, null, 2)} />
      </label>
      <label className="ui-row" style={{ alignItems: "center", gap: 8 }}>
        <input type="checkbox" name="featured" defaultChecked={payload.featured} />
        <span>Feature this content on the homepage</span>
      </label>
      <p className="ui-meta">Use plain text only. External video is limited to approved YouTube, Vimeo, and EPE LAWA MP4 URLs. Public content must target everyone on web.</p>
      <div className="ui-actions">
        <SubmitButton className="btn-primary" pendingLabel="Saving…">{row ? "Save changes" : "Create content"}</SubmitButton>
        {row?.status === "published" ? <a className="btn-secondary" href={row.kind === "update" ? `/updates/${row.slug}` : row.kind === "tour" ? "/tours" : "/announcements"} target="_blank" rel="noreferrer">Open public preview</a> : null}
      </div>
    </form>
  );
}

export default async function ManagedContentPage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  const params = await searchParams;
  const db = await createStaffClient();
  let denied = false;
  let failed = false;
  let rows: ManagedContentRow[] = [];
  try {
    const [capability, fullAdmin] = await Promise.all([
      db.rpc("has_capability", { p_capability: "site.content" }),
      db.rpc("staff_full_admin"),
    ]);
    if (capability.error && fullAdmin.error) failed = true;
    else if (capability.data !== true && fullAdmin.data !== true) denied = true;
    else {
      const result = await db.from("managed_content").select(COLUMNS).order("updated_at", { ascending: false }).limit(100);
      if (result.error) failed = true;
      else rows = (result.data ?? []) as ManagedContentRow[];
    }
  } catch {
    failed = true;
  }

  return (
    <PageFrame className="ui-stack">
      <PageIntro
        title="Managed content"
        description="Create announcements, What’s New updates, tours, and homepage features. Every save is capability-checked, revision-checked, and audited."
        meta={<StatusBadge>Managed content</StatusBadge>}
      />
      {params.result === "saved" ? <Notice tone="success" role="status">Content saved. Public visibility follows its status, schedule, platform, and audience.</Notice> : null}
      {params.result === "failed" ? <Notice tone="danger" role="alert">The content could not be saved. Check the fields, revision, URLs, and permissions, then try again.</Notice> : null}
      {denied ? <Notice tone="danger" role="alert">The site.content capability is required. No managed content is shown.</Notice> : null}
      {failed ? <Notice tone="danger" role="alert">Managed content is unavailable right now. Reload the page to try again.</Notice> : null}
      {!denied && !failed ? (
        <>
          <details className="ui-panel">
            <summary><strong>Create managed content</strong></summary>
            <ContentForm />
          </details>
          {rows.length === 0 ? <EmptyPanel title="No managed content yet" description="Create the first announcement, update, or tour." /> : rows.map((row) => (
            <details className="ui-panel" key={row.id}>
              <summary>
                <strong>{row.title}</strong> · {row.kind} · {row.status} · {row.visibility} · revision {row.revision}
              </summary>
              <ContentForm row={row} />
            </details>
          ))}
        </>
      ) : null}
    </PageFrame>
  );
}
