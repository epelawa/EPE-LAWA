"use client";

import Link from "../../components/site-link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { REACTION_KINDS, isReactionKind, reactionTotal, type ReactionKind, type ReactionSummary } from "../../lib/member-social";
import styles from "./reaction.module.css";

const MESSAGES: Record<string, string> = {
  signin: "Your session ended. Sign in again to react.",
  profile: "An active member profile is needed to react.",
  invalid: "This post can no longer take reactions.",
};

/**
 * Reactions: six kinds, one per member per post. The tap on the main button
 * toggles "Support" (or removes your current reaction); the + button opens the
 * picker. Counts change optimistically and are then replaced by the summary
 * the database confirms; failures restore the previous state and say why.
 */
export default function ReactionBar({ postId, initial, signedIn }: { postId: string; initial: ReactionSummary; signedIn: boolean }) {
  const pathname = usePathname() ?? "/forum";
  const [summary, setSummary] = useState<ReactionSummary>(initial);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [pop, setPop] = useState(false);
  const [error, setError] = useState("");
  const wrapRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  const choose = async (kind: ReactionKind) => {
    if (busy || !signedIn) return;
    const previous = summary;
    const counts = { ...summary.counts };
    if (summary.mine) counts[summary.mine] = Math.max(0, (counts[summary.mine] ?? 0) - 1);
    const mine = summary.mine === kind ? null : kind;
    if (mine) counts[mine] = (counts[mine] ?? 0) + 1;
    setSummary({ counts, mine });
    setBusy(true);
    setOpen(false);
    setError("");
    setPop(true);
    window.setTimeout(() => setPop(false), 450);
    try {
      const response = await fetch("/api/forum/react", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ postId, kind }),
        cache: "no-store",
      });
      const data: { state?: string; counts?: Record<string, number>; mine?: string | null } = await response.json();
      if (data?.state === "ok") {
        const confirmed: ReactionSummary["counts"] = {};
        for (const entry of REACTION_KINDS) {
          const n = Number(data.counts?.[entry.kind] ?? 0);
          if (n > 0) confirmed[entry.kind] = n;
        }
        setSummary({ counts: confirmed, mine: isReactionKind(data.mine) ? data.mine : null });
      } else {
        setSummary(previous);
        setError(MESSAGES[data?.state ?? ""] ?? "Your reaction could not be saved. Please try again.");
      }
    } catch {
      setSummary(previous);
      setError("Your reaction could not be saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const total = reactionTotal(summary);
  const chips = REACTION_KINDS.filter((entry) => (summary.counts[entry.kind] ?? 0) > 0);
  const mineEntry = REACTION_KINDS.find((entry) => entry.kind === summary.mine) ?? null;

  if (!signedIn) {
    return <span className={styles.wrap}>
      {chips.map((entry) => <span key={entry.kind} className={styles.chip} aria-label={`${summary.counts[entry.kind]} ${entry.label}`}><span aria-hidden="true">{entry.emoji}</span> {summary.counts[entry.kind]}</span>)}
      <Link className={styles.bar} href={`/login?next=${encodeURIComponent(pathname)}`}><span aria-hidden="true">👍</span> React</Link>
    </span>;
  }
  return <span className={styles.wrap} ref={wrapRef}>
    {chips.map((entry) => <button key={entry.kind} type="button" className={summary.mine === entry.kind ? `${styles.chip} ${styles.chipOn}` : styles.chip} aria-pressed={summary.mine === entry.kind} disabled={busy} onClick={() => void choose(entry.kind)} aria-label={`${entry.label}: ${summary.counts[entry.kind]}${summary.mine === entry.kind ? " (your reaction)" : ""}`}>
      <span aria-hidden="true">{entry.emoji}</span> <span className={styles.count}>{summary.counts[entry.kind]}</span>
    </button>)}
    <button type="button" className={summary.mine ? `${styles.bar} ${styles.barOn}` : styles.bar} aria-pressed={Boolean(summary.mine)} aria-busy={busy} disabled={busy} onClick={() => void choose(summary.mine ?? "support")}>
      <span className={pop ? `${styles.heart} ${styles.heartPop}` : styles.heart} aria-hidden="true">{mineEntry?.emoji ?? "👍"}</span>
      {mineEntry ? mineEntry.label : total > 0 ? "React" : "Support"}
    </button>
    <button type="button" className={styles.more} aria-haspopup="true" aria-expanded={open} aria-label="Choose a reaction" disabled={busy} onClick={() => setOpen((value) => !value)}>+</button>
    {open ? <span className={styles.picker} role="group" aria-label="Reactions">
      {REACTION_KINDS.map((entry) => <button key={entry.kind} type="button" className={summary.mine === entry.kind ? `${styles.pick} ${styles.pickOn}` : styles.pick} title={entry.label} aria-label={entry.label} aria-pressed={summary.mine === entry.kind} onClick={() => void choose(entry.kind)}>{entry.emoji}</button>)}
    </span> : null}
    {error ? <span className={styles.error} role="alert">{error}</span> : null}
  </span>;
}
