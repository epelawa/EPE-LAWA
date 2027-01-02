"use server";

import { revalidatePath } from "next/cache";
import { parseManagedContentForm } from "@epelawa/managed-content";
import { createStaffClient } from "../../lib/supabase";
import { adminRedirect as redirect } from "../../lib/admin-redirect";
import { adminHref } from "../../lib/admin-path";
import { uploadManagedMedia } from "./uploads";

export async function saveManagedContent(data: FormData) {
  const id = String(data.get("id") ?? "").trim() || null;
  let failed = false;
  try {
    const payload = parseManagedContentForm(data);
    for (const [field, kind] of [["video_file", "video"], ["animation_file", "animation"]] as const) {
      const file = data.get(field);
      if (file instanceof File && file.size > 0) {
        const uploaded = await uploadManagedMedia(file, kind, data);
        payload.media = {
          ...(payload.media ?? {}),
          ...(kind === "video" ? { video_key: uploaded.key } : { animation_key: uploaded.key }),
        };
      }
    }
    const supabase = await createStaffClient();
    const result = await supabase.rpc("managed_content_write", { p_id: id, p_payload: payload });
    if (result.error) {
      failed = true;
      console.error("managed content write failed", { code: result.error.code });
    }
  } catch (error) {
    failed = true;
    if (error && typeof error === "object" && "digest" in error) throw error;
    console.error("managed content form unavailable");
  }
  revalidatePath(adminHref("/managed-content"));
  revalidatePath("/");
  return await redirect(adminHref(`/managed-content?result=${failed ? "failed" : "saved"}`));
}
