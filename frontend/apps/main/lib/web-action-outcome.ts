/**
 * Reads the result of a website admin action so the Android app can show it.
 *
 * Website admin actions report back in one of three ways:
 * - they return `{ status, message }` (forms with feedback),
 * - they redirect to an admin page with the outcome in the query string
 *   (`?error=invalid`, `?radio=saved`, `?status=error&reason=revision_conflict`),
 * - they throw an Error whose message is already written for people.
 *
 * Next.js implements redirect() by throwing an error whose digest is
 * `NEXT_REDIRECT;<type>;<url>;<status>;`. Nothing here depends on Next internals
 * beyond that digest text.
 */

export type WebOutcome = { ok: boolean; message: string; code?: string; detail?: Record<string, string> };

/** Words in a redirect value that mean the action did not happen. */
const FAILURE = /(^|[-_])(fail(ed)?|denied|invalid|unavailable|conflict|linked|missing|required|past|unreadable|forbidden|error|uncertain|confirmation|note|empty|self|owner|partial|stale|large|file|unconfigured)$|^(remove|add|save|delete|confirm|missing_[a-z_]+|no-service)$/;

/** Plain sentences for the codes the website uses most. */
const MESSAGES: Record<string, string> = {
  invalid: "Some details are missing or not valid. Check the form and try again.",
  denied: "Your role does not allow this.",
  forbidden: "Your role does not allow this.",
  conflict: "Someone else changed this meanwhile. Pull down to refresh, then try again.",
  revision_conflict: "Someone else changed this meanwhile. Pull down to refresh, then try again.",
  uncertain: "We could not confirm whether it saved. Refresh the list before trying again.",
  unavailable: "The service is not available right now. Try again in a moment.",
  linked: "This is still used elsewhere, so it cannot be removed yet.",
  missing: "That item no longer exists. Pull down to refresh.",
  note: "Write a short note explaining the decision.",
  "decision-note-required": "Write a short note explaining the decision.",
  "deadline-past": "The closing date is already in the past.",
  partial: "Only part of the change was saved. Refresh and check.",
  self: "You cannot do this to your own account.",
  owner: "The owner's account cannot be changed this way.",
  confirm: "Type the confirmation word exactly as shown.",
  confirmation: "Confirm the action first.",
  unpublish_confirmation: "Confirm before unpublishing.",
  delete_confirmation: "Confirm before deleting.",
  photo_unreadable: "A photo you chose could not be read back from storage. Choose it again and save.",
  "portrait-unreadable": "The photo could not be read back from storage. Choose it again and save.",
  photos_invalid: "One of the photos is missing alt text or credit.",
  body_too_long: "The text is too long.",
  unknown_page: "That page cannot be edited.",
  empty: "Write a message first.",
  // Newsroom
  published: "The story was not published. Check your publish access, pull down to refresh and try again.",
  unpublished: "The story could not be unpublished. Pull down to refresh and try again.",
  save: "The story could not be saved. It may have changed; pull down to refresh first.",
  revise: "The correction could not be saved. Pull down to refresh and try again.",
  delete: "The story could not be deleted. Pull down to refresh and try again.",
  tags: "Topics must be 2 to 40 characters each, 12 at most.",
  breaking: "The breaking label could not be changed. Pull down to refresh and try again.",
  cover: "Check the cover photo: its source page and licence link, if given, must be https links.",
  publish_denied: "Your role cannot publish stories.",
  stale: "This changed meanwhile, or is no longer waiting. Pull down to refresh.",
  correction_stale: "This request changed meanwhile. Pull down to refresh.",
  missing_public_text: "Publishing needs the public text (20+ characters) and a citation (3+ characters).",
  "no-service": "The storage service key is not set on the website, so storage jobs cannot run.",
  too_large: "That photo is too large.",
  invalid_file: "That file type cannot be used.",
  storage_failed: "The photo could not be stored right now. Try again in a moment.",
  unconfigured: "Photo storage is not connected yet.",
  // Broadcasters
  "photo-too-large": "The photo is larger than 10 MB. Choose a smaller one.",
  "photo-invalid": "Photos must be JPEG, PNG, WebP or AVIF images.",
  "photo-alt-required": "Describe the photo (at least 3 characters) so it can be published.",
  "photo-failed": "The photo could not be stored right now. Try again later, or save without a photo.",
  "photo-unreadable": "The photo could not be read back from storage. Choose it again and save.",
  // Map places (gazetteer)
  place_name_required: "Enter the place name.",
  place_coordinates_pair: "Enter both latitude and longitude, or neither.",
  location_outside_epe_division: "That point is outside Epe Division (latitude 6.4–6.76, longitude 3.6–4.37).",
  place_not_found: "That place no longer exists. Pull down to refresh.",
  place_merged: "That place was merged into another one; edit the kept place instead.",
  place_retired: "A retired place can't be published. Change its verification status first.",
  place_has_no_location: "This place has no point to confirm. Enter latitude and longitude first.",
  invalid_merge_target: "Merge target not found. Enter the slug of the place to keep.",
  invalid_values: "Some values were not accepted (check the phone, website and source URL formats).",
  verified_import_needs_manage: "Only staff who manage map places can import a dataset as verified.",
  source_required: "Enter the data provider and dataset title: every import keeps its source.",
  import_empty: "No usable places were found in that data (each place needs a name).",
  arcgis_url: "Enter a layer URL on services8.arcgis.com or services3.arcgis.com ending in /FeatureServer/<number> or /MapServer/<number>.",
  arcgis_unreachable: "The ArcGIS service could not be reached. Try again later.",
  arcgis_partial: "The ArcGIS service stopped answering part-way. Nothing was imported; try again.",
  arcgis_unreadable: "The ArcGIS service did not return map data for that layer.",
};

const SUCCESS: Record<string, string> = {
  published: "Published. It is live on the website and in the app.",
  unpublished: "Unpublished. Readers no longer see it.",
  deleted: "Deleted.",
  removed: "Removed.",
  added: "Added.",
  saved: "Saved.",
  assigned: "Saved.",
  breaking: "Breaking label updated.",
  tags: "Topics saved.",
  revised: "Correction saved.",
  created: "Created.",
  flushed: "Queued emails were sent.",
  requeued: "Failed emails were queued again.",
  done: "Done.",
  updated: "Saved.",
  // Map places (gazetteer)
  publish: "Published: the Map AI can use this place within five minutes.",
  unpublish: "Hidden from the Map AI.",
  confirm_location: "Location confirmed.",
  clear_location: "Location cleared.",
  retire: "Place retired and hidden.",
  merge: "Duplicate merged into the kept place.",
};

function messageFor(code: string): string {
  return MESSAGES[code] ?? (code.endsWith("-failed") || code === "failed" ? "That did not go through. Try again in a moment." : "That did not go through. Check the details and try again.");
}

/** The URL inside a Next.js redirect error, or null when `error` is not a redirect. */
export function redirectTarget(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("digest" in error)) return null;
  const digest = (error as { digest?: unknown }).digest;
  if (typeof digest !== "string" || !digest.startsWith("NEXT_REDIRECT;")) return null;
  const parts = digest.split(";");
  // NEXT_REDIRECT ; type ; url (may itself contain ';') ; status ;
  return parts.length >= 4 ? parts.slice(2, -2).join(";") : null;
}

/** Outcome from the page a website action redirected to. */
export function outcomeFromRedirect(target: string): WebOutcome {
  let url: URL;
  try { url = new URL(target, "https://epelawa.com"); } catch { return { ok: true, message: "Done." }; }
  const detail: Record<string, string> = {};
  url.searchParams.forEach((value, key) => { detail[key] = value; });
  const error = url.searchParams.get("error");
  if (error !== null) return { ok: false, code: error, message: messageFor(error), detail };
  if (url.searchParams.get("status") === "error") {
    const reason = url.searchParams.get("reason") ?? "failed";
    return { ok: false, code: reason, message: messageFor(reason), detail };
  }
  for (const [key, value] of url.searchParams) {
    if (key === "rev" || key === "sent" || key === "retry" || key === "skipped" || key === "count") continue;
    if (FAILURE.test(value)) return { ok: false, code: value, message: messageFor(value), detail };
  }
  for (const [key, value] of url.searchParams) {
    if (SUCCESS[key] && (value === "1" || value === "yes")) return { ok: true, code: key, message: SUCCESS[key], detail };
    if (value === "flushed") return { ok: true, code: value, message: `${detail.sent ?? 0} sent${Number(detail.retry ?? 0) ? `, ${detail.retry} will be retried` : ""}.`, detail };
    if (key === "result" && value === "imported") return { ok: true, code: value, message: `Import finished: ${detail.added ?? 0} added, ${detail.updated ?? 0} filled in, ${detail.skipped ?? 0} skipped, ${detail.outside ?? 0} outside Epe Division.`, detail };
    if (key === "result" && value === "located") return { ok: true, code: value, message: `Searched ${detail.tried ?? 0} places on the map; found ${detail.found ?? 0}. Check and confirm them.`, detail };
    if (value === "requeued") return { ok: true, code: value, message: `${detail.count ?? 0} failed email${detail.count === "1" ? "" : "s"} queued again.`, detail };
    if (SUCCESS[value]) return { ok: true, code: value, message: SUCCESS[value], detail };
  }
  return { ok: true, message: "Saved.", detail };
}

/** Outcome from whatever a website action returned (or threw). */
export function outcomeFromResult(result: unknown): WebOutcome {
  if (result && typeof result === "object") {
    const record = result as Record<string, unknown>;
    const message = typeof record.message === "string" && record.message ? record.message : "";
    if (record.status === "error" || record.status === "uncertain" || record.ok === false) {
      return { ok: false, code: String(record.status ?? "error"), message: message || messageFor(String(record.status ?? "failed")) };
    }
    const detail: Record<string, string> = {};
    for (const [key, value] of Object.entries(record)) if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") detail[key] = String(value);
    return { ok: true, message: message || (record.published === true || record.outcome === "published" ? SUCCESS.published : "Saved."), detail };
  }
  return { ok: true, message: "Saved." };
}

/** Outcome from an error a website action threw. Redirects are read; other errors keep a short, safe message. */
export function outcomeFromError(error: unknown): WebOutcome {
  const target = redirectTarget(error);
  if (target) return outcomeFromRedirect(target);
  const message = error instanceof Error ? error.message : "";
  // Actions that throw use short sentences ("Role update was rejected."); anything technical is replaced.
  if (/^[A-Z][^\n]{3,160}[.!]$/.test(message) && !/supabase|postgres|fetch|undefined|null|stack|digest/i.test(message)) return { ok: false, message };
  if (/denied|forbidden|capability/i.test(message)) return { ok: false, code: "denied", message: MESSAGES.denied };
  return { ok: false, code: "failed", message: "That did not go through. Try again in a moment." };
}
