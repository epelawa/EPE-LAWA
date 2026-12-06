"use client";

import { useEffect, useState } from "react";
import { SubmitButton } from "@epelawa/ui";
import Link from "./site-link";
import { pollVote } from "../app/poll-actions";
import { useMember } from "../lib/use-member";

export type PollRow = { id: string; question: string; ends_at: string | null };
export type OptionRow = { id: string; label: string };

/**
 * The poll card. Question, options and totals come with the cached homepage;
 * whether this reader is signed in and which option they chose are read in the
 * browser (their own vote row only, allowed by the database rules). After a
 * vote the card shows the fresh totals the vote returned; the cached homepage
 * itself is not rebuilt for every vote.
 */
async function readTotals(pollId: string): Promise<Record<string, number> | null> {
  try {
    const { createClient } = await import("../lib/supabase.client");
    const { data, error } = await createClient().rpc("site_poll_results", { p_poll_id: pollId });
    if (error || !Array.isArray(data)) return null;
    const totals: Record<string, number> = {};
    for (const row of data as { option_id: string; votes: number }[]) totals[row.option_id] = Number(row.votes);
    return totals;
  } catch {
    return null;
  }
}

export default function SitePollCard({ poll: pollRow, options, totals }: { poll: PollRow; options: OptionRow[]; totals: Record<string, number> }) {
  const member = useMember();
  const user = member.signedIn ? true : null;
  const [myVote, setMyVote] = useState<{ poll: string; option: string | null } | null>(null);
  const [version, setVersion] = useState(0);
  const [fresh, setFresh] = useState<{ poll: string; totals: Record<string, number> } | null>(null);
  useEffect(() => {
    if (!member.signedIn) return;
    let active = true;
    void import("../lib/supabase.client").then(async ({ createClient }) => {
      const { data } = await createClient().from("site_poll_votes").select("option_id").eq("poll_id", pollRow.id).maybeSingle();
      if (active) setMyVote({ poll: pollRow.id, option: (data as { option_id: string } | null)?.option_id ?? null });
    }).catch(() => { if (active) setMyVote({ poll: pollRow.id, option: null }); });
    return () => { active = false; };
  }, [member.signedIn, pollRow.id, version]);
  const myOption = member.signedIn && myVote?.poll === pollRow.id ? myVote.option : null;
  const counts = new Map(Object.entries(fresh?.poll === pollRow.id ? fresh.totals : totals));
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  // The vote form shows once we know this member has not voted yet.
  const canVote = Boolean(user) && myVote?.poll === pollRow.id && !myOption;
  const percent = (optionId: string) => {
    const count = counts.get(optionId) ?? 0;
    return total > 0 ? Math.round((count / total) * 100) : 0;
  };
  const vote = async (form: FormData) => {
    const result = await pollVote(form);
    if (result.voted) {
      let next = result.totals;
      // The vote stands even if the totals read failed: ask again from the browser (without
      // voting again), and at worst count this member's vote on the totals already shown.
      if (!next) next = await readTotals(pollRow.id);
      if (!next) {
        const chosen = form.get("option_id");
        next = { ...totals };
        if (typeof chosen === "string") next[chosen] = (next[chosen] ?? 0) + 1;
      }
      setFresh({ poll: pollRow.id, totals: next });
    }
    setVersion((value) => value + 1);
  };

  return <div className="ep-container home-poll"><section className="site-poll ui-card" aria-labelledby="site-poll-question">
    <h2 id="site-poll-question" className="text-lg font-semibold">{pollRow.question}</h2>
    {canVote ? <form action={vote} className="ui-stack-sm pt-1">
      <fieldset className="ui-stack-sm border-0 p-0">
        <legend className="sr-only">Choose one option</legend>
        <input type="hidden" name="poll_id" value={pollRow.id} />
        {options.map((option) => <label key={option.id} className="flex min-h-11 items-center gap-3">
          <input type="radio" name="option_id" value={option.id} required />
          <span>{option.label}</span>
        </label>)}
      </fieldset>
      <div className="ui-actions"><SubmitButton pendingLabel="Voting…" className="btn-primary w-fit" useLegacyClasses>Cast your vote</SubmitButton></div>
      <p className="ui-meta">One vote per member; you can change it until the poll closes.</p>
    </form> : <div className="ui-stack-sm pt-1">
      {options.map((option) => {
        const chosen = myOption === option.id;
        const share = percent(option.id);
        return <div key={option.id} className="site-poll-option" aria-label={`${option.label}: ${share} percent`}>
          <div className="site-poll-bar"><span style={{ width: `${share}%` }} aria-hidden="true" /></div>
          <div className="site-poll-label"><span>{option.label}{chosen ? <span className="sr-only"> (your vote)</span> : null}</span><span className="ui-meta">{share}% · {counts.get(option.id) ?? 0}</span></div>
        </div>;
      })}
      {user && myOption ? <p className="ui-meta" role="status">Your vote is counted. You can change it while the poll is open.</p> : null}
      {member.ready && !user ? <p className="ui-meta"><Link className="ui-text-link" href={`/login?next=${encodeURIComponent("/")}`}>Sign in</Link> to cast your vote.</p> : null}
    </div>}
  </section></div>;
}
