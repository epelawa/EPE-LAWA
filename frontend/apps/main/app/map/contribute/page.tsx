import type { Metadata } from "next";
import MapSearch from "../map-search";
import { createClient } from "../../../lib/supabase";
import { PageFrame, TextLink } from "../../../components/design-system";

export const metadata: Metadata = {
  title: "Improve the map",
  description: "Use manual directions or send places, routes and corrections to the EPE LAWA map assistant. Everything is reviewed by a person before it informs the assistant.",
  alternates: { canonical: "/map/contribute" },
};
type Business = { slug: string; name: string; category_label: string; area: string | null; address: string | null; landmark: string | null };

/**
 * Owner brief (2026-11-28): the find-your-way page is the assistant chat only.
 * Manual directions and knowledge/correction submissions live here; a reviewer
 * verifies each submission before the assistant can use it.
 */
function param(value: string | string[] | undefined, max: number): string {
  const text = Array.isArray(value) ? value[0] : value;
  return typeof text === "string" ? text.replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** "Report wrong info" on a map answer links here with the place (?about=) and the question (?q=) filled in. */
export default async function MapContributePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const reportAbout = param(params.about, 160);
  const reportQuestion = param(params.q, 300);
  let businesses: Business[] = [];
  let businessError = false;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("published_businesses").select("slug,name,category_label,area,address,landmark").order("name").limit(100);
    if (error) {
      console.error("public map business read failed", { code: error.code });
      businessError = true;
    }
    else businesses = (data ?? []) as Business[];
  } catch {
    businessError = true;
  }
  return <PageFrame className="ui-stack">
    <MapSearch businesses={businesses} businessError={businessError} reportAbout={reportAbout} reportQuestion={reportQuestion} />
    {businesses.length === 100 ? <p className="ui-muted">Business matches are drawn from the first 100 published listings. Browse the <TextLink href="/business-directory">full business directory</TextLink>.</p> : null}
  </PageFrame>;
}
