import { unstable_rethrow } from "next/navigation";
import { publicDb } from "../lib/supabase-public";
import SitePollCard, { type OptionRow, type PollRow } from "./site-poll-card";

type ResultRow = { option_id: string; label: string; votes: number };

/**
 * The poll is optional homepage content. Any configuration, network or query failure hides it
 * instead of escalating to the route error boundary, which would blank the entire homepage.
 * Only public data is read here, so the homepage stays cached; a vote returns fresh totals to the card.
 */
export default async function SitePoll() {
  try {
    return await renderSitePoll();
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

async function renderSitePoll() {
  const db = publicDb();
  const { data: poll } = await db.from("site_polls").select("id,question,ends_at")
    .eq("status", "active")
    .or("ends_at.is.null,ends_at.gt." + new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!poll) return null;
  const pollRow = poll as PollRow;
  const [optionsResult, resultsResult] = await Promise.all([
    db.from("site_poll_options").select("id,label").eq("poll_id", pollRow.id).order("sort_order", { ascending: true }),
    db.rpc("site_poll_results", { p_poll_id: pollRow.id }),
  ]);
  if (optionsResult.error || optionsResult.data === null) return null;
  const totals: Record<string, number> = {};
  for (const row of (resultsResult.data ?? []) as ResultRow[]) totals[row.option_id] = Number(row.votes);
  return <SitePollCard poll={pollRow} options={optionsResult.data as OptionRow[]} totals={totals} />;
}
