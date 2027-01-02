import {
  managedContentAudienceEligible,
  managedContentPlatformEligible,
  managedContentVersionEligible,
  type ManagedContentKind,
  type ManagedContentRow,
  type ManagedContentState,
} from "@epelawa/managed-content";
import { isOfflineFailure } from "../../lib/offline-search";
import { readJson, writeJson } from "../../lib/storage";
import { rows, run, supabase } from "../../lib/supabase";

const COLUMNS = "id,kind,slug,title,subtitle,body,media,action,status,visibility,publish_at,expires_at,media_expires_at,platform,audience,version,min_version,featured,revision,created_at,updated_at";
const PUBLIC_CACHE = "managed-content-public-v1";
const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type ManagedContentQueryOptions = {
  kind?: ManagedContentKind;
  featured?: boolean;
  limit?: number;
  member?: boolean;
  platform?: "android" | "ios";
  version?: string;
  now?: Date;
  enabled?: boolean;
};

export type ManagedContentResult = { items: ManagedContentRow[]; offline: boolean };
type PublicCache = { savedAt: number; items: ManagedContentRow[] };

function eligible(row: ManagedContentRow, options: ManagedContentQueryOptions, now: Date): boolean {
  const platform = options.platform ?? "android";
  const timestamp = now.getTime();
  const publish = Date.parse(row.publish_at);
  const expires = row.expires_at ? Date.parse(row.expires_at) : null;
  const mediaExpires = row.media_expires_at ? Date.parse(row.media_expires_at) : null;
  return (options.member || row.visibility === "public")
    && managedContentPlatformEligible(row.platform, platform)
    && managedContentAudienceEligible(row.audience, Boolean(options.member))
    && (!options.version || managedContentVersionEligible(options.version, row.version, row.min_version))
    && Number.isFinite(publish) && publish <= timestamp
    && (expires === null || !Number.isFinite(expires) || expires > timestamp)
    && (mediaExpires === null || !Number.isFinite(mediaExpires) || mediaExpires > timestamp);
}

function cachedRows(value: unknown): ManagedContentRow[] {
  if (!value || typeof value !== "object") return [];
  const cache = value as Partial<PublicCache>;
  if (typeof cache.savedAt !== "number" || !Array.isArray(cache.items)) return [];
  if (Date.now() - cache.savedAt > CACHE_MAX_AGE_MS || cache.savedAt > Date.now() + 60_000) return [];
  return cache.items.filter((row): row is ManagedContentRow => Boolean(row && typeof row === "object" && typeof row.id === "string" && typeof row.kind === "string" && typeof row.slug === "string" && typeof row.title === "string"));
}

async function readPublicCache(): Promise<ManagedContentRow[]> {
  return cachedRows(await readJson<unknown>(PUBLIC_CACHE, null));
}

async function writePublicCache(items: ManagedContentRow[]): Promise<void> {
  if (items.some((row) => row.visibility !== "public" || !row.audience.includes("everyone"))) return;
  await writeJson(PUBLIC_CACHE, { savedAt: Date.now(), items } satisfies PublicCache);
}

export async function fetchManagedContent(options: ManagedContentQueryOptions = {}): Promise<ManagedContentResult> {
  const now = options.now ?? new Date();
  const limit = Math.max(1, Math.min(50, Math.trunc(options.limit ?? 20)));
  const timestamp = now.toISOString();
  let query = supabase().from("managed_content").select(COLUMNS)
    .eq("status", "published")
    .lte("publish_at", timestamp)
    .or(`expires_at.is.null,expires_at.gt.${timestamp}`)
    .or(`media_expires_at.is.null,media_expires_at.gt.${timestamp}`)
    .order("publish_at", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (options.kind) query = query.eq("kind", options.kind);
  if (options.featured) query = query.eq("featured", true);
  if (!options.member) query = query.eq("visibility", "public").contains("audience", ["everyone"]);
  try {
    const data = await rows<ManagedContentRow>("managed_content", query);
    const items = data.filter((row) => eligible(row, options, now));
    if (!options.member) await writePublicCache(items);
    return { items, offline: false };
  } catch (error) {
    if (!options.member && isOfflineFailure(error)) {
      const items = (await readPublicCache()).filter((row) => eligible(row, options, now));
      if (items.length) return { items, offline: true };
    }
    throw error;
  }
}

export async function fetchManagedContentBySlug(slug: string, kind: ManagedContentKind, options: Omit<ManagedContentQueryOptions, "kind" | "slug"> = {}): Promise<ManagedContentResult> {
  const result = await fetchManagedContent({ ...options, kind, limit: 50 });
  return { ...result, items: result.items.filter((row) => row.slug === slug).slice(0, 1) };
}

export async function markManagedContentState(contentId: string, state: ManagedContentState): Promise<void> {
  await run("managed_content_mark_state", supabase().rpc("managed_content_mark_state", { p_content_id: contentId, p_state: state }));
}

export async function getManagedContentState(contentId: string): Promise<{ state?: ManagedContentState; revision?: number }> {
  const value = await run<Record<string, unknown>>("managed_content_state_get", supabase().rpc("managed_content_state_get", { p_content_id: contentId }));
  const state = value?.state;
  const revision = value?.revision;
  return {
    state: typeof state === "string" && ["dismissed", "read", "started", "completed", "skipped"].includes(state) ? state as ManagedContentState : undefined,
    revision: typeof revision === "number" ? revision : undefined,
  };
}
