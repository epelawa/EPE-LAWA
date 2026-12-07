/**
 * Discover queries (master prompt Part 9). Businesses and people read the same
 * public, security-invoker views the website reads — `published_businesses`
 * (verified-first sort, website's search fields), `business_categories`,
 * `published_people`, `people_offices` and `people_sources`. Link helpers are
 * ported from the website's lib/business-directory so a dead number or a
 * non-https website never becomes a button.
 */
import { rows, run, supabase } from "../../lib/supabase";
import type {
  BusinessCategory,
  BusinessDetail,
  BusinessListItem,
  PersonDetail,
  PersonListItem,
} from "./types";

export const DISCOVER_PAGE_SIZE = 12;

const SUMMARY_COLUMNS =
  "id,slug,name,category_slug,category_label,description,area,address,is_verified,logo_key,published_at";
const PROFILE_COLUMNS =
  "id,slug,name,category_slug,category_label,description,area,address,landmark,phone,whatsapp,email,website,hours,is_verified,logo_key,published_at";
const PERSON_COLUMNS =
  "id,slug,full_name,preferred_name,community,is_verified,portrait_key,portrait_alt";

/** Free text reduced to characters that are safe inside a PostgREST or() filter. */
export function searchTerm(value: string): string {
  return value
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}\s'&-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function orIlikeContains(fields: string[], value: string): string {
  const pattern = `%${value.replace(/[%(),*]/g, " ").trim()}%`;
  return fields.map((field) => `${field}.ilike.${pattern}`).join(",");
}

export async function fetchBusinessCategories(): Promise<BusinessCategory[]> {
  return rows<BusinessCategory>(
    "business_categories",
    supabase().from("business_categories").select("slug,label").eq("is_active", true).order("sort_order").order("label").limit(100),
  );
}

export async function searchBusinesses(
  q: string,
  category: string,
  page: number,
): Promise<BusinessListItem[]> {
  const from = Math.max(0, page) * DISCOVER_PAGE_SIZE;
  let list = supabase().from("published_businesses").select(SUMMARY_COLUMNS);
  const term = searchTerm(q);
  if (term) list = list.or(orIlikeContains(["name", "description", "category_label", "area", "address"], term));
  if (/^[a-z0-9-]{1,60}$/.test(category)) list = list.eq("category_slug", category);
  list = list
    .order("is_verified", { ascending: false })
    .order("name", { ascending: true })
    .order("id", { ascending: true })
    .range(from, from + DISCOVER_PAGE_SIZE - 1);
  return rows<BusinessListItem>("business_search", list);
}

export async function fetchBusinessBySlug(slug: string): Promise<BusinessDetail | null> {
  const clean = slug.trim().slice(0, 120);
  if (!clean) return null;
  return run<BusinessDetail>("business_detail", supabase().from("published_businesses").select(PROFILE_COLUMNS).eq("slug", clean).maybeSingle());
}

export type BusinessExtras = {
  photos: Array<{ id: string | null; key: string; alt: string | null; cover: boolean }>;
  featured: boolean;
  claimed: boolean;
  /** The owner's map pin, when one was set. */
  point: { lat: number; lng: number } | null;
};

/** Gallery (approved photos, cover first) + featured + claimed + map pin in one public RPC (business_profile_extras). */
export async function fetchBusinessExtras(slug: string): Promise<BusinessExtras> {
  const data = await run<unknown>("business_extras", supabase().rpc("business_profile_extras", { p_slug: slug.trim().slice(0, 120) }));
  const value = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const photos = Array.isArray(value.photos) ? (value.photos as Array<Record<string, unknown>>) : [];
  const point = value.point && typeof value.point === "object" ? (value.point as { lat?: unknown; lng?: unknown }) : null;
  return {
    photos: photos
      .filter((p) => p && typeof p.key === "string")
      .map((p) => ({ id: typeof p.id === "string" ? p.id : null, key: p.key as string, alt: typeof p.alt === "string" ? p.alt : null, cover: p.cover === true })),
    featured: value.featured === true,
    claimed: value.claimed === true,
    point: point && typeof point.lat === "number" && typeof point.lng === "number" ? { lat: point.lat, lng: point.lng } : null,
  };
}

/** "More in <category>" — up to 3, verified first (same as the website). */
export async function fetchRelatedBusinesses(categorySlug: string, excludeId: string): Promise<BusinessListItem[]> {
  return rows<BusinessListItem>(
    "business_related",
    supabase()
      .from("published_businesses")
      .select(SUMMARY_COLUMNS)
      .eq("category_slug", categorySlug)
      .neq("id", excludeId)
      .order("is_verified", { ascending: false })
      .order("name", { ascending: true })
      .limit(3),
  );
}

/** Owner claim — the same member RPC the website's claim form calls. */
export async function claimBusiness(businessId: string, message: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const text = message.trim();
  if (text.length < 10 || text.length > 1000) return { ok: false, message: "Describe your connection to this business in 10–1000 characters." };
  const { error } = await supabase().rpc("member_business_claim", { p_business_id: businessId, p_message: text });
  if (!error) return { ok: true };
  if (error.message === "claim_already_open") return { ok: false, message: "You already have an open claim for this business." };
  if (error.message === "claim_already_owner") return { ok: false, message: "This listing is already linked to your account." };
  return { ok: false, message: "The claim could not be submitted right now. Please try again." };
}

export async function fetchPeopleDirectory(page: number): Promise<PersonListItem[]> {
  const from = Math.max(0, page) * DISCOVER_PAGE_SIZE;
  return rows<PersonListItem>(
    "people_directory",
    supabase()
      .from("published_people")
      .select(PERSON_COLUMNS)
      .order("full_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + DISCOVER_PAGE_SIZE - 1),
  );
}

export async function searchPeople(q: string): Promise<PersonListItem[]> {
  const term = searchTerm(q);
  if (!term) return [];
  return rows<PersonListItem>(
    "people_search",
    supabase()
      .from("published_people")
      .select(PERSON_COLUMNS)
      .or(orIlikeContains(["full_name", "preferred_name", "community"], term))
      .order("full_name", { ascending: true })
      .order("id", { ascending: true })
      .limit(25),
  );
}

export async function fetchPersonBySlug(slug: string): Promise<PersonDetail | null> {
  const clean = slug.trim().slice(0, 120);
  if (!clean) return null;
  const person = await run<Omit<PersonDetail, "offices" | "sources">>(
    "person_detail",
    supabase()
      .from("published_people")
      .select(
        "id,slug,full_name,preferred_name,community,community_note,biography,is_deceased,is_verified,portrait_key,portrait_alt,portrait_credit",
      )
      .eq("slug", clean)
      .maybeSingle(),
  );
  if (!person) return null;
  // Offices and sources fail loudly (typed errors) instead of silently
  // rendering an empty record that looks complete.
  const [offices, sources] = await Promise.all([
    rows<PersonDetail["offices"][number]>(
      "person_offices",
      supabase()
        .from("people_offices")
        .select("id,title,institution,term_start,term_end,is_current")
        .eq("person_id", person.id)
        .order("is_current", { ascending: false })
        .order("term_start", { ascending: false, nullsFirst: false }),
    ),
    rows<PersonDetail["sources"][number]>(
      "person_sources",
      supabase()
        .from("people_sources")
        .select("id,kind,citation,url")
        .eq("person_id", person.id)
        .eq("visibility", "public")
        .order("recorded_at", { ascending: false }),
    ),
  ]);
  return { ...person, offices, sources };
}

/* ---- Contact link helpers (ported from the website's lib/business-directory) ---- */

/** `wa.me` needs an international number without "+". Nigerian local numbers become 234… */
export function whatsappHref(raw: string | null): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (/^0\d{10}$/.test(digits)) digits = `234${digits.slice(1)}`;
  return /^\d{10,15}$/.test(digits) ? `https://wa.me/${digits}` : null;
}

/** `tel:` keeps a leading + and digits only; fewer than 7 digits is not dialable. */
export function telHref(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/(?!^\+)[^\d]/g, "");
  return cleaned.replace(/\D/g, "").length >= 7 ? `tel:${cleaned}` : null;
}

/** Only absolute http(s) URLs become website buttons. */
export function safeWebsite(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function directionsHref(address: string | null, area: string | null): string | null {
  const place = [address, area && !/^online$/i.test(area) ? area : null].filter(Boolean).join(", ");
  return place
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`
    : null;
}

/** A business on the Ads desk carousel (staff choose and order them). */
export type SponsoredBusiness = { businessId: string; slug: string; name: string; category: string | null; area: string | null; description: string | null; logoKey: string | null };

/**
 * The "Sponsored" carousel — the same public view (business_ad_carousel) the
 * website's sponsor banners read, in the order the Ads desk set. Only active
 * slots on published listings appear; an error simply hides the carousel.
 */
export async function fetchSponsoredBusinesses(limit = 8): Promise<SponsoredBusiness[]> {
  type Row = { business_id: string | null; slug: string | null; name: string | null; category_label: string | null; area: string | null; description: string | null; logo_key: string | null };
  const list = await rows<Row>(
    "sponsored_businesses",
    supabase().from("business_ad_carousel").select("business_id,slug,name,category_label,area,description,logo_key").order("position", { ascending: true }).limit(Math.max(1, Math.min(limit, 20))),
  );
  return list
    .filter((row): row is Row & { business_id: string; slug: string; name: string } => Boolean(row.business_id && row.slug && row.name))
    .map((row) => ({ businessId: row.business_id, slug: row.slug, name: row.name, category: row.category_label, area: row.area, description: row.description, logoKey: row.logo_key }));
}
