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
import { isFullPageText, pageTextToBlocks } from "./page-text";

/** The copy built into the app (scripts/build-legal.ts): shown instantly and offline, never a browser. */
export function bundledLegal(page: LegalPageKey) {
  return BUNDLED_LEGAL[page];
}

/**
 * The page as edited in Admin (site_pages), or null when staff have not edited it.
 * An edit is the whole page and replaces the built-in copy; it is never a separate note.
 */
export async function fetchLegalEdit(page: LegalPageKey): Promise<{ updated: string | null; blocks: LegalBlock[] } | null> {
  if (page === "about") return null;
  const row = await run<{ body: string | null }>("site_page_edit", supabase().from("site_pages").select("body").eq("page", page).maybeSingle());
  const body = (row?.body ?? "").slice(0, 60_000);
  if (!isFullPageText(body)) return null;
  const parsed = pageTextToBlocks(body);
  return parsed.blocks.length ? parsed : null;
}

export const LEGAL_PAGES = {
  terms: { title: "Terms of use", path: "/terms" },
  privacy: { title: "Privacy policy", path: "/privacy" },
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
