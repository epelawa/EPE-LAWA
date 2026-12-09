import { createStaffClient } from "../../../lib/supabase";
import {  PageFrame, PageIntro, Notice, SubmitButton } from "@epelawa/ui";
import { saveLegalPage } from "./actions";
import RichTextEditor from "../../../components/rich-text-editor";
import { isFullPageText, legalEditorText, type LegalKey } from "../../../lib/legal-edit";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

type SitePageRow = { page: string; body: string; revision: number; updated_at: string };

const FORMAT = "Format: ## Section heading, ### Sub-heading, - bullet, 1. numbered item, **bold**, *italic*, [link text](/privacy or https://…). Keep a blank line between paragraphs. The first line \"**Last updated:** 10 December 2026\" is the date shown on the page; change it whenever you change the wording.";
const LEGAL: Array<{ key: LegalKey; label: string; path: string }> = [
  { key: "privacy", label: "Privacy policy", path: "/privacy" },
  { key: "terms", label: "Terms of use", path: "/terms" },
  { key: "guidelines", label: "Community guidelines", path: "/guidelines" },
];

const STATUS: Record<string, { tone: "success" | "danger"; text: string }> = {
  saved: { tone: "success", text: "Saved. The public legal page is updated." },
  error: { tone: "danger", text: "The legal page could not be saved. Check the message and try again." },
};
const REASONS: Record<string, string> = {
  unknown_page: "That legal page is not editable.",
  body_too_long: "The text is too long. Keep it within the stated limit.",
  revision_conflict: "The page changed while you were editing. Open it again and apply your text once more.",
  not_full_page: "Edit the whole page: keep its section headings (lines starting with ##). A short note can't replace a legal page.",
  failed: "The legal page could not be saved. Reload and try again.",
};

export default async function LegalPagesPage({ searchParams }: { searchParams: Promise<{ status?: string; reason?: string }> }) {
  const params = await searchParams;
  let rows: SitePageRow[] = [];
  let failed = false;
  const db = await createStaffClient();
  {
    const { data, error } = await db.from("site_pages").select("page,body,revision,updated_at").in("page", ["privacy", "terms", "guidelines"]);
    if (error) failed = true;
    else rows = (data ?? []) as SitePageRow[];
  }
  const status = params.status && STATUS[params.status] ? STATUS[params.status] : null;
  const reasonText = params.status === "error" && params.reason ? REASONS[params.reason] ?? REASONS.failed : null;

  return <PageFrame className="ui-stack">
    <PageIntro title="Legal pages" description="Edit the Privacy policy, Terms of use and Community guidelines directly. Each editor holds the whole page exactly as the public sees it; what you save becomes the page on the website and in the app, with the same headings and layout, never a separate note." />
    {status ? <Notice role="status" tone={status.tone}>{status.tone === "success" ? STATUS.saved.text : reasonText ?? STATUS.error.text}</Notice> : null}
    {failed ? <Notice role="alert" tone="danger">The legal pages could not be loaded. Refresh the page to try again.</Notice> : LEGAL.map((legal) => {
      const row = rows.find((r) => r.page === legal.key) ?? null;
      const edited = Boolean(row && isFullPageText(row.body));
      return (
        <section className="ui-stack" id={`page-${legal.key}`} key={legal.key}>
          <h2>{legal.label}</h2>
          <p className="ui-muted">{edited ? "This page shows your edited text." : "This page shows the written page. Edit it below to change it."} {FORMAT}</p>
          <form className="ui-stack" action={saveLegalPage} id={`form-${legal.key}`}>
            <input type="hidden" name="page" value={legal.key} />
            <input type="hidden" name="revision" value={row?.revision ?? 0} />
            <RichTextEditor name="body" rows={28} defaultValue={legalEditorText(legal.key, row?.body)} maxLength={50000} ariaLabel={`${legal.label} text`} />
            <p className="ui-meta">{row ? `Last saved ${new Date(row.updated_at).toLocaleString("en-NG", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" })} · revision ${row.revision}.` : "Not edited yet."} <a href={`https://epelawa.com${legal.path}`} target="_blank" rel="noreferrer">View the live page</a></p>
            <div className="ui-actions">
              <SubmitButton pendingLabel="Saving…" className="btn-primary" useLegacyClasses>Save {legal.label.toLowerCase()}</SubmitButton>
              <button className="btn-ghost" type="reset">Undo my changes</button>
              {edited ? <button className="btn-ghost" type="submit" name="reset" value="1">Go back to the written page</button> : null}
            </div>
          </form>
        </section>
      );
    })}
  </PageFrame>;
}
