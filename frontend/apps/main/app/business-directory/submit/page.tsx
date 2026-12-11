import type { Metadata } from "next";
import Link from "../../../components/site-link";
import { publicDb } from "../../../lib/supabase-public";
import { SupabaseConfigurationError } from "../../../lib/supabase";
import BusinessForm from "./business-form";
import styles from "./submit.module.css";
import { EmptyPanel, PageFrame, PageIntro, Panel } from "../../../components/design-system";
export const metadata: Metadata = { title: "List your business", description: "Add your shop or service to the EPE LAWA business directory for free. The desk checks every listing before it is published." };
// The same page for everyone (the form reads sign-in in the browser); categories change rarely.
export const revalidate = 3600;

async function activeCategories(): Promise<{ id: string; label: string }[] | null> {
  let db;
  try { db = publicDb(); } catch (error) {
    // Builds without database settings (CI) render the "unavailable" panel.
    if (error instanceof SupabaseConfigurationError) return null;
    throw error;
  }
  const { data, error } = await db.from("business_categories").select("id,label").eq("is_active", true).order("sort_order").limit(50);
  if (error) {
    // At run time a failed read throws, so the last good cached page keeps being served
    // instead of an error page. A build shows the "unavailable" panel rather than failing.
    if (process.env.NEXT_PHASE !== "phase-production-build") throw new Error("business categories unavailable");
    return null;
  }
  return (data ?? []) as { id: string; label: string }[];
}

export default async function Page() {
  const cats = await activeCategories();
  return <PageFrame className="ui-stack"><nav className="ui-meta" aria-label="Breadcrumb"><Link className="ui-back-link" href="/business-directory">Business directory</Link><span aria-hidden="true">/</span><span>Submit a listing</span></nav><PageIntro kicker="Business directory" title="Submit your business" description="Anyone can suggest a listing — signing in is optional. Listings stay unpublished until our team reviews them." />
    {!cats?.length ? <EmptyPanel title="Categories are unavailable" description="Submissions cannot be accepted right now. Please try again later." /> : <div className={styles.layout}>
      <Panel className="ui-card"><BusinessForm categories={cats} /></Panel>
      <aside className={styles.aside} aria-labelledby="submit-next">
        <h2 id="submit-next">What happens next</h2>
        <ol className={styles.steps}>
          <li><strong>You send the details</strong><span>Only the name and category are required. Add as much as you can.</span></li>
          <li><strong>The desk checks them</strong><span>The EPE LAWA desk reviews the listing before anything is published.</span></li>
          <li><strong>The listing goes live</strong><span>Customers can call, WhatsApp or get directions in one tap, free of charge.</span></li>
        </ol>
        <p className={styles.asideNote}>Already listed? Open your listing and choose “Own this business?” to claim it instead.</p>
      </aside>
    </div>}
  </PageFrame>;
}
