"use server";

import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { revalidatePath } from "next/cache";
import { createStaffClient } from "../../../lib/supabase";
import { isLegalKey, legalBodyToSave } from "../../../lib/legal-edit";

const PAGES = new Set(["privacy", "terms", "guidelines"]);
const ERRORS: Record<string, string> = {
  unknown_page: "That legal page is not editable.",
  body_too_long: "The text is too long. Keep it within the stated limit.",
  revision_conflict: "The page changed while you were editing. Open it again and apply your text once more.",
  not_full_page: "Edit the whole page: keep its section headings (lines starting with ##). A short note can't replace a legal page.",
  failed: "The legal page could not be saved. Reload and try again.",
};

function field(form: FormData, name: string, max: number): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function saveLegalPage(form: FormData): Promise<void> {
  const page = field(form, "page", 20);
  if (!PAGES.has(page) || !isLegalKey(page)) return await redirect(`/legal-pages?status=error&reason=unknown_page`);
  const prepared = legalBodyToSave(page, field(form, "body", 50000), form.get("reset") === "1");
  if ("error" in prepared) return await redirect(`/legal-pages?status=error&reason=${prepared.error}#page-${page}`);
  const body = prepared.body;
  const revisionRaw = field(form, "revision", 12);
  const revision = Number.parseInt(revisionRaw || "0", 10);
  if (revisionRaw !== "" && !Number.isFinite(revision)) return await redirect(`/legal-pages?status=error&reason=failed`);

  let code = "";
  let savedRevision: number | null = null;
  const db = await createStaffClient();
  try {
    const { data, error } = await db.rpc("site_page_save", { p_page: page, p_body: body, p_photos: [], p_revision: revision });
    if (error) code = typeof (error as { message?: unknown }).message === "string" ? (error as { message: string }).message : "";
    else savedRevision = typeof data === "number" ? data : null;
  } catch { code = ""; }

  if (savedRevision === null) {
    const reason = code in ERRORS ? code : "failed";
    return await redirect(`/legal-pages?status=error&reason=${reason}#page-${page}`);
  }

  revalidatePath("/privacy");
  revalidatePath("/terms");
  revalidatePath("/guidelines");
  revalidatePath("/legal-pages");
  return await redirect(`/legal-pages?status=saved${savedRevision ? `&rev=${savedRevision}` : ""}#page-${page}`);
}
