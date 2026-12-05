"use server";

import { createStaffClient } from "./supabase";
import { directUploadConfig, stagedUploadTarget } from "./staged-upload";

/**
 * A signed address for sending one shrunk staff photo straight to storage, or
 * null (send it with the form as usual) when direct uploads are off or the
 * person is not active staff.
 */
export async function requestStagedUpload(contentType: string, size: number): Promise<{ url: string; key: string } | null> {
  const config = directUploadConfig();
  if (!config) return null;
  if (contentType !== "image/webp" || !Number.isSafeInteger(size) || size < 1 || size > 10_485_760) return null;
  try {
    const db = await createStaffClient();
    const { data, error } = await db.rpc("staff_my_capabilities");
    if (error || !Array.isArray(data) || data.length === 0) return null;
  } catch {
    return null;
  }
  return stagedUploadTarget(config);
}
