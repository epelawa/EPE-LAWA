"use client";

import { useState } from "react";
import { ShareIcon } from "../../../components/business/business-icons";
import styles from "./profile.module.css";

/**
 * Share this listing: the phone's share sheet where there is one (WhatsApp, SMS…), otherwise the link is
 * copied. The URL is the page's own canonical address, so nothing about the visitor is added to it.
 */
export default function ShareListingButton({ name, path }: { name: string; path: string }) {
  const [note, setNote] = useState("");
  async function share() {
    const url = new URL(path, window.location.origin).toString();
    try {
      if (typeof navigator.share === "function") { await navigator.share({ title: name, text: `${name} on EPE LAWA`, url }); return; }
      await navigator.clipboard.writeText(url);
      setNote("Link copied");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setNote("Couldn’t share. Copy the address bar instead.");
    }
    window.setTimeout(() => setNote(""), 3000);
  }
  return <span className={styles.shareWrap}>
    <button type="button" className={styles.shareButton} onClick={share}><ShareIcon size={16} />Share<span className="sr-only"> {name}</span></button>
    <span className={styles.shareNote} role="status" aria-live="polite">{note}</span>
  </span>;
}
