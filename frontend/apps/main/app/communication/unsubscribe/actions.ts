"use server";

import { createHash } from "node:crypto";
import { createClient } from "../../../lib/supabase";

export type CommunicationUnsubscribeState = { status: "idle" | "success" | "error"; message: string };
const initial: CommunicationUnsubscribeState = { status: "idle", message: "" };

function value(data: FormData, key: string): string {
  const entry = data.get(key);
  return typeof entry === "string" ? entry.trim() : "";
}

export async function unsubscribeCommunication(_previous: CommunicationUnsubscribeState = initial, data: FormData): Promise<CommunicationUnsubscribeState> {
  const token = value(data, "token");
  const kind = value(data, "kind");
  if (!/^[a-f0-9]{64}$/.test(token) || (kind !== "birthday" && kind !== "checkin")) {
    return { status: "error", message: "This unsubscribe link is invalid or incomplete." };
  }
  try {
    const supabase = await createClient();
    const { data: removed, error } = await supabase.rpc("member_communication_unsubscribe", {
      p_token_hash: createHash("sha256").update(token).digest("hex"),
      p_kind: kind,
    });
    if (error) return { status: "error", message: "We could not update your preferences. Please try again later." };
    return removed
      ? { status: "success", message: kind === "birthday" ? "You have unsubscribed from birthday emails." : "You have unsubscribed from check-in emails." }
      : { status: "success", message: "This link has already been used or the preference is already off." };
  } catch {
    return { status: "error", message: "We could not update your preferences. Please try again later." };
  }
}
