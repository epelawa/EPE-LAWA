import {
  MANAGED_CONTENT_AUDIENCES,
  MANAGED_CONTENT_KINDS,
  MANAGED_CONTENT_PLATFORMS,
  MANAGED_CONTENT_STATUSES,
  MANAGED_CONTENT_VISIBILITIES,
  type ManagedContentAudience,
  type ManagedContentKind,
  type ManagedContentPayload,
  type ManagedContentPlatform,
  type ManagedContentRow,
  type ManagedContentStatus,
  type ManagedContentVisibility,
} from "./types";

export type ManagedContentFormData = { get(key: string): unknown };

function text(data: ManagedContentFormData, key: string): string {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function jsonField(data: ManagedContentFormData, key: string, fallback: unknown): unknown {
  const raw = text(data, key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`${key}_invalid`);
  }
}

function listField<T extends string>(data: ManagedContentFormData, key: string, allowed: readonly T[]): T[] {
  const values = text(data, key).split(",").map((value) => value.trim()).filter(Boolean);
  if (values.some((value) => !allowed.includes(value as T))) throw new Error(`${key}_invalid`);
  return values as T[];
}

function requiredOneOf<T extends string>(value: string, allowed: readonly T[], fallback: T, key: string): T {
  const candidate = value || fallback;
  if (!allowed.includes(candidate as T)) throw new Error(`${key}_invalid`);
  return candidate as T;
}

function actionField(data: ManagedContentFormData): ManagedContentPayload["action"] {
  const value = jsonField(data, "action", undefined);
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("action_invalid");
  const candidate = value as Record<string, unknown>;
  if (candidate.label === undefined && candidate.href === undefined) return undefined;
  if (typeof candidate.label !== "string" || typeof candidate.href !== "string") throw new Error("action_invalid");
  const label = candidate.label.trim();
  const href = candidate.href.trim();
  if (!label || !href) throw new Error("action_invalid");
  return { label, href };
}

function actionFromRow(value: ManagedContentRow["action"]): ManagedContentPayload["action"] {
  if (!value || typeof value !== "object") return undefined;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.label !== "string" || typeof candidate.href !== "string") return undefined;
  return { label: candidate.label, href: candidate.href };
}

export function parseManagedContentForm(data: ManagedContentFormData): ManagedContentPayload {
  const kind = requiredOneOf(text(data, "kind"), MANAGED_CONTENT_KINDS, "announcement", "kind") as ManagedContentKind;
  const status = requiredOneOf(text(data, "status"), MANAGED_CONTENT_STATUSES, "draft", "status") as ManagedContentStatus;
  const visibility = requiredOneOf(text(data, "visibility"), MANAGED_CONTENT_VISIBILITIES, "public", "visibility") as ManagedContentVisibility;
  const slug = text(data, "slug");
  const title = text(data, "title");
  if (!slug || !title) throw new Error("required_fields");
  const revision = text(data, "revision");
  return {
    kind,
    slug,
    title,
    subtitle: text(data, "subtitle"),
    body: jsonField(data, "body", []) as ManagedContentPayload["body"],
    media: jsonField(data, "media", {}) as ManagedContentPayload["media"],
    action: actionField(data),
    status,
    visibility,
    publish_at: text(data, "publish_at") || null,
    expires_at: text(data, "expires_at") || null,
    platform: listField<ManagedContentPlatform>(data, "platform", MANAGED_CONTENT_PLATFORMS),
    audience: listField<ManagedContentAudience>(data, "audience", MANAGED_CONTENT_AUDIENCES),
    version: text(data, "version") || null,
    min_version: text(data, "min_version") || null,
    featured: ["on", "true", "1"].includes(text(data, "featured").toLowerCase()),
    revision: revision ? Number(revision) : undefined,
  };
}

export function managedContentPayloadFromRow(row: ManagedContentRow): ManagedContentPayload {
  return {
    kind: row.kind,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle,
    body: row.body,
    media: row.media,
    action: actionFromRow(row.action),
    status: row.status,
    visibility: row.visibility,
    publish_at: row.publish_at,
    expires_at: row.expires_at,
    platform: row.platform,
    audience: row.audience,
    version: row.version,
    min_version: row.min_version,
    featured: row.featured,
    revision: row.revision,
  };
}

export function managedContentPlatformEligible(platform: unknown, current: string): boolean {
  if (platform === null || platform === undefined) return true;
  if (!Array.isArray(platform)) return false;
  const values = platform.filter((value): value is string => typeof value === "string");
  return values.length === 0 || values.includes(current);
}

export function managedContentAudienceEligible(audience: unknown, member: boolean): boolean {
  if (!Array.isArray(audience)) return false;
  const values = audience.filter((value): value is string => typeof value === "string");
  if (values.includes("staff")) return false;
  return values.includes("everyone") || (member && values.includes("members"));
}

export function managedContentVersionEligible(current: string, version?: string | null, minVersion?: string | null): boolean {
  if (!current) return false;
  if (version && compareManagedContentVersions(current, version) < 0) return false;
  if (minVersion && compareManagedContentVersions(current, minVersion) < 0) return false;
  return true;
}

export function compareManagedContentVersions(left: string, right: string): number {
  const parse = (value: string) => value.split(".").map((part) => Number(part) || 0);
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference) return difference < 0 ? -1 : 1;
  }
  return 0;
}

export function managedContentVideoEmbedUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (host === "www.youtube.com" && url.pathname === "/watch") {
      const id = url.searchParams.get("v") ?? "";
      return /^[A-Za-z0-9_-]{1,100}$/.test(id) ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
      return /^[A-Za-z0-9_-]{1,100}$/.test(id) ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (host === "player.vimeo.com") {
      const match = url.pathname.match(/^\/video\/([0-9]{1,20})$/);
      return match ? `https://player.vimeo.com/video/${match[1]}` : null;
    }
    if ((host === "epelawa.com" || host === "www.epelawa.com") && url.pathname.endsWith(".mp4")) return value;
    return null;
  } catch {
    return null;
  }
}
