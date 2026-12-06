import { requestStagedUpload } from "../lib/staged-upload-action";

/**
 * Send a shrunk staff photo straight to storage when direct uploads are on
 * (see lib/staged-upload.ts). On success the file input stops being sent with
 * the form (its name is parked in data-upload-name) and a hidden
 * "<name>__staged" field carries the stored object's name instead. On any
 * problem nothing changes and the form sends the photo itself, as before.
 */
export async function stageDirectUpload(input: HTMLInputElement, file: File | null): Promise<boolean> {
  const form = input.form;
  if (!file || file.type !== "image/webp" || !form) return false;
  const target = await requestStagedUpload(file.type, file.size).catch(() => null);
  if (!target || input.files?.[0] !== file) return false;
  const response = await fetch(target.url, { method: "PUT", headers: { "content-type": "image/webp" }, body: file }).catch(() => null);
  if (!response?.ok || input.files?.[0] !== file) return false;
  const name = input.name;
  if (!name) return false;
  const hidden = document.createElement("input");
  hidden.type = "hidden";
  hidden.name = `${name}__staged`;
  hidden.value = target.key;
  hidden.dataset.stagedFor = name;
  form.appendChild(hidden);
  input.dataset.uploadName = name;
  input.dataset.wasRequired = input.required ? "1" : "";
  input.required = false;
  input.removeAttribute("name");
  return true;
}

/** A new pick: undo an earlier direct upload so the new photo is the one sent. */
export function resetStagedUpload(input: HTMLInputElement): void {
  const name = input.dataset.uploadName;
  if (!name) return;
  input.name = name;
  if (input.dataset.wasRequired === "1") input.required = true;
  delete input.dataset.uploadName;
  delete input.dataset.wasRequired;
  input.form?.querySelectorAll(`input[type="hidden"][data-staged-for="${CSS.escape(name)}"]`).forEach((node) => node.remove());
}
