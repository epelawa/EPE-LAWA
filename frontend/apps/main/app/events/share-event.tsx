"use client";

import { useState } from "react";
import styles from "./events.module.css";

/** Share one event: the phone's share sheet, or the link to its card on /events copied. */
export default function ShareEvent({ title, slug }: { title: string; slug: string }) {
  const [note, setNote] = useState("");
  async function share() {
    const url = `${window.location.origin}/events#event-${slug}`;
    try {
      if (typeof navigator.share === "function") { await navigator.share({ title, text: `${title} on EPE LAWA`, url }); return; }
      await navigator.clipboard.writeText(url);
      setNote("Link copied");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setNote("Couldn’t share");
    }
    window.setTimeout(() => setNote(""), 2500);
  }
  return <>
    <button type="button" className={styles.linkButton} onClick={share}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4" /></svg>
      Share<span className="sr-only"> {title}</span>
    </button>
    <span className={styles.shareNote} role="status" aria-live="polite">{note}</span>
  </>;
}
