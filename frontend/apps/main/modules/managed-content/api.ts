import "server-only";
import { publicDb } from "../../lib/supabase-public";
import { buildOrTimestampWindow } from "../../lib/postgrest-search";
import { managedContentAudienceEligible, managedContentPlatformEligible, managedContentVersionEligible, type ManagedContentKind, type ManagedContentRow } from "@epelawa/managed-content";

const COLUMNS = "id,kind,slug,title,subtitle,body,media,action,status,visibility,publish_at,expires_at,media_expires_at,platform,audience,version,min_version,featured,revision,created_at,updated_at";

export type ManagedContentListResult =
  | { state: "ok"; items: ManagedContentRow[] }
  | { state: "error"; items: [] };

export async function getManagedContent(
  kind?: ManagedContentKind,
  options: { featured?: boolean; limit?: number; now?: number } = {},
): Promise<ManagedContentListResult> {
  const now = new Date(options.now ?? Date.now()).toISOString();
  const limit = Math.max(1, Math.min(50, Math.trunc(options.limit ?? 20)));
  try {
    let query = publicDb().from("managed_content").select(COLUMNS)
      .eq("status", "published")
      .eq("visibility", "public")
      .lte("publish_at", now)
      .or(buildOrTimestampWindow("expires_at", now))
      .or(buildOrTimestampWindow("media_expires_at", now))
      .order("publish_at", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(limit);
    if (kind) query = query.eq("kind", kind);
    if (options.featured) query = query.eq("featured", true);
    const result = await query;
    if (result.error) return { state: "error", items: [] };
    return { state: "ok", items: ((result.data ?? []) as ManagedContentRow[]).filter((row) => managedContentPlatformEligible(row.platform, "web") && managedContentAudienceEligible(row.audience, false)) };
  } catch {
    return { state: "error", items: [] };
  }
}

export async function getManagedContentBySlug(
  slug: string,
  kind: ManagedContentKind,
): Promise<{ state: "ok"; item: ManagedContentRow | null } | { state: "error"; item: null }> {
  try {
    const now = new Date().toISOString();
    const result = await publicDb().from("managed_content").select(COLUMNS)
      .eq("kind", kind)
      .eq("slug", slug)
      .eq("status", "published")
      .eq("visibility", "public")
      .lte("publish_at", now)
      .or(buildOrTimestampWindow("expires_at", now))
      .or(buildOrTimestampWindow("media_expires_at", now))
      .maybeSingle();
    if (result.error) return { state: "error", item: null };
    const item = (result.data as ManagedContentRow | null) ?? null;
    return { state: "ok", item: item && managedContentPlatformEligible(item.platform, "web") && managedContentAudienceEligible(item.audience, false) ? item : null };
  } catch {
    return { state: "error", item: null };
  }
}
