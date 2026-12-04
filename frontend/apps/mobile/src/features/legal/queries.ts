/**
 * In-app legal pages. The text is read from the live website page, so an edit
 * made on epelawa.com (Admin → Legal pages, or a site deploy) shows in the app
 * on its next refresh — there is no second copy to keep in sync.
 *
 * One request per page at most every 12 hours per phone (React Query cache,
 * also kept in the offline snapshot), so the website is never hammered.
 */
import { AppError } from "../../lib/errors";
import { APP_HEADER } from "../../lib/http";
import { siteLink } from "../../lib/config";
import { run, supabase } from "../../lib/supabase";
import { parseLegalHtml, type LegalBlock } from "./html";
import { BUNDLED_LEGAL } from "./bundled";

/** The copy built into the app (scripts/build-legal.ts): shown instantly and offline, never a browser. */
export function bundledLegal(page: LegalPageKey) {
  return BUNDLED_LEGAL[page];
}

/** The staff note edited in Admin → Site pages (empty string when there is none). */
export async function fetchLegalNote(page: LegalPageKey): Promise<string> {
  const row = await run<{ body: string | null }>("site_page_note", supabase().from("site_pages").select("body").eq("page", page).maybeSingle());
  return (row?.body ?? "").trim().slice(0, 20_000);
}

export const LEGAL_PAGES = {
  terms: { title: "Terms of use", path: "/terms" },
  privacy: { title: "Privacy notice", path: "/privacy" },
  guidelines: { title: "Community guidelines", path: "/guidelines" },
  about: { title: "About EPE LAWA", path: "/about" },
} as const;

export type LegalPageKey = keyof typeof LEGAL_PAGES;

export function isLegalPage(value: unknown): value is LegalPageKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(LEGAL_PAGES, value);
}

export const LEGAL_STALE_MS = 12 * 60 * 60 * 1000;

export async function fetchLegalPage(page: LegalPageKey): Promise<LegalBlock[]> {
  let response: Response;
  try {
    response = await fetch(siteLink(LEGAL_PAGES[page].path), { headers: { accept: "text/html", ...APP_HEADER } });
  } catch {
    throw new AppError("offline", "legal_page");
  }
  if (response.status === 503) throw new AppError("maintenance", "legal_page", { status: 503 });
  if (!response.ok) throw new AppError("server", "legal_page", { status: response.status });
  const blocks = parseLegalHtml(await response.text());
  if (!blocks.length) throw new AppError("server", "legal_page");
  return blocks;
}
