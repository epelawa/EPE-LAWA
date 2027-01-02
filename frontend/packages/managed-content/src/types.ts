export const MANAGED_CONTENT_KINDS = ["announcement", "update", "tour"] as const;
export const MANAGED_CONTENT_STATUSES = ["draft", "published", "paused", "archived"] as const;
export const MANAGED_CONTENT_VISIBILITIES = ["public", "members", "staff"] as const;
export const MANAGED_CONTENT_PLATFORMS = ["web", "android", "ios"] as const;
export const MANAGED_CONTENT_AUDIENCES = ["everyone", "members", "staff"] as const;
export const MANAGED_CONTENT_STATES = ["dismissed", "read", "started", "completed", "skipped"] as const;

export type ManagedContentKind = (typeof MANAGED_CONTENT_KINDS)[number];
export type ManagedContentStatus = (typeof MANAGED_CONTENT_STATUSES)[number];
export type ManagedContentVisibility = (typeof MANAGED_CONTENT_VISIBILITIES)[number];
export type ManagedContentPlatform = (typeof MANAGED_CONTENT_PLATFORMS)[number];
export type ManagedContentAudience = (typeof MANAGED_CONTENT_AUDIENCES)[number];
export type ManagedContentState = (typeof MANAGED_CONTENT_STATES)[number];

export type ManagedContentBlock = { type: "paragraph" | "heading"; text: string };
export type ManagedContentMedia = { image_key?: string; image_alt?: string; video_url?: string; video_key?: string; animation_key?: string; caption?: string };
export type ManagedContentAction = { label: string; href: string };

export type ManagedContentPayload = {
  kind: ManagedContentKind;
  slug: string;
  title: string;
  subtitle?: string;
  body?: ManagedContentBlock[];
  media?: ManagedContentMedia;
  action?: ManagedContentAction;
  status?: ManagedContentStatus;
  visibility?: ManagedContentVisibility;
  publish_at?: string | null;
  expires_at?: string | null;
  platform?: ManagedContentPlatform[];
  audience?: ManagedContentAudience[];
  version?: string | null;
  min_version?: string | null;
  featured?: boolean;
  revision?: number;
};

export type ManagedContentRow = {
  id: string;
  kind: ManagedContentKind;
  slug: string;
  title: string;
  subtitle: string;
  body: ManagedContentBlock[];
  media: ManagedContentMedia;
  action: ManagedContentAction | Record<string, never>;
  status: ManagedContentStatus;
  visibility: ManagedContentVisibility;
  publish_at: string;
  expires_at: string | null;
  media_expires_at?: string | null;
  platform: ManagedContentPlatform[];
  audience: ManagedContentAudience[];
  version: string | null;
  min_version: string | null;
  featured: boolean;
  revision: number;
  created_at: string;
  updated_at: string;
};
