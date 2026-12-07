import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SubmitButton } from "@epelawa/ui";
import Link from "../../../components/site-link";
import { EmptyPanel, Notice, PageFrame, PageIntro, Panel, StatusBadge } from "../../../components/design-system";
import { createClient } from "../../../lib/supabase";
import { formatLagosDateTime } from "../../../lib/dates";
import { resubmitBusinessAction } from "./actions";

export const metadata: Metadata = { title: "Your businesses", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type MyBusiness = {
  id: string; slug: string; name: string; status: string; review_note: string | null; reviewed_at: string | null; updated_at: string;
  category_id: string | null; description: string | null; area: string | null; address: string | null; landmark: string | null;
  phone: string | null; whatsapp: string | null; email: string | null; website: string | null;
};

const STATUS: Record<string, { label: string; tone: "neutral" | "success" | "warning" | "danger" }> = {
  submitted: { label: "Waiting for review", tone: "warning" },
  reviewing: { label: "Being reviewed", tone: "warning" },
  published: { label: "Live", tone: "success" },
  rejected: { label: "Needs changes", tone: "danger" },
  delisted: { label: "Removed", tone: "neutral" },
};

/** Owners can edit these; edits to a live listing are auto-approved. */
const EDITABLE = new Set(["published", "submitted", "reviewing", "rejected", "delisted"]);

/**
 * The signed-in member's own business listings: where each one stands, why a
 * listing was declined, and "Edit and send again" for declined listings.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ result?: string; message?: string }> }) {
  const params = await searchParams;
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login?next=%2Fdashboard%2Fbusinesses");
  const [{ data, error }, cats] = await Promise.all([
    db.rpc("member_my_businesses"),
    db.from("business_categories").select("id,label").eq("is_active", true).order("sort_order").limit(50),
  ]);
  const listings = (data ?? []) as MyBusiness[];
  const categories = (cats.data ?? []) as { id: string; label: string }[];
  const message = typeof params.message === "string" ? params.message.slice(0, 300) : "";

  return <PageFrame className="ui-stack">
    <nav className="ui-meta" aria-label="Breadcrumb"><Link className="ui-back-link" href="/dashboard">Your account</Link><span aria-hidden="true">/</span><span>Your businesses</span></nav>
    <PageIntro title="Your businesses" description="Listings you submitted while signed in. If one needs changes, you can fix it here and send it again." />
    {message ? <Notice tone={params.result === "sent" ? "success" : "warning"} role={params.result === "sent" ? "status" : "alert"}>{message}</Notice> : null}
    {error ? <Notice tone="warning" role="alert">Your listings could not be loaded. Please try again later.</Notice> : null}
    {!error && listings.length === 0 ? <EmptyPanel title="No listings yet" description="Businesses you submit while signed in appear here." /> : null}
    {listings.map((listing) => {
      const status = STATUS[listing.status] ?? { label: listing.status, tone: "neutral" as const };
      return <Panel key={listing.id} className="ui-card ui-stack-sm">
        <div className="ui-actions" style={{ justifyContent: "space-between" }}>
          <h2 className="text-lg font-semibold">{listing.name}</h2>
          <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
        </div>
        <p className="ui-meta">Last updated {formatLagosDateTime(listing.updated_at)}{listing.reviewed_at ? ` · reviewed ${formatLagosDateTime(listing.reviewed_at)}` : ""}</p>
        {listing.status === "published" ? <p><Link href={`/business-directory/${listing.slug}`}>See your live listing</Link></p> : null}
        {EDITABLE.has(listing.status) ? <>
          {listing.status === "rejected" && listing.review_note ? <Notice tone="warning"><strong>What our reviewer said:</strong> {listing.review_note}</Notice> : null}
          <details>
            <summary className="min-h-11 cursor-pointer py-2 font-medium">{listing.status === "rejected" ? "Edit and send again" : "Edit listing"}</summary>
            {listing.status === "published" ? <p className="ui-meta">Changes to a live listing are approved automatically and show straight away.</p> : null}
            <form action={resubmitBusinessAction} className="ui-stack-sm mt-3 max-w-2xl">
              <input type="hidden" name="business_id" value={listing.id} />
              <label className="ui-field">Business name<input className="input" name="name" required minLength={2} maxLength={160} defaultValue={listing.name} /></label>
              <label className="ui-field">Category<select className="input" name="category_id" required defaultValue={listing.category_id ?? ""}>
                <option value="" disabled>Choose a category</option>
                {categories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}
              </select></label>
              <label className="ui-field">Description<textarea className="input min-h-28" name="description" maxLength={4000} rows={4} defaultValue={listing.description ?? ""} /></label>
              <label className="ui-field">Area<input className="input" name="area" maxLength={160} defaultValue={listing.area ?? ""} /></label>
              <label className="ui-field">Address<input className="input" name="address" maxLength={300} defaultValue={listing.address ?? ""} /></label>
              <label className="ui-field">Landmark<input className="input" name="landmark" maxLength={200} defaultValue={listing.landmark ?? ""} /></label>
              <label className="ui-field">Phone<input className="input" name="phone" type="tel" maxLength={24} defaultValue={listing.phone ?? ""} /></label>
              <label className="ui-field">WhatsApp<input className="input" name="whatsapp" type="tel" maxLength={24} defaultValue={listing.whatsapp ?? ""} /></label>
              <label className="ui-field">Email<input className="input" name="email" type="email" maxLength={254} defaultValue={listing.email ?? ""} /></label>
              <label className="ui-field">Website (https://…)<input className="input" name="website" type="url" maxLength={2048} defaultValue={listing.website ?? ""} /></label>
              <SubmitButton pendingLabel={listing.status === "rejected" ? "Sending…" : "Saving…"} className="btn-primary w-fit" useLegacyClasses>{listing.status === "rejected" ? "Send for review again" : "Save changes"}</SubmitButton>
            </form>
          </details>
        </> : null}
      </Panel>;
    })}
    <p><Link href="/business-directory/submit">Submit another business</Link></p>
  </PageFrame>;
}
