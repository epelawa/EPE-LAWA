import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Only the database write is atomic with its receipt. A replay must not send
 * another email, and no email-delivery claim follows from a database receipt. */
export async function saveQueuedSupportReply(db: SupabaseClient, args: {
  p_id: string; p_body: string; p_internal: boolean; p_status: string | null;
}, operationId: unknown) {
  if (operationId !== undefined && (typeof operationId !== "string" || !/^[a-zA-Z0-9-]{1,100}$/.test(operationId))) {
    return { data: null, replayed: false, unavailable: false };
  }
  if (typeof operationId !== "string") {
    const { data, error } = await db.rpc("staff_support_reply", args);
    return { data: error ? null : data, replayed: false, unavailable: false };
  }
  const { data, error } = await db.rpc("staff_queue_execute", {
    p_operation_id: operationId, p_name: "support.reply", p_arguments: args,
  });
  const unavailable = !!error && ["PGRST202", "42883"].includes(error.code);
  if (error || data?.ok !== true || typeof data.replayed !== "boolean") return { data: null, replayed: false, unavailable };
  return { data: data.result, replayed: data.replayed as boolean, unavailable: false };
}
