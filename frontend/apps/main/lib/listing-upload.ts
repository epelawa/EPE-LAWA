import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Photos for a new listing are uploaded one by one right after the listing is
 * saved (a single request with ten photos would pass Vercel's 4.5 MB body
 * limit). The submit route hands the app a short-lived token tied to that one
 * listing, so guests can attach their photos too without an account. Signed
 * with the server's form secret; nothing is stored.
 */
const TTL_MS = 2 * 60 * 60 * 1000;

function secret(): string | null {
  const value = process.env.FORM_RATE_SECRET || process.env.SUPPORT_LINK_SECRET || "";
  return value.length >= 16 ? value : null;
}

export function listingUploadToken(businessId: string, now = Date.now()): string | null {
  const key = secret();
  if (!key) return null;
  const expires = Math.floor((now + TTL_MS) / 1000);
  const mac = createHmac("sha256", key).update(`listing-photos:${businessId}:${expires}`).digest("base64url").slice(0, 32);
  return `${expires}.${mac}`;
}

export function listingUploadTokenValid(businessId: string, token: unknown, now = Date.now()): boolean {
  const key = secret();
  if (!key || typeof token !== "string" || token.length > 80) return false;
  const [expiresRaw, mac] = token.split(".");
  const expires = Number(expiresRaw);
  if (!Number.isInteger(expires) || !mac || expires * 1000 < now) return false;
  const expected = createHmac("sha256", key).update(`listing-photos:${businessId}:${expires}`).digest("base64url").slice(0, 32);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Listing plan choice sent by the app with the submission. */
export type PlanChoice = { planId: string | null; addons: string[]; promo: string | null; custom: string | null; startMode: "on_approval" | "scheduled"; startAt: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parsePlanChoice(raw: unknown): PlanChoice | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const planId = typeof value.planId === "string" && UUID.test(value.planId) ? value.planId : null;
  const custom = typeof value.custom === "string" && value.custom.trim() ? value.custom.trim().slice(0, 1000) : null;
  if (!planId && !custom) return null;
  const addons = Array.isArray(value.addons) ? value.addons.filter((id): id is string => typeof id === "string" && UUID.test(id)).slice(0, 10) : [];
  const promo = typeof value.promo === "string" && /^[A-Za-z0-9_-]{3,24}$/.test(value.promo.trim()) ? value.promo.trim().toUpperCase() : null;
  const startAt = typeof value.startAt === "string" && !Number.isNaN(Date.parse(value.startAt)) ? new Date(value.startAt).toISOString() : null;
  const startMode = value.startMode === "scheduled" && startAt ? "scheduled" : "on_approval";
  return { planId, addons, promo, custom, startMode, startAt: startMode === "scheduled" ? startAt : null };
}

export function parsePoint(raw: unknown): { lat: number; lng: number } | null {
  if (!raw || typeof raw !== "object") return null;
  const { lat, lng } = raw as { lat?: unknown; lng?: unknown };
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}
