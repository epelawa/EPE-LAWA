import { SubmitButton } from "@epelawa/ui";
import { createStaffClient } from "../../../lib/supabase";
import { EmptyPanel, Notice, PageFrame, PageIntro, Panel, SectionHeading, StatusBadge } from "@epelawa/ui";
import { publicMediaUrl } from "../../../../main/lib/media";
import { saveBroadcaster, setBroadcasterStatus } from "./actions";
import UploadModalField from "../../../components/upload-modal-field";

export const dynamic = "force-dynamic";

type Params = { error?: string; updated?: string };
type BroadcasterRow = {
  id: string;
  name: string;
  role: string;
  photo_key: string | null;
  photo_alt: string | null;
  highlights: string | null;
  sort_order: number;
  status: string;
  revision: number;
};

const ERROR_TEXT: Record<string, string> = {
  invalid: "The entry was incomplete or too long. Fill the required fields and try again.",
  "save-failed": "The broadcaster could not be saved. Reload and retry.",
  "status-failed": "The status could not be changed. Someone may have edited the roster; reload and retry.",
  conflict: "This record was edited by someone else while you worked. Reload the page and apply your change again.",
  "photo-too-large": "The photo is larger than 10 MB. Choose a smaller file.",
  "photo-invalid": "Photos must be JPEG, PNG, WebP or AVIF images.",
  "photo-alt-required": "Describe the photo in the alt text field (at least 3 characters) so it can be published.",
  "photo-failed": "The photo could not be stored right now. Try again later, or save without a photo.",
  "photo-unreadable": "The photo you chose could not be read back from storage. Choose it again and save.",
};

export default async function BroadcastersPage({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const db = await createStaffClient();
  // has_capability covers the owner, single grants and roles; the grants table alone missed everyone given access by a role.
  const { data: allowed, error: grantError } = await db.rpc("has_capability", { p_capability: "radio.manage" });
  if (grantError) return <PageFrame className="ui-stack"><PageIntro title="Broadcasters" description="On-air roster administration." /><Notice tone="danger" role="alert">The broadcasters workspace is unavailable right now. Reload the page to try again.</Notice></PageFrame>;
  if (allowed !== true) return <PageFrame className="ui-stack"><PageIntro title="Broadcasters" description="On-air roster administration." /><Notice tone="danger" role="alert">The radio.manage capability is required. No records are shown.</Notice></PageFrame>;

  const { data: roster, error } = await db
    .from("broadcasters")
    .select("id,name,role,photo_key,photo_alt,highlights,sort_order,status,revision")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
    .limit(200);

  return (
    <PageFrame className="ui-stack">
      <PageIntro
        title="Broadcasters"
        description="Maintain the public on-air roster. Add presenters with their photo, role and highlights, then publish. Everything you publish appears on the public Broadcasters page."
      />
      {p.error ? <Notice tone="danger" role="alert">{ERROR_TEXT[p.error] ?? `Action could not be completed (${p.error}). Reload and retry.`}</Notice> : null}
      {p.updated ? <Notice tone="success" role="status">Roster updated.</Notice> : null}

      <SectionHeading title="Add a broadcaster" id="add-broadcaster" />
      <Panel className="ui-stack-sm">
        <form action={saveBroadcaster} className="ui-stack-sm">
          <div className="ui-form-grid">
            <label className="ui-field">Full name<input className="input" name="name" required maxLength={160} /></label>
            <label className="ui-field">Role on air<input className="input" name="role" required maxLength={160} placeholder="e.g. Morning show presenter" /></label>
          </div>
          <label className="ui-field">Highlights (achievements, programmes, great things)<textarea className="input" name="highlights" rows={4} maxLength={4000} /></label>
          <div className="ui-form-grid">
            <UploadModalField name="photo_file" label="Choose photo" accept="image/jpeg,image/png,image/webp,image/avif" hint="JPEG, PNG, WebP or AVIF up to 10 MB." />
            <label className="ui-field">Photo alt text (required with a photo)<input className="input" name="photo_alt" maxLength={300} /></label>
            <label className="ui-field">Sort order<input className="input" name="sort_order" inputMode="numeric" defaultValue={100} /></label>
            <label className="ui-field">Status
              <select className="input" name="status" defaultValue="draft"><option value="draft">Draft</option><option value="published">Published</option></select>
            </label>
          </div>
          <div className="ui-actions"><SubmitButton pendingLabel="Saving…" className="btn-primary" useLegacyClasses>Add broadcaster</SubmitButton></div>
        </form>
      </Panel>

      <SectionHeading title="Current roster" id="current-roster" />
      {error ? <Notice tone="danger" role="alert">The roster could not be loaded. Reload to retry.</Notice>
        : !roster?.length ? <EmptyPanel title="No broadcasters yet" description="Add the first presenter with the form above." />
        : <ul className="ui-list ui-stack-sm">{roster.map((person) => <BroadcasterRow key={person.id} person={person as BroadcasterRow} />)}</ul>}
    </PageFrame>
  );
}

function BroadcasterRow({ person }: { person: BroadcasterRow }) {
  const photo = publicMediaUrl(person.photo_key);
  return (
    <li>
      <Panel className="ui-stack-sm">
        <header className="ui-row">
          <div className="ui-row" style={{ gap: 12 }}>
            {photo ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={photo} alt={person.photo_alt ?? `Portrait of ${person.name}`} width={56} height={56} loading="lazy" style={{ borderRadius: 10, objectFit: "cover" }} />
            ) : null}
            <div>
              <div className="ui-meta">
                <StatusBadge tone={person.status === "published" ? "success" : person.status === "retired" ? "danger" : "neutral"}>{person.status}</StatusBadge>
                <span>Revision {person.revision}</span>
              </div>
              <h3 className="ui-item-title">{person.name}</h3>
              <p className="ui-meta">{person.role}</p>
            </div>
          </div>
        </header>
        <details className="ui-panel">
          <summary className="cursor-pointer font-semibold">Edit profile</summary>
          <form action={saveBroadcaster} className="ui-stack-sm">
            <input type="hidden" name="id" value={person.id} />
            <input type="hidden" name="revision" value={person.revision} />
            <input type="hidden" name="photo_key" value={person.photo_key ?? ""} />
            <div className="ui-form-grid">
              <label className="ui-field">Full name<input className="input" name="name" required maxLength={160} defaultValue={person.name} /></label>
              <label className="ui-field">Role on air<input className="input" name="role" required maxLength={160} defaultValue={person.role} /></label>
            </div>
            <label className="ui-field">Highlights<textarea className="input" name="highlights" rows={4} maxLength={4000} defaultValue={person.highlights ?? ""} /></label>
            <div className="ui-form-grid">
              <UploadModalField name="photo_file" label="Replace photo" accept="image/jpeg,image/png,image/webp,image/avif" hint="A new photo replaces the stored one. JPEG, PNG, WebP or AVIF up to 10 MB." />
              <label className="ui-field">Photo alt text<input className="input" name="photo_alt" maxLength={300} defaultValue={person.photo_alt ?? ""} /></label>
              <label className="ui-field">Sort order<input className="input" name="sort_order" inputMode="numeric" defaultValue={person.sort_order} /></label>
              <label className="ui-field">Status
                <select className="input" name="status" defaultValue={person.status}>
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="retired">Retired</option>
                </select>
              </label>
            </div>
            <div className="ui-actions"><SubmitButton pendingLabel="Saving…" className="btn-primary" useLegacyClasses>Save changes</SubmitButton></div>
          </form>
        </details>
        <form action={setBroadcasterStatus} className="ui-actions">
          <input type="hidden" name="id" value={person.id} />
          <input type="hidden" name="revision" value={person.revision} />
          <input type="hidden" name="name" value={person.name} />
          <input type="hidden" name="role" value={person.role} />
          <input type="hidden" name="highlights" value={person.highlights ?? ""} />
          <input type="hidden" name="photo_key" value={person.photo_key ?? ""} />
          <input type="hidden" name="photo_alt" value={person.photo_alt ?? ""} />
          <input type="hidden" name="sort_order" value={person.sort_order} />
          {person.status !== "published" ? <SubmitButton pendingLabel="Publishing…" className="btn-primary" useLegacyClasses name="status" value="published">Publish</SubmitButton> : null}
          {person.status !== "retired" ? <SubmitButton pendingLabel="Saving…" className="btn-secondary" useLegacyClasses name="status" value="retired">Retire</SubmitButton> : null}
          {person.status !== "draft" ? <SubmitButton pendingLabel="Saving…" className="btn-secondary" useLegacyClasses name="status" value="draft">Return to draft</SubmitButton> : null}
        </form>
      </Panel>
    </li>
  );
}
