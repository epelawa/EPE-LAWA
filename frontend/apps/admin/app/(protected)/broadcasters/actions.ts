"use server";

import { revalidatePath } from "next/cache";
import { refreshPublic } from "../../../lib/public-refresh";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { createStaffClient } from "../../../lib/supabase";
import { mediaExtensionFor, putMediaObject } from "../../../lib/media-r2";
import { uploadedFile } from "../../../lib/staged-upload";
import { adminHref } from "../../../lib/admin-path";

const val = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
};

async function finish(error?: string): Promise<never> {
  revalidatePath(adminHref("/broadcasters"));
  refreshPublic("broadcasters");
  return await redirect(adminHref(`/broadcasters${error ? `?error=${encodeURIComponent(error)}` : "?updated=1"}`));
}

const PHOTO_MAX_BYTES = 10_485_760;

async function uploadPhoto(file: File): Promise<string> {
  if (file.size > PHOTO_MAX_BYTES) return "photo-too-large";
  const extension = mediaExtensionFor(file.type);
  if (!extension) return "photo-invalid";
  const random = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");
  const stem = file.name.replace(/\.[^.]*$/, "").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 40) || "broadcaster";
  const objectKey = `media/broadcasters/${new Date().getUTCFullYear()}/${random}-${stem}${extension}`;
  const written = await putMediaObject("public", objectKey, await file.arrayBuffer(), file.type);
  return written.state === "ready" ? written.key : "photo-failed";
}

export async function saveBroadcaster(form: FormData): Promise<void> {
  const db = await createStaffClient();
  const id = val(form, "id");
  const name = val(form, "name");
  const role = val(form, "role");
  const status = val(form, "status") || "draft";
  const revision = Number(val(form, "revision"));
  const photoAlt = val(form, "photo_alt");

  if (name.length < 2 || name.length > 160 || role.length < 2 || role.length > 160) {
    return await finish("invalid");
  }
  if (id && !Number.isSafeInteger(revision)) return await finish("invalid");

  let photoKey = val(form, "photo_key") || null;
  const photoFile = await uploadedFile(form, "photo_file");
  if (photoFile === "unreadable") return await finish("photo-unreadable");
  if (photoFile) {
    if (photoAlt.length < 3) return await finish("photo-alt-required");
    const uploaded = await uploadPhoto(photoFile);
    if (uploaded.startsWith("photo-")) return await finish(uploaded);
    photoKey = uploaded;
  }

  const { error } = await db.rpc("broadcaster_save", {
    p_id: id ? id : null,
    p_expected_revision: id ? revision : null,
    p_name: name,
    p_role: role,
    p_highlights: val(form, "highlights") || null,
    p_photo_key: photoKey,
    p_photo_alt: photoKey ? photoAlt || null : null,
    p_sort_order: Number.isSafeInteger(Number(val(form, "sort_order"))) ? Number(val(form, "sort_order")) : 100,
    p_status: status,
  });
  if (error) return await finish(error.message === "broadcaster_revision_conflict" ? "conflict" : "save-failed");
  return await finish();
}

export async function setBroadcasterStatus(form: FormData): Promise<void> {
  const db = await createStaffClient();
  const id = val(form, "id");
  const status = val(form, "status");
  const revision = Number(val(form, "revision"));
  const name = val(form, "name");
  const role = val(form, "role");
  const highlights = val(form, "highlights");
  const photoKey = val(form, "photo_key") || null;
  const photoAlt = val(form, "photo_alt");
  const sortOrder = Number.isSafeInteger(Number(val(form, "sort_order"))) ? Number(val(form, "sort_order")) : 100;

  if (!/^[0-9a-f-]{36}$/i.test(id) || !["draft", "published", "retired"].includes(status) || !Number.isSafeInteger(revision)) {
    return await finish("invalid");
  }
  const { error } = await db.rpc("broadcaster_save", {
    p_id: id,
    p_expected_revision: revision,
    p_name: name,
    p_role: role,
    p_highlights: highlights || null,
    p_photo_key: photoKey,
    p_photo_alt: photoAlt || null,
    p_sort_order: sortOrder,
    p_status: status,
  });
  if (error) return await finish(error.message === "broadcaster_revision_conflict" ? "conflict" : "status-failed");
  return await finish();
}
