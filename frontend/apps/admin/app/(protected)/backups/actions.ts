"use server";
import "server-only";
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient, createStaffClient } from "../../../lib/supabase";
import { dispatchBackupWorkflow, type DispatchResult } from "../../../lib/backup-dispatch";
import { isRestorableBackupKey } from "../../../lib/backup-r2";
import { rejectionMessage } from "../../../lib/backup-messages";

export type ActionState = { status: "idle" | "success" | "error"; message: string };

const KEY_PATTERN = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/;

/** Deterministic nil-safe uuid so a string backup key can be audited consistently. */
function keyAsUuid(key: string): string {
  const hex = createHash("sha256").update(key).digest("hex").slice(0, 32).split("");
  hex[12] = "5";
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const h = hex.join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

async function requireCapability(capability: string) {
  if (!KEY_PATTERN.test(capability)) throw new Error("Invalid capability.");
  const db = await createStaffClient();
  const { data, error } = await db.rpc("has_capability", { p_capability: capability });
  if (error || data !== true) throw new Error("This action is not authorised for your role.");
  return db;
}

/**
 * Best effort: a failed audit never blocks the request, but it is logged.
 * success = GitHub accepted the run, denied = the request was refused before
 * dispatch, error = GitHub refused the dispatch.
 */
async function audit(
  db: Awaited<ReturnType<typeof createClient>>,
  action: "backup.request" | "backup.restore" | "backup.restore_test",
  key: string,
  outcome: "success" | "denied" | "error",
) {
  try {
    const { error } = await db.rpc("staff_audit_backup", {
      p_action: action,
      p_key: key,
      p_resource_id: keyAsUuid(key),
      p_outcome: outcome,
    });
    if (error) console.error("Backup audit failed", error.code);
  } catch {
    console.error("Backup audit failed");
  }
}

function describe(result: DispatchResult, operation: "backup" | "restore" | "restore-test"): ActionState {
  if (result.ok) {
    const message = operation === "backup"
      ? "GitHub accepted the backup workflow dispatch. This does not confirm the backup completed; check the run in GitHub Actions."
      : operation === "restore-test"
        ? "The restore test has started. It restores the newest backup into a throwaway database (never the live one) and takes about ten minutes; the result appears here."
        : "GitHub accepted the restore workflow dispatch. This does not confirm the restore completed; approve the protected run if prompted and verify its final status in GitHub Actions.";
    return { status: "success", message };
  }
  if (result.reason === "unconfigured") {
    return { status: "error", message: `Backup automation is not configured. Missing server variables: ${result.missing.join(", ")}.` };
  }
  if (result.reason === "approval-required") {
    return { status: "error", message: "Restore was not dispatched. Configure the GitHub production-restore environment with at least one required reviewer, then try again." };
  }
  if (result.reason === "approval-unavailable") {
    return { status: "error", message: "Restore was not dispatched because the required-reviewer gate could not be verified. Check GitHub environment read permission for the server token; nothing was dispatched." };
  }
  if (result.reason === "rejected") return { status: "error", message: rejectionMessage(result.status, result.detail) };
  return { status: "error", message: "The automation provider is unavailable. Nothing was dispatched." };
}

export async function requestBackup(_previous: ActionState, form: FormData): Promise<ActionState> {
  try {
    const db = await requireCapability("backup.create");
    const label = String(form.get("label") ?? "").trim().slice(0, 60);
    if (label && !/^[a-zA-Z0-9 _-]+$/.test(label)) {
      return { status: "error", message: "Label may contain only letters, numbers, spaces, dash and underscore." };
    }
    const inputs: Record<string, string> = label ? { label } : {};
    const result = await dispatchBackupWorkflow("db-backup.yml", inputs);
    if (result.ok) await audit(db, "backup.request", `on-demand:${Date.now()}`, "success");
    revalidatePath("/backups");
    return describe(result, "backup");
  } catch {
    return { status: "error", message: "This action is not authorised for your role." };
  }
}

export async function restoreBackup(_previous: ActionState, form: FormData): Promise<ActionState> {
  let key = "invalid";
  try {
    const db = await requireCapability("backup.restore");
    key = String(form.get("key") ?? "").trim();
    const confirmation = String(form.get("confirmation") ?? "");

    // Type-to-confirm must be byte-for-byte the key. No fuzzy match, no fallback.
    if (!isRestorableBackupKey(key) || confirmation !== key) {
      await audit(db, "backup.restore", key.slice(0, 200), "denied");
      return { status: "error", message: "This backup format is not supported for restore or the confirmation did not match. Nothing was dispatched." };
    }

    // The restore workflow uploads the safety snapshot before it can restore.
    const result = await dispatchBackupWorkflow("db-restore.yml", { key });
    await audit(db, "backup.restore", key, result.ok ? "success" : "error");
    revalidatePath("/backups");
    return describe(result, "restore");
  } catch {
    return { status: "error", message: "This action is not authorised for your role." };
  }
}

/** Restores the newest backup into a throwaway database and checks every table; live is untouched. */
export async function requestRestoreTest(_previous: ActionState, _form: FormData): Promise<ActionState> {
  try {
    const db = await requireCapability("backup.create");
    const result = await dispatchBackupWorkflow("db-restore-drill.yml", {});
    if (result.ok) await audit(db, "backup.restore_test", `restore-test:${Date.now()}`, "success");
    revalidatePath("/backups");
    return describe(result, "restore-test");
  } catch {
    return { status: "error", message: "This action is not authorised for your role." };
  }
}
