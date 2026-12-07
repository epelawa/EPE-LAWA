/**
 * Itan Ilu Mi ("the story of my town"): history stories published only by the
 * EPE LAWA team. Members read, listen, bookmark (on this phone) and share.
 */
import { create } from "zustand";
import { rows, run, supabase } from "../../lib/supabase";
import { readJson, writeJson } from "../../lib/storage";
import { publicMediaUrl } from "../../lib/media";

export type ItanImage = { key: string; alt?: string | null; caption?: string | null };
export type ItanStory = {
  id: string; slug: string; title: string; summary: string | null; body: string;
  town_id: string | null; category_id: string | null; cover_key: string | null; cover_alt: string | null;
  images: ItanImage[]; audio_url: string | null; audio_seconds: number | null; credit: string | null;
  status: "draft" | "scheduled" | "published" | "archived"; publish_at: string | null; published_at: string | null;
  is_featured: boolean; is_pinned: boolean; read_count: number; listen_count: number; created_at: string; updated_at: string;
  town?: { name: string } | null; category?: { name: string } | null;
};
export type ItanPlace = { id: string; name: string; sort_order: number; is_active: boolean };

const CARD = "id,slug,title,summary,cover_key,cover_alt,credit,published_at,publish_at,is_featured,is_pinned,read_count,audio_url,town_id,category_id,town:itan_towns(name),category:itan_categories(name)";

/** Published feed: pinned first, then newest. Filters are optional. */
export async function fetchItanFeed(filter: { townId?: string | null; categoryId?: string | null; limit?: number } = {}): Promise<ItanStory[]> {
  let query = supabase().from("itan_stories").select(CARD).in("status", ["published", "scheduled"]).lte("published_at", new Date().toISOString());
  if (filter.townId) query = query.eq("town_id", filter.townId);
  if (filter.categoryId) query = query.eq("category_id", filter.categoryId);
  return rows<ItanStory>("itan_feed", query.order("is_pinned", { ascending: false }).order("published_at", { ascending: false }).limit(filter.limit ?? 60) as never);
}

export async function fetchItanStory(slug: string): Promise<ItanStory | null> {
  return run<ItanStory>("itan_story", supabase().from("itan_stories").select("*,town:itan_towns(name),category:itan_categories(name)").eq("slug", slug.slice(0, 120)).maybeSingle() as never);
}

export async function fetchItanStoriesByIds(ids: string[]): Promise<ItanStory[]> {
  if (!ids.length) return [];
  return rows<ItanStory>("itan_saved", supabase().from("itan_stories").select(CARD).in("id", ids.slice(0, 100)).limit(100) as never);
}

export async function fetchItanPlaces(): Promise<{ towns: ItanPlace[]; categories: ItanPlace[] }> {
  const [towns, categories] = await Promise.all([
    rows<ItanPlace>("itan_towns", supabase().from("itan_towns").select("id,name,sort_order,is_active").eq("is_active", true).order("sort_order").limit(100) as never),
    rows<ItanPlace>("itan_categories", supabase().from("itan_categories").select("id,name,sort_order,is_active").eq("is_active", true).order("sort_order").limit(100) as never),
  ]);
  return { towns, categories };
}

/** Counts a read or a listen (once per open; the database ignores unpublished stories). */
export function markItanOpened(id: string, kind: "read" | "listen"): void {
  void Promise.resolve(supabase().rpc("itan_story_opened", { p_story_id: id, p_kind: kind })).catch(() => undefined);
}

export function itanMediaUrl(key: string | null | undefined): string | null {
  if (!key) return null;
  return /^https:\/\//.test(key) ? key : publicMediaUrl(key);
}

/** "12 Jan 2027" in Lagos time. */
export function itanDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" }).format(new Date(t));
}

/** Reading time from the body: ~200 words a minute. */
export function readingMinutes(body: string): number {
  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  return Math.max(1, Math.round(words / 200));
}

// ---------- bookmarks (this phone only) ----------

const FILE = "itan-bookmarks.v1";
type BookmarkStore = { ids: string[]; loaded: boolean; load: () => Promise<void>; toggle: (id: string) => boolean };

export const useItanBookmarks = create<BookmarkStore>((set, get) => ({
  ids: [],
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    const saved = await readJson<string[]>(FILE, []).catch(() => []);
    set({ ids: Array.isArray(saved) ? saved.filter((id) => typeof id === "string").slice(0, 200) : [], loaded: true });
  },
  toggle: (id) => {
    const has = get().ids.includes(id);
    const ids = has ? get().ids.filter((x) => x !== id) : [id, ...get().ids].slice(0, 200);
    set({ ids });
    void writeJson(FILE, ids).catch(() => undefined);
    return !has;
  },
}));
