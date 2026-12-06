"use server";

import { createClient } from "../lib/supabase";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ResultRow = { option_id: string; votes: number };

export type PollVoteResult = { voted: boolean; totals: Record<string, number> | null };

/**
 * One member's vote. Returns whether the vote was recorded and, separately, the
 * poll's fresh totals so the card can show them straight away (totals is null
 * when only that read failed; the vote still stands). The cached homepage is
 * not rebuilt for every vote; it picks the totals up on its next refresh.
 */
export async function pollVote(formData: FormData): Promise<PollVoteResult> {
  const optionId = typeof formData.get("option_id") === "string" ? (formData.get("option_id") as string).trim() : "";
  const pollId = typeof formData.get("poll_id") === "string" ? (formData.get("poll_id") as string).trim() : "";
  if (!UUID.test(optionId)) return { voted: false, totals: null };
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { voted: false, totals: null };
  const { error } = await db.rpc("site_poll_vote", { p_option_id: optionId });
  if (error) {
    console.error("site poll vote failed", { code: error.code });
    return { voted: false, totals: null };
  }
  if (!UUID.test(pollId)) return { voted: true, totals: null };
  const { data, error: resultsError } = await db.rpc("site_poll_results", { p_poll_id: pollId });
  return { voted: true, totals: resultsError ? null : pollTotals(data) };
}

function pollTotals(data: unknown): Record<string, number> | null {
  if (!Array.isArray(data)) return null;
  const totals: Record<string, number> = {};
  for (const row of data as ResultRow[]) totals[row.option_id] = Number(row.votes);
  return totals;
}
