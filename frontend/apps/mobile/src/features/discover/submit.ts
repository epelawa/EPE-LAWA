/**
 * "Add your business" — the same listing form as epelawa.com/business-directory/submit.
 * Validation mirrors the website's server action (which re-checks everything);
 * the logo is picked from the phone, squared and compressed here (≈100–300 KB)
 * and stored in the site's media bucket by /api/mobile/business/submit.
 */
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { siteRequest } from "../../lib/http";
import { rows, supabase } from "../../lib/supabase";
import { AppError } from "../../lib/errors";
import { MAX_PHOTOS, uploadListingPhotos, type DraftPhoto } from "../listings/api";
import { watInputToIso } from "../listings/format";

export type SubmitCategory = { id: string; slug: string; label: string };
export const WEEK = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Day = (typeof WEEK)[number];
export type DayHours = { open: boolean; from: string; to: string };

export type BusinessDraft = {
  name: string;
  category_id: string;
  description: string;
  area: string;
  address: string;
  landmark: string;
  phone: string;
  whatsapp: string;
  email: string;
  website: string;
  submitter_name: string;
  submitter_email: string;
  hours: Record<Day, DayHours>;
  logoUri: string | null;
  /** 1–10 listing photos, in display order. */
  photos: DraftPhoto[];
  coverKey: string | null;
  /** Map pin (from "Use my location"), optional. */
  point: { lat: number; lng: number } | null;
  plan: PlanDraft;
};

export type PlanDraft = {
  planId: string | null;
  addons: string[];
  promo: string;
  /** "Custom / Negotiate": no fixed plan, the owner describes what they want. */
  negotiate: boolean;
  custom: string;
  startMode: "on_approval" | "scheduled";
  /** WAT date and time typed by the owner (YYYY-MM-DD, HH:MM). */
  startDate: string;
  startTime: string;
};

export function emptyPlan(): PlanDraft {
  return { planId: null, addons: [], promo: "", negotiate: false, custom: "", startMode: "on_approval", startDate: "", startTime: "09:00" };
}

export function emptyDraft(): BusinessDraft {
  const hours = Object.fromEntries(WEEK.map((day) => [day, { open: day !== "sunday", from: "08:00", to: "18:00" }])) as Record<Day, DayHours>;
  return { name: "", category_id: "", description: "", area: "", address: "", landmark: "", phone: "", whatsapp: "", email: "", website: "", submitter_name: "", submitter_email: "", hours, logoUri: null, photos: [], coverKey: null, point: null, plan: emptyPlan() };
}

export async function fetchSubmitCategories(): Promise<SubmitCategory[]> {
  return rows<SubmitCategory>("business_categories", supabase().from("business_categories").select("id,slug,label").eq("is_active", true).order("sort_order").order("label").limit(100));
}

const PHONE = /^\+?[0-9][0-9 ()-]{6,19}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;

/** Field → message, same limits as the website. `guest` asks for the submitter's contact. */
export function validateDraft(d: BusinessDraft, guest: boolean, now = Date.now()): Partial<Record<keyof BusinessDraft | "hours", string>> {
  const e: Partial<Record<keyof BusinessDraft | "hours", string>> = {};
  if (!d.photos.length) e.photos = "Add at least one photo of the business.";
  else if (d.photos.length > MAX_PHOTOS) e.photos = "A listing can have up to 10 photos.";
  if (!d.plan.negotiate && !d.plan.planId) e.plan = "Choose how long the listing should run, or pick Custom / Negotiate.";
  else if (d.plan.negotiate && d.plan.custom.trim().length < 5) e.plan = "Tell the admin what you need (at least a few words).";
  else if (d.plan.startMode === "scheduled") {
    const at = watInputToIso(d.plan.startDate, d.plan.startTime);
    if (!at) e.plan = "Enter the start date as YYYY-MM-DD and the time as HH:MM (WAT).";
    else if (Date.parse(at) < now) e.plan = "The start time is in the past.";
  }
  if (d.name.trim().length < 2 || d.name.trim().length > 160) e.name = "Enter the business name (2–160 characters).";
  if (!d.category_id) e.category_id = "Choose a category.";
  if (d.description.length > 4000) e.description = "Keep the description under 4000 characters.";
  if (d.area.length > 160) e.area = "Too long.";
  if (d.address.length > 300) e.address = "Too long.";
  if (d.landmark.length > 200) e.landmark = "Too long.";
  if (d.phone.trim() && !PHONE.test(d.phone.trim())) e.phone = "Enter a valid phone number, e.g. 0803 123 4567.";
  if (d.whatsapp.trim() && !PHONE.test(d.whatsapp.trim())) e.whatsapp = "Enter a valid WhatsApp number.";
  if (d.email.trim() && !EMAIL.test(d.email.trim())) e.email = "Enter a valid email address.";
  if (d.website.trim()) {
    const site = d.website.trim();
    if (!/^https:\/\/[^\s/$.?#].[^\s]*$/i.test(site)) e.website = "Websites must start with https://";
  }
  if (WEEK.some((day) => d.hours[day].open && (!TIME.test(d.hours[day].from) || !TIME.test(d.hours[day].to)))) e.hours = "Use 24-hour times like 08:00 and 18:30.";
  if (guest) {
    if (d.submitter_name.trim().length < 2 || d.submitter_name.trim().length > 100) e.submitter_name = "Enter your name so our team can reply.";
    if (!EMAIL.test(d.submitter_email.trim())) e.submitter_email = "Enter your email so our team can reply.";
  }
  return e;
}

const pad = (t: string) => t.replace(/^(\d):/, "0$1:");

export type SubmitResult = {
  message: string;
  id: string | null;
  order: { id: string; reference: string; total_kobo: number; status: string } | null;
  photosFailed: number;
};

export async function submitBusinessListing(d: BusinessDraft, accessToken: string | null, onPhotoProgress?: (done: number, total: number) => void): Promise<SubmitResult> {
  let logo: string | undefined;
  if (d.logoUri) {
    const small = await manipulateAsync(d.logoUri, [{ resize: { width: 640 } }], { compress: 0.82, format: SaveFormat.JPEG, base64: true });
    if (!small.base64) throw new AppError("invalid", "business_submit", { serverMessage: "That logo could not be read. Choose another image." });
    logo = `data:image/jpeg;base64,${small.base64}`;
  }
  const hours = Object.fromEntries(WEEK.filter((day) => d.hours[day].open).map((day) => [day, `${pad(d.hours[day].from)}–${pad(d.hours[day].to)}`]));
  const startAt = d.plan.startMode === "scheduled" ? watInputToIso(d.plan.startDate, d.plan.startTime) : null;
  const result = await siteRequest<{ ok?: boolean; message?: string; id?: string | null; order?: SubmitResult["order"]; uploadToken?: string | null }>("/api/mobile/business/submit", {
    method: "POST",
    accessToken: accessToken ?? undefined,
    timeoutMs: 45_000,
    source: "business_submit",
    body: {
      name: d.name.trim(),
      category_id: d.category_id,
      description: d.description.trim(),
      area: d.area.trim(),
      address: d.address.trim(),
      landmark: d.landmark.trim(),
      phone: d.phone.trim(),
      whatsapp: d.whatsapp.trim(),
      email: d.email.trim(),
      website: d.website.trim(),
      submitter_name: d.submitter_name.trim(),
      submitter_email: d.submitter_email.trim(),
      hours,
      ...(logo ? { logo } : {}),
      ...(d.point ? { point: d.point } : {}),
      plan: {
        planId: d.plan.negotiate ? null : d.plan.planId,
        addons: d.plan.negotiate ? [] : d.plan.addons,
        promo: d.plan.negotiate ? null : d.plan.promo.trim() || null,
        custom: d.plan.negotiate ? d.plan.custom.trim() : null,
        startMode: startAt ? "scheduled" : "on_approval",
        startAt,
      },
    },
  });
  if (!result.ok || !result.data?.ok) {
    throw new AppError(result.status === 429 ? "rate_limited" : "invalid", "business_submit", {
      serverMessage: result.data?.message ?? "Your listing could not be sent. Check your connection and try again — nothing was published.",
    });
  }
  const id = result.data.id ?? null;
  let photosFailed = 0;
  if (id && d.photos.length) {
    photosFailed = await uploadListingPhotos(id, result.data.uploadToken ?? null, accessToken, d.photos, d.coverKey, onPhotoProgress);
  }
  return { message: result.data.message ?? "Submission received. Your listing awaits staff review.", id, order: result.data.order ?? null, photosFailed };
}
