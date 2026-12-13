import type { PublicArea } from "./public-refresh";

/**
 * Areas the database may ask the website to refresh (see migration
 * 20270203090000_public_page_refresh.sql). Anything else in the list is ignored.
 */
const DB_AREAS: Readonly<Record<string, PublicArea>> = { stores: "stores", business: "business" };

export function publicAreasFromDatabase(value: unknown): PublicArea[] {
  if (!Array.isArray(value)) return [];
  const areas = new Set<PublicArea>();
  for (const item of value) {
    if (typeof item === "string" && Object.hasOwn(DB_AREAS, item)) areas.add(DB_AREAS[item]);
  }
  return [...areas];
}

/** Same shape as the codes the database generates: 64 lowercase hex characters. */
export const REFRESH_NONCE = /^[a-f0-9]{64}$/;
