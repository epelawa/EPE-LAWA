/**
 * Pay-per-duration listings: pure helpers shared by the owner and admin screens.
 * Amounts are integer kobo; times are shown in West Africa Time (Africa/Lagos,
 * UTC+1, no daylight saving) and the clock is always the server's (server_time()).
 */

export const WAT_OFFSET_MS = 60 * 60 * 1000;

export type OrderStatus =
  | "submitted" | "in_discussion" | "awaiting_payment" | "paid" | "scheduled" | "live" | "expiring_soon"
  | "expired" | "paused" | "changes_requested" | "rejected" | "cancelled";

/** The owner-facing status flow, in order (pause / changes / reject sit outside it). */
export const STATUS_FLOW: OrderStatus[] = ["submitted", "in_discussion", "awaiting_payment", "paid", "live", "expiring_soon", "expired"];

const LABELS: Record<OrderStatus, string> = {
  submitted: "Submitted",
  in_discussion: "In discussion",
  awaiting_payment: "Awaiting payment",
  paid: "Paid",
  scheduled: "Approved · starts soon",
  live: "Approved (Live)",
  expiring_soon: "Expiring soon",
  expired: "Expired",
  paused: "Paused",
  changes_requested: "Changes requested",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

export function orderStatusLabel(status: string): string {
  return LABELS[status as OrderStatus] ?? status;
}

export function orderStatusTone(status: string): StatusTone {
  switch (status) {
    case "live": case "paid": case "scheduled": return "success";
    case "expiring_soon": case "awaiting_payment": case "changes_requested": case "paused": return "warning";
    case "rejected": case "expired": case "cancelled": return "danger";
    case "in_discussion": return "info";
    default: return "neutral";
  }
}

/** ₦12,500 (kobo in, naira out). Whole naira are shown without decimals. */
export function naira(kobo: number | null | undefined): string {
  const value = Math.max(0, Math.round(Number(kobo) || 0));
  const whole = Math.floor(value / 100);
  const rest = value % 100;
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `₦${grouped}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}

/** "₦12,500" → 1250000 kobo. Accepts commas, spaces and an optional ₦/N. Null when not a number. */
export function parseNaira(text: string): number | null {
  const clean = text.replace(/[₦N,\s]/gi, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** 24 → "24 hours", 168 → "1 week", 720 → "1 month", 8760 → "12 months". */
export function durationLabel(hours: number | null | undefined): string {
  const h = Math.max(0, Math.round(Number(hours) || 0));
  if (!h) return "Custom";
  if (h < 48) return `${h} hours`;
  if (h % 8760 === 0) return h === 8760 ? "12 months" : `${h / 8760} years`;
  if (h >= 4380 && h % 730 < 24) return `${Math.round(h / 730)} months`;
  if (h % 720 === 0) return h === 720 ? "1 month" : `${h / 720} months`;
  if (h % 168 === 0) return h === 168 ? "1 week" : `${h / 168} weeks`;
  if (h % 24 === 0) return `${h / 24} days`;
  return `${h} hours`;
}

/** A date in WAT: "14 Jan 2027, 09:30 WAT". */
export function watDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "—";
  const d = new Date(time + WAT_OFFSET_MS);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hh}:${mm} WAT`;
}

/** "2027-01-14" + "09:30" typed in WAT → ISO instant. Null when invalid. */
export function watInputToIso(date: string, time: string): string | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const tm = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time.trim());
  if (!dm || !tm) return null;
  const utc = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2])) - WAT_OFFSET_MS;
  const check = new Date(utc + WAT_OFFSET_MS);
  if (check.getUTCDate() !== Number(dm[3]) || check.getUTCMonth() !== Number(dm[2]) - 1) return null;
  return new Date(utc).toISOString();
}

/** "3d 4h left", "5h 12m left", "12m left", "Ended". `now` is the server-corrected clock. */
export function countdown(endsAt: string | null | undefined, now: number): string {
  if (!endsAt) return "";
  const left = Date.parse(endsAt) - now;
  if (Number.isNaN(left)) return "";
  if (left <= 0) return "Ended";
  const minutes = Math.floor(left / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
}

/** Server time minus phone time, so countdowns use the server's WAT clock even if the phone is wrong. */
export function clockSkew(serverIso: string | null | undefined, phoneNow = Date.now()): number {
  const server = serverIso ? Date.parse(serverIso) : NaN;
  return Number.isNaN(server) ? 0 : server - phoneNow;
}

/** Digits only, Nigerian local numbers turned international: 0803… → 234803…. */
export function waNumber(raw: string | null | undefined): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length < 8) return null;
  if (digits.startsWith("0") && digits.length === 11) return `234${digits.slice(1)}`;
  return digits;
}

/** https://wa.me/<number>?text=<message>, or null without a usable number. */
export function waLink(number: string | null | undefined, message: string): string | null {
  const to = waNumber(number);
  return to ? `https://wa.me/${to}?text=${encodeURIComponent(message)}` : null;
}

export type OrderSummary = {
  reference: string;
  businessName: string;
  planName: string | null;
  durationHours: number | null;
  totalKobo: number;
  startMode: "on_approval" | "scheduled";
  startAt: string | null;
  custom?: string | null;
};

/** The owner's prefilled "Chat with Admin on WhatsApp" message. */
export function ownerWhatsAppMessage(order: OrderSummary): string {
  const plan = order.planName ? `${order.planName} (${durationLabel(order.durationHours)})` : "a custom plan";
  const start = order.startMode === "scheduled" && order.startAt ? `starting ${watDateTime(order.startAt)}` : "starting as soon as it is approved";
  const price = order.planName ? ` Quoted price: ${naira(order.totalKobo)}.` : "";
  const custom = order.custom ? ` My request: ${order.custom}` : "";
  return `Hello Epe Lawa admin, I just submitted my business listing "${order.businessName}" (ref ${order.reference}) for ${plan}, ${start}.${price}${custom} I'd like to finalise the price and payment.`;
}

/** The admin's prefilled message to the owner (exact wording from the brief). */
export function adminWhatsAppMessage(ownerName: string | null | undefined, businessName: string): string {
  const name = ownerName && ownerName.trim() ? ownerName.trim() : "there";
  return `Hello ${name}, this is Epe Lawa admin. We're reviewing your business listing '${businessName}' and would like to verify a few details before approval.`;
}

/** CSV with quoted cells (Excel/Sheets friendly). */
export function toCsv(rows: Array<Record<string, unknown>>, columns: string[]): string {
  const cell = (value: unknown) => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\n\r]/.test(text) || /^[=+\-@]/.test(text) ? `"${text.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : text;
  };
  return [columns.join(","), ...rows.map((row) => columns.map((column) => cell(row[column])).join(","))].join("\n");
}

/** Owner "My Listings" tabs (swipe or tap between them). */
export const MY_LISTING_TABS = [
  { key: "all", label: "All" },
  { key: "review", label: "In review" },
  { key: "payment", label: "Payment" },
  { key: "live", label: "Live" },
  { key: "changes", label: "Needs changes" },
  { key: "ended", label: "Ended" },
] as const;
export type MyListingTab = (typeof MY_LISTING_TABS)[number]["key"];

/** Which My Listings tab a listing belongs to, from its directory status and latest order. */
export function listingLifecycle(businessStatus: string, orderStatus: string | null | undefined): Exclude<MyListingTab, "all"> {
  if (businessStatus === "rejected" || orderStatus === "changes_requested" || orderStatus === "rejected") return "changes";
  if (orderStatus === "expired" || orderStatus === "cancelled" || businessStatus === "archived") return "ended";
  if (orderStatus === "live" || orderStatus === "expiring_soon" || orderStatus === "scheduled" || orderStatus === "paused") return "live";
  if (orderStatus === "awaiting_payment" || orderStatus === "paid" || orderStatus === "in_discussion") return "payment";
  if (businessStatus === "published" && !orderStatus) return "live";
  return "review";
}
