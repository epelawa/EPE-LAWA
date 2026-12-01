/**
 * Discover queries (master prompt Part 9). Businesses and people read the same
 * public, security-invoker views the website reads — `published_businesses`
 * (verified-first sort, website's search fields), `business_categories`,
 * `published_people`, `people_offices` and `people_sources`. Link helpers are
 * ported from the website's lib/business-directory so a dead number or a
 * non-https website never becomes a button.
 */
import { supabase } from "../../lib/supabase";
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
  "id,slug,name,category_slug,category_label,description,area,address,landmark,phone,whatsapp,email,website,is_verified,logo_key";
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
  const { data, error } = await supabase()
    .from("business_categories")
    .select("slug,label")
    .eq("is_active", true)
    .order("sort_order")
    .order("label")
    .limit(100);
  if (error) throw new Error(`business_categories_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as BusinessCategory[];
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
  const { data, error } = await list;
  if (error) throw new Error(`business_search_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as BusinessListItem[];
}

export async function fetchBusinessBySlug(slug: string): Promise<BusinessDetail | null> {
  const clean = slug.trim().slice(0, 120);
  if (!clean) return null;
  const { data, error } = await supabase()
    .from("published_businesses")
    .select(PROFILE_COLUMNS)
    .eq("slug", clean)
    .maybeSingle();
  if (error) throw new Error(`business_detail_failed:${error.code ?? "unknown"}`);
  return (data as BusinessDetail) ?? null;
}

export async function fetchPeopleDirectory(page: number): Promise<PersonListItem[]> {
  const from = Math.max(0, page) * DISCOVER_PAGE_SIZE;
  const { data, error } = await supabase()
    .from("published_people")
    .select(PERSON_COLUMNS)
    .order("full_name", { ascending: true })
    .order("id", { ascending: true })
    .range(from, from + DISCOVER_PAGE_SIZE - 1);
  if (error) throw new Error(`people_directory_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as PersonListItem[];
}

export async function searchPeople(q: string): Promise<PersonListItem[]> {
  const term = searchTerm(q);
  if (!term) return [];
  const { data, error } = await supabase()
    .from("published_people")
    .select(PERSON_COLUMNS)
    .or(orIlikeContains(["full_name", "preferred_name"], term))
    .order("full_name", { ascending: true })
    .order("id", { ascending: true })
    .limit(25);
  if (error) throw new Error(`people_search_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as PersonListItem[];
}

export async function fetchPersonBySlug(slug: string): Promise<PersonDetail | null> {
  const clean = slug.trim().slice(0, 120);
  if (!clean) return null;
  const { data, error } = await supabase()
    .from("published_people")
    .select(
      "id,slug,full_name,preferred_name,community,community_note,biography,is_deceased,is_verified,portrait_key,portrait_alt,portrait_credit",
    )
    .eq("slug", clean)
    .maybeSingle();
  if (error) throw new Error(`person_detail_failed:${error.code ?? "unknown"}`);
  if (!data) return null;
  const person = data as Omit<PersonDetail, "offices" | "sources">;
  const [offices, sources] = await Promise.all([
    supabase()
      .from("people_offices")
      .select("id,title,institution,term_start,term_end,is_current")
      .eq("person_id", person.id)
      .order("is_current", { ascending: false })
      .order("term_start", { ascending: false, nullsFirst: false }),
    supabase()
      .from("people_sources")
      .select("id,kind,citation,url")
      .eq("person_id", person.id)
      .eq("visibility", "public")
      .order("recorded_at", { ascending: false }),
  ]);
  return {
    ...person,
    offices: (offices.data ?? []) as PersonDetail["offices"],
    sources: (sources.data ?? []) as PersonDetail["sources"],
  };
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
